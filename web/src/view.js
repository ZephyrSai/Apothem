// Apothem for the browser - camera, colours and sparks. Mirrors src/view.cpp.
import { PI, TAU, sat, clamp, mix, smooth, rad, wrapPi, wrapTau, approach, hue, hexc, mixc, Rng, Sfx } from './core.js';
import { Mod } from './levels.js';
import { Pulse } from './tracks.js';

export const polar = (a, r) => [Math.cos(a) * r, Math.sin(a) * r], alpha = (c, a) => [c[0], c[1], c[2], a], scaled = (c, k) => [c[0] * k, c[1] * k, c[2] * k, c[3]], WHITE = [1, 1, 1, 1];
function turnHue(c, turns) {
    if (Math.abs(turns) < 1e-4) return c; const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < 1e-4) return c;
    const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4, p = hue(h / 6 + turns); return [mn + p[0] * d, mn + p[1] * d, mn + p[2] * d, c[3]];
}
// How the field stands at each evolution: lean, bend (+ tunnel, - dome), wind-up, wall height, colour turn, and which way the camera circles.
// A level begins almost flat, so it can be read at once, and bends further with every evolution.
const POSE = [[0.07, 0.00, 0.00, 1.0, 0, 1], [0.17, 0.07, 0.03, 1.15, 0.09, -1], [0.25, -0.08, -0.06, 1.3, -0.12, 1], [0.35, 0.18, 0.12, 1.55, 0.24, -1], [0.42, -0.16, -0.17, 1.8, 0.46, 1], [0.53, 0.31, 0.23, 2.1, -0.26, -1], [0.58, -0.22, -0.29, 2.4, 0.36, 1], [0.68, 0.44, 0.34, 2.8, 0.58, -1]];
const newLook = () => ({ pitch: 0, az: PI / 2, bowl: 0, twist: 0, ripple: 0, phase: 0, leadAt: 0, leadAmt: 0, even: 0, burst: 0, light: 1, lift: 1, punch: 1,  deep: WHITE, mid: WHITE, wall: WHITE, accent: WHITE, hot: WHITE, rot: 0, zoom: 1, time: 0, beat: 0, kick: 0, trip: 0.7, beatGap: 200, sidesA: 6, sidesB: 6, morph: 1, wave: 0, waveAmt: 0, gone: 0, iris: 0.2, shakeX: 0, shakeY: 0, flare: 0, flareOn: 0, dark: 0, blinkReady: 0, frac: 1, style: null, sparks: null, trail: null,
    effect: 0, squash: 1, lean: 0, wide: 4.5, deadHue: -1, body: WHITE });      // for pack levels, the original's own look: how deep the copies go, how far the picture is squashed, and the player's lean, width, colour and end

