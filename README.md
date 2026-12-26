# Apothem

A reflex game for the browser and the Mac. You are a point of light inside a closing iris; stay in the gaps.
It has twelve levels of its own and also plays 22 levels from the Open Hexagon packs, set to
chiptune and club tracks by Eric Skiff and Shane Ivers.

**[Play it in your browser](https://zephyrsai.github.io/Apothem/)** on a phone, tablet or computer, or
**[download the Mac app](https://github.com/ZephyrSai/Apothem/releases/latest)**.

![Two Apothem levels, the level menu, and an Open Hexagon level](images/apothem.jpg)

The game has strong motion and flashing light. The first screen starts on "Full", with every effect on, and offers two calmer choices. Every effect also has its own switch.
If flashing light can affect you, choose "Still" and stay off the Open Hexagon levels: some of them flash strongly by design.

## Levels that evolve

About every ten seconds a level moves up a stage, on the beat. The music dips for a moment, and as it comes back the room glows, turns and settles into a new lean, shape and colour, and
the new stage is called out on screen.

A level starts almost flat, so it is easy to read. With each stage the camera leans over further and the floor and walls bend more, into
tunnels and domes. The whole field swells softly on the main beats, and the light follows. What you see never changes what you hit: the ring the player moves on stays flat.

Every part of this has its own switch under Settings, Trip, and the "Still" preset turns off the added flashes and most of the motion.

## Open Hexagon levels

These play as they do in Open Hexagon 2.1: the same movement, wall contact, jumps, camera, pulse, colours and depth, with the time and the
level's own lines in the corner. A crash restarts at once with Space, and holding Space jumps again as soon as the level allows it.
None of Apothem's bending, circling or echo effects are used on them.

Their original songs belong to their artists and are not included. If you own Open Hexagon, you can add your copies under Settings, Sound:
in the browser choose the files, and on the Mac put them in the folder it opens. The songs are in the `Music` folder of each Open Hexagon pack
and are recognised by name. They stay on your device. Until then these levels use tracks from this game.

**Colonnade**, one of Apothem's own levels, is a tribute to Open Hexagon's Arcadia: a tunnel between pillars of light.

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
| Space | Jump to the far side, in levels that allow it (↑ too, in Apothem levels) |
| ↓ or S (hold) | Slow time, once close calls have charged the ring (Apothem levels) |
| Esc, Q or Backspace | Pause, or go back a screen |
| Space, after a run | Start again |
| R | Watch your last run, or your best run from the menu. In Open Hexagon levels, start again at any time (so does ↑) |
| Y | Watch the run that just ended, in Open Hexagon levels |
| Tab | Switch between Apothem levels and Open Hexagon |
| , | Settings |
| F | Full screen (not during a run) |

Mouse buttons also move left and right (the middle one jumps in Open Hexagon levels), and game controllers work.

## Your own Open Hexagon packs

Settings, Extras, "Open Hexagon packs" opens a folder. Put version 2.1 packs there and reopen the game.
If a pack includes its music, the game uses it. Pack shaders are not run, and packs made for
versions 1.92 and 2.0 do not load.

## Music

The tracks are by two artists who share their work under the
[Creative Commons Attribution 4.0 licence](https://creativecommons.org/licenses/by/4.0/):

- **Eric Skiff**, from *Resistor Anthems*, available at [EricSkiff.com/music](http://EricSkiff.com/music):
  Underclocked (underunderclocked mix), Chibi Ninja, We're the Resistors, Ascending,
  Arpanauts, Digital Native, Behind the waterfall lies the beginning, There's a Power Here.
- **Shane Ivers**, [silvermansound.com](https://www.silvermansound.com):
  [80s Motivational Chiptune](https://www.silvermansound.com/free-music/80s-motivational-chiptune),
  [Broke](https://www.silvermansound.com/free-music/broke),
  [ChipStep](https://www.silvermansound.com/free-music/chipstep),
  [Factory Madness](https://www.silvermansound.com/free-music/factory-madness),
  [Mercury](https://www.silvermansound.com/free-music/mercury),
  [Pulsar](https://www.silvermansound.com/free-music/pulsar),
  [Robotertanz](https://www.silvermansound.com/free-music/robotertanz),
  [Seismic](https://www.silvermansound.com/free-music/seismic),
  [Slam](https://www.silvermansound.com/free-music/slam),
  [Xenon Sentry](https://www.silvermansound.com/free-music/xenon-sentry).

Changes made for this game: each track was cut to a loop, its loudness was evened out, and it was saved again as MP3. While
playing, the game changes the speed slightly to match each level's tempo. The artists have not endorsed this game.

Each level is matched to one track, and the menu shows which. Levels that share a track start at different places in it. The game listens
to each track once, when it loads, to find the bass hits, drums and melody that move the picture.

`node tools/tracks.mjs <folder with the originals>` cuts the loops and writes `src/tracks.inc`, which also holds the list of levels and tracks.

If you own Open Hexagon, you can hear its original songs on its levels: Settings, Sound, "Your own copies"
opens a folder, and any of its `.ogg` files you put there are used at once.

## Browser version

`docs/index.html` is the whole game in one page: same levels, same settings, with the tracks next to it in `docs/music`. It is
[online here](https://zephyrsai.github.io/Apothem/). It also opens if you just double-click the file, but without music. On a phone
you can add it to the home screen and play offline, with every track you have already heard.

| Touch | What it does |
|---|---|
| Slide a thumb left or right | Turn the pointer, exactly as far as you slide |
| Tap, flick up, or JUMP | Jump to the far side, in levels that allow it |
| Hold SLOW | Slow time, once charged |
| Swipe the level wheel | Choose a level |

The FULL SCREEN button in the corner, the F key and Settings, Graphics all fill the screen. iPhones do not let a web page do
that, so there the button explains how to add the game to the home screen, where it does fill the screen.
Safari and Firefox leave full screen whenever you press Esc, so use Q there to go back.

The game draws as many frames as the browser allows. Safari on a Mac stops at 60 a second unless you turn off
"Prefer Page Rendering Updates near 60fps" under Settings, Feature Flags; Chrome, Edge and Opera follow the screen.

Settings, Touch sets how far a slide turns, moves the buttons to the other side, or brings back holding the left or
right half of the screen to turn. The pause screen switches between the two as well. Holding starts gently, so a tap is a
nudge. Both press only what a keyboard has, so scores and replays work the same.

On phones, Apothem levels are a little easier: patterns leave slightly more time, tighten later, and forgive a touch on the
very edge of a wall. Settings, Touch, "Easier on phones" turns that off. Open Hexagon levels always play as in the original.

On phones the game is made to be played sideways. Android phones lock it sideways when you press PLAY; iPhones do not
allow that, so holding one upright shows a reminder, with a button to play upright anyway. Turning the phone during a
run pauses it. Settings, Touch, "Sideways on phones" switches this off.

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
