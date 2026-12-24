#import <CoreText/CoreText.h>
#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#import <QuartzCore/CAMetalLayer.h>
#include "render.hpp"
#include <atomic>
#include <simd/simd.h>
#include <unordered_map>

namespace apo {
namespace {

struct Vtx { float x, y, z; __fp16 r, g, b, a; float u, v; };
static_assert(sizeof(Vtx) == 28);
struct Uni {
    simd_float4 deep, mid, wall, accent; simd_float2 rot, tilt, shake, res; float zoom, aspect, camera, skew, time, beat, kick, trip, sidesA, sidesB, morph, wave,
        backdrop, dark, player, orbit, flash, gone, beatGap, warp, groundZ, drift, hdr, waveAmt, bowl, twist, ripple, phase, leadAt, leadAmt, burst, pad0;
};
struct Layer { simd_float4 colour; float count, step, alphaMult, fall; };
struct PostU { simd_float2 res; float echo, split, fold, spin, zoom, kick, time, pad; };
inline simd_float4 f4(Col c) { return {c.r, c.g, c.b, c.a}; }

struct Glyph { float u0, v0, u1, v1, ox, oy, w, h, adv; };
constexpr int kAtlas = 1024;

struct Batch { enum Pipe : uint8_t { Ground, Solid, Glow, Stack } pipe; int first, count; bool depth; Layer layer; };

class MetalRenderer final : public Renderer {
public:
    bool init(id<MTLDevice> d, const std::string& lib) {
        dev_ = d; NSError* e = nil; lib_ = [d newLibraryWithURL:[NSURL fileURLWithPath:@(lib.c_str())] error:&e]; if (!lib_) { NSLog(@"Apothem: shaders missing: %@", e); return false; }
        q_ = [d newCommandQueueWithMaxCommandBufferCount:3]; sem_ = dispatch_semaphore_create(3);
        auto ds = [&](bool on) { MTLDepthStencilDescriptor* x = [MTLDepthStencilDescriptor new]; x.depthCompareFunction = on ? MTLCompareFunctionLessEqual : MTLCompareFunctionAlways; x.depthWriteEnabled = on; return [d newDepthStencilStateWithDescriptor:x]; };
        dOn_ = ds(true); dOff_ = ds(false);
        MTLTextureDescriptor* t = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatR8Unorm width:kAtlas height:kAtlas mipmapped:NO]; t.storageMode = MTLStorageModeShared; t.usage = MTLTextureUsageShaderRead; atlas_ = [d newTextureWithDescriptor:t];
        world_.reserve(8192); ui_.reserve(4096); batches_.reserve(24); return true;
    }

