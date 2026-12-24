// Builds the browser version: one index.html with everything inside, plus icons and the files that let phones install it.
// node build.mjs            the real page, in ../docs, which GitHub Pages serves
// node build.mjs --test     a copy in .test/ with a pretend sound device, for checks. It can never make a sound.
// Uses nothing but Node; no packages.
import fs from 'fs'; import path from 'path'; import zlib from 'zlib'; import { createHash } from 'crypto'; import { fileURLToPath } from 'url'; import { readPacks } from './packs.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), src = path.join(here, 'src'), out = process.argv.includes('--test') ? path.join(here, '.test') : path.join(here, '../docs'), read = f => fs.readFileSync(path.join(src, f), 'utf8'), tidy = t => t.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//')).join('\n');
const id = f => 'm_' + path.basename(f, '.js');
// Each file becomes a function that returns its exports, so names never clash.
async function join(entry) {
    const parts = [], seen = new Set(), add = async f => {
        if (seen.has(f)) return; seen.add(f); let t = read(f); const heads = []; for (const m of [...t.matchAll(/^import \{([^}]+)\} from '\.\/([\w.]+)';.*$/gm)]) { await add(m[2]); heads.push(`const {${m[1].trim()}}=${id(m[2])};`); t = t.replace(m[0], ''); } if (/^import /m.test(t)) throw new Error('unexpected import in ' + f);
        const out = f === entry ? [] : Object.keys(await import(path.join(src, f))); parts.push(`${f === entry ? '' : `const ${id(f)}=`}(()=>{"use strict";${heads.join('')}\n${tidy(t.replace(/\bexport (?=(const|class|function|async|let) )/g, ''))}\nreturn{${out.join(',')}};})();`);
    }; await add(entry); return parts.join('\n');
}
const safe = t => t.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--'), tracks = fs.readFileSync(path.join(here, '../src/tracks.inc'), 'utf8').replace(/^R"TRACKS\(\r?\n/, '').replace(/\)TRACKS"\s*$/, ''), packs = readPacks(path.join(here, '../Packs'));
const js = await join('main.js'), worker = await join('worker.js');
const test = process.argv.includes('--test'), tag = (n, type, t) => `<script type="${type}" id="${n}">${t}</script>`; let html = read('page.html').replace('/*CSS*/', () => read('page.css').replace(/\/\*[^*]*\*\//g, '').replace(/\n+/g, '')).replace('<!--DATA-->', () => [tag('d-packs', 'application/json', JSON.stringify(packs).replace(/</g, '\\u003c')), tag('d-tracks', 'text/plain', tracks.split('\n').filter(l => l && l[0] !== '#').join('\n')), tag('d-worker', 'text/plain', safe(worker))].join('\n')).replace('/*JS*/', () => safe(js)).replace('<!--HEAD-->', () => test ? `<script>${read('../test-page.js')}</script>` : '<link rel="manifest" href="app.webmanifest">');
fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'index.html'), html); for (const f of ['icon-192.png', 'icon-512.png', 'card.jpg']) fs.copyFileSync(path.join(src, f), path.join(out, f));
fs.writeFileSync(path.join(out, 'app.webmanifest'), JSON.stringify({ name: 'Apothem', short_name: 'Apothem', start_url: './', scope: './', display: 'fullscreen', orientation: 'landscape', background_color: '#050507', theme_color: '#050507', categories: ['games'], icons: [192, 512].map(s => ({ src: `icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' })) }));
fs.writeFileSync(path.join(out, 'sw.js'), read('sw.js').replace('VERSION', createHash('sha256').update(html).digest('hex').slice(0, 12))); fs.writeFileSync(path.join(out, 'licences.txt'), read('licences.txt') + '\n\n' + fs.readFileSync(path.join(here, '../Packs/OPEN-HEXAGON-LICENSE.txt'), 'utf8')); fs.writeFileSync(path.join(out, '.nojekyll'), '');
const music = path.join(here, '../res/music'), to = path.join(out, 'music'); fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(music, to, { recursive: true });
console.log(`index.html ${(html.length / 1024).toFixed(0)} KB, ${(zlib.gzipSync(html, { level: 9 }).length / 1024).toFixed(0)} KB as sent over the network`);
