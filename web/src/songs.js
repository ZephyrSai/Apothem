// Apothem for the browser - reads songs.inc and says what the song is doing at any beat, so the picture and the sound follow the same notes.
import { hashStr } from './core.js';
export const kScaleNames = ['minor', 'major', 'dorian', 'phrygian', 'harmonic', 'arabic'], LANES = 'KSTHOPBALMD', LK = 0, LS = 1, LT = 2, LH = 3, LO = 4, LP = 5, LB = 6, LA = 7, LL = 8, LM = 9, REST = { kind: 0, v: 0, sharp: false, slide: false };
const same = v => v;
export function readSongs(text, patch = same, kit = same) {
    const out = []; let base = LANES.split('').map(() => []), part = null, s = null;
    for (const l of text.split('\n')) {
        if (!l || l[0] === '#') continue;
        if (l[0] === '=') {
            const w = l.slice(2).split(' '); s = { id: w[0], root: 69, scale: 0, kit: kit('bit'), bass: patch('tri'), lead: patch('p25'), alt: patch('p25'), keys: patch('chip'), pad: patch('off'), echo: 3, wob: 2, fill: 0, swing: 0, duck: 0.4, room: 0.15, vol: 1, tune: 1, seven: false, parts: [] }; out.push(s); part = null; base = base.map(() => []);
            for (const x of w.slice(1)) { const q = x.indexOf('='); if (q < 0) continue; const k = x.slice(0, q), v = x.slice(q + 1), f = parseFloat(v) || 0; if (['swing', 'duck', 'room', 'vol', 'tune', 'root', 'echo', 'wob'].includes(k)) s[k] = f; else if (k === 'seven') s.seven = f > 0; else if (k === 'scale') s.scale = Math.max(0, kScaleNames.indexOf(v)); else if (k === 'kit') s.kit = kit(v); else if (['bass', 'lead', 'alt', 'keys', 'pad'].includes(k)) s[k] = patch(v); }
            s.fill = Number(hashStr(s.id) >> 7n & 3n); continue;
        }
        if (!s) continue; if (l[0] === '[') { part = { chord: [1, 1, 1, 1], lane: base.slice() }; let n = 0; for (const c of l) if (c >= '1' && c <= '7' && n < 4) part.chord[n++] = +c; s.parts.push(part); continue; }
        const w = LANES.indexOf(l[0]); if (w < 0 || l.length < 3) continue; let cells = [], sharp = false, slide = false;
        for (let i = 2; i < l.length; ++i) { const c = l[i]; if (c === ' ' || c === '|') continue; if (c === '#') { sharp = true; continue; } if (c === '/') { slide = true; continue; } let kind = 2, v = 0; if (c === '-') kind = 1; else if (c === '.') kind = 0; else v = c >= '1' && c <= '9' ? +c : c >= 'a' && c <= 'e' ? c.charCodeAt(0) - 87 : c >= 'P' && c <= 'V' ? c.charCodeAt(0) - 86 : c === 'X' ? 100 : c === 'o' ? 60 : 80; cells.push({ kind, v, sharp: kind === 2 && sharp, slide: kind === 2 && slide }); sharp = slide = false; }
        if (cells.length === 1 && cells[0].kind === 0) cells = []; (part ? part.lane : base)[w] = cells;
    } return out;
}
export const songFor = (songs, id) => songs.find(s => s.id === id) || songs[Number(hashStr(id) % BigInt(songs.length))];

// A cue says "from this beat, play this part". Every evolution of a level is a cue, so the song changes at the same instant as the picture.
export const FIRST = [{ beat: 0, part: 0, lv: 0 }], cueAt = (cues, step) => { let c = cues[0]; for (const q of cues) if (step >= q.beat * 4) c = q; return c; };
export function kickCell(s, q, barIn, i) { const c = q.lane[LK], x = c.length ? c[(barIn * 16 + i) % c.length] : REST, fill = barIn === 7 && i >= 8; if (fill && s.fill === 3 && (i === 8 || i === 10 || i >= 12)) return true; return x.kind === 2 && !(fill && (s.fill === 0 || s.fill === 2 && i >= 12)); }

export const levelOf = (cues, beat) => cueAt(cues, Math.floor(beat * 4 + 1e-6)).lv;

export class Pulse {
    constructor() { this.kick = this.snare = this.lead = this.bass = 0; this.note = 0; this.part = 0; this.hitK = this.hitS = this.hitL = this.hitB = -99; this.step = null; }
    read(song, beat, cues) {
        const at = beat * 4 + 1e-6, k = Math.floor(at); if (this.step === null || k < this.step || k > this.step + 32 || song !== this.song || cues !== this.cues) { this.hitK = this.hitS = this.hitL = this.hitB = -99; this.step = k - 17; this.song = song; this.cues = cues; }
        while (this.step < k) {
            const j = ++this.step, c = cueAt(cues, j), r = j - c.beat * 4; if (r < 0 || !song.parts.length) continue; const bar = r >> 4, i = r & 15, q = song.parts[(c.part + (bar >> 3)) % song.parts.length], n = (bar & 7) * 16 + i, cell = l => { const x = q.lane[l]; return x.length ? x[n % x.length] : REST; };
            this.part = c.part; if (kickCell(song, q, bar & 7, i)) this.hitK = j; if (cell(LS).kind === 2 && cell(LS).v !== 60 || cell(LT).kind === 2) this.hitS = j; if (cell(LB).kind === 2) this.hitB = j; const l = cell(LL).kind === 2 ? cell(LL) : cell(LM); if (l.kind === 2) { this.hitL = j; this.note = l.v; }
        }
        const env = (h, d) => h < -90 ? 0 : Math.exp(-(at - h) * d); this.kick = env(this.hitK, 1.05); this.snare = env(this.hitS, 0.95); this.lead = env(this.hitL, 0.62); this.bass = env(this.hitB, 0.8);
    }
}
