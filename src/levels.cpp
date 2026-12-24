#include "levels.hpp"

namespace apo {

const char* const kStageNames[kStages] = {"f/16", "f/11", "f/8", "f/5.6", "f/4", "f/2.8", "f/2", "f/1.4"};
const float kStageAt[kStages] = {0, 10, 20, 30, 45, 60, 90, 120};

enum Pattern : uint32_t { Keyhole = 1, Wide = 2, Stairs = 4, Halves = 8, Slats = 16, Canal = 32, Twin = 64, Helix = 128, Lattice = 256,
                          Zipper = 512, Echo = 1024, Syncopate = 2048, Gates = 4096, Drumroll = 8192, Crescent = 16384 };

const std::vector<LevelDef> kLevels = {
    {"aperture", "APERTURE", "The iris opens. Learn to move on the beat.", 108, 400, 0, {6, 6, 6, 6, 6, 6}, 34,
        {0x0A1022, 0x1C3160, 0xFFB454, 0x7FE3FF, 0.02f}, Wide | Halves | Twin | Stairs | Crescent},
    {"prism", "PRISM", "The room keeps changing shape.", 120, 430, Shifts, {4, 6, 5, 3, 6, 5}, 46,
        {0x140A20, 0x3D1C63, 0xFF5E8A, 0xFFE66D, 0.10f}, Wide | Halves | Slats | Stairs | Keyhole | Zipper},
    {"caustic", "CAUSTIC", "Bent light. Ride the curve.", 116, 420, Slant, {6, 6, 6, 6, 6, 6}, 40,
        {0x031A1E, 0x0C545A, 0x5CF2C8, 0xFFF3C4, 0.03f}, Helix | Crescent | Canal | Twin | Stairs},
    {"parallax", "PARALLAX", "Near and far arrive together.", 126, 440, Layers, {6, 6, 6, 6, 6, 6}, 52,
        {0x17100D, 0x55301F, 0xFF7A3C, 0x9AD1FF, 0.03f}, Twin | Echo | Keyhole | Lattice | Halves},
    {"shutter", "SHUTTER", "Space jumps you to the far side.", 122, 430, Blinks, {6, 6, 6, 6, 6, 6}, 38,
        {0x0D0E13, 0x30333F, 0xF1EFEA, 0xFF4438, 0.0f}, Gates | Keyhole | Twin | Halves | Echo},
    {"gyre", "GYRE", "Everything arrives turning.", 130, 450, Swirl | Shifts, {5, 7, 5, 6, 7, 5}, 60,
        {0x071331, 0x1D42A6, 0x8FB8FF, 0xFFD166, 0.04f}, Stairs | Zipper | Syncopate | Keyhole | Crescent},
    {"halation", "HALATION", "The walls are breathing.", 136, 460, Breathe, {8, 8, 8, 8, 8, 8}, 56,
        {0x1D0711, 0x731536, 0xFF8FA3, 0xFFF1C9, 0.03f}, Canal | Slats | Wide | Drumroll | Twin | Lattice},
    {"umbra", "UMBRA", "You only see what you light.", 102, 400, Dark, {6, 6, 6, 6, 6, 6}, 44,
        {0x040406, 0x19171F, 0xC9B6FF, 0xFFFFFF, 0.02f}, Wide | Halves | Twin | Crescent | Echo | Stairs},
    {"colonnade", "COLONNADE", "Pillars of light. Stay inside the tunnel.", 140, 430, Tunnel | Blinks, {12, 12, 12, 12, 12, 12}, 22,
        {0x020D09, 0x0B3A2A, 0x35FF8A, 0xFF9BE6, 0.02f}, 0},
    {"singularity", "SINGULARITY", "All of it. All at once.", 152, 520, Shifts | Swirl | Slant | Blinks, {6, 5, 8, 4, 7, 6}, 90,
        {0x090012, 0x45107A, 0xFF4FD8, 0x6BFFEA, 0.14f}, Keyhole | Stairs | Zipper | Helix | Syncopate | Canal | Gates | Twin | Drumroll},
    {"spectrum", "SPECTRUM", "Endless. New rules at every stop.", 128, 440, Mixed, {6, 5, 7, 6, 8, 4}, 55,
        {0x0B0B16, 0x2A2F63, 0x9CF26B, 0xFFFFFF, 1.0f}, Wide | Keyhole | Stairs | Halves | Slats | Canal | Twin | Crescent | Zipper | Echo | Syncopate | Drumroll},
    {"daily", "TODAY'S LIGHT", "One run, the same for everyone today.", 130, 440, Mixed | Daily, {6, 5, 6, 7, 6, 5}, 50,
        {0x101418, 0x31465A, 0xFFD9A0, 0x7FFFD4, 0.35f}, Wide | Keyhole | Stairs | Halves | Slats | Canal | Twin | Crescent | Zipper | Echo | Syncopate | Drumroll},
};

namespace {

struct Row { double beat; uint32_t mask; float hold; int n; float vel = 1, rush = 0, swirl = 0, breathe = 0, in = 0, out = 0; uint8_t shade = 0; };

class Score : public Director {
public:
    explicit Score(const LevelDef& d) : def(d) {}
    bool native() const override { return true; }
    float bpm(const Sim& s) const override { return def.bpm * tempo(s); }
    static float tempo(const Sim& s) { return s.difficulty > 1.01f ? 1.12f : 1.f; }

