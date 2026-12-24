// Apothem - plays the tracks at each level's tempo and makes the sound effects.
#pragma once
#include "tracks.hpp"

namespace apo {

constexpr int kRate = 48000, kBlk = 32;        // sound is worked out in blocks of 32 samples
using Pcm = std::shared_ptr<const Samples>;

// One track being played: at the level's tempo, from the level's place in it, round and round.
struct Deck {
    const Track* track = nullptr; Pcm pcm; float bpm = 120, gain = 0, goal = 0, slope = 1; double beat = 0, from = 0;
    void start(const Track* t, Pcm p, float b, double at, double where) { track = t; bpm = b; beat = at; from = where; per_ = 60.0 / t->bpm * kPcm; put(std::move(p)); }
    void put(Pcm p) { pcm = std::move(p); x_ = 0; in_ = 0; if (pcm) pos_ = at(beat); }
    void seek(double b) { beat = b; if (pcm) { old_ = pos_; x_ = 1; pos_ = at(b); } }     // every jump, and the join where the track goes round, blends over 15 thousandths of a second
    void render(float* L, float* R, float rate);        // adds one block
private:
    double at(double b) const { double m = std::fmod(from + b, track->beats); return kLead + (m < 0 ? m + track->beats : m) * per_; }
    double per_ = 1, pos_ = 0, old_ = 0; float x_ = 0, in_ = 0;
};

class Synth {
public:
    void track(const Track* t, Pcm pcm, float bpm, double startBeat, float fade, double from);          // blends into a track over `fade` seconds
    void give(const Track* t, const Pcm& pcm) { if (next_.on && next_.track == t) next_.pcm = pcm; for (Deck& d : deck_) if (d.track == t && !d.pcm) d.put(pcm); }      // a track has loaded
    void trigger(Sfx s, float value);
    void render(float* stereo, int frames);     // frames: a multiple of kBlk
    float musicGain = 0.7f, sfxGain = 0.8f, open = 1, speed = 1; bool playing = false, braking = false; float ease = 0.0008f;     // how fast the music opens or closes as a whole
    double beat() const { return next_.on ? next_.beat : deck_[cur_].beat; } void seek(double b) { if (next_.on) next_.beat = b; else deck_[cur_].seek(b); } float bpm() const { return next_.on ? next_.bpm : deck_[cur_].bpm; } bool waiting() const { return next_.on; }
private:
    struct Shot { Sfx kind = Sfx::Count; float t = 0, v = 0, ph = 0, ph2 = 0, lp = 0; };
    float note(int degree, int octave) const; void sfx(float& l, float& r); float noise() { ns_ ^= ns_ << 13; ns_ ^= ns_ >> 17; ns_ ^= ns_ << 5; return (float)(int32_t)ns_ * 4.656612e-10f; }
    Deck deck_[2]; int cur_ = 0; struct { bool on = false; const Track* track = nullptr; Pcm pcm; float bpm = 120, fade = 0; double beat = 0, from = 0; } next_; int root_ = 57; bool major_ = false;
    std::array<Shot, 14> shots_; int shotAt_ = 0; uint32_t ns_ = 0x2545F491; float lp_[4]{}, open_ = 1, mg_ = 0, brake_ = 1, graze_ = 0, oldRate_ = 1;
};

} // namespace apo
