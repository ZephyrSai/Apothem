// Apothem for the browser - plays the tracks and makes the sound effects. Mirrors src/synth.cpp.
// Runs in a worker of its own; the browser's audio thread only copies finished blocks.
import { PCM, LEAD } from './tracks.js';
const RATE = 48000, BLK = 32, DT = 1 / RATE, BT = BLK * DT, PI = Math.PI, exp = Math.exp, floor = Math.floor, abs = Math.abs, exp2 = v => 2 ** v, sat = v => v < 0 ? 0 : v > 1 ? 1 : v, mix = (a, b, t) => a + (b - a) * t, mod = (a, n) => (a % n + n) % n;
const sin1 = p => { p -= floor(p); p = p * 2 - 1; const y = 4 * p * (1 - (p < 0 ? -p : p)); return -(0.225 * (y * (y < 0 ? -y : y) - y) + y); };
const soft = x => x / (1 + abs(x) * 0.55), knee = x => { const a = x < 0 ? -x : x; if (a <= 0.62) return x; const y = 0.62 + 0.36 * Math.tanh((a - 0.62) / 0.36); return x < 0 ? -y : y; };
const kScale = [[0, 2, 3, 5, 7, 8, 10], [0, 2, 4, 5, 7, 9, 11]], UP = [1, 1.125, 1.25, 1.5, 1.6875], ST = [1, 1.25, 1.5, 2, 2.5], BE = [1, 1.5, 2, 3, 4, 6], OV = [1, 0.84, 0.5];
const mL = new Float64Array(BLK), mR = new Float64Array(BLK), sfxL = new Float64Array(BLK), sfxR = new Float64Array(BLK);

// One track being played: at the level's tempo, from the level's place in it, round and round.
class Deck {
    constructor() { this.track = this.pcm = null; this.bpm = 120; this.beat = this.from = this.gain = this.goal = this.pos = this.old = this.x = this.in = 0; this.slope = 1; }
    start(track, pcm, bpm, beat, from) { this.track = track; this.bpm = bpm; this.beat = beat; this.from = from; this.per = 60 / track.bpm * PCM; this.put(pcm); }
    put(pcm) { this.pcm = pcm || null; this.x = 0; this.in = 0; if (pcm) this.pos = this.at(this.beat); }
    at(b) { return LEAD + mod(this.from + b, this.track.beats) * this.per; }
    // Every jump, and the join where the track goes round, blends over 15 thousandths of a second.
    seek(b) { this.beat = b; if (this.pcm) { this.old = this.pos; this.x = 1; this.pos = this.at(b); } }
    render(L, R, rate) {
        const hold = Math.min(1, rate / 0.12);       // a track that has slowed to a stop must be silent, not stuck on one value
        const g0 = this.gain, g1 = this.gain = this.goal > g0 ? Math.min(this.goal, g0 + this.slope * BT) : Math.max(this.goal, g0 - this.slope * BT); this.beat += rate * this.bpm / 60 * BT; const d = this.pcm; if (!d) return;
        const step = rate * this.bpm / this.track.bpm * PCM / RATE, last = d.length / 2 - 4, span = this.track.beats * this.per, end = LEAD + span; let { pos, old, x } = this; const i0 = this.in, i1 = this.in = Math.min(1, i0 + BT / 0.25);
        for (let i = 0; i < BLK; ++i) {
            const p = pos < last ? pos : last, k = p | 0, f = p - k, j = k * 2, w0 = f * (-0.5 + f - 0.5 * f * f), w1 = 1 + f * f * (1.5 * f - 2.5), w2 = f * (0.5 + 2 * f - 1.5 * f * f), w3 = f * f * (0.5 * f - 0.5); let l = d[j - 2] * w0 + d[j] * w1 + d[j + 2] * w2 + d[j + 4] * w3, r = d[j - 1] * w0 + d[j + 1] * w1 + d[j + 3] * w2 + d[j + 5] * w3;
            if (x > 0) { const o = old < last ? old : last, n = o | 0, q = o - n, m = n * 2; l += (d[m] + (d[m + 2] - d[m]) * q - l) * x; r += (d[m + 1] + (d[m + 3] - d[m + 1]) * q - r) * x; old += step; x -= 1 / 720; }
            const g = (g0 + (g1 - g0) * i / BLK) * (i0 + (i1 - i0) * i / BLK) * hold / 32768; L[i] += l * g; R[i] += r * g; pos += step; if (pos >= end) { old = pos; pos -= span; x = 1; }
        } this.pos = pos; this.old = old; this.x = x;
    }
}

