// Apothem for the browser - the simulation. Mirrors src/sim.cpp step for step: 240 steps a second, no graphics,
// sound or clock of its own. Level-state fields follow the Open Hexagon 2.1 level interface (see NOTICES).
import { PI, TAU, f32, RATE, FT, SPEED, FOCUS, clamp, sat, mix, smooth, smoother, rad, wrapPi, mod, lround, Rng, Sfx } from './core.js';

export const speedData = (v = 0, acc = 0, lo = 0, hi = 0, pingPong = false) => ({ v: f32(v), acc: f32(acc), lo: f32(lo), hi: f32(hi), pingPong });
const stepSpeed = (s, ft) => { if (s.acc === 0) return; s.v = f32(s.v + f32(s.acc * ft)); if (s.v > s.hi) { s.v = s.hi; if (s.pingPong) s.acc = -s.acc; } else if (s.v < s.lo) { s.v = s.lo; if (s.pingPong) s.acc = -s.acc; } };

export class Timeline {
    constructor() { this.acts = []; this.idx = 0; this.start = -1; }
    clear() { this.acts.length = 0; } reset() { this.idx = 0; this.start = -1; }
    run(fn) { this.acts.push({ k: 0, ms: 0, fn }); } waitMs(ms) { this.acts.push({ k: 1, ms, fn: null }); }
    waitS(s) { this.waitMs(Math.trunc(s * 1000)); } untilS(s) { this.acts.push({ k: 2, ms: Math.trunc(s * 1000), fn: null }); }
    step(now) {
        if (this.idx >= this.acts.length) return true;
        while (this.idx < this.acts.length) {
            const a = this.acts[this.idx];
            if (a.k === 0) { const f = a.fn; a.fn = null; f && f(); }
            else if (a.k === 1) { if (this.start < 0) this.start = now; if (now - this.start < a.ms) return false; this.start = -1; }
            else if (now < a.ms) return false;
            ++this.idx;
        }
        return true;
    }
}
const levelState = () => ({ speedMult: 1, playerSpeedMult: 1, speedInc: 0, speedMax: 0, rotationSpeed: 0, rotationSpeedInc: 0, rotationSpeedMax: 0, delayMult: 1, delayInc: 0, delayMin: 0, delayMax: 0, fastSpin: 0, incTime: 15,
    pulseMin: 75, pulseMax: 80, pulseSpeed: 0, pulseSpeedR: 0, pulseDelayMax: 0, pulseInitialDelay: 0, swapCooldownMult: 1, beatPulseInitialDelay: 0, beatPulseMax: 0, beatPulseDelayMax: 0, beatPulseSpeedMult: 1,
    radiusMin: 72, wallSkewLeft: 0, wallSkewRight: 0, wallAngleLeft: 0, wallAngleRight: 0, wallSpawnDistance: 1600, cameraShake: 0, sides: 6, sidesMax: 6, sidesMin: 6, currentIncrements: 0,
    swapEnabled: false, tutorial: false, needs3d: false, needsShaders: false, incEnabled: true, rndSides: true, darkenUneven: true, manualPulse: false, manualBeatPulse: false, syncMusic: true, musicPitch: 1 });
export const newWall = () => ({ ang: new Float32Array(4), rad: new Float32Array(4), speed: speedData(), curve: speedData(), hueMod: 0, timed: false, arrive: 0, hold: 0, vel: 0, rush: 0, swirl: 0, breathe: 0, baseAng: 0, half: 0, offIn: 0, offOut: 0, shade: 0, join: 0, grazed: false, dead: false });

