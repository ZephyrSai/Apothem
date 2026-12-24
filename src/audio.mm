// Apothem - sound output. A worker thread plays a few hundredths of a second ahead into a
// ring; the system's audio thread only copies from that ring. The output is closed whenever
// nothing can be heard: paused, muted, or the window in the background.
#import <AVFAudio/AVFAudio.h>
#import <AudioToolbox/AudioToolbox.h>
#include "audio.hpp"
#include <atomic>
#include <condition_variable>
#include <map>
#include <mutex>
#include <thread>

namespace apo {
namespace {

constexpr int kRing = 8192, kBlock = 128;                         // frames
struct Ring { float s[kRing * 2]; std::atomic<uint32_t> w{0}, r{0}; std::atomic<uint32_t> misses{0}; std::atomic<bool> end{false}; std::atomic<uint32_t> hush{0}; float g = 0, last[2]{}; };
// How much silence to play before the speakers are let go. When an app quits, macOS can stall the speakers for a moment, and in that moment
// they repeat whatever is still in their own loop. So that loop has to hold nothing but silence by then; anything else is heard as a crackle.
constexpr uint32_t kHush = (uint32_t)(kRate * 0.7);

class Player final : public AudioOut {
public:
    explicit Player(std::string tracks) : folder_(std::move(tracks)) {
        loader_ = std::thread([this] { pthread_setname_np("apothem.tracks"); pthread_set_qos_class_self_np(QOS_CLASS_UTILITY, 0); fetch(); });
        worker_ = std::thread([this] { pthread_setname_np("apothem.sound"); pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0); work(); });
    }
    ~Player() override { close(); { std::lock_guard g(m_); quit_ = true; } cv_.notify_all(); worker_.join(); loader_.join(); }

    void music(const Track* t, float bpm, double beat, float fade, double from) override { { std::lock_guard g(m_); if (song_) old_ = std::move(song_); auto i = have_.find(t); syn_.track(t, i == have_.end() ? nullptr : i->second, bpm, beat, fade, from); want_ = t; goal_ = beat; at_ = clockNow(); rate_ = 1; playing_ = true; dying_ = false; } cv_.notify_all(); }
    const Curves* curves(const Track* t) override { std::lock_guard g(m_); auto i = curves_.find(t); return i == curves_.end() ? nullptr : &i->second; }
    bool song(const std::string& file, double at, float speed) override {
        if (![[NSFileManager defaultManager] fileExistsAtPath:@(file.c_str())]) return false;
        auto s = std::make_unique<Song>(); if (!s->open(file, at)) return false; s->speed = speed; std::lock_guard g(m_); if (song_) old_ = std::move(song_); song_ = std::move(s); syn_.ease = 0.00006f; syn_.playing = false; playing_ = true; dying_ = false; return true;
    }
    void stop() override { if (!playing_) return; std::lock_guard g(m_); playing_ = false; syn_.ease = 0.0008f; syn_.playing = false; }
    void sync(double beat, float rate, float open, bool dying) override {
        std::lock_guard g(m_); if (!playing_) { playing_ = true; if (!song_) syn_.playing = true; } goal_ = beat; at_ = clockNow(); rate_ = rate; syn_.open = open; syn_.braking = dying; dying_ = dying;
    }
    void sfx(Sfx s, float v) override { std::lock_guard g(m_); if (syn_.sfxGain > 0.001f) { syn_.trigger(s, v); lastSfx_ = clockNow(); } }
    void gains(float mu, float fx) override { std::lock_guard g(m_); syn_.musicGain = mu; syn_.sfxGain = fx; gain_ = mu; }
    void allow(bool on) override { { std::lock_guard g(m_); allowed_ = on; } cv_.notify_all(); }
    void tick() override {      // main thread: open or close the output
        bool want; { std::lock_guard g(m_); double t = clockNow(); want = allowed_ && ((playing_ && gain_ > 0.001f) || t - lastSfx_ < 1.5); if (want) lastWant_ = t; else if (allowed_ && t - lastWant_ < 0.6) want = unit_ != nullptr; }
        if (want) { bool open, busy; { std::lock_guard g(m_); if (unit_ && ending_ > 0) { ending_ = 0; ring_.end = false; } open = unit_ != nullptr; busy = letting_; } if (!open && !busy) openOut(); } else { std::lock_guard g(m_); if (unit_ && ending_ == 0) { ending_ = clockNow(); ring_.end = true; } }
    }
    bool isOpen() const override { std::lock_guard g(m_); return unit_ != nullptr || letting_; }
    uint32_t misses() const override { return ring_.misses.load(); }

private:
    static double clockNow() { return CFAbsoluteTimeGetCurrent(); }
    struct Song {                                                  // a pack's own music, read a little at a time
        ExtAudioFileRef f = nullptr; float g = 0, speed = 1, part = 1, was[2]{}, now[2]{}; std::vector<float> buf; int have = 0, at = 0; bool loop = true;
        bool open(const std::string& p, double t) { if (ExtAudioFileOpenURL((__bridge CFURLRef)[NSURL fileURLWithPath:@(p.c_str())], &f)) return false; AudioStreamBasicDescription d{kRate, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked, 8, 1, 8, 2, 32, 0}; if (ExtAudioFileSetProperty(f, kExtAudioFileProperty_ClientDataFormat, sizeof d, &d)) return false; AudioStreamBasicDescription s; UInt32 n = sizeof s; ExtAudioFileGetProperty(f, kExtAudioFileProperty_FileDataFormat, &n, &s); ExtAudioFileSeek(f, (SInt64)(t * s.mSampleRate)); buf.resize(4096 * 2); return true; }
        // Faster and slower move the pitch along, as in the original.
        void next(float& l, float& r, float rate) { for (part += speed * std::clamp(rate, 0.1f, 4.f); part >= 1; part -= 1) { was[0] = now[0]; was[1] = now[1]; if (!read(now[0], now[1])) now[0] = now[1] = 0; } l = was[0] + (now[0] - was[0]) * part; r = was[1] + (now[1] - was[1]) * part; }
        bool read(float& l, float& r) { if (at >= have) { for (int tries = 0; tries < 2; ++tries) { AudioBufferList b{1, {{2, (UInt32)(buf.size() * 4), buf.data()}}}; UInt32 n = 4096; if (ExtAudioFileRead(f, &n, &b)) return false; if (n) { have = (int)n; at = 0; break; } ExtAudioFileSeek(f, 0); } if (at >= have) return false; } l = buf[(size_t)at * 2]; r = buf[(size_t)at * 2 + 1]; ++at; return true; }
        ~Song() { if (f) ExtAudioFileDispose(f); }
    };