export class View {
    constructor() { this.rng = new Rng(77); this.t = this.rot = this.lastRot = this.shake = this.dead = 0; this.wave = 9; this.sides = 6; this.init = false; this.look = newLook(); this.sparks = []; this.trail = []; this.pulse = new Pulse(); this.lv = 0; this.az = PI / 2; this.whirl = this.push = this.pushTo = this.hue = this.jolt = this.blink = this.narrow = 0; this.pose = POSE[0].slice(); }
    start(def) { this.look = newLook(); this.sparks.length = 0; this.trail.length = 0; this.init = false; this.dead = 0; this.wave = 9; this.shake = 0; this.lv = 0; this.whirl = this.push = this.pushTo = this.hue = this.jolt = this.blink = this.narrow = 0; this.pose = POSE[0].slice(); this.az = PI / 2 + (def ? this.rng.range(-0.8, 0.8) : 0); if (!def) this.rot = 0; else { this.sides = def.sides[0]; this.look.sidesA = this.look.sidesB = this.sides; } }
    burst(x, y, n, speed, c, size, span) { const g = this.rng; for (let i = 0; i < n && this.sparks.length < 220; ++i) { const a = g.range(0, TAU), v = speed * g.range(0.25, 1); this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, span: span * g.range(0.5, 1), size: size * g.range(0.6, 1.3), c }); } }
    event(e, s, set) {
        if (!s.dir.native) {       // Open Hexagon's own discs, as it makes them: a puff on a jump, another when the next jump is ready
            const g = this.rng, discs = (ang, n, open, speed, size, a) => { for (let i = 0; i < n && this.sparks.length < 220; ++i) { const t = ang + g.range(-open, open), v = g.range(0.1, 10) * speed * 60; this.sparks.push({ x: Math.cos(ang) * s.radius, y: Math.sin(ang) * s.radius, vx: Math.cos(t) * v, vy: Math.sin(t) * v, life: 0, span: a / 240, size: g.range(0.65, 1.35) * size * 7.2, c: alpha(this.look.body, a / 255) }); } };
            if (e.type === 'death') this.jolt = 45; else if (e.type === 'swap' && set.particles) { discs(s.angle + PI, 20, 0.45, 1, 1, 45); discs(s.angle + PI, 10, PI, 0.45, 0.75, 35); this.blink = 0; } else if (e.type === 'sound' && e.sfx === Sfx.BlinkReady && set.particles) discs(s.angle, 14, PI, 1.3, 0.4, 140); return;
        }
        const x = Math.cos(s.angle) * s.radius, y = Math.sin(s.angle) * s.radius, a = this.look.accent, on = set.particles;
        if (e.type === 'graze') { if (on) this.burst(x, y, 9, 190, alpha(a, 0.9), 6, 0.4); }
        else if (e.type === 'swap') { if (on) { this.burst(x, y, 12, 170, alpha(a, 0.8), 7, 0.35); this.burst(-x, -y, 12, 170, alpha(a, 0.5), 7, 0.35); } }
        else if (e.type === 'death') { this.shake = 24; if (on) { this.burst(x, y, 70, 620, [1, 1, 1, 0.9], 10, 1); this.burst(x, y, 40, 300, a, 16, 1.3); } }
    }
    // A shock wave, a glow, a whirl of the room, and a new stance, shape and colour to settle into. All of it eases in; nothing snaps.
    evolve(set) { const a = this.look.accent; this.wave = 0; this.shake = Math.max(this.shake, 5); this.whirl = 1; this.pushTo = 1; if (set.particles) { this.burst(0, 0, 70, 760, alpha(a, 0.9), 10, 1.1); this.burst(0, 0, 40, 420, [1, 1, 1, 0.8], 7, 0.8); } }
    // Open Hexagon levels look the way Open Hexagon draws them: its own turning, pulse, squash and stacked copies. None of Apothem's camera, bending or beat effects.
    original(s, set, dt) {
        const k = this.look, ft = dt * 60, most = Math.min(1, set.trip / 0.7), y = k.style = s.dir.style; let m = y.mainCol(); const lum = Math.max(m[0], m[1], m[2]); if (lum < 0.55) m = mixc(m, WHITE, 0.9 - lum); k.accent = k.wall = alpha(m, 1); k.hot = WHITE; k.deep = scaled(y.bg(0), 0.5); k.mid = y.bg(1);
        k.pitch = k.bowl = k.twist = k.ripple = k.kick = k.leadAmt = k.waveAmt = k.burst = k.gone = k.dark = k.blinkReady = k.beat = 0; k.az = PI / 2; k.lift = k.punch = k.morph = k.iris = 1; k.sidesA = k.sidesB = Math.max(3, s.ls.sides);
        k.zoom = 1 / Math.max(0.05, set.pulse ? mix(1, s.pulse / s.ls.pulseMin, most) : 1); k.effect = y.skew * s.pulse3D * most; k.squash = set.tilt ? Math.max(0.1, 1 + k.effect) : 1;
        const goal = s.dead ? k.lean : s.move, step = ft / 10 * (s.move ? 2 : 1); k.lean += clamp(goal - k.lean, -step, step); this.narrow = clamp(this.narrow + (s.focus && !this.thumb ? 0.1 : -0.1) * ft, 0, 1); k.wide = 4.5 * (1 - smooth(this.narrow));
        const hurt = s.dead || s.hitFlash > 0; k.deadHue = hurt ? (Math.max(0, k.deadHue) + 18 * ft) % 360 : -1; this.blink = (this.blink + ft / 3) % 6; k.body = !s.dead && s.ls.swapEnabled && s.swapReady() ? hue(this.blink / 12 % 0.2) : hurt ? hue(k.deadHue / 360) : y.calc(y.player);
        this.jolt = Math.max(0, this.jolt - ft); const j = set.shake ? (s.dead ? this.jolt : s.ls.cameraShake) * most : 0; k.shakeX = this.rng.range(-1, 1) * j; k.shakeY = this.rng.range(-1, 1) * j;
    }
    update(s, set, def, dt, frac, tune) {
        const k = this.look, trip = set.trip, t = this.t += dt, tm = Math.min(1.4, trip / 0.7); k.time = t; k.trip = trip; k.frac = s.dead ? 1 : frac; k.sparks = this.sparks; k.trail = this.trail;
        const r = mix(s.lastRotation, s.rotation, frac); if (!this.init) { this.lastRot = r; this.init = true; } // Open Hexagon levels set the angle of the room themselves, so at full strength it is taken as it is.
        if (!def && !set.spin) this.rot = 0; else if (!def && tm >= 1) this.rot = wrapTau(-rad(r)); else if (set.spin) this.rot = wrapTau(this.rot - rad(r - this.lastRot) * (def ? tm : Math.min(1, tm))); this.lastRot = r;
        const calm = set.contrast, P = this.pulse; if (tune) P.read(tune.curves, tune.play, tune.beat, tune.bpm || 120, dt); this.hear = approach(this.hear || 0, tune && set.pulse && !s.dead && !calm ? 1 : 0, 8, dt); k.kick = P.beat * this.hear; k.leadAmt = P.lead * this.hear;
        const lv = Math.max(0, tune ? tune.lv : 0); if (lv > this.lv && !s.dead && def) this.evolve(set); this.lv = lv; const N = POSE.length, to = POSE[lv < N ? lv : 4 + lv % 4], ps = this.pose; for (let i = 0; i < 6; ++i) ps[i] = approach(ps[i], to[i], i === 4 ? 9 : 3.2, dt);
        // The camera circles the field in time with the music, leans harder as the level evolves, and never sits still.
        const lean = set.tilt && !calm ? Math.min(1.15, tm) : 0, b = tune ? tune.beat : t * 2, turn = b * TAU, live = set.field && !calm ? Math.min(1.2, tm) : 0, way = ps[5]; this.whirl = Math.max(0, this.whirl - dt / 0.9); this.pushTo = approach(this.pushTo, 0, 3.4, dt); this.push = approach(this.push, this.pushTo, 11, dt); const w = 4 * this.whirl * this.whirl * (1 - this.whirl), grow = Math.min(1, 0.12 + 0.18 * lv);
        this.az += dt * way * (0.20 + 0.05 * Math.min(7, lv) + 5.2 * w + 0.15 * k.kick); if (set.spin && !s.dead && def) this.rot = wrapTau(this.rot + dt * way * tm * (w * 5.5 + 0.12 * k.kick)); const turned = Math.abs(wrapPi(this.rot - (this.wasRot ?? this.rot))) / Math.max(dt, 0.001) / TAU; this.wasRot = this.rot; this.spin = approach(this.spin || 0, Math.min(turned, 4), 4, dt); k.even = def ? 0.9 * smooth((this.spin * k.sidesB / 2 - 1.2) / 1.3) : 0.9 * smooth((this.spin * k.sidesB / 2 - 2.4) / 1.2); k.rot = this.rot;      // a striped floor that spins fast flickers, so its stripes fade into one colour
        k.pitch = lean * (ps[0] + grow * (0.07 * Math.sin(turn / 16) + 0.05 * Math.sin(turn / 6 + 1)) + 0.16 * this.push); k.az = this.az; k.bowl = live * (ps[1] + grow * (0.07 * Math.sin(turn / 32) + 0.03 * k.kick)); k.twist = live * (ps[2] + 0.10 * grow) * Math.sin(turn / 32); k.ripple = live * grow * (5 + 2.5 * Math.min(4, lv) + 7 * k.kick); k.phase = turn / 2 % TAU; k.lift = calm ? 1 : mix(1, ps[3] * (1 + 0.06 * k.kick), Math.min(1, tm)); k.punch = 1 + Math.min(1, tm) * 0.05 * k.kick; k.leadAt = P.note; k.light = set.flash ? 1 : 0.25;
        if (s.dead) this.dead += dt; k.gone = s.dead ? smooth(this.dead / 0.7) : 0; const ease = s.dead ? smooth(this.dead / 1.4) : 0, stage = s.stage;
        if (def) {
            const d = def, bpm = s.dir.bpm(s); k.beat = s.seconds() * bpm / 60; k.beatGap = d.vel * 60 / bpm; k.style = null;
            const h = set.drift ? (d.pal.drift * t * 0.010 + (d.pal.drift > 0 ? ps[4] : 0)) * tm : 0, odd = d.pal.drift === 0 && set.drift && lv & 1; k.deep = turnHue(hexc(d.pal.deep), h); k.mid = scaled(turnHue(hexc(d.pal.mid), h), 1 + 0.06 * stage); k.wall = turnHue(hexc(d.pal.wall), h); k.accent = turnHue(hexc(d.pal.accent), h * 0.7); if (odd) { const c = k.wall; k.wall = k.accent; k.accent = c; } k.hot = mixc(k.wall, WHITE, 0.72); k.dark = d.mods & Mod.Dark ? 1 : 0;
            if (set.contrast) { k.deep = [0, 0, 0, 1]; k.mid = [0.09, 0.09, 0.10, 1]; k.wall = WHITE; k.accent = [1, 0.84, 0.1, 1]; k.hot = WHITE; k.dark *= 0.6; }
            if (s.ls.sides !== this.sides) { k.sidesA = this.sides; k.sidesB = s.ls.sides; k.morph = 0; this.sides = s.ls.sides; } k.morph = Math.min(1, k.morph + dt / 0.38); k.iris = approach(k.iris, (stage + 1) / 8, 3.5, dt);
            k.zoom = (1 + (0.045 * k.kick + 0.10 * this.push) * trip) * (1 + 0.16 * ease);
        }
        this.wave += dt; k.wave = this.wave * 1500; k.waveAmt = this.wave < 1 ? 1 - this.wave : 0; k.burst = set.flash && !calm ? 0.45 * smooth(this.wave / 0.14) * Math.exp(-this.wave * 4) : 0; this.shake = approach(this.shake, 0, 7, dt);
        const sh = set.shake && this.shake > 0.2 ? this.shake * trip : 0; k.shakeX = this.rng.range(-1, 1) * sh; k.shakeY = this.rng.range(-1, 1) * sh; k.blinkReady = def && s.ls.swapEnabled && !s.dead ? s.swapReady() ? 1 : 0.25 : 0; if (!def) this.original(s, set, dt);
        const ang = mix(s.lastAngle, s.angle, s.justSwapped ? 1 : frac), tr = this.trail; for (const p of tr) p.y += dt / (def ? 0.26 : 0.133); let q = 0; while (q < tr.length && tr[q].y >= 1) ++q; if (q) tr.splice(0, q); if (set.trail && !s.dead && tr.length < 160 && (def || !tr.length || tr[tr.length - 1].x !== ang)) tr.push({ x: ang, y: 0 });
        const drag = def ? Math.exp(-dt * 2.4) : 1, S = this.sparks; let n = 0; for (const p of S) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= drag; p.vy *= drag; p.life += dt; if (p.life < p.span) S[n++] = p; } S.length = n;
    }
}
