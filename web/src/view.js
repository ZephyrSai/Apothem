// Apothem for the browser - camera, colours and sparks. Mirrors src/view.cpp.
import { PI, TAU, sat, mix, smooth, rad, wrapTau, approach, hue, hexc, mixc, Rng } from './core.js';
import { Mod } from './levels.js';

export const polar = (a, r) => [Math.cos(a) * r, Math.sin(a) * r], alpha = (c, a) => [c[0], c[1], c[2], a], scaled = (c, k) => [c[0] * k, c[1] * k, c[2] * k, c[3]], WHITE = [1, 1, 1, 1];
function turnHue(c, turns) {
    if (Math.abs(turns) < 1e-4) return c; const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < 1e-4) return c;
    const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4, p = hue(h / 6 + turns); return [mn + p[0] * d, mn + p[1] * d, mn + p[2] * d, c[3]];
}
const newLook = () => ({ deep: WHITE, mid: WHITE, wall: WHITE, accent: WHITE, hot: WHITE, rot: 0, tiltX: 0, tiltY: 0, zoom: 1, time: 0, beat: 0, kick: 0, trip: 0.7, beatGap: 200, sidesA: 6, sidesB: 6, morph: 1, wave: 0, waveAmt: 0, gone: 0, iris: 0.2, shakeX: 0, shakeY: 0, flare: 0, flareOn: 0, dark: 0, blinkReady: 0, frac: 1, style: null, sparks: null, trail: null });

