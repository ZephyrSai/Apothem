// Apothem - all GPU programs.
#include <metal_stdlib>
using namespace metal;

struct Vtx { packed_float3 p; packed_half4 c; packed_float2 uv; };
struct Uni {
    float4 deep, mid, wall, accent;
    float2 rot, tilt, shake, res;        // rot = cos, sin; tilt in radians
    float zoom, aspect, camera, skew;
    float time, beat, kick, trip;
    float sidesA, sidesB, morph, wave;
    float backdrop, dark, player, orbit;
    float flash, gone, beatGap, warp;
    float groundZ, drift, hdr, waveAmt, bowl, twist, ripple, phase;
    float leadAt, leadAmt, burst, pad0;
};
struct Out { float4 pos [[position]]; half4 c; float2 uv; float2 w; };

// The field is not a flat sheet: away from the player it sinks into a tunnel or swells into a dome, winds up like a spring, and carries waves on the beat.
// It follows the shape of the room, so walls and floor bend together. Nothing moves inside the player's ring, so what you see is what you hit.
static float side(float r, float a, float n) { float h = 3.14159265 / n, d = a + h; d = d - 2 * h * floor(d / (2 * h)) - h; return r * cos(d) / cos(h); }
static float3 bend(float3 p, constant Uni& u) {
    float r = length(p.xy); if (r < 95) return p; float a = atan2(p.y, p.x), k = max(mix(side(r, a, u.sidesA), side(r, a, u.sidesB), u.morph) - 95, 0.0), t = u.twist * (r - 95) * 0.001, c = cos(t), s = sin(t);
    p.xy = float2(p.x * c - p.y * s, p.x * s + p.y * c); p.z -= u.bowl * (u.bowl < 0 ? 500 * (1 - exp(-k / 500)) : 1500 * (1 - exp(-k / 1500))); p.z += u.ripple * sin(k * 0.0125 - u.phase) * min(1.0, k / 170); return p;
}
static float4 project(float3 p, constant Uni& u, float down = 0) {          // down: straight down the picture, whichever way the field has turned
    p = bend(p, u); float2 q = float2(p.x * u.rot.x - p.y * u.rot.y, p.x * u.rot.y + p.y * u.rot.x + down);
    // tilt.x is how far the field leans, tilt.y which way round it leans.
    float2 d = float2(cos(u.tilt.y), sin(u.tilt.y)); float ca = cos(u.tilt.x), sa = sin(u.tilt.x), l = dot(q, d), z = l * sa + p.z * ca; q += d * (l * ca - p.z * sa - l);
    float D = u.camera, w = D - z, n = 60, f = D + 16000, s = 2.0 * D / (768.0 * u.zoom); q += u.shake * (w / D); return float4(q.x * s / u.aspect, -q.y * s / u.skew, f / (f - n) * (w - n), w);
}

// How brightly a spot is lit when the level is dark: a pool around the core and a beam where the player looks.
static float lit(float2 w, constant Uni& u) {
    if (u.dark <= 0) return 1;
    float r = length(w), a = atan2(w.y, w.x) - u.player; a = abs(a - 6.2831853 * round(a / 6.2831853));
    float pool = exp(-max(0.0, r - u.orbit) / 95.0), beam = smoothstep(0.75, 0.12, a) * exp(-r / 620.0);
    return mix(1.0, clamp(max(pool, beam) + u.kick * 0.06 + u.waveAmt * 0.5, 0.0, 1.0), u.dark);
}

vertex Out world_v(uint i [[vertex_id]], const device Vtx* v [[buffer(0)]], constant Uni& u [[buffer(1)]]) {
    Out o; float3 p = float3(v[i].p); o.pos = project(p, u); o.c = half4(v[i].c); o.uv = float2(v[i].uv); o.w = p.xy; return o;
}
fragment half4 solid_f(Out in [[stage_in]], constant Uni& u [[buffer(1)]]) {
    half4 c = in.c; c.rgb *= half(lit(in.w, u)); half g = dot(c.rgb, half3(0.3, 0.59, 0.11)); c.rgb = mix(c.rgb, half3(g) * 0.7h, half(u.gone * 0.75)); return c;
}
fragment half4 glow_f(Out in [[stage_in]], constant Uni& u [[buffer(1)]]) {
    half k = half(saturate(1.0 - length(in.uv))); return half4(in.c.rgb * in.c.a * k * k * half(lit(in.w, u)) * half(1.0 - u.gone * 0.6), 0);
}

