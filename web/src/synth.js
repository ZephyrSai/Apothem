// Apothem for the browser - music and sound effects, played live. Mirrors src/synth.cpp and reads the same songs.inc.
// Runs in a worker of its own; the browser's audio thread only copies finished blocks.
import { hashStr } from './core.js';
const RATE = 48000, BLK = 32, DT = 1 / RATE, BT = BLK * DT, PI = Math.PI, exp = Math.exp, floor = Math.floor, abs = Math.abs, exp2 = v => 2 ** v, sat = v => v < 0 ? 0 : v > 1 ? 1 : v, mix = (a, b, t) => a + (b - a) * t;
const sin1 = p => { p -= floor(p); p = p * 2 - 1; const y = 4 * p * (1 - (p < 0 ? -p : p)); return -(0.225 * (y * (y < 0 ? -y : y) - y) + y); }, blep = (t, dt) => { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; };
const soft = x => x / (1 + abs(x) * 0.55), limit = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x), knee = x => { const a = x < 0 ? -x : x; if (a <= 0.62) return x; const y = 0.62 + 0.36 * Math.tanh((a - 0.62) / 0.36); return x < 0 ? -y : y; };
const FIFTH = 1, VOWEL = 2, BREATH = 4, CHIP = 8, WOBBLE = 16;
// name, wave (0 sine 1 triangle 2 saw 3 pulse 4 sync 5 organ), voices, detune, duty, pulse motion, sub, fm ratio depth fall, cutoff sweep speed resonance,
// attack decay sustain release, vibrato, glide, bend, drive, gain, extra, echo, room
const PATCH = [['tri',1,1,0,0,0,0,0,0,0,0,0,0,0,.002,2,.75,70,0,0,0,1,.95,0,0,.02],
    ['pulse',3,1,0,.25,.1,.5,0,0,0,350,2600,14,.3,.002,4,.6,60,0,0,0,1.3,.72,0,0,0],
    ['saw',2,2,.005,0,0,.5,0,0,0,260,2400,11,.4,.002,4,.55,55,0,0,0,1.7,.66,0,0,0],
    ['reese',2,3,.014,0,0,.6,0,0,0,700,500,1.5,.15,.006,.5,.9,30,0,0,0,2.2,.55,0,0,0],
    ['wob',2,2,.008,0,0,.55,0,0,0,170,3400,0,.6,.004,.3,.95,30,0,0,0,2.6,.52,16,0,.04],
    ['sub',0,1,0,0,0,0,1,.08,0,0,0,0,0,.003,1.1,.35,14,0,.03,12,3.4,.62,0,0,0],
    ['slap',0,1,0,0,0,.35,1,.42,16,3800,0,0,.1,.001,7,.3,70,0,0,0,1.6,.86,0,0,.03],
    ['org',5,1,0,0,0,.2,0,0,0,0,0,0,0,.002,5,.6,60,0,0,0,1.3,.72,0,0,0],
    ['fm',0,1,0,0,0,.5,2,.5,22,0,0,0,0,.001,8,.3,60,0,0,5,1.4,.80,0,0,0],
    ['chug',2,2,.006,0,0,.5,0,0,0,500,1800,9,.2,.002,7,.35,80,0,0,0,4,.42,1,0,.03],
    ['p12',3,1,0,.125,0,0,0,0,0,9000,0,0,0,.002,3,.6,40,.5,0,0,1,.46,0,.35,.15],
    ['p25',3,1,0,.25,0,0,0,0,0,9000,0,0,0,.002,3,.65,40,.5,0,0,1,.42,0,.32,.15],
    ['p50',3,1,0,.5,0,0,0,0,0,7500,0,0,0,.002,2.5,.65,40,.5,0,0,1,.40,0,.3,.15],
    ['acid',2,1,0,0,0,0,0,0,0,300,3600,10,.88,.002,5,.5,50,0,.035,0,2.6,.44,0,.35,.2],
    ['super',2,7,.011,0,0,0,0,0,0,5200,2500,4,.1,.008,1.5,.7,14,.15,0,0,1,.46,0,.32,.45],
    ['bell',0,1,0,0,0,0,3.5,.35,5,0,0,0,0,.001,2.6,0,5,0,0,0,1,.50,0,.45,.55],
    ['ep',0,2,.002,0,0,0,1,.20,5,0,0,0,0,.002,1.8,.25,9,0,0,0,1.4,.52,0,.25,.3],
    ['glass',0,1,0,0,0,0,2.76,.24,3,0,0,0,0,.003,2,0,4,0,0,0,1,.48,0,.45,.5],
    ['hoover',3,4,.013,.5,.35,0,0,0,0,3800,1800,3,.2,.010,.8,.85,18,.6,.06,-7,1.5,.42,0,.22,.3],
    ['gtr',2,2,.004,0,0,0,0,0,0,2700,600,3,.1,.003,1.2,.7,40,.5,0,0,6,.30,1,.15,.22],
    ['vox',2,2,.005,0,0,0,0,0,0,0,0,0,0,.020,1,.8,18,.8,.03,0,1.3,.95,2,.35,.35],
    ['flute',0,1,0,0,0,0,1,.07,0,0,0,0,0,.035,1,.8,16,.9,.015,0,1.2,.46,4,.35,.45],
    ['brass',2,3,.006,0,0,0,0,0,0,700,3800,5,.15,.014,2,.65,22,.3,0,0,1.4,.48,0,.18,.32],
    ['sync',4,1,0,0,0,0,0,0,0,6500,0,0,.1,.003,2,.65,30,.5,.02,0,1.4,.46,0,.32,.28],
    ['pluck',2,2,.006,0,0,0,0,0,0,400,4800,12,.3,.001,5,0,9,0,0,0,1,.62,0,.45,.35],
    ['whistle',0,1,0,0,0,0,2,.03,0,0,0,0,0,.012,.6,.9,20,1.2,.07,0,1.6,.36,0,.4,.3],
    ['mar',0,1,0,0,0,0,4,.16,30,0,0,0,0,.001,7,0,9,0,0,0,1.3,.70,0,.3,.35],
    ['str',2,5,.009,0,0,0,0,0,0,3800,1200,3,.05,.030,.6,.85,12,.5,0,0,1,.50,0,.18,.5],
    ['clav',3,1,0,.18,0,0,0,0,0,900,3600,18,.45,.001,9,.1,60,0,0,0,1.2,.44,0,.12,.15],
    ['stab',2,3,.010,0,0,0,0,0,0,900,4200,9,.2,.002,6,.15,20,0,0,0,1.2,.42,0,.22,.32],
    ['reed',3,1,0,.32,.05,0,0,0,0,2200,900,3,.15,.014,1.2,.75,26,.8,.025,0,1.5,.44,0,.18,.28],
    ['chip',3,1,0,.25,0,0,0,0,0,6500,0,0,0,.001,1.2,.5,30,0,0,0,1,.34,8,.1,.1],
    ['warm',2,3,.008,0,0,0,0,0,0,900,300,1,.05,.180,.3,.9,3,0,0,0,1,.34,0,0,.45],
    ['choir',2,2,.007,0,0,0,0,0,0,0,0,0,0,.220,.3,.9,2.8,.5,0,0,1,.62,2,0,.65]];