const inQuad = (x0, y0, x1, y1, x2, y2, x3, y3, qx, qy) => {
    let c = false;
    if ((y0 > qy) !== (y3 > qy) && qx < (x3 - x0) * (qy - y0) / (y3 - y0) + x0) c = !c;
    if ((y1 > qy) !== (y0 > qy) && qx < (x0 - x1) * (qy - y1) / (y0 - y1) + x1) c = !c;
    if ((y2 > qy) !== (y1 > qy) && qx < (x1 - x2) * (qy - y2) / (y1 - y2) + x2) c = !c;
    if ((y3 > qy) !== (y2 > qy) && qx < (x2 - x3) * (qy - y3) / (y2 - y3) + x3) c = !c;
    return c;
};
// For Open Hexagon walls: whether a point is inside four corners, and where the line through two points crosses the player's circle on the side nearer to a third.
const len2 = (x, y) => x * x + y * y, box = new Float32Array(8); let MX = 0, MY = 0;
const inside = (p, x, y) => { let up = true, down = true; for (let i = 0; i < 8; i += 2) { const j = i + 2 & 7, c = (p[j] - p[i]) * (y - p[i + 1]) - (p[j + 1] - p[i + 1]) * (x - p[i]); if (c > 0) down = false; else if (c < 0) up = false; } return up || down; };
const meets = (px, py, qx, qy, rr, nx, ny) => {
    const dx = qx - px, dy = qy - py, a = dx * dx + dy * dy, b = 2 * (dx * px + dy * py), c = px * px + py * py - rr, d = b * b - 4 * a * c; if (!(d >= 0)) return false; if (d < 1e-4) { const t = -b / (2 * a); MX = px + t * dx; MY = py + t * dy; return true; }
    const s = Math.sqrt(d), t = (-b + s) / (2 * a), u = (-b - s) / (2 * a), x = px + t * dx, y = py + t * dy, z = px + u * dx, w = py + u * dy, far = len2(x - nx, y - ny) > len2(z - nx, w - ny); MX = far ? z : x; MY = far ? w : y; return true;
};
export function placeTimed(w, now, R, apo) {                   // corners of a timed wall at a moment
    const dist = tau => { if (tau <= 0) return w.vel * tau; const far = tau * w.vel; return far * (1 + w.rush * tau) + (w.breathe ? w.breathe * Math.sin(tau * 7) * smooth((far - 90) / 320) : 0); };
    const tin = w.arrive - now, ri = Math.max(0, R + dist(tin)) * apo, ro = Math.max(0, R + dist(tin + w.hold)) * apo, si = w.swirl * Math.max(0, tin), a = w.ang, r = w.rad;
    a[0] = w.baseAng - w.half + w.offIn + si; a[1] = w.baseAng + w.half + w.offIn + si; a[2] = w.baseAng + w.half + w.offOut + si; a[3] = w.baseAng - w.half + w.offOut + si;
    r[0] = r[1] = ri; r[2] = r[3] = ro;
}

export class Sim {
    constructor(dir, seed, difficulty, practice, first = true) {
        this.dir = dir; this.seed = BigInt(seed); this.rng = new Rng(seed); this.fxRng = new Rng(this.seed ^ 0xA5A5A5A5n); this.difficulty = f32(difficulty); this.practice = practice; this.first = first; this.ls = levelState();       // first: started from the menu, not a retry
        this.walls = []; this.freeWalls = []; this.timeline = new Timeline(); this.eventTimeline = new Timeline(); this.messageTimeline = new Timeline(); this.customTimelines = []; this.events = []; this.message = '';
        this.angle = this.lastAngle = this.tiltDir = this.swapTimer = this.hitFlash = 0; this.justSwapped = false; this.total = this.played = 0; this.pause = 6; this.incClock = 0; this.ticks = 0;
        this.pulse = 75; this.pulseDir = 1; this.pulseDelay = this.beatPulse = this.beatPulseDelay = 0; this.pulse3D = this.pulse3DDir = 1; this.flash = 0; this.flashCol = [1, 1, 1, 1]; this.radius = 75; this.fastSpin = this.rotation = this.lastRotation = 0;
        this.pulse3DSpeed = 0.01; this.pulse3DMin = 0; this.pulse3DMax = 3.2; this.started = this.dead = this.mustChangeSides = this.scoreOverridden = false; this.showTrail = true; this.customScore = 0; this.deathTime = 0; this.stage = 0; this.grazes = 0; this.move = 0; this.focus = this.jump = this.moved = false; this.stride = 0; this.ease = 0;       // how far one step carries the player, and whether a script moved the player this step
        this.swapTimer = this.swapCooldown(); dir.init(this); const l = this.ls; l.sides = Math.max(3, l.sides); this.pulseDelay += l.pulseInitialDelay; this.beatPulseDelay += l.beatPulseInitialDelay; if (dir.native) this.swapTimer = this.swapCooldown(); this.refreshBeatPulse();
    }
    begin() { this.resetTime(); this.customScore = 0; this.started = true; this.dir.load(this); }
    swapCooldown() { return Math.max(36 * this.ls.swapCooldownMult, 8); }
    speedMultDM() { const r = f32(this.ls.speedMult * f32(Math.pow(this.difficulty, f32(0.65)))); return this.ls.speedMax > 0 ? Math.min(r, this.ls.speedMax) : r; }
    delayMultDM() { const r = f32(this.ls.delayMult / f32(Math.pow(this.difficulty, f32(0.10)))); return this.ls.delayMax > 0 ? Math.min(r, this.ls.delayMax) : r; }
    dmSync() { return f32(Math.pow(this.difficulty, f32(0.12))); }
    seconds() { return this.played / 60; } totalSeconds() { return this.total / 60; }
    musicSeconds(own) { return !own ? this.totalSeconds() : this.played <= 0 ? -Math.max(0, this.pause) / 60 : this.seconds(); }
    playedMs() { return Math.trunc(this.played / 60 * 1000); } totalMs() { return Math.trunc(this.total / 60 * 1000); }
    timePaused() { return this.pause > 0; } pauseFor(s) { this.pause += s * 60; } resetTime() { this.total = this.played = 0; this.pause = 6; this.incClock = 0; }
    swapReady() { return this.swapTimer <= 0; } score() { return this.scoreOverridden ? this.customScore : f32(this.seconds()); }
    event(type, sfx = 0, text = '', value = 0) { this.events.push({ type, sfx, text, value }); } sound(s) { if (this.events.length < 64) this.event('sound', s); }

