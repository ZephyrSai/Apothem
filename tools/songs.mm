// Writes songs to WAV files, without opening any sound device. songs <folder> <seconds> [name] [heat] [evolve: with the changes a run makes at 10, 20, 30, 45 seconds]
#include "../src/synth.hpp"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <atomic>
using namespace apo;
static const std::pair<const char*, float> kBpm[] = {{"aperture",108},{"prism",120},{"caustic",116},{"parallax",126},{"shutter",122},{"gyre",130},{"halation",136},{"umbra",102},{"singularity",152},{"spectrum",128},{"daily",124},{"babysteps",164},{"pointless",135},{"flatteringshape",147},{"seconddimension",135},{"apeirogon",183},{"commando",145},{"euclideanpc",157},{"pi",165},{"labyrinth",145},{"goldenratio",145},{"evotutorial",131},{"acceleradiant",165},{"incongruence",168},{"polyhedrug",147},{"disc-o",127},{"slither",146},{"g-force",129},{"massacre",127},{"centrifugal",132},{"reppaws",140},{"arcadia",135},{"bipolarity",180}};
int main(int argc, char** argv) {
    std::string dir = argv[1]; float secs = (float)atof(argv[2]); std::string only = argc > 3 ? argv[3] : ""; int heat = argc > 4 ? atoi(argv[4]) : 3; allSongs(); if (const char* keep = getenv("LANES")) for (auto& s : const_cast<std::vector<Song>&>(allSongs())) { for (auto& q : s.parts) for (int k = 0; k < LaneCount; ++k) if (!strchr(keep, "KSTHOPBALMD"[k])) q.lane[k].clear(); if (!strchr(keep, 'D')) s.pad = -1; } std::atomic<size_t> at{0}; std::vector<std::thread> th; constexpr size_t N = sizeof kBpm / sizeof *kBpm; double cost[N]{}; float peak[N]{};
    for (int t = 0; t < 6; ++t) th.emplace_back([&] { for (size_t i; (i = at++) < N;) { if (!only.empty() && only != "all" && only != kBpm[i].first) continue; auto syn = std::make_unique<Synth>(); syn->musicGain = 0.9f; syn->intensity = heat; Cues cues{Cue{}}; if (argc > 5) { const int parts = (int)songFor(kBpm[i].first).parts.size(); int lv = 0; for (float at2 : {10.f, 20.f, 30.f, 45.f}) { ++lv; cues.push_back({(double)std::lround(at2 * kBpm[i].second / 60), lv % parts, lv}); } } syn->track(kBpm[i].first, kBpm[i].second, 0, 0.02f, cues);
        int n = (int)(secs * kRate) / 128 * 128; std::vector<float> o((size_t)n * 2); auto t0 = std::chrono::steady_clock::now(); for (int k = 0; k < n; k += 128) syn->render(&o[(size_t)k * 2], 128); cost[i] = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count() / secs * 100; for (float x : o) { if (!std::isfinite(x)) { printf("%s: bad sample\n", kBpm[i].first); break; } peak[i] = std::max(peak[i], std::abs(x)); }
        std::vector<int16_t> s(o.size()); for (size_t k = 0; k < o.size(); ++k) s[k] = (int16_t)(std::clamp(o[k], -1.f, 1.f) * 32767); FILE* f = fopen((dir + "/" + kBpm[i].first + ".wav").c_str(), "wb"); uint32_t bytes = (uint32_t)s.size() * 2, u; uint16_t h; auto w4 = [&](uint32_t v) { u = v; fwrite(&u, 4, 1, f); }; auto w2 = [&](uint16_t v) { h = v; fwrite(&h, 2, 1, f); };
        fwrite("RIFF", 4, 1, f); w4(36 + bytes); fwrite("WAVEfmt ", 8, 1, f); w4(16); w2(1); w2(2); w4(kRate); w4(kRate * 4); w2(4); w2(16); fwrite("data", 4, 1, f); w4(bytes); fwrite(s.data(), 2, s.size(), f); fclose(f); } });
    for (auto& t : th) t.join(); for (size_t i = 0; i < N; ++i) if (cost[i] > 0) printf("%-16s %3.0f bpm  peak %.2f  uses %.1f%% of one core\n", kBpm[i].first, kBpm[i].second, peak[i], cost[i]);
}
