#include "game.hpp"

namespace apo {

static Col turnHue(Col c, float turns) {
    if (std::abs(turns) < 1e-4f) return c;
    float mx = std::max({c.r, c.g, c.b}), mn = std::min({c.r, c.g, c.b}), d = mx - mn; if (d < 1e-4f) return c;
    float h = mx == c.r ? std::fmod((c.g - c.b) / d + 6, 6.f) : mx == c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4;
    Col p = hue(h / 6 + turns); return {mn + p.r * d, mn + p.g * d, mn + p.b * d, c.a};
}

// How the field stands at each evolution: lean, bend (+ tunnel, - dome), wind-up, wall height, colour turn, and which way the camera circles.
static constexpr int kPoses = 8;
// A level begins almost flat, so it can be read at once, and bends further with every evolution.
static const float kPose[kPoses][6] = {{0.07f, 0, 0, 1.0f, 0, 1}, {0.17f, 0.07f, 0.03f, 1.15f, 0.09f, -1}, {0.25f, -0.08f, -0.06f, 1.3f, -0.12f, 1}, {0.35f, 0.18f, 0.12f, 1.55f, 0.24f, -1}, {0.42f, -0.16f, -0.17f, 1.8f, 0.46f, 1}, {0.53f, 0.31f, 0.23f, 2.1f, -0.26f, -1}, {0.58f, -0.22f, -0.29f, 2.4f, 0.36f, 1}, {0.68f, 0.44f, 0.34f, 2.8f, 0.58f, -1}};

void View::start(const LevelDef* d) {
    look = {}; sparks.clear(); trail.clear(); init_ = false; dead_ = 0; wave_ = 9; shake_ = 0; lv_ = 0; whirl_ = push_ = pushTo_ = 0; std::copy(kPose[0], kPose[0] + 6, pose_); az_ = kPi / 2 + (d ? rng_.range(-0.8f, 0.8f) : 0);
    if (d) { sides_ = d->sides[0]; look.sidesA = look.sidesB = (float)sides_; }
}

void View::burst(V2 at, int n, float speed, Col c, float size, float span) {
    for (int i = 0; i < n && sparks.size() < 220; ++i) { float a = rng_.range(0, kTau), v = speed * rng_.range(0.25f, 1.f); sparks.push_back({at, polar(a, v), 0, span * rng_.range(0.5f, 1.f), size * rng_.range(0.6f, 1.3f), c}); }
}

void View::event(const Event& e, const Sim& s, const Settings& set) {
    V2 at = polar(s.angle, s.radius); Col a = look.accent, w{1, 1, 1, 0.9f};
    switch (e.type) {
        case Event::Graze: if (set.particles) burst(at, 9, 190, a.alpha(0.9f), 6, 0.4f); break;
        case Event::Swap: if (set.particles) { burst(at, 12, 170, a.alpha(0.8f), 7, 0.35f); burst(at * -1, 12, 170, a.alpha(0.5f), 7, 0.35f); } break;
        case Event::Death: shake_ = 24; if (set.particles) { burst(at, 70, 620, w, 10, 1.0f); burst(at, 40, 300, a, 16, 1.3f); } break;
        default: break;
    }
}

// A shock wave, a glow, a whirl of the room, and a new stance, shape and colour to settle into. All of it eases in; nothing snaps.
void View::evolve(const Settings& set) {
    wave_ = 0; shake_ = std::max(shake_, 5.f); whirl_ = pushTo_ = 1; if (set.particles) { burst({0, 0}, 70, 760, look.accent.alpha(0.9f), 10, 1.1f); burst({0, 0}, 40, 420, {1, 1, 1, 0.8f}, 7, 0.8f); }
}

void View::update(const Sim& s, const Settings& set, const LevelDef* def, float dt, float frac, const Tune& tune) {
    Look& k = look; const float trip = set.trip, tm = std::min(1.4f, trip / 0.7f); t_ += dt; k.time = t_; k.trip = trip; k.frac = s.dead ? 1 : frac; k.sparks = &sparks; k.trail = &trail;
    float r = mix(s.lastRotation, s.rotation, frac); if (!init_) { lastRot_ = r; init_ = true; }
    if (set.spin) rot_ = wrapTau(rot_ - rad(r - lastRot_) * tm); lastRot_ = r;

    const bool calm = set.contrast; pulse_.read(tune, dt); hear_ = approach(hear_, set.pulse && !s.dead && !calm ? 1 : 0, 8, dt); k.kick = pulse_.beat * hear_; k.leadAmt = pulse_.lead * hear_; k.leadAt = (float)pulse_.note; k.light = set.flash ? 1 : 0.25f;
    const int lv = std::max(0, tune.lv); if (lv > lv_ && !s.dead) evolve(set); lv_ = lv; const float* to = kPose[lv < kPoses ? lv : 4 + lv % 4]; for (int i = 0; i < 6; ++i) pose_[i] = approach(pose_[i], to[i], i == 4 ? 9 : 3.2f, dt);
    // The camera circles the field in time with the music, leans harder as the level evolves, and never sits still.
    const float lean = set.tilt && !calm ? std::min(1.15f, tm) : 0, live = set.field && !calm ? std::min(1.2f, tm) : 0, way = pose_[5]; const double turn = tune.beat * 2 * M_PI; whirl_ = std::max(0.f, whirl_ - dt / 0.9f); pushTo_ = approach(pushTo_, 0, 3.4f, dt); push_ = approach(push_, pushTo_, 11, dt); const float w = 4 * whirl_ * whirl_ * (1 - whirl_), grow = std::min(1.f, 0.12f + 0.18f * lv); auto sway = [&](double q, double o = 0) { return (float)std::sin(turn / q + o); };
    az_ += dt * way * (0.20f + 0.05f * std::min(7, lv) + 5.2f * w + 0.15f * k.kick); if (set.spin && !s.dead) rot_ = wrapTau(rot_ + dt * way * tm * (w * (def || s.ls.fastSpin <= 0 ? 5.5f : 1.f) + 0.12f * k.kick));
    { float d = std::fmod(rot_ - wasRot_ + 3 * kPi, kTau) - kPi; wasRot_ = rot_; spin_ = approach(spin_, std::min(std::abs(d) / std::max(dt, 0.001f) / kTau, 4.f), 4, dt); k.even = 0.9f * smooth((spin_ * k.sidesB / 2 - 1.2f) / 1.3f); } k.rot = rot_;      // a striped floor that spins fast flickers, so its stripes fade into one colour
    k.pitch = lean * (pose_[0] + grow * (0.07f * sway(16) + 0.05f * sway(6, 1)) + 0.16f * push_); k.az = az_; k.bowl = live * (pose_[1] + grow * (0.07f * sway(32) + 0.03f * k.kick)); k.twist = live * (pose_[2] + 0.10f * grow) * sway(32); k.ripple = live * grow * (5 + 2.5f * std::min(4, lv) + 7 * k.kick); k.phase = (float)std::fmod(turn / 2, 2 * M_PI); k.lift = calm ? 1 : mix(1, pose_[3] * (1 + 0.06f * k.kick), std::min(1.f, tm)); k.punch = 1 + std::min(1.f, tm) * 0.05f * k.kick;

    if (s.dead) dead_ += dt;
    k.gone = s.dead ? smooth(dead_ / 0.7f) : 0;
    float ease = s.dead ? smooth(dead_ / 1.4f) : 0;
    const float stage = (float)s.stage;

    if (def) {
        const LevelDef& d = *def; float bpm = s.dir->bpm(s); k.beat = (float)(s.seconds() * bpm / 60); k.beatGap = d.vel * 60 / bpm; k.style = nullptr;
        const float h = set.drift ? (d.pal.drift * t_ * 0.010f + (d.pal.drift > 0 ? pose_[4] : 0)) * tm : 0; const bool odd = d.pal.drift == 0 && set.drift && (lv & 1);
        k.deep = turnHue(hexc(d.pal.deep), h); k.mid = turnHue(hexc(d.pal.mid), h).scaled(1 + 0.06f * stage); k.wall = turnHue(hexc(d.pal.wall), h); k.accent = turnHue(hexc(d.pal.accent), h * 0.7f); if (odd) std::swap(k.wall, k.accent); k.hot = mixc(k.wall, {1, 1, 1, 1}, 0.72f);
        k.dark = d.mods & Dark ? 1.f : 0.f;
        if (set.contrast) { k.deep = {0, 0, 0, 1}; k.mid = {0.09f, 0.09f, 0.10f, 1}; k.wall = {1, 1, 1, 1}; k.accent = {1, 0.84f, 0.1f, 1}; k.hot = {1, 1, 1, 1}; k.dark *= 0.6f; }
        if (s.ls.sides != sides_) { k.sidesA = (float)sides_; k.sidesB = (float)s.ls.sides; k.morph = 0; sides_ = s.ls.sides; }
        k.morph = std::min(1.f, k.morph + dt / 0.38f);
        k.iris = approach(k.iris, (stage + 1) / 8.f, 3.5f, dt);
        k.zoom = (1 + (0.045f * k.kick + 0.10f * push_) * trip) * (1 + 0.16f * ease);
    } else {
        const auto& p = static_cast<const PackDirector&>(*s.dir); k.style = &p.style; Col m = p.style.mainCol(); float lum = std::max({m.r, m.g, m.b}); if (lum < 0.55f) m = mixc(m, {1, 1, 1, 1}, 0.9f - lum); m.a = 1; k.accent = m; k.wall = m; k.hot = {1, 1, 1, 1}; k.deep = p.style.bg(0).scaled(0.5f); k.mid = p.style.bg(1);
        // The style says how deep the scene should look; the camera leans by that much and swings around it.
        const float deep = set.depth ? p.style.skew * std::max(0.f, s.pulse3D) * std::max(0.35f, trip) / 0.7f : 0; if (lean > 0) { k.pitch = clampf(std::max(std::acos(1 / (1 + deep * std::min(1.f, 0.35f + 0.17f * lv))) + 0.12f * push_, k.pitch * 0.8f), 0, 0.86f); k.az = kPi / 2 + std::sin(az_ * 0.9f - kPi / 2 * 0.9f) * 1.25f; } k.bowl *= 0.8f; k.twist *= 0.6f; k.sidesA = k.sidesB = (float)std::max(3, s.ls.sides); k.morph = 1;
        k.zoom = (1 + (0.045f * k.kick + 0.10f * push_) * trip) * (1 + 0.10f * ease); k.beat = (float)tune.beat;
        if (s.ls.cameraShake > 0) shake_ = std::max(shake_, s.ls.cameraShake * 0.6f); k.dark = 0; k.iris = 1;
    }
    wave_ += dt; k.wave = wave_ * 1500; k.waveAmt = wave_ < 1 ? (1 - wave_) : 0; k.burst = set.flash && !calm ? 0.45f * smooth(wave_ / 0.14f) * std::exp(-wave_ * 4) : 0;
    shake_ = approach(shake_, 0, 7, dt); V2 sh{rng_.range(-1, 1), rng_.range(-1, 1)}; k.shake = set.shake && shake_ > 0.2f ? sh * (shake_ * trip) : V2{};
    k.blinkReady = def && s.ls.swapEnabled && !s.dead ? (s.swapReady() ? 1.f : 0.25f) : 0;

    float ang = mix(s.lastAngle, s.angle, s.justSwapped ? 1.f : frac);
    for (V2& p : trail) p.y += dt / 0.26f;
    if (!trail.empty()) trail.erase(trail.begin(), std::find_if(trail.begin(), trail.end(), [](V2 p) { return p.y < 1; }));
    if (set.trail && !s.dead && trail.size() < 160) trail.push_back({ang, 0});
    float drag = std::exp(-dt * 2.4f); for (Spark& p : sparks) { p.p = p.p + p.v * dt; p.v = p.v * drag; p.life += dt; }
    std::erase_if(sparks, [](const Spark& p) { return p.life >= p.span; });
}

} // namespace apo
