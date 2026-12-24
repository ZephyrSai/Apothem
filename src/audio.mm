// Apothem - sound output. A worker thread composes a few hundredths of a second ahead into a
// ring; the system's audio thread only copies from that ring. The output is closed whenever
// nothing can be heard: paused, muted, or the window in the background.
#import <AVFAudio/AVFAudio.h>
#import <AudioToolbox/AudioToolbox.h>
#include "audio.hpp"
#include <atomic>
#include <condition_variable>
#include <mutex>
#include <thread>

namespace apo {
namespace {

constexpr int kRing = 8192, kBlock = 128;                         // frames
struct Ring { float s[kRing * 2]; std::atomic<uint32_t> w{0}, r{0}; std::atomic<uint32_t> misses{0}; };

class Player final : public AudioOut {
public:
    Player() { worker_ = std::thread([this] { pthread_setname_np("apothem.sound"); pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0); work(); }); }
    ~Player() override { { std::lock_guard g(m_); quit_ = true; } cv_.notify_all(); worker_.join(); close(); }

    void music(const std::string& level, float bpm, double beat, float fade, const Cues& cues) override { std::lock_guard g(m_); if (song_) old_ = std::move(song_); syn_.track(level, bpm, beat, fade, cues); goal_ = beat; at_ = clockNow(); rate_ = 1; playing_ = true; dying_ = false; }
    bool song(const std::string& file, double at) override {
        if (![[NSFileManager defaultManager] fileExistsAtPath:@(file.c_str())]) return false;
        auto s = std::make_unique<Song>(); if (!s->open(file, at)) return false; std::lock_guard g(m_); if (song_) old_ = std::move(song_); song_ = std::move(s); syn_.ease = 0.00006f; syn_.playing = false; playing_ = true; dying_ = false; return true;
    }
    void stop() override { if (!playing_) return; std::lock_guard g(m_); playing_ = false; syn_.ease = 0.0008f; syn_.playing = false; }
    void sync(double beat, float rate, int heat, float open, bool dying, const Cues& cues) override {
        std::lock_guard g(m_); if (!playing_) { playing_ = true; if (!song_) syn_.playing = true; } goal_ = beat; at_ = clockNow(); rate_ = rate; syn_.setCues(cues); syn_.intensity = heat; syn_.open = open; syn_.braking = dying; dying_ = dying;
    }
    void sfx(Sfx s, float v) override { std::lock_guard g(m_); if (syn_.sfxGain > 0.001f) { syn_.trigger(s, v); lastSfx_ = clockNow(); } }
    void gains(float mu, float fx) override { std::lock_guard g(m_); syn_.musicGain = mu; syn_.sfxGain = fx; gain_ = mu; }
    void allow(bool on) override { { std::lock_guard g(m_); allowed_ = on; } cv_.notify_all(); }
    void tick() override {      // main thread: open or close the output
        bool want; { std::lock_guard g(m_); double t = clockNow(); want = allowed_ && ((playing_ && gain_ > 0.001f) || t - lastSfx_ < 1.5); if (want) lastWant_ = t; else if (allowed_ && t - lastWant_ < 0.6) want = unit_ != nullptr; }
        if (want && !unit_) openOut(); else if (!want && unit_) close();
    }
    bool isOpen() const override { return unit_ != nullptr; }
    uint32_t misses() const override { return ring_.misses.load(); }

private:
    static double clockNow() { return CFAbsoluteTimeGetCurrent(); }
    struct Song {                                                  // a pack's own music, read a little at a time
        ExtAudioFileRef f = nullptr; float g = 0; double pos = 0; std::vector<float> buf; int have = 0, at = 0; bool loop = true;
        bool open(const std::string& p, double t) { if (ExtAudioFileOpenURL((__bridge CFURLRef)[NSURL fileURLWithPath:@(p.c_str())], &f)) return false; AudioStreamBasicDescription d{kRate, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked, 8, 1, 8, 2, 32, 0}; if (ExtAudioFileSetProperty(f, kExtAudioFileProperty_ClientDataFormat, sizeof d, &d)) return false; AudioStreamBasicDescription s; UInt32 n = sizeof s; ExtAudioFileGetProperty(f, kExtAudioFileProperty_FileDataFormat, &n, &s); ExtAudioFileSeek(f, (SInt64)(t * s.mSampleRate)); buf.resize(4096 * 2); return true; }
        bool next(float& l, float& r) { if (at >= have) { for (int tries = 0; tries < 2; ++tries) { AudioBufferList b{1, {{2, (UInt32)(buf.size() * 4), buf.data()}}}; UInt32 n = 4096; if (ExtAudioFileRead(f, &n, &b)) return false; if (n) { have = (int)n; at = 0; break; } ExtAudioFileSeek(f, 0); } if (at >= have) return false; } l = buf[(size_t)at * 2]; r = buf[(size_t)at * 2 + 1]; ++at; return true; }
        ~Song() { if (f) ExtAudioFileDispose(f); }
    };

