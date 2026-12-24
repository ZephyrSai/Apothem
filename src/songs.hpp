// Apothem - the songs as notes, and what a song is doing at any beat, so the picture and the sound follow the same notes.
#pragma once
#include "core.hpp"

namespace apo {

enum Lane : uint8_t { LKick, LSnare, LClap, LHat, LOpen, LPerc, LBass, LKeys, LLead, LAlt, LPad, LaneCount };
struct Cell { uint8_t kind = 0; int8_t v = 0; bool sharp = false, slide = false; };      // 0 rest, 1 hold, 2 play
struct Song {
    std::string id; int root = 69, scale = 0, kit = 0, bass = 0, lead = 0, alt = 0, keys = 0, pad = -1, echo = 3, wob = 2, fill = 0; float swing = 0, duck = 0.4f, room = 0.15f, vol = 1, tune = 1; bool seven = false;
    struct Part { int chord[4]{1, 1, 1, 1}; std::vector<Cell> lane[LaneCount]; }; std::vector<Part> parts;
};
const std::vector<Song>& allSongs();
const Song& songFor(const std::string& level);  // a level's own song, or a steady pick for levels added later

// A cue says "from this beat, play this part". Every evolution of a level is a cue, so the song changes at the same instant as the picture.
struct Cue { double beat = 0; int part = 0, lv = 0; bool operator==(const Cue&) const = default; };
using Cues = std::vector<Cue>;
inline const Cue& cueAt(const Cues& q, int64_t step) { const Cue* c = &q[0]; for (const Cue& x : q) if ((double)step >= x.beat * 4) c = &x; return *c; }
inline int levelOf(const Cues& q, double beat) { return cueAt(q, (int64_t)std::floor(beat * 4 + 1e-6)).lv; }
inline bool kickCell(const Song& s, const Song::Part& q, int barIn, int i) {
    auto& c = q.lane[LKick]; bool on = !c.empty() && c[(size_t)((barIn * 16 + i) % (int)c.size())].kind == 2, fill = barIn == 7 && i >= 8; if (fill && s.fill == 3 && (i == 8 || i == 10 || i >= 12)) return true; return on && !(fill && (s.fill == 0 || (s.fill == 2 && i >= 12)));
}

class Pulse {
public:
    float kick = 0, snare = 0, lead = 0, bass = 0; int note = 0;
    void read(const Song& song, double beat, const Cues& cues) {
        const double at = beat * 4 + 1e-6; const int64_t k = (int64_t)std::floor(at); if (k < step_ || k > step_ + 32 || &song != song_ || cues != cues_) { hit_[0] = hit_[1] = hit_[2] = hit_[3] = -99; step_ = k - 17; song_ = &song; cues_ = cues; }
        while (step_ < k) {
            const int64_t j = ++step_; const Cue& c = cueAt(cues, j); const int64_t r = j - (int64_t)(c.beat * 4); if (r < 0 || song.parts.empty()) continue; const int64_t bar = r >> 4; const int i = (int)(r & 15), in = (int)(bar & 7); const auto& q = song.parts[(size_t)((c.part + (bar >> 3)) % (int64_t)song.parts.size())];
            auto cell = [&](Lane l) { auto& x = q.lane[l]; return x.empty() ? Cell{} : x[(size_t)((in * 16 + i) % (int)x.size())]; }; if (kickCell(song, q, in, i)) hit_[0] = (double)j; if ((cell(LSnare).kind == 2 && cell(LSnare).v != 60) || cell(LClap).kind == 2) hit_[1] = (double)j; if (cell(LBass).kind == 2) hit_[3] = (double)j; Cell l = cell(LLead).kind == 2 ? cell(LLead) : cell(LAlt); if (l.kind == 2) { hit_[2] = (double)j; note = l.v; }
        }
        auto env = [&](double h, double d) { return h < -90 ? 0.f : (float)std::exp(-(at - h) * d); }; kick = env(hit_[0], 1.05); snare = env(hit_[1], 0.95); lead = env(hit_[2], 0.62); bass = env(hit_[3], 0.8);
    }
private:
    double hit_[4]{-99, -99, -99, -99}; int64_t step_ = -1000000; const Song* song_ = nullptr; Cues cues_;
};
struct Tune { const Song* song = nullptr; double beat = 0; const Cues* cues = nullptr; int lv = 0; };      // what the view needs to know about the music

} // namespace apo
