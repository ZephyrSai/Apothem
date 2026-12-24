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

struct Tune { const Track* track = nullptr; double from = 0; const Curves* curves = nullptr; double beat = 0; int lv = 0; float bpm = 120; };      // what the view needs to know about the music

// The main beat as one soft swell. It rises over an eighth of a second, is fullest exactly on the beat, and has sunk away before the next
// one starts. Fast tracks swell on every other beat, so it never comes more than about 2.4 times a second, and no single hit can make the picture jump.
struct Pulse {
    float beat = 0, lead = 0; int note = 0;
    static float swell(double x) { return x <= 0 ? 0 : x >= 1 ? 1 : (float)(0.5 - 0.5 * std::cos(M_PI * x)); }
    void read(const Tune& t, float dt) {
        const int every = t.bpm > 140 ? 2 : 1; const double gap = every * 60.0 / t.bpm, all = (t.from + t.beat) / every, at = (all - std::floor(all)) * gap, rise = std::min(0.125, gap * 0.4); const bool up = at > gap - rise; const int64_t main = ((int64_t)std::floor(all) + (up ? 1 : 0)) * every;
        const float e = up ? swell(1 - (gap - at) / rise) : swell(1 - at / std::min(0.6, gap - rise)); float hard = 0.6f, sung = 0; auto wrap = [](int64_t v, int64_t n) { v %= n; return v < 0 ? v + n : v; };
        if (t.curves && t.track && t.curves->size() >= 5) { const Curves& q = *t.curves; const int n = (int)(q.size() / 5), c = (int)std::lround((double)wrap(main, t.track->beats) * 6000 / t.track->bpm); hard = 0; for (int i = std::max(0, c - 8); i <= std::min(n - 1, c + 8); ++i) { hard = std::max(hard, q[(size_t)i * 5] / 255.f); sung = std::max(sung, q[(size_t)i * 5 + 3] / 255.f); } note = q[(size_t)std::min(n - 1, c + 4) * 5 + 4]; } else note = (int)wrap(main, 24);
        beat = approach(beat, e * (0.4f + 0.6f * hard) * (wrap(main, 4) == 0 ? 1 : 0.85f), 45, dt); lead = approach(lead, e * sung, 45, dt);
    }
};

} // namespace apo
