// Apothem for the browser - which credited track each level plays, and what the bass, drums and melody are doing at any beat,
// so the picture moves with what is heard. Mirrors src/tracks.hpp.
import { hashStr, mod, mix, approach } from './core.js';
export const PCM = 44100, HOP = 441, LEAD = 1323;                  // the tracks' own rate; 100 looks a second; the little that is kept before the first beat
export function readTracks(text) {
    const all = new Map(), level = new Map(); for (const l of text.split('\n')) {
        if (!l || l[0] === '#') continue; if (l[0] === '@') { const [id, t, half] = l.slice(1).split(' '); level.set(id, { track: all.get(t), half: half === undefined ? -1 : +half }); continue; }
        const [id, bpm, beats, root, scale, starts, by, page, title] = l.split('|'); all.set(id, { id, bpm: +bpm, beats: +beats, root: +root, major: scale === 'major', starts: starts.split(',').map(Number), by, page, title });
    } return { all, level };
}
// Levels added later get a steady pick. Two levels that share a track start at different places in it.
export function tuneFor(tracks, id) { const e = tracks.level.get(id) || { track: [...tracks.all.values()][Number(hashStr(id) % BigInt(tracks.all.size))], half: -1 }, s = e.track.starts.filter((_, i) => e.half < 0 || i % 2 === e.half); return { track: e.track, starts: s.length ? s : e.track.starts }; }

// A cue says "at this beat the level reaches this evolution".
export const FIRST = [{ beat: 0, lv: 0 }], levelOf = (cues, beat) => { let lv = cues[0].lv; for (const q of cues) if (beat + 1e-6 >= q.beat) lv = q.lv; return lv; };

// The file begins with a click; the first beat is exactly 0.2 seconds after it, however the browser unpacks the file.
export function firstBeat(d, frames) { let top = 0, at = 0; for (let i = 0; i < Math.min(frames, 7056); ++i) { const v = Math.abs(d[i * 2]); if (v > top) { top = v; at = i; } } return at + 8820; }

// Listens to a track once and notes, 100 times a second: bass hits, drum hits, how much bass there is, melody hits, and how high the melody is.
export class Ear {
    constructor(seconds) { const n = Math.ceil(seconds * 100) + 2; this.lo = new Float32Array(n); this.mi = new Float32Array(n); this.hi = new Float32Array(n); this.up = new Uint8Array(n); this.n = 0; this.i = 0; this.a = this.b = this.c = this.sl = this.sm = this.sh = 0; this.z = 0; this.was = false; }
    add(d, from, to) {
        let { a, b, c, sl, sm, sh, z, was, i } = this; for (let k = from; k < to; ++k) {
            const x = (d[k * 2] + d[k * 2 + 1]) / 65536; a += (x - a) * 0.01975; b += (a - b) * 0.01975; c += (x - c) * 0.348; const m = c - b, h = x - c, on = m > 0; if (on !== was) { ++z; was = on; } sl += b * b; sm += m * m; sh += h * h;
            if (++i === HOP) { if (this.n < this.lo.length) { this.lo[this.n] = Math.sqrt(sl); this.mi[this.n] = Math.sqrt(sm); this.hi[this.n] = Math.sqrt(sh); this.up[this.n++] = Math.min(255, z); } sl = sm = sh = 0; z = i = 0; }
        } Object.assign(this, { a, b, c, sl, sm, sh, z, was, i });
    }
    done() {
        const n = this.n, out = new Uint8Array(n * 5), high = (e, q) => { const s = e.slice(0, n).sort(); return Math.max(1e-6, s[Math.min(n - 1, Math.floor(n * q))]); };
        // A hit is a sudden rise. Each one starts at its own strength and dies away.
        const hits = (e, lane, fall, gap, each) => { const d = new Float32Array(n); for (let t = 4; t < n; ++t) d[t] = Math.max(0, e[t] - 0.5 * (e[t - 3] + e[t - 4])); const top = high(d, 0.97); let last = -99, v = 0; const at = new Float32Array(n); for (let t = 4; t < n; ++t) { if (d[t] < 0.3 * top || t - last < gap) continue; let peak = true; for (let j = -4; j <= 4; ++j) if ((d[t + j] || 0) > d[t]) peak = false; if (peak) { last = t; at[t - 2] = Math.min(1, 0.35 + 0.65 * d[t] / top); if (each) each(t); } } for (let t = 0; t < n; ++t) { v = Math.max(v * fall, at[t]); out[t * 5 + lane] = v * 255; } };
        const note = new Int16Array(n).fill(-1); hits(this.lo, 0, 0.927, 10); hits(this.hi, 1, 0.905, 9); hits(this.mi, 3, 0.95, 8, t => { let z = 0; for (let j = 0; j < 4; ++j) z += this.up[Math.min(n - 1, t + j)]; note[t - 2] = Math.max(0, Math.min(40, Math.round(7 * Math.log2(Math.max(1, z * 12.5 / 130))))); });
        const top = high(this.lo, 0.95); let v = 0, k = 0; for (let t = 0; t < n; ++t) { const e = Math.min(1, this.lo[t] / top); v += (e - v) * (e > v ? 0.5 : 0.14); out[t * 5 + 2] = v * 255; if (note[t] >= 0) k = note[t]; out[t * 5 + 4] = k; } return out;
    }
}

// What to do with the picture right now. Without a track, or before it has arrived, a plain beat stands in.
// The main beat as one soft swell. It rises over an eighth of a second, is fullest exactly on the beat, and has sunk away before the next
// one starts. Fast tracks swell on every other beat, so it never comes more than about 2.4 times a second, and no single hit can make the picture jump.
const swell = x => x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x);
export class Pulse {
    constructor() { this.beat = this.lead = this.note = 0; }
    read(curves, play, beat, bpm, dt) {
        const every = bpm > 140 ? 2 : 1, gap = every * 60 / bpm, all = ((play ? play.from : 0) + beat) / every, at = (all - Math.floor(all)) * gap, rise = Math.min(0.125, gap * 0.4), up = at > gap - rise, main = (Math.floor(all) + (up ? 1 : 0)) * every;
        const e = up ? swell(1 - (gap - at) / rise) : swell(1 - at / Math.min(0.6, gap - rise)); let hard = 0.6, sung = 0;
        if (curves && play) { const n = curves.length / 5, c = Math.round(mod(main, play.track.beats) * 6000 / play.track.bpm); hard = 0; for (let i = Math.max(0, c - 8); i <= Math.min(n - 1, c + 8); ++i) { hard = Math.max(hard, curves[i * 5] / 255); sung = Math.max(sung, curves[i * 5 + 3] / 255); } this.note = curves[Math.min(n - 1, c + 4) * 5 + 4]; } else this.note = main;
        this.beat = approach(this.beat, e * (0.4 + 0.6 * hard) * (mod(main, 4) === 0 ? 1 : 0.85), 45, dt); this.lead = approach(this.lead, e * sung, 45, dt);
    }
}