const KIT = [['bit',52,240,28,0,1,10,1.2,.80,180,.35,26,.75,15,9,0,60,14,3,0,.26,0,.45],
    ['house',48,190,30,900,380,6.8,1.5,.88,190,.35,24,.55,17,9,.2,48,10,1,.45,.24,6,.62],
    ['disco',54,160,34,700,300,10,1.4,.80,200,.35,22,.55,15,9,.2,70,9,1,.55,.20,1,.60],
    ['trap',45,130,24,1200,420,3.4,1.5,.86,215,.40,28,.70,13,9,0,80,12,1,.3,.22,5,.60],
    ['break',58,140,36,1500,300,12,2.0,.82,205,.55,17,.70,11,9,.35,40,9,1,.5,.21,4,.40],
    ['hard',47,330,20,1800,260,5.2,3.6,.72,170,.45,20,.80,10,9,.1,46,9,1,.35,.24,4,.62],
    ['rock',56,170,42,2600,340,13,2.2,.84,178,.65,15,.75,10,9,.3,34,7,1,.6,.22,2,.40],
    ['min',50,100,32,300,300,10,1.1,.88,420,.50,60,.30,45,9,.1,95,22,1,.2,.22,3,.42],
    ['wave',50,160,32,1200,340,9,1.8,.84,165,.50,14,.80,3.2,.20,.25,55,10,1,.4,.22,2,.40]];
const pf = 'id w uni det duty pwm sub fmR fmI fmD cut env dec res a d s r vib glide bend drive gain extra echo room'.split(' '), kf = 'id kf k1 kd1 k2 kd2 kAmp kDrive kLev sf sTone sToneD sNoise sNoiseD sGate sLp hd od hHold metal hLev perc clap'.split(' '), named = f => r => Object.fromEntries(f.map((k, i) => [k, r[i]]));
const kPatch = PATCH.map(named(pf)), kKits = KIT.map(named(kf)), patchId = n => kPatch.findIndex(p => p.id === n);
const kScaleNames = ['minor', 'major', 'dorian', 'phrygian', 'harmonic', 'arabic'], kScale = [[0, 2, 3, 5, 7, 8, 10], [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 9, 10], [0, 1, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 8, 11], [0, 1, 4, 5, 7, 8, 10]];
const LANES = 'KSTHOPBALMD', LK = 0, LS = 1, LT = 2, LH = 3, LO = 4, LP = 5, LB = 6, LA = 7, LL = 8, LM = 9, REST = { kind: 0, v: 0, sharp: false, slide: false };

export function readSongs(text) {
    const out = []; let base = LANES.split('').map(() => []), part = null, s = null;
    for (const l of text.split('\n')) {
        if (!l || l[0] === '#') continue;
        if (l[0] === '=') {
            const w = l.slice(2).split(' '); s = { id: w[0], root: 69, scale: 0, kit: 0, bass: 0, lead: 0, alt: 0, keys: 0, pad: -1, echo: 3, wob: 2, fill: 0, swing: 0, duck: 0.4, room: 0.15, vol: 1, tune: 1, seven: false, parts: [] }; out.push(s); part = null; base = base.map(() => []);
            for (const x of w.slice(1)) { const q = x.indexOf('='); if (q < 0) continue; const k = x.slice(0, q), v = x.slice(q + 1), f = parseFloat(v) || 0; if (['swing', 'duck', 'room', 'vol', 'tune', 'root', 'echo', 'wob'].includes(k)) s[k] = f; else if (k === 'seven') s.seven = f > 0; else if (k === 'scale') s.scale = Math.max(0, kScaleNames.indexOf(v)); else if (k === 'kit') s.kit = Math.max(0, kKits.findIndex(q => q.id === v)); else if (['bass', 'lead', 'alt', 'keys', 'pad'].includes(k)) s[k] = patchId(v); }
            s.fill = Number(hashStr(s.id) >> 7n & 3n); continue;
        }
        if (!s) continue; if (l[0] === '[') { part = { chord: [1, 1, 1, 1], lane: base.slice() }; let n = 0; for (const c of l) if (c >= '1' && c <= '7' && n < 4) part.chord[n++] = +c; s.parts.push(part); continue; }
        const w = LANES.indexOf(l[0]); if (w < 0 || l.length < 3) continue; let cells = [], sharp = false, slide = false;
        for (let i = 2; i < l.length; ++i) { const c = l[i]; if (c === ' ' || c === '|') continue; if (c === '#') { sharp = true; continue; } if (c === '/') { slide = true; continue; } let kind = 2, v = 0; if (c === '-') kind = 1; else if (c === '.') kind = 0; else v = c >= '1' && c <= '9' ? +c : c >= 'a' && c <= 'e' ? c.charCodeAt(0) - 87 : c >= 'P' && c <= 'V' ? c.charCodeAt(0) - 86 : c === 'X' ? 100 : c === 'o' ? 60 : 80; cells.push({ kind, v, sharp: kind === 2 && sharp, slide: kind === 2 && slide }); sharp = slide = false; }
        if (cells.length === 1 && cells[0].kind === 0) cells = []; (part ? part.lane : base)[w] = cells;
    } return out;
}
let songs = []; export const setSongs = t => { songs = readSongs(t); }; const songFor = id => songs.find(s => s.id === id) || songs[Number(hashStr(id) % BigInt(songs.length))];

