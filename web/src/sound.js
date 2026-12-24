// Apothem for the browser - sound output. A worker composes a few hundredths of a second ahead; the browser's audio
// thread only copies finished blocks. The output is closed, not just silent, whenever nothing can be heard.

export const FREE = -1e9, FRAMES = 256;                         // FREE: a beat that means "keep your own time"
const clock = () => (performance.timeOrigin + performance.now()) / 1000;
// ---- runs on the audio thread: copies, nothing else
const COPY = `registerProcessor('apothem', class extends AudioWorkletProcessor { constructor() { super(); this.q = []; this.at = 0; this.on = true; this.port.onmessage = e => { if (e.data) { this.p = e.data; this.p.onmessage = m => { this.began = true; this.q.push(m.data); }; } else this.on = false; }; }
process(i, o) { const L = o[0][0], R = o[0][1] || L; let k = 0; while (k < L.length) { const b = this.q[0]; if (!b) { if (this.began) this.p.postMessage(0); break; } const n = Math.min(L.length - k, ${FRAMES} - this.at); for (let j = 0; j < n; ++j) { L[k + j] = b[(this.at + j) * 2]; R[k + j] = b[(this.at + j) * 2 + 1]; } k += n; if ((this.at += n) === ${FRAMES}) { this.at = 0; this.q.shift(); this.p.postMessage(b, [b.buffer]); } } return this.on; } });`;

export class Sound {
    constructor(workerUrl, songs) { this.ctx = null; this.node = null; this.playing = false; this.allowed = true; this.touched = false; this.gain = 0.7; this.fx = 0.8; this.lastFx = this.lastWant = -9; this.lastSync = 0; this.opening = false; try { this.w = new Worker(workerUrl); this.w.postMessage({ k: 'songs', text: songs }); } catch { this.w = null; } }
    send(m, t) { if (this.w) this.w.postMessage(m, t || []); }
    music(level, bpm, beat, fade, cues) { this.playing = true; this.lastSync = 0; this.cues = cues; this.send({ k: 'track', level, bpm, beat, fade, cues, at: clock() }); }
    sync(beat, rate, heat, open, dying, cues) { this.playing = true; const t = clock(), fresh = cues !== this.cues, key = `${beat <= FREE}${rate.toFixed(2)}${heat}${open.toFixed(2)}${dying}`; if (key === this.key && !fresh && t - this.lastSync < 0.1) return; this.cues = cues; this.key = key; this.lastSync = t; this.send({ k: 'sync', beat, rate, heat, open, dying, cues: fresh ? cues : null, at: t }); }
    stop() { if (!this.playing) return; this.playing = false; this.key = ''; this.send({ k: 'stop' }); this.tick(); }
    sfx(s, v = 0) { if (this.fx <= 0.001) return; this.lastFx = clock(); this.tick(); this.send({ k: 'sfx', s, v }); }
    gains(m, f) { this.gain = m; this.fx = f; this.send({ k: 'gains', music: m, sfx: f }); }
    allow(on) { this.allowed = on; if (!on) this.close(); }
    // Browsers only allow sound after a tap or a key press; phones ask for a fresh one each time the output reopens.
    gesture() { this.touched = true; this.tick(); if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => { }); }
    tick() {
        if (!this.w || !this.touched) return; const t = clock(); let want = this.allowed && (this.playing && this.gain > 0.001 || t - this.lastFx < 1.5); if (want) this.lastWant = t; else if (this.allowed && t - this.lastWant < 0.6) want = !!this.ctx;
        if (want && !this.ctx) this.open(); else if (!want && this.ctx) this.close();
        // The game may rest with no more frames to call this, so it checks again by itself until the output is closed.
        clearTimeout(this.later); if (this.ctx && !(this.playing && this.gain > 0.001)) this.later = setTimeout(() => this.tick(), 400);
    }
    async open() {
        const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return; let c; try { c = new C({ sampleRate: 48000, latencyHint: 'interactive' }); } catch { return; } this.ctx = c;
        const ch = new MessageChannel(), go = () => { this.send({ k: 'open', port: ch.port1, n: 5, out: Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 48000) }, [ch.port1]); }; if (c.state === 'suspended') c.resume().catch(() => { });
        if (c.audioWorklet) { try { const u = URL.createObjectURL(new Blob([COPY], { type: 'text/javascript' })); await c.audioWorklet.addModule(u); URL.revokeObjectURL(u); if (this.ctx !== c) return; const n = this.node = new AudioWorkletNode(c, 'apothem', { numberOfInputs: 0, outputChannelCount: [2] }); n.port.postMessage(ch.port2, [ch.port2]); n.connect(c.destination); go(); return; } catch { if (this.ctx !== c) return; } }
        const n = this.node = c.createScriptProcessor(1024, 0, 2), q = []; let at = 0; ch.port2.onmessage = m => q.push(m.data); this.spare = ch.port2;       // older browsers and plain http pages
        n.onaudioprocess = e => { const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1); for (let k = 0; k < L.length; ++k) { const b = q[0]; if (!b) { L[k] = R[k] = 0; if (k % 256 === 0) ch.port2.postMessage(0); continue; } L[k] = b[at * 2]; R[k] = b[at * 2 + 1]; if (++at === FRAMES) { at = 0; q.shift(); ch.port2.postMessage(b, [b.buffer]); } } }; n.connect(c.destination); go();
    }
    close() { const c = this.ctx; if (!c) return; this.ctx = null; this.send({ k: 'close' }); if (this.node) { if (this.node.port) this.node.port.postMessage(null); this.node.disconnect(); this.node.onaudioprocess = null; this.node = null; } c.close().catch(() => { }); }
}