    // Unpacks a track when a level needs it and lets the last one go once it has faded out. What was heard in each is kept for good; it is small.
    void fetch() {
        std::unique_lock g(m_);
        while (true) {
            cv_.wait(g, [this] { return quit_ || (want_ && want_ != tried_track_ && !have_.count(want_)); }); if (quit_) return; const Track* t = tried_track_ = want_; const bool known = curves_.count(t); g.unlock();
            auto pcm = std::make_shared<Samples>(); Curves c; ExtAudioFileRef f = nullptr; std::string p = folder_ + "/" + t->id + ".mp3";
            if (!ExtAudioFileOpenURL((__bridge CFURLRef)[NSURL fileURLWithPath:@(p.c_str())], &f)) {
                AudioStreamBasicDescription d{kPcm, kAudioFormatLinearPCM, kAudioFormatFlagsNativeEndian | kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked, 4, 1, 4, 2, 16, 0}; SInt64 total = 0; UInt32 z = sizeof total; ExtAudioFileGetProperty(f, kExtAudioFileProperty_FileLengthFrames, &z, &total); pcm->reserve((size_t)(total + 4096) * 2);
                if (!ExtAudioFileSetProperty(f, kExtAudioFileProperty_ClientDataFormat, sizeof d, &d)) while (true) { const size_t at = pcm->size(); pcm->resize(at + 32768 * 2); AudioBufferList b{1, {{2, 32768 * 4, pcm->data() + at}}}; UInt32 n = 32768; if (ExtAudioFileRead(f, &n, &b)) n = 0; pcm->resize(at + n * 2); if (!n) break; }
                ExtAudioFileDispose(f);
            }
            const size_t first = firstBeat(*pcm); const bool good = pcm->size() / 2 > first + kPcm; if (good) { if (!known) c = listen(pcm->data() + first * 2, pcm->size() / 2 - first); pcm->erase(pcm->begin(), pcm->begin() + (ptrdiff_t)((first - kLead) * 2)); }
            g.lock(); if (!good) continue; if (!known) curves_[t] = std::move(c); have_[t] = pcm; order_.push_back(t); while (order_.size() > 1) { have_.erase(order_.front()); order_.erase(order_.begin()); } tried_track_ = nullptr; syn_.give(t, pcm);
        }
    }

