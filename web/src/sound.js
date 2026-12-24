// Apothem for the browser - sound output. A worker plays a few hundredths of a second ahead; the browser's audio
// thread only copies finished blocks. The output is closed, not just silent, whenever nothing can be heard.
export const FRAMES = 256;
const clamp4 = v => Math.min(4, Math.max(0.25, v));
const clock = () => (performance.timeOrigin + performance.now()) / 1000;
// ---- runs on the audio thread: copies, and eases in and out over 5 thousandths of a second so that nothing ever clicks
const COPY = `registerProcessor('apothem', class extends AudioWorkletProcessor { constructor() { super(); this.q = []; this.b = null; this.at = 0; this.g = this.l = this.r = 0; this.end = false; this.port.onmessage = e => { if (e.data) { this.p = e.data; this.p.onmessage = m => { this.began = true; this.q.push(m.data); }; } else this.end = true; }; }
process(i, o) { const L = o[0][0], R = o[0][1] || L; let dry = false; for (let k = 0; k < L.length; ++k) { if (!this.b) { this.b = this.q.shift() || null; this.at = 0; } const b = this.b; this.g = b && !this.end ? Math.min(1, this.g + 1 / 240) : Math.max(0, this.g - 1 / 240); if (b) { this.l = b[this.at * 2]; this.r = b[this.at * 2 + 1]; if (++this.at === ${FRAMES}) { this.p.postMessage(b, [b.buffer]); this.b = null; } } else dry = true; L[k] = this.l * this.g; R[k] = this.r * this.g; } if (dry && this.began && !this.end) this.p.postMessage(0); return !(this.end && this.g <= 0); } });`;

