// Apothem for the browser - composes the music a few hundredths of a second ahead, in a worker of its own.
import { Synth, setSongs } from './synth.js';
import { FREE, FRAMES } from './sound.js';
const clock = () => (performance.timeOrigin + performance.now()) / 1000;
let syn = null, port = null, n = 0, out = 0, goal = 0, at = 0, rate = 1, playing = false, dying = false, added = 0;
const fill = b => {
    if (playing && goal <= FREE) syn.speed = rate; else if (playing && !dying) { const bps = syn.bpm / 60 * rate, heard = goal + (clock() - at) * bps + ((n - 1) * FRAMES + out) / 48000 * bps; let off = heard - syn.beat; if (syn.next || Math.abs(off) > 0.75) { syn.seek(heard); off = 0; } syn.speed = rate * (1 + Math.max(-0.05, Math.min(0.05, off * 0.5))); }
    syn.render(b, FRAMES); port.postMessage(b, [b.buffer]);
}, more = () => { ++n; fill(new Float32Array(FRAMES * 2)); };
self.onmessage = e => {
    const m = e.data; switch (m.k) {
        case 'songs': setSongs(m.text); syn = new Synth(); break;
        case 'open': port = m.port; n = 0; out = m.out; port.onmessage = q => { if (!port) return; if (q.data === 0) { if (n < 24 && clock() - added > 0.05) { added = clock(); more(); } } else fill(q.data); }; for (let i = 0; i < m.n; ++i) more(); break;
        case 'close': if (port) { port.onmessage = null; port.close(); port = null; } break;
        case 'track': syn.track(m.level, m.bpm, m.beat, m.fade, m.cues); goal = m.beat; at = m.at; rate = 1; playing = true; dying = false; break;
        case 'sync': if (!playing) { playing = true; syn.playing = true; } goal = m.beat; at = m.at; rate = m.rate; if (m.cues) syn.cues = m.cues; syn.intensity = m.heat; syn.open = m.open; syn.braking = dying = m.dying; break;
        case 'stop': playing = false; syn.ease = 0.0008; syn.playing = false; break;
        case 'sfx': if (syn.sfxGain > 0.001) syn.trigger(m.s, m.v); break;
        case 'gains': syn.musicGain = m.music; syn.sfxGain = m.sfx; break;
    }
};