    void work() {
        float tmp[kBlock * 2]; std::unique_lock g(m_);
        while (!quit_) {
            if (!running_) { cv_.wait(g, [this] { return quit_ || running_; }); continue; }
            // Faded out, and nothing but silence for long enough: let the speakers go. A device that has stopped asking is let go anyway.
            if (ending_ > 0 && (ring_.hush.load(std::memory_order_acquire) >= kHush || clockNow() - ending_ > 2.5)) { AudioUnit u = unit_; unit_ = nullptr; ending_ = 0; running_ = false; letting_ = true; g.unlock(); AudioOutputUnitStop(u); AudioUnitUninitialize(u); AudioComponentInstanceDispose(u); g.lock(); letting_ = false; cv_.notify_all(); continue; }
            uint32_t w = ring_.w.load(std::memory_order_relaxed), r = ring_.r.load(std::memory_order_acquire); int fill = (int)(w - r), want = lead_;
            if (fill < want) {
                // Keep the music on the game's beat: nudge the tempo, and jump only when far off.
                if (playing_ && !song_ && !dying_) { const double t = clockNow(); double heard = goal_ + (t - at_) * syn_.bpm() / 60 * rate_ + (fill + out_) / (double)kRate * syn_.bpm() / 60 * rate_, off = heard - syn_.beat(); if (syn_.waiting() || (std::abs(off) > 0.5 && t - jumped_ > 1)) { if (!syn_.waiting()) jumped_ = t; syn_.seek(heard); off = 0; } syn_.speed = rate_ * (1 + (float)std::clamp(off * 0.3, -0.02, 0.02)); }
                syn_.render(tmp, kBlock); if (song_) mix(*song_, tmp, playing_ && !dying_ ? gain_ * 0.8f : 0, 0.0002f, rate_); if (old_) { mix(*old_, tmp, 0, 0.00012f, 1); if (old_->g < 0.0006f) old_.reset(); }
                for (int i = 0; i < kBlock; ++i) { uint32_t k = (w + (uint32_t)i) & (kRing - 1); ring_.s[k * 2] = tmp[i * 2]; ring_.s[k * 2 + 1] = tmp[i * 2 + 1]; } ring_.w.store(w + kBlock, std::memory_order_release);
            } else { g.unlock(); std::this_thread::sleep_for(std::chrono::microseconds(2000)); g.lock(); }
        }
    }
    static void mix(Song& s, float* o, float goal, float k, float rate) { for (int i = 0; i < kBlock; ++i) { s.g += (goal - s.g) * k; float l = 0, r = 0; if (goal > 0 || s.g > 0.0005f) s.next(l, r, rate); o[i * 2] = std::clamp(o[i * 2] + l * s.g, -1.f, 1.f); o[i * 2 + 1] = std::clamp(o[i * 2 + 1] + r * s.g, -1.f, 1.f); } }

