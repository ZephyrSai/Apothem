#!/bin/zsh
# Builds Apothem.app next to this script. Needs Xcode and `brew install luajit`.
set -e; cd "${0:A:h}"; J=$(brew --prefix luajit 2>/dev/null || echo /opt/homebrew/opt/luajit); O=.build; mkdir -p $O
F=(-std=c++20 -O2 -flto -fobjc-arc -fno-rtti -fvisibility=hidden -mmacosx-version-min=26.0 -DNDEBUG -Wno-deprecated-anon-enum-enum-conversion -I$J/include/luajit-2.1); pids=()
for f in sim.cpp levels.cpp view.cpp game.cpp tracks.cpp synth.cpp pack.mm render.mm audio.mm app.mm; do X=(); [[ $f = synth.cpp || $f = tracks.cpp ]] && X=(-O3 -ffast-math -fno-finite-math-only); clang++ $F $X -c src/$f -o $O/$f.o & pids+=$!; done
(xcrun metal -std=metal3.1 -O2 -c src/shaders.metal -o $O/shaders.air && xcrun metallib $O/shaders.air -o $O/default.metallib) & pids+=$!
for p in $pids; do wait $p; done
A=$O/Apothem.app; rm -rf $A; mkdir -p $A/Contents/MacOS $A/Contents/Resources
clang++ $F $O/*.o $J/lib/libluajit-5.1.a -Wl,-dead_strip -framework AppKit -framework Metal -framework QuartzCore -framework CoreText -framework AudioToolbox -framework CoreAudio -weak_framework GameController -o $A/Contents/MacOS/Apothem
strip -x $A/Contents/MacOS/Apothem; cp res/Info.plist $A/Contents/; cp $O/default.metallib res/Apothem.icns res/NOTICES.txt $A/Contents/Resources/; cp -R Packs $A/Contents/Resources/Packs; cp -R res/music $A/Contents/Resources/music
codesign -s - --force --options runtime $A 2>/dev/null; rm -rf Apothem.app; mv $A Apothem.app; du -sh Apothem.app