const newVoice = () => ({ ph: new Float64Array(7), f: 220, ft: 220, t: 9, rt: 9, left: 0, e: 0, vel: 1, lfo: 0, n: 0, on: false, lo: new Float64Array(4), fo: new Float64Array(6) }), newHit = () => ({ t: 9, ph: 0, ph2: 0, a: 0, x: 0, y: 0, z: 0, vel: 0, p: 1, k: 0 });
const hit = (h, vel, pitch = 1) => { h.t = 0; h.ph = h.ph2 = 0; h.a = 1; h.x = h.y = h.z = 1; h.vel = vel; h.p = pitch; }, loud = c => c.v === 100 ? 1.15 : c.v === 60 ? 0.38 : 0.92;
const filter = (fc, res) => { const x = PI * Math.min(fc, 17000) * DT, g = x * (1 + x * x * (0.3333 + x * x * 0.1333)), k = 2 - 1.96 * res, a1 = 1 / (1 + g * (g + k)), a2 = g * a1; return [a1, a2, g * a2, k]; };
const VOW = [[780, 1180, 2750], [430, 1750, 2600], [310, 2250, 3000], [470, 850, 2750], [340, 720, 2600]], WOB = [1, 2, 1.5, 3], HM = [1, 1.4471, 1.9265, 2.6637, 3.41], RM = [1, 1.414, 2.31], buf = [new Float64Array(BLK), new Float64Array(BLK)], LN = [1693, 2309, 2903, 3701], AP = [283, 379];