    void init(Sim& s) override {
        s.radius = 75; s.ls.wallSpawnDistance = 1180; s.ls.radiusMin = 75;
        s.ls.sides = n = def.sides[0]; s.ls.swapCooldownMult = 0.4f;
        mods = def.mods; if (mods & Mixed) remix(s, 0);
        s.ls.swapEnabled = mods & Blinks;
        spb = 60.0 / (def.bpm * tempo(s)); cursor = 5; spinDir = s.rng.chance(0.5f) ? 1.f : -1.f;
        s.angle = s.lastAngle = -kPi / 2; gap = nearest(-kPi / 2, n);
        spin = spinDir * def.spin * 0.5f;
    }

    void step(Sim& s, float ft) override {
        double now = s.seconds(), beat = now / spb;
        int st = 0; while (st + 1 < kStages && now >= kStageAt[st + 1]) ++st;
        if (st > s.stage) {
            s.stage = st; s.events.push_back({Event::StageUp, Sfx::Stage, kStageNames[st], (float)st}); s.sound(Sfx::Stage);
            if (def.mods & Mixed) pendingMix = st;
        }
        if (mods & Tunnel) tunnel(s, now); else while (cursor < beat + 14) compose(s);
        // Changes of shape and rules happen on their own beat.
        while (!shifts.empty() && shifts.front().first <= beat) { s.ls.sides = shifts.front().second; s.sound(Sfx::Beep); shifts.erase(shifts.begin()); }
        for (size_t i = 0; i < rows.size();) {
            Row& r = rows[i]; float tau = (float)(r.beat * spb - now), v = def.vel * boost(s) * r.vel;
            float d = tau * v * (1 + r.rush * tau);
            if (d < s.ls.wallSpawnDistance - s.radius) { place(s, r, v); rows.erase(rows.begin() + i); } else ++i;
        }
        // Turn the room: a new direction each phrase, eased, faster as the iris opens.
        int phrase = (int)std::floor(beat / 16);
        if (phrase != lastPhrase) { lastPhrase = phrase; if (phrase > 0) { spinDir = s.rng.chance(0.75f) ? -spinDir : spinDir; spinAmt = s.rng.range(0.6f, 1.15f); } }
        float goal = spinDir * spinAmt * def.spin * (1.f + 0.13f * s.stage);
        spin = approach(spin, goal, 2.2f, ft / 60.f);
        s.rotation += spin * ft / 60.f; s.ls.rotationSpeed = spin / 600.f;
        graze(s, now);
    }

private:
    float boost(const Sim& s) const { return (1.f + 0.035f * s.stage) * (s.difficulty > 1.01f ? 1.2f : 1.f); }
    static int nearest(float a, int sides) { return mod((int)std::lround(a / (kTau / sides)), sides); }

    void remix(Sim& s, int st) {
        static const uint32_t pool[] = {0, Slant, Layers, Swirl, Breathe, Slant | Breathe, Swirl | Layers};
        mods = (def.mods & (Mixed | Daily)) | Shifts | (st == 0 ? 0u : pool[s.rng.irange(1, 6)]);
    }