export class Sound {
    constructor(workerUrl, tracks) { this.closedAt = -1e9; this.el = this.next = this.file = this.bad = null; this.url = ''; this.vol = 0; this.speed = 1; this.songOn = this.shy = false;
        this.ctx = null; this.node = null; this.playing = false; this.allowed = true; this.touched = false; this.gain = 0.7; this.fx = 0.8; this.lastFx = this.lastWant = -9; this.lastSync = 0; this.curves = new Map(); this.have = []; this.want = ''; this.job = null;
        try { this.w = new Worker(workerUrl); this.w.onmessage = e => { if (e.data.k === 'curves') this.curves.set(e.data.id, e.data.c); if (this.took) this.took(); }; this.send({ k: 'tracks', text: tracks }); } catch { this.w = null; }
    }
    send(m, t) { if (this.w) this.w.postMessage(m, t || []); }
    music(id, bpm, beat, fade, from) { if (this.songOn) { this.songOn = false; this.next = null; this.ease(); } this.playing = true; this.lastSync = 0; this.send({ k: 'track', id, bpm, beat, fade, from, at: clock() }); this.load(id); }
    // Fetches a track when a level needs it and keeps the last two.
    async load(id) {
        this.want = id; if (!this.w || this.have.includes(id) || this.job && this.job.id === id) return; if (this.job) this.job.stop.abort(); const job = this.job = { id, stop: new AbortController() }, late = () => this.job !== job;
        try {
            const a = await fetch(`music/${id}.mp3`, { signal: job.stop.signal }); if (!a.ok) throw 0; const file = await a.arrayBuffer(), Off = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext; if (late()) return;
            const c = this.off ||= new Off(2, 1, 44100), b = await new Promise((ok, no) => { const p = c.decodeAudioData(file, ok, no); if (p && p.catch) p.catch(no); }), n = b.length, step = 132300; if (late()) return; while (this.have.length > 1) this.send({ k: 'drop', id: this.have.shift() });
            for (let i = 0; i < n; i += step) { const m = Math.min(step, n - i), l = new Float32Array(m), r = new Float32Array(m); b.copyFromChannel(l, 0, i); b.copyFromChannel(r, b.numberOfChannels > 1 ? 1 : 0, i); this.send({ k: 'pcm', id, i, n, l, r, last: i + m >= n }, [l.buffer, r.buffer]); await new Promise(r => { this.took = r; }); if (late()) return; } this.have.push(id);
        } catch { /* no connection, or a newer track is wanted: the game plays on */ } finally { if (!late()) this.job = null; }
    }
    sync(beat, rate, open, dying) { this.playing = true; const t = clock(), key = `${rate.toFixed(2)}${open.toFixed(2)}${dying}`; if (key === this.key && t - this.lastSync < 0.1) return; this.key = key; this.lastSync = t; this.send({ k: 'sync', beat, rate, open, dying, at: t }); }
    // The player's own songs are streamed by the browser straight from the file, so a long one takes no more memory than a short one.
    // Faster and slower move the pitch along, as in Open Hexagon.
    song(file, at, speed) { this.stop(); this.next = { file, at, speed }; this.songOn = true; this.ease(); }
    hum(rate) { if (!this.songOn) { this.songOn = true; this.ease(); } const a = this.el, r = clamp4(this.speed * rate); if (a && !this.next && Math.abs(a.playbackRate - r) > 0.004) a.playbackRate = r; }
    ease() {        // runs only while the loudness is changing
        clearTimeout(this.easing); const loud = this.allowed && this.songOn && this.gain > 0.001, goal = loud && !this.next ? this.gain * 0.8 : 0; let a = this.el; const v = this.vol = goal > this.vol ? Math.min(goal, this.vol + 0.08) : Math.max(goal, this.vol - 0.10); if (a) a.volume = v;
        if (v <= 0 && a && !loud && !a.paused) a.pause();
        if (v <= 0 && loud && this.next) {
            const n = this.next; this.next = null; if (!a) { a = this.el = new Audio(); a.loop = true; a.onerror = () => { if (this.songOn && this.bad) this.bad(this.file); }; } a.volume = 0; a.preservesPitch = a.webkitPreservesPitch = false; this.speed = n.speed; const go = () => { a.currentTime = n.at; };
            if (this.file !== n.file) { a.pause(); if (this.url) URL.revokeObjectURL(this.url); this.file = n.file; a.onloadedmetadata = go; a.src = this.url = URL.createObjectURL(n.file); } else if (a.readyState) go(); else a.onloadedmetadata = go; a.defaultPlaybackRate = a.playbackRate = clamp4(n.speed); this.play();
        } else if (loud && !this.next && a && a.paused) this.play(); if (loud ? this.next || v !== goal || a && !a.paused && v < this.gain * 0.8 : v > 0) this.easing = setTimeout(() => this.ease(), 14);
    }
    play() { const p = this.el.play(); if (p) p.catch(() => { this.shy = true; }); }        // some browsers want a tap first; the next one starts it
    stop() { if (this.songOn) { this.songOn = false; this.next = null; this.ease(); } if (!this.playing) return; this.playing = false; this.key = ''; this.send({ k: 'stop' }); this.tick(); }
    sfx(s, v = 0) { if (this.fx <= 0.001) return; this.lastFx = clock(); this.tick(); this.send({ k: 'sfx', s, v }); }
    gains(m, f) { this.gain = m; this.fx = f; if (this.songOn) this.ease(); this.send({ k: 'gains', music: m, sfx: f }); }
    allow(on) { this.allowed = on; if (!on) { this.close(); if (this.el) { this.vol = 0; this.el.pause(); } } else if (this.songOn) this.ease(); }
    // Browsers only allow sound after a tap or a key press; phones ask for a fresh one each time the output reopens.
    gesture() { this.touched = true; this.tick(); if (this.shy) { this.shy = false; if (this.songOn) this.ease(); } if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => { }); }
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
        const n = this.node = c.createScriptProcessor(1024, 0, 2), q = []; let at = 0, g = 0, l = 0, r = 0; ch.port2.onmessage = m => q.push(m.data);       // older browsers and plain http pages
        n.onaudioprocess = e => { const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1); for (let k = 0; k < L.length; ++k) { const b = q[0]; g = b && !n.end ? Math.min(1, g + 1 / 240) : Math.max(0, g - 1 / 240); if (b) { l = b[at * 2]; r = b[at * 2 + 1]; if (++at === FRAMES) { at = 0; q.shift(); ch.port2.postMessage(b, [b.buffer]); } } else if (k % 256 === 0) ch.port2.postMessage(0); L[k] = l * g; R[k] = r * g; } }; n.connect(c.destination); go();
    }
    // Fades to nothing first, on the audio thread, then lets the device go. Cutting it off at full volume is what makes speakers crackle.
    // Closing the tab cuts the sound wherever it is, which can crackle. Holding the page for a few hundredths of a second lets it fade out first.
    leave() { this.close(); if (this.el) this.el.pause(); while (performance.now() - this.closedAt < 40); }
    close() { const c = this.ctx, n = this.node; if (!c) return; this.ctx = this.node = null; if (n) { n.end = true; if (n.port) { n.port.postMessage(null); this.closedAt = performance.now(); } } this.send({ k: 'close' }); setTimeout(() => { if (n) { n.disconnect(); n.onaudioprocess = null; } c.close().catch(() => { }); }, n ? 90 : 0); }
}