// Pack levels: flat copies of the scene, each a step further down the picture, fake its height.
struct Layer { float4 colour; float count, step, alphaMult, fall; };
vertex Out layer_v(uint i [[vertex_id]], uint k [[instance_id]], const device Vtx* v [[buffer(0)]], constant Uni& u [[buffer(1)]], constant Layer& l [[buffer(2)]]) {
    Out o; float n = l.count - 1 - float(k); o.pos = project(float3(v[i].p), u, l.step * (n + 1)); float a = l.colour.a;
    if (l.alphaMult != 0) a = clamp(a / l.alphaMult - n * l.fall / 255.0, 0.0, 1.0);
    o.c = half4(half3(l.colour.rgb), half(a)); o.uv = 0; o.w = 0; return o;
}

// ---- The living floor ----
struct GOut { float4 pos [[position]]; float2 w; };
vertex GOut ground_v(uint i [[vertex_id]], constant Uni& u [[buffer(1)]]) {
    uint q = i / 6, j = i % 6, seg = uint(max(u.sidesA, u.sidesB)) * 6; float a = float(q % seg + ((j == 1 || j == 2 || j == 4) ? 1 : 0)) / float(seg) * 6.2831853 + 3.14159265 / u.sidesB, r = 12000 * pow(float(q / seg + ((j == 2 || j == 4 || j == 5) ? 1 : 0)) / 18, 2.8);
    GOut o; o.w = float2(cos(a), sin(a)) * r; o.pos = project(float3(o.w, u.groundZ), u); return o;
}
static float sector(float a, float n, float r) {          // alternating wedges with smooth edges
    float x = a / 6.2831853 * n + 0.5, f = fract(x), id = floor(x); id = id - n * floor(id / n);
    float w = clamp(1.6 / max(r, 1.0) * n / 6.2831853, 0.0002, 0.2), v = fmod(id, 2.0); if (fmod(n, 2.0) > 0.5 && id > n - 1.5) v = 0.5;
    float nx = fmod(id + 1, n), vn = fmod(nx, 2.0); if (fmod(n, 2.0) > 0.5 && nx > n - 1.5) vn = 0.5; return mix(v, vn, smoothstep(1.0 - w, 1.0, f) );
}
fragment half4 ground_f(GOut in [[stage_in]], constant Uni& u [[buffer(1)]]) {
    float2 w = in.w; float r = length(w), a = atan2(w.y, w.x);
    if (u.warp > 0) { float k = u.warp * 0.05; a += k * sin(r * 0.011 - u.time * 1.1); }
    float s = mix(sector(a, u.sidesA, r), sector(a, u.sidesB, r), u.morph), far = saturate(r / 900.0);
    float3 base = mix(u.mid.rgb, u.deep.rgb, pow(far, 0.75)); float3 c = base * (mix(0.62, 1.0, s) + u.trip * 0.10 * u.kick * s * exp(-r / 1100));
    { float id = floor(a / 6.2831853 * u.sidesB + 0.5); id -= u.sidesB * floor(id / u.sidesB); float lead = u.leadAt - u.sidesB * floor(u.leadAt / u.sidesB); if (abs(id - lead) < 0.5) c += u.accent.rgb * u.leadAmt * 0.10 * u.trip * smoothstep(60.0, 260.0, r) * exp(-r / 700); }
    if (u.backdrop < 0.5) return half4(half3(base * 0.10 * s), 1);
    if (u.backdrop > 1.5) {
        // light bending through glass: bright creases where two slow waves fold over each other
        float2 p = w * 0.0040; float t = u.time * 0.22, g = 0, amp = 1;
        for (int i = 0; i < 3; ++i) { p += float2(sin(p.y * 1.7 + t * (1.0 + 0.3 * i)), cos(p.x * 1.6 - t * (0.9 + 0.25 * i))) * 0.62; float2 e = abs(sin(p * 1.35 + float2(t, -t))); g += amp * pow(saturate(1.0 - 0.5 * (e.x + e.y)), 5.0); p = p * 1.42 + 1.7; amp *= 0.62; }
        float3 tint = mix(u.wall.rgb, u.accent.rgb, 0.5 + 0.5 * sin(r * 0.006 - u.time * 0.4 + a * 2.0)); c += tint * g * (0.16 + 0.24 * u.trip) * smoothstep(70.0, 330.0, r) * (1.0 + u.kick * 0.15 * u.trip);
        // a far, slow iris behind everything
        float n8 = 9.0, tw = a + 0.0011 * r + u.time * 0.05; float bl = abs(fract(tw / 6.2831853 * n8) - 0.5) * 2.0; c *= 1.0 - 0.20 * smoothstep(0.90, 1.0, bl) * smoothstep(120.0, 420.0, r);
        // rings that arrive on the beat
        float ph = (r - u.orbit) / u.beatGap + u.beat; float ring = abs(fract(ph) - 0.5); ring = smoothstep(0.5 - 5.0 / u.beatGap, 0.5, ring);
        c += u.accent.rgb * ring * (0.10 + 0.10 * u.kick * u.trip) * (1 - smoothstep(200.0, 1300.0, r)) * step(u.orbit, r);
        c *= 1.0 + u.kick * 0.08 * u.trip * exp(-r / 600.0);
    }
    float wv = exp(-pow((r - u.wave) / 46.0, 2.0)) * u.waveAmt; c += mix(u.accent.rgb, u.wall.rgb, 0.3) * wv * 1.1 + (u.accent.rgb * 0.5 + 0.18) * u.burst * exp(-r / 1500);
    c *= lit(w, u); float l = dot(c, float3(0.3, 0.59, 0.11)); c = mix(c, float3(l) * 0.6, u.gone * 0.75);
    float n = fract(52.9829189 * fract(dot(in.pos.xy, float2(0.06711056, 0.00583715)))) - 0.5; return half4(half3(c + n / 255.0), 1);
}

