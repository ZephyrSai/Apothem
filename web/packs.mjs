// Collects the bundled level packs into one object, without changing any script.
import fs from 'fs'; import path from 'path';
const loose = t => JSON.parse(t.replace(/^\uFEFF/, '').replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s || '').replace(/("(?:\\.|[^"\\])*")|,(\s*[}\]])/g, (_, s, e) => s || e));
export function readPacks(root) {
    const out = []; for (const f of fs.readdirSync(root).sort()) {
        const dir = path.join(root, f), pj = path.join(dir, 'pack.json'); if (!fs.existsSync(pj)) continue; const j = loose(fs.readFileSync(pj, 'utf8')), p = { disamb: j.disambiguator || '', name: j.name || '', author: j.author || '', priority: typeof j.priority === 'number' ? j.priority : 100, styles: {}, music: {}, levels: [], scripts: {} };
        const each = (sub, fn) => { const d = path.join(dir, sub); if (fs.existsSync(d)) for (const n of fs.readdirSync(d).sort()) if (n.endsWith('.json')) fn(loose(fs.readFileSync(path.join(d, n), 'utf8'))); };
        each('Styles', d => { p.styles[d.id] = d; }); each('Music', d => { p.music[d.id] = { name: d.name, author: d.author, file: d.file_name || d.id + '.ogg', segments: (d.segments || []).map(s => +s.time || 0) }; }); each('Levels', d => { if (d.selectable !== false) p.levels.push(d); });
        const walk = (d, rel) => { if (fs.existsSync(d)) for (const n of fs.readdirSync(d).sort()) { const q = path.join(d, n); if (fs.statSync(q).isDirectory()) walk(q, rel + n + '/'); else if (n.endsWith('.lua')) p.scripts[rel + n] = fs.readFileSync(q, 'utf8').replace(/^\uFEFF/, ''); } }; walk(path.join(dir, 'Scripts'), 'Scripts/'); out.push(p);
    } return out;
}