    void place(Sim& s, const Row& r, float v) {
        float half = kPi / r.n;
        for (int i = 0; i < r.n; ++i) if (r.mask >> i & 1) {
            Wall w; w.timed = true; w.arrive = (float)(r.beat * spb); w.hold = (float)(r.hold * spb); w.vel = v; w.rush = r.rush;
            w.swirl = r.swirl; w.breathe = r.breathe; w.baseAng = i * 2 * half; w.half = half; w.offIn = r.in; w.offOut = r.out; w.shade = r.shade;
            w.join = (uint8_t)((r.mask >> mod(i - 1, r.n) & 1) | (r.mask >> mod(i + 1, r.n) & 1) << 1);
            for (int k = 0; k < 4; ++k) { w.ang[k] = w.baseAng; w.rad[k] = 2000; }
            s.walls.push_back(w);
        }
    }

    // Close calls: passing a wall's edge by less than a sliver as it lands.
    void graze(Sim& s, double now) {
        for (Wall& w : s.walls) {
            if (!w.timed || w.grazed || w.arrive > now) continue;
            w.grazed = true;
            float gapTo = std::abs(wrapPi(s.angle - (w.baseAng + w.offIn))) - w.half;
            if (gapTo > 0 && gapTo < rad(11)) { ++s.grazes; s.events.push_back({Event::Graze, Sfx::Graze, {}, 1.f - gapTo / rad(11)}); }
        }
    }

    // --- pattern building blocks -------------------------------------------------
    uint32_t all() const { return (1u << n) - 1; }
    uint32_t bit(int i) const { return 1u << mod(i, n); }
    uint32_t span(int from, int count) const { uint32_t m = 0; for (int i = 0; i < count; ++i) m |= bit(from + i); return m; }
    void row(double b, uint32_t blocked, float hold, uint8_t shade = 0) {
        Row r{b, blocked & all(), hold, n}; r.shade = shade;
        if (mods & Layers) r.vel = (++layer & 1) ? 1.35f : 0.8f;
        if (mods & Swirl) r.swirl = swirl;
        if (mods & Breathe) r.breathe = 26;
        if (rushAmt > 0) r.rush = rushAmt;
        rows.push_back(r);
    }
    // How many sides can be crossed between two rows, leaving time to react.
    int hop(double beats, float hold) const {
        double t = (beats - hold) * spb - react; return std::max(0, (int)std::floor(t * kPlayerSpeed * 60 / (360.0 / n)));
    }
    int moveGap(Sim& s, double beats, float hold, int limit, bool must = true) {
        int m = std::min({hop(beats, hold), limit, n / 2}); if (m < 1) return 0;
        int k = s.rng.irange(must ? 1 : 0, m); return s.rng.chance(0.5f) ? k : -k;
    }

