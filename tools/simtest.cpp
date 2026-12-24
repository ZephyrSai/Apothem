// Plays every original level with the autopilot, with no window and no sound, and reports how far it gets.
#include "../src/levels.hpp"
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <atomic>
using namespace apo;
int main(int argc, char** argv) {
    int seeds = argc > 1 ? atoi(argv[1]) : 8; float secs = argc > 2 ? (float)atof(argv[2]) : 90;
    struct Res { float t; int walls; int grazes; }; size_t L = kLevels.size();
    std::vector<Res> res(L * 2 * seeds); std::atomic<size_t> next{0}; std::vector<std::thread> th;
    for (int k = 0; k < 6; ++k) th.emplace_back([&] { for (size_t j; (j = next++) < res.size();) {
        size_t lv = j / (2 * seeds); int hard = (j / seeds) % 2, sd = j % seeds; Sim s(makeLevel((int)lv), 1000 + sd * 77 + lv, hard ? 1.35f : 1.f, false); Autopilot bot; s.begin(); size_t mw = 0;
        while (!s.dead && s.seconds() < secs) { s.step(bot.think(s)); s.events.clear(); mw = std::max(mw, s.walls.size()); } res[j] = {(float)s.seconds(), (int)mw, s.grazes}; } });
    for (auto& t : th) t.join();
    for (size_t lv = 0; lv < L; ++lv) for (int h = 0; h < 2; ++h) { float mn = 1e9, sum = 0; int full = 0, mw = 0, gz = 0;
        for (int i = 0; i < seeds; ++i) { Res r = res[(lv * 2 + h) * seeds + i]; mn = std::min(mn, r.t); sum += r.t; full += r.t >= secs; mw = std::max(mw, r.walls); gz += r.grazes; }
        printf("%-14s %-12s survived %d/%d  shortest %5.1fs  mean %5.1fs  max walls %3d  close calls/run %d\n", kLevels[lv].name, h ? "overexposed" : "normal", full, seeds, mn, sum / seeds, mw, gz / seeds); }
}
