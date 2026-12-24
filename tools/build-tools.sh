#!/bin/zsh
# Builds the test tools into the folder given as the first argument.
set -e; cd "${0:A:h}/../src"; O=${1:?output folder}; mkdir -p $O; J=/opt/homebrew/opt/luajit
F=(-std=c++20 -O2 -fobjc-arc -mmacosx-version-min=26.0 -I$J/include/luajit-2.1); pids=()
for f in sim.cpp levels.cpp view.cpp game.cpp tracks.cpp synth.cpp pack.mm render.mm; do X=(); [[ $f = synth.cpp || $f = tracks.cpp ]] && X=(-O3 -ffast-math -fno-finite-math-only)
  if [[ ! -e $O/$f.o || -n $(find . -newer $O/$f.o \( -name '*.hpp' -o -name '*.inc' -o -name $f \) | head -1) ]]; then clang++ $F $X -c $f -o $O/$f.o & pids+=$!; fi; done
for p in $pids; do wait $p; done
if [[ ! -e $O/default.metallib || shaders.metal -nt $O/default.metallib ]]; then xcrun metal -std=metal3.1 -O2 -c shaders.metal -o $O/s.air && xcrun metallib $O/s.air -o $O/default.metallib; fi
L=($J/lib/libluajit-5.1.a -framework Foundation -framework AppKit -framework Metal -framework QuartzCore -framework CoreText -framework AudioToolbox -framework CoreAudio -framework AVFAudio)
for t in ${@:2}; do clang++ $F ../tools/$t.mm $O/*.o $L -o $O/$t; done