    spawnWall(side, thickness, sp, cu, hueMod) {
        if (this.walls.length > 6000) return; const l = this.ls, w = newWall(), half = f32(PI / l.sides), a = f32(half * 2 * side), d = l.wallSpawnDistance;
        w.ang[0] = a - half; w.ang[1] = a + half; w.ang[2] = a + half + l.wallAngleLeft; w.ang[3] = a - half + l.wallAngleRight; w.rad[0] = w.rad[1] = d; w.rad[2] = d + thickness + l.wallSkewLeft; w.rad[3] = d + thickness + l.wallSkewRight;
        w.speed = sp; w.curve = cu; w.hueMod = hueMod; this.walls.push(w);
    }
    setSides(n) { this.sound(Sfx.Beep); this.ls.sides = Math.max(3, n); }
    incrementDifficulty() { const own = this.dir.native; if (!own) this.sound(Sfx.Stage); const l = this.ls, sg = l.rotationSpeed > 0 ? 1 : -1; l.rotationSpeed = f32(l.rotationSpeed + l.rotationSpeedInc * sg); if (Math.abs(l.rotationSpeed) > l.rotationSpeedMax) l.rotationSpeed = l.rotationSpeedMax * sg; l.rotationSpeed = -l.rotationSpeed; this.fastSpin = l.fastSpin; if (own) this.sound(Sfx.Stage); }
    addMessage(m, d, snd) { m = m.replace(/[a-z]/g, c => c.toUpperCase()); this.messageTimeline.run(() => { if (snd) this.sound(Sfx.Beep); this.message = m; }); this.messageTimeline.waitS(d / 60); this.messageTimeline.run(() => { this.message = ''; }); }
    swapPlayer(snd) { this.angle = f32(this.angle + PI); if (this.dir.native) this.lastAngle = this.angle; this.dir.swapped(this); this.event('swap', Sfx.Blink); if (snd) this.sound(Sfx.Blink); }
    kill(force) {
        if (this.dead) return; const own = this.dir.native; if (!own && this.hitFlash < 0.9) this.sound(Sfx.Death);       // a wall that keeps touching does not start the sound over and over
        this.hitFlash = 1; this.dir.preDeath(this); if (!force && (this.practice || this.ls.tutorial)) { if (own) this.sound(Sfx.Graze); return; }
        if (own) this.sound(Sfx.Death); this.dir.death(this); this.dead = true; this.deathTime = this.seconds(); this.flash = 255; this.flashCol = [1, 1, 1, 1]; this.event('death', Sfx.Death, '', this.deathTime);
    }
    makeFree(deadly, collide) {
        let h = this.freeWalls.findIndex(w => !w.alive); if (h < 0) { if (this.freeWalls.length > 6000) return 0; h = this.freeWalls.length; this.freeWalls.push(null); }
        this.freeWalls[h] = { p: new Float32Array(8), old: new Float32Array(8), c: [[0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 0, 1]], killSide: 0, alive: true, collide, deadly }; return h;
    }
    freeWall(h) { const w = this.freeWalls[h]; return w && w.alive ? w : null; }
    refreshBeatPulse() { if (!this.dir.native) this.radius = f32(this.ls.radiusMin * (this.pulse / this.ls.pulseMin) + this.beatPulse); }

