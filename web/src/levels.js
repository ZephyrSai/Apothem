// Apothem for the browser - the original levels. Mirrors src/levels.cpp.
import { PI, TAU, f32, SPEED, clamp, sat, mix, rad, wrapPi, mod, lround, approach, Sfx } from './core.js';
import { noDirector, newWall } from './sim.js';
const Slant = 1, Layers = 2, Blinks = 4, Swirl = 8, Breathe = 16, Dark = 32, Shifts = 64, Mixed = 128, Daily = 256, Tunnel = 512; export const Mod = { Slant, Layers, Blinks, Swirl, Breathe, Dark, Shifts, Mixed, Daily };
const Keyhole = 1, Wide = 2, Stairs = 4, Halves = 8, Slats = 16, Canal = 32, Twin = 64, Helix = 128, Lattice = 256, Zipper = 512, Echo = 1024, Syncopate = 2048, Gates = 4096, Drumroll = 8192, Crescent = 16384;
export const stageNames = ['f/16', 'f/11', 'f/8', 'f/5.6', 'f/4', 'f/2.8', 'f/2', 'f/1.4'], stageAt = [0, 10, 20, 30, 45, 60, 90, 120], clearStage = 5;
const many = Wide | Keyhole | Stairs | Halves | Slats | Canal | Twin | Crescent | Zipper | Echo | Syncopate | Drumroll;
const L = (id, name, line, bpm, vel, mods, sides, spin, deep, mid, wall, accent, drift, patterns) => ({ id, name, line, bpm, vel, mods, sides, spin, pal: { deep, mid, wall, accent, drift }, patterns });
export const kLevels = [
    L('aperture', 'APERTURE', 'The iris opens. Learn to move on the beat.', 108, 400, 0, [6, 6, 6, 6, 6, 6], 34, 0x0A1022, 0x1C3160, 0xFFB454, 0x7FE3FF, 0.02, Wide | Halves | Twin | Stairs | Crescent),
    L('prism', 'PRISM', 'The room keeps changing shape.', 120, 430, Shifts, [4, 6, 5, 3, 6, 5], 46, 0x140A20, 0x3D1C63, 0xFF5E8A, 0xFFE66D, 0.10, Wide | Halves | Slats | Stairs | Keyhole | Zipper),
    L('caustic', 'CAUSTIC', 'Bent light. Ride the curve.', 116, 420, Slant, [6, 6, 6, 6, 6, 6], 40, 0x031A1E, 0x0C545A, 0x5CF2C8, 0xFFF3C4, 0.03, Helix | Crescent | Canal | Twin | Stairs),
    L('parallax', 'PARALLAX', 'Near and far arrive together.', 126, 440, Layers, [6, 6, 6, 6, 6, 6], 52, 0x17100D, 0x55301F, 0xFF7A3C, 0x9AD1FF, 0.03, Twin | Echo | Keyhole | Lattice | Halves),
    L('shutter', 'SHUTTER', 'Jump to the far side.', 122, 430, Blinks, [6, 6, 6, 6, 6, 6], 38, 0x0D0E13, 0x30333F, 0xF1EFEA, 0xFF4438, 0, Gates | Keyhole | Twin | Halves | Echo),
    L('gyre', 'GYRE', 'Everything arrives turning.', 130, 450, Swirl | Shifts, [5, 7, 5, 6, 7, 5], 60, 0x071331, 0x1D42A6, 0x8FB8FF, 0xFFD166, 0.04, Stairs | Zipper | Syncopate | Keyhole | Crescent),
    L('halation', 'HALATION', 'The walls are breathing.', 136, 460, Breathe, [8, 8, 8, 8, 8, 8], 56, 0x1D0711, 0x731536, 0xFF8FA3, 0xFFF1C9, 0.03, Canal | Slats | Wide | Drumroll | Twin | Lattice),
    L('umbra', 'UMBRA', 'You only see what you light.', 102, 400, Dark, [6, 6, 6, 6, 6, 6], 44, 0x040406, 0x19171F, 0xC9B6FF, 0xFFFFFF, 0.02, Wide | Halves | Twin | Crescent | Echo | Stairs),
    L('colonnade', 'COLONNADE', 'Pillars of light. Stay inside the tunnel.', 140, 430, Tunnel | Blinks, [12, 12, 12, 12, 12, 12], 22, 0x020D09, 0x0B3A2A, 0x35FF8A, 0xFF9BE6, 0.02, 0),
    L('singularity', 'SINGULARITY', 'All of it. All at once.', 152, 520, Shifts | Swirl | Slant | Blinks, [6, 5, 8, 4, 7, 6], 90, 0x090012, 0x45107A, 0xFF4FD8, 0x6BFFEA, 0.14, Keyhole | Stairs | Zipper | Helix | Syncopate | Canal | Gates | Twin | Drumroll),
    L('spectrum', 'SPECTRUM', 'Endless. New rules at every stop.', 128, 440, Mixed, [6, 5, 7, 6, 8, 4], 55, 0x0B0B16, 0x2A2F63, 0x9CF26B, 0xFFFFFF, 1, many),
    L('daily', "TODAY'S LIGHT", 'One run, the same for everyone today.', 130, 440, Mixed | Daily, [6, 5, 6, 7, 6, 5], 50, 0x101418, 0x31465A, 0xFFD9A0, 0x7FFFD4, 0.35, many)];