class Band {
    constructor() { this.del = new Float32Array(65536); this.rev = new Float32Array(16384); this.ap = [new Float32Array(512), new Float32Array(512)]; this.dry = [0, 1].map(() => new Float64Array(BLK)); this.ec = [0, 1].map(() => new Float64Array(BLK)); this.rm = [0, 1].map(() => new Float64Array(BLK)); this.beat = 0; this.bpm = 120; this.gain = this.goal = 0; this.slope = 1; this.song = null; this.dp = this.rp = this.apAt = 0; this.hatHold = 0; this.nl = [0, 0, 0]; this.tl = [0, 0]; this.chordHz = new Float64Array(8); }
    noise() { let n = this.ns; n ^= n << 13; n ^= n >>> 17; n ^= n << 5; this.ns = n; return n * 4.656612e-10; }
    seek(b) { this.beat = b; this.last = floor(b * 4 + 1e-6); }
    hz(d, oct, sharp = false) { d -= 1; const o = floor(d / 7); return 440 * exp2((this.song.root - 69 + 12 * (oct + o) + kScale[this.song.scale][d - o * 7] + (sharp ? 1 : 0)) / 12); }
    start(s, bpm, at) {
        this.song = s; this.bpm = bpm; this.beat = at; this.last = floor(at * 4 + 1e-6) - 1; this.ns = 0x12345678 ^ Number(hashStr(s.id) & 0xFFFFFFFFn) | 0; this.bass = newVoice(); this.lead = newVoice(); this.alt = newVoice(); this.keys = [0, 1, 2, 3].map(newVoice); this.pad = [0, 1, 2, 3].map(newVoice); for (const h of ['kick', 'snare', 'clap', 'hat', 'opn', 'perc', 'crash', 'rise']) this[h] = newHit();
        this.del.fill(0); this.rev.fill(0); this.ap[0].fill(0); this.ap[1].fill(0); this.duck = this.duckS = 0; this.dl0 = this.dl1 = 0; this.rl = [0, 0, 0, 0]; this.keyAt = 0; this.chord = -9; this.barIn = 0;
    }
    play(v, patch, f, sec, vel, slide) {
        if (patch < 0) return; const p = kPatch[patch], live = v.on && v.rt <= 0; v.ft = f; if (slide && v.on) { v.left = sec; v.rt = 0; v.vel = vel; return; }
        if (!(p.glide > 0 && live)) v.f = f; if (!v.on) for (let i = 0; i < 7; ++i) v.ph[i] = p.uni > 1 ? (i * 0.381966 + 0.1) % 1 : 0; v.t = 0; v.rt = 0; v.left = sec; v.vel = vel; v.on = true; ++v.n;
    }
    step(k, heat, sec) {
        const s = this.song, i = k & 15, bar = k >> 4, barIn = this.barIn = bar & 7, q = s.parts[(bar >> 3) % s.parts.length], at = barIn * 16 + i, second = barIn >= 4, cell = (l, off = 0) => { const c = q.lane[l]; return c.length ? c[(at + off) % c.length] : REST; }, length = l => { let n = 1; while (n < 32 && cell(l, n).kind === 1) ++n; return n; }, H = this.chordHz, ch = q.chord[barIn & 3], kit = kKits[s.kit];
        if (ch !== this.chord || i === 0) {
            const changed = ch !== this.chord || barIn === 0, n = s.seven ? 4 : 3, lo = 440 * exp2((s.root - 69 - 14 - (s.root > 68 ? 5 : 0)) / 12); this.chord = ch; const c = []; for (let j = 0; j < n; ++j) { let f = this.hz(ch + j * 2, -2); while (f < lo) f *= 2; while (f >= lo * 2) f *= 0.5; c.push(f); } c.sort((a, b) => a - b); for (let j = 0; j < 8; ++j) H[j] = j < n ? c[j] : H[j - n] * 2;
            if (s.pad >= 0 && (changed || !this.pad[0].on)) for (let j = 0; j < n; ++j) this.play(this.pad[j], s.pad, H[j], sec * 16.5, 0.8, this.pad[j].on);
        }
        const fill = barIn === 7 && i >= 8, cut = fill && s.fill === 2 && i >= 12, drumsOn = q.lane[LK].length > 0 || q.lane[LS].length > 0; let c = cell(LK), kick = c.kind === 2 && !(fill && s.fill === 0) && !cut; if (fill && s.fill === 3 && (i === 8 || i === 10 || i >= 12)) kick = true; if (kick) { hit(this.kick, 1); this.duck = 1; }
        if ((c = cell(LS)).kind === 2 && !cut) hit(this.snare, loud(c)); if ((c = cell(LT)).kind === 2 && !cut) hit(this.clap, loud(c));
        if (fill && drumsOn) { if (s.fill === 0) hit(this.snare, 0.35 + 0.09 * (i - 8)); if (s.fill === 1 && (i === 8 || i === 10 || i >= 12)) { hit(this.perc, 1.2, 1.5 - 0.1 * (i - 8)); this.perc.k = 2; } if (s.fill === 2 && i === 12) hit(this.snare, 1.2); if (s.fill === 3 && (i & 3) === 2) hit(this.snare, 0.9); } else if (barIn === 3 && i >= 14 && heat >= 2 && drumsOn) hit(this.snare, 0.4 + 0.2 * (i - 14));
        if ((c = cell(LH)).kind === 2 && !cut) { hit(this.hat, loud(c) * ((i & 3) === 0 ? 0.8 : (i & 3) === 2 ? 1 : 0.6)); this.opn.t = Math.max(this.opn.t, 5); } else if (heat >= 5 && !cut) hit(this.hat, 0.32);
        if (heat >= 1 && (c = cell(LO)).kind === 2 && !cut) hit(this.opn, loud(c)); if (heat >= 1 && !fill && (c = cell(LP)).kind === 2) { hit(this.perc, 0.8, c.v < 10 ? exp2((c.v - 5) / 6) : 1); this.perc.k = kit.perc; }
        if (at === 0 && k > 0) hit(this.crash, 1); if (at === 96 && heat >= 1) { hit(this.rise, 1); this.rise.p = sec * 32; }
        if ((c = cell(LB)).kind === 2 && !cut) { let f = this.hz(ch + (c.v < 20 ? c.v : 1) - 1, -3, c.sharp); while (f < 53) f *= 2; this.play(this.bass, s.bass, f, sec * (length(LB) - 0.14), 1, c.slide); }
        if ((c = cell(LA)).kind === 2 && s.keys >= 0) { const len = sec * (length(LA) - 0.2), ex = kPatch[s.keys].extra; if (ex & CHIP) this.play(this.keys[0], s.keys, H[0], len, 1, false); else if (c.v >= 60) { for (let n = 0; n < (ex & FIFTH ? 1 : s.seven ? 4 : 3); ++n) { let f = H[n]; if (ex & FIFTH) { f = this.hz(ch, -2); if (f < 110) f *= 2; } this.play(this.keys[n], s.keys, f, len, c.v === 100 ? 1.1 : 0.9, false); } } else this.play(this.keys[this.keyAt++ & 3], s.keys, H[c.v - 1 & 7] * 2, sec * 1.6, 1.05, false); }
        c = cell(LL); if (c.kind === 2) { const n = length(LL); this.play(this.lead, s.lead, this.hz(c.v, 0, c.sharp), sec * (n - (n > 1 ? 0.15 : 0.22)), (i & 3) === 0 ? 1 : 0.88, c.slide); if (second && !q.lane[LM].length && heat >= 1) { let d = c.v + 2; for (let g = 0; g < 3; ++g) { const o = ((d - ch) % 7 + 7) % 7; if (o === 0 || o === 2 || o === 4) break; ++d; } this.play(this.alt, s.alt, this.hz(d, 0), sec * (n - 0.2), 0.62, c.slide); } }
        if ((c = cell(LM)).kind === 2) this.play(this.alt, s.alt, this.hz(c.v, 0, c.sharp), sec * (length(LM) - 0.2), q.lane[LL].length ? 0.8 : 1.12, c.slide);
    }
    voice(v, patch, key, level, pan, dk, bright) {
        if (!v.on || patch < 0) return; const p = kPatch[patch], ex = p.extra, A = buf[0], B = buf[1]; v.t += BT; if (v.left > 0) v.left -= BT; else v.rt += BT; v.lfo += BT * 5.4; if (v.lfo >= 1) v.lfo -= 1; v.f += (v.ft - v.f) * (1 - exp(-BT / (p.glide > 0 ? p.glide : 0.03)));
        const e = (v.t < p.a ? v.t / p.a : p.s + (1 - p.s) * exp(-(v.t - p.a) * p.d)) * (v.rt > 0 ? exp(-v.rt * p.r) : 1) * v.vel, e0 = v.e; v.e = e; if (v.rt > 0 && e < 2e-4 || p.s === 0 && v.t > 0.05 && e < 2e-4) { v.on = false; return; }
        let f = v.f * key * (1 + p.vib * 0.0085 * sin1(v.lfo) * sat((v.t - 0.16) * 4)); if (p.bend !== 0) f *= exp2(p.bend / 12 * exp(-v.t * 80)); if (ex & CHIP) f = this.chordHz[floor(v.t * 50) % (this.song.seven ? 4 : 3)] * key * 2;
        A.fill(0); const uni = p.uni, wide = uni >= 3, inc0 = Math.min(0.45, f * DT), fifth = ex & FIFTH; if (wide) B.fill(0);
        switch (p.w) {
            case 0: { const I = p.fmI * (p.fmD > 0 ? exp(-v.t * p.fmD) : 1); for (let u = 0; u < uni; ++u) { let ph = v.ph[u], q = v.ph[u + 3]; const inc = inc0 * (1 + p.det * u), iq = inc * p.fmR; for (let i = 0; i < BLK; ++i) { ph += inc; if (ph >= 1) ph -= 1; q += iq; if (q >= 1) q -= floor(q); A[i] += sin1(ph + I * sin1(q)); } v.ph[u] = ph; v.ph[u + 3] = q; } if (ex & BREATH) for (let i = 0; i < BLK; ++i) { this.nl[2] += (this.noise() - this.nl[2]) * 0.4; A[i] += this.nl[2] * 0.10; } break; }
            case 1: { let ph = v.ph[0]; for (let i = 0; i < BLK; ++i) { ph += inc0; if (ph >= 1) ph -= 1; const x = 4 * abs(ph - 0.5) - 1; A[i] = floor(x * 7.5 + 0.5) / 7.5 * 0.75 + x * 0.25; } v.ph[0] = ph; break; }
            case 2: for (let u = 0; u < uni; ++u) { let ph = v.ph[u]; const inc = inc0 * (1 + p.det * (uni > 1 ? 2 * u / (uni - 1) - 1 : 0)) * (fifth && u ? 1.4983 : 1), o = wide && u & 1 ? B : A; for (let i = 0; i < BLK; ++i) { ph += inc; if (ph >= 1) ph -= 1; o[i] += 2 * ph - 1 - blep(ph, inc); } v.ph[u] = ph; } break;
            case 3: for (let u = 0; u < uni; ++u) { let ph = v.ph[u]; const inc = inc0 * (1 + p.det * (uni > 1 ? 2 * u / (uni - 1) - 1 : 0)) * (uni > 2 && u === 0 ? 0.5 : 1), w = p.duty + p.pwm * sin1(v.lfo * 0.5 + u * 0.3 + v.t * 0.4) * 0.5, o = wide && u & 1 ? B : A, dc = 1 - 2 * w; for (let i = 0; i < BLK; ++i) { ph += inc; if (ph >= 1) ph -= 1; let q = ph + 1 - w; if (q >= 1) q -= 1; o[i] += (ph < w ? 1 : -1) + blep(ph, inc) - blep(q, inc) + dc; } v.ph[u] = ph; } break;
            case 4: { let ph = v.ph[0]; const r = 1.35 + 2.6 * exp(-v.t * 5) + 0.25 * sin1(v.lfo * 0.5); for (let i = 0; i < BLK; ++i) { ph += inc0; if (ph >= 1) ph -= 1; let s = ph * r; s -= floor(s); A[i] = (2 * s - 1 - blep(s, inc0 * r)) * (1 - ph * ph * ph) * 1.2; } v.ph[0] = ph; break; }
            default: { let ph = v.ph[0]; const c = exp(-v.t * 26); for (let i = 0; i < BLK; ++i) { ph += inc0; if (ph >= 1) ph -= 1; A[i] = sin1(ph) + 0.5 * sin1(ph * 2) + (0.18 + 0.5 * c) * sin1(ph * 3) + 0.12 * sin1(ph * 4); } v.ph[0] = ph; }
        }
        if (p.sub > 0) { let ph = v.ph[6]; for (let i = 0; i < BLK; ++i) { ph += inc0; if (ph >= 1) ph -= 1; const x = sin1(ph) * p.sub * 1.5; A[i] += x; if (wide) B[i] += x; } v.ph[6] = ph; }
        const norm = 1 / Math.sqrt(wide ? uni + 1 >> 1 : uni);
        if (ex & VOWEL) { const a = VOW[v.n % 5], b = VOW[(v.n * 2 + 3) % 5], m = sat(v.t * 5), S = v.fo, amt = [1, 0.6, 0.35], q = [0, 1, 2].map(k => filter(mix(a[k], b[k], m), 0.90)); for (let i = 0; i < BLK; ++i) { const x = A[i]; let y = x * 0.03; for (let k = 0; k < 3; ++k) { const F = q[k], j = k * 2, v3 = x - S[j + 1], v1 = F[0] * S[j] + F[1] * v3, v2 = S[j + 1] + F[1] * S[j] + F[2] * v3; S[j] = 2 * v1 - S[j]; S[j + 1] = 2 * v2 - S[j + 1]; y += v1 * F[3] * amt[k]; } A[i] = y * 1.5; } }
        if (p.cut > 0) { let c = p.cut + p.env * exp(-v.t * p.dec) * v.vel; if (ex & WOBBLE) { const w = this.beat * this.song.wob * 0.5 * WOB[floor(this.beat / 2) & 3] % 1; c = p.cut + p.env * Math.pow(Math.max(0, 0.5 - 0.5 * sin1(w + 0.25)), 1.4); }
            const F = filter(c * bright, p.res), a1 = F[0], a2 = F[1], a3 = F[2], S = v.lo; for (let s = 0; s < (wide ? 2 : 1); ++s) { const o = s ? B : A; let a = S[s * 2], b = S[s * 2 + 1]; for (let i = 0; i < BLK; ++i) { const v3 = o[i] - b, v1 = a1 * a + a2 * v3, v2 = b + a2 * a + a3 * v3; a = 2 * v1 - a; b = 2 * v2 - b; o[i] = v2; } S[s * 2] = a; S[s * 2 + 1] = b; } }
        const g = level * p.gain * norm, de = (e - e0) / BLK, gl = g * (1 - Math.max(0, pan)), gr = g * (1 + Math.min(0, pan)), dr = p.drive, un = dr > 1 ? 1 / (0.45 + 0.55 * Math.sqrt(dr)) : 1, pe = p.echo, pr = p.room, k = dk > 0 ? 1 - dk * (this.duckS + (this.duck - this.duckS) * 0.5) : 1, d0 = this.dry[0], d1 = this.dry[1], c0 = this.ec[0], c1 = this.ec[1], r0 = this.rm[0], r1 = this.rm[1];
        for (let i = 0; i < BLK; ++i) { let a = A[i], b = a; if (wide) { const m = (a + B[i]) * 0.5, d = (a - B[i]) * 0.42; a = m + d; b = m - d; } if (dr > 1) { a = limit(a * dr) * un; b = wide ? limit(b * dr) * un : a; } const am = (e0 + de * i) * k; a *= am * gl; b *= am * gr; d0[i] += a; d1[i] += b; c0[i] += a * pe; c1[i] += b * pe; r0[i] += a * pr; r1[i] += b * pr; }
    }
    metal(h, dec, lev, pl, pr, tone, k) {
        const L = this.dry[0], R = this.dry[1], c = exp(-dec * DT); for (let i = 0; i < BLK; ++i) { let n = this.noise(); if (k.hHold > 1) { if ((h.ph2 += 1) >= k.hHold) { h.ph2 = 0; this.hatHold = n; } n = this.hatHold; } h.ph += 540 * tone * DT; if (h.ph >= 1024) h.ph -= 1024; let m = 0; if (k.metal > 0) for (let j = 0; j < 5; ++j) { const q = h.ph * HM[j]; m += q - floor(q) < 0.5 ? 1 : -1; } let x = n * (1 - k.metal * 0.5) + m * k.metal * 0.22;
            const hp = x - h.y; h.y += hp * 0.72; const hq = hp - h.z; h.z += hq * 0.6; h.a *= c; x = hq * h.a * lev * h.vel * sat((h.t + i * DT) * 1500); L[i] += x * pl; R[i] += x * pr; } h.t += BT;
    }
    band(h, F, x) { const v3 = x - h.y, v1 = F[0] * h.x + F[1] * v3, v2 = h.y + F[1] * h.x + F[2] * v3; h.x = 2 * v1 - h.x; h.y = 2 * v2 - h.y; return v1 * F[3]; }
    drums() {
        const s = this.song, k = kKits[s.kit], rm = s.room, bit = s.kit === 0, L = this.dry[0], R = this.dry[1], r0 = this.rm[0], r1 = this.rm[1]; let h = this.kick;
        if (h.t < 1.2) { const c1 = exp(-k.kd1 * DT), c2 = exp(-k.kd2 * DT), ca = exp(-k.kAmp * DT), un = 1 / (0.5 + 0.5 * Math.sqrt(k.kDrive)); for (let i = 0; i < BLK; ++i) { h.ph += (k.kf + k.k1 * h.x + k.k2 * h.y) * DT; h.x *= c1; h.y *= c2; h.a *= ca; let q = sin1(h.ph); if (bit) q = floor(q * 6 + 0.5) / 6 * 0.5 + q * 0.5; const x = limit(q * h.a * k.kDrive) * un * k.kLev * h.vel * sat((h.t + i * DT) * 2500); L[i] += x; R[i] += x; } h.t += BT; }
        h = this.snare; if (h.t < 0.9) { const ct = exp(-k.sToneD * DT), cn = exp(-k.sNoiseD * DT), nl = this.nl; for (let i = 0; i < BLK; ++i) { let n = this.noise(); if (bit) { if ((h.ph2 += 1) >= 3) { h.ph2 = 0; nl[0] = n; } n = nl[0]; } else { nl[0] += (n - nl[0]) * 0.25; n -= nl[0] * 0.7; nl[1] += (n - nl[1]) * (1 - k.sLp); n = nl[1]; } h.ph += k.sf * (1 + 0.9 * h.x * h.x * h.x) * DT; h.x *= ct; h.y *= cn; if (h.t + i * DT > k.sGate) h.y *= 0.996; const x = (limit((sin1(h.ph) + 0.6 * sin1(h.ph * 1.78)) * h.x * k.sTone * 1.6) + n * h.y * k.sNoise) * h.vel * 0.60; L[i] += x; R[i] += x; r0[i] += x * (0.30 + rm); r1[i] += x * (0.30 + rm); } h.t += BT; }
        h = this.clap; if (h.t < 0.6) { const F = filter(1450, 0.55); if (h.t === 0) h.x = h.y = 0; for (let i = 0; i < BLK; ++i) { const t = h.t + i * DT, en = t < 0.030 ? exp(-(t % 0.010) * 330) : exp(-(t - 0.030) * 21), x = this.band(h, F, this.noise()) * en * k.clap * h.vel * 1.35; L[i] += x * 0.95; R[i] += x; r0[i] += x * (0.32 + rm); r1[i] += x * (0.36 + rm); } h.t += BT; }
        h = this.hat; if (h.t < 0.4) { if (h.t === 0) h.y = h.z = 0; this.metal(h, k.hd, k.hLev, 0.8, 1, 1, k); } h = this.opn; if (h.t < 0.8) { if (h.t === 0) h.y = h.z = 0; this.metal(h, k.od, k.hLev * 0.85, 1, 0.8, 1.08, k); } h = this.crash; if (h.t < 2.5) { if (h.t === 0) h.y = h.z = 0; this.metal(h, 2.4, 0.26, 1, 0.9, 0.77, k); }
        h = this.perc; if (h.t < 0.7) { const e1 = this.ec[1]; for (let i = 0; i < BLK; ++i) { const t = h.t + i * DT; let x = 0; switch (h.k) {
            case 0: h.ph += (520 + 700 * exp(-t * 60)) * h.p * DT; x = (h.ph - floor(h.ph) < 0.5 ? 0.5 : -0.5) * exp(-t * 26); break; case 1: h.ph += 562 * h.p * DT; h.ph2 += 845 * h.p * DT; x = ((h.ph - floor(h.ph) < 0.5 ? 1 : -1) + (h.ph2 - floor(h.ph2) < 0.5 ? 1 : -1)) * 0.26 * (0.7 * exp(-t * 60) + 0.3 * exp(-t * 13)); break;
            case 2: h.ph += (112 + 90 * exp(-t * 26)) * h.p * DT; x = (sin1(h.ph) + this.noise() * 0.12 * exp(-t * 40)) * exp(-t * 9); break; case 3: h.ph += 1720 * h.p * DT; x = (sin1(h.ph) + 0.6 * sin1(h.ph * 0.53)) * exp(-t * 90) * 0.9; break;
            case 4: { h.ph += 610 * h.p * DT; let m = 0; for (let j = 0; j < 3; ++j) m += sin1(h.ph * RM[j] + 0.6 * sin1(h.ph * 2.77)); x = m * 0.26 * exp(-t * 15); break; } case 5: h.ph += (240 + 190 * exp(-t * 48)) * h.p * DT; x = (sin1(h.ph) + 0.35 * sin1(h.ph * 2.2) * exp(-t * 50)) * exp(-t * 15) + this.noise() * exp(-t * 160) * 0.25; break;
            default: h.y += (this.noise() - h.y) * 0.5; x = (this.noise() - h.y) * sat(t * 130) * exp(-t * 34) * 0.55; } x *= h.vel * 0.40; L[i] += x; R[i] += x * 0.75; r0[i] += x * 0.3; r1[i] += x * 0.4; e1[i] += x * 0.12; } h.t += BT; }
        h = this.rise; if (h.t < h.p && h.vel) { const q = h.t / h.p, F = filter(500 * exp2(q * 3.6), 0.55); if (h.t === 0) h.x = h.y = 0; for (let i = 0; i < BLK; ++i) { const x = this.band(h, F, this.noise()) * q * q * 0.34; L[i] += x * (1 - 0.4 * q); R[i] += x * (0.6 + 0.4 * q); r0[i] += x * 0.4; } h.t += BT; }
    }
    render(L, R, key, rate, heat, drop) {
        for (const a of [this.dry, this.ec, this.rm]) { a[0].fill(0); a[1].fill(0); } const s = this.song; this.beat += this.bpm / 60 * rate * BT; const p16 = this.beat * 4 + 1e-9, k = floor(p16), late = k & 1 ? s.swing : 0, sec = 15 / this.bpm / Math.max(0.3, rate); if (k > this.last && p16 - k >= late) { this.last = k; if (k >= 0 && !drop) this.step(k, heat, sec); }
        this.duckS += (this.duck - this.duckS) * 0.35; this.duck *= exp(-BT * (this.bpm / 60) * 3.4); const dk = s.duck, br = 1 + 0.05 * heat; this.drums();
        this.voice(this.bass, s.bass, key, 0.66, 0, dk, br); if (s.pad >= 0) for (let i = 0; i < 4; ++i) this.voice(this.pad[i], s.pad, key, 0.30, i & 1 ? 0.35 : -0.35, dk, br); for (let i = 0; i < 4; ++i) this.voice(this.keys[i], s.keys, key, 0.46, (i - 1.5) * 0.32, dk * 0.85, br); this.voice(this.lead, s.lead, key, 0.70 * s.tune, 0, dk * 0.35, br); this.voice(this.alt, s.alt, key, 0.58 * s.tune, 0.28, dk * 0.4, br);
        const dl = Math.min(32767, Math.max(1000, Math.trunc(s.echo * 15 / this.bpm * RATE))), wet = 0.35 + s.room * 1.1, fb = 0.74 + s.room * 0.26, dg = this.goal > this.gain ? Math.min(this.goal - this.gain, BT * this.slope) : Math.max(this.goal - this.gain, -BT * this.slope), ga = Math.sin(this.gain * PI * 0.5) * s.vol; this.gain += dg; const gb = Math.sin(this.gain * PI * 0.5) * s.vol, D = this.del, V = this.rev, rl = this.rl, tl = this.tl, dr0 = this.dry[0], dr1 = this.dry[1], e0 = this.ec[0], e1 = this.ec[1], r0 = this.rm[0], r1 = this.rm[1], A0 = this.ap[0], A1 = this.ap[1]; let dp = this.dp, rp = this.rp, ap = this.apAt, l0 = this.dl0, l1 = this.dl1;
        for (let i = 0; i < BLK; ++i) {
            const rd = dp - dl & 32767; l0 += (D[rd * 2] - l0) * 0.38; l1 += (D[rd * 2 + 1] - l1) * 0.38; D[dp * 2] = e0[i] + l1 * 0.40; D[dp * 2 + 1] = e1[i] * 0.4 + l0 * 0.40; dp = dp + 1 & 32767;
            let x = r0[i] + l0 * 0.18; const in0 = A0[ap - AP[0] & 511] - 0.6 * x; A0[ap] = x + 0.6 * in0; x = r1[i] + l1 * 0.18; const in1 = A1[ap - AP[1] & 511] - 0.6 * x; A1[ap] = x + 0.6 * in1; ap = ap + 1 & 511;
            const y0 = V[rp - LN[0] & 4095], y1 = V[4096 + (rp - LN[1] & 4095)], y2 = V[8192 + (rp - LN[2] & 4095)], y3 = V[12288 + (rp - LN[3] & 4095)]; rl[0] += (y0 - rl[0]) * 0.45; rl[1] += (y1 - rl[1]) * 0.45; rl[2] += (y2 - rl[2]) * 0.45; rl[3] += (y3 - rl[3]) * 0.45; const sum = (rl[0] + rl[1] + rl[2] + rl[3]) * 0.5; V[rp] = in0 * 0.5 + (rl[0] - sum) * fb; V[4096 + rp] = in1 * 0.5 + (rl[1] - sum) * fb; V[8192 + rp] = in0 * 0.5 + (rl[2] - sum) * fb; V[12288 + rp] = in1 * 0.5 + (rl[3] - sum) * fb; rp = rp + 1 & 4095;
            const a = ga + (gb - ga) * i / BLK; let l = dr0[i] + l0 * 0.6 + (y0 + y2) * wet, r = dr1[i] + l1 * 0.6 + (y1 - y3) * wet; tl[0] += (l - tl[0]) * 0.30; tl[1] += (r - tl[1]) * 0.30; l += (l - tl[0]) * 1.1; r += (r - tl[1]) * 1.1; L[i] += knee(l * 0.62) * a; R[i] += knee(r * 0.62) * a;
        } this.dp = dp; this.rp = rp; this.apAt = ap; this.dl0 = l0; this.dl1 = l1;
    }
}

