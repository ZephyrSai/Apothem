// Runs the real sound code against a pretend sound device. Nothing is ever sent to the speakers.
#import <AVFAudio/AVFAudio.h>
#import <AudioToolbox/AudioToolbox.h>
#include <atomic>
#include <condition_variable>
#include <cstdio>
#include <filesystem>
#include <mutex>
#include <thread>
#include "../src/game.hpp"
#define private public
#include "../src/synth.hpp"
#undef private
static AURenderCallbackStruct gCb; static std::thread gDev; static std::atomic<bool> gOn{false}; static std::vector<float> gTape; static std::atomic<int> gOpens{0}, gCloses{0}; static float gPeak = 0, gLoud = 0;
static AudioComponent F_Find(AudioComponent, const AudioComponentDescription*) { return (AudioComponent)1; } static OSStatus F_New(AudioComponent, AudioUnit* u) { *u = (AudioUnit)2; return 0; } static OSStatus F_Ok(AudioUnit) { return 0; }
static OSStatus F_Set(AudioUnit, AudioUnitPropertyID p, AudioUnitScope, AudioUnitElement, const void* d, UInt32) { if (p == kAudioUnitProperty_SetRenderCallback) gCb = *(const AURenderCallbackStruct*)d; return 0; } static OSStatus F_Get(AudioUnit, AudioUnitPropertyID p, AudioUnitScope, AudioUnitElement, void* d, UInt32*) { if (p == kAudioUnitProperty_Latency) *(Float64*)d = 0; else *(AudioDeviceID*)d = 7; return 0; }
static OSStatus F_Obj(AudioObjectID, const AudioObjectPropertyAddress* a, UInt32, const void*, UInt32*, void* d) { *(UInt32*)d = a->mSelector == kAudioDevicePropertyBufferFrameSize ? 512 : 300; return 0; }
static OSStatus F_Start(AudioUnit) { ++gOpens; gOn = true; gDev = std::thread([] { auto next = std::chrono::steady_clock::now(); std::vector<float> L(512), R(512); while (gOn) { struct { UInt32 n; AudioBuffer b[2]; } io{2, {{1, 2048, L.data()}, {1, 2048, R.data()}}}; gCb.inputProc(gCb.inputProcRefCon, nullptr, nullptr, 0, 512, (AudioBufferList*)&io); float s = 0; for (int i = 0; i < 512; ++i) { gPeak = std::max({gPeak, std::abs(L[(size_t)i]), std::abs(R[(size_t)i])}); s += L[(size_t)i] * L[(size_t)i]; gTape.push_back(L[(size_t)i]); gTape.push_back(R[(size_t)i]); } gLoud = gLoud * 0.9f + std::sqrt(s / 512) * 0.1f; next += std::chrono::nanoseconds(512000000000ll / 48000); std::this_thread::sleep_until(next); } }); return 0; }
static OSStatus F_Stop(AudioUnit) { ++gCloses; gOn = false; if (gDev.joinable()) gDev.join(); return 0; }
#define AudioComponentFindNext F_Find
#define AudioComponentInstanceNew F_New
#define AudioUnitSetProperty F_Set
#define AudioUnitGetProperty F_Get
#define AudioUnitInitialize F_Ok
#define AudioUnitUninitialize F_Ok
#define AudioComponentInstanceDispose(u) F_Ok((AudioUnit)(u))
#define AudioObjectGetPropertyData F_Obj
#define AudioOutputUnitStart F_Start
#define AudioOutputUnitStop F_Stop
#define private public
#include "../src/audio.mm"
#undef private
using namespace apo;
struct NoDraw : Renderer { void configure(int, int, bool, const Settings&) override {} void begin() override {} void world(const Sim&, const Look&, const Settings&) override {} float width() const override { return 1280; } void rect(float, float, float, float, Col) override {} void quad(V2, V2, V2, V2, Col, Col) override {} void line(V2, V2, float, Col) override {} void arc(V2, float, float, float, float, Col) override {} float text(Font, float, float x, float, const std::string&, Col, float, float, bool) override { return x; } float measure(Font, float, const std::string& t, float, bool) override { return t.size() * 9.f; } void draw(void*, void*) override {} void releasePost() override {} };
static int fails = 0; static void ok(bool v, const char* n, double x = 0) { printf("%s %s (%.4f)\n", v ? "ok  " : "FAIL", n, x); fails += !v; }
int main(int argc, char** argv) { setvbuf(stdout, nullptr, _IONBF, 0); @autoreleasepool {
    std::string packs = argv[1], out = argv[2], part = argc > 3 ? argv[3] : "all"; const bool every = part == "all";      // audiotest <packs> <folder> [beat|flow|switch|own|all] [own music file for golden ratio]
    std::filesystem::remove_all(out + "/at"); NoDraw r; Player p; Game g(r, p, out + "/at", {packs}); g.set.welcomed = true; g.go(Screen::Menu); p.gains(0.7f, 0.8f); p.allow(true); auto t0 = std::chrono::steady_clock::now(); auto now = [&] { return std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count() + 10; };
    double worst = 0, sum = 0; int cnt = 0; auto run = [&](double s, bool measure = false) { double end = now() + s, begin = now(); while (now() < end) { double t = now(); g.update(t); p.tick(); if (getenv("GAPS") && measure && t - begin < 0.4) { std::lock_guard l(p.m_); printf("  %.3f goal %.3f beat %.3f fill %d out %d wait %d tick %ld frame %.1f ms\n", t - begin, p.goal_, p.syn_.beat(), (int)(p.ring_.w - p.ring_.r), p.out_, (int)p.syn_.waiting(), (long)g.sim()->ticks, (now() - t) * 1000); }
        if (measure && t - begin > 1.2) { std::lock_guard l(p.m_); int fill = (int)(p.ring_.w - p.ring_.r); double heard = p.syn_.beat() - (fill + p.out_) / 48000.0 * p.syn_.bpm() / 60 * p.rate_, want = p.goal_ + (Player::clockNow() - p.at_) * p.syn_.bpm() / 60 * p.rate_, ms = std::abs(heard - want) * 60000 / p.syn_.bpm(); if (ms > 18 && getenv("GAPS")) printf("  %.3f s: %.1f ms  goal beat %.3f, bpm %.1f, speed %.3f\n", t - begin, (heard - want) * 60000 / p.syn_.bpm(), p.goal_, p.syn_.bpm(), p.syn_.speed); worst = std::max(worst, ms); sum += ms; ++cnt; } std::this_thread::sleep_for(std::chrono::milliseconds(8)); } };
    run(1.5); ok(p.isOpen() && gLoud > 0.005, "menu music plays", gLoud);
    if (every || part == "beat") { g.open(0, 5, 0); g.autoplay = true; g.begin(3); run(9, true); ok(worst < 22, "music stays on the game's beat: worst gap in ms (device blocks are 10.7 ms)", worst); ok(sum / std::max(1, cnt) < 6, "average gap in ms", sum / std::max(1, cnt)); ok(gLoud > 0.02, "level music plays", gLoud); }
    if (every || part == "flow") { g.open(0, 5, 0); g.autoplay = true; g.begin(3); run(2); g.autoplay = false; g.key(Key::Back, true, now()); run(2.4); ok(g.screen == Screen::Paused && !p.isOpen(), "paused: sound is closed"); g.key(Key::Act, true, now()); run(1.2); ok(p.isOpen(), "carry on: sound opens again"); p.allow(false); run(0.1); ok(!p.isOpen(), "window in the background: sound is closed at once"); p.allow(true); run(0.6); ok(p.isOpen(), "back in front: sound opens again");
    p.gains(0, 0); run(2.2); ok(!p.isOpen(), "both volumes at zero: sound is closed"); p.gains(0.7f, 0.8f); run(0.5); while (g.screen == Screen::Play) run(0.3); run(2); ok(g.screen == Screen::Dead, "run ends"); double after = gLoud; ok(after < 0.05, "music sinks away after the end", after); }
    // Flicking through levels must not restart the music; resting on one blends the old song out and the new one in.
    if (every || part == "switch") { g.go(Screen::Menu); g.open(0, 0, 0); run(2.5); auto now_ = [&] { std::lock_guard l(p.m_); return p.syn_.band_[p.syn_.cur_].song->id; }; auto gains = [&] { std::lock_guard l(p.m_); return std::pair(p.syn_.band_[p.syn_.cur_].gain, p.syn_.band_[p.syn_.cur_ ^ 1].gain); }; std::string was = now_(); bool kept = true; size_t from = gTape.size();
      for (int i = 0; i < 6; ++i) { g.key(Key::Right, true, now()); g.key(Key::Right, false, now()); run(0.2); kept &= now_() == was; } ok(kept, "flicking through six levels: the music carries on"); std::vector<std::pair<float, float>> v; double t = now(), began = 0; while (now() - t < 3.2) { run(0.02); if (now_() != was && !began) began = now() - t; if (began) v.push_back(gains()); }
      ok(now_() == std::string(kLevels[6].id), "the level you stop on gets its own song"); float step = 0; int both = 0; for (size_t i = 1; i < v.size(); ++i) { step = std::max({step, std::abs(v[i].first - v[i - 1].first), std::abs(v[i].second - v[i - 1].second)}); both += v[i].first > 0.05f && v[i].second > 0.05f; } ok(began > 0.2 && began < 0.6, "it waits until you stop, seconds", began); ok(step < 0.09f, "biggest change of level in 20 ms", step); ok(both > 25, "steps of 20 ms with both songs audible", both);
      std::string held = now_(); g.key(Key::Right, true, now()); run(0.2); g.key(Key::Left, true, now()); double b0; { std::lock_guard l(p.m_); b0 = p.syn_.beat(); } run(1.2); { double d; { std::lock_guard l(p.m_); d = p.syn_.beat() - b0; } if (getenv("GAPS")) printf("  now %s, held %s, goal %.2f, rate %.2f speed %.2f\n", now_().c_str(), held.c_str(), p.goal_, p.rate_, p.syn_.speed); ok(now_() == held && std::abs(d - 1.2 * p.syn_.bpm() / 60) < 0.8, "there and back again: the same song never stopped", d); }
      AVAudioFormat* f = [[AVAudioFormat alloc] initWithCommonFormat:AVAudioPCMFormatFloat32 sampleRate:48000 channels:2 interleaved:YES]; AVAudioFile* w = [[AVAudioFile alloc] initForWriting:[NSURL fileURLWithPath:@((out + "/switch.wav").c_str())] settings:f.settings commonFormat:AVAudioPCMFormatFloat32 interleaved:YES error:nil]; AVAudioFrameCount n = (AVAudioFrameCount)((gTape.size() - from) / 2); AVAudioPCMBuffer* b = [[AVAudioPCMBuffer alloc] initWithPCMFormat:f frameCapacity:n]; b.frameLength = n; memcpy(b.floatChannelData[0], gTape.data() + from, n * 8); [w writeFromBuffer:b error:nil]; }
    if (argc > 4) { std::filesystem::create_directories(out + "/at/Music"); std::filesystem::copy_file(argv[4], out + "/at/Music/" + std::filesystem::path(argv[4]).filename().string()); }
    if (argc > 4) { g.go(Screen::Menu); g.open(1, 9, 0); g.autoplay = true; g.begin(1); run(2.5); ok(p.song_ != nullptr && gLoud > 0.01, "your own copy of a pack's music plays", gLoud); g.autoplay = false; g.key(Key::Back, true, now()); run(0.3); g.key(Key::Back, true, now()); g.open(0, 1, 0); run(4.5); ok(!p.song_ && !p.old_ && gLoud > 0.005, "and hands back to the game's music", gLoud); }
    ok(gPeak < 0.95f, "never clips", gPeak); ok(p.misses() <= 2, "no gaps in the sound", p.misses()); p.allow(false); p.tick(); ok(gOpens == gCloses, "every open was closed", gOpens);
    AVAudioFormat* f = [[AVAudioFormat alloc] initWithCommonFormat:AVAudioPCMFormatFloat32 sampleRate:48000 channels:2 interleaved:YES]; AVAudioFile* w = [[AVAudioFile alloc] initForWriting:[NSURL fileURLWithPath:@((out + "/session.wav").c_str())] settings:f.settings commonFormat:AVAudioPCMFormatFloat32 interleaved:YES error:nil]; AVAudioPCMBuffer* b = [[AVAudioPCMBuffer alloc] initWithPCMFormat:f frameCapacity:(AVAudioFrameCount)(gTape.size() / 2)]; b.frameLength = b.frameCapacity; memcpy(b.floatChannelData[0], gTape.data(), gTape.size() * 4); [w writeFromBuffer:b error:nil];
    printf("sound: %s\n", fails ? "FAILED" : "passed"); return fails; } }
