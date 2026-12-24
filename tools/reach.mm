// Proof of fairness: follows every angle a player could be at, step by step, using the real collision
// shapes. If any angle is still alive at the end, a perfect player survives. No window, no sound.
#include "../src/pack.hpp"
#include <atomic>
#include <bitset>
#include <cstdio>
#include <cstdlib>
#include <thread>
using namespace apo;
constexpr int B = 720;
int main(int argc, char** argv) {
    PackLibrary lib; lib.load({argv[2]}); float secs = (float)atof(argv[1]); uint64_t seed = argc > 4 ? (uint64_t)atoi(argv[4]) : 5; std::string only = argc > 5 ? argv[5] : "";
    std::vector<std::pair<int, float>> jobs; for (size_t i = 0; i < lib.levels.size(); ++i) if (only.empty() || lib.levels[i].name == only) for (float m : lib.levels[i].mults) if (m <= 1.0f || argc > 3) jobs.push_back({(int)i, m});
    std::vector<float> res(jobs.size()); std::atomic<size_t> next{0}; std::vector<std::thread> th;
    for (int k = 0; k < 8; ++k) th.emplace_back([&] { for (size_t j; (j = next++) < jobs.size();) {
        Sim s(makePackLevel(lib, jobs[j].first), seed, jobs[j].second, true); s.begin(); std::vector<std::bitset<B>> wait(1); wait[0].set(); bool gone = false;
        while (s.seconds() < secs && s.totalSeconds() < secs * 2) {
            s.step({}); s.events.clear(); float R = s.radius; std::bitset<B> hit;
            auto mark = [&](const V2* p) { float mn = 1e9f, mx = 0; for (int i = 0; i < 4; ++i) { float d = std::hypot(p[i].x, p[i].y); mn = std::min(mn, d); mx = std::max(mx, d); }
                (void)mn; if (mx < R) return;
                for (int b = 0; b < B; ++b) { if (hit[b]) continue; V2 q = polar(b * kTau / B, R); bool in = false; for (int i = 0, o = 3; i < 4; o = i++) if ((p[i].y > q.y) != (p[o].y > q.y) && q.x < (p[o].x - p[i].x) * (q.y - p[i].y) / (p[o].y - p[i].y) + p[i].x) in = !in; if (in) hit.set(b); } };
            for (auto& w : s.walls) { if (std::min(w.rad[0], w.rad[1]) * 0.45f > R) continue; V2 p[4]; for (int i = 0; i < 4; ++i) p[i] = polar(w.ang[i], w.rad[i]); mark(p); }
            for (auto& w : s.freeWalls) if (w.alive && w.collide) mark(w.p);
            // Every angle is tracked together with how long until the next jump, so jumps can come at any moment.
            std::bitset<B> free = ~hit; bool curl = false; for (auto& w : s.walls) curl |= w.curve.v != 0;
            auto walk = [&](const std::bitset<B>& from) { std::bitset<B> n = from & free; if (curl) n |= ((from << 2) | (from >> (B - 2)) | (from >> 2) | (from << (B - 2))) & free; for (int m = 0; m < 4; ++m) n |= ((n << 1) | (n >> (B - 1)) | (n >> 1) | (n << (B - 1))) & free; return n; };
            const int C = s.ls.swapEnabled ? std::clamp((int)std::ceil(s.swapCooldown() * 4) + 1, 1, 400) : 0; if ((int)wait.size() < C + 1) wait.resize((size_t)C + 1);
            std::bitset<B> ready = wait[0], jumped = ready; for (size_t c = 0; c + 1 < wait.size(); ++c) wait[c] = walk(wait[c + 1]); wait.back().reset(); wait[0] |= walk(ready);
            if (C) wait[(size_t)C] |= ((jumped << (B / 2)) | (jumped >> (B / 2))) & free;
            bool any = false; for (auto& w : wait) if (w.any()) { any = true; break; } if (!any) { gone = true; break; }
        }
        res[j] = gone ? (float)s.seconds() : -1; } });
    for (auto& t : th) t.join(); int ok = 0;
    for (size_t j = 0; j < jobs.size(); ++j) { ok += res[j] < 0; if (res[j] >= 0) printf("%-24.24s x%-4.2f no way through at %.2fs\n", lib.levels[jobs[j].first].name.c_str(), jobs[j].second, res[j]); }
    printf("%d of %zu survivable for %.0f s\n", ok, jobs.size(), secs);
}
