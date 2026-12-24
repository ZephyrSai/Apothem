#include "synth.hpp"

namespace apo {

constexpr float kDt = 1.f / kRate, kBt = kBlk * kDt;
static inline float sin1(float p) { p -= std::floor(p); p = p * 2 - 1; float y = 4 * p * (1 - std::abs(p)); return -(0.225f * (y * std::abs(y) - y) + y); }     // sine of p turns
static inline float blep(float t, float dt) { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; }
static inline float soft(float x) { return x / (1.f + std::abs(x) * 0.55f); }
static inline float bend(float x) { return x * (27 + x * x) / (27 + 9 * x * x); }              // close to tanh up to 3
static inline float knee(float x) { float a = std::abs(x); if (a <= 0.62f) return x; float y = 0.62f + 0.36f * std::tanh((a - 0.62f) / 0.36f); return x < 0 ? -y : y; }     // straight until loud, then rounds off
static inline float limit(float x) { return x > 3 ? 1.f : x < -3 ? -1.f : bend(x); }

// ---------------------------------------------------------------- instruments
enum Wave : uint8_t { Sine, Tri, Saw, Pulse, Sync, Organ };
enum Extra : uint8_t { Fifth = 1, Vowel = 2, Breath = 4, Chip = 8, Wobble = 16 };
struct Patch {
    const char* id; Wave w; int uni; float det, duty, pwm, sub, fmR, fmI, fmD; float cut, env, dec, res; float a, d, s, r; float vib, glide, bend, drive, gain; int extra; float echo, room;
};
static const Patch kPatch[] = {
    // name     wave   n  detune duty  pwm  sub   fm ratio depth decay | cutoff sweep speed reso | attack decay sustain release | vib glide bend drive gain extra echo room
    {"tri",     Tri,   1, 0,     0,    0,   0,    0, 0, 0,               0, 0, 0, 0,              0.002f, 2, 0.75f, 70,          0, 0, 0, 1, 0.95f, 0, 0, 0.02f},
    {"pulse",   Pulse, 1, 0,     0.25f,0.1f,0.5f, 0, 0, 0,               350, 2600, 14, 0.3f,     0.002f, 4, 0.6f, 60,           0, 0, 0, 1.3f, 0.72f, 0, 0, 0},
    {"saw",     Saw,   2, 0.005f,0,    0,   0.5f, 0, 0, 0,               260, 2400, 11, 0.4f,     0.002f, 4, 0.55f, 55,          0, 0, 0, 1.7f, 0.66f, 0, 0, 0},
    {"reese",   Saw,   3, 0.014f,0,    0,   0.6f, 0, 0, 0,               700, 500, 1.5f, 0.15f,   0.006f, 0.5f, 0.9f, 30,        0, 0, 0, 2.2f, 0.55f, 0, 0, 0},
    {"wob",     Saw,   2, 0.008f,0,    0,   0.55f,0, 0, 0,               170, 3400, 0, 0.6f,      0.004f, 0.3f, 0.95f, 30,       0, 0, 0, 2.6f, 0.52f, Wobble, 0, 0.04f},
    {"sub",     Sine,  1, 0,     0,    0,   0,    1, 0.08f, 0,           0, 0, 0, 0,              0.003f, 1.1f, 0.35f, 14,       0, 0.03f, 12, 3.4f, 0.62f, 0, 0, 0},
    {"slap",    Sine,  1, 0,     0,    0,   0.35f,1, 0.42f, 16,          3800, 0, 0, 0.1f,        0.001f, 7, 0.3f, 70,           0, 0, 0, 1.6f, 0.86f, 0, 0, 0.03f},
    {"org",     Organ, 1, 0,     0,    0,   0.2f, 0, 0, 0,               0, 0, 0, 0,              0.002f, 5, 0.6f, 60,           0, 0, 0, 1.3f, 0.72f, 0, 0, 0},
    {"fm",      Sine,  1, 0,     0,    0,   0.5f, 2, 0.5f, 22,           0, 0, 0, 0,              0.001f, 8, 0.3f, 60,           0, 0, 5, 1.4f, 0.80f, 0, 0, 0},
    {"chug",    Saw,   2, 0.006f,0,    0,   0.5f, 0, 0, 0,               500, 1800, 9, 0.2f,      0.002f, 7, 0.35f, 80,          0, 0, 0, 4, 0.42f, Fifth, 0, 0.03f},
    {"p12",     Pulse, 1, 0,     0.125f,0,  0,    0, 0, 0,               9000, 0, 0, 0,           0.002f, 3, 0.6f, 40,           0.5f, 0, 0, 1, 0.46f, 0, 0.35f, 0.15f},
    {"p25",     Pulse, 1, 0,     0.25f,0,   0,    0, 0, 0,               9000, 0, 0, 0,           0.002f, 3, 0.65f, 40,          0.5f, 0, 0, 1, 0.42f, 0, 0.32f, 0.15f},
    {"p50",     Pulse, 1, 0,     0.5f, 0,   0,    0, 0, 0,               7500, 0, 0, 0,           0.002f, 2.5f, 0.65f, 40,       0.5f, 0, 0, 1, 0.40f, 0, 0.3f, 0.15f},
    {"acid",    Saw,   1, 0,     0,    0,   0,    0, 0, 0,               300, 3600, 10, 0.88f,    0.002f, 5, 0.5f, 50,           0, 0.035f, 0, 2.6f, 0.44f, 0, 0.35f, 0.2f},
    {"super",   Saw,   7, 0.011f,0,    0,   0,    0, 0, 0,               5200, 2500, 4, 0.1f,     0.008f, 1.5f, 0.7f, 14,        0.15f, 0, 0, 1, 0.46f, 0, 0.32f, 0.45f},
    {"bell",    Sine,  1, 0,     0,    0,   0,    3.5f, 0.35f, 5,        0, 0, 0, 0,              0.001f, 2.6f, 0, 5,            0, 0, 0, 1, 0.50f, 0, 0.45f, 0.55f},
    {"ep",      Sine,  2, 0.002f,0,    0,   0,    1, 0.20f, 5,           0, 0, 0, 0,              0.002f, 1.8f, 0.25f, 9,        0, 0, 0, 1.4f, 0.52f, 0, 0.25f, 0.3f},
    {"glass",   Sine,  1, 0,     0,    0,   0,    2.76f, 0.24f, 3,       0, 0, 0, 0,              0.003f, 2, 0, 4,               0, 0, 0, 1, 0.48f, 0, 0.45f, 0.5f},
    {"hoover",  Pulse, 4, 0.013f,0.5f, 0.35f,0,   0, 0, 0,               3800, 1800, 3, 0.2f,     0.010f, 0.8f, 0.85f, 18,       0.6f, 0.06f, -7, 1.5f, 0.42f, 0, 0.22f, 0.3f},
    {"gtr",     Saw,   2, 0.004f,0,    0,   0,    0, 0, 0,               2700, 600, 3, 0.1f,      0.003f, 1.2f, 0.7f, 40,        0.5f, 0, 0, 6, 0.30f, Fifth, 0.15f, 0.22f},
    {"vox",     Saw,   2, 0.005f,0,    0,   0,    0, 0, 0,               0, 0, 0, 0,              0.020f, 1, 0.8f, 18,           0.8f, 0.03f, 0, 1.3f, 0.95f, Vowel, 0.35f, 0.35f},
    {"flute",   Sine,  1, 0,     0,    0,   0,    1, 0.07f, 0,           0, 0, 0, 0,              0.035f, 1, 0.8f, 16,           0.9f, 0.015f, 0, 1.2f, 0.46f, Breath, 0.35f, 0.45f},
    {"brass",   Saw,   3, 0.006f,0,    0,   0,    0, 0, 0,               700, 3800, 5, 0.15f,     0.014f, 2, 0.65f, 22,          0.3f, 0, 0, 1.4f, 0.48f, 0, 0.18f, 0.32f},
    {"sync",    Sync,  1, 0,     0,    0,   0,    0, 0, 0,               6500, 0, 0, 0.1f,        0.003f, 2, 0.65f, 30,          0.5f, 0.02f, 0, 1.4f, 0.46f, 0, 0.32f, 0.28f},
    {"pluck",   Saw,   2, 0.006f,0,    0,   0,    0, 0, 0,               400, 4800, 12, 0.3f,     0.001f, 5, 0, 9,               0, 0, 0, 1, 0.62f, 0, 0.45f, 0.35f},
    {"whistle", Sine,  1, 0,     0,    0,   0,    2, 0.03f, 0,           0, 0, 0, 0,              0.012f, 0.6f, 0.9f, 20,        1.2f, 0.07f, 0, 1.6f, 0.36f, 0, 0.4f, 0.3f},
    {"mar",     Sine,  1, 0,     0,    0,   0,    4, 0.16f, 30,          0, 0, 0, 0,              0.001f, 7, 0, 9,               0, 0, 0, 1.3f, 0.70f, 0, 0.3f, 0.35f},
    {"str",     Saw,   5, 0.009f,0,    0,   0,    0, 0, 0,               3800, 1200, 3, 0.05f,    0.030f, 0.6f, 0.85f, 12,       0.5f, 0, 0, 1, 0.50f, 0, 0.18f, 0.5f},
    {"clav",    Pulse, 1, 0,     0.18f,0,   0,    0, 0, 0,               900, 3600, 18, 0.45f,    0.001f, 9, 0.1f, 60,           0, 0, 0, 1.2f, 0.44f, 0, 0.12f, 0.15f},
    {"stab",    Saw,   3, 0.010f,0,    0,   0,    0, 0, 0,               900, 4200, 9, 0.2f,      0.002f, 6, 0.15f, 20,          0, 0, 0, 1.2f, 0.42f, 0, 0.22f, 0.32f},
    {"reed",    Pulse, 1, 0,     0.32f,0.05f,0,   0, 0, 0,               2200, 900, 3, 0.15f,     0.014f, 1.2f, 0.75f, 26,       0.8f, 0.025f, 0, 1.5f, 0.44f, 0, 0.18f, 0.28f},
    {"chip",    Pulse, 1, 0,     0.25f,0,   0,    0, 0, 0,               6500, 0, 0, 0,           0.001f, 1.2f, 0.5f, 30,        0, 0, 0, 1, 0.34f, Chip, 0.1f, 0.1f},
    {"warm",    Saw,   3, 0.008f,0,    0,   0,    0, 0, 0,               900, 300, 1, 0.05f,      0.180f, 0.3f, 0.9f, 3,         0, 0, 0, 1, 0.34f, 0, 0, 0.45f},
    {"choir",   Saw,   2, 0.007f,0,    0,   0,    0, 0, 0,               0, 0, 0, 0,              0.220f, 0.3f, 0.9f, 2.8f,      0.5f, 0, 0, 1, 0.62f, Vowel, 0, 0.65f},
};
static int patchId(const std::string& n) { for (int i = 0; i < (int)(sizeof kPatch / sizeof *kPatch); ++i) if (n == kPatch[i].id) return i; return -1; }

// ---------------------------------------------------------------- drum kits
struct Kit { const char* id; float kf, k1, kd1, k2, kd2, kAmp, kDrive, kLev; float sf, sTone, sToneD, sNoise, sNoiseD, sGate, sLp; float hd, od, hHold, metal, hLev; int perc; float clap; };
static const Kit kKits[] = {
    // name   kick: base, sweep, speed, click, speed, length, drive, level | snare: pitch, tone, fall, noise, fall, gate, dark | hat: closed, open, steps, metal, level | percussion, clap
    {"bit",   52, 240, 28, 0, 1, 10, 1.2f, 0.80f,        180, 0.35f, 26, 0.75f, 15, 9, 0,              60, 14, 3, 0, 0.26f,          0, 0.45f},
    {"house", 48, 190, 30, 900, 380, 6.8f, 1.5f, 0.88f,  190, 0.35f, 24, 0.55f, 17, 9, 0.2f,           48, 10, 1, 0.45f, 0.24f,       6, 0.62f},
    {"disco", 54, 160, 34, 700, 300, 10, 1.4f, 0.80f,    200, 0.35f, 22, 0.55f, 15, 9, 0.2f,           70, 9, 1, 0.55f, 0.20f,        1, 0.60f},
    {"trap",  45, 130, 24, 1200, 420, 3.4f, 1.5f, 0.86f, 215, 0.40f, 28, 0.70f, 13, 9, 0,              80, 12, 1, 0.3f, 0.22f,        5, 0.60f},
    {"break", 58, 140, 36, 1500, 300, 12, 2.0f, 0.82f,   205, 0.55f, 17, 0.70f, 11, 9, 0.35f,          40, 9, 1, 0.5f, 0.21f,         4, 0.40f},
    {"hard",  47, 330, 20, 1800, 260, 5.2f, 3.6f, 0.72f, 170, 0.45f, 20, 0.80f, 10, 9, 0.1f,           46, 9, 1, 0.35f, 0.24f,        4, 0.62f},
    {"rock",  56, 170, 42, 2600, 340, 13, 2.2f, 0.84f,   178, 0.65f, 15, 0.75f, 10, 9, 0.3f,           34, 7, 1, 0.6f, 0.22f,         2, 0.40f},
    {"min",   50, 100, 32, 300, 300, 10, 1.1f, 0.88f,    420, 0.50f, 60, 0.30f, 45, 9, 0.1f,           95, 22, 1, 0.2f, 0.22f,        3, 0.42f},
    {"wave",  50, 160, 32, 1200, 340, 9, 1.8f, 0.84f,    165, 0.50f, 14, 0.80f, 3.2f, 0.20f, 0.25f,    55, 10, 1, 0.4f, 0.22f,        2, 0.40f},
};

// ---------------------------------------------------------------- reading the songs
static const char* const kScaleNames[] = {"minor", "major", "dorian", "phrygian", "harmonic", "arabic"};
static const int8_t kScale[6][7] = {{0, 2, 3, 5, 7, 8, 10}, {0, 2, 4, 5, 7, 9, 11}, {0, 2, 3, 5, 7, 9, 10}, {0, 1, 3, 5, 7, 8, 10}, {0, 2, 3, 5, 7, 8, 11}, {0, 1, 4, 5, 7, 8, 10}};

const std::vector<Song>& allSongs() {
    static const std::vector<Song> songs = [] {
        static const char* text =
#include "songs.inc"
            ;
        std::vector<Song> out; std::vector<Cell> base[LaneCount]; bool inPart = false; const char* p = text; static const char lanes[] = "KSTHOPBALMD";
        while (*p) {
            const char* e = p; while (*e && *e != '\n') ++e; std::string l(p, e); p = *e ? e + 1 : e; if (l.empty() || l[0] == '#') continue;
            if (l[0] == '=') {
                out.emplace_back(); Song& s = out.back(); inPart = false; for (auto& b : base) b.clear(); size_t i = 2, j = l.find(' ', i); s.id = l.substr(i, j - i);
                while (j != std::string::npos) { i = j + 1; j = l.find(' ', i); std::string w = l.substr(i, j == std::string::npos ? j : j - i); size_t q = w.find('='); if (q == std::string::npos) continue; std::string k = w.substr(0, q), v = w.substr(q + 1); float f = std::strtof(v[0] == '.' ? ("0" + v).c_str() : v.c_str(), nullptr);
                    if (k == "root") s.root = (int)f; else if (k == "swing") s.swing = f; else if (k == "duck") s.duck = f; else if (k == "room") s.room = f; else if (k == "vol") s.vol = f; else if (k == "tune") s.tune = f; else if (k == "echo") s.echo = (int)f; else if (k == "wob") s.wob = (int)f; else if (k == "seven") s.seven = f > 0;
                    else if (k == "scale") { for (int n = 0; n < 6; ++n) if (v == kScaleNames[n]) s.scale = n; } else if (k == "kit") { for (int n = 0; n < 9; ++n) if (v == kKits[n].id) s.kit = n; }
                    else if (k == "bass") s.bass = patchId(v); else if (k == "lead") s.lead = patchId(v); else if (k == "alt") s.alt = patchId(v); else if (k == "keys") s.keys = patchId(v); else if (k == "pad") s.pad = patchId(v); }
                s.fill = (int)(hashStr(s.id) >> 7 & 3); continue;
            }
            if (out.empty()) continue; Song& s = out.back();
            if (l[0] == '[') { s.parts.emplace_back(); inPart = true; auto& q = s.parts.back(); for (int k = 0; k < LaneCount; ++k) q.lane[k] = base[k]; int n = 0; for (char c : l) if (c >= '1' && c <= '7' && n < 4) q.chord[n++] = c - '0'; continue; }
            const char* w = std::strchr(lanes, l[0]); if (!w || l.size() < 3) continue; std::vector<Cell> cells; bool sharp = false, slide = false;
            for (size_t i = 2; i < l.size(); ++i) { char c = l[i]; if (c == ' ' || c == '|') continue; if (c == '#') { sharp = true; continue; } if (c == '/') { slide = true; continue; }
                Cell n; if (c == '-') n.kind = 1; else if (c != '.') { n.kind = 2; n.v = (int8_t)(c >= '1' && c <= '9' ? c - '0' : c >= 'a' && c <= 'e' ? c - 'a' + 10 : c >= 'P' && c <= 'V' ? c - 'V' : c == 'X' ? 100 : c == 'o' ? 60 : 80); n.sharp = sharp; n.slide = slide; } sharp = slide = false; cells.push_back(n); }
            if (cells.size() == 1 && cells[0].kind == 0) cells.clear(); size_t k = (size_t)(w - lanes); (inPart ? s.parts.back().lane[k] : base[k]) = std::move(cells);
        }
        return out;
    }();
    return songs;
}
const Song& songFor(const std::string& id) { auto& all = allSongs(); for (auto& s : all) if (s.id == id) return s; return all[(size_t)(hashStr(id) % all.size())]; }

// ---------------------------------------------------------------- a song being played
float Band::hz(int d, int oct, bool sharp) const { d -= 1; int o = d >= 0 ? d / 7 : -((6 - d) / 7), i = d - o * 7; return 440.f * std::exp2((song->root + lift - 69 + 12 * (oct + o) + kScale[song->scale][i] + (sharp ? 1 : 0)) / 12.f); }

void Band::start(const Song& s, float b, double at, const Cues& c) {
    song = &s; cues = c; lift = 0; bpm = b; beat = at; last_ = (int64_t)std::floor(at * 4 + 1e-6) - 1; ns_ = 0x12345678u ^ (uint32_t)hashStr(s.id);
    bass_ = lead_ = alt_ = Voice{}; for (auto& v : keys_) v = Voice{}; for (auto& v : pad_) v = Voice{}; for (Hit* h : {&kick_, &snare_, &clap_, &hat_, &open_, &perc_, &crash_, &rise_, &boom_}) *h = Hit{};
    std::fill(del_.begin(), del_.end(), 0.f); std::fill(rev_.begin(), rev_.end(), 0.f); std::memset(ap_, 0, sizeof ap_); duck_ = duckS_ = 0; for (float& x : dl_) x = 0; for (float& x : rl_) x = 0; keyAt_ = 0; chord_ = -9;
}

void Band::play(Voice& v, int patch, float f, float sec, float vel, bool slide) {
    if (patch < 0) return; const Patch& p = kPatch[patch]; bool live = v.on && v.rt <= 0; v.ft = f;
    if (slide && v.on) { v.left = sec; v.rt = 0; v.vel = vel; return; }
    if (!(p.glide > 0 && live)) v.f = f; if (!v.on) for (int i = 0; i < 7; ++i) v.ph[i] = std::fmod(i * 0.381966f + 0.1f, 1.f) * (p.uni > 1 ? 1 : 0);
    v.t = 0; v.rt = 0; v.left = sec; v.vel = vel; v.on = true; ++v.n;
}

void Band::step(int64_t k, int heat, float sec) {
    const Song& s = *song; const int parts = (int)s.parts.size(), lifts[8] = {0, 0, 2, 2, 3, 5, 5, 7}; const Cue cue = cueAt(cues, k); const int64_t since = k - (int64_t)(cue.beat * 4); if (since < 0) return;
    const bool hitNow = since == 0 && cue.lv > 0; const int i = (int)(since & 15), bar = (int)(since >> 4); barIn_ = bar & 7; const Song::Part& q = s.parts[(size_t)((cue.part + (bar >> 3)) % parts)]; lift = lifts[std::min(7, cue.lv)]; int to = 99; for (const Cue& c : cues) if (c.beat * 4 > (double)k) to = std::min(to, (int)(c.beat * 4 - (double)k)); const int at = barIn_ * 16 + i; const bool second = barIn_ >= 4;
    auto cell = [&](Lane l, int off = 0) -> Cell { auto& c = q.lane[l]; return c.empty() ? Cell{} : c[(size_t)((at + off) % (int)c.size())]; };
    auto length = [&](Lane l) { int n = 1; while (n < 32 && cell(l, n).kind == 1) ++n; return n; };
    int ch = q.chord[barIn_ & 3]; auto hit = [](Hit& h, float vel, float pitch = 1) { h.t = 0; h.ph = h.ph2 = 0; h.a = 1; h.x = h.y = h.z = 1; h.vel = vel; h.p = pitch; };
    // The last beats before an evolution: a rising roll, a breath of silence, then everything lands together.
    const bool roll = to <= 8, hush = to <= 2; if (to == 16) { hit(rise_, 1.2f); rise_.p = sec * 14; } if (hitNow) { hit(boom_, 1); hit(crash_, 1.5f); chord_ = -9; } if (roll && !hush && (to <= 5 || to % 2 == 0)) hit(snare_, 0.5f + 0.09f * (8 - to), 1 + 0.03f * (8 - to));
    if (ch != chord_ || i == 0) {
        bool changed = ch != chord_ || barIn_ == 0; chord_ = ch; float lo = 440.f * std::exp2((s.root + lift - 69 - 14 - (s.root > 68 ? 5 : 0)) / 12.f); int n = s.seven ? 4 : 3;
        for (int c = 0; c < n; ++c) { float f = hz(ch + c * 2, -2); while (f < lo) f *= 2; while (f >= lo * 2) f *= 0.5f; chordHz_[c] = f; }
        for (int a = 0; a < n; ++a) for (int b = a + 1; b < n; ++b) if (chordHz_[b] < chordHz_[a]) std::swap(chordHz_[a], chordHz_[b]);
        for (int c = n; c < 8; ++c) chordHz_[c] = chordHz_[c - n] * 2;
        if (s.pad >= 0 && (changed || !pad_[0].on)) for (int c = 0; c < n; ++c) play(pad_[c], s.pad, chordHz_[c], sec * 16.5f, 0.8f, pad_[c].on);
    }
    // drums, with a fill at the end of each part
    const bool fill = barIn_ == 7 && i >= 8, cut = hush || (fill && s.fill == 2 && i >= 12);
    auto vel = [](Cell c) { return c.v == 100 ? 1.15f : c.v == 60 ? 0.38f : 0.92f; };
    Cell c = cell(LKick); bool drumsOn = !q.lane[LKick].empty() || !q.lane[LSnare].empty();
    if ((kickCell(s, q, barIn_, i) && !cut && !(roll && to <= 4)) || hitNow) { hit(kick_, 1); duck_ = 1; }
    if ((c = cell(LSnare)).kind == 2 && !cut) hit(snare_, vel(c)); if ((c = cell(LClap)).kind == 2 && !cut) hit(clap_, vel(c));
    if (fill && drumsOn) { if (s.fill == 0) hit(snare_, 0.35f + 0.09f * (i - 8)); if (s.fill == 1 && (i == 8 || i == 10 || i >= 12)) { hit(perc_, 1.2f, 1.5f - 0.1f * (i - 8)); perc_.k = 2; } if (s.fill == 2 && i == 12) hit(snare_, 1.2f); if (s.fill == 3 && (i & 3) == 2) hit(snare_, 0.9f); }
    else if (barIn_ == 3 && i >= 14 && drumsOn) hit(snare_, 0.4f + 0.2f * (i - 14));
    if ((c = cell(LHat)).kind == 2 && !cut) { hit(hat_, vel(c) * ((i & 3) == 0 ? 0.8f : (i & 3) == 2 ? 1.f : 0.6f)); open_.t = std::max(open_.t, 5.f); } else if (heat >= 3 && !cut) hit(hat_, 0.32f);
    if ((c = cell(LOpen)).kind == 2 && !cut) hit(open_, vel(c));
    if (!fill && (c = cell(LPerc)).kind == 2) { hit(perc_, 0.8f, c.v < 10 ? std::exp2((c.v - 5) / 6.f) : 1.f); perc_.k = kKits[s.kit].perc; }
    if (at == 0 && k > 0 && !hitNow) hit(crash_, 1); if (at == 96 && to > 48) { hit(rise_, 1); rise_.p = sec * 32; }
    // instruments
    if ((c = cell(LBass)).kind == 2 && !cut) { float f = hz(ch + (c.v < 20 ? c.v : 1) - 1, -3, c.sharp); while (f < 53) f *= 2; play(bass_, s.bass, f, sec * (length(LBass) - 0.14f), 1, c.slide); }
    if ((c = cell(LKeys)).kind == 2 && s.keys >= 0 && !hush) { float len = sec * (length(LKeys) - 0.2f); if (kPatch[s.keys].extra & Chip) play(keys_[0], s.keys, chordHz_[0], len, 1, false);
        else if (c.v >= 60) for (int n = 0; n < (kPatch[s.keys].extra & Fifth ? 1 : s.seven ? 4 : 3); ++n) play(keys_[n], s.keys, kPatch[s.keys].extra & Fifth ? hz(ch, -2) * (hz(ch, -2) < 110 ? 2 : 1) : chordHz_[n], len, c.v == 100 ? 1.1f : 0.9f, false); else play(keys_[keyAt_++ & 3], s.keys, chordHz_[(c.v - 1) & 7] * 2, sec * 1.6f, 1.05f, false); }
    c = cell(LLead); if (c.kind == 2) { int n = length(LLead); play(lead_, s.lead, hz(c.v, 0, c.sharp), sec * (n - (n > 1 ? 0.15f : 0.22f)), (i & 3) == 0 ? 1.f : 0.88f, c.slide);
        // an octave above thickens the tune; the second time round, a harmony joins in instead
        if (second && q.lane[LAlt].empty()) { int d = c.v + 2; for (int g = 0; g < 3; ++g) { int o = mod(d - ch, 7); if (o == 0 || o == 2 || o == 4) break; ++d; } play(alt_, s.alt, hz(d, 0), sec * (n - 0.2f), 0.62f, c.slide); } else if (q.lane[LAlt].empty()) play(alt_, s.alt, hz(c.v, 1, c.sharp), sec * (n - 0.3f), 0.42f, c.slide); }
    if ((c = cell(LAlt)).kind == 2) play(alt_, s.alt, hz(c.v, 0, c.sharp), sec * (length(LAlt) - 0.2f), q.lane[LLead].empty() ? 1.12f : 0.8f, c.slide);
}

struct Filter { float a1, a2, a3, k; };
static inline Filter filter(float fc, float res) { float x = kPi * std::min(fc, 17000.f) * kDt, g = x * (1 + x * x * (0.3333f + x * x * 0.1333f)); Filter f; f.k = 2 - 1.96f * res; f.a1 = 1 / (1 + g * (g + f.k)); f.a2 = g * f.a1; f.a3 = g * f.a2; return f; }
static inline float low(Svf& s, const Filter& f, float x) { float v3 = x - s.b, v1 = f.a1 * s.a + f.a2 * v3, v2 = s.b + f.a2 * s.a + f.a3 * v3; s.a = 2 * v1 - s.a; s.b = 2 * v2 - s.b; return v2; }
static inline float band(Svf& s, const Filter& f, float x) { float v3 = x - s.b, v1 = f.a1 * s.a + f.a2 * v3, v2 = s.b + f.a2 * s.a + f.a3 * v3; s.a = 2 * v1 - s.a; s.b = 2 * v2 - s.b; return v1 * f.k; }

void Band::voice(Voice& v, int patch, float key, float level, float pan, float dk, float bright) {
    if (!v.on || patch < 0) return; const Patch& p = kPatch[patch];
    // slow parts, once per block
    v.t += kBt; if (v.left > 0) v.left -= kBt; else v.rt += kBt; v.lfo += kBt * 5.4f; if (v.lfo >= 1) v.lfo -= 1;
    float gl = p.glide > 0 ? p.glide : 0.03f; v.f += (v.ft - v.f) * (1 - std::exp(-kBt / gl));
    float e = (v.t < p.a ? v.t / p.a : p.s + (1 - p.s) * std::exp(-(v.t - p.a) * p.d)) * (v.rt > 0 ? std::exp(-v.rt * p.r) : 1.f) * v.vel, e0 = v.e; v.e = e; if ((v.rt > 0 && e < 2e-4f) || (p.s == 0 && v.t > 0.05f && e < 2e-4f)) { v.on = false; return; }
    float f = v.f * key * (1 + p.vib * 0.0085f * sin1(v.lfo) * sat((v.t - 0.16f) * 4)); if (p.bend != 0) f *= std::exp2(p.bend / 12 * std::exp(-v.t * 80));
    if (p.extra & Chip) { int n = song->seven ? 4 : 3; f = chordHz_[(int)(v.t * 50) % n] * key * 2; }
    float buf[2][kBlk]{}; const bool wide = p.uni >= 3; const int uni = p.uni; float inc0 = std::min(0.45f, f * kDt); const bool fifth = p.extra & Fifth;
    switch (p.w) {
        case Sine: { float I = p.fmI * (p.fmD > 0 ? std::exp(-v.t * p.fmD) : 1.f); for (int u = 0; u < uni; ++u) { float ph = v.ph[u], q = v.ph[u + 3], in = inc0 * (1 + p.det * u); for (int i = 0; i < kBlk; ++i) { ph += in; if (ph >= 1) ph -= 1; q += in * p.fmR; if (q >= 1) q -= std::floor(q); buf[0][i] += sin1(ph + I * sin1(q)); } v.ph[u] = ph; v.ph[u + 3] = q; }
            if (p.extra & Breath) for (int i = 0; i < kBlk; ++i) { nl_[2] += (noise() - nl_[2]) * 0.4f; buf[0][i] += nl_[2] * 0.10f; } break; }
        case Tri: { float ph = v.ph[0]; for (int i = 0; i < kBlk; ++i) { ph += inc0; if (ph >= 1) ph -= 1; float x = 4 * std::abs(ph - 0.5f) - 1; buf[0][i] = (std::floor(x * 7.5f + 0.5f) / 7.5f) * 0.75f + x * 0.25f; } v.ph[0] = ph; break; }     // sixteen steps, like the old consoles
        case Saw: for (int u = 0; u < uni; ++u) { float ph = v.ph[u], in = inc0 * (1 + p.det * (uni > 1 ? 2.f * u / (uni - 1) - 1 : 0)) * (fifth && u ? 1.4983f : 1.f); float* o = buf[wide ? u & 1 : 0]; for (int i = 0; i < kBlk; ++i) { ph += in; if (ph >= 1) ph -= 1; o[i] += 2 * ph - 1 - blep(ph, in); } v.ph[u] = ph; } break;
        case Pulse: for (int u = 0; u < uni; ++u) { float ph = v.ph[u], in = inc0 * (1 + p.det * (uni > 1 ? 2.f * u / (uni - 1) - 1 : 0)) * (uni > 2 && u == 0 ? 0.5f : 1.f), w = p.duty + p.pwm * sin1(v.lfo * 0.5f + u * 0.3f + v.t * 0.4f) * 0.5f; float* o = buf[wide ? u & 1 : 0]; float dc = 1 - 2 * w; for (int i = 0; i < kBlk; ++i) { ph += in; if (ph >= 1) ph -= 1; float q = ph + 1 - w; if (q >= 1) q -= 1; o[i] += (ph < w ? 1.f : -1.f) + blep(ph, in) - blep(q, in) + dc; } v.ph[u] = ph; } break;
        case Sync: { float ph = v.ph[0], r = 1.35f + 2.6f * std::exp(-v.t * 5) + 0.25f * sin1(v.lfo * 0.5f); for (int i = 0; i < kBlk; ++i) { ph += inc0; if (ph >= 1) ph -= 1; float s = ph * r; s -= std::floor(s); buf[0][i] = (2 * s - 1 - blep(s, inc0 * r)) * (1 - ph * ph * ph) * 1.2f; } v.ph[0] = ph; break; }
        case Organ: { float ph = v.ph[0], c = std::exp(-v.t * 26); for (int i = 0; i < kBlk; ++i) { ph += inc0; if (ph >= 1) ph -= 1; buf[0][i] = sin1(ph) + 0.5f * sin1(ph * 2) + (0.18f + 0.5f * c) * sin1(ph * 3) + 0.12f * sin1(ph * 4); } v.ph[0] = ph; break; }
    }
    if (p.sub > 0) { float ph = v.ph[6]; for (int i = 0; i < kBlk; ++i) { ph += inc0; if (ph >= 1) ph -= 1; float x = sin1(ph) * p.sub * 1.5f; buf[0][i] += x; if (wide) buf[1][i] += x; } v.ph[6] = ph; }
    const int sides = wide ? 2 : 1; const float norm = 1 / std::sqrt((float)(wide ? (uni + 1) / 2 : uni));
    if (p.extra & Vowel) {     // three resonances make a mouth
        static const float F[5][3] = {{780, 1180, 2750}, {430, 1750, 2600}, {310, 2250, 3000}, {470, 850, 2750}, {340, 720, 2600}}; const float* a = F[v.n % 5]; const float* b = F[(v.n * 2 + 3) % 5]; float m = sat(v.t * 5); Filter q[3]; for (int k = 0; k < 3; ++k) q[k] = filter(mix(a[k], b[k], m), 0.90f);
        for (int i = 0; i < kBlk; ++i) { float x = buf[0][i]; buf[0][i] = (band(v.fo[0], q[0], x) + band(v.fo[1], q[1], x) * 0.6f + band(v.fo[2], q[2], x) * 0.35f + x * 0.03f) * 1.5f; }
    }
    if (p.cut > 0) { float c = p.cut + p.env * std::exp(-v.t * p.dec) * v.vel; if (p.extra & Wobble) { static const float r[4] = {1, 2, 1.5f, 3}; float w = (float)std::fmod(beat * song->wob * 0.5 * r[(int)std::floor(beat / 2) & 3], 1.0); c = p.cut + p.env * std::pow(0.5f - 0.5f * sin1(w + 0.25f), 1.4f); }
        Filter q = filter(c * bright, p.res); for (int s = 0; s < sides; ++s) for (int i = 0; i < kBlk; ++i) buf[s][i] = low(v.lo[s], q, buf[s][i]); }
    float g = level * p.gain * norm, de = (e - e0) / kBlk, gl_ = g * (1 - std::max(0.f, pan)), gr = g * (1 + std::min(0.f, pan)), dr = p.drive, un = dr > 1 ? 1 / (0.45f + 0.55f * std::sqrt(dr)) : 1, ex = p.echo, rm = p.room;
    for (int i = 0; i < kBlk; ++i) {
        float a = buf[0][i], b = wide ? buf[1][i] : a; if (wide) { float m = (a + b) * 0.5f, d = (a - b) * 0.42f; a = m + d; b = m - d; }
        if (dr > 1) { a = limit(a * dr) * un; b = wide ? limit(b * dr) * un : a; } float am = e0 + de * i; a *= am * gl_; b *= am * gr; float k = dk > 0 ? 1 - dk * (duckS_ + (duck_ - duckS_) * 0.5f) : 1; a *= k; b *= k;
        dry_[0][i] += a; dry_[1][i] += b; echo_[0][i] += a * ex; echo_[1][i] += b * ex; room_[0][i] += a * rm; room_[1][i] += b * rm;
    }
}

void Band::drums(int) {
    const Kit& k = kKits[song->kit]; const float rm = song->room; float* L = dry_[0]; float* R = dry_[1];
    auto fade = [](float rate) { return std::exp(-rate * kDt); };
    if (kick_.t < 1.2f) { float c1 = fade(k.kd1), c2 = fade(k.kd2), ca = fade(k.kAmp), un = 1 / (0.5f + 0.5f * std::sqrt(k.kDrive)); Hit& h = kick_; for (int i = 0; i < kBlk; ++i) { h.ph += (k.kf + k.k1 * h.x + k.k2 * h.y) * kDt; h.x *= c1; h.y *= c2; h.a *= ca; float s = sin1(h.ph); if (song->kit == 0) s = std::floor(s * 6 + 0.5f) / 6 * 0.5f + s * 0.5f; float x = limit(s * h.a * k.kDrive) * un * k.kLev * h.vel * sat((h.t + i * kDt) * 2500); L[i] += x; R[i] += x; } h.t += kBt; }
    if (snare_.t < 0.9f) { float ct = fade(k.sToneD), cn = fade(k.sNoiseD); Hit& h = snare_; for (int i = 0; i < kBlk; ++i) { float n = noise(); if (song->kit == 0) { if ((h.ph2 += 1) >= 3) { h.ph2 = 0; nl_[0] = n; } n = nl_[0]; } else { nl_[0] += (n - nl_[0]) * 0.25f; n = (n - nl_[0] * 0.7f); nl_[1] += (n - nl_[1]) * (1 - k.sLp); n = nl_[1]; }
            float t = h.t + i * kDt; h.ph += k.sf * (1 + 0.9f * h.x * h.x * h.x) * kDt; h.x *= ct; h.y *= cn; if (t > k.sGate) h.y *= 0.996f; float x = (limit((sin1(h.ph) + 0.6f * sin1(h.ph * 1.78f)) * h.x * k.sTone * 1.6f) + n * h.y * k.sNoise) * h.vel * 0.60f; L[i] += x; R[i] += x; room_[0][i] += x * (0.30f + rm); room_[1][i] += x * (0.30f + rm); } h.t += kBt; }
    if (clap_.t < 0.6f) { Hit& h = clap_; Filter q = filter(1450, 0.55f); Svf& s = reinterpret_cast<Svf&>(h.x); if (h.t == 0) s = {}; for (int i = 0; i < kBlk; ++i) { float t = h.t + i * kDt, en = t < 0.030f ? std::exp(-std::fmod(t, 0.010f) * 330) : std::exp(-(t - 0.030f) * 21); float x = band(s, q, noise()) * en * k.clap * h.vel * 1.35f; L[i] += x * 0.95f; R[i] += x; room_[0][i] += x * (0.32f + rm); room_[1][i] += x * (0.36f + rm); } h.t += kBt; }
    auto metal = [&](Hit& h, float dec, float lev, float pl, float pr, float tone) { float c = fade(dec); for (int i = 0; i < kBlk; ++i) { float n = noise(); if (k.hHold > 1) { if ((h.ph2 += 1) >= k.hHold) { h.ph2 = 0; hatHold_ = n; } n = hatHold_; }
            h.ph += 540 * tone * kDt; if (h.ph >= 1024) h.ph -= 1024; float m = 0; if (k.metal > 0) for (float r : {1.f, 1.4471f, 1.9265f, 2.6637f, 3.41f}) { float q = h.ph * r; m += q - std::floor(q) < 0.5f ? 1.f : -1.f; } float x = n * (1 - k.metal * 0.5f) + m * k.metal * 0.22f;
            float hp = x - h.y; h.y += hp * 0.72f; float hq = hp - h.z; h.z += hq * 0.6f; h.a *= c; x = hq * h.a * lev * h.vel * sat((h.t + i * kDt) * 1500); L[i] += x * pl; R[i] += x * pr; } h.t += kBt; };
    if (hat_.t < 0.4f) { if (hat_.t == 0) hat_.y = hat_.z = 0; metal(hat_, k.hd, k.hLev, 0.8f, 1, 1); }
    if (open_.t < 0.8f) { if (open_.t == 0) open_.y = open_.z = 0; metal(open_, k.od, k.hLev * 0.85f, 1, 0.8f, 1.08f); }
    if (crash_.t < 2.5f) { if (crash_.t == 0) crash_.y = crash_.z = 0; metal(crash_, 2.4f, 0.26f, 1, 0.9f, 0.77f); }
    if (perc_.t < 0.7f) { Hit& h = perc_; for (int i = 0; i < kBlk; ++i) { float t = h.t + i * kDt, x = 0; switch (h.k) {
                case 0: h.ph += (520 + 700 * std::exp(-t * 60)) * h.p * kDt; x = (h.ph - std::floor(h.ph) < 0.5f ? 0.5f : -0.5f) * std::exp(-t * 26); break;                                              // blip
                case 1: h.ph += 562 * h.p * kDt; h.ph2 += 845 * h.p * kDt; x = ((h.ph - std::floor(h.ph) < 0.5f ? 1.f : -1.f) + (h.ph2 - std::floor(h.ph2) < 0.5f ? 1.f : -1.f)) * 0.26f * (0.7f * std::exp(-t * 60) + 0.3f * std::exp(-t * 13)); break;       // cowbell
                case 2: h.ph += (112 + 90 * std::exp(-t * 26)) * h.p * kDt; x = (sin1(h.ph) + noise() * 0.12f * std::exp(-t * 40)) * std::exp(-t * 9); break;                                              // tom
                case 3: h.ph += 1720 * h.p * kDt; x = (sin1(h.ph) + 0.6f * sin1(h.ph * 0.53f)) * std::exp(-t * 90) * 0.9f; break;                                                                         // rim
                case 4: { h.ph += 610 * h.p * kDt; float m = 0; for (float r : {1.f, 1.414f, 2.31f}) m += sin1(h.ph * r + 0.6f * sin1(h.ph * 2.77f)); x = m * 0.26f * std::exp(-t * 15); break; }          // bell of a ride
                case 5: h.ph += (240 + 190 * std::exp(-t * 48)) * h.p * kDt; x = (sin1(h.ph) + 0.35f * sin1(h.ph * 2.2f) * std::exp(-t * 50)) * std::exp(-t * 15) + noise() * std::exp(-t * 160) * 0.25f; break;   // hand drum
                default: h.y += (noise() - h.y) * 0.5f; x = (noise() - h.y) * sat(t * 130) * std::exp(-t * 34) * 0.55f; break; }                                                                             // shaker
            x *= h.vel * 0.40f; L[i] += x; R[i] += x * 0.75f; room_[0][i] += x * 0.3f; room_[1][i] += x * 0.4f; echo_[1][i] += x * 0.12f; } h.t += kBt; }
    if (boom_.t < 1.6f && boom_.vel > 0) { Hit& h = boom_; for (int i = 0; i < kBlk; ++i) { float t = h.t + i * kDt; h.ph += (34 + 130 * std::exp(-t * 9)) * kDt; h.y += (noise() - h.y) * (0.03f + 0.5f * std::exp(-t * 14)); float x = limit(sin1(h.ph) * std::exp(-t * 2.6f) * 1.8f) * 0.55f + h.y * std::exp(-t * 5) * 0.42f; L[i] += x; R[i] += x; room_[0][i] += x * 0.25f; room_[1][i] += x * 0.25f; } h.t += kBt; }
    if (rise_.t < rise_.p && rise_.vel > 0) { Hit& h = rise_; float q = h.t / h.p; Filter f = filter(500 * std::exp2(q * 3.6f), 0.55f); Svf& s = reinterpret_cast<Svf&>(h.x); if (h.t == 0) s = {}; for (int i = 0; i < kBlk; ++i) { float x = band(s, f, noise()) * q * q * 0.34f; L[i] += x * (1 - 0.4f * q); R[i] += x * (0.6f + 0.4f * q); room_[0][i] += x * 0.4f; } h.t += kBt; }
}

void Band::render(float* L, float* R, float key, float rate, int heat, bool drop) {
    std::memset(dry_, 0, sizeof dry_); std::memset(echo_, 0, sizeof echo_); std::memset(room_, 0, sizeof room_); const Song& s = *song;
    beat += bpm / 60.0 * rate * kBt; double p16 = beat * 4 + 1e-9; int64_t k = (int64_t)std::floor(p16); float late = (k & 1) ? s.swing : 0; float sec = 15.f / bpm / std::max(0.3f, rate);
    if (k > last_ && p16 - (double)k >= late) { last_ = k; if (k >= 0 && !drop) step(k, heat, sec); }
    duckS_ += (duck_ - duckS_) * 0.35f; duck_ *= std::exp(-kBt * (bpm / 60) * 3.4f); const float dk = s.duck, br = 1 + 0.05f * heat; float d0 = duckS_; (void)d0;
    drums(heat);
    voice(bass_, s.bass, key, 0.66f, 0, dk, br); if (s.pad >= 0) for (int i = 0; i < 4; ++i) voice(pad_[i], s.pad, key, 0.30f, i & 1 ? 0.35f : -0.35f, dk, br);
    for (int i = 0; i < 4; ++i) voice(keys_[i], s.keys, key, 0.46f, (i - 1.5f) * 0.32f, dk * 0.85f, br); voice(lead_, s.lead, key, 0.70f * s.tune, 0, dk * 0.35f, br); voice(alt_, s.alt, key, 0.58f * s.tune, 0.28f, dk * 0.4f, br);
    // echo that crosses sides, then a small room
    int dl = std::clamp((int)(s.echo * 15.f / bpm * kRate), 1000, 32767); static const int ln[4] = {1693, 2309, 2903, 3701}; const float wet = 0.35f + s.room * 1.1f, fb = 0.74f + s.room * 0.26f, g = gain * s.vol; 
    float dg = goal > gain ? std::min(goal - gain, kBt * slope) : std::max(goal - gain, -kBt * slope); float g1 = (gain + dg), ga = std::sin(gain * kPi * 0.5f) * s.vol, gb = std::sin(g1 * kPi * 0.5f) * s.vol; gain = g1; (void)g;
    for (int i = 0; i < kBlk; ++i) {
        int rd = (dp_ - dl) & 32767; float el = del_[(size_t)(rd * 2)], er = del_[(size_t)(rd * 2 + 1)]; dl_[0] += (el - dl_[0]) * 0.38f; dl_[1] += (er - dl_[1]) * 0.38f; del_[(size_t)(dp_ * 2)] = echo_[0][i] + dl_[1] * 0.40f; del_[(size_t)(dp_ * 2 + 1)] = echo_[1][i] * 0.4f + dl_[0] * 0.40f; dp_ = (dp_ + 1) & 32767;
        float in[2]; for (int c = 0; c < 2; ++c) { float x = room_[c][i] + (c ? dl_[1] : dl_[0]) * 0.18f, z = ap_[c][(apAt_ - (c ? 379 : 283)) & 511], y = z - 0.6f * x; ap_[c][apAt_] = x + 0.6f * y; in[c] = y; } apAt_ = (apAt_ + 1) & 511;
        float y[4], sum = 0; for (int j = 0; j < 4; ++j) { y[j] = rev_[(size_t)(j * 4096 + ((rp_ - ln[j]) & 4095))]; rl_[j] += (y[j] - rl_[j]) * 0.45f; sum += rl_[j]; } for (int j = 0; j < 4; ++j) rev_[(size_t)(j * 4096 + rp_)] = in[j & 1] * 0.5f + (rl_[j] - sum * 0.5f) * fb; rp_ = (rp_ + 1) & 4095;
        float a = ga + (gb - ga) * i / kBlk, l = dry_[0][i] + dl_[0] * 0.6f + (y[0] + y[2]) * wet, r = dry_[1][i] + dl_[1] * 0.6f + (y[1] - y[3]) * wet; tl_[0] += (l - tl_[0]) * 0.30f; tl_[1] += (r - tl_[1]) * 0.30f; l += (l - tl_[0]) * 1.1f; r += (r - tl_[1]) * 1.1f; L[i] += knee(l * 0.62f) * a; R[i] += knee(r * 0.62f) * a;
    }
}

// ---------------------------------------------------------------- everything together
Synth::Synth() { allSongs(); band_[0].start(allSongs()[0], 108, 0, {Cue{}}); band_[1].start(allSongs()[0], 108, 0, {Cue{}}); }
float Synth::note(int d, int oct) const { const Song& s = *band_[cur_].song; int o = d >= 0 ? d / 7 : -((6 - d) / 7), i = d - o * 7; return 440.f * std::exp2((s.root + band_[cur_].lift - 69 + 12 * (oct + o) + kScale[s.scale][i]) / 12.f); }

void Synth::track(const std::string& level, float bpm, double at, float fade, const Cues& cues) { next_ = {true, &songFor(level), bpm, std::max(0.02f, fade), at, cues}; playing = true; braking = false; ease = 0.0008f; Band& other = band_[cur_ ^ 1]; if (other.gain > 0) { other.goal = 0; other.slope = 25; } }

void Synth::trigger(Sfx k, float v) {
    if (k == Sfx::Graze) { graze_ = std::min(graze_ + 1, 9.f); v = graze_; }
    Shot& s = shots_[(size_t)(shotAt_++ % (int)shots_.size())]; s = {}; s.kind = k; s.v = v;
}

void Synth::sfx(float& L, float& R) {
    float l = 0, r = 0; graze_ = std::max(0.f, graze_ - kDt * 1.1f);
    for (Shot& s : shots_) {
        if (s.kind == Sfx::Count) continue;
        float t = s.t, o = 0, pan = 0, attack = 700; s.t += kDt; auto tone = [&](float f) { s.ph += f * kDt; return sin1(s.ph); }; auto tone2 = [&](float f) { s.ph2 += f * kDt; return sin1(s.ph2); };
        float end = 0.3f, base = note(0, 0); while (base > 520) base *= 0.5f; while (base < 260) base *= 2;
        switch (s.kind) {
            // Menu sounds are soft and low: rounded starts, no clicks. Stepping through levels walks up and down a gentle scale.
            case Sfx::Move: { static const float up[5] = {1, 1.125f, 1.25f, 1.5f, 1.6875f}; float f = base * 0.5f * up[(int)s.v % 5]; o = (tone(f) + 0.18f * tone2(f * 2)) * std::exp(-t * 17) * 0.11f; attack = 90; end = 0.30f; break; }
            case Sfx::Select: { float f = base * (t < 0.07f ? 0.5f : 0.75f); o = (tone(f) + 0.2f * tone2(f * 2)) * std::exp(-t * 9) * 0.15f; attack = 110; end = 0.5f; break; }
            case Sfx::Back: { float f = base * (t < 0.07f ? 0.75f : 0.5f); o = (tone(f) + 0.15f * tone2(f * 2)) * std::exp(-t * 11) * 0.13f; attack = 110; end = 0.4f; break; }
            case Sfx::Start: { float n = noise(); s.lp += (n - s.lp) * sat(0.01f + t * 0.5f); o = s.lp * std::exp(-std::abs(t - 0.16f) * 14) * 0.34f + tone(base * 0.25f * (1 + 0.5f * std::exp(-t * 20))) * std::exp(-t * 5) * 0.34f; attack = 200; end = 0.8f; break; }
            case Sfx::Stage: { static const float iv[5] = {1, 1.25f, 1.5f, 2, 2.5f}; int k = std::min(4, (int)(t / 0.07f)); float q = t - k * 0.07f, f = base * iv[k]; o = (tone(f) + 0.35f * tone2(f * 2)) * std::exp(-q * 7) * 0.22f; pan = (k & 1) ? 0.3f : -0.3f; end = 1.f; break; }
            case Sfx::Graze: { float f = note((int)s.v, 0); while (f > 1500) f *= 0.5f; o = (tone(f) + 0.25f * tone2(f * 2)) * std::exp(-t * 24) * 0.13f; attack = 400; end = 0.25f; break; }
            case Sfx::Blink: { float f = 200 + 900 * std::exp(-t * 24); float n = noise(); s.lp += (n - s.lp) * 0.3f; o = tone(f) * std::exp(-t * 16) * 0.34f + s.lp * std::exp(-t * 34) * 0.22f; end = 0.35f; break; }
            case Sfx::BlinkReady: o = tone(base) * std::exp(-t * 30) * 0.07f; attack = 200; end = 0.14f; break;
            case Sfx::Beep: o = (tone(base) + 0.3f * tone2(base * 1.5f)) * std::exp(-t * 20) * 0.13f; attack = 300; end = 0.25f; break;
            case Sfx::Death: { float n = noise(), f = 30 + 210 * std::exp(-t * 6); s.lp += (n - s.lp) * (0.02f + 0.4f * std::exp(-t * 9)); o = soft(tone(f) * 1.6f) * std::exp(-t * 3) * 0.66f + s.lp * std::exp(-t * 4.5f) * 0.7f; end = 1.6f; break; }
            case Sfx::Best: { static const float iv[6] = {1, 1.5f, 2, 3, 4, 6}; int k = std::min(5, (int)(t / 0.09f)); float q = t - k * 0.09f; o = (tone(base * iv[k]) + 0.3f * tone2(base * iv[k] * 2)) * std::exp(-q * 5) * 0.17f; pan = 0.5f * std::sin(k * 2.f); end = 1.5f; break; }
            case Sfx::Slow: { float f = s.v > 0 ? 620 * std::exp(-t * 5) + 70 : 90 + 420 * sat(t * 4); o = tone(f) * std::exp(-t * 7) * 0.22f; attack = 200; end = 0.5f; break; }
            default: break;
        }
        float fade = sat((end - t) * 40.f) * sat(t * attack); o *= fade; l += o * (1 - pan); r += o * (1 + pan);
        if (t > end) s.kind = Sfx::Count;
    }
    L = l; R = r;
}

void Synth::render(float* out, int frames) {
    for (int at = 0; at + kBlk <= frames; at += kBlk) {
        float L[kBlk]{}, R[kBlk]{}; const float want = playing ? musicGain : 0; const bool quiet = want <= 0.001f && mg_ < 0.0015f;
        auto rate = [&] { return speed * brake_; }; auto key = [&] { return braking || brake_ < 0.97f ? 0.25f + 0.75f * brake_ : 0.55f + 0.45f * std::min(1.2f, speed); };
        if (next_.on && (quiet || band_[cur_ ^ 1].gain <= 0.001f)) { oldRate_ = rate(); oldKey_ = key(); brake_ = 1; Band &a = band_[cur_], &b = band_[cur_ ^ 1]; a.goal = 0; a.slope = 1.4f / next_.fade; b.start(*next_.song, next_.bpm, next_.beat, next_.cues); b.gain = 0; b.goal = 1; b.slope = 1 / next_.fade; cur_ ^= 1; next_.on = false; }
        if (!quiet) {
            if (!next_.on) brake_ += ((braking ? 0.f : 1.f) - brake_) * (braking ? 0.0019f : 0.06f);
            band_[cur_].render(L, R, key(), rate(), intensity, braking && brake_ < 0.3f); Band& o = band_[cur_ ^ 1]; if (o.gain > 0.0005f) o.render(L, R, oldKey_, std::max(0.02f, oldRate_), 2, oldRate_ < 0.3f);
        }
        for (int i = 0; i < kBlk; ++i) {
            open_ += (open - open_) * 0.00012f; mg_ += (want - mg_) * ease; float l = L[i], r = R[i];
            // One master tone control: a little closed in menus, slammed shut on death.
            if (open_ < 0.985f) { float f = std::min(0.95f, 2 * std::sin(kPi * std::min(140 * std::exp2(open_ * 7.1f), 9000.f) * kDt)), w = sat((open_ - 0.9f) * 10); lp_[0] += (l - lp_[0]) * f; lp_[1] += (r - lp_[1]) * f; lp_[2] += (lp_[0] - lp_[2]) * f; lp_[3] += (lp_[1] - lp_[3]) * f; l = mix(lp_[2], l, w); r = mix(lp_[3], r, w); } else { lp_[0] = lp_[2] = l; lp_[1] = lp_[3] = r; }
            float a, b; sfx(a, b); l = l * mg_ * 1.15f + a * sfxGain; r = r * mg_ * 1.15f + b * sfxGain;
            out[(at + i) * 2] = knee(l); out[(at + i) * 2 + 1] = knee(r);     // gentle ceiling: never clips
        }
    }
}

} // namespace apo
