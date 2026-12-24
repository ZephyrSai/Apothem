// Prints what happens in every level, step by step, so the browser version can be compared with this one.
// trace <Packs> <seconds> <seed> [autopilot | random]      random: the same made-up key presses in both, so walls are touched in every way
#include "../src/levels.hpp"
#include "../src/pack.hpp"
#include <cstdio>
#include <cstdlib>
using namespace apo;
int main(int argc, char** argv) {
    PackLibrary lib; lib.load({argv[1]}); double secs = atof(argv[2]); uint64_t seed = strtoull(argv[3], nullptr, 10); bool random = argc > 4 && argv[4][0] == 'r', pilot = argc > 4 && !random;
    for (int c = 0; c < 2; ++c) for (int i = 0, n = c ? (int)lib.levels.size() : (int)kLevels.size(); i < n; ++i) for (float dm : {1.f, 1.35f}) {
        Sim s(c ? makePackLevel(lib, i) : makeLevel(i), seed, dm, true); Autopilot bot; s.begin(); printf("= %s %.2f\n", c ? lib.levels[(size_t)i].id.c_str() : kLevels[(size_t)i].id, dm); size_t before = 0; int spawned = 0, sounds = 0, hits = 0;
        while (s.seconds() < secs && s.ticks < secs * 400 && !s.dead) { Input in; if (pilot) in = bot.think(s); if (random) { uint32_t q = (uint32_t)(s.ticks / 40) * 2654435761u; in.move = (int8_t)((q >> 16) % 3) - 1; in.focus = (q >> 20) % 4 == 0; in.swap = (q >> 24) % 5 == 0; } s.step(in); if (s.walls.size() > before) spawned += (int)(s.walls.size() - before); before = s.walls.size(); sounds += (int)s.events.size(); hits += s.hitFlash == 1; s.events.clear();
            if (s.ticks % 60 == 0) { double a = 0, r = 0, f = 0; for (auto& w : s.walls) for (int k = 0; k < 4; ++k) a += w.ang[k], r += w.rad[k]; for (auto& w : s.freeWalls) if (w.alive) for (auto& p : w.p) f += std::abs(p.x) + std::abs(p.y); printf("%lld %zu %d %d %.4f %.3f %.3f %.4f %.4f %d %.5f %d %d\n", (long long)s.ticks, s.walls.size(), spawned, s.ls.sides, a, r, f, s.radius, s.rotation, sounds, s.angle, hits, (int)s.rng.s[0]); } }
        if (!s.dir->error.empty()) printf("error %s\n", s.dir->error.c_str()); }
}