    void compose(Sim& s) {
        float dense = sat(s.stage / 6.f + (s.difficulty > 1.01f ? 0.3f : 0.f)); react = mix(0.23f, 0.11f, dense);
        if (pendingMix >= 0) { remix(s, pendingMix); pendingMix = -1; cursor += 1; }
        rushAmt = def.id[0] == 's' && def.id[1] == 'i' ? 0.12f : 0.f;
        ++count;
        if ((mods & Shifts) && count % 4 == 0) {
            int to = def.sides[(count / 4) % 6];
            if (to != n) {
                cursor += 1.5; shifts.push_back({cursor - 0.5, to});
                float at = gap * kTau / n; n = to; gap = nearest(at, n); cursor += 1.5;
            }
        }
        swirl = (mods & Swirl) ? (s.rng.chance(0.5f) ? 1.f : -1.f) * mix(0.35f, 0.8f, dense) : 0.f;
        // Pick a pattern this level uses, never the same one twice in a row.
        uint32_t pick = 0; for (int tries = 0; tries < 40; ++tries) {
            uint32_t p = 1u << s.rng.irange(0, 14);
            if (!(def.patterns & p) || p == lastPick) continue;
            if (p == Gates && (!(mods & Blinks) || n % 2)) continue;
            if ((p == Twin || p == Canal) && (n % 2 || n < 6)) continue;
            if ((p == Lattice && n % 3) || (p == Slats && n < 4) || (p == Crescent && n < 5)) continue;
            pick = p; break;
        }
        if (!pick) pick = n >= 5 ? Wide : Halves;
        lastPick = pick;
        const float hold = 0.24f; const bool fast = dense > 0.55f;
        double b = cursor; int dir = s.rng.chance(0.5f) ? 1 : -1;
        switch (pick) {
            case Keyhole: for (int i = 0, c = s.rng.irange(3, 5); i < c; ++i) { if (i) gap += moveGap(s, 1, hold, 3); row(b, all() & ~bit(gap), hold, i & 1); b += 1; } break;
            case Wide: for (int i = 0, c = s.rng.irange(3, 5); i < c; ++i) { if (i) gap += moveGap(s, 1, hold, 3); row(b, all() & ~(bit(gap) | bit(gap + 1)), hold, i & 1); b += 1; } break;
            case Stairs: { double st = hop(0.5, 0.18f) >= 1 ? 0.5 : 1; for (int i = 0, c = s.rng.irange(4, fast ? 9 : 6); i < c; ++i) { if (i) gap += dir; row(b, all() & ~(bit(gap) | bit(gap + dir)), 0.18f, i & 1); b += st; } gap += dir; b += 0.5; } break;
            case Halves: { int w = std::max(1, n / 2); for (int i = 0, c = s.rng.irange(3, 5); i < c; ++i) {
                    if (i) { int to = gap + w; int need = 1; if (hop(1, hold) < need) b += 0.5; gap = to; }
                    row(b, all() & ~span(gap, n - w), hold, i & 1); b += 1; } gap += (n - w) / 2; } break;
            case Slats: for (int i = 0, c = s.rng.irange(3, 6); i < c; ++i) {
                    if (i) gap += dir; uint32_t open = 0; for (int k = 0; k + 1 < n || (n % 2 == 0 && k < n); k += 2) open |= bit(gap + k);
                    row(b, all() & ~open, hold, i & 1); b += 1; } break;
            case Canal: { int len = s.rng.irange(3, 5), w = n / 2 - 1; int rail = gap - 1 - (w > 2);
                    row(b, bit(rail) | bit(rail + n / 2), (float)len + 0.2f, 1); int spot = 0; float bh = 0.2f;
                    for (int i = 0; i < len; ++i) { double at = b + i + 0.75; if (i) { int m = std::max(1, std::min(hop(1, bh), w - 1)); int to = mod(spot + (s.rng.chance(0.5f) ? m : 1), w); spot = to; }
                        row(at, all() & ~(bit(rail) | bit(rail + n / 2) | bit(rail + 1 + spot) | bit(rail + 1 + spot + n / 2)), bh); }
                    gap = rail + 1 + spot; b += len + 1; } break;
            case Twin: for (int i = 0, c = s.rng.irange(4, 6); i < c; ++i) { if (i) gap += moveGap(s, 1, hold, n / 4 + (fast ? 1 : 0)); row(b, all() & ~(bit(gap) | bit(gap + n / 2)), hold, i & 1); b += 1; } break;
            case Helix: { int turns = s.rng.irange(3, fast ? 7 : 5); float perBeat = (kTau / n) * (fast ? 1.5f : 1.f); double len = turns / (double)(fast ? 1.5 : 1.0); int seg = (int)std::lround(len * 4);
                    float q = turns * (kTau / n) / seg; (void)perBeat; uint32_t m = all() & ~(bit(gap) | bit(gap + dir) );
                    for (int i = 0; i < seg; ++i) { row(b + i * len / seg, m, (float)(len / seg), (i / 2) & 1); Row& r = rows.back(); r.in = dir * i * q; r.out = dir * (i + 1) * q; r.breathe = 0; r.vel = 1; r.swirl = 0; }
                    gap += dir * turns; b += len + 0.75; } break;
            case Lattice: for (int i = 0, c = s.rng.irange(4, 7); i < c; ++i) { if (i) gap += dir; uint32_t m = 0; for (int k = 1; k < n; k += 3) m |= bit(gap + k) | (fast ? 0 : 0); row(b, m | (dense > 0.3f ? m : m), 0.3f, i & 1);
                        if (dense > 0.3f) row(b, bit(gap + 2), 0.3f, 1); b += hop(0.75, 0.3f) >= 2 ? 0.75 : 1; } break;
            case Zipper: { double st = hop(0.5, 0.18f) >= 1 ? 0.5 : 1; for (int i = 0, c = s.rng.irange(4, 7); i < c; ++i) { if (i) gap += (i & 1) ? dir : -dir; row(b, all() & ~bit(gap), 0.18f, i & 1); b += st; } b += 0.5; } break;
            case Echo: for (int i = 0, c = s.rng.irange(2, 3); i < c; ++i) {
                    if (i) { int k = std::min(hop(1.5, 0.2f), n / 2); gap += dir * k; }
                    for (int j = 0; j < 3; ++j) row(b + j * 0.5, all() & ~bit(gap), 0.2f, j & 1); b += 2.5; } break;
            case Syncopate: { static const double t[] = {0, 0.75, 1.5, 2.5, 3.25, 4}; for (int i = 0; i < 6; ++i) { if (i) gap += moveGap(s, t[i] - t[i - 1], 0.2f, 2); row(b + t[i], all() & ~bit(gap), 0.2f, i & 1); } b += 5; } break;
            case Gates: { int c = s.rng.irange(3, fast ? 6 : 4); uint32_t rails = all() & ~(bit(gap) | bit(gap + n / 2)); row(b, rails, (float)c + 1.4f, 1);
                    int side = s.rng.irange(0, 1); for (int i = 0; i < c; ++i) row(b + 1.25 + i, bit(gap + ((i + side) & 1 ? n / 2 : 0)), 0.22f);
                    if (((c - 1 + side) & 1) == 0) gap += n / 2; b += c + 2.25; } break;
            case Drumroll: { row(b, all() & ~bit(gap), hold); for (int j = 1; j <= 4; ++j) row(b + 0.5 + j * 0.25, bit(gap - 1) | bit(gap + 1), 0.12f, j & 1);
                    b += 2.5; gap += moveGap(s, 1, hold, 3); row(b, all() & ~bit(gap), hold, 1); b += 1; } break;
            case Crescent: { int w = n / 2; double st = hop(0.5, 0.2f) >= 1 && dense > 0.2f ? 0.5 : 1; for (int i = 0, c = s.rng.irange(4, 8); i < c; ++i) { if (i) gap += dir; row(b, span(gap + 1, w), 0.2f, i & 1); b += st; } b += 0.5; } break;
        }
        gap = mod(gap, n);
        cursor = b + (dense > 0.7f ? 0.0 : dense > 0.3f ? 0.5 : 1.0);
        cursor = std::ceil(cursor * 2 - 1e-6) / 2;
    }