    static OSStatus pull(void* me, AudioUnitRenderActionFlags*, const AudioTimeStamp*, UInt32, UInt32 n, AudioBufferList* io) {
        Ring& q = static_cast<Player*>(me)->ring_; float* L = (float*)io->mBuffers[0].mData; float* R = io->mNumberBuffers > 1 ? (float*)io->mBuffers[1].mData : L; uint32_t r = q.r.load(std::memory_order_relaxed), w = q.w.load(std::memory_order_acquire), have = std::min<uint32_t>(w - r, n);
        // Eases in and out, so opening, closing or running dry never clicks: a tenth of a second to close, much less for the rest.
        const bool end = q.end.load(std::memory_order_acquire); float g = q.g, l = q.last[0], x = q.last[1]; uint32_t hush = q.hush.load(std::memory_order_relaxed); for (uint32_t i = 0; i < n; ++i) { const bool on = i < have; if (on) { uint32_t k = (r + i) & (kRing - 1); l = q.s[k * 2]; x = q.s[k * 2 + 1]; } g = !on ? std::max(0.f, g - 1 / 240.f) : end ? std::max(0.f, g - 1 / 5300.f) : std::min(1.f, g + 1 / 900.f); const float e = g * g * (3 - 2 * g); L[i] = l * e; R[i] = x * e; hush = g > 0 ? 0 : hush + 1; }
        q.g = g; q.last[0] = l; q.last[1] = x; q.hush.store(hush, std::memory_order_release); if (have < n && !end) q.misses.fetch_add(1, std::memory_order_relaxed); q.r.store(r + have, std::memory_order_release); return noErr;
    }
    void openOut() {
        if (tried_ > 0 && clockNow() - tried_ < 2) return; tried_ = clockNow();
        AudioComponentDescription d{kAudioUnitType_Output, kAudioUnitSubType_DefaultOutput, kAudioUnitManufacturer_Apple, 0, 0}; AudioComponent c = AudioComponentFindNext(nullptr, &d); AudioUnit u = nullptr; if (!c || AudioComponentInstanceNew(c, &u)) return;
        AudioStreamBasicDescription f{kRate, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved, 4, 1, 4, 2, 32, 0}; AURenderCallbackStruct cb{pull, this};
        if (AudioUnitSetProperty(u, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &f, sizeof f) || AudioUnitSetProperty(u, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &cb, sizeof cb) || AudioUnitInitialize(u)) { AudioComponentInstanceDispose(u); return; }
        Float64 lat = 0; UInt32 n = sizeof lat; AudioUnitGetProperty(u, kAudioUnitProperty_Latency, kAudioUnitScope_Global, 0, &lat, &n); AudioDeviceID dev = 0; n = sizeof dev; UInt32 frames = 512, dl = 0; if (!AudioUnitGetProperty(u, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &dev, &n)) { AudioObjectPropertyAddress a{kAudioDevicePropertyBufferFrameSize, kAudioObjectPropertyScopeOutput, 0}; n = 4; AudioObjectGetPropertyData(dev, &a, 0, nullptr, &n, &frames); a.mSelector = kAudioDevicePropertyLatency; n = 4; AudioObjectGetPropertyData(dev, &a, 0, nullptr, &n, &dl); }
        { std::lock_guard g(m_); ring_.w = ring_.r = 0; ring_.end = false; ring_.g = 0; ring_.hush = 0; ending_ = 0; block_ = (int)frames; out_ = (int)std::min<UInt32>(frames + dl, 24000); lead_ = std::clamp((int)frames * 2, 768, kRing - kBlock * 2); running_ = true; } cv_.notify_all(); std::this_thread::sleep_for(std::chrono::milliseconds(4));
        if (AudioOutputUnitStart(u)) { AudioUnitUninitialize(u); AudioComponentInstanceDispose(u); std::lock_guard g(m_); running_ = false; return; } std::lock_guard g(m_); unit_ = u; tried_ = 0;
    }
    void close() {                                                 // the same, but waits until it is done
        std::unique_lock g(m_); if (unit_ && ending_ == 0) { ending_ = clockNow(); ring_.end = true; } while (unit_ || letting_) { g.unlock(); std::this_thread::sleep_for(std::chrono::milliseconds(5)); g.lock(); }
    }

    Ring ring_{}; Synth syn_; mutable std::mutex m_; std::condition_variable cv_; std::thread worker_, loader_; std::string folder_; std::map<const Track*, Pcm> have_; std::map<const Track*, Curves> curves_; std::vector<const Track*> order_; const Track *want_ = nullptr, *tried_track_ = nullptr; AudioUnit unit_ = nullptr; std::unique_ptr<Song> song_, old_;
    bool quit_ = false, running_ = false, playing_ = false, allowed_ = false, dying_ = false; double goal_ = 0, at_ = 0, lastSfx_ = -9, lastWant_ = -9, tried_ = 0, jumped_ = -9, ending_ = 0; bool letting_ = false; float rate_ = 1, gain_ = 0.7f; int lead_ = 1024, out_ = 512, block_ = 512;
};
} // namespace
std::unique_ptr<AudioOut> AudioOut::make(const std::string& tracks) { return std::make_unique<Player>(tracks); }
} // namespace apo
