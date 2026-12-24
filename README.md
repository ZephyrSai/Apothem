# Apothem

A reflex game for the browser and the Mac. You are a point of light inside a closing iris; stay in the gaps.
It has eleven levels of its own and also plays 22 levels from the Open Hexagon packs, each with its own song.

**[Play it in your browser](https://zephyrsai.github.io/Apothem/)** on a phone, tablet or computer, or
**[download the Mac app](https://github.com/ZephyrSai/Apothem/releases/latest)**.

![Two Apothem levels, the level menu, and an Open Hexagon level](images/apothem.jpg)

The game has strong motion and flashing light. The first screen asks how much you want, and every effect has its own switch.

## Levels that evolve

About every ten seconds a level moves up a stage, on the beat. The song builds up, goes quiet for a moment, then drops into
a new part, often in a higher key. At the same instant the room flashes, spins and settles into a new lean, shape and colour, and
the new stage is called out on screen.

In between, the camera circles the room, the floor and walls bend into tunnels and domes, and the drums, bass and melody
drive the light, the walls and the camera. What you see never changes what you hit: the ring the player moves on stays flat.

Every part of this has its own switch under Settings, Trip, and the "Still" preset turns off the flashes and most of the motion.

## Installing the Mac app

It needs macOS 26 or later on Apple silicon.

1. Unzip `Apothem.zip` and move **Apothem** to Applications.
2. Open it. It is not notarized by Apple, so macOS blocks it the first time. Go to System Settings, Privacy & Security,
   scroll down and choose **Open Anyway**.

## Controls

| Keys | What they do |
|---|---|
| ← → or A D | Move |
| Shift | Move slowly |
| Space or ↑ | Jump to the far side, in levels that allow it |
| ↓ or S (hold) | Slow time, once close calls have charged the ring (Apothem levels) |
| Esc | Pause |
| Space, after a run | Start again |
| R | Watch your last run, or your best run from the menu |
| Tab | Switch between Apothem levels and Open Hexagon |
| , | Settings |
| F | Full screen (not during a run) |

Mouse buttons also move left and right, and game controllers work.

## Your own Open Hexagon packs

Settings, Extras, "Open Hexagon packs" opens a folder. Put version 2.1 packs there and reopen the game.
If a pack includes its music, the game uses it. Pack shaders are not run, and packs made for
versions 1.92 and 2.0 do not load.

## Music

Every level has its own song, written for this game and played live, so there are no music files in the app.
Each song has a hook, a chorus over the same chords, a riff, and a last part where hook and chorus play together. A run starts
on a random part and moves on each time the level evolves.

The tunes are written in `tools/compose.py`, which makes `src/songs.inc`; `node tools/level-songs.mjs --write` then measures every
song and evens out the loudness, without playing anything aloud. The instruments are in `src/synth.cpp`.

If you own Open Hexagon, you can hear its original songs on its levels: Settings, Sound, "Your own copies"
opens a folder, and any of its `.ogg` files you put there are used at once.

## Browser version

`docs/index.html` is the whole game in one page: same levels, same songs, same settings. It is
[online here](https://zephyrsai.github.io/Apothem/), and it also works if you just double-click the file. On a phone
you can add it to the home screen and play offline.

| Touch | What it does |
|---|---|
| Hold the left or right half | Move |
| Flick up, or JUMP | Jump to the far side, in levels that allow it |
| Hold SLOW | Slow time, once charged |
| Swipe the level wheel | Choose a level |

The FULL SCREEN button in the corner, the F key and Settings, Graphics all fill the screen. iPhones do not let a web page do
that, so there the button explains how to add the game to the home screen, where it does fill the screen.

On phones the game is made to be played sideways. Android phones lock it sideways when you press PLAY; iPhones do not
allow that, so holding one upright shows a reminder, with a button to play upright anyway. Turning the phone during a
run pauses it. Settings, Extras, "Sideways on phones" switches this off.

The controls on screen follow what you use: touch the screen and the buttons appear, press a key or use a mouse or
controller and they go away. Keys, mouse and controllers work as on the Mac.
Your own packs and your own music files are Mac only.

It is plain JavaScript and WebGL 2 with no libraries. After changing anything in `web/src`, run `node web/build.mjs`.
`node web/build.mjs --test` makes a silent copy in `web/.test` for checks, and `web/compare.mjs` checks the rules
against the Mac version.

## Building it

- Mac app: install Xcode and `brew install luajit`, then run `./build.sh`.
- Browser version: `node web/build.mjs`.

## Where things are

- Scores, settings and replays: `~/Library/Application Support/Apothem`
- Licences: `res/NOTICES.txt`, and `docs/licences.txt` for the browser version
- Mac tests: `tools/build-tools.sh <folder> gametest audiotest shots`. None of them opens real sound.