    void configure(int w, int h, bool hdr, const Settings& s) override {
        MTLPixelFormat fmt = hdr ? MTLPixelFormatRGBA16Float : MTLPixelFormatBGRA8Unorm; int smp = s.smoothing ? 4 : 1; bool post = s.needsPost();
        if (fmt != fmt_ || smp != samples_) { fmt_ = fmt; samples_ = smp; pipes(); msaa_ = nil; }
        if (w != w_ || h != h_) { w_ = w; h_ = h; msaa_ = nil; scene_ = nil; echo_[0] = echo_[1] = nil; resetGlyphs(); }
        hdr_ = hdr; if (!w_ || !h_) return;
        if (!msaa_) {   // tile memory only: these never take up RAM
            auto mk = [&](MTLPixelFormat f) { MTLTextureDescriptor* t = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:f width:(NSUInteger)w_ height:(NSUInteger)h_ mipmapped:NO]; if (samples_ > 1) { t.textureType = MTLTextureType2DMultisample; t.sampleCount = 4; } t.storageMode = MTLStorageModeMemoryless; t.usage = MTLTextureUsageRenderTarget; return [dev_ newTextureWithDescriptor:t]; };
            msaa_ = mk(fmt_); depth_ = mk(MTLPixelFormatDepth32Float);
        }
        if (post && !scene_) {
            auto mk = [&](int a, int b) { MTLTextureDescriptor* t = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:fmt_ width:(NSUInteger)a height:(NSUInteger)b mipmapped:NO]; t.storageMode = MTLStorageModePrivate; t.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead; return [dev_ newTextureWithDescriptor:t]; };
            scene_ = mk(w_, h_); echo_[0] = mk(std::max(1, w_ / 2), std::max(1, h_ / 2)); echo_[1] = mk(std::max(1, w_ / 2), std::max(1, h_ / 2)); fresh_ = true;
        } else if (!post) releasePost();
        set_ = s;
    }
    void releasePost() override { scene_ = nil; echo_[0] = echo_[1] = nil; }
    float width() const override { return h_ ? 720.f * w_ / h_ : 1280.f; }
    void begin() override { world_.clear(); ui_.clear(); batches_.clear(); hasWorld_ = false; }

    // ---------------------------------------------------------------- world
    void world(const Sim& sim, const Look& k, const Settings& s) override {
        hasWorld_ = true; look_ = k; const bool pk = k.style != nullptr; Uni& u = uni_; u = {};
        u.deep = f4(k.deep); u.mid = f4(k.mid); u.wall = f4(k.wall); u.accent = f4(k.accent); u.rot = {std::cos(k.rot), std::sin(k.rot)}; u.tilt = {k.pitch, k.az}; u.shake = {k.shake.x, k.shake.y}; u.res = {(float)w_, (float)h_};
        u.zoom = 1 / std::max(0.05f, k.zoom); u.aspect = (float)w_ / std::max(1, h_); if (u.aspect < 4.f / 3) u.zoom *= (4.f / 3) / u.aspect;
        u.shake *= u.zoom;
        u.camera = 980; u.bowl = k.bowl; u.twist = k.twist; u.ripple = k.ripple; u.phase = k.phase; u.leadAt = k.leadAt; u.leadAmt = k.leadAmt * k.light; u.burst = k.burst; u.skew = pk ? k.squash : 1; u.time = k.time; u.beat = k.beat; u.kick = k.kick * k.light; u.trip = k.trip; u.sidesA = k.sidesA; u.sidesB = k.sidesB; u.morph = k.morph; u.wave = k.wave; u.waveAmt = k.waveAmt;
        u.backdrop = (float)s.backdrop; u.orbit = sim.radius; u.gone = k.gone; u.beatGap = std::max(40.f, k.beatGap); u.warp = s.warp ? k.trip : 0; u.groundZ = s.depth && !pk ? -kHeight : 0;
        const float ang = mix(sim.lastAngle, sim.angle, sim.justSwapped ? 1.f : k.frac); u.player = ang;
        u.dark = pk ? 0 : k.dark;
        const float back = (1 - k.frac) / kTickRate, bt = back * 60.f;                        // draw between the last two steps
        if (pk) packWorld(sim, k, s, ang, bt); else lightWorld(sim, k, s, ang, back);
        u.backdrop = (float)s.backdrop;
    }

    // Original levels: light, glass and depth.
    void lightWorld(const Sim& sim, const Look& k, const Settings& s, float ang, float back) {
        batches_.push_back({Batch::Ground, 0, 18 * 36 * (int)std::max(k.sidesA, k.sidesB), false, {}});
        const float H = s.depth ? kHeight * k.lift : 0, R = sim.radius; const double now = sim.seconds() - (sim.dead ? 0 : back); Col accent = k.accent;
        walls_.assign(sim.walls.begin(), sim.walls.end()); for (Wall& w : walls_) if (w.timed) placeTimed(w, now, R, 1.f / std::cos(w.half));
        // light falling in front of each wall
        if (s.glow) { int f = (int)world_.size(); for (Wall& w : walls_) { if (w.rad[0] < R * 0.55f || w.rad[0] > 1150) continue; float near = sat(1.25f - (w.rad[0] - R) / 620.f); Col g = k.wall.alpha(0.50f * near);
                V2 a = polar(w.ang[0], w.rad[0]), b = polar(w.ang[1], w.rad[1]), c = polar(w.ang[1], w.rad[1] - 74), d = polar(w.ang[0], w.rad[0] - 74); strip(a, b, c, d, -H, g); } add(Batch::Glow, f, false); }
        const float was = sim.dead ? 0 : back * kTickRate; if (s.glow && !sim.freeWalls.empty()) { int f = (int)world_.size(); for (const FreeWall& w : sim.freeWalls) if (w.alive) pillarGlow(w, k, H, was); add(Batch::Glow, f, false); }
        int f = (int)world_.size();
        for (Wall& w : walls_) wall(w, k, H, R);
        for (const FreeWall& w : sim.freeWalls) if (w.alive) pillar(w, k, H, was);
        add(Batch::Solid, f, true);
        f = (int)world_.size(); iris(k, R * k.punch, H); orbitRing(k, R, ang); add(Batch::Solid, f, false);
        if (s.glow) { f = (int)world_.size(); float o = R * 0.9f * (0.5f + 0.5f * k.iris); blob({0, 0}, o * 1.5f, mixc(accent, {1, 1, 1, 1}, 0.35f).alpha(0.30f + 0.08f * k.kick + 0.25f * k.iris), 1); add(Batch::Glow, f, false); }
        mote(sim, k, s, ang, R, accent);
    }

    void wall(const Wall& w, const Look& k, float H, float R) {
        float ri = std::max(w.rad[0], R * 0.42f), ro = std::max(w.rad[2], R * 0.42f); if (ro - ri < 0.2f || ri > 1300) return;
        float fade = smooth((w.rad[2] - R * 0.42f) / 26.f) , far = sat((ri - 780) / 400.f); fade *= 1 - far;
        // Merge neighbours so a row reads as one piece of glass.
        const float trip = std::min(1.f, k.trip); const int n = std::clamp((int)std::ceil((ro - ri) / 150), 1, 12); V2 a = polar(w.ang[0], ri), b = polar(w.ang[1], ri); Col body = w.shade ? mixc(k.wall, k.accent, 0.16f) : k.wall, in = mixc(body, k.hot, 0.30f + 0.10f * k.kick * trip), out = body.scaled(0.62f); in.a = out.a = fade;
        float lip = std::min(5.5f, (ro - ri) * 0.5f); V2 e = polar(w.ang[1], ri + lip), g = polar(w.ang[0], ri + lip); Col hot = k.hot; if (hdr_) hot = {hot.r * 1.9f, hot.g * 1.9f, hot.b * 1.9f, 1}; hot.a = fade; q4(a, b, e, g, 0.6f, hot, hot);
        Col top = body.scaled(0.58f), bot = mixc(body.scaled(0.30f), k.mid, 0.35f); top.a = fade; bot.a = fade; Col flank = top.scaled(0.72f), c0 = in; if (H > 0) face(a, b, H, top, bot);
        for (int i = 1; i <= n; ++i) { float t = (float)i / n, r = mix(ri, ro, t); V2 c = polar(mix(w.ang[1], w.ang[2], t), r), d = polar(mix(w.ang[0], w.ang[3], t), r); Col c1 = mixc(in, out, t); c1.a = fade; q4(a, b, c, d, 0, c0, c1); if (H > 0) { if (!(w.join & 1)) face(d, a, H, flank, bot); if (!(w.join & 2)) face(b, c, H, flank, bot); if (i == n) face(c, d, H, top.scaled(0.4f), bot); } a = d; b = c; c0 = c1; }
    }

    // A pillar of light, brightest where it frames the tunnel. Its light also falls into the opening, joined to that of its neighbours.
    static V2 between(const FreeWall& w, int i, float was) { return w.p[i] + (w.old[i] - w.p[i]) * was; }
    void pillarGlow(const FreeWall& w, const Look& k, float H, float was) {
        V2 a = between(w, 0, was), b = between(w, 1, was), n = (b - a) * (1 / 18.f), up{-n.y, n.x}, o = w.p[3] - w.p[0]; if (o.x * up.x + o.y * up.y < 0) up = up * -1.f; const float near = sat(1.2f - std::hypot(a.x, a.y) / 640) * w.c[0].a; if (near <= 0) return;
        a = a - n * 14; b = b + n * 14; strip(a, b, b - up * 46, a - up * 46, -H, k.wall.alpha((w.c[0].r > 0 ? 0.42f : 0.30f) * near));
    }
    void pillar(const FreeWall& w, const Look& k, float H, float was) {
        static const float cut[] = {0, 5.5f, 60, 130, 210, 300, 420, 560, 740, 1000}; const V2 a = between(w, 0, was), b = between(w, 1, was), n = (b - a) * (1 / 18.f); V2 up{-n.y, n.x}, o = w.p[3] - w.p[0]; if (o.x * up.x + o.y * up.y < 0) up = up * -1.f;
        const Col body = w.c[0].r > 0 ? mixc(k.wall, k.hot, 0.35f) : k.wall; const bool left = a.x * n.x + a.y * n.y > -9; Col hot = k.hot; if (hdr_) hot = {hot.r * 1.9f, hot.g * 1.9f, hot.b * 1.9f, 1};
        auto tone = [&](V2 p, float x) { const float r = std::hypot(p.x, p.y); Col c = body.scaled(mix(0.95f, 0.16f, smooth((r - 90) / 300)) * x); c.a = w.c[0].a * (1 - sat((r - 780) / 340)); return c; };
        for (int i = 0; i + 1 < 10; ++i) { const V2 p = a + up * cut[i], q = b + up * cut[i], r = b + up * cut[i + 1], s = a + up * cut[i + 1]; if (std::hypot(p.x, p.y) > 1120 && i) break; const Col c0 = tone(p, 1), c1 = tone(s, 1);
            if (!i) { Col h = hot; h.a = c0.a; q4(p, q, r, s, 0.6f, h, h); if (H > 0) face(p, q, H, tone(p, 0.58f), tone(p, 0.22f)); } else q4(p, q, r, s, 0, c0, c1);
            if (H > 0) { const V2 u = left ? p : q, v = left ? s : r; const Col t0 = tone(u, 0.42f), t1 = tone(v, 0.42f), d0 = tone(u, 0.14f), d1 = tone(v, 0.14f); vert(u, 0, t0, 0, 0); vert(v, 0, t1, 0, 0); vert(v, -H, d1, 0, 0); vert(u, 0, t0, 0, 0); vert(v, -H, d1, 0, 0); vert(u, -H, d0, 0, 0); } }
    }

    // The core is a camera iris: blades that open a stop at a time.
    void iris(const Look& k, float R, float) {
        float rp = R * 0.70f; int n0 = (int)k.sidesA, n1 = (int)k.sidesB, n = std::max(n0, n1); V2 v[16], h[16]; n = std::min(n, 12);
        auto corner = [&](int i) { auto at = [&](int m) { return (std::min((int)std::floor((float)i * m / n + 0.001f), m) + 0.5f) * kTau / m; }; float a = mix(at(n0), at(n1), smooth(k.morph)); return a - kTau / (n * 1.f) * 0.f; };
        float open = 0.16f + 0.62f * k.iris + 0.02f * k.kick, tw = (1 - open) * 1.25f;
        for (int i = 0; i < n; ++i) { float a = corner(i); v[i] = polar(a, rp); h[i] = polar(a + tw, rp * open); }
        for (int i = 0; i < n; ++i) { int j = (i + 1) % n; float sh = 0.16f + 0.10f * std::sin(i * 2.4f + 0.7f); Col c = mixc(k.deep, k.mid, 0.35f + sh), d = mixc(k.deep, k.mid, 0.85f + sh); c.a = d.a = 1;
            tri(v[i], v[j], h[i], 1, c, c, d); tri(v[j], h[j], h[i], 1, c, d, d); edge(v[j], h[i], 0.9f, 1.4f, k.accent.alpha(0.35f)); }
        Col hole = mixc(k.accent, {1, 1, 1, 1}, 0.45f); hole = hole.scaled(0.30f + 0.38f * k.iris + 0.12f * k.kick); hole.a = 1; for (int i = 1; i + 1 < n; ++i) tri(h[0], h[i], h[i + 1], 1, hole, hole, hole);
        Col rim = k.wall; rim.a = 1; for (int i = 0; i < n; ++i) { int j = (i + 1) % n; V2 a = v[i], b = v[j]; q4(a, b, b * 1.075f, a * 1.075f, 1.2f, mixc(rim, k.hot, 0.35f), rim); }
        // slow-time gauge, wrapped round the core
        if (k.flare > 0.001f) { Col c = k.flareOn > 0.01f ? mixc(k.accent, {1, 1, 1, 1}, 0.5f) : k.accent; c.a = 0.95f; int m = 48; for (int i = 0; i < m; ++i) { if ((i + 0.5f) / m > k.flare) break; float a0 = -kPi / 2 + kTau * i / m + 0.012f, a1 = -kPi / 2 + kTau * (i + 1) / m - 0.012f; q4(polar(a0, R * 0.80f), polar(a1, R * 0.80f), polar(a1, R * 0.85f), polar(a0, R * 0.85f), 1.3f, c, c); } }
    }

    // Focus marks along the player's path, like the engraving on a lens barrel.
    void orbitRing(const Look& k, float R, float ang) {
        for (int i = 0; i < 72; ++i) { float a = i * kTau / 72, d = std::abs(wrapPi(a - ang)); float al = 0.10f + 0.55f * std::exp(-d * d * 14); bool big = i % 6 == 0; V2 p = polar(a, R - (big ? 4.f : 1.8f)), q = polar(a, R + (big ? 4.f : 1.8f)); edge(p, q, big ? 1.3f : 0.9f, 1.1f, k.hot.alpha(al * (big ? 1.f : 0.7f))); }
    }

    void mote(const Sim& sim, const Look& k, const Settings& s, float ang, float R, Col accent) {
        int f = (int)world_.size(); V2 at = polar(ang, R);
        if (k.trail && s.trail && k.trail->size() > 1) { auto& t = *k.trail; for (size_t i = 0; i + 1 < t.size(); ++i) { float l0 = 1 - t[i].y, l1 = 1 - t[i + 1].y; if (l0 <= 0 || l1 <= 0 || std::abs(t[i].x - t[i + 1].x) > 1.0f) continue; Col c0 = accent.alpha(0.55f * l0 * l0), c1 = accent.alpha(0.55f * l1 * l1); float w0 = 5.f * l0, w1 = 5.f * l1;
                V2 a = polar(t[i].x, R - w0), b = polar(t[i].x, R + w0), c = polar(t[i + 1].x, R + w1), d = polar(t[i + 1].x, R - w1); vert(a, 2, c0, 0, 0); vert(b, 2, c0, 0, 0); vert(c, 2, c1, 0, 0); vert(a, 2, c0, 0, 0); vert(c, 2, c1, 0, 0); vert(d, 2, c1, 0, 0); } }
        if (s.glow && !sim.dead) blob(at, 34 + 3 * k.kick, accent.alpha(0.55f), 2);
        if (k.sparks) for (const Spark& p : *k.sparks) { float l = 1 - p.life / p.span; if (l > 0) blob(p.p, p.size * (0.5f + l), p.c.alpha(p.c.a * l), 3); }
        add(Batch::Glow, f, false); if (sim.dead) return;
        f = (int)world_.size(); float t = ang + sim.tiltDir * rad(17); auto kite = [&](float g, float z, Col c, Col tail) { V2 tip = at + polar(t, 11 + g), l = at + polar(t - rad(102), 6.6f + g), r = at + polar(t + rad(102), 6.6f + g), b = at + polar(t + kPi, 4.6f + g); tri(tip, l, r, z, c, tail, tail); tri(l, b, r, z, tail, tail, tail); };
        kite(3.0f, 2.0f, k.deep.scaled(0.35f), k.deep.scaled(0.35f)); Col body{1, 1, 1, 1}; if (hdr_) body = {2.2f, 2.2f, 2.2f, 1}; Col tail = mixc(accent, {1, 1, 1, 1}, 0.45f); if (k.blinkReady > 0) tail = mixc(tail, k.wall, 0.0f); kite(0, 2.4f, body, tail);
        if (k.blinkReady > 0) { V2 o = polar(ang + kPi, R); Col g = accent.alpha(0.55f * k.blinkReady); for (int i = 0; i < 4; ++i) { float a0 = i * kPi / 2; edge(o + polar(a0, 7), o + polar(a0 + kPi / 2, 7), 1.2f, 1.2f, g); } }
        add(Batch::Solid, f, false);
    }

    // Pack levels, drawn in the order and with the sizes Open Hexagon uses: floor, copies below, trail, walls, cap, centre, player.
    void packWorld(const Sim& sim, const Look& k, const Settings& s, float ang, float bt) {
        const Style& y = *k.style; int n = sim.ls.sides; float div = kTau / n; int f = (int)world_.size(); const float R = sim.radius, pr = R * 0.75f; const bool mono = s.contrast; const Col white{1, 1, 1, 1};
        auto floor = [&](int i) { Col c = s.backdrop == 0 || mono ? Col{0.02f, 0.02f, 0.02f, 1} : y.bg(i); return i % 2 == 0 && i == n - 1 && sim.ls.darkenUneven ? c.scaled(1 / 1.4f) : c; }; Col mean{0, 0, 0, 1}; for (int i = 0; i < n; ++i) { Col c = floor(i); mean.r += c.r / n; mean.g += c.g / n; mean.b += c.b / n; }
        for (int i = 0; i < n; ++i) { Col c = mixc(floor(i), mean, k.even); c.a = 1; const float a = rad(y.bgRot) + div * i, h = div * 0.50005f; tri({0, 0}, polar(a + h, 4500), polar(a - h, 4500), 0, c, c, c); }
        add(Batch::Solid, f, false);
        const int w0 = (int)world_.size(); const Col wc = mono ? white : y.calc(y.wall);
        for (const Wall& w : sim.walls) { Col c = w.hueMod != 0 && !mono ? shift(wc, w.hueMod) : wc; float back = w.speed.v * 5 * bt, ca = w.curve.v / 60 * bt; V2 p[4]; for (int i = 0; i < 4; ++i) p[i] = polar(w.ang[i] - ca, w.rad[i] < R * 0.5f ? w.rad[i] : w.rad[i] + back); q4(p[0], p[1], p[2], p[3], 0, c, c); }
        for (const FreeWall& w : sim.freeWalls) if (w.alive) for (int i : {0, 1, 2, 0, 2, 3}) vert(w.p[i], 0, w.c[i], 0, 0);
        const int w1 = (int)world_.size(); const Col mc = mono ? white : y.mainCol(), pc = mono ? Col{1, 0.85f, 0.2f, 1} : k.body; const V2 at = polar(ang, sim.dead ? R - 7.3f : R);
        auto ring = [&](V2 o, int m, float in, float wide, Col c) { for (int i = 0; i < m; ++i) { float a = kTau / m * i, h = kPi / m; q4(o + polar(a - h, in), o + polar(a + h, in), o + polar(a + h, in + wide), o + polar(a - h, in + wide), 0, c, c); } };
        ring({0, 0}, n, pr, 5, mc); if (k.deadHue >= 0) ring(at, 6, k.deadHue / 8, k.deadHue / 20, mono ? pc : hue((360 - k.deadHue) / 360));
        const int p1 = (int)world_.size(); { const float t = ang + k.lean * rad(24), side = 7.3f + k.wide; tri(at + polar(t, 7.3f), at + polar(t - rad(100), side), at + polar(t + rad(100), side), 0, pc, pc, pc); } const int t1 = (int)world_.size();
        Col cap = mono ? Col{0, 0, 0, 1} : y.capCol(); for (int i = 0; i < n; ++i) { float a = div * i; tri(polar(a - div / 2, pr), polar(a + div / 2, pr), {0, 0}, 0, cap, cap, cap); } const int c1 = (int)world_.size();
        if (s.depth && y.depth >= 1) {
            const float cnt = std::min(100.f, std::floor(y.depth)), step = y.spacing * y.persp * k.effect * 3.6f * 1.4f; const bool own = y.over.a <= 0 && !mono;
            auto stack = [&](int from, int to, Col c) { if (to > from) batches_.push_back({Batch::Stack, from, to - from, false, {y.darken == 0 ? simd_float4{} : f4({c.r / y.darken, c.g / y.darken, c.b / y.darken, c.a}), cnt, step, y.alphaMult, y.alphaFall}}); };
            const Col o = mono ? Col{0.5f, 0.5f, 0.5f, 1} : y.overCol(); stack(w0, w1, own ? wc : o); stack(w1, p1, o); stack(p1, t1, own ? pc : o);
        }
        f = (int)world_.size(); if (k.trail && s.trail && sim.showTrail) { auto& tr = *k.trail; const float o = R + 2.4f; for (size_t i = 0; i + 1 < tr.size(); ++i) { const float l0 = 1 - tr[i].y, l1 = 1 - tr[i + 1].y; if (l0 <= 0 || l1 <= 0 || std::abs(tr[i].x - tr[i + 1].x) > 1) continue; const float h0 = 3.4f + 3 * l0, h1 = 3.4f + 3 * l1; Col a = pc.alpha(0.5f * l0), b = pc.alpha(0.5f * l1); q4(polar(tr[i].x, o - h0), polar(tr[i].x, o + h0), polar(tr[i + 1].x, o + h1), polar(tr[i + 1].x, o - h1), 0, a, b); } }
        if (k.sparks) for (const Spark& p : *k.sparks) { const float r = p.size * std::pow(0.98f, 240 * p.life); const Col c = p.c.alpha(p.c.a * (1 - p.life / p.span)); for (int i = 0; i < 10; ++i) tri(p.p, p.p + polar(i * kTau / 10, r), p.p + polar((i + 1) * kTau / 10, r), 0, c, c, c); }
        add(Batch::Solid, f, false);
        batches_.push_back({Batch::Solid, w0, w1 - w0, false, {}}); batches_.push_back({Batch::Solid, t1, c1 - t1, false, {}}); batches_.push_back({Batch::Solid, w1, p1 - w1, false, {}}); batches_.push_back({Batch::Solid, p1, t1 - p1, false, {}});
    }
    // The original's hue change, whole numbers and overflow included: that is where its curving walls get their colours from.
    static Col shift(Col c, float h) {
        const double u = std::cos(h * 3.14f / 180.f), w = std::sin(h * 3.14f / 180.f), r = std::floor(c.r * 255.f + 0.01f), g = std::floor(c.g * 255.f + 0.01f), b = std::floor(c.b * 255.f + 0.01f); auto byte = [](double v) { return ((int)v & 255) / 255.f; };
        return {byte((.701 * u + .168 * w) * r + (-.587 * u + .330 * w) * g + (-.114 * u - .497 * w) * b), byte((-.299 * u - .328 * w) * r + (.413 * u + .035 * w) * g + (-.114 * u + .292 * w) * b), byte((-.3 * u + 1.25 * w) * r + (-.588 * u - 1.05 * w) * g + (.886 * u - .203 * w) * b), 1};
    }

    // ---------------------------------------------------------------- shapes
    void vert(V2 p, float z, Col c, float u, float v) { world_.push_back({p.x, p.y, z, (__fp16)c.r, (__fp16)c.g, (__fp16)c.b, (__fp16)c.a, u, v}); }
    void tri(V2 a, V2 b, V2 c, float z, Col ca, Col cb, Col cc) { vert(a, z, ca, 0, 0); vert(b, z, cb, 0, 0); vert(c, z, cc, 0, 0); }
    void q4(V2 a, V2 b, V2 c, V2 d, float z, Col in, Col out) { tri(a, b, c, z, in, in, out); tri(a, c, d, z, in, out, out); }
    void face(V2 a, V2 b, float H, Col t, Col o) { vert(a, 0, t, 0, 0); vert(b, 0, t, 0, 0); vert(b, -H, o, 0, 0); vert(a, 0, t, 0, 0); vert(b, -H, o, 0, 0); vert(a, -H, o, 0, 0); }
    void strip(V2 a, V2 b, V2 c, V2 d, float z, Col g) { vert(a, z, g, 0, 0); vert(b, z, g, 0, 0); vert(c, z, g, 0, 1); vert(a, z, g, 0, 0); vert(c, z, g, 0, 1); vert(d, z, g, 0, 1); }
    void edge(V2 a, V2 b, float w, float z, Col c) { V2 d = b - a; float l = std::hypot(d.x, d.y); if (l < 1e-4f) return; V2 n{-d.y / l * w * 0.5f, d.x / l * w * 0.5f}; tri(a + n, b + n, b - n, z, c, c, c); tri(a + n, b - n, a - n, z, c, c, c); }
    void blob(V2 o, float r, Col c, float z) { V2 a{o.x - r, o.y - r}, b{o.x + r, o.y - r}, d{o.x + r, o.y + r}, e{o.x - r, o.y + r}; vert(a, z, c, -1, -1); vert(b, z, c, 1, -1); vert(d, z, c, 1, 1); vert(a, z, c, -1, -1); vert(d, z, c, 1, 1); vert(e, z, c, -1, 1); }
    void add(Batch::Pipe p, int first, bool depth) { int n = (int)world_.size() - first; if (n > 0) batches_.push_back({p, first, n, depth, {}}); }

    // ---------------------------------------------------------------- interface
    void uv(V2 p, Col c, float u, float v) { float k = h_ / 720.f; ui_.push_back({p.x * k, p.y * k, 0, (__fp16)c.r, (__fp16)c.g, (__fp16)c.b, (__fp16)c.a, u, v}); }
    void quad(V2 a, V2 b, V2 c, V2 d, Col ca, Col cb) override { uv(a, ca, -1, 0); uv(b, ca, -1, 0); uv(c, cb, -1, 0); uv(a, ca, -1, 0); uv(c, cb, -1, 0); uv(d, cb, -1, 0); }
    void rect(float x, float y, float w, float h, Col c) override { quad({x, y}, {x + w, y}, {x + w, y + h}, {x, y + h}, c, c); }
    void line(V2 a, V2 b, float w, Col c) override { V2 d = b - a; float l = std::hypot(d.x, d.y); if (l < 1e-4f) return; V2 n{-d.y / l * w * 0.5f, d.x / l * w * 0.5f}; quad(a + n, b + n, b - n, a - n, c, c); }
    void arc(V2 o, float r, float w, float a0, float a1, Col c) override { int n = std::max(2, (int)(std::abs(a1 - a0) * std::max(6.f, r * 0.35f))); n = std::min(n, 160); for (int i = 0; i < n; ++i) { float x = mix(a0, a1, (float)i / n), y = mix(a0, a1, (float)(i + 1) / n); quad(o + polar(x, r - w / 2), o + polar(x, r + w / 2), o + polar(y, r + w / 2), o + polar(y, r - w / 2), c, c); } }

    CTFontRef font(Font f, int px) {
        uint32_t k = (uint32_t)f << 16 | (uint32_t)px; auto it = fonts_.find(k); if (it != fonts_.end()) return it->second;
        CTFontRef c = CTFontCreateWithName(f == Font::Display ? CFSTR("DINCondensed-Bold") : CFSTR("DINAlternate-Bold"), px, nullptr); fonts_[k] = c; return c;
    }
    void resetGlyphs() { glyphs_.clear(); for (auto& f : fonts_) CFRelease(f.second); fonts_.clear(); sx_ = sy_ = 1; sh_ = 0; }
    const Glyph* glyph(Font f, int px, uint16_t ch) {
        uint64_t k = (uint64_t)f << 40 | (uint64_t)px << 20 | ch; auto it = glyphs_.find(k); if (it != glyphs_.end()) return &it->second;
        CTFontRef ct = font(f, px), other = nullptr; CGGlyph g = 0; UniChar u = ch;
        if (!CTFontGetGlyphsForCharacters(ct, &u, &g, 1)) { CFStringRef one = CFStringCreateWithCharacters(nullptr, &u, 1); other = CTFontCreateForString(ct, one, CFRangeMake(0, 1)); CFRelease(one); if (other) ct = other; if (!CTFontGetGlyphsForCharacters(ct, &u, &g, 1)) { u = '?'; CTFontGetGlyphsForCharacters(ct, &u, &g, 1); } }
        CGRect r; CTFontGetBoundingRectsForGlyphs(ct, kCTFontOrientationHorizontal, &g, &r, 1); CGSize ad; CTFontGetAdvancesForGlyphs(ct, kCTFontOrientationHorizontal, &g, &ad, 1);
        int x0 = (int)std::floor(r.origin.x) - 1, y0 = (int)std::floor(r.origin.y) - 1, w = (int)std::ceil(r.origin.x + r.size.width) + 1 - x0, h = (int)std::ceil(r.origin.y + r.size.height) + 1 - y0; Glyph o{}; o.adv = (float)ad.width;
        if (r.size.width > 0 && w < 900 && h < 900) {
            if (sx_ + w + 1 > kAtlas) { sx_ = 1; sy_ += sh_ + 1; sh_ = 0; } if (sy_ + h + 1 > kAtlas) { full_ = true; if (other) CFRelease(other); return nullptr; }
            std::vector<uint8_t> px8((size_t)(w * h)); CGColorSpaceRef gs = CGColorSpaceCreateDeviceGray(); CGContextRef cx = CGBitmapContextCreate(px8.data(), (size_t)w, (size_t)h, 8, (size_t)w, gs, (CGBitmapInfo)kCGImageAlphaNone); CGContextSetGrayFillColor(cx, 1, 1); CGContextSetAllowsFontSmoothing(cx, false); CGPoint at{(CGFloat)-x0, (CGFloat)-y0}; CTFontDrawGlyphs(ct, &g, &at, 1, cx); CGContextRelease(cx); CGColorSpaceRelease(gs);
            [atlas_ replaceRegion:MTLRegionMake2D((NSUInteger)sx_, (NSUInteger)sy_, (NSUInteger)w, (NSUInteger)h) mipmapLevel:0 withBytes:px8.data() bytesPerRow:(NSUInteger)w];
            o.u0 = (float)sx_ / kAtlas; o.v0 = (float)sy_ / kAtlas; o.u1 = (float)(sx_ + w) / kAtlas; o.v1 = (float)(sy_ + h) / kAtlas; o.ox = (float)x0; o.oy = (float)-(y0 + h); o.w = (float)w; o.h = (float)h; sx_ += w + 1; sh_ = std::max(sh_, h);
        }
        if (other) CFRelease(other);
        return &(glyphs_[k] = o);
    }
    static std::vector<uint16_t>& utf16(const std::string& s) { static std::vector<uint16_t> o; o.clear(); for (size_t i = 0; i < s.size();) { uint8_t c = (uint8_t)s[i]; uint32_t v; int n; if (c < 0x80) v = c, n = 1; else if (c >> 5 == 6) v = c & 31, n = 2; else if (c >> 4 == 14) v = c & 15, n = 3; else v = '?', n = 1; for (int k = 1; k < n && i + (size_t)k < s.size(); ++k) v = v << 6 | ((uint8_t)s[i + (size_t)k] & 63); o.push_back((uint16_t)v); i += (size_t)n; } return o; }
    int pxFor(float size) const { float k = h_ / 720.f; int px = std::max(6, (int)std::lround(size * k)); return px > 160 ? px / 8 * 8 : px; }
    float measure(Font f, float size, const std::string& s, float track, bool fd) override { int px = pxFor(size); float x = 0, k = 720.f / std::max(1, h_); const Glyph* z = glyph(f, px, '0'); for (uint16_t c : utf16(s)) { const Glyph* g = fd && c >= '0' && c <= '9' ? z : glyph(f, px, c); if (g) x += g->adv * k + track; } return x - track; }
    float text(Font f, float size, float x, float y, const std::string& s, Col c, float align, float track, bool fd) override {
        int px = pxFor(size); float k = h_ / 720.f, w = align != 0 ? measure(f, size, s, track, fd) : 0, pen = (x - w * align) * k, base = std::round(y * k); pen = std::round(pen); float zw = 0; if (fd) if (auto z = glyph(f, px, '0')) zw = z->adv;
        for (uint16_t ch : utf16(s)) { const Glyph* g = glyph(f, px, ch); if (!g) continue; bool dig = fd && ch >= '0' && ch <= '9'; float a = dig ? zw : g->adv, off = dig ? (zw - g->adv) * 0.5f : 0;
            if (g->w > 0) { float X = std::round(pen + g->ox + off), Y = base + g->oy, X1 = X + g->w, Y1 = Y + g->h; auto v = [&](float px_, float py, float U, float V) { ui_.push_back({px_, py, 0, (__fp16)c.r, (__fp16)c.g, (__fp16)c.b, (__fp16)c.a, U, V}); };
                v(X, Y, g->u0, g->v0); v(X1, Y, g->u1, g->v0); v(X1, Y1, g->u1, g->v1); v(X, Y, g->u0, g->v0); v(X1, Y1, g->u1, g->v1); v(X, Y1, g->u0, g->v1); }
            pen += a + track * k; }
        return pen / k;
    }

    // ---------------------------------------------------------------- submit
    void draw(void* drawable, void* texture) override {
        id<CAMetalDrawable> dr = (__bridge id<CAMetalDrawable>)drawable; id<MTLTexture> target = dr ? dr.texture : (__bridge id<MTLTexture>)texture; if (!target || !msaa_) return;
        if (dispatch_semaphore_wait(sem_, dispatch_time(DISPATCH_TIME_NOW, 200 * NSEC_PER_MSEC)) != 0) return;     // never waits forever on the GPU
        size_t need = (world_.size() + ui_.size()) * sizeof(Vtx) + 64; slot_ = (slot_ + 1) % 3; if (!buf_[slot_] || buf_[slot_].length < need) buf_[slot_] = [dev_ newBufferWithLength:std::max<size_t>(need * 3 / 2, 192 << 10) options:MTLResourceStorageModeShared | MTLResourceCPUCacheModeWriteCombined];
        id<MTLBuffer> vb = buf_[slot_]; std::memcpy(vb.contents, world_.data(), world_.size() * sizeof(Vtx)); size_t uo = world_.size() * sizeof(Vtx); std::memcpy((char*)vb.contents + uo, ui_.data(), ui_.size() * sizeof(Vtx)); vertexBytes = need;
        id<MTLCommandBuffer> cb = [q_ commandBuffer]; const bool post = scene_ && hasWorld_; auto drawUI = [&](id<MTLRenderCommandEncoder> e, id<MTLRenderPipelineState> p) { if (ui_.empty()) return; simd_float2 sz{(float)w_, (float)h_}; [e setRenderPipelineState:p]; [e setVertexBuffer:vb offset:uo atIndex:0]; [e setVertexBytes:&sz length:8 atIndex:1]; [e setFragmentTexture:atlas_ atIndex:0]; [e drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:ui_.size()]; };
        {
            MTLRenderPassDescriptor* rp = [MTLRenderPassDescriptor renderPassDescriptor]; id<MTLTexture> out = post ? scene_ : target; rp.colorAttachments[0].loadAction = MTLLoadActionClear; rp.colorAttachments[0].clearColor = hasWorld_ && !look_.style ? MTLClearColorMake(look_.deep.r * 0.5, look_.deep.g * 0.5, look_.deep.b * 0.5, 1) : MTLClearColorMake(0, 0, 0, 1);
            if (samples_ > 1) { rp.colorAttachments[0].texture = msaa_; rp.colorAttachments[0].resolveTexture = out; rp.colorAttachments[0].storeAction = MTLStoreActionMultisampleResolve; } else { rp.colorAttachments[0].texture = out; rp.colorAttachments[0].storeAction = MTLStoreActionStore; }
            rp.depthAttachment.texture = depth_; rp.depthAttachment.loadAction = MTLLoadActionClear; rp.depthAttachment.clearDepth = 1; rp.depthAttachment.storeAction = MTLStoreActionDontCare;
            id<MTLRenderCommandEncoder> e = [cb renderCommandEncoderWithDescriptor:rp];
            if (hasWorld_) { [e setVertexBuffer:vb offset:0 atIndex:0]; [e setVertexBytes:&uni_ length:sizeof uni_ atIndex:1]; [e setFragmentBytes:&uni_ length:sizeof uni_ atIndex:1];
                for (const Batch& b : batches_) { if (b.count <= 0) continue; [e setDepthStencilState:b.depth ? dOn_ : dOff_]; [e setRenderPipelineState:b.pipe == Batch::Ground ? pGround_ : b.pipe == Batch::Glow ? pGlow_ : b.pipe == Batch::Stack ? pStack_ : pSolid_];
                    if (b.pipe == Batch::Stack) { [e setVertexBytes:&b.layer length:sizeof(Layer) atIndex:2]; [e drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:(NSUInteger)b.first vertexCount:(NSUInteger)b.count instanceCount:(NSUInteger)b.layer.count]; } else [e drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:(NSUInteger)b.first vertexCount:(NSUInteger)b.count]; } }
            [e setDepthStencilState:dOff_]; if (!post) drawUI(e, pUI_); [e endEncoding];
        }
        if (post) {
            // Open Hexagon levels stay free of trails, split and mirrors.
            PostU p{}; p.res = {(float)w_, (float)h_}; float t = look_.trip; const bool plain = look_.style; if (plain) fresh_ = true; p.echo = set_.echo && !plain ? t : 0; p.split = set_.split && !plain ? t : 0; p.fold = set_.kaleido && !plain ? t : 0; p.spin = 0.010f * t; p.zoom = 0.985f - 0.006f * look_.kick * t; p.kick = look_.kick; p.time = look_.time;
            auto pass = [&](id<MTLTexture> to, id<MTLRenderPipelineState> ps, id<MTLTexture> a, id<MTLTexture> b, bool ui) { MTLRenderPassDescriptor* rp = [MTLRenderPassDescriptor renderPassDescriptor]; rp.colorAttachments[0].texture = to; rp.colorAttachments[0].loadAction = MTLLoadActionDontCare; rp.colorAttachments[0].storeAction = MTLStoreActionStore; id<MTLRenderCommandEncoder> e = [cb renderCommandEncoderWithDescriptor:rp]; [e setRenderPipelineState:ps]; [e setFragmentBytes:&p length:sizeof p atIndex:0]; [e setFragmentTexture:a atIndex:0]; [e setFragmentTexture:b atIndex:1]; [e drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3]; if (ui) drawUI(e, pUI1_); [e endEncoding]; };
            if (fresh_ && !plain) { fresh_ = false; for (auto& x : echo_) { MTLRenderPassDescriptor* rp = [MTLRenderPassDescriptor renderPassDescriptor]; rp.colorAttachments[0].texture = x; rp.colorAttachments[0].loadAction = MTLLoadActionClear; rp.colorAttachments[0].storeAction = MTLStoreActionStore; [[cb renderCommandEncoderWithDescriptor:rp] endEncoding]; } }
            if (!plain && (set_.echo || set_.kaleido)) { pass(echo_[1], pEcho_, scene_, echo_[0], false); std::swap(echo_[0], echo_[1]); }
            pass(target, pPost_, scene_, echo_[0], true);
        }
        dispatch_semaphore_t sm = sem_; auto ms = std::shared_ptr<std::atomic<double>>(ms_); [cb addCompletedHandler:^(id<MTLCommandBuffer> c) { ms->store((c.GPUEndTime - c.GPUStartTime) * 1000); dispatch_semaphore_signal(sm); }];
        if (dr) [cb presentDrawable:dr]; [cb commit]; if (!dr) [cb waitUntilCompleted]; gpuMs = ms_->load();
        if (full_) { full_ = false; resetGlyphs(); }
    }

    static constexpr float kHeight = 58;
