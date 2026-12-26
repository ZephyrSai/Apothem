// Apothem for the browser - thumb steering.
// Sliding: the pointer turns as far as the thumb slides and stops when it stops. Holding: a side turns the pointer slowly at first, so a tap is a nudge.
// Both only press what a keyboard has (turn, turn slowly, stop), so levels play by the same rules, runs are scored the same and replays work.
import { SPEED, FOCUS, FT, RATE, clamp, rad, wrapPi } from './core.js';
const SOFT = 0.09 * RATE, MOST = rad(150);
export const turnPerPixel = reach => 1.6 * 2 ** (2 * reach - 1);       // degrees for one CSS pixel, which is close to 0.16 mm on any phone
export class Steer {
    constructor() { this.stop(); }
    stop() { this.left = this.back = this.way = this.held = this.move = 0; this.fine = false; }       // left: how far the pointer still has to turn, in radians
    slide(px, reach) {
        const d = rad(px * turnPerPixel(reach)); if (d * this.left < 0) { this.back += d; if (Math.abs(this.back) > rad(3 * turnPerPixel(reach))) { this.left = this.back - d; this.back = 0; } } else this.back = 0;       // turning back counts at once; what was still to go is dropped
        this.left = clamp(this.left + d, -MOST, MOST);
    }
    // Chooses this step's key: full speed when there is more than a step to go, slow for the last bit, so it never runs past the mark.
    plan(s) { const a = Math.abs(this.left), k = Math.abs(rad(s.ls.playerSpeedMult * FT)), full = SPEED * k, slow = FOCUS * k; if (!(slow > 0) || a < slow) { this.move = 0; return false; } this.move = this.left > 0 ? 1 : -1; this.fine = a < full; this.step = this.fine ? slow : full; return true; }
    // Takes off what was turned. Against the side of a wall the rest fades, so the pointer does not leap once the wall has passed.
    done(s) { if (!this.move || s.justSwapped) return; const got = clamp(wrapPi(s.angle - s.lastAngle) * this.move, 0, this.step); this.left -= this.move * got; if (got < this.step * 0.5) this.left *= 0.85; }
    soft(move) { if (move !== this.way) { this.way = move; this.held = 0; } return move !== 0 && this.held++ < SOFT; }
}
// Recorded runs change direction far more often with a thumb, so they are stored as text: steps since the last change, then the keys.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export const pack = m => { let t = '', was = 0; for (let i = 0; i < m.length; i += 2) { let d = m[i] - was; was = m[i]; for (; d > 31; d = Math.floor(d / 32)) t += ABC[32 + d % 32]; t += ABC[d] + ABC[m[i + 1]]; } return t; };
export const unpack = t => { if (typeof t !== 'string') return t; const m = []; let was = 0, d = 0, k = 1; for (let i = 0; i < t.length; ++i) { const v = ABC.indexOf(t[i]); d += v % 32 * k; if (v > 31) { k *= 32; continue; } was += d; m.push(was, ABC.indexOf(t[++i])); d = 0; k = 1; } return m; };