    wallHits(w, a) {
        const r = w.rad, g = w.ang, R = this.radius, lo = Math.min(r[0], r[1], r[2], r[3]), hi = Math.max(r[0], r[1], r[2], r[3]); if (R > hi || R < lo * 0.45) return false;
        return inQuad(Math.cos(g[0]) * r[0], Math.sin(g[0]) * r[0], Math.cos(g[1]) * r[1], Math.sin(g[1]) * r[1], Math.cos(g[2]) * r[2], Math.sin(g[2]) * r[2], Math.cos(g[3]) * r[3], Math.sin(g[3]) * r[3], Math.cos(a) * R, Math.sin(a) * R);
    }
    freeHits(w, a) { const p = w.p; return w.alive && w.collide && inQuad(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], Math.cos(a) * this.radius, Math.sin(a) * this.radius); }
    blocked(a) { for (const w of this.walls) if (this.wallHits(w, a)) return true; for (const w of this.freeWalls) if (this.freeHits(w, a)) return true; return false; }

    moveWalls() {
        const now = this.seconds(), stop = this.radius * 0.5, limit = this.ls.wallSpawnDistance * 1.35;
        for (const w of this.walls) {
            if (w.timed) { placeTimed(w, now, this.radius, 1 / Math.cos(w.half)); w.dead = w.rad[2] < stop; continue; }
            stepSpeed(w.speed, FT); stepSpeed(w.curve, FT); let centre = 0, out = 0; const d = w.speed.v * 5 * FT, r = w.rad;
            for (let i = 0; i < 4; ++i) { if (r[i] < stop) { ++centre; continue; } if (r[i] > limit) ++out; r[i] = Math.max(0, r[i] - d); }
            if (w.curve.v !== 0) { const t = w.curve.v / 60 * FT, a = w.ang; a[0] += t; a[1] += t; a[2] += t; a[3] += t; }
            w.dead = centre === 4 || out === 4;
        }
    }
    // What happens when the player touches a wall in an Open Hexagon level. Follows the rules of CPlayer::push,
    // CWall::update and CCustomWallManager::handleCollision in SSVOpenHexagon 2.1.7 (Academic Free License 3.0):
    // standing still in a wall is fatal unless the wall itself pushes the player out; moving slides along its nearest side.
    packWalls(move) {
        const R = this.radius, half = R * 0.5, limit = this.ls.wallSpawnDistance * 1.1, C = Math.cos, Z = Math.sin; let px, py, sx, sy, lx, ly, safe;
        const place = () => { px = sx = C(this.angle) * R; py = sy = Z(this.angle) * R; const l = this.lastAngle, m = l + this.stride; lx = C(l) * R; ly = Z(l) * R; safe = len2(lx - C(m) * R, ly - Z(m) * R) + 32; };
        const turnTo = (x, y, k) => { const dx = x - sx, dy = y - sy, n = Math.hypot(dx, dy); if (n > 0) { x += dx / n * k; y += dy / n * k; } this.angle = f32(this.lastAngle + wrapPi(Math.atan2(y, x) - this.lastAngle)); place(); };
        // True when there is no way out.
        const push = (p, vx, vy, rr, skip, every) => {
            if (!move && !this.moved) { turnTo(px + vx, py + vy, 1); return inside(p, px, py); }
            let x = lx + vx, y = ly + vy, ok = false, best = safe; if (inside(p, x, y)) return true;
            for (let i = 0, j = 3; i < 4; i += every, j = i - 1) if (j !== skip && meets(p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1], rr, x, y)) { const d = len2(MX - x, MY - y); if (d < best) { x = MX; y = MY; ok = true; best = d; } }
            if (!ok) return true; turnTo(x, y, 0.5); return false;
        };
        place(); let any = false; const p = box, corners = w => { const g = w.ang, r = w.rad; for (let i = 0; i < 4; ++i) { p[i * 2] = C(g[i]) * r[i]; p[i * 2 + 1] = Z(g[i]) * r[i]; } };
        for (const w of this.walls) {
            stepSpeed(w.speed, FT); stepSpeed(w.curve, FT); const r = w.rad, g = w.ang, d = w.speed.v * 5 * FT, turn = w.curve.v / 60 * FT; let centre = 0, out = 0, far = 0;
            for (let i = 0; i < 4; ++i) { const x = Math.abs(C(g[i]) * r[i]), y = Math.abs(Z(g[i]) * r[i]); if (x < half && y < half) ++centre; else { if (x > limit || y > limit) ++out; r[i] = Math.max(0, r[i] - d); } g[i] += turn; far = Math.max(far, r[i]); }
            w.dead = centre === 4 || out === 4; if (this.dead || far < R * 0.9 || Math.min(r[0], r[1], r[2], r[3]) * 0.2 > R) continue;
            corners(w); if (!inside(p, px, py)) continue; any = true;
            let vx = 0, vy = 0; if (turn !== 0 && (turn > 0 ? 1 : -1) !== move) { const c = C(turn), s = Z(turn); vx = px * c - py * s - px; vy = px * s + py * c - py; }
            if (this.justSwapped || push(p, vx, vy, R * R + 8, -1, 2)) this.kill(false);
        }
        if (any && !this.dead) for (const w of this.walls) { corners(w); if (inside(p, px, py)) { this.kill(false); if (this.dead) break; } }
        if (this.dead) return;
        const shoved = w => {        // a side that sweeps across the player carries the player along
            const q = w.p, o = w.old; let vx = 0, vy = 0; for (let i = 0, j = 3; i < 4; j = i++) { const a = i * 2, b = j * 2; if (j === w.killSide || !inQuad(q[a], q[a + 1], o[a], o[a + 1], o[b], o[b + 1], q[b], q[b + 1], lx, ly)) continue; if (meets(o[a], o[a + 1], o[b], o[b + 1], R * R, lx, ly)) { const x = MX, y = MY; if (meets(q[a], q[a + 1], q[b], q[b + 1], R * R, lx, ly)) { vx = MX - x; vy = MY - y; const n = Math.hypot(vx, vy) * Math.hypot(lx, ly); if (n > 0 && Math.abs((vx * lx + vy * ly) / n) > 0.15) vx = vy = 0; } } break; }
            return push(q, vx, vy, R * R, w.killSide, 1);
        }, touching = w => w.alive && w.collide && inside(w.p, px, py);
        for (let round = 0; round < 3; ++round) { let hit = false; for (const w of this.freeWalls) if (touching(w)) { if (round === 2 || round === 0 && (this.justSwapped || w.deadly) || shoved(w)) { this.kill(false); return; } hit = true; } if (!hit) return; }
    }
    // Touching the side of a wall slides the player along it; being caught by its face is fatal.
    fix(hits, carry, give) {
        if (this.justSwapped) return false; const home = this.lastAngle + carry; let best = 0, ok = false;
        if (!hits(home)) { best = home; ok = true; } else { const s0 = carry < 0 ? -1 : 1; for (let i = 1; i <= 4 && !ok; ++i) { const e = give * 0.25 * i; if (!hits(home + s0 * e)) { best = home + s0 * e; ok = true; } else if (!hits(home - s0 * e)) { best = home - s0 * e; ok = true; } } }
        if (!ok) return false; let a = best, b = this.angle; if (Math.abs(b - a) < 1) for (let i = 0; i < 9; ++i) { const m = (a + b) * 0.5; if (hits(m)) b = m; else a = m; } this.angle = f32(a); return true;
    }
    resolve() {
        let any = false;
        for (const w of this.walls) {
            if (!this.wallHits(w, this.angle)) continue; any = true; const carry = w.timed ? 0 : w.curve.v / 60 * FT * 1.02, slope = w.timed && w.hold > 0 ? Math.abs(w.offOut - w.offIn) / w.hold / RATE : 0, give = rad((w.timed ? 1.3 : 0.4) + this.ease * 3) + slope * 2.2 + Math.abs(carry) * 0.5;
            if (!this.fix(a => this.wallHits(w, a), carry, give)) { this.kill(false); return; }
        }
        for (const w of this.freeWalls) { if (!w.alive || !w.collide || !this.freeHits(w, this.angle)) continue; any = true; if (w.deadly || !this.fix(a => this.freeHits(w, a), 0, rad(1.2 + this.ease * 3))) { this.kill(false); return; } }
        if (any && this.blocked(this.angle)) this.kill(false);
    }
    step(move, focus, swap) {
        if (!this.started) return; const l = this.ls, ft = FT, dir = this.dir; ++this.ticks; this.lastRotation = this.rotation;
        if (this.flash > 0) this.flash = Math.max(0, this.flash - 3 * ft); this.hitFlash = Math.max(0, this.hitFlash - ft / (dir.native ? 40 : 100)); this.lastAngle = this.angle; this.justSwapped = this.moved = false; this.move = move; this.focus = focus; this.jump = swap;
        if (!this.dead) {
            if (l.swapEnabled && this.swapTimer > 0) { this.swapTimer = f32(this.swapTimer - ft); if (this.swapTimer <= 0) this.sound(Sfx.BlinkReady); }
            if (!dir.input(this, ft, move, focus, swap)) {
                this.stride = f32(rad(l.playerSpeedMult * (focus ? FOCUS : SPEED) * ft)); this.angle = f32(this.angle + rad(l.playerSpeedMult * (focus ? FOCUS : SPEED) * ft * move)); const k = ft / 10 * (move ? 2 : 1); this.tiltDir += clamp(move - this.tiltDir, -k, k);
                if (l.swapEnabled && swap && this.swapReady()) { this.swapPlayer(true); this.swapTimer = this.swapCooldown(); this.justSwapped = true; }
            }
            this.total += ft; if (this.pause > 0) this.pause -= ft; else { this.played += ft; this.incClock += ft; }
            if (dir.native) dir.step(this, ft);
            else {
                if (this.eventTimeline.step(this.playedMs())) { this.eventTimeline.clear(); this.eventTimeline.reset(); }
                if (this.messageTimeline.step(this.totalMs())) { this.messageTimeline.clear(); this.messageTimeline.reset(); }
                if (l.incEnabled && this.incClock / 60 >= l.incTime) { ++l.currentIncrements; this.incrementDifficulty(); this.incClock = 0; this.mustChangeSides = true; }
                if (this.mustChangeSides && !this.walls.length) { const n = this.rng.irange(l.sidesMin, l.sidesMax); l.speedMult = f32(l.speedMult + l.speedInc); l.delayMult = f32(l.delayMult + l.delayInc); if (l.rndSides) this.setSides(n); this.mustChangeSides = false; this.sound(Sfx.Rise); dir.increment(this); }
                if (!this.timePaused()) dir.step(this, ft);
                for (const t of this.customTimelines) if (t.step(this.totalMs())) { t.clear(); t.reset(); }
                const sync = this.dmSync();
                if (!l.manualBeatPulse) { if (this.beatPulseDelay <= 0) { this.beatPulse = l.beatPulseMax; this.beatPulseDelay = l.beatPulseDelayMax; } else this.beatPulseDelay = f32(this.beatPulseDelay - ft * sync); if (this.beatPulse > 0) this.beatPulse = f32(this.beatPulse - 2 * ft * sync * l.beatPulseSpeedMult); }
                this.refreshBeatPulse();
                if (!l.manualPulse) {
                    if (this.pulseDelay <= 0) { this.pulse = f32(this.pulse + (this.pulseDir > 0 ? l.pulseSpeed : -l.pulseSpeedR) * ft * sync); const lim = this.pulseDir > 0 ? l.pulseMax : l.pulseMin; if (this.pulseDir > 0 && this.pulse >= lim || this.pulseDir < 0 && this.pulse <= lim) { this.pulse = lim; this.pulseDir = -this.pulseDir; if (this.pulseDir < 0) this.pulseDelay = l.pulseDelayMax; } }
                    this.pulseDelay = f32(this.pulseDelay - ft * sync);
                }
                dir.after(this, ft);
            }
            if (!dir.native) this.packWalls(move); else { this.moveWalls(); if (!this.dead) this.resolve(); }
            const W = this.walls; let n = 0; for (let i = 0; i < W.length; ++i) if (!W[i].dead) W[n++] = W[i]; W.length = n;
        } else if (!dir.native) l.rotationSpeed *= 0.99;
        this.pulse3D += this.pulse3DSpeed * this.pulse3DDir * ft; if (this.pulse3D > this.pulse3DMax) this.pulse3DDir = -1; else if (this.pulse3D < this.pulse3DMin) this.pulse3DDir = 1;
        if (!dir.native || this.dead) { let turn = l.rotationSpeed * 10; if (this.fastSpin > 0) { turn += Math.abs(smoother(this.fastSpin / Math.max(1, l.fastSpin)) / 3.5 * 17) * (turn < 0 ? -1 : 1); this.fastSpin -= ft; } this.rotation += turn * ft; if (dir.native) l.rotationSpeed *= 0.985; }
    }
}
export const noDirector = { native: false, error: '', init() {}, load() {}, step() {}, input() { return false; }, increment() {}, preDeath() {}, death() {}, swapped() {}, after() {}, bpm() { return 120; } };

