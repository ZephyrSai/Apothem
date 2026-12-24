// Apothem for the browser - start-up.
import { Library } from './pack.js';
import { Sound } from './sound.js';
import { Game } from './game.js';
import { readSongs } from './songs.js';

const data = id => document.getElementById(id).textContent, sound = globalThis.apothemSound || new Sound(URL.createObjectURL(new Blob([data('d-worker')], { type: 'text/javascript' })), data('d-songs'));
globalThis.apothem = new Game(new Library(JSON.parse(data('d-packs'))), sound, readSongs(data('d-songs')));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
