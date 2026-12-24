// Apothem for the browser - plays the music a few hundredths of a second ahead, in a worker of its own.
import { Synth } from './synth.js';
import { readTracks, firstBeat, Ear, PCM, LEAD } from './tracks.js';
import { FRAMES } from './sound.js';
const clock = () => (performance.timeOrigin + performance.now()) / 1000;
let syn = null, port = null, n = 0, out = 0, goal = 0, at = 0, rate = 1, playing = false, dying = false, added = 0, jumped = -9, got = null;
const fill = b => {
    if (playing && !dying) { const t = clock(), bps = syn.bpm / 60 * rate, heard = goal + (t - at) * bps + ((n - 1) * FRAMES + out) / 48000 * bps; let off = heard - syn.beat; if (syn.next || Math.abs(off) > 0.5 && t - jumped > 1) { if (!syn.next) jumped = t; syn.seek(heard); off = 0; } syn.speed = rate * (1 + Math.max(-0.02, Math.min(0.02, off * 0.3))); }
    syn.render(b, FRAMES); port.postMessage(b, [b.buffer]);
}, more = () => { ++n; fill(new Float32Array(FRAMES * 2)); };
self.onmessage = e => {
    const m = e.data; switch (m.k) {
        case 'tracks': syn = new Synth(readTracks(m.text)); break;
        case 'open': port = m.port; n = 0; out = m.out; port.onmessage = q => { if (!port) return; if (q.data === 0) { if (n < 24 && clock() - added > 0.05) { added = clock(); more(); } } else fill(q.data); }; for (let i = 0; i < m.n; ++i) more(); break;
        case 'close': if (port) { port.onmessage = null; port.close(); port = null; } break;
        case 'track': syn.track(m.id, m.bpm, m.beat, m.fade, m.from); goal = m.beat; at = m.at; rate = 1; playing = true; dying = false; break;
        // A track arrives in slices, each sent when the last one is done, so that unpacking one never holds up the music that is playing.
        case 'pcm': {
            if (m.i === 0) got = { id: m.id, d: new Int16Array(m.n * 2), n: 0, ear: null, first: 0, heard: 0 }; if (!got || got.id !== m.id) { self.postMessage({ k: 'took' }); break; } const g = got, { l, r } = m; let j = g.n * 2; for (let i = 0; i < l.length; ++i) { const a = l[i], b = r[i]; g.d[j++] = a > 1 ? 32767 : a < -1 ? -32767 : a * 32767; g.d[j++] = b > 1 ? 32767 : b < -1 ? -32767 : b * 32767; } g.n += l.length;
            if (!g.ear) { g.first = g.heard = firstBeat(g.d, g.n); g.ear = new Ear(m.n / PCM); } if (g.n > g.heard) { g.ear.add(g.d, g.heard, g.n); g.heard = g.n; } if (!m.last) { self.postMessage({ k: 'took' }); break; } const c = g.ear.done(); syn.give(g.id, g.d.subarray((g.first - LEAD) * 2, g.n * 2)); got = null; self.postMessage({ k: 'curves', id: g.id, c }, [c.buffer]); break;
        }
        case 'drop': syn.give(m.id, null); break;
        case 'sync': if (!playing) { playing = true; syn.playing = true; } goal = m.beat; at = m.at; rate = m.rate; syn.open = m.open; syn.braking = dying = m.dying; break;
        case 'stop': playing = false; syn.ease = 0.0008; syn.playing = false; break;
        case 'sfx': if (syn.sfxGain > 0.001) syn.trigger(m.s, m.v); break;
        case 'gains': syn.musicGain = m.music; syn.sfxGain = m.sfx; break;
    }
};