// Works out how to survive: drives the menu demo and proves in tests that levels can be beaten.
const kSteps = 44, kBins = 120, dt = f32(1 / 30), bin = f32(f32(TAU) / kBins), C12 = f32(0.012), C02 = f32(0.02), occ = new Uint8Array((kSteps + 1) * kBins), val = new Float32Array((kSteps + 1) * kBins), stp = new Int8Array(kBins), near = new Float32Array(kSteps + 1), far = new Float32Array(kSteps + 1), copy = newWall();
const wrapB = b => { b %= kBins; return b < 0 ? b + kBins : b; };
function fill(t, a, r) {
    const lo = Math.min(r[0], r[1]), hi = Math.max(r[2], r[3]), R = far[t], Rn = near[t]; if (lo * 0.45 > R + 4 || hi < Rn - 6) return;
    const f = hi > lo ? sat((R - r[0]) / Math.max(1, r[3] - r[0])) : 0, l = mix(a[0], a[3], f), h = mix(a[1], a[2], f), mid = (l + h) * 0.5, ch = Math.cos(Math.min((h - l) * 0.5, 1.4)), pad = rad(2.2), b1 = Math.ceil((h + pad) / bin);
    for (let b = Math.floor((l - pad) / bin); b <= b1; ++b) { const th = b * bin; if (th < l - pad || th > h + pad) continue; const c = ch / Math.cos(clamp(th - mid, -1.4, 1.4)); if (lo * c < R + 5 && hi * c > Rn - 3) occ[t * kBins + wrapB(b)] = 1; }
}
const quad8 = new Float32Array(8), cosBin = new Float64Array(kBins), sinBin = new Float64Array(kBins); for (let b = 0; b < kBins; ++b) { cosBin[b] = Math.cos(b * bin); sinBin[b] = Math.sin(b * bin); }
export class Autopilot {
    constructor() { this.reset(); this.move = 0; this.swap = false; }
    reset() { this.target = 0; this.have = false; this.wantSwap = false; this.cool = 0; }
    think(s) {
        this.move = 0; this.swap = false; if (s.dead) return; if (this.cool > 0) --this.cool;
        if (s.ticks % 8 === 0 || !this.have) {
            occ.fill(0); near[0] = far[0] = s.radius;
            if (s.dir.native) { near.fill(s.radius); far.fill(s.radius); }
            else { let p = s.pulse, pd = s.pulseDir, pw = s.pulseDelay, bp = s.beatPulse, bw = s.beatPulseDelay; const sync = s.dmSync(), l = s.ls;
                for (let t = 1; t <= kSteps; ++t) { let lo = 1e9, hi = 0; for (let k = 0; k < 8; ++k) {
                    if (!l.manualBeatPulse) { if (bw <= 0) { bp = l.beatPulseMax; bw = l.beatPulseDelayMax; } else bw -= FT * sync; if (bp > 0) bp -= 2 * FT * sync * l.beatPulseSpeedMult; }
                    if (!l.manualPulse) { if (pw <= 0) { p += (pd > 0 ? l.pulseSpeed : -l.pulseSpeedR) * FT * sync; const lim = pd > 0 ? l.pulseMax : l.pulseMin; if (pd > 0 && p >= lim || pd < 0 && p <= lim) { p = lim; pd = -pd; if (pd < 0) pw = l.pulseDelayMax; } } pw -= FT * sync; }
                    const r = l.radiusMin * (p / l.pulseMin) + bp; lo = Math.min(lo, r); hi = Math.max(hi, r); } near[t] = lo; far[t] = hi; } }
            const now = s.seconds(), a = copy.ang, r = copy.rad;
            for (const w of s.walls) {
                if (w.timed) { for (const k of ['arrive', 'hold', 'vel', 'rush', 'swirl', 'breathe', 'baseAng', 'half', 'offIn', 'offOut']) copy[k] = w[k]; const apo = 1 / Math.cos(w.half); for (let t = 0; t <= kSteps; ++t) { const tin = w.arrive - now - t * dt; if (tin > 0.6 && w.vel * tin > 60) continue; placeTimed(copy, now + t * dt, s.radius, apo); fill(t, a, r); } }
                else { const sp = w.speed, m = { ...sp }; let d = 0, q = 0; for (let t = 0; t <= kSteps; ++t) { const tt = t * dt; if (sp.acc === 0) d = sp.v * 5 * tt * 60; else for (; q < tt * 60; q += 1) { stepSpeed(m, 1); d += m.v * 5; } const c = w.curve.v * tt; for (let i = 0; i < 4; ++i) { a[i] = w.ang[i] + c; r[i] = Math.max(0, w.rad[i] - d); } fill(t, a, r); } }
            }
            for (const w of s.freeWalls) if (w.alive && w.collide) { const q = quad8; for (let t = 0; t <= kSteps; ++t) {
                const n = t * dt * RATE, F = far[t], N = near[t]; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, m = 0; for (let i = 0; i < 8; i += 2) { const x = q[i] = w.p[i] + (w.p[i] - w.old[i]) * n, y = q[i + 1] = w.p[i + 1] + (w.p[i + 1] - w.old[i + 1]) * n; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; m = Math.max(m, x * x + y * y); }
                // Skip pillars that cannot reach the ring the player moves on.
                x0 -= 0.01; y0 -= 0.01; x1 += 0.01; y1 += 0.01; const gx = Math.max(x0, -x1, 0), gy = Math.max(y0, -y1, 0), lo = Math.min(N, F) - 0.01, hi = Math.max(N, F) + 0.01; if (gx * gx + gy * gy > hi * hi || lo > 0 && m < lo * lo) continue;
                for (let b = 0; b < kBins; ++b) { const c = cosBin[b], z = sinBin[b], X = c * F, Y = z * F, U = c * N, V = z * N; if (X > x0 && X < x1 && Y > y0 && Y < y1 && inQuad(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], X, Y) || U > x0 && U < x1 && V > y0 && V < y1 && inQuad(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], U, V)) for (let k = -2; k <= 2; ++k) occ[t * kBins + wrapB(b + k)] = 1; }
            } }
            const reach = Math.max(1, Math.trunc(SPEED * s.ls.playerSpeedMult * 60 * dt / 3 * 0.93)), cd = Math.ceil(s.swapCooldown() / 60 / dt), E = kSteps * kBins;
            for (let b = 0; b < kBins; ++b) { let room = 0; for (let k = 1; k <= 14; ++k) if (occ[E + wrapB(b + k)] || occ[E + wrapB(b - k)]) break; else room = k; val[E + b] = occ[E + b] ? -1e6 : room * f32(0.05); }
            const canSwap = s.ls.swapEnabled, ready = s.swapReady();
            for (let t = kSteps - 1; t >= 0; --t) { const T = t * kBins, N = T + kBins; for (let b = 0; b < kBins; ++b) {
                if (occ[T + b] && t > 0) { val[T + b] = -1e6 + t * 10; continue; }
                let best = val[N + b], bk = 0; for (let k = 1; k <= reach; ++k) { let nb = b + k; if (nb >= kBins) nb -= kBins; if (occ[T + nb] || occ[N + nb]) break; const v = f32(val[N + nb] - k * C12); if (v > best) { best = v; bk = k; } }
                for (let k = 1; k <= reach; ++k) { let nb = b - k; if (nb < 0) nb += kBins; if (occ[T + nb] || occ[N + nb]) break; const v = f32(val[N + nb] - k * C12); if (v > best) { best = v; bk = -k; } }
                if (canSwap && (t === 0 ? ready : true)) { const nb = (b + kBins / 2) % kBins; if (!occ[T + nb] && !occ[N + nb]) { const v = f32(f32(val[N + nb] - 6) - cd * f32(0.1)); if (v > best) { best = v; bk = 100; } } }
                let room = 0; for (let k = 1; k <= 5; ++k) if (occ[T + wrapB(b + k)] || occ[T + wrapB(b - k)]) break; else room = k; val[T + b] = best + room * C02; if (t === 0) stp[b] = bk;
            } }
            const b = mod(lround(s.angle / bin), kBins), k = stp[b]; this.wantSwap = k === 100; this.target = f32(k === 100 ? s.angle : s.angle + wrapPi((b + k) * bin - s.angle)); this.have = true; if (k !== 100 && Math.abs(k) >= reach) this.target += (k > 0 ? 1 : -1) * bin * 2;
        }
        if (this.wantSwap && s.swapReady() && !this.cool) { this.swap = true; this.wantSwap = false; this.have = false; this.cool = 12; return; }
        const d = this.target - s.angle, one = rad(SPEED * s.ls.playerSpeedMult * FT); if (Math.abs(d) > one * 0.6) this.move = d > 0 ? 1 : -1;
    }
}
