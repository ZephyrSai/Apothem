#include "sim.hpp"

namespace apo {

bool Timeline::step(int64_t now) {
    if (idx >= acts.size()) return true;
    while (idx < acts.size()) {
        Action& a = acts[idx];
        if (a.kind == Action::Do) {
            auto f = std::move(a.fn);             // the action may add to this very timeline
            f();
        } else if (a.kind == Action::WaitFor) {
            if (start < 0) start = now;
            if (now - start < a.ms) return false;
            start = -1;
        } else if (now < a.ms) return false;
        ++idx;
    }
    return true;
}

Sim::Sim(std::unique_ptr<Director> d, uint64_t seed, float dm, bool prac, bool fresh)
    : dir(std::move(d)), rng(seed), fxRng(seed ^ 0xA5A5A5A5ull), difficulty(dm), practice(prac), first(fresh) {
    walls.reserve(256); events.reserve(16);
    swapTimer = swapCooldown();
    dir->init(*this);
    ls.sides = std::max(3, ls.sides);
    pulseDelay += ls.pulseInitialDelay; beatPulseDelay += ls.beatPulseInitialDelay;
    if (dir->native()) swapTimer = swapCooldown();
    refreshBeatPulse();
}

void Sim::begin() { resetTime(); customScore = 0; started = true; dir->load(*this); }

float Sim::swapCooldown() const { return std::max(36.f * ls.swapCooldownMult, 8.f); }
float Sim::speedMultDM() const { float r = ls.speedMult * std::pow(difficulty, 0.65f); return ls.speedMax > 0 ? std::min(r, ls.speedMax) : r; }
float Sim::delayMultDM() const { float r = ls.delayMult / std::pow(difficulty, 0.10f); return ls.delayMax > 0 ? std::min(r, ls.delayMax) : r; }

void Sim::spawnWall(int side, float thickness, SpeedData sp, SpeedData cu, float hueMod) {
    if (walls.size() > 6000) return;           // a runaway script cannot eat all memory
    Wall w; float half = kPi / ls.sides, a = half * 2 * side, d = ls.wallSpawnDistance;
    w.ang[0] = a - half; w.ang[1] = a + half; w.ang[2] = a + half + ls.wallAngleLeft; w.ang[3] = a - half + ls.wallAngleRight;
    w.rad[0] = w.rad[1] = d; w.rad[2] = d + thickness + ls.wallSkewLeft; w.rad[3] = d + thickness + ls.wallSkewRight;
    w.speed = sp; w.curve = cu; w.hueMod = hueMod;
    walls.push_back(w);
}

void Sim::setSides(int n) { sound(Sfx::Beep); ls.sides = std::max(3, n); }

void Sim::incrementDifficulty() {
    if (!dir->native()) sound(Sfx::Stage);
    float sg = ls.rotationSpeed > 0 ? 1.f : -1.f;
    ls.rotationSpeed += ls.rotationSpeedInc * sg;
    if (std::abs(ls.rotationSpeed) > ls.rotationSpeedMax) ls.rotationSpeed = ls.rotationSpeedMax * sg;
    ls.rotationSpeed = -ls.rotationSpeed;
    fastSpin = ls.fastSpin;
    if (dir->native()) sound(Sfx::Stage);
}

void Sim::addMessage(std::string m, double d, bool snd) {
    for (char& c : m) c = (char)std::toupper((unsigned char)c);
    messageTimeline.run([this, m, snd] { if (snd) sound(Sfx::Beep); message = m; });
    messageTimeline.waitS(d / 60.0);
    messageTimeline.run([this] { message.clear(); });
}

void Sim::swapPlayer(bool snd) {
    angle += kPi; if (dir->native()) lastAngle = angle;
    dir->swapped(*this);
    events.push_back({Event::Swap, Sfx::Blink, {}, 0});
    if (snd) sound(Sfx::Blink);
}

void Sim::kill(bool force) {
    if (dead) return;
    const bool own = dir->native(); if (!own && hitFlash < 0.9f) sound(Sfx::Death);       // a wall that keeps touching does not start the sound over and over
    hitFlash = 1;
    dir->preDeath(*this);
    if (!force && (practice || ls.tutorial)) { if (own) sound(Sfx::Graze); return; }
    if (own) sound(Sfx::Death);
    dir->death(*this);
    dead = true; deathTime = seconds(); flash = 255; flashCol = {1, 1, 1, 1};
    events.push_back({Event::Death, Sfx::Death, {}, (float)deathTime});
}

int Sim::makeFree(bool deadly, bool collide) {
    int h = -1;
    for (int i = 0; i < (int)freeWalls.size(); ++i) if (!freeWalls[i].alive) { h = i; break; }
    if (h < 0) { if (freeWalls.size() > 6000) return 0; h = (int)freeWalls.size(); freeWalls.emplace_back(); }
    freeWalls[h] = FreeWall{}; freeWalls[h].alive = true; freeWalls[h].deadly = deadly; freeWalls[h].collide = collide;
    return h;
}

void Sim::refreshBeatPulse() { if (!dir->native()) radius = ls.radiusMin * (pulse / ls.pulseMin) + beatPulse; }

static bool inQuad(const V2 p[4], V2 q) {
    bool in = false;
    for (int i = 0, j = 3; i < 4; j = i++)
        if ((p[i].y > q.y) != (p[j].y > q.y) && q.x < (p[j].x - p[i].x) * (q.y - p[i].y) / (p[j].y - p[i].y) + p[i].x) in = !in;
    return in;
}

bool Sim::wallHits(const Wall& w, float a) const {
    float lo = std::min(std::min(w.rad[0], w.rad[1]), std::min(w.rad[2], w.rad[3])), hi = std::max(std::max(w.rad[0], w.rad[1]), std::max(w.rad[2], w.rad[3]));
    if (radius > hi || radius < lo * 0.45f) return false;
    V2 p[4]; for (int i = 0; i < 4; ++i) p[i] = polar(w.ang[i], w.rad[i]);
    return inQuad(p, polar(a, radius));
}
bool Sim::freeHits(const FreeWall& w, float a) const { return w.alive && w.collide && inQuad(w.p, polar(a, radius)); }

bool Sim::blocked(float a) const {
    for (auto& w : walls) if (wallHits(w, a)) return true;
    for (auto& w : freeWalls) if (freeHits(w, a)) return true;
    return false;
}

void placeTimed(Wall& w, double now, float R, float apoScale) {
    // The front face touches the player's circle exactly at `arrive`.
    auto dist = [&](float tau) {
        if (tau <= 0) return w.vel * tau;
        float far = tau * w.vel;
        return far * (1.f + w.rush * tau) + w.breathe * std::sin(tau * 7.f) * smooth((far - 90.f) / 320.f);
    };
    float tin = (float)(w.arrive - now), tout = tin + w.hold;
    float ri = std::max(0.f, R + dist(tin)) * apoScale, ro = std::max(0.f, R + dist(tout)) * apoScale;
    float si = w.swirl * std::max(0.f, tin), so = si;   // turns as one piece, and stops on landing
    w.ang[0] = w.baseAng - w.half + w.offIn + si; w.ang[1] = w.baseAng + w.half + w.offIn + si;
    w.ang[2] = w.baseAng + w.half + w.offOut + so; w.ang[3] = w.baseAng - w.half + w.offOut + so;
    w.rad[0] = w.rad[1] = ri; w.rad[2] = w.rad[3] = ro;
}

// What happens when the player touches a wall in an Open Hexagon level. Follows the rules of CPlayer::push,
// CWall::update and CCustomWallManager::handleCollision in SSVOpenHexagon 2.1.7 (Academic Free License 3.0):
// standing still in a wall is fatal unless the wall itself pushes the player out; moving slides along its nearest side.
static float cross(V2 a, V2 b) { return a.x * b.y - a.y * b.x; }
static float len2(V2 a) { return a.x * a.x + a.y * a.y; }
static V2 unit(V2 a) { const float l = std::sqrt(len2(a)); return l > 0 ? a * (1 / l) : V2{}; }
static bool inside(const V2 p[4], V2 q) {
    const float a = cross(p[1] - p[0], q - p[0]), b = cross(p[2] - p[1], q - p[1]), c = cross(p[3] - p[2], q - p[2]), d = cross(p[0] - p[3], q - p[3]);
    return (a <= 0 && b <= 0 && c <= 0 && d <= 0) || (a >= 0 && b >= 0 && c >= 0 && d >= 0);
}
static bool meets(V2 p, V2 q, float rr, V2 near, V2& out) {       // where the line through p and q crosses the player's circle, on the side closer to `near`
    const float dx = q.x - p.x, dy = q.y - p.y, a = dx * dx + dy * dy, b = 2 * (dx * p.x + dy * p.y), c = p.x * p.x + p.y * p.y - rr, d = b * b - 4 * a * c; if (d < 0) return false;
    auto at = [&](float t) { return V2{p.x + t * dx, p.y + t * dy}; }; if (d < 1e-4f) { out = at(-b / (2 * a)); return true; }
    const float s = std::sqrt(d); const V2 u = at((-b + s) / (2 * a)), v = at((-b - s) / (2 * a)); out = len2(u - near) > len2(v - near) ? v : u; return true;
}
void Sim::packWalls(int move) {
    const float R = radius, half = R * 0.5f, limit = ls.wallSpawnDistance * 1.1f; V2 pos, start, last; float safe = 0;
    auto place = [&] { pos = start = polar(angle, R); last = polar(lastAngle, R); safe = len2(last - polar(lastAngle + stride, R)) + 32; };
    auto turnTo = [&](V2 p) { angle = lastAngle + wrapPi(std::atan2(p.y, p.x) - lastAngle); place(); };
    // True when there is no way out.
    auto push = [&](const V2* p, V2 shove, float rr, int skip, int every) {
        if (!move && !moved) { V2 to = pos + shove; turnTo(to + unit(to - start)); return inside(p, pos); }
        V2 to = last + shove; if (inside(p, to)) return true; bool ok = false; float best = safe;
        for (int i = 0, j = 3; i < 4; i += every, j = i - 1) { V2 q; if (j != skip && meets(p[i], p[j], rr, to, q)) { const float d = len2(q - to); if (d < best) { to = q; ok = true; best = d; } } }
        if (!ok) return true; turnTo(to + unit(to - start) * 0.5f); return false;
    };
    place(); bool any = false; V2 p[4]; auto corners = [&](const Wall& w) { for (int i = 0; i < 4; ++i) p[i] = polar(w.ang[i], w.rad[i]); };
    for (Wall& w : walls) {
        w.speed.step(kFt); w.curve.step(kFt); int centre = 0, out = 0; const float d = w.speed.v * 5.f * kFt, turn = w.curve.v / 60.f * kFt; float far = 0;
        for (int i = 0; i < 4; ++i) { const V2 c = polar(w.ang[i], w.rad[i]); const float x = std::abs(c.x), y = std::abs(c.y); if (x < half && y < half) ++centre; else { if (x > limit || y > limit) ++out; w.rad[i] = std::max(0.f, w.rad[i] - d); } w.ang[i] += turn; far = std::max(far, w.rad[i]); }
        w.dead = centre == 4 || out == 4; if (dead || far < R * 0.9f || std::min({w.rad[0], w.rad[1], w.rad[2], w.rad[3]}) * 0.2f > R) continue;
        corners(w); if (!inside(p, pos)) continue; any = true;
        V2 shove{}; if (turn != 0 && (turn > 0 ? 1 : -1) != move) { const float c = std::cos(turn), s = std::sin(turn); shove = V2{pos.x * c - pos.y * s, pos.x * s + pos.y * c} - pos; }
        if (justSwapped || push(p, shove, R * R + 8, -1, 2)) kill(false);
    }
    if (any && !dead) for (const Wall& w : walls) { corners(w); if (inside(p, pos)) { kill(false); if (dead) break; } }
    if (dead) return;
    auto shoved = [&](const FreeWall& w) {        // a side that sweeps across the player carries the player along
        V2 v{}; for (int i = 0, j = 3; i < 4; j = i++) { if (j == w.killSide) continue; const V2 q[4] = {w.p[i], w.old[i], w.old[j], w.p[j]}; if (!inQuad(q, last)) continue; V2 a, b; if (meets(w.old[i], w.old[j], R * R, last, a) && meets(w.p[i], w.p[j], R * R, last, b)) { v = b - a; const V2 n = unit(v), m = unit(last); if (std::abs(n.x * m.x + n.y * m.y) > 0.15f) v = {}; } break; }
        return push(w.p, v, R * R, w.killSide, 1);
    };
    auto touching = [&](const FreeWall& w) { return w.alive && w.collide && inside(w.p, pos); };
    for (int round = 0; round < 3; ++round) { bool hit = false; for (const FreeWall& w : freeWalls) if (touching(w)) { if (round == 2 || (round == 0 && (justSwapped || w.deadly)) || shoved(w)) { kill(false); return; } hit = true; } if (!hit) return; }
}

void Sim::moveWalls(int) {
    double now = seconds(); float stop = radius * 0.5f, limit = ls.wallSpawnDistance * 1.35f;
    for (Wall& w : walls) {
        if (w.timed) {
            placeTimed(w, now, radius, 1.f / std::cos(w.half));
            w.dead = w.rad[2] < radius * 0.5f;
            continue;
        }
        w.speed.step(kFt); w.curve.step(kFt);
        int centre = 0, out = 0; float d = w.speed.v * 5.f * kFt;
        for (float& r : w.rad) {
            if (r < stop) { ++centre; continue; }
            if (r > limit) ++out;
            r = std::max(0.f, r - d);
        }
        if (w.curve.v != 0) { float t = w.curve.v / 60.f * kFt; for (float& a : w.ang) a += t; }
        w.dead = centre == 4 || out == 4;
    }
}

// Touching the side of a wall slides the player along it; being caught by its face is fatal.
void Sim::resolve(int move) {
    auto fix = [&](auto hits, float carry, float give) {
        if (justSwapped) return false;
        float home = lastAngle + carry;
        float best = 0; bool ok = false;
        if (!hits(home)) { best = home; ok = true; }
        else for (float e = give * 0.25f; e <= give && !ok; e += give * 0.25f)
            for (float sgn : {carry < 0 ? -1.f : 1.f, carry < 0 ? 1.f : -1.f})
                if (!hits(home + sgn * e)) { best = home + sgn * e; ok = true; break; }
        if (!ok) return false;
        // Move as far towards where the player wanted to go as the wall allows.
        float a = best, b = angle;
        if (std::abs(b - a) < 1.f) { for (int i = 0; i < 9; ++i) { float m = (a + b) * 0.5f; if (hits(m)) b = m; else a = m; } }
        angle = a;
        return true;
    };
    bool any = false;
    for (Wall& w : walls) {
        if (!wallHits(w, angle)) continue;
        any = true;
        float carry = w.timed ? 0.f : w.curve.v / 60.f * kFt * 1.02f;
        float slope = w.timed && w.hold > 0 ? std::abs(w.offOut - w.offIn) / w.hold / kTickRate : 0.f;
        float give = rad(w.timed ? 1.3f : 0.4f) + slope * 2.2f + std::abs(carry) * 0.5f;
        if (!fix([&](float a) { return wallHits(w, a); }, carry, give)) { kill(false); return; }
    }
    for (FreeWall& w : freeWalls) {
        if (!w.alive || !w.collide || !freeHits(w, angle)) continue;
        any = true;
        if (w.deadly || !fix([&](float a) { return freeHits(w, a); }, 0.f, rad(1.2f))) { kill(false); return; }
    }
    if (any && blocked(angle)) kill(false);
    (void)move;
}

void Sim::step(Input in) {
    if (!started) return;
    ++ticks; lastRotation = rotation; const float ft = kFt;
    if (flash > 0) flash = std::max(0.f, flash - 3 * ft);
    hitFlash = std::max(0.f, hitFlash - ft / (dir->native() ? 40.f : 100.f));
    lastAngle = angle; justSwapped = moved = false; lastInput = in;

    if (!dead) {
        if (ls.swapEnabled && swapTimer > 0) { swapTimer -= ft; if (swapTimer <= 0) sound(Sfx::BlinkReady); }
        if (!dir->input(*this, ft, in)) {
            stride = rad(ls.playerSpeedMult * (in.focus ? kPlayerFocus : kPlayerSpeed) * ft); angle += rad(ls.playerSpeedMult * (in.focus ? kPlayerFocus : kPlayerSpeed) * ft * in.move);
            float k = ft / 10.f * (in.move ? 2.f : 1.f), goal = in.move;
            tiltDir += clampf(goal - tiltDir, -k, k);
            if (ls.swapEnabled && in.swap && swapReady()) { swapPlayer(true); swapTimer = swapCooldown(); justSwapped = true; }
        }
        total += ft;
        if (pause > 0) pause -= ft; else { played += ft; incClock += ft; }

        if (dir->native()) {
            dir->step(*this, ft);
        } else {
            if (eventTimeline.step(playedMs())) { eventTimeline.clear(); eventTimeline.reset(); }
            if (messageTimeline.step(totalMs())) { messageTimeline.clear(); messageTimeline.reset(); }
            if (ls.incEnabled && incClock / 60.0 >= ls.incTime) { ++ls.currentIncrements; incrementDifficulty(); incClock = 0; mustChangeSides = true; }
            if (mustChangeSides && walls.empty()) {
                int n = rng.irange(ls.sidesMin, ls.sidesMax);
                ls.speedMult += ls.speedInc; ls.delayMult += ls.delayInc;
                if (ls.rndSides) setSides(n);
                mustChangeSides = false; sound(Sfx::Rise); dir->increment(*this);
            }
            if (!timePaused()) dir->step(*this, ft);
            for (auto& t : customTimelines) if (t.step(totalMs())) { t.clear(); t.reset(); }

            float sync = dmSync();
            if (!ls.manualBeatPulse) {
                if (beatPulseDelay <= 0) { beatPulse = ls.beatPulseMax; beatPulseDelay = ls.beatPulseDelayMax; }
                else beatPulseDelay -= ft * sync;
                if (beatPulse > 0) beatPulse -= 2.f * ft * sync * ls.beatPulseSpeedMult;
            }
            refreshBeatPulse();
            if (!ls.manualPulse) {
                if (pulseDelay <= 0) {
                    pulse += (pulseDir > 0 ? ls.pulseSpeed : -ls.pulseSpeedR) * ft * sync;
                    float lim = pulseDir > 0 ? ls.pulseMax : ls.pulseMin;
                    if ((pulseDir > 0 && pulse >= lim) || (pulseDir < 0 && pulse <= lim)) { pulse = lim; pulseDir = -pulseDir; if (pulseDir < 0) pulseDelay = ls.pulseDelayMax; }
                }
                pulseDelay -= ft * sync;
            }
            dir->after(*this, ft);
        }
        if (!dir->native()) packWalls(in.move); else { moveWalls(in.move); if (!dead) resolve(in.move); }
        std::erase_if(walls, [](const Wall& w) { return w.dead; });
    } else if (!dir->native()) ls.rotationSpeed *= std::pow(0.99f, 1.f);

    pulse3D += pulse3DSpeed * pulse3DDir * ft;
    if (pulse3D > pulse3DMax) pulse3DDir = -1; else if (pulse3D < pulse3DMin) pulse3DDir = 1;

    if (!dir->native() || dead) {
        float turn = ls.rotationSpeed * 10.f;
        if (fastSpin > 0) { turn += std::abs(smoother(fastSpin / std::max(1.f, ls.fastSpin)) / 3.5f * 17.f) * (turn < 0 ? -1.f : 1.f); fastSpin -= ft; }
        rotation += turn * ft;
        if (dir->native()) ls.rotationSpeed *= 0.985f;
    }
}

// ---------------------------------------------------------------- Autopilot
Input Autopilot::think(const Sim& s) {
    constexpr int kSteps = 44, kBins = 120; constexpr float dt = 1.f / 30.f, bin = kTau / kBins;
    Input out;
    if (s.dead) return out;
    if (cool > 0) --cool;
    if (s.ticks % 8 == 0 || !have) {
        static thread_local uint8_t occ[kSteps + 1][kBins]; static thread_local float val[kSteps + 1][kBins]; static thread_local int8_t step[kBins];
        std::memset(occ, 0, sizeof occ);
        // In pack levels the player's circle itself pulses; follow it exactly.
        float near_[kSteps + 1], far_[kSteps + 1]; near_[0] = far_[0] = s.radius;
        if (s.dir->native()) std::fill(near_, near_ + kSteps + 1, s.radius), std::fill(far_, far_ + kSteps + 1, s.radius);
        else {
            float p = s.pulse, pd = s.pulseDir, pw = s.pulseDelay, bp = s.beatPulse, bw = s.beatPulseDelay, sync = s.dmSync(); const LevelState& l = s.ls;
            for (int t = 1; t <= kSteps; ++t) { float lo = 1e9f, hi = 0; for (int k = 0; k < 8; ++k) {
                if (!l.manualBeatPulse) { if (bw <= 0) { bp = l.beatPulseMax; bw = l.beatPulseDelayMax; } else bw -= kFt * sync; if (bp > 0) bp -= 2 * kFt * sync * l.beatPulseSpeedMult; }
                if (!l.manualPulse) { if (pw <= 0) { p += (pd > 0 ? l.pulseSpeed : -l.pulseSpeedR) * kFt * sync; float lim = pd > 0 ? l.pulseMax : l.pulseMin; if ((pd > 0 && p >= lim) || (pd < 0 && p <= lim)) { p = lim; pd = -pd; if (pd < 0) pw = l.pulseDelayMax; } } pw -= kFt * sync; }
                float r = l.radiusMin * (p / l.pulseMin) + bp; lo = std::min(lo, r); hi = std::max(hi, r); }
                near_[t] = lo; far_[t] = hi; }
        }
        auto fill = [&](int t, const float a[4], const float r[4]) {
            float lo = std::min(r[0], r[1]), hi = std::max(r[2], r[3]), R = far_[t], Rn = near_[t];
            if (lo * 0.45f > R + 4 || hi < Rn - 6) return;
            // Edges at the player's circle, following a slanted wall if it has one.
            float f = hi > lo ? sat((R - r[0]) / std::max(1.f, r[3] - r[0])) : 0.f;
            float l = mix(a[0], a[3], f), h = mix(a[1], a[2], f), mid = (l + h) * 0.5f, half = (h - l) * 0.5f, ch = std::cos(std::min(half, 1.4f));
            float pad = rad(2.2f); int b0 = (int)std::floor((l - pad) / bin), b1 = (int)std::ceil((h + pad) / bin);
            for (int b = b0; b <= b1; ++b) {
                float th = b * bin; if (th < l - pad || th > h + pad) continue;
                float c = ch / std::cos(clampf(th - mid, -1.4f, 1.4f));
                if (lo * c < R + 5 && hi * c > Rn - 3) occ[t][mod(b, kBins)] = 1;
            }
        };
        double now = s.seconds();
        for (const Wall& w : s.walls) for (int t = 0; t <= kSteps; ++t) {
            float tt = t * dt;
            if (w.timed) {
                float tin = w.arrive - (float)now - tt; if (tin > 0.6f && w.vel * tin > 60) continue;
                Wall c = w; placeTimed(c, now + tt, s.radius, 1.f / std::cos(w.half)); fill(t, c.ang, c.rad);
            } else {
                SpeedData sp = w.speed; float d = 0, c = 0;
                if (sp.acc == 0) d = sp.v * 5 * tt * 60; else for (float q = 0; q < tt * 60; q += 1) { sp.step(1); d += sp.v * 5; }
                c = w.curve.v * tt;
                float a[4], r[4]; for (int i = 0; i < 4; ++i) { a[i] = w.ang[i] + c; r[i] = std::max(0.f, w.rad[i] - d); }
                fill(t, a, r);
            }
        }
        for (const FreeWall& w : s.freeWalls) if (w.alive && w.collide) for (int t = 0; t <= kSteps; ++t) for (int b = 0; b < kBins; ++b) {
            V2 q[4]; float n = t * dt * kTickRate; for (int i = 0; i < 4; ++i) q[i] = w.p[i] + (w.p[i] - w.old[i]) * n;
            if (inQuad(q, polar(b * bin, far_[t])) || inQuad(q, polar(b * bin, near_[t]))) for (int k = -2; k <= 2; ++k) occ[t][mod(b + k, kBins)] = 1;
        }
        const int reach = std::max(1, (int)(kPlayerSpeed * s.ls.playerSpeedMult * 60 * dt / 3.f * 0.93f));
        const int cd = (int)std::ceil(s.swapCooldown() / 60.f / dt);
        for (int b = 0; b < kBins; ++b) {
            float room = 0; for (int k = 1; k <= 14; ++k) if (occ[kSteps][mod(b + k, kBins)] || occ[kSteps][mod(b - k, kBins)]) break; else room = k;
            val[kSteps][b] = occ[kSteps][b] ? -1e6f : room * 0.05f;
        }
        for (int t = kSteps - 1; t >= 0; --t) for (int b = 0; b < kBins; ++b) {
            if (occ[t][b] && t > 0) { val[t][b] = -1e6f + t * 10.f; continue; }
            float best = -1e9f; int8_t bk = 0;
            for (int dirn : {1, -1}) for (int k = (dirn == 1 ? 0 : 1); k <= reach; ++k) {
                int nb = mod(b + dirn * k, kBins);
                if (k > 0 && (occ[t][nb] || occ[t + 1][nb])) break;
                float v = val[t + 1][nb] - k * 0.012f; if (v > best) { best = v; bk = (int8_t)(dirn * k); }
            }
            if (s.ls.swapEnabled && (t == 0 ? s.swapReady() : true)) {
                int nb = mod(b + kBins / 2, kBins); int t2 = std::min(kSteps, t + 1);
                if (!occ[t][nb] && !occ[t2][nb]) { float v = val[t2][nb] - 6.f - cd * 0.1f; if (v > best) { best = v; bk = 100; } }
            }
            float room = 0; for (int k = 1; k <= 5; ++k) if (occ[t][mod(b + k, kBins)] || occ[t][mod(b - k, kBins)]) break; else room = k;
            val[t][b] = best + room * 0.02f; if (t == 0) step[b] = bk;
        }
        int b = mod((int)std::lround(s.angle / bin), kBins); int8_t k = step[b];
        wantSwap = k == 100; target = k == 100 ? s.angle : s.angle + wrapPi((b + k) * bin - s.angle); have = true;
        if (k != 100 && std::abs(k) >= reach) target += (k > 0 ? 1 : -1) * bin * 2;
    }
    if (wantSwap && s.swapReady() && !cool) { out.swap = true; wantSwap = false; have = false; cool = 12; return out; }
    float d = target - s.angle, one = rad(kPlayerSpeed * s.ls.playerSpeedMult * kFt);
    if (std::abs(d) > one * 0.6f) out.move = d > 0 ? 1 : -1;
    return out;
}

} // namespace apo