    void work() {
        float tmp[kBlock * 2]; std::unique_lock g(m_);
        while (!quit_) {
            if (!running_) { cv_.wait(g, [this] { return quit_ || running_; }); continue; }
            uint32_t w = ring_.w.load(std::memory_order_relaxed), r = ring_.r.load(std::memory_order_acquire); int fill = (int)(w - r), want = lead_;
            if (fill < want) {
                // Keep the music on the game's beat: nudge the tempo, and jump only when far off.
                if (playing_ && !song_ && goal_ <= kFree) syn_.speed = rate_; else if (playing_ && !song_ && !dying_) { double heard = goal_ + (clockNow() - at_) * syn_.bpm() / 60 * rate_ + (fill + out_) / (double)kRate * syn_.bpm() / 60 * rate_, off = heard - syn_.beat(); if (syn_.waiting() || std::abs(off) > 0.75) syn_.seek(heard), off = 0; syn_.speed = rate_ * (1 + (float)std::clamp(off * 0.5, -0.05, 0.05)); }
                syn_.render(tmp, kBlock); if (song_) mix(*song_, tmp, playing_ && !dying_ ? gain_ * 0.8f : 0, 0.0002f); if (old_) { mix(*old_, tmp, 0, 0.00012f); if (old_->g < 0.0006f) old_.reset(); }
                for (int i = 0; i < kBlock; ++i) { uint32_t k = (w + (uint32_t)i) & (kRing - 1); ring_.s[k * 2] = tmp[i * 2]; ring_.s[k * 2 + 1] = tmp[i * 2 + 1]; } ring_.w.store(w + kBlock, std::memory_order_release);
            } else { g.unlock(); std::this_thread::sleep_for(std::chrono::microseconds(2000)); g.lock(); }
        }
    }
    static void mix(Song& s, float* o, float goal, float k) { for (int i = 0; i < kBlock; ++i) { s.g += (goal - s.g) * k; float l = 0, r = 0; if (goal > 0 || s.g > 0.0005f) s.next(l, r); o[i * 2] = std::clamp(o[i * 2] + l * s.g, -1.f, 1.f); o[i * 2 + 1] = std::clamp(o[i * 2 + 1] + r * s.g, -1.f, 1.f); } }

    static OSStatus pull(void* me, AudioUnitRenderActionFlags*, const AudioTimeStamp*, UInt32, UInt32 n, AudioBufferList* io) {
        Ring& q = static_cast<Player*>(me)->ring_; float* L = (float*)io->mBuffers[0].mData; float* R = io->mNumberBuffers > 1 ? (float*)io->mBuffers[1].mData : L; uint32_t r = q.r.load(std::memory_order_relaxed), w = q.w.load(std::memory_order_acquire), have = std::min<uint32_t>(w - r, n);
        for (uint32_t i = 0; i < have; ++i) { uint32_t k = (r + i) & (kRing - 1); L[i] = q.s[k * 2]; R[i] = q.s[k * 2 + 1]; } for (uint32_t i = have; i < n; ++i) L[i] = R[i] = 0; if (have < n) q.misses.fetch_add(1, std::memory_order_relaxed); q.r.store(r + have, std::memory_order_release); return noErr;
    }
    void openOut() {
        if (tried_ > 0 && clockNow() - tried_ < 2) return; tried_ = clockNow();
        AudioComponentDescription d{kAudioUnitType_Output, kAudioUnitSubType_DefaultOutput, kAudioUnitManufacturer_Apple, 0, 0}; AudioComponent c = AudioComponentFindNext(nullptr, &d); AudioUnit u = nullptr; if (!c || AudioComponentInstanceNew(c, &u)) return;
        AudioStreamBasicDescription f{kRate, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved, 4, 1, 4, 2, 32, 0}; AURenderCallbackStruct cb{pull, this};
        if (AudioUnitSetProperty(u, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &f, sizeof f) || AudioUnitSetProperty(u, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &cb, sizeof cb) || AudioUnitInitialize(u)) { AudioComponentInstanceDispose(u); return; }
        Float64 lat = 0; UInt32 n = sizeof lat; AudioUnitGetProperty(u, kAudioUnitProperty_Latency, kAudioUnitScope_Global, 0, &lat, &n); AudioDeviceID dev = 0; n = sizeof dev; UInt32 frames = 512, dl = 0; if (!AudioUnitGetProperty(u, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &dev, &n)) { AudioObjectPropertyAddress a{kAudioDevicePropertyBufferFrameSize, kAudioObjectPropertyScopeOutput, 0}; n = 4; AudioObjectGetPropertyData(dev, &a, 0, nullptr, &n, &frames); a.mSelector = kAudioDevicePropertyLatency; n = 4; AudioObjectGetPropertyData(dev, &a, 0, nullptr, &n, &dl); }
        { std::lock_guard g(m_); ring_.w = ring_.r = 0; out_ = (int)std::min<UInt32>(frames + dl, 24000); lead_ = std::clamp((int)frames * 2, 768, kRing - kBlock * 2); running_ = true; } cv_.notify_all(); std::this_thread::sleep_for(std::chrono::milliseconds(4));
        if (AudioOutputUnitStart(u)) { AudioUnitUninitialize(u); AudioComponentInstanceDispose(u); std::lock_guard g(m_); running_ = false; return; } unit_ = u; tried_ = 0;
    }
    void close() { if (!unit_) return; AudioOutputUnitStop(unit_); AudioUnitUninitialize(unit_); AudioComponentInstanceDispose(unit_); unit_ = nullptr; std::lock_guard g(m_); running_ = false; }

    Ring ring_{}; Synth syn_; std::mutex m_; std::condition_variable cv_; std::thread worker_; AudioUnit unit_ = nullptr; std::unique_ptr<Song> song_, old_;
    bool quit_ = false, running_ = false, playing_ = false, allowed_ = false, dying_ = false; double goal_ = 0, at_ = 0, lastSfx_ = -9, lastWant_ = -9, tried_ = 0; float rate_ = 1, gain_ = 0.7f; int lead_ = 1024, out_ = 512;
};
} // namespace
std::unique_ptr<AudioOut> AudioOut::make() { return std::make_unique<Player>(); }
} // namespace apo
