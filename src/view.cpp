#include "game.hpp"

namespace apo {

static Col turnHue(Col c, float turns) {
    if (std::abs(turns) < 1e-4f) return c;
    float mx = std::max({c.r, c.g, c.b}), mn = std::min({c.r, c.g, c.b}), d = mx - mn; if (d < 1e-4f) return c;
    float h = mx == c.r ? std::fmod((c.g - c.b) / d + 6, 6.f) : mx == c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4;
    Col p = hue(h / 6 + turns); return {mn + p.r * d, mn + p.g * d, mn + p.b * d, c.a};
}

void View::start(const LevelDef* d) {
    look = {}; sparks.clear(); trail.clear(); init_ = false; dead_ = 0; wave_ = 9; shake_ = 0; kick_ = 0; stage_ = 0; turn_ = 0;
    if (d) { sides_ = d->sides[0]; look.sidesA = look.sidesB = (float)sides_; }
}

void View::burst(V2 at, int n, float speed, Col c, float size, float span) {
    for (int i = 0; i < n && sparks.size() < 220; ++i) { float a = rng_.range(0, kTau), v = speed * rng_.range(0.25f, 1.f); sparks.push_back({at, polar(a, v), 0, span * rng_.range(0.5f, 1.f), size * rng_.range(0.6f, 1.3f), c}); }
}

void View::event(const Event& e, const Sim& s, const Settings& set) {
    V2 at = polar(s.angle, s.radius); Col a = look.accent, w{1, 1, 1, 0.9f};
    switch (e.type) {
        case Event::StageUp: wave_ = 0; shake_ = std::max(shake_, 5.f); if (set.particles) burst({0, 0}, 40, 520, a.alpha(0.8f), 9, 1.0f); break;
        case Event::Graze: if (set.particles) burst(at, 9, 190, a.alpha(0.9f), 6, 0.4f); break;
        case Event::Swap: if (set.particles) { burst(at, 12, 170, a.alpha(0.8f), 7, 0.35f); burst(at * -1, 12, 170, a.alpha(0.5f), 7, 0.35f); } break;
        case Event::Death: shake_ = 24; if (set.particles) { burst(at, 70, 620, w, 10, 1.0f); burst(at, 40, 300, a, 16, 1.3f); } break;
        default: break;
    }
}

void View::update(const Sim& s, const Settings& set, const LevelDef* def, float dt, float frac) {
    Look& k = look; const float trip = set.trip; t_ += dt; k.time = t_; k.trip = trip; k.frac = s.dead ? 1 : frac; k.sparks = &sparks; k.trail = &trail;
    float r = mix(s.lastRotation, s.rotation, frac); if (!init_) { lastRot_ = r; init_ = true; }
    if (set.spin) rot_ = wrapTau(rot_ - rad(r - lastRot_) * std::min(1.4f, trip / 0.7f)); lastRot_ = r; k.rot = rot_;

    if (s.dead) dead_ += dt;
    k.gone = s.dead ? smooth(dead_ / 0.7f) : 0;
    float ease = s.dead ? smooth(dead_ / 1.4f) : 0;
    const float stage = (float)s.stage;

    if (def) {
        const LevelDef& d = *def; float bpm = s.dir->bpm(s); k.beat = (float)(s.seconds() * bpm / 60); float f = k.beat - std::floor(k.beat); bool bar = ((int)std::floor(k.beat) & 3) == 0;
        k.kick = s.dead || !set.pulse ? 0 : std::exp(-f * 5.2f) * (bar ? 1.f : 0.72f); k.beatGap = d.vel * 60 / bpm; k.style = nullptr;
        float h = set.drift ? d.pal.drift * (t_ * 0.010f + stage * 0.12f) * std::min(1.4f, trip / 0.7f) : 0;
        k.deep = turnHue(hexc(d.pal.deep), h); k.mid = turnHue(hexc(d.pal.mid), h).scaled(1 + 0.07f * stage); k.wall = turnHue(hexc(d.pal.wall), h); k.accent = turnHue(hexc(d.pal.accent), h * 0.7f); k.hot = mixc(k.wall, {1, 1, 1, 1}, 0.72f);
        k.dark = d.mods & Dark ? 1.f : 0.f;
        if (set.contrast) { k.deep = {0, 0, 0, 1}; k.mid = {0.09f, 0.09f, 0.10f, 1}; k.wall = {1, 1, 1, 1}; k.accent = {1, 0.84f, 0.1f, 1}; k.hot = {1, 1, 1, 1}; k.dark *= 0.6f; }
        if (s.ls.sides != sides_) { k.sidesA = (float)sides_; k.sidesB = (float)s.ls.sides; k.morph = 0; sides_ = s.ls.sides; }
        k.morph = std::min(1.f, k.morph + dt / 0.38f);
        k.iris = approach(k.iris, (stage + 1) / 8.f, 3.5f, dt);
        float lean = 0.5f + 0.5f * stage / 7; bool t = set.tilt && !set.contrast;
        k.tiltX = t ? trip * lean * (0.26f * std::sin(t_ * 0.41f) + 0.10f * std::sin(t_ * 1.03f)) : 0; k.tiltY = t ? trip * lean * 0.28f * std::cos(t_ * 0.33f) : 0;
        k.zoom = (1 + 0.032f * k.kick * trip) * (1 + 0.16f * ease);
    } else {
        const auto& p = static_cast<const PackDirector&>(*s.dir); k.style = &p.style; Col m = p.style.mainCol(); float lum = std::max({m.r, m.g, m.b}); if (lum < 0.55f) m = mixc(m, {1, 1, 1, 1}, 0.9f - lum); m.a = 1; k.accent = m; k.wall = m; k.hot = {1, 1, 1, 1}; k.deep = p.style.bg(0).scaled(0.5f); k.mid = p.style.bg(1);
        k.tiltX = k.tiltY = 0; k.zoom = (set.pulse ? s.ls.pulseMin / std::max(1.f, s.pulse) : 1) * (1 + 0.10f * ease); k.beat = (float)(s.totalSeconds() * 2); k.kick = set.pulse && s.ls.beatPulseMax > 0 ? sat(s.beatPulse / s.ls.beatPulseMax) : 0;
        if (s.ls.cameraShake > 0) shake_ = std::max(shake_, s.ls.cameraShake * 0.6f); k.dark = 0; k.iris = 1;
    }
    wave_ += dt; k.wave = wave_ * 1500; k.waveAmt = wave_ < 1 ? (1 - wave_) : 0;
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