export class View {
    constructor() { this.rng = new Rng(77); this.t = this.rot = this.lastRot = this.shake = this.dead = 0; this.wave = 9; this.sides = 6; this.init = false; this.look = newLook(); this.sparks = []; this.trail = []; }
    start(def) { this.look = newLook(); this.sparks.length = 0; this.trail.length = 0; this.init = false; this.dead = 0; this.wave = 9; this.shake = 0; if (def) { this.sides = def.sides[0]; this.look.sidesA = this.look.sidesB = this.sides; } }
    burst(x, y, n, speed, c, size, span) { const g = this.rng; for (let i = 0; i < n && this.sparks.length < 220; ++i) { const a = g.range(0, TAU), v = speed * g.range(0.25, 1); this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, span: span * g.range(0.5, 1), size: size * g.range(0.6, 1.3), c }); } }
    event(e, s, set) {
        const x = Math.cos(s.angle) * s.radius, y = Math.sin(s.angle) * s.radius, a = this.look.accent, on = set.particles;
        if (e.type === 'stage') { this.wave = 0; this.shake = Math.max(this.shake, 5); if (on) this.burst(0, 0, 40, 520, alpha(a, 0.8), 9, 1); }
        else if (e.type === 'graze') { if (on) this.burst(x, y, 9, 190, alpha(a, 0.9), 6, 0.4); }
        else if (e.type === 'swap') { if (on) { this.burst(x, y, 12, 170, alpha(a, 0.8), 7, 0.35); this.burst(-x, -y, 12, 170, alpha(a, 0.5), 7, 0.35); } }
        else if (e.type === 'death') { this.shake = 24; if (on) { this.burst(x, y, 70, 620, [1, 1, 1, 0.9], 10, 1); this.burst(x, y, 40, 300, a, 16, 1.3); } }
    }
    update(s, set, def, dt, frac) {
        const k = this.look, trip = set.trip, t = this.t += dt, tm = Math.min(1.4, trip / 0.7); k.time = t; k.trip = trip; k.frac = s.dead ? 1 : frac; k.sparks = this.sparks; k.trail = this.trail;
        const r = mix(s.lastRotation, s.rotation, frac); if (!this.init) { this.lastRot = r; this.init = true; } if (set.spin) this.rot = wrapTau(this.rot - rad(r - this.lastRot) * tm); this.lastRot = r; k.rot = this.rot;
        if (s.dead) this.dead += dt; k.gone = s.dead ? smooth(this.dead / 0.7) : 0; const ease = s.dead ? smooth(this.dead / 1.4) : 0, stage = s.stage;
        if (def) {
            const d = def, bpm = s.dir.bpm(s); k.beat = s.seconds() * bpm / 60; const f = k.beat - Math.floor(k.beat), bar = (Math.floor(k.beat) & 3) === 0;
            k.kick = s.dead || !set.pulse ? 0 : Math.exp(-f * 5.2) * (bar ? 1 : 0.72); k.beatGap = d.vel * 60 / bpm; k.style = null;
            const h = set.drift ? d.pal.drift * (t * 0.010 + stage * 0.12) * tm : 0; k.deep = turnHue(hexc(d.pal.deep), h); k.mid = scaled(turnHue(hexc(d.pal.mid), h), 1 + 0.07 * stage); k.wall = turnHue(hexc(d.pal.wall), h); k.accent = turnHue(hexc(d.pal.accent), h * 0.7); k.hot = mixc(k.wall, WHITE, 0.72); k.dark = d.mods & Mod.Dark ? 1 : 0;
            if (set.contrast) { k.deep = [0, 0, 0, 1]; k.mid = [0.09, 0.09, 0.10, 1]; k.wall = WHITE; k.accent = [1, 0.84, 0.1, 1]; k.hot = WHITE; k.dark *= 0.6; }
            if (s.ls.sides !== this.sides) { k.sidesA = this.sides; k.sidesB = s.ls.sides; k.morph = 0; this.sides = s.ls.sides; } k.morph = Math.min(1, k.morph + dt / 0.38); k.iris = approach(k.iris, (stage + 1) / 8, 3.5, dt);
            const lean = 0.5 + 0.5 * stage / 7, on = set.tilt && !set.contrast; k.tiltX = on ? trip * lean * (0.26 * Math.sin(t * 0.41) + 0.10 * Math.sin(t * 1.03)) : 0; k.tiltY = on ? trip * lean * 0.28 * Math.cos(t * 0.33) : 0; k.zoom = (1 + 0.032 * k.kick * trip) * (1 + 0.16 * ease);
        } else {
            const y = s.dir.style; k.style = y; let m = y.mainCol(); const lum = Math.max(m[0], m[1], m[2]); if (lum < 0.55) m = mixc(m, WHITE, 0.9 - lum); m = alpha(m, 1); k.accent = m; k.wall = m; k.hot = WHITE; k.deep = scaled(y.bg(0), 0.5); k.mid = y.bg(1);
            k.tiltX = k.tiltY = 0; k.zoom = (set.pulse ? s.ls.pulseMin / Math.max(1, s.pulse) : 1) * (1 + 0.10 * ease); k.beat = s.totalSeconds() * 2; k.kick = set.pulse && s.ls.beatPulseMax > 0 ? sat(s.beatPulse / s.ls.beatPulseMax) : 0; if (s.ls.cameraShake > 0) this.shake = Math.max(this.shake, s.ls.cameraShake * 0.6); k.dark = 0; k.iris = 1;
        }
        this.wave += dt; k.wave = this.wave * 1500; k.waveAmt = this.wave < 1 ? 1 - this.wave : 0; this.shake = approach(this.shake, 0, 7, dt);
        const sh = set.shake && this.shake > 0.2 ? this.shake * trip : 0; k.shakeX = this.rng.range(-1, 1) * sh; k.shakeY = this.rng.range(-1, 1) * sh; k.blinkReady = def && s.ls.swapEnabled && !s.dead ? s.swapReady() ? 1 : 0.25 : 0;
        const ang = mix(s.lastAngle, s.angle, s.justSwapped ? 1 : frac), tr = this.trail; for (const p of tr) p.y += dt / 0.26; let q = 0; while (q < tr.length && tr[q].y >= 1) ++q; if (q) tr.splice(0, q); if (set.trail && !s.dead && tr.length < 160) tr.push({ x: ang, y: 0 });
        const drag = Math.exp(-dt * 2.4), S = this.sparks; let n = 0; for (const p of S) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= drag; p.vy *= drag; p.life += dt; if (p.life < p.span) S[n++] = p; } S.length = n;
    }
}
void PI;
