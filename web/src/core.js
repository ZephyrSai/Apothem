// Apothem for the browser - shared maths, random numbers and settings. Mirrors src/core.hpp.
export const PI = Math.PI, TAU = Math.PI * 2, f32 = Math.fround;
export const RATE = 240, FT = 60 / RATE;                       // simulation steps a second; step length in sixtieths
export const SPEED = 9.45, FOCUS = 4.625, VIEW = 768;          // degrees per sixtieth; world units top to bottom
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sat = v => v < 0 ? 0 : v > 1 ? 1 : v;
export const mix = (a, b, t) => a + (b - a) * t, smooth = t => (t = sat(t), t * t * (3 - 2 * t)), smoother = t => (t = sat(t), t * t * t * (t * (t * 6 - 15) + 10));
export const rad = d => d * PI / 180, deg = r => r * 180 / PI;
export const wrapPi = a => { a = (a + PI) % TAU; return (a < 0 ? a + TAU : a) - PI; }, wrapTau = a => { a %= TAU; return a < 0 ? a + TAU : a; };
export const mod = (a, n) => { const r = a % n; return r < 0 ? r + n : r; };
export const approach = (v, to, rate, dt) => to + (v - to) * Math.exp(-rate * dt);
export const lround = v => v < 0 ? -Math.round(-v) : Math.round(v);
export const hue = h => { h -= Math.floor(h); h *= 6; const i = Math.floor(h), f = h - i, q = 1 - f; return i === 0 ? [1, f, 0, 1] : i === 1 ? [q, 1, 0, 1] : i === 2 ? [0, 1, f, 1] : i === 3 ? [0, q, 1, 1] : i === 4 ? [f, 0, 1, 1] : [1, 0, q, 1]; };
export const hexc = v => [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255, 1];
export const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t)];

const M64 = (1n << 64n) - 1n;
export const hashStr = s => { let h = 1469598103934665603n; for (const c of new TextEncoder().encode(s)) h = (h ^ BigInt(c)) * 1099511628211n & M64; return h; };
export class Rng {                                             // xoshiro128++ seeded with splitmix64
    constructor(seed = 1) { this.s = new Uint32Array(4); this.reseed(seed); }
    reseed(seed) {
        let x = BigInt(seed) & M64; this.seedValue = x; const s = this.s;
        for (let i = 0; i < 4; i += 2) { x = x + 0x9E3779B97F4A7C15n & M64; let z = x; z = (z ^ z >> 30n) * 0xBF58476D1CE4E5B9n & M64; z = (z ^ z >> 27n) * 0x94D049BB133111EBn & M64; z ^= z >> 31n; s[i] = Number(z & 0xFFFFFFFFn); s[i + 1] = Number(z >> 32n); }
    }
    next() {
        const s = this.s, a = s[0] + s[3] >>> 0, r = (a << 7 | a >>> 25) + s[0] >>> 0, t = s[1] << 9;
        s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; const d = s[3]; s[3] = d << 11 | d >>> 21; return r;
    }
    real() { return (this.next() >>> 8) / 16777216; }
    range(a, b) { return f32(a + f32(f32(b - a) * this.real())); }
    irange(a, b) { if (b < a) { const t = a; a = b; b = t; } return a + Math.floor(this.next() * (b - a + 1) / 4294967296); }
    chance(p) { return this.real() < p; }
}
export const Sfx = { Move: 0, Select: 1, Back: 2, Start: 3, Stage: 4, Graze: 5, Blink: 6, BlinkReady: 7, Beep: 8, Death: 9, Best: 10, Slow: 11, Rise: 12, Over: 13 };
// Every extra and every visual effect has its own switch.
export const defaults = () => ({ original: true, sideways: true, fps: 0, scale: 0, smoothing: true, glow: true, depth: true, backdrop: 2, particles: true, trip: 0.7, spin: true, tilt: true, field: true, pulse: true, drift: true, warp: true, shake: true, flash: true, echo: false, split: false, kaleido: false,
    flare: true, trail: true, banners: true, demo: true, vary: true, replays: true, stats: false, buttons: true, buzz: true, steer: 0, reach: 0.5, ease: true, lefty: false, taught: 0, speed: 0, practice: false, contrast: false, music: 0.7, sfx: 0.8, welcomed: false });
export const speedFactor = s => 1 - 0.1 * s.speed, needsPost = s => s.trip > 0.01 && (s.echo || s.split || s.kaleido);
