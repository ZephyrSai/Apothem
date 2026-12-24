// Apothem for the browser - the player's own copies of Open Hexagon's songs. They stay on this device, in the browser's own storage, and are never sent anywhere.
const stem = n => n.replace(/^.*[\/\\]/, '').replace(/\.[^.]*$/, '').toLowerCase();
const run = (mode, f) => new Promise((ok, no) => { const r = indexedDB.open('apothem', 1); r.onupgradeneeded = () => r.result.createObjectStore('songs'); r.onerror = () => no(r.error); r.onsuccess = () => { const db = r.result, t = db.transaction('songs', mode), out = f(t.objectStore('songs')); t.oncomplete = () => { db.close(); ok(out && out.result); }; t.onabort = t.onerror = () => { db.close(); no(t.error); }; }; });
export class Songs {
    constructor(lib) { this.want = new Map(); this.have = new Map(); for (const p of lib.packs) for (const m of Object.values(p.music)) this.want.set(stem(m.file), m); }
    find(m) { return m && this.have.get(stem(m.file)) || null; }
    async load() { try { const got = {}; await run('readonly', s => { got.k = s.getAllKeys(); got.v = s.getAll(); }); got.k.result.forEach((k, i) => { const v = got.v.result[i]; if (this.want.has(k)) this.have.set(k, new Blob([v.data], { type: v.type })); }); } catch { /* storage switched off: songs can still be added for this visit */ } return this.have.size; }
    // Files are recognised by name, so "arcadia.ogg" and "Arcadia.mp3" both belong to the level that asks for arcadia.
    async add(files) { const good = []; for (const f of files) { const k = stem(f.name); if (this.want.has(k)) good.push([k, f]); } let kept = true; if (good.length) try { const own = await Promise.all(good.map(async ([k, f]) => [k, { data: await f.arrayBuffer(), type: f.type || 'audio/ogg' }])); for (const [k, v] of own) this.have.set(k, new Blob([v.data], { type: v.type })); await run('readwrite', s => { for (const [k, v] of own) s.put(v, k); }); } catch { kept = false; } return { added: good.length, others: files.length - good.length, kept }; }
    async clear() { this.have.clear(); try { await run('readwrite', s => { s.clear(); }); } catch { /* nothing stored */ } }
}
