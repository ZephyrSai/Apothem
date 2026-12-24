// Apothem for the browser - start-up.
import { Library } from './pack.js';
import { Sound } from './sound.js';
import { Game } from './game.js';
import { readTracks } from './tracks.js';

const data = id => document.getElementById(id).textContent, sound = globalThis.apothemSound || new Sound(URL.createObjectURL(new Blob([data('d-worker')], { type: 'text/javascript' })), data('d-tracks'));
globalThis.apothem = new Game(new Library(JSON.parse(data('d-packs'))), sound, readTracks(data('d-tracks')));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => {
    // A page left open for hours learns about a newer version when you come back to it, and moves to it from the menu.
    const old = !!navigator.serviceWorker.controller; let last = Date.now(), due = false; const go = () => { if (due && ['menu', 'welcome'].includes(apothem.screen) && !document.fullscreenElement) { apothem.save(); location.reload(); } };
    navigator.serviceWorker.addEventListener('controllerchange', () => { due = old; go(); }); setInterval(go, 3000); document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 600000) { last = Date.now(); r.update().catch(() => { }); } });
}).catch(() => { });