export class Synth {
    constructor(tracks) { this.tracks = tracks; this.pcm = new Map(); this.deck = [new Deck(), new Deck()]; this.cur = 0; this.next = null; this.shots = []; this.ns = 0x2545F491; this.lp = [0, 0, 0, 0]; this.openNow = 1; this.mg = 0; this.brake = 1; this.graze = 0; this.oldRate = 1; this.root = 57; this.major = false; this.musicGain = 0.7; this.sfxGain = 0.8; this.open = 1; this.speed = 1; this.playing = this.braking = false; this.ease = 0.0008; }
    get beat() { return this.next ? this.next.beat : this.deck[this.cur].beat; } get bpm() { return this.next ? this.next.bpm : this.deck[this.cur].bpm; } seek(b) { if (this.next) this.next.beat = b; else this.deck[this.cur].seek(b); }
    track(id, bpm, beat, fade, from) { const track = this.tracks.all.get(id); if (!track) return; this.next = { track, bpm, beat, from, fade: Math.max(0.02, fade) }; this.root = track.root; this.major = track.major; this.playing = true; this.braking = false; this.ease = 0.0008; const o = this.deck[this.cur ^ 1]; if (o.gain > 0) { o.goal = 0; o.slope = 25; } }
    // A track has arrived, or is no longer needed. One that is still fading out keeps its own hold on it.
    give(id, pcm) { if (!pcm) { this.pcm.delete(id); return; } this.pcm.set(id, pcm); for (const d of this.deck) if (d.track && d.track.id === id && !d.pcm) d.put(pcm); }
    trigger(k, v) { if (k === 5) v = this.graze = Math.min(this.graze + 1, 9); if (this.shots.length >= 14) this.shots.shift(); this.shots.push({ k, t: 0, v, ph: 0, ph2: 0, lp: 0 }); }
    noise() { let n = this.ns; n ^= n << 13; n ^= n >>> 17; n ^= n << 5; this.ns = n; return n * 4.656612e-10; }
    note(d) { const o = floor(d / 7); return 440 * exp2((this.root - 69 + 12 * o + kScale[this.major ? 1 : 0][d - o * 7]) / 12); }
    sfx() {
        this.graze = Math.max(0, this.graze - BT * 1.1); let base = this.note(0); while (base > 520) base *= 0.5; while (base < 260) base *= 2; let keep = 0;
        for (const s of this.shots) {
            const tone = f => { s.ph += f * DT; return sin1(s.ph); }, two = f => { s.ph2 += f * DT; return sin1(s.ph2); }; let end = 0.3, gz = 0; if (s.k === 5) { gz = this.note(Math.trunc(s.v)); while (gz > 1500) gz *= 0.5; }
            for (let i = 0; i < BLK; ++i) { const t = s.t; let o = 0, pan = 0, at = 700; s.t += DT; switch (s.k) {
                case 0: { const f = base * 0.5 * UP[Math.trunc(s.v) % 5]; o = (tone(f) + 0.18 * two(f * 2)) * exp(-t * 17) * 0.11; at = 90; break; } case 1: { const f = base * (t < 0.07 ? 0.5 : 0.75); o = (tone(f) + 0.2 * two(f * 2)) * exp(-t * 9) * 0.15; at = 110; end = 0.5; break; } case 2: { const f = base * (t < 0.07 ? 0.75 : 0.5); o = (tone(f) + 0.15 * two(f * 2)) * exp(-t * 11) * 0.13; at = 110; end = 0.4; break; }
                case 3: { s.lp += (this.noise() - s.lp) * sat(0.01 + t * 0.5); o = s.lp * exp(-abs(t - 0.16) * 14) * 0.34 + tone(base * 0.25 * (1 + 0.5 * exp(-t * 20))) * exp(-t * 5) * 0.34; at = 200; end = 0.8; break; } case 4: { const k = Math.min(4, Math.trunc(t / 0.07)), f = base * ST[k]; o = (tone(f) + 0.35 * two(f * 2)) * exp(-(t - k * 0.07) * 7) * 0.16; pan = k & 1 ? 0.3 : -0.3; s.lp += (46 + 90 * exp(-t * 14)) * DT; o += sin1(s.lp) * exp(-t * 3.6) * 0.42; end = 1.2; break; }
                case 5: o = (tone(gz) + 0.25 * two(gz * 2)) * exp(-t * 24) * 0.13; at = 400; end = 0.25; break; case 6: { const f = 200 + 900 * exp(-t * 24); s.lp += (this.noise() - s.lp) * 0.3; o = tone(f) * exp(-t * 16) * 0.34 + s.lp * exp(-t * 34) * 0.22; end = 0.35; break; } case 7: o = tone(base) * exp(-t * 30) * 0.07; at = 200; end = 0.14; break; case 8: o = (tone(base) + 0.3 * two(base * 1.5)) * exp(-t * 20) * 0.13; at = 300; end = 0.25; break;
                case 9: { const f = 30 + 210 * exp(-t * 6); s.lp += (this.noise() - s.lp) * (0.02 + 0.4 * exp(-t * 9)); o = soft(tone(f) * 1.6) * exp(-t * 3) * 0.66 + s.lp * exp(-t * 4.5) * 0.7; end = 1.6; break; } case 10: { const k = Math.min(5, Math.trunc(t / 0.09)), f = base * BE[k]; o = (tone(f) + 0.3 * two(f * 2)) * exp(-(t - k * 0.09) * 5) * 0.17; pan = 0.5 * Math.sin(k * 2); end = 1.5; break; }
                case 12: { const k = t < 0.09 ? 0 : 1, f = base * (k ? 1.5 : 1); o = (tone(f) + 0.3 * two(f * 2)) * exp(-(t - k * 0.09) * 11) * 0.15; at = 260; end = 0.55; break; } case 13: { const k = Math.min(2, Math.trunc(t / 0.16)), f = base * OV[k]; o = (tone(f) + 0.25 * two(f * 2)) * exp(-(t - k * 0.16) * 6) * 0.15; at = 160; end = 1.1; break; }
                default: { const f = s.v > 0 ? 620 * exp(-t * 5) + 70 : 90 + 420 * sat(t * 4); o = tone(f) * exp(-t * 7) * 0.22; at = 200; end = 0.5; } } o *= sat((end - t) * 40) * sat(t * at); sfxL[i] += o * (1 - pan); sfxR[i] += o * (1 + pan); }
            if (s.t <= end) this.shots[keep++] = s;
        } this.shots.length = keep;
    }
    render(out, frames) {
        for (let at = 0; at + BLK <= frames; at += BLK) {
            mL.fill(0); mR.fill(0); sfxL.fill(0); sfxR.fill(0); const want = this.playing ? this.musicGain : 0, quiet = want <= 0.001 && this.mg < 0.0015, rate = () => this.speed * this.brake; let n = this.next;
            if (n && (quiet || this.deck[this.cur ^ 1].gain <= 0.001)) { this.oldRate = rate(); this.brake = 1; const a = this.deck[this.cur], b = this.deck[this.cur ^ 1]; a.goal = 0; a.slope = 1.4 / n.fade; b.start(n.track, this.pcm.get(n.track.id), n.bpm, n.beat, n.from); b.gain = 0; b.goal = 1; b.slope = 1 / n.fade; this.cur ^= 1; this.next = n = null; }
            // When a run ends the track slows to a stop, like a record.
            if (!quiet) { if (!n) this.brake += ((this.braking ? 0 : 1) - this.brake) * (this.braking ? 0.0019 : 0.06); const d = this.deck[this.cur], o = this.deck[this.cur ^ 1]; if (d.track) d.render(mL, mR, rate()); if (o.gain > 0.0005) o.render(mL, mR, this.oldRate); else o.pcm = null; }
            if (this.shots.length || this.graze > 0) this.sfx(); const q = this.lp, mg = 0.9;
            for (let i = 0; i < BLK; ++i) { this.openNow += (this.open - this.openNow) * (this.open > this.openNow ? 0.0006 : 0.00012); this.mg += (want - this.mg) * this.ease; let l = mL[i], r = mR[i]; const w0 = this.openNow; if (w0 < 0.985) { const f = Math.min(0.95, 2 * Math.sin(PI * Math.min(140 * exp2(w0 * 7.1), 9000) * DT)), w = sat((w0 - 0.9) * 10); q[0] += (l - q[0]) * f; q[1] += (r - q[1]) * f; q[2] += (q[0] - q[2]) * f; q[3] += (q[1] - q[3]) * f; l = mix(q[2], l, w); r = mix(q[3], r, w); } else { q[0] = q[2] = l; q[1] = q[3] = r; }
                out[(at + i) * 2] = knee(l * this.mg * mg + sfxL[i] * this.sfxGain); out[(at + i) * 2 + 1] = knee(r * this.mg * mg + sfxR[i] * this.sfxGain); }
        }
    }
}
