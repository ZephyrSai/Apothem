// Apothem for the browser - WebGL2 renderer. Mirrors src/render.mm and src/shaders.metal; the interface itself is HTML.
import { PI, TAU, RATE, sat, mix, smooth, rad, wrapPi, mixc, hue, needsPost } from './core.js';
import { placeTimed, newWall } from './sim.js';
import { WHITE, alpha, scaled } from './view.js';

const VERT = `#version 300 es
precision highp float; precision highp int;`, FRAG = `#version 300 es
precision highp float; precision highp int;`;
const UNI = `layout(std140) uniform U { vec4 deep, mid, wall, accent; vec2 rot, tilt, shake, res; float zoom, aspect, camera, skew, time, beat, kick, trip, sidesA, sidesB, morph, wave, backdrop, dark, player, orbit, flash, gone, beatGap, warp, groundZ, drift, hdr, waveAmt, bowl, twist, ripple, phase, leadAt, leadAmt, burst; };
#define sat(x) clamp(x, 0.0, 1.0)
`;
const LIT = `float lit(vec2 w) { if (dark <= 0.0) return 1.0; float r = length(w), a = atan(w.y, w.x) - player; a = abs(a - 6.2831853 * floor(a / 6.2831853 + 0.5));
 float pool = exp(-max(0.0, r - orbit) / 95.0), beam = (1.0 - smoothstep(0.12, 0.75, a)) * exp(-r / 620.0); return mix(1.0, sat(max(pool, beam) + kick * 0.06 + waveAmt * 0.5), dark); }
`;
const PROJECT = `
// The field is not a flat sheet: away from the player it sinks into a tunnel or swells into a dome, winds up like a spring, and carries waves on the beat.
// It follows the shape of the room, so walls and floor bend together. Nothing moves inside the player's ring, so what you see is what you hit.
float side(float r, float a, float n) { float h = 3.14159265 / n, d = mod(a + h, 2.0 * h) - h; return r * cos(d) / cos(h); }
vec3 bend(vec3 p) { float r = length(p.xy); if (r < 95.0) return p; float a = atan(p.y, p.x), k = max(mix(side(r, a, sidesA), side(r, a, sidesB), morph) - 95.0, 0.0), t = twist * (r - 95.0) * 0.001, c = cos(t), s = sin(t);
 p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c); p.z -= bowl * (bowl < 0.0 ? 500.0 * (1.0 - exp(-k / 500.0)) : 1500.0 * (1.0 - exp(-k / 1500.0))); p.z += ripple * sin(k * 0.0125 - phase) * min(1.0, k / 170.0); return p; }
// down: straight down the picture, whichever way the field has turned.
vec4 project(vec3 p, float down) { p = bend(p); vec2 q = vec2(p.x * rot.x - p.y * rot.y, p.x * rot.y + p.y * rot.x + down);
 // tilt.x is how far the field leans, tilt.y which way round it leans.
 vec2 d = vec2(cos(tilt.y), sin(tilt.y)); float ca = cos(tilt.x), sa = sin(tilt.x), l = dot(q, d), z = l * sa + p.z * ca; q += d * (l * ca - p.z * sa - l);
 float D = camera, w = D - z, n = 60.0, f = D + 16000.0, s = 2.0 * D / (768.0 * zoom); q += shake * (w / D); return vec4(q.x * s / aspect, -q.y * s / skew, (2.0 * f * (w - n) - w * (f - n)) / (f - n), w); }
vec4 project(vec3 p) { return project(p, 0.0); }
`;
const IN = `layout(location=0) in vec3 p; layout(location=1) in vec4 c; layout(location=2) in vec2 uv; out vec4 vc; out vec2 vu; out vec2 vw;
`;
const S = {
    world_v: VERT + UNI + PROJECT + IN + `void main() { gl_Position = project(p); vc = c; vu = uv; vw = p.xy; }`,
    solid_f: FRAG + UNI + LIT + `in vec4 vc; in vec2 vu; in vec2 vw; out vec4 o; void main() { vec3 c = vc.rgb * lit(vw); float g = dot(c, vec3(0.3, 0.59, 0.11)); o = vec4(mix(c, vec3(g) * 0.7, gone * 0.75), vc.a); }`,
    glow_f: FRAG + UNI + LIT + `in vec4 vc; in vec2 vu; in vec2 vw; out vec4 o; void main() { float k = sat(1.0 - length(vu)); o = vec4(vc.rgb * vc.a * k * k * lit(vw) * (1.0 - gone * 0.6), 0.0); }`,
    layer_v: VERT + UNI + PROJECT + IN + `uniform vec4 lcol; uniform vec4 lay; void main() { float n = lay.x - 1.0 - float(gl_InstanceID); gl_Position = project(p, lay.y * (n + 1.0)); float a = lcol.a; if (lay.z != 0.0) a = sat(a / lay.z - n * lay.w / 255.0); vc = vec4(lcol.rgb, a); vu = vec2(0.0); vw = vec2(0.0); }`,
ground_v: VERT + UNI + PROJECT + `out vec2 w; void main() { int q = gl_VertexID / 6, i = gl_VertexID % 6, seg = int(max(sidesA, sidesB)) * 6; float a = float(q % seg + ((i == 1 || i == 2 || i == 4) ? 1 : 0)) / float(seg) * 6.2831853 + 3.14159265 / sidesB, r = 12000.0 * pow(float(q / seg + ((i == 2 || i == 4 || i == 5) ? 1 : 0)) / 18.0, 2.8);
 w = vec2(cos(a), sin(a)) * r; gl_Position = project(vec3(w, groundZ)); }`,
    ground_f: FRAG + UNI + LIT + `in vec2 w; out vec4 o;
float sector(float a, float n, float r) { float x = a / 6.2831853 * n + 0.5, f = fract(x), id = floor(x); id = id - n * floor(id / n);
 float w = clamp(1.6 / max(r, 1.0) * n / 6.2831853, 0.0002, 0.2), v = mod(id, 2.0); if (mod(n, 2.0) > 0.5 && id > n - 1.5) v = 0.5;
 float nx = mod(id + 1.0, n), vn = mod(nx, 2.0); if (mod(n, 2.0) > 0.5 && nx > n - 1.5) vn = 0.5; return mix(v, vn, smoothstep(1.0 - w, 1.0, f)); }
void main() { float r = length(w), a = atan(w.y, w.x); if (warp > 0.0) a += warp * 0.05 * sin(r * 0.011 - time * 1.1);
 float s = mix(sector(a, sidesA, r), sector(a, sidesB, r), morph), far = sat(r / 900.0); vec3 base = mix(mid.rgb, deep.rgb, pow(far, 0.75)), c = base * (mix(0.62, 1.0, s) + trip * 0.10 * kick * s * exp(-r / 1100.0));
 float id = floor(a / 6.2831853 * sidesB + 0.5); id -= sidesB * floor(id / sidesB); if (abs(id - (leadAt - sidesB * floor(leadAt / sidesB))) < 0.5) c += accent.rgb * leadAmt * 0.10 * trip * smoothstep(60.0, 260.0, r) * exp(-r / 700.0);
 if (backdrop < 0.5) { o = vec4(base * 0.10 * s, 1.0); return; }
 if (backdrop > 1.5) {
  vec2 p = w * 0.0040; float t = time * 0.22, g = 0.0, amp = 1.0;
  for (int i = 0; i < 3; ++i) { float k = float(i); p += vec2(sin(p.y * 1.7 + t * (1.0 + 0.3 * k)), cos(p.x * 1.6 - t * (0.9 + 0.25 * k))) * 0.62; vec2 e = abs(sin(p * 1.35 + vec2(t, -t))); g += amp * pow(sat(1.0 - 0.5 * (e.x + e.y)), 5.0); p = p * 1.42 + 1.7; amp *= 0.62; }
  vec3 tint = mix(wall.rgb, accent.rgb, 0.5 + 0.5 * sin(r * 0.006 - time * 0.4 + a * 2.0)); c += tint * g * (0.16 + 0.24 * trip) * smoothstep(70.0, 330.0, r) * (1.0 + kick * 0.15 * trip);
  float tw = a + 0.0011 * r + time * 0.05, bl = abs(fract(tw / 6.2831853 * 9.0) - 0.5) * 2.0; c *= 1.0 - 0.20 * smoothstep(0.90, 1.0, bl) * smoothstep(120.0, 420.0, r);
  float ph = (r - orbit) / beatGap + beat, ring = abs(fract(ph) - 0.5); ring = smoothstep(0.5 - 5.0 / beatGap, 0.5, ring); c += accent.rgb * ring * (0.10 + 0.10 * kick * trip) * (1.0 - smoothstep(200.0, 1300.0, r)) * step(orbit, r);
  c *= 1.0 + kick * 0.08 * trip * exp(-r / 600.0);
 }
 float d = (r - wave) / 46.0, wv = exp(-d * d) * waveAmt; c += mix(accent.rgb, wall.rgb, 0.3) * wv * 1.1 + (accent.rgb * 0.5 + 0.18) * burst * exp(-r / 1500.0); c *= lit(w); float l = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(c, vec3(l) * 0.6, gone * 0.75);
 float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; o = vec4(c + n / 255.0, 1.0); }`,
    flat_v: VERT + `layout(location=0) in vec3 p; layout(location=1) in vec4 c; uniform vec2 size; out vec4 vc; void main() { gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0); vc = c; }`,
    flat_f: FRAG + `in vec4 vc; out vec4 o; void main() { o = vc; }`,
    full_v: VERT + `out vec2 uv; void main() { vec2 q = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0); uv = q; }`,
    echo_f: FRAG + `uniform vec4 a0, a1; uniform sampler2D scene, last; in vec2 uv; out vec4 o; void main() { float asp = a0.x / a0.y; vec2 p = (uv - 0.5) * vec2(asp, 1.0); float cs = cos(a1.y), sn = sin(-a1.y); vec2 q = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) * a1.z;
 vec3 old = texture(last, q / vec2(asp, 1.0) + 0.5).rgb, now = texture(scene, uv).rgb; float l = max(now.r, max(now.g, now.b)); o = vec4(max(now * smoothstep(0.35, 0.9, l), old * vec3(0.935, 0.92, 0.945) - 0.003), 1.0); }`,
    post_f: FRAG + `uniform vec4 a0, a1; uniform float time; uniform sampler2D scene, trail; in vec2 uv; out vec4 o; void main() { float echo = a0.z, split = a0.w, fold = a1.x, kick = a1.w; vec2 d = uv - 0.5; vec3 c;
 if (split > 0.0) { float k = split * (0.006 + 0.012 * kick) * dot(d, d) * 4.0; c = vec3(texture(scene, uv + d * k).r, texture(scene, uv).g, texture(scene, uv - d * k).b); } else c = texture(scene, uv).rgb;
 if (echo > 0.0 || fold > 0.0) { float asp = a0.x / a0.y; vec2 p = d * vec2(asp, 1.0); float r = length(p), a = atan(p.y, p.x) + time * 0.05, seg = 6.2831853 / 6.0; vec2 e = uv;
  if (fold > 0.0) { a = abs(mod(a + 62.831853, seg) - seg * 0.5); vec2 f = vec2(cos(a), sin(a)) * r * (0.86 + 0.06 * sin(time * 0.6)); e = f / vec2(asp, 1.0) + 0.5; }
  vec3 t = texture(trail, e).rgb; float edge = smoothstep(0.10, 0.45, r), amt = fold > 0.0 ? fold * 0.42 * edge : echo * 0.38 * (0.35 + 0.65 * edge); c += t * amt * (1.0 - min(c, vec3(1.0)) * 0.85); }
 o = vec4(c, 1.0); }`,
};
const H0 = 58, CUT = [0, 5.5, 60, 130, 210, 300, 420, 560, 740, 1000], STRIDE = 24, polar2 = (o, a, r) => { o[0] = Math.cos(a) * r; o[1] = Math.sin(a) * r; return o; }, P = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];