const tempo = s => s.difficulty > 1.01 ? f32(1.12) : 1, nearest = (a, n) => mod(lround(a / (TAU / n)), n), pool = [0, Slant, Layers, Swirl, Breathe, Slant | Breathe, Swirl | Layers], synco = [0, 0.75, 1.5, 2.5, 3.25, 4];

class Score {
    constructor(def) { Object.assign(this, { native: true, error: '', def, mods: 0, lastPick: 0, n: 6, gap: 0, count: 0, layer: 0, pendingMix: -1, lastPhrase: -1, spb: 0.5, cursor: 4, react: 0.2, swirl: 0, rushAmt: 0, spin: 0, spinDir: 1, spinAmt: 0.8, rows: [], shifts: [], posts: [], beams: [], way: 0, closeAt: -9 }); }
    bpm(s) { return f32(this.def.bpm * tempo(s)); }
    init(s) {
        const d = this.def; s.radius = 75; s.ls.wallSpawnDistance = 1180; s.ls.radiusMin = 75; s.ls.sides = this.n = d.sides[0]; s.ls.swapCooldownMult = f32(0.4); this.mods = d.mods; if (this.mods & Mixed) this.remix(s, 0);
        s.ls.swapEnabled = !!(this.mods & Blinks); this.spb = 60 / f32(d.bpm * tempo(s)); this.cursor = 5; this.spinDir = s.rng.chance(0.5) ? 1 : -1; s.angle = s.lastAngle = f32(-PI / 2); this.gap = nearest(-PI / 2, this.n); this.spin = this.spinDir * d.spin * 0.5;
    }
    step(s, ft) {
        const d = this.def, now = s.seconds(), beat = now / this.spb; let st = 0; while (st + 1 < 8 && now >= stageAt[st + 1]) ++st;
        if (st > s.stage) { s.stage = st; s.event('stage', Sfx.Stage, stageNames[st], st); s.sound(Sfx.Stage); if (d.mods & Mixed) this.pendingMix = st; }
        if (this.mods & Tunnel) this.tunnel(s, now); else while (this.cursor < beat + 14) this.compose(s);
        while (this.shifts.length && this.shifts[0][0] <= beat) { s.ls.sides = this.shifts[0][1]; s.sound(Sfx.Beep); this.shifts.shift(); }
        const rows = this.rows, vel = d.vel * this.boost(s); for (let i = 0; i < rows.length;) { const r = rows[i], tau = r.beat * this.spb - now, v = vel * r.vel, q = tau * v * (1 + r.rush * tau); if (q < s.ls.wallSpawnDistance - s.radius) { this.place(s, r, v); rows.splice(i, 1); } else ++i; }
        const phrase = Math.floor(beat / 16); if (phrase !== this.lastPhrase) { this.lastPhrase = phrase; if (phrase > 0) { this.spinDir = s.rng.chance(0.75) ? -this.spinDir : this.spinDir; this.spinAmt = s.rng.range(0.6, 1.15); } }
        this.spin = approach(this.spin, this.spinDir * this.spinAmt * d.spin * (1 + 0.13 * s.stage), 2.2, ft / 60); s.rotation += this.spin * ft / 60; s.ls.rotationSpeed = this.spin / 600; this.graze(s, now);
    }
    // On small screens the patterns ask for a little less and tighten later. The music, the beat and the speed of the walls stay. Today's Light keeps the same walls for everyone.
    gentle(s) { return s.ease > 0 && !(this.def.mods & Daily); }
    boost(s) { return (1 + 0.035 * s.stage) * (s.difficulty > 1.01 ? 1.2 : 1); }
    remix(s, st) { this.mods = this.def.mods & (Mixed | Daily) | Shifts | (st === 0 ? 0 : pool[s.rng.irange(1, 6)]); }
    place(s, r, v) {
        const half = PI / r.n; for (let i = 0; i < r.n; ++i) if (r.mask >> i & 1) { const w = newWall(); w.timed = true; w.arrive = f32(r.beat * this.spb); w.hold = f32(r.hold * this.spb); w.vel = v; w.rush = r.rush; w.swirl = r.swirl; w.breathe = r.breathe; w.baseAng = i * 2 * half; w.half = half; w.offIn = r.in; w.offOut = r.out; w.shade = r.shade;
            w.join = r.mask >> mod(i - 1, r.n) & 1 | (r.mask >> mod(i + 1, r.n) & 1) << 1; w.ang.fill(w.baseAng); w.rad.fill(2000); s.walls.push(w); }
    }
    graze(s, now) { for (const w of s.walls) { if (!w.timed || w.grazed || w.arrive > now) continue; w.grazed = true; const g = Math.abs(wrapPi(s.angle - (w.baseAng + w.offIn))) - w.half; if (g > 1e-5 && g < rad(11)) { ++s.grazes; s.event('graze', Sfx.Graze, '', 1 - g / rad(11)); } } }
    all() { return (1 << this.n) - 1; } bit(i) { return 1 << mod(i, this.n); } span(from, c) { let m = 0; for (let i = 0; i < c; ++i) m |= this.bit(from + i); return m; }
    row(b, blocked, hold, shade = 0) { const m = this.mods, r = { beat: b, mask: blocked & this.all(), hold, n: this.n, vel: 1, rush: 0, swirl: 0, breathe: 0, in: 0, out: 0, shade: +shade }; if (m & Layers) r.vel = ++this.layer & 1 ? 1.35 : 0.8; if (m & Swirl) r.swirl = this.swirl; if (m & Breathe) r.breathe = 26; if (this.rushAmt > 0) r.rush = this.rushAmt; this.rows.push(r); return r; }
    hop(beats, hold) { const t = (beats - f32(hold)) * this.spb - this.react; return Math.max(0, Math.floor(t * f32(SPEED) * 60 / (360 / this.n))); }
    moveGap(s, beats, hold, limit, must = true) { const m = Math.min(this.hop(beats, hold), limit, this.n >> 1); if (m < 1) return 0; const k = s.rng.irange(must ? 1 : 0, m); return s.rng.chance(0.5) ? k : -k; }
    // Pillars of light cross the room four to a beat, in pairs. The opening between them winds, jumps, narrows and bends; stay inside it.
    verse(s) {
        const R = s.rng, gentle = this.gentle(s), dense = f32(sat(s.stage / (gentle ? 8 : 6) + (s.difficulty > 1.01 ? 0.3 : 0))), A = 36 + 22 * dense, H = (47 - 16 * dense) * (gentle ? 1.15 : 1), reach = 4 + 30 * dense, period = dense > 0.7 ? 4 : dense > 0.3 ? 16 / 3 : 8;
        let kind = 0; if (this.count) for (let t = 0; t < 40; ++t) { kind = R.irange(0, dense > 0.15 ? 6 : 3); if (kind !== this.lastPick) break; } this.lastPick = kind;
        if (!this.count) this.way = R.chance(0.5) ? 0 : PI; else { const t = R.irange(0, 3); if (t) { this.way += t === 1 ? PI : t === 2 ? PI / 2 : -PI / 2; this.cursor += 1.5; } } ++this.count;       // the next stretch may come from another side
        const sign = R.chance(0.5) ? 1 : -1, turn = R.chance(0.5) ? 1 : -1, bends = R.chance(f32(dense * f32(0.7))), bend = turn * (kind === 6 ? 1.2 + dense : bends ? 0.25 + 0.65 * dense : 0) * PI / 180, at = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (let i = 1; i < 8; ++i) { const k = R.irange(0, 1), was = at[i - 1]; at[i] = was === 0 ? k ? 1 : -1 : k ? 0 : -was; }
        for (let i = 0; i < 64; ++i) {
            const t = i / 4, ends = Math.min(1, t, 16 - t); let c = 0, h = H, only = 0, open = false;
            switch (kind) {
                case 0: c = A * Math.sin(2 * PI * t / period) * sign; break;
                case 1: { let q = t / period + 0.25; q -= Math.floor(q); c = A * (1 - 4 * Math.abs(q - 0.5)) * sign; break; }
                case 2: c = A * 0.55 * Math.sin(2 * PI * t / 16) * sign; h = H * (1.2 - 0.36 * Math.cos(2 * PI * t)); break;
                case 3: only = i >> 3 & 1 ? sign : -sign; open = i % 8 < 2; c = -only * (h + reach); break;
                case 4: { const k = i >> 3, f = Math.min(1, (t - 2 * k) / 0.9); c = A * (at[k] + (at[k + 1] - at[k]) * f * f * (3 - 2 * f)); break; }
                case 5: open = i % 16 < 2; c = A * (i >> 4 & 1 ? -sign : sign); break;
            }
            if (kind !== 3) c *= ends; this.way += bend; if (!open) this.posts.push({ beat: this.cursor + t, c, h, way: this.way, only, main: i % 4 === 0 });
        }
        this.cursor += 16;
    }
    tunnel(s, now) {
        while (this.cursor < now / this.spb + 9) this.verse(s); const v = f32(this.def.vel * f32(this.boost(s))), posts = this.posts, beams = this.beams;
        while (posts.length && (posts[0].beat * this.spb - now) * v < 1000) { const p = posts.shift(); for (const side of [1, -1]) if (!p.only || p.only === side) { const h = s.makeFree(false, true); s.freeWalls[h].c[0] = [p.main ? 1 : 0, 0, 0, 1]; beams.push({ arrive: p.beat * this.spb, c: p.c, h: p.h, way: p.way, v, handle: h, side, fresh: true, passed: false }); } }
        const X = Math.cos(s.angle) * s.radius, Y = Math.sin(s.angle) * s.radius;
        for (let i = 0; i < beams.length;) {
            const b = beams[i], w = s.freeWalls[b.handle], x = b.v * (b.arrive - now), p = w.p; if (x < -440) { w.alive = false; beams.splice(i, 1); continue; } ++i;
            const c = Math.cos(b.way), z = Math.sin(b.way), y0 = b.c + b.side * b.h, y1 = b.side * 1000, l = x - 9, r = x + 9; w.old.set(p); p[0] = l * c - y0 * z; p[1] = l * z + y0 * c; p[2] = r * c - y0 * z; p[3] = r * z + y0 * c; p[4] = r * c - y1 * z; p[5] = r * z + y1 * c; p[6] = l * c - y1 * z; p[7] = l * z + y1 * c; if (b.fresh) { b.fresh = false; w.old.set(p); }
            w.collide = x > -100 && x < 110 + 1.5 * b.v; w.c[0][3] = x < -110 ? sat(1 + (x + 110) / 300) : 1;
            if (!b.passed && x < X * c + Y * z) { b.passed = true; const m = b.side * (y0 - (Y * c - X * z)); if (m > 0 && m < 6 && now - this.closeAt > this.spb * 0.9) { this.closeAt = now; ++s.grazes; s.event('graze', Sfx.Graze, '', 1 - m / 6); } }
        }
    }
    compose(s) {
        const d = this.def, R = s.rng, gentle = this.gentle(s), dense = f32(sat(s.stage / (gentle ? 8 : 6) + (s.difficulty > 1.01 ? 0.3 : 0))); this.react = f32(mix(0.23, 0.11, dense) + (gentle ? 0.03 : 0));
        if (this.pendingMix >= 0) { this.remix(s, this.pendingMix); this.pendingMix = -1; this.cursor += 1; } this.rushAmt = d.id === 'singularity' ? 0.12 : 0; ++this.count;
        if (this.mods & Shifts && this.count % 4 === 0) { const to = d.sides[(this.count >> 2) % 6]; if (to !== this.n) { this.cursor += 1.5; this.shifts.push([this.cursor - 0.5, to]); const at = this.gap * TAU / this.n; this.n = to; this.gap = nearest(at, this.n); this.cursor += 1.5; } }
        this.swirl = this.mods & Swirl ? (R.chance(0.5) ? 1 : -1) * mix(0.35, 0.8, dense) : 0; const n = this.n; let pick = 0;
        for (let t = 0; t < 40; ++t) { const p = 1 << R.irange(0, 14); if (!(d.patterns & p) || p === this.lastPick) continue; if (p === Gates && (!(this.mods & Blinks) || n % 2)) continue; if ((p === Twin || p === Canal) && (n % 2 || n < 6)) continue; if (p === Lattice && n % 3 || p === Slats && n < 4 || p === Crescent && n < 5) continue; pick = p; break; }
        if (!pick) pick = n >= 5 ? Wide : Halves; this.lastPick = pick; const hold = 0.24, fast = dense > f32(0.55), dir = R.chance(0.5) ? 1 : -1, A = this.all(), bit = i => this.bit(i), H = n >> 1; let b = this.cursor;
        switch (pick) {
            case Keyhole: for (let i = 0, c = R.irange(3, 5); i < c; ++i) { if (i) this.gap += this.moveGap(s, 1, hold, 3); this.row(b, A & ~bit(this.gap), hold, i & 1); b += 1; } break;
            case Wide: for (let i = 0, c = R.irange(3, 5); i < c; ++i) { if (i) this.gap += this.moveGap(s, 1, hold, 3); this.row(b, A & ~(bit(this.gap) | bit(this.gap + 1)), hold, i & 1); b += 1; } break;
            case Stairs: { const st = this.hop(0.5, 0.18) >= 1 ? 0.5 : 1; for (let i = 0, c = R.irange(4, fast ? 9 : 6); i < c; ++i) { if (i) this.gap += dir; this.row(b, A & ~(bit(this.gap) | bit(this.gap + dir)), 0.18, i & 1); b += st; } this.gap += dir; b += 0.5; break; }
            case Halves: { const w = Math.max(1, H); for (let i = 0, c = R.irange(3, 5); i < c; ++i) { if (i) { if (this.hop(1, hold) < 1) b += 0.5; this.gap += w; } this.row(b, A & ~this.span(this.gap, n - w), hold, i & 1); b += 1; } this.gap += n - w >> 1; break; }
            case Slats: for (let i = 0, c = R.irange(3, 6); i < c; ++i) { if (i) this.gap += dir; let open = 0; for (let k = 0; k + 1 < n || n % 2 === 0 && k < n; k += 2) open |= bit(this.gap + k); this.row(b, A & ~open, hold, i & 1); b += 1; } break;
            case Canal: { const len = R.irange(3, 5), w = H - 1, rail = this.gap - 1 - (w > 2 ? 1 : 0), bh = 0.2; this.row(b, bit(rail) | bit(rail + H), len + 0.2, 1); let spot = 0;
                for (let i = 0; i < len; ++i) { if (i) { const m = Math.max(1, Math.min(this.hop(1, bh), w - 1)); spot = mod(spot + (R.chance(0.5) ? m : 1), w); } this.row(b + i + 0.75, A & ~(bit(rail) | bit(rail + H) | bit(rail + 1 + spot) | bit(rail + 1 + spot + H)), bh); } this.gap = rail + 1 + spot; b += len + 1; break; }
            case Twin: for (let i = 0, c = R.irange(4, 6); i < c; ++i) { if (i) this.gap += this.moveGap(s, 1, hold, (n >> 2) + (fast ? 1 : 0)); this.row(b, A & ~(bit(this.gap) | bit(this.gap + H)), hold, i & 1); b += 1; } break;
            case Helix: { const turns = R.irange(3, fast ? 7 : 5), len = turns / (fast ? 1.5 : 1), seg = lround(len * 4), q = turns * (TAU / n) / seg, m = A & ~(bit(this.gap) | bit(this.gap + dir)); for (let i = 0; i < seg; ++i) { const r = this.row(b + i * len / seg, m, len / seg, i >> 1 & 1); r.in = dir * i * q; r.out = dir * (i + 1) * q; r.breathe = 0; r.vel = 1; r.swirl = 0; } this.gap += dir * turns; b += len + 0.75; break; }
            case Lattice: for (let i = 0, c = R.irange(4, 7); i < c; ++i) { if (i) this.gap += dir; let m = 0; for (let k = 1; k < n; k += 3) m |= bit(this.gap + k); this.row(b, m, 0.3, i & 1); if (dense > f32(0.3)) this.row(b, bit(this.gap + 2), 0.3, 1); b += this.hop(0.75, 0.3) >= 2 ? 0.75 : 1; } break;
            case Zipper: { const st = this.hop(0.5, 0.18) >= 1 ? 0.5 : 1; for (let i = 0, c = R.irange(4, 7); i < c; ++i) { if (i) this.gap += i & 1 ? dir : -dir; this.row(b, A & ~bit(this.gap), 0.18, i & 1); b += st; } b += 0.5; break; }
            case Echo: for (let i = 0, c = R.irange(2, 3); i < c; ++i) { if (i) this.gap += dir * Math.min(this.hop(1.5, 0.2), H); for (let j = 0; j < 3; ++j) this.row(b + j * 0.5, A & ~bit(this.gap), 0.2, j & 1); b += 2.5; } break;
            case Syncopate: for (let i = 0; i < 6; ++i) { if (i) this.gap += this.moveGap(s, synco[i] - synco[i - 1], 0.2, 2); this.row(b + synco[i], A & ~bit(this.gap), 0.2, i & 1); } b += 5; break;
            case Gates: { const c = R.irange(3, fast ? 6 : 4); this.row(b, A & ~(bit(this.gap) | bit(this.gap + H)), c + 1.4, 1); const side = R.irange(0, 1); for (let i = 0; i < c; ++i) this.row(b + 1.25 + i, bit(this.gap + (i + side & 1 ? H : 0)), 0.22); if ((c - 1 + side & 1) === 0) this.gap += H; b += c + 2.25; break; }
            case Drumroll: this.row(b, A & ~bit(this.gap), hold); for (let j = 1; j <= 4; ++j) this.row(b + 0.5 + j * 0.25, bit(this.gap - 1) | bit(this.gap + 1), 0.12, j & 1); b += 2.5; this.gap += this.moveGap(s, 1, hold, 3); this.row(b, A & ~bit(this.gap), hold, 1); b += 1; break;
            case Crescent: { const st = this.hop(0.5, 0.2) >= 1 && dense > f32(0.2) ? 0.5 : 1; for (let i = 0, c = R.irange(4, 8); i < c; ++i) { if (i) this.gap += dir; this.row(b, this.span(this.gap + 1, H), 0.2, i & 1); b += st; } b += 0.5; break; }
        }
        this.gap = mod(this.gap, n); this.cursor = b + (dense > f32(0.7) ? 0 : dense > f32(0.3) ? 0.5 : 1); this.cursor = Math.ceil(this.cursor * 2 - 1e-6) / 2;
    }
}
export const makeLevel = i => new Score(kLevels[i]);
for (const k of ['load', 'input', 'increment', 'preDeath', 'death', 'swapped']) Score.prototype[k] = noDirector[k];
