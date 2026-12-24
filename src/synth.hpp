// Apothem - music and sound effects, played live. There are no audio files in the game: songs.inc
// holds the notes of each song and this file holds the instruments, drum kits, echo and room.
#pragma once
#include "core.hpp"

namespace apo {

constexpr int kRate = 48000, kBlk = 32;        // sound is worked out in blocks of 32 samples

enum Lane : uint8_t { LKick, LSnare, LClap, LHat, LOpen, LPerc, LBass, LKeys, LLead, LAlt, LPad, LaneCount };
struct Cell { uint8_t kind = 0; int8_t v = 0; bool sharp = false, slide = false; };      // 0 rest, 1 hold, 2 play
struct Song {
    std::string id; int root = 69, scale = 0, kit = 0, bass = 0, lead = 0, alt = 0, keys = 0, pad = -1, echo = 3, wob = 2, fill = 0; float swing = 0, duck = 0.4f, room = 0.15f, vol = 1, tune = 1; bool seven = false;
    struct Part { int chord[4]{1, 1, 1, 1}; std::vector<Cell> lane[LaneCount]; }; std::vector<Part> parts;
};
const std::vector<Song>& allSongs();
const Song& songFor(const std::string& level);  // a level's own song, or a steady pick for levels added later

struct Svf { float a = 0, b = 0; };
struct Voice { float ph[7]{}, f = 220, ft = 220, t = 9, rt = 9, left = 0, e = 0, vel = 1, lfo = 0; int n = 0; bool on = false; Svf lo[2], fo[3]; };

// One song being played.
class Band {
public:
    Band() : del_(2 * 32768), rev_(4 * 4096) {}
    void start(const Song& s, float bpm, double beat);
    void render(float* L, float* R, float key, float rate, int heat, bool drop);            // adds one block
    void seek(double b) { beat = b; last_ = (int64_t)std::floor(b * 4 + 1e-6); }
    double beat = 0; float bpm = 120, gain = 0, goal = 0, slope = 1; const Song* song = nullptr;
private:
    struct Hit { float t = 9, ph = 0, ph2 = 0, a = 0, x = 0, y = 0, z = 0, vel = 0, p = 1; int k = 0; };
    void step(int64_t k, int heat, float stepSec); void play(Voice& v, int patch, float hz, float sec, float vel, bool slide);
    void voice(Voice& v, int patch, float key, float level, float pan, float duck, float bright); void drums(int heat);
    float hz(int degree, int octave, bool sharp = false) const; float noise() { ns_ ^= ns_ << 13; ns_ ^= ns_ >> 17; ns_ ^= ns_ << 5; return (float)(int32_t)ns_ * 4.656612e-10f; }
    int64_t last_ = -1; int chord_ = 1, barIn_ = 0; float chordHz_[8]{}; uint32_t ns_ = 0x12345678;
    Voice bass_, lead_, alt_, keys_[4], pad_[4]; int keyAt_ = 0; Hit kick_, snare_, clap_, hat_, open_, perc_, crash_, rise_; float duck_ = 0, duckS_ = 0;
    float dry_[2][kBlk], echo_[2][kBlk], room_[2][kBlk]; std::vector<float> del_, rev_; int dp_ = 0, rp_ = 0; float dl_[2]{}, rl_[4]{}, ap_[2][512]{}; int apAt_ = 0; float hatHold_ = 0, nl_[3]{}, tl_[2]{};
};

class Synth {
public:
    Synth(); 
    void track(const std::string& level, float bpm, double startBeat, float fade);          // blends into a level's song over `fade` seconds
    void trigger(Sfx s, float value);
    void render(float* stereo, int frames);     // frames: a multiple of kBlk
    float musicGain = 0.7f, sfxGain = 0.8f, open = 1, speed = 1; int intensity = 0; bool playing = false, braking = false; float ease = 0.0008f;     // how fast the music opens or closes as a whole
    double beat() const { return next_.on ? next_.beat : band_[cur_].beat; } void seek(double b) { if (next_.on) next_.beat = b; else band_[cur_].seek(b); } float bpm() const { return next_.on ? next_.bpm : band_[cur_].bpm; } bool waiting() const { return next_.on; }
private:
    struct Shot { Sfx kind = Sfx::Count; float t = 0, v = 0, ph = 0, ph2 = 0, lp = 0; };
    float note(int degree, int octave) const; void sfx(float& l, float& r); float noise() { ns_ ^= ns_ << 13; ns_ ^= ns_ >> 17; ns_ ^= ns_ << 5; return (float)(int32_t)ns_ * 4.656612e-10f; }
    Band band_[2]; int cur_ = 0; struct { bool on = false; const Song* song = nullptr; float bpm = 120, fade = 0; double beat = 0; } next_;
    std::array<Shot, 14> shots_; int shotAt_ = 0; uint32_t ns_ = 0x2545F491; float lp_[4]{}, open_ = 1, mg_ = 0, brake_ = 1, graze_ = 0, oldRate_ = 1, oldKey_ = 1;
};

} // namespace apo
