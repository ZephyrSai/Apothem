// Apothem - which credited track each level plays, and what the bass, drums and melody are doing at any beat, so the
// picture moves with what is heard.
#pragma once
#include "core.hpp"
#include <memory>

namespace apo {

constexpr int kPcm = 44100, kHop = 441, kLead = 1323;       // the tracks' own rate; 100 looks a second; the little that is kept before the first beat
struct Track { std::string id; float bpm = 120; int beats = 0, root = 57; bool major = false; std::vector<int> starts; std::string by, page, title; };
struct Pick { const Track* track = nullptr; std::vector<int> starts; };
const std::vector<Track>& allTracks();
Pick tuneFor(const std::string& level);         // levels added later get a steady pick; two levels that share a track start at different places in it

using Samples = std::vector<int16_t>;           // left and right in turn; the first beat is kLead frames in
using Curves = std::vector<uint8_t>;            // five values, 100 times a second: bass hits, drum hits, how much bass, melody hits, how high the melody is
size_t firstBeat(const Samples& d);             // the file begins with a click; the first beat is exactly 0.2 seconds after it
Curves listen(const int16_t* d, size_t frames);

// A cue says "at this beat the level reaches this evolution".
struct Cue { double beat = 0; int lv = 0; };
using Cues = std::vector<Cue>;
inline int levelOf(const Cues& q, double beat) { int lv = q[0].lv; for (const Cue& c : q) if (beat + 1e-6 >= c.beat) lv = c.lv; return lv; }

struct Tune { const Track* track = nullptr; double from = 0; const Curves* curves = nullptr; double beat = 0; int lv = 0; };      // what the view needs to know about the music

// What to do with the picture right now. Without a track, or before it has loaded, a plain beat stands in.
struct Pulse {
    float kick = 0, snare = 0, bass = 0, lead = 0; int note = 0;
    void read(const Tune& t) {
        if (!t.curves || !t.track || t.curves->size() < 5) { const double b = std::floor(t.beat); const float f = (float)(t.beat - b); kick = std::exp(-3.6f * f); snare = (int64_t)b & 1 ? 0.7f * std::exp(-4 * f) : 0; bass = 0.6f * std::exp(-1.8f * f); lead = 0; note = (int)((int64_t)b % 24 + 24) % 24; return; }
        const Curves& c = *t.curves; const size_t n = c.size() / 5; double at = std::fmod(t.from + t.beat, t.track->beats); if (at < 0) at += t.track->beats; at *= 6000.0 / t.track->bpm; const size_t i = std::min(n - 1, (size_t)at), j = std::min(n - 1, i + 1); const float f = (float)(at - std::floor(at));
        auto get = [&](size_t q) { return mix((float)c[i * 5 + q], (float)c[j * 5 + q], f) / 255; }; kick = get(0); snare = get(1); bass = get(2); lead = get(3); note = c[i * 5 + 4];
    }
};

} // namespace apo