private:
    void pipes() {
        auto mk = [&](NSString* v, NSString* f, int blend, int smp, bool depth) { MTLRenderPipelineDescriptor* d = [MTLRenderPipelineDescriptor new]; d.vertexFunction = [lib_ newFunctionWithName:v]; d.fragmentFunction = [lib_ newFunctionWithName:f]; d.rasterSampleCount = (NSUInteger)smp; if (depth) d.depthAttachmentPixelFormat = MTLPixelFormatDepth32Float; auto* c = d.colorAttachments[0]; c.pixelFormat = fmt_;
            if (blend) { c.blendingEnabled = YES; c.sourceRGBBlendFactor = blend == 1 ? MTLBlendFactorSourceAlpha : MTLBlendFactorOne; c.destinationRGBBlendFactor = blend == 1 ? MTLBlendFactorOneMinusSourceAlpha : MTLBlendFactorOne; c.sourceAlphaBlendFactor = MTLBlendFactorZero; c.destinationAlphaBlendFactor = MTLBlendFactorOne; } NSError* e = nil; id<MTLRenderPipelineState> p = [dev_ newRenderPipelineStateWithDescriptor:d error:&e]; if (!p) NSLog(@"Apothem: %@", e); return p; };
        pGround_ = mk(@"ground_v", @"ground_f", 0, samples_, true); pSolid_ = mk(@"world_v", @"solid_f", 1, samples_, true); pGlow_ = mk(@"world_v", @"glow_f", 2, samples_, true); pStack_ = mk(@"layer_v", @"solid_f", 1, samples_, true); pUI_ = mk(@"ui_v", @"ui_f", 1, samples_, true); pUI1_ = mk(@"ui_v", @"ui_f", 1, 1, false); pEcho_ = mk(@"full_v", @"echo_f", 0, 1, false); pPost_ = mk(@"full_v", @"post_f", 0, 1, false);
    }
    id<MTLDevice> dev_; id<MTLLibrary> lib_; id<MTLCommandQueue> q_; dispatch_semaphore_t sem_; id<MTLRenderPipelineState> pGround_, pSolid_, pGlow_, pStack_, pUI_, pUI1_, pEcho_, pPost_; id<MTLDepthStencilState> dOn_, dOff_;
    id<MTLTexture> msaa_, depth_, scene_, echo_[2], atlas_; id<MTLBuffer> buf_[3]; int slot_ = 0, w_ = 0, h_ = 0, samples_ = 0; MTLPixelFormat fmt_ = MTLPixelFormatInvalid; bool hdr_ = false, hasWorld_ = false, fresh_ = false, full_ = false;
    std::vector<Vtx> world_, ui_; std::vector<Batch> batches_; std::vector<Wall> walls_; Uni uni_{}; Look look_; Settings set_;
    std::unordered_map<uint64_t, Glyph> glyphs_; std::unordered_map<uint32_t, CTFontRef> fonts_; int sx_ = 1, sy_ = 1, sh_ = 0; std::shared_ptr<std::atomic<double>> ms_ = std::make_shared<std::atomic<double>>(0.0);
};

} // namespace

std::unique_ptr<Renderer> Renderer::make(void* device, const std::string& lib) { auto r = std::make_unique<MetalRenderer>(); if (!r->init((__bridge id<MTLDevice>)device, lib)) return nullptr; return r; }

} // namespace apo