    // --- a tunnel between pillars --------------------------------------------------
    // Pillars of light cross the room four to a beat, in pairs. The opening between them winds, jumps, narrows and bends; stay inside it.
    struct Post { double beat, c, h, way; int only; bool main; };                 // where the opening is, half its height, the direction of travel, and which side if just one pillar comes
    struct Beam { double arrive, c, h, way, v; int handle, side; bool fresh, passed; };

    void verse(Sim& s) {
        enum { Wave, Zigzag, Breath, Sides, Steps, Flips, Bend };
        const double dense = sat(s.stage / 6.f + (s.difficulty > 1.01f ? 0.3f : 0.f)), A = 36 + 22 * dense, H = 47 - 16 * dense, reach = 4 + 30 * dense, period = dense > 0.7 ? 4 : dense > 0.3 ? 16 / 3.0 : 8;
        int kind = Wave; if (count) for (int tries = 0; tries < 40; ++tries) { kind = s.rng.irange(0, dense > 0.15 ? 6 : 3); if (kind != (int)lastPick) break; } lastPick = (uint32_t)kind;
        if (!count) way = s.rng.chance(0.5f) ? 0 : kPi; else if (const int t = s.rng.irange(0, 3)) { way += t == 1 ? (double)kPi : t == 2 ? kPi / 2.0 : -kPi / 2.0; cursor += 1.5; } ++count;       // the next stretch may come from another side
        const int sign = s.rng.chance(0.5f) ? 1 : -1, turn = s.rng.chance(0.5f) ? 1 : -1; const bool bends = s.rng.chance((float)dense * 0.7f); const double bend = turn * (kind == Bend ? 1.2 + dense : bends ? 0.25 + 0.65 * dense : 0) * kPi / 180.0;
        int at[9] = {}; for (int i = 1; i < 8; ++i) { const int k = s.rng.irange(0, 1), was = at[i - 1]; at[i] = was == 0 ? (k ? 1 : -1) : k ? 0 : -was; }
        for (int i = 0; i < 64; ++i) {
            const double t = i / 4.0, ends = std::min(1.0, std::min(t, 16 - t)); double c = 0, h = H; int only = 0; bool open = false;
            switch (kind) {
                case Wave: c = A * std::sin(2.0 * kPi * t / period) * sign; break;
                case Zigzag: { double q = t / period + 0.25; q -= std::floor(q); c = A * (1 - 4 * std::abs(q - 0.5)) * sign; } break;
                case Breath: c = A * 0.55 * std::sin(2.0 * kPi * t / 16) * sign; h = H * (1.2 - 0.36 * std::cos(2.0 * kPi * t)); break;
                case Sides: only = (i / 8 & 1) ? sign : -sign; open = i % 8 < 2; c = -only * (h + reach); break;
                case Steps: { const int k = i / 8; const double f = std::min(1.0, (t - 2 * k) / 0.9); c = A * (at[k] + (at[k + 1] - at[k]) * f * f * (3 - 2 * f)); } break;
                case Flips: open = i % 16 < 2; c = A * ((i / 16 & 1) ? -sign : sign); break;
                case Bend: break;
            }
            if (kind != Sides) c *= ends; way += bend; if (!open) posts.push_back({cursor + t, c, h, way, only, i % 4 == 0});
        }
        cursor += 16;
    }