export class Renderer {
    constructor(canvas) { this.canvas = canvas; this.gl = null; this.cap = 4096; this.buf = new ArrayBuffer(this.cap * STRIDE); this.f = new Float32Array(this.buf); this.b = new Uint8Array(this.buf); this.n = 0; this.batches = []; this.u = new Float32Array(56); this.w = this.h = 0; this.lost = false; this.copy = newWall(); this.aa = null; this.has = false; this.offset = [0, 0]; this.flatAt = -1; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; }); canvas.addEventListener('webglcontextrestored', () => { if (this.gl) { this.lost = false; this.setup(); } }); }
    // The page's own smoothing is used without effects; with effects a separate smoothed picture is made and combined.
    open(smoothing) {
        const gl = this.canvas.getContext('webgl2', { antialias: smoothing, alpha: false, depth: true, stencil: false, preserveDrawingBuffer: false, powerPreference: 'default', desynchronized: false }); if (!gl) return false; this.gl = gl; this.aa = smoothing; this.setup(); return true;
    }
    setup() {
        const gl = this.gl, sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; }, prog = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, S[v])); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, S[f])); gl.linkProgram(p); return p; };
        this.p = { ground: prog('ground_v', 'ground_f'), solid: prog('world_v', 'solid_f'), glow: prog('world_v', 'glow_f'), stack: prog('layer_v', 'solid_f'), flat: prog('flat_v', 'flat_f') }; this.post = null;
        for (const k in this.p) { const p = this.p[k]; if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('graphics: ' + (gl.getProgramInfoLog(p) || gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join(' '))); if (k !== 'flat') gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'U'), 0); } this.fsize = gl.getUniformLocation(this.p.flat, 'size');
        this.lcol = gl.getUniformLocation(this.p.stack, 'lcol'); this.lay = gl.getUniformLocation(this.p.stack, 'lay'); this.ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferData(gl.UNIFORM_BUFFER, 224, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
        this.vaos = [0, 1, 2].map(() => { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, STRIDE, 12); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, STRIDE, 16); return { v, b, size: 0 }; }); this.slot = 0; this.empty = gl.createVertexArray(); this.freePost(true);
    }
    freePost(gone) { const gl = this.gl, t = this.tex; if (t && !gone) { for (const k of ['fbo', 'sfbo', 'e0', 'e1']) gl.deleteFramebuffer(t[k]); for (const k of ['rc', 'rd']) gl.deleteRenderbuffer(t[k]); for (const k of ['scene', 't0', 't1']) gl.deleteTexture(t[k]); } this.tex = null; }
    size(w, h, set, cw, ch) { this.set = set; this.cw = cw; this.ch = ch; if (w !== this.w || h !== this.h) { this.w = w; this.h = h; this.canvas.width = w; this.canvas.height = h; if (this.gl) this.freePost(); } if (this.gl && this.tex && !needsPost(set)) this.freePost(); }
    makePost() {
        const gl = this.gl, { w, h } = this, tex = (a, b) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, a, b); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; }, fb = t => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return f; };
        const s = this.set.smoothing ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES)) : 0, hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1), t = { scene: tex(w, h), t0: tex(hw, hh), t1: tex(hw, hh), hw, hh, s }; t.sfbo = fb(t.scene); t.e0 = fb(t.t0); t.e1 = fb(t.t1); for (const f of [t.e0, t.e1]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
        t.rc = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, t.rc); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, s, gl.RGBA8, w, h); t.rd = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, t.rd); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, s, gl.DEPTH_COMPONENT24, w, h);
        t.fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, t.rc); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.rd); this.tex = t;
        if (!this.post) { const sh = (k, src) => { const x = gl.createShader(k); gl.shaderSource(x, src); gl.compileShader(x); return x; }; this.post = {}; for (const [k, f, b] of [['echo', S.echo_f, 'last'], ['post', S.post_f, 'trail']]) { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, S.full_v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); gl.useProgram(p); gl.uniform1i(gl.getUniformLocation(p, 'scene'), 0); gl.uniform1i(gl.getUniformLocation(p, b), 1); this.post[k] = { p, a0: gl.getUniformLocation(p, 'a0'), a1: gl.getUniformLocation(p, 'a1'), time: gl.getUniformLocation(p, 'time') }; } }
    }

    // ---- shapes
    grow() { this.cap *= 2; const b = new ArrayBuffer(this.cap * STRIDE); new Uint8Array(b).set(this.b); this.buf = b; this.f = new Float32Array(b); this.b = new Uint8Array(b); }
    vert(x, y, z, c, u, v) { if (this.n >= this.cap) this.grow(); const i = this.n++ * 6, f = this.f, b = this.b, j = i * 4 + 12; f[i] = x; f[i + 1] = y; f[i + 2] = z; b[j] = sat(c[0]) * 255 + 0.5; b[j + 1] = sat(c[1]) * 255 + 0.5; b[j + 2] = sat(c[2]) * 255 + 0.5; b[j + 3] = sat(c[3]) * 255 + 0.5; f[i + 4] = u; f[i + 5] = v; }
    tri(a, b, c, z, ca, cb, cc) { this.vert(a[0], a[1], z, ca, 0, 0); this.vert(b[0], b[1], z, cb, 0, 0); this.vert(c[0], c[1], z, cc, 0, 0); }
    q4(a, b, c, d, z, i, o) { this.tri(a, b, c, z, i, i, o); this.tri(a, c, d, z, i, o, o); }
    face(a, b, H, t, o) { this.vert(a[0], a[1], 0, t, 0, 0); this.vert(b[0], b[1], 0, t, 0, 0); this.vert(b[0], b[1], -H, o, 0, 0); this.vert(a[0], a[1], 0, t, 0, 0); this.vert(b[0], b[1], -H, o, 0, 0); this.vert(a[0], a[1], -H, o, 0, 0); }
    edge(a, b, w, z, c) { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y); if (l < 1e-4) return; const nx = -y / l * w * 0.5, ny = x / l * w * 0.5, p = [a[0] + nx, a[1] + ny], q = [b[0] + nx, b[1] + ny], r = [b[0] - nx, b[1] - ny], s = [a[0] - nx, a[1] - ny]; this.tri(p, q, r, z, c, c, c); this.tri(p, r, s, z, c, c, c); }
    blob(x, y, r, c, z) { const a = x - r, b = x + r, d = y - r, e = y + r; this.vert(a, d, z, c, -1, -1); this.vert(b, d, z, c, 1, -1); this.vert(b, e, z, c, 1, 1); this.vert(a, d, z, c, -1, -1); this.vert(b, e, z, c, 1, 1); this.vert(a, e, z, c, -1, 1); }
    add(pipe, first, depth) { const n = this.n - first; if (n > 0) this.batches.push({ pipe, first, n, depth }); }
    trail(k, R, z, col, w) { const t = k.trail; for (let i = 0; i + 1 < t.length; ++i) { const l0 = 1 - t[i].y, l1 = 1 - t[i + 1].y; if (l0 <= 0 || l1 <= 0 || Math.abs(t[i].x - t[i + 1].x) > 1) continue; const c0 = alpha(col, 0.55 * l0 * l0), c1 = alpha(col, 0.55 * l1 * l1); this.q4(P(t[i].x, R - w * l0), P(t[i].x, R + w * l0), P(t[i + 1].x, R + w * l1), P(t[i + 1].x, R - w * l1), z, c0, c1); } }

    // ---- world
    world(sim, k, set) {
        this.n = 0; this.flatAt = -1; this.batches.length = 0; this.has = true; this.look = k; const pk = !!k.style, u = this.u, col = (o, c) => { u[o] = c[0]; u[o + 1] = c[1]; u[o + 2] = c[2]; u[o + 3] = c[3]; }, asp = this.w / Math.max(1, this.h); col(0, k.deep); col(4, k.mid); col(8, k.wall); col(12, k.accent);
        // Tall and narrow screens step back so the walls still arrive with the same warning.
        let zoom = 1 / Math.max(0.05, k.zoom); if (asp < 4 / 3) zoom *= Math.max(1, asp < 1 ? 700 / (768 * asp) : 4 / 3 / asp * mix(700 / 1024, 1, sat((asp - 1) * 3)));
        const shake = this.offset; u.set([Math.cos(k.rot), Math.sin(k.rot), k.pitch, k.az, (k.shakeX + shake[0]) * zoom, (k.shakeY + shake[1]) * zoom, this.w, this.h, zoom, asp, 980, pk ? k.squash : 1, k.time, k.beat, k.kick * k.light, k.trip, k.sidesA, k.sidesB, k.morph, k.wave, set.backdrop], 16);
        const ang = mix(sim.lastAngle, sim.angle, sim.justSwapped ? 1 : k.frac); u.set([pk ? 0 : k.dark, ang, sim.radius, 0, k.gone, Math.max(40, k.beatGap), set.warp ? k.trip : 0, set.depth && !pk ? -H0 : 0, 0, 0, k.waveAmt, k.bowl, k.twist, k.ripple, k.phase, k.leadAt, k.leadAmt * k.light, k.burst], 37); const back = (1 - k.frac) / RATE;
        if (pk) this.packWorld(sim, k, set, ang, back * 60); else this.lightWorld(sim, k, set, ang, back);
    }
    lightWorld(sim, k, set, ang, back) {
        this.batches.push({ pipe: 'ground', first: 0, n: 18 * 36 * Math.max(k.sidesA, k.sidesB), depth: false }); const H = set.depth ? H0 * k.lift : 0, R = sim.radius, now = sim.seconds() - (sim.dead ? 0 : back), W = sim.walls; for (const w of W) if (w.timed) placeTimed(w, now, R, 1 / Math.cos(w.half));
        let f = this.n; if (set.glow) { for (const w of W) { const r = w.rad, g = w.ang; if (r[0] < R * 0.55 || r[0] > 1150) continue; const c = alpha(k.wall, 0.50 * sat(1.25 - (r[0] - R) / 620)), a = P(g[0], r[0]), b = P(g[1], r[1]), d = P(g[1], r[1] - 74), e = P(g[0], r[0] - 74); this.vert(a[0], a[1], -H, c, 0, 0); this.vert(b[0], b[1], -H, c, 0, 0); this.vert(d[0], d[1], -H, c, 0, 1); this.vert(a[0], a[1], -H, c, 0, 0); this.vert(d[0], d[1], -H, c, 0, 1); this.vert(e[0], e[1], -H, c, 0, 1); } this.add('glow', f, false); }
        const F = sim.freeWalls, was = sim.dead ? 0 : back * RATE; if (set.glow && F.length) { f = this.n; for (const w of F) if (w.alive) this.pillarGlow(w, k, H, was); this.add('glow', f, false); }
        f = this.n; for (const w of W) this.wall(w, k, H, R); for (const w of F) if (w.alive) this.pillar(w, k, H, was); this.add('solid', f, true); f = this.n; this.iris(k, R * k.punch); this.orbit(k, R, ang); this.add('solid', f, false);
        if (set.glow) { f = this.n; this.blob(0, 0, R * 0.9 * (0.5 + 0.5 * k.iris) * 1.5, alpha(mixc(k.accent, WHITE, 0.35), 0.30 + 0.08 * k.kick + 0.25 * k.iris), 1); this.add('glow', f, false); }
        this.mote(sim, k, set, ang, R);
    }
    wall(w, k, H, R) {
        const g = w.ang, ri = Math.max(w.rad[0], R * 0.42), ro = Math.max(w.rad[2], R * 0.42); if (ro - ri < 0.2 || ri > 1300) return; const fade = smooth((w.rad[2] - R * 0.42) / 26) * (1 - sat((ri - 780) / 400)), body = w.shade ? mixc(k.wall, k.accent, 0.16) : k.wall, n = Math.min(12, Math.max(1, Math.ceil((ro - ri) / 150)));
        const near = alpha(mixc(body, k.hot, 0.30 + 0.10 * k.kick * Math.min(1, k.trip)), fade), far = alpha(scaled(body, 0.62), fade), lip = Math.min(5.5, (ro - ri) * 0.5), hot = alpha(k.hot, fade), top = alpha(scaled(body, 0.58), fade), bot = alpha(mixc(scaled(body, 0.30), k.mid, 0.35), fade), side = scaled(top, 0.72); let a = P(g[0], ri), b = P(g[1], ri), c0 = near;
        this.q4(a, b, P(g[1], ri + lip), P(g[0], ri + lip), 0.6, hot, hot); if (H > 0) this.face(a, b, H, top, bot);
        for (let i = 1; i <= n; ++i) { const t = i / n, r = mix(ri, ro, t), c = P(mix(g[1], g[2], t), r), d = P(mix(g[0], g[3], t), r), c1 = mixc(near, far, t); this.q4(a, b, c, d, 0, c0, c1); if (H > 0) { if (!(w.join & 1)) this.face(d, a, H, side, bot); if (!(w.join & 2)) this.face(b, c, H, side, bot); if (i === n) this.face(c, d, H, scaled(top, 0.4), bot); } a = d; b = c; c0 = c1; }
    }
    // A pillar of light, brightest where it frames the tunnel. Its light also falls into the opening, joined to that of its neighbours.
    ends(w, was) { const p = w.p, o = w.old, at = i => p[i] + (o[i] - p[i]) * was, ax = at(0), ay = at(1), nx = (at(2) - ax) / 18, ny = (at(3) - ay) / 18, s = (p[6] - p[0]) * -ny + (p[7] - p[1]) * nx < 0 ? -1 : 1; return [ax, ay, nx, ny, -ny * s, nx * s]; }
    pillarGlow(w, k, H, was) {
        const [ax, ay, nx, ny, ux, uy] = this.ends(w, was), g = w.c[0], near = sat(1.2 - Math.hypot(ax, ay) / 640) * g[3]; if (near <= 0) return; const c = alpha(k.wall, (g[0] ? 0.42 : 0.30) * near), x0 = ax - nx * 14, y0 = ay - ny * 14, x1 = ax + nx * 32, y1 = ay + ny * 32, dx = -ux * 46, dy = -uy * 46;
        this.vert(x0, y0, -H, c, 0, 0); this.vert(x1, y1, -H, c, 0, 0); this.vert(x1 + dx, y1 + dy, -H, c, 0, 1); this.vert(x0, y0, -H, c, 0, 0); this.vert(x1 + dx, y1 + dy, -H, c, 0, 1); this.vert(x0 + dx, y0 + dy, -H, c, 0, 1);
    }
    pillar(w, k, H, was) {
        const [ax, ay, nx, ny, ux, uy] = this.ends(w, was), g = w.c[0], body = g[0] ? mixc(k.wall, k.hot, 0.35) : k.wall, left = ax * nx + ay * ny > -9, at = (o, d) => [ax + nx * o + ux * d, ay + ny * o + uy * d];
        const tone = p => { const r = Math.hypot(p[0], p[1]); return [mix(0.95, 0.16, smooth((r - 90) / 300)), g[3] * (1 - sat((r - 780) / 340))]; }, ink = (t, x) => alpha(scaled(body, t[0] * x), t[1]);
        let p = at(0, 0), q = at(18, 0), tp = tone(p), tq = tone(q); for (let i = 0; i < 9; ++i) { if (i && Math.hypot(p[0], p[1]) > 1120) break; const s = at(0, CUT[i + 1]), r = at(18, CUT[i + 1]), ts = tone(s), tr = tone(r);
            if (!i) { const h = alpha(k.hot, tp[1]); this.q4(p, q, r, s, 0.6, h, h); if (H > 0) this.face(p, q, H, ink(tp, 0.58), ink(tp, 0.22)); } else this.q4(p, q, r, s, 0, ink(tp, 1), ink(ts, 1));
            if (H > 0) { const u = left ? p : q, v = left ? s : r, a = left ? tp : tq, b = left ? ts : tr, d = ink(b, 0.14), e = ink(a, 0.42); this.vert(u[0], u[1], 0, e, 0, 0); this.vert(v[0], v[1], 0, ink(b, 0.42), 0, 0); this.vert(v[0], v[1], -H, d, 0, 0); this.vert(u[0], u[1], 0, e, 0, 0); this.vert(v[0], v[1], -H, d, 0, 0); this.vert(u[0], u[1], -H, ink(a, 0.14), 0, 0); } p = s; q = r; tp = ts; tq = tr; }
    }
    iris(k, R) {
        const rp = R * 0.70, n0 = k.sidesA, n1 = k.sidesB, n = Math.min(Math.max(n0, n1), 12), m = smooth(k.morph), at = (i, q) => (Math.min(Math.floor(i * q / n + 0.001), q) + 0.5) * TAU / q, open = 0.16 + 0.62 * k.iris + 0.02 * k.kick, tw = (1 - open) * 1.25, v = [], h = [];
        for (let i = 0; i < n; ++i) { const a = mix(at(i, n0), at(i, n1), m) - TAU / n * 0; v.push(P(a, rp)); h.push(P(a + tw, rp * open)); }
        const line = alpha(k.accent, 0.35); for (let i = 0; i < n; ++i) { const j = (i + 1) % n, sh = 0.16 + 0.10 * Math.sin(i * 2.4 + 0.7), c = alpha(mixc(k.deep, k.mid, 0.35 + sh), 1), d = alpha(mixc(k.deep, k.mid, 0.85 + sh), 1); this.tri(v[i], v[j], h[i], 1, c, c, d); this.tri(v[j], h[j], h[i], 1, c, d, d); this.edge(v[j], h[i], 0.9, 1.4, line); }
        const hole = alpha(scaled(mixc(k.accent, WHITE, 0.45), 0.30 + 0.38 * k.iris + 0.12 * k.kick), 1); for (let i = 1; i + 1 < n; ++i) this.tri(h[0], h[i], h[i + 1], 1, hole, hole, hole); const rim = alpha(k.wall, 1), in1 = mixc(rim, k.hot, 0.35);
        for (let i = 0; i < n; ++i) { const a = v[i], b = v[(i + 1) % n]; this.q4(a, b, [b[0] * 1.075, b[1] * 1.075], [a[0] * 1.075, a[1] * 1.075], 1.2, in1, rim); }
        if (k.flare > 0.001) { const c = alpha(k.flareOn > 0.01 ? mixc(k.accent, WHITE, 0.5) : k.accent, 0.95); for (let i = 0; i < 48; ++i) { if ((i + 0.5) / 48 > k.flare) break; const a0 = -PI / 2 + TAU * i / 48 + 0.012, a1 = -PI / 2 + TAU * (i + 1) / 48 - 0.012; this.q4(P(a0, R * 0.80), P(a1, R * 0.80), P(a1, R * 0.85), P(a0, R * 0.85), 1.3, c, c); } }
    }
    orbit(k, R, ang) { for (let i = 0; i < 72; ++i) { const a = i * TAU / 72, d = Math.abs(wrapPi(a - ang)), al = 0.10 + 0.55 * Math.exp(-d * d * 14), big = i % 6 === 0, q = big ? 4 : 1.8; this.edge(P(a, R - q), P(a, R + q), big ? 1.3 : 0.9, 1.1, alpha(k.hot, al * (big ? 1 : 0.7))); } }
    sparks(k) { for (const p of k.sparks) { const l = 1 - p.life / p.span; if (l > 0) this.blob(p.x, p.y, p.size * (0.5 + l), alpha(p.c, p.c[3] * l), 3); } }
    kite(at, t, tip, side, back, spread, z, c, tail) { const a = P(t, tip), l = P(t - spread, side), r = P(t + spread, side), b = P(t + PI, back), o = q => [at[0] + q[0], at[1] + q[1]]; this.tri(o(a), o(l), o(r), z, c, tail, tail); this.tri(o(l), o(b), o(r), z, tail, tail, tail); }
    mote(sim, k, set, ang, R) {
        let f = this.n; const at = P(ang, R), ac = k.accent; if (set.trail) this.trail(k, R, 2, ac, 5); if (set.glow && !sim.dead) this.blob(at[0], at[1], 34 + 3 * k.kick, alpha(ac, 0.55), 2); this.sparks(k); this.add('glow', f, false); if (sim.dead) return;
        f = this.n; const t = ang + sim.tiltDir * rad(17), dark = scaled(k.deep, 0.35); const m = k.mark || 1; this.kite(at, t, 14 * m, 9.6 * m, 7.6 * m, rad(102), 2, dark, dark); this.kite(at, t, 11 * m, 6.6 * m, 4.6 * m, rad(102), 2.4, WHITE, mixc(ac, WHITE, 0.45));
        if (k.blinkReady > 0) { const o = P(ang + PI, R), g = alpha(ac, 0.55 * k.blinkReady); for (let i = 0; i < 4; ++i) { const p = P(i * PI / 2, 7), q = P((i + 1) * PI / 2, 7); this.edge([o[0] + p[0], o[1] + p[1]], [o[0] + q[0], o[1] + q[1]], 1.2, 1.2, g); } } this.add('solid', f, false);
    }
    // Pack levels, drawn in the order and with the sizes Open Hexagon uses: floor, copies below, trail, walls, cap, centre, player.
    packWorld(sim, k, set, ang, bt) {
        const y = k.style, n = sim.ls.sides, div = TAU / n, R = sim.radius, pr = R * 0.75, mono = set.contrast, O = [0, 0], X = [0, 0], Y = [0, 0], plus = (o, p) => [o[0] + p[0], o[1] + p[1]]; let f = this.n;
        const floor = []; for (let i = 0; i < n; ++i) { const c = set.backdrop === 0 || mono ? [0.02, 0.02, 0.02, 1] : y.bg(i); floor.push(i % 2 === 0 && i === n - 1 && sim.ls.darkenUneven ? scaled(c, 1 / 1.4) : c); } const mean = [0, 1, 2, 3].map(q => floor.reduce((t, c) => t + c[q], 0) / n);
        for (let i = 0; i < n; ++i) { const c = alpha(mixc(floor[i], mean, k.even), 1), a = rad(y.bgRot) + div * i, h = div * 0.50005; this.tri(O, polar2(X, a + h, 4500), polar2(Y, a - h, 4500), 0, c, c, c); } this.add('solid', f, false);
        const w0 = this.n, wc = mono ? WHITE : y.calc(y.wall); for (const w of sim.walls) { const c = w.hueMod !== 0 && !mono ? shift(wc, w.hueMod) : wc, back = w.speed.v * 5 * bt, ca = w.curve.v / 60 * bt, p = [0, 1, 2, 3].map(i => P(w.ang[i] - ca, w.rad[i] < R * 0.5 ? w.rad[i] : w.rad[i] + back)); this.q4(p[0], p[1], p[2], p[3], 0, c, c); }
        for (const w of sim.freeWalls) if (w.alive) { const p = w.p, c = w.c; for (const i of [0, 1, 2, 0, 2, 3]) this.vert(p[i * 2], p[i * 2 + 1], 0, c[i], 0, 0); }
        const w1 = this.n, mc = mono ? WHITE : y.mainCol(), pc = mono ? [1, 0.85, 0.2, 1] : k.body, at = P(ang, sim.dead ? R - 7.3 : R), ring = (o, m, r, wide, c) => { for (let i = 0; i < m; ++i) { const a = TAU / m * i, h = PI / m; this.q4(plus(o, P(a - h, r)), plus(o, P(a + h, r)), plus(o, P(a + h, r + wide)), plus(o, P(a - h, r + wide)), 0, c, c); } };
        ring(O, n, pr, 5, mc); if (k.deadHue >= 0) ring(at, 6, k.deadHue / 8, k.deadHue / 20, mono ? pc : hue((360 - k.deadHue) / 360));
        const p1 = this.n, t = ang + k.lean * rad(24), side = 7.3 + k.wide; this.tri(plus(at, P(t, 7.3)), plus(at, P(t - rad(100), side)), plus(at, P(t + rad(100), side)), 0, pc, pc, pc); const t1 = this.n;
        const cap = mono ? [0, 0, 0, 1] : y.capCol(); for (let i = 0; i < n; ++i) { const a = div * i; this.tri(polar2(X, a - div / 2, pr), polar2(Y, a + div / 2, pr), O, 0, cap, cap, cap); } const c1 = this.n;
        if (set.depth && y.depth >= 1) { const cnt = Math.min(100, Math.floor(y.depth)), step = y.spacing * y.persp * k.effect * 3.6 * 1.4, own = y.over[3] <= 0 && !mono, dk = y.darken, stack = (a, b, c) => { if (b > a) this.batches.push({ pipe: 'stack', first: a, n: b - a, depth: false, col: dk ? [c[0] / dk, c[1] / dk, c[2] / dk, c[3]] : [0, 0, 0, 0], lay: [cnt, step, y.alphaMult, y.alphaFall] }); }, o = mono ? [0.5, 0.5, 0.5, 1] : y.overCol(); stack(w0, w1, own ? wc : o); stack(w1, p1, o); stack(p1, t1, own ? pc : o); }
        f = this.n; if (set.trail && sim.showTrail) { const tr = k.trail, o = R + 2.4; for (let i = 0; i + 1 < tr.length; ++i) { const l0 = 1 - tr[i].y, l1 = 1 - tr[i + 1].y; if (l0 <= 0 || l1 <= 0 || Math.abs(tr[i].x - tr[i + 1].x) > 1) continue; const h0 = 3.4 + 3 * l0, h1 = 3.4 + 3 * l1; this.q4(P(tr[i].x, o - h0), P(tr[i].x, o + h0), P(tr[i + 1].x, o + h1), P(tr[i + 1].x, o - h1), 0, alpha(pc, 0.5 * l0), alpha(pc, 0.5 * l1)); } }
        for (const p of k.sparks) { const r = p.size * Math.pow(0.98, 240 * p.life), c = alpha(p.c, p.c[3] * (1 - p.life / p.span)), q = [p.x, p.y]; for (let i = 0; i < 10; ++i) this.tri(q, plus(q, P(i * TAU / 10, r)), plus(q, P((i + 1) * TAU / 10, r)), 0, c, c, c); } this.add('solid', f, false);
        const solid = (a, b) => { if (b > a) this.batches.push({ pipe: 'solid', first: a, n: b - a, depth: false }); }; solid(w0, w1); solid(t1, c1); solid(w1, p1); solid(p1, t1);
    }

    // ---- plain shapes on top of everything, in page pixels
    flat() { this.flatAt = this.n; }
    quad(a, b, c, d, ca, cb) { this.q4(a, b, c, d, 0, ca, cb); }

    // ---- to the screen
    draw() {
        const gl = this.gl; if (!gl || this.lost || !this.has) return; const post = needsPost(this.set), k = this.look; if (post && !this.tex) this.makePost(); const t = this.tex, vao = this.vaos[this.slot = (this.slot + 1) % 3], bytes = this.n * STRIDE;
        gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.u); gl.bindVertexArray(vao.v); gl.bindBuffer(gl.ARRAY_BUFFER, vao.b); if (bytes > vao.size) { vao.size = Math.max(bytes * 1.5 | 0, 96 << 10); gl.bufferData(gl.ARRAY_BUFFER, vao.size, gl.STREAM_DRAW); } gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.b, 0, bytes);
        gl.bindFramebuffer(gl.FRAMEBUFFER, post ? t.fbo : null); gl.viewport(0, 0, this.w, this.h); gl.depthMask(true); { const c = this.has && this.look && !this.look.style ? this.look.deep : [0, 0, 0]; gl.clearColor(c[0] * 0.5, c[1] * 0.5, c[2] * 0.5, 1); } gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.depthFunc(gl.LEQUAL); let now = '', depth = null;
        for (const b of this.batches) { if (b.depth !== depth) { depth = b.depth; if (depth) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST); } if (b.pipe !== now) { now = b.pipe; gl.useProgram(this.p[now]); if (now === 'ground') gl.disable(gl.BLEND); else { gl.enable(gl.BLEND); if (now === 'glow') gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); } }
            if (now === 'stack') { gl.uniform4fv(this.lcol, b.col); gl.uniform4fv(this.lay, b.lay); gl.drawArraysInstanced(gl.TRIANGLES, b.first, b.n, b.lay[0]); } else gl.drawArrays(gl.TRIANGLES, b.first, b.n); }
        gl.disable(gl.DEPTH_TEST); if (!post) { this.top(vao); return; } gl.disable(gl.BLEND); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.sfbo); gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
        // Open Hexagon levels stay free of trails, split and mirrors.
        const s = this.set, q = k.style ? 0 : k.trip, pass = (to, w, h, x, a, b) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, w, h); gl.useProgram(x.p); gl.uniform4f(x.a0, this.w, this.h, s.echo ? q : 0, s.split ? q : 0); gl.uniform4f(x.a1, s.kaleido ? q : 0, 0.010 * q, 0.985 - 0.006 * k.kick * q, k.kick); if (x.time) gl.uniform1f(x.time, k.time); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a); gl.drawArrays(gl.TRIANGLES, 0, 3); }; gl.bindVertexArray(this.empty);
        if (k.style) t.old = true; else if (t.old) { t.old = false; gl.clearColor(0, 0, 0, 1); for (const e of [t.e0, t.e1]) { gl.bindFramebuffer(gl.FRAMEBUFFER, e); gl.clear(gl.COLOR_BUFFER_BIT); } }
        if (!k.style && (s.echo || s.kaleido)) { pass(t.e1, t.hw, t.hh, this.post.echo, t.scene, t.t0); [t.e0, t.e1, t.t0, t.t1] = [t.e1, t.e0, t.t1, t.t0]; } pass(null, this.w, this.h, this.post.post, t.scene, t.t0); this.top(vao);
    }
    top(vao) { const gl = this.gl, n = this.n - this.flatAt; if (this.flatAt < 0 || n <= 0) return; gl.bindVertexArray(vao.v); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.useProgram(this.p.flat); gl.uniform2f(this.fsize, this.cw, this.ch); gl.drawArrays(gl.TRIANGLES, this.flatAt, n); }
    close() { const x = this.gl && this.gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); this.gl = null; }
}
// The original's hue change, whole numbers and overflow included: that is where its curving walls get their colours from.
const byte = v => (Math.trunc(v) & 255) / 255;
function shift(c, h) {
    const t = h * 3.14 / 180, u = Math.cos(t), w = Math.sin(t), r = Math.floor(c[0] * 255 + 0.01), g = Math.floor(c[1] * 255 + 0.01), b = Math.floor(c[2] * 255 + 0.01);
    return [byte((.701 * u + .168 * w) * r + (-.587 * u + .330 * w) * g + (-.114 * u - .497 * w) * b), byte((-.299 * u - .328 * w) * r + (.413 * u + .035 * w) * g + (-.114 * u + .292 * w) * b), byte((-.3 * u + 1.25 * w) * r + (-.588 * u - 1.05 * w) * g + (.886 * u - .203 * w) * b), 1];
}