const UP = [1, 1.125, 1.25, 1.5, 1.6875], ST = [1, 1.25, 1.5, 2, 2.5], BE = [1, 1.5, 2, 3, 4, 6], sfxL = new Float64Array(BLK), sfxR = new Float64Array(BLK), mL = new Float64Array(BLK), mR = new Float64Array(BLK);
export class Synth {
    constructor() { this.band = [new Band(), new Band()]; for (const b of this.band) b.start(songs[0], 108, 0); this.cur = 0; this.next = null; this.shots = []; this.ns = 0x2545F491; this.lp = [0, 0, 0, 0]; this.openNow = 1; this.mg = 0; this.brake = 1; this.graze = 0; this.oldRate = this.oldKey = 1; this.musicGain = 0.7; this.sfxGain = 0.8; this.open = 1; this.speed = 1; this.intensity = 0; this.playing = this.braking = false; this.ease = 0.0008; }
    get beat() { return this.next ? this.next.beat : this.band[this.cur].beat; } get bpm() { return this.next ? this.next.bpm : this.band[this.cur].bpm; } seek(b) { if (this.next) this.next.beat = b; else this.band[this.cur].seek(b); }
    track(level, bpm, beat, fade) { this.next = { song: songFor(level), bpm, beat, fade: Math.max(0.02, fade) }; this.playing = true; this.braking = false; this.ease = 0.0008; const o = this.band[this.cur ^ 1]; if (o.gain > 0) { o.goal = 0; o.slope = 25; } }
    trigger(k, v) { if (k === 5) v = this.graze = Math.min(this.graze + 1, 9); if (this.shots.length >= 14) this.shots.shift(); this.shots.push({ k, t: 0, v, ph: 0, ph2: 0, lp: 0 }); }
    noise() { let n = this.ns; n ^= n << 13; n ^= n >>> 17; n ^= n << 5; this.ns = n; return n * 4.656612e-10; }
    note(d) { const s = this.band[this.cur].song, o = floor(d / 7); return 440 * exp2((s.root - 69 + 12 * o + kScale[s.scale][d - o * 7]) / 12); }
    sfx() {
        this.graze = Math.max(0, this.graze - BT * 1.1); let base = this.note(0); while (base > 520) base *= 0.5; while (base < 260) base *= 2; let keep = 0;
        for (const s of this.shots) {
            const tone = f => { s.ph += f * DT; return sin1(s.ph); }, two = f => { s.ph2 += f * DT; return sin1(s.ph2); }; let end = 0.3, gz = 0; if (s.k === 5) { gz = this.note(Math.trunc(s.v)); while (gz > 1500) gz *= 0.5; }
            for (let i = 0; i < BLK; ++i) { const t = s.t; let o = 0, pan = 0, at = 700; s.t += DT; switch (s.k) {
                case 0: { const f = base * 0.5 * UP[Math.trunc(s.v) % 5]; o = (tone(f) + 0.18 * two(f * 2)) * exp(-t * 17) * 0.11; at = 90; break; } case 1: { const f = base * (t < 0.07 ? 0.5 : 0.75); o = (tone(f) + 0.2 * two(f * 2)) * exp(-t * 9) * 0.15; at = 110; end = 0.5; break; } case 2: { const f = base * (t < 0.07 ? 0.75 : 0.5); o = (tone(f) + 0.15 * two(f * 2)) * exp(-t * 11) * 0.13; at = 110; end = 0.4; break; }
                case 3: { s.lp += (this.noise() - s.lp) * sat(0.01 + t * 0.5); o = s.lp * exp(-abs(t - 0.16) * 14) * 0.34 + tone(base * 0.25 * (1 + 0.5 * exp(-t * 20))) * exp(-t * 5) * 0.34; at = 200; end = 0.8; break; } case 4: { const k = Math.min(4, Math.trunc(t / 0.07)), f = base * ST[k]; o = (tone(f) + 0.35 * two(f * 2)) * exp(-(t - k * 0.07) * 7) * 0.22; pan = k & 1 ? 0.3 : -0.3; end = 1; break; }
                case 5: o = (tone(gz) + 0.25 * two(gz * 2)) * exp(-t * 24) * 0.13; at = 400; end = 0.25; break; case 6: { const f = 200 + 900 * exp(-t * 24); s.lp += (this.noise() - s.lp) * 0.3; o = tone(f) * exp(-t * 16) * 0.34 + s.lp * exp(-t * 34) * 0.22; end = 0.35; break; } case 7: o = tone(base) * exp(-t * 30) * 0.07; at = 200; end = 0.14; break; case 8: o = (tone(base) + 0.3 * two(base * 1.5)) * exp(-t * 20) * 0.13; at = 300; end = 0.25; break;
                case 9: { const f = 30 + 210 * exp(-t * 6); s.lp += (this.noise() - s.lp) * (0.02 + 0.4 * exp(-t * 9)); o = soft(tone(f) * 1.6) * exp(-t * 3) * 0.66 + s.lp * exp(-t * 4.5) * 0.7; end = 1.6; break; } case 10: { const k = Math.min(5, Math.trunc(t / 0.09)), f = base * BE[k]; o = (tone(f) + 0.3 * two(f * 2)) * exp(-(t - k * 0.09) * 5) * 0.17; pan = 0.5 * Math.sin(k * 2); end = 1.5; break; }
                default: { const f = s.v > 0 ? 620 * exp(-t * 5) + 70 : 90 + 420 * sat(t * 4); o = tone(f) * exp(-t * 7) * 0.22; at = 200; end = 0.5; } } o *= sat((end - t) * 40) * sat(t * at); sfxL[i] += o * (1 - pan); sfxR[i] += o * (1 + pan); }
            if (s.t <= end) this.shots[keep++] = s;
        } this.shots.length = keep;
    }
    render(out, frames) {
        for (let at = 0; at + BLK <= frames; at += BLK) {
            mL.fill(0); mR.fill(0); sfxL.fill(0); sfxR.fill(0); const want = this.playing ? this.musicGain : 0, quiet = want <= 0.001 && this.mg < 0.0015, rate = () => this.speed * this.brake, key = () => this.braking || this.brake < 0.97 ? 0.25 + 0.75 * this.brake : 0.55 + 0.45 * Math.min(1.2, this.speed); let n = this.next;
            if (n && (quiet || this.band[this.cur ^ 1].gain <= 0.001)) { this.oldRate = rate(); this.oldKey = key(); this.brake = 1; const a = this.band[this.cur], b = this.band[this.cur ^ 1]; a.goal = 0; a.slope = 1.4 / n.fade; b.start(n.song, n.bpm, n.beat); b.gain = 0; b.goal = 1; b.slope = 1 / n.fade; this.cur ^= 1; this.next = n = null; }
            if (!quiet) { if (!n) this.brake += ((this.braking ? 0 : 1) - this.brake) * (this.braking ? 0.0019 : 0.06); this.band[this.cur].render(mL, mR, key(), rate(), this.intensity, this.braking && this.brake < 0.3); const o = this.band[this.cur ^ 1]; if (o.gain > 0.0005) o.render(mL, mR, this.oldKey, Math.max(0.02, this.oldRate), 2, this.oldRate < 0.3); }
            if (this.shots.length || this.graze > 0) this.sfx(); const q = this.lp, mg = 1.15;
            for (let i = 0; i < BLK; ++i) { this.openNow += (this.open - this.openNow) * 0.00012; this.mg += (want - this.mg) * this.ease; let l = mL[i], r = mR[i]; const w0 = this.openNow; if (w0 < 0.985) { const f = Math.min(0.95, 2 * Math.sin(PI * Math.min(140 * exp2(w0 * 7.1), 9000) * DT)), w = sat((w0 - 0.9) * 10); q[0] += (l - q[0]) * f; q[1] += (r - q[1]) * f; q[2] += (q[0] - q[2]) * f; q[3] += (q[1] - q[3]) * f; l = mix(q[2], l, w); r = mix(q[3], r, w); } else { q[0] = q[2] = l; q[1] = q[3] = r; }
                out[(at + i) * 2] = knee(l * this.mg * mg + sfxL[i] * this.sfxGain); out[(at + i) * 2 + 1] = knee(r * this.mg * mg + sfxR[i] * this.sfxGain); }
        }
    }
}