    void tunnel(Sim& s, double now) {
        while (cursor < now / spb + 9) verse(s);
        const double v = def.vel * boost(s); size_t up = 0;
        for (; up < posts.size() && (posts[up].beat * spb - now) * v < 1000; ++up) for (int side : {1, -1}) { const Post& p = posts[up]; if (p.only && p.only != side) continue; const int h = s.makeFree(false, true); s.freeWalls[(size_t)h].c[0] = {p.main ? 1.f : 0.f, 0, 0, 1}; beams.push_back({p.beat * spb, p.c, p.h, p.way, v, h, side, true, false}); }
        posts.erase(posts.begin(), posts.begin() + (std::ptrdiff_t)up); const double X = std::cos(s.angle) * s.radius, Y = std::sin(s.angle) * s.radius;
        for (size_t i = 0; i < beams.size();) {
            Beam& b = beams[i]; FreeWall& w = s.freeWalls[(size_t)b.handle]; const double x = b.v * (b.arrive - now); if (x < -440) { w.alive = false; beams.erase(beams.begin() + (std::ptrdiff_t)i); continue; } ++i;
            const double c = std::cos(b.way), z = std::sin(b.way), y0 = b.c + b.side * b.h, y1 = b.side * 1000.0; auto at = [&](double p, double q) { return V2{(float)(p * c - q * z), (float)(p * z + q * c)}; };
            for (int k = 0; k < 4; ++k) w.old[k] = w.p[k]; w.p[0] = at(x - 9, y0); w.p[1] = at(x + 9, y0); w.p[2] = at(x + 9, y1); w.p[3] = at(x - 9, y1); if (b.fresh) { b.fresh = false; for (int k = 0; k < 4; ++k) w.old[k] = w.p[k]; }
            w.collide = x > -100 && x < 110 + 1.5 * b.v; w.c[0].a = x < -110 ? sat((float)(1 + (x + 110) / 300)) : 1;
            if (!b.passed && x < X * c + Y * z) { b.passed = true; const double m = b.side * (y0 - (Y * c - X * z)); if (m > 0 && m < 6 && now - closeAt > spb * 0.9) { closeAt = now; ++s.grazes; s.events.push_back({Event::Graze, Sfx::Graze, {}, (float)(1 - m / 6)}); } }
        }
    }

    std::vector<Post> posts; std::vector<Beam> beams; double way = 0, closeAt = -9;

    const LevelDef& def; uint32_t mods = 0, lastPick = 0; int n = 6, gap = 0, count = 0, layer = 0, pendingMix = -1, lastPhrase = -1;
    double spb = 0.5, cursor = 4; float react = 0.2f, swirl = 0, rushAmt = 0, spin = 0, spinDir = 1, spinAmt = 0.8f;
    std::vector<Row> rows; std::vector<std::pair<double, int>> shifts;
};

} // namespace

std::unique_ptr<Director> makeLevel(int i) { return std::make_unique<Score>(kLevels[(size_t)i % kLevels.size()]); }

} // namespace apo
