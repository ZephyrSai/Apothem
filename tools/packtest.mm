// Loads every pack level, plays it on autopilot with no window or sound, and reports script errors.
#include "../src/pack.hpp"
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <atomic>
using namespace apo;
int main(int argc, char** argv) {
    PackLibrary lib; std::vector<std::string> roots; for (int i = 2; i < argc; ++i) roots.push_back(argv[i]); lib.load(roots); float secs = (float)atof(argv[1]);
    struct R { std::string err; float t = 0, best = 0; int walls = 0, free = 0, msgs = 0, deaths = 0, inc = 0; }; std::vector<std::pair<int, float>> jobs;
    for (size_t i = 0; i < lib.levels.size(); ++i) for (float m : lib.levels[i].mults) jobs.push_back({(int)i, m});
    std::vector<R> res(jobs.size()); std::atomic<size_t> next{0}; std::vector<std::thread> th;
    for (int k = 0; k < 6; ++k) th.emplace_back([&] { for (size_t j; (j = next++) < jobs.size();) { R& r = res[j];
        for (int seed = 1; seed <= 3; ++seed) { Sim s(makePackLevel(lib, jobs[j].first), (uint64_t)seed, jobs[j].second, false); Autopilot bot; s.begin();
            while (!s.dead && s.seconds() < secs && s.totalSeconds() < secs * 3) { s.step(bot.think(s)); s.events.clear(); r.walls = std::max(r.walls, (int)s.walls.size()); r.free = std::max(r.free, (int)s.freeWalls.size()); r.msgs += !s.message.empty(); }
            r.best = std::max(r.best, (float)s.seconds()); r.inc = std::max(r.inc, s.ls.currentIncrements); if (r.err.empty()) r.err = s.dir->error; }
        // and once without dying, so late parts of the script run too
        Sim s(makePackLevel(lib, jobs[j].first), 9, jobs[j].second, true); s.begin(); while (!s.dead && s.totalSeconds() < 130) { s.step({(int8_t)(((s.ticks / 200) % 3) - 1), false, s.ticks % 300 == 0}); s.events.clear(); r.walls = std::max(r.walls, (int)s.walls.size()); }
        r.t = (float)s.seconds(); if (r.err.empty()) r.err = s.dir->error; } });
    for (auto& t : th) t.join();
    int bad = 0; for (size_t j = 0; j < jobs.size(); ++j) { auto& l = lib.levels[jobs[j].first]; R& r = res[j]; bad += !r.err.empty();
        printf("%-10s %-22.22s x%-4.2f autopilot best %5.1fs  full run %5.1fs  walls %4d free %3d inc %d %s\n", lib.packs[l.pack].name.c_str(), l.name.c_str(), jobs[j].second, r.best, r.t, r.walls, r.free, r.inc, r.err.c_str()); }
    printf("%zu level/difficulty pairs, %d with script errors\n", jobs.size(), bad);
}