// ---- Interface: text and shapes ----
struct UIOut { float4 pos [[position]]; half4 c; float2 uv; };
vertex UIOut ui_v(uint i [[vertex_id]], const device Vtx* v [[buffer(0)]], constant float2& size [[buffer(1)]]) {
    UIOut o; float3 p = float3(v[i].p); o.pos = float4(p.x / size.x * 2 - 1, 1 - p.y / size.y * 2, 0, 1); o.c = half4(v[i].c); o.uv = float2(v[i].uv); return o;
}
fragment half4 ui_f(UIOut in [[stage_in]], texture2d<half> atlas [[texture(0)]]) {
    constexpr sampler s(filter::linear); half a = in.uv.x < 0 ? 1.0h : atlas.sample(s, in.uv).r; return half4(in.c.rgb, in.c.a * a);
}

// ---- Trippy effects: only used when one of them is switched on ----
struct PostU { float2 res; float echo, split, fold, spin, zoom, kick, time, pad; };
struct POut { float4 pos [[position]]; float2 uv; };
vertex POut full_v(uint i [[vertex_id]]) { float2 q = float2((i << 1) & 2, i & 2); POut o; o.pos = float4(q * 2 - 1, 0, 1); o.uv = float2(q.x, 1 - q.y); return o; }
fragment half4 echo_f(POut in [[stage_in]], constant PostU& u [[buffer(0)]], texture2d<half> scene [[texture(0)]], texture2d<half> last [[texture(1)]]) {
    constexpr sampler s(filter::linear, address::mirrored_repeat); float asp = u.res.x / u.res.y; float2 p = (in.uv - 0.5) * float2(asp, 1);
    float cs = cos(u.spin), sn = sin(u.spin); float2 q = float2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) * u.zoom; half3 old = last.sample(s, q / float2(asp, 1) + 0.5).rgb, now = scene.sample(s, in.uv).rgb;
    half l = max(now.r, max(now.g, now.b)); return half4(max(now * smoothstep(0.35h, 0.9h, l), old * half3(0.935, 0.92, 0.945) - 0.003h), 1);
}
fragment half4 post_f(POut in [[stage_in]], constant PostU& u [[buffer(0)]], texture2d<half> scene [[texture(0)]], texture2d<half> trail [[texture(1)]]) {
    constexpr sampler s(filter::linear, address::clamp_to_edge); constexpr sampler m(filter::linear, address::mirrored_repeat); float2 d = in.uv - 0.5; half3 c;
    if (u.split > 0) { float k = u.split * (0.006 + 0.012 * u.kick) * dot(d, d) * 4; c = half3(scene.sample(s, in.uv + d * k).r, scene.sample(s, in.uv).g, scene.sample(s, in.uv - d * k).b); } else c = scene.sample(s, in.uv).rgb;
    if (u.echo > 0 || u.fold > 0) {
        float asp = u.res.x / u.res.y; float2 p = d * float2(asp, 1); float r = length(p), a = atan2(p.y, p.x) + u.time * 0.05, seg = 6.2831853 / 6.0; float2 e = in.uv;
        if (u.fold > 0) { a = abs(fmod(a + 62.831853, seg) - seg * 0.5); float2 f = float2(cos(a), sin(a)) * r * (0.86 + 0.06 * sin(u.time * 0.6)); e = f / float2(asp, 1) + 0.5; }
        half3 t = trail.sample(m, e).rgb; float edge = smoothstep(0.10, 0.45, r); half amt = half(u.fold > 0 ? u.fold * 0.42 * edge : u.echo * 0.38 * (0.35 + 0.65 * edge)); c = c + t * amt * (1 - min(c, 1.0h) * 0.85h);
    }
    return half4(c, 1);
}
