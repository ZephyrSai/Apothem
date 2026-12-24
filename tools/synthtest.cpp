// Writes each song to a WAV file and measures it. Never opens a sound device.
#include "../src/synth.hpp"
#include <chrono>
#include <cstdio>
#include <thread>
using namespace apo;
int main(int, char** v) {
    std::vector<std::thread> th; std::vector<std::string> out(kLevels.size());
    for (size_t i = 0; i < kLevels.size(); ++i) th.emplace_back([&, i] {
        Synth s; const LevelDef& d = kLevels[i]; s.track(d.music, d.bpm, 0); const int secs = 44; std::vector<float> b((size_t)secs * kRate * 2); auto t0 = std::chrono::steady_clock::now();
        for (int k = 0; k < secs * 100; ++k) { s.intensity = k / 700; if (k == 4000) { s.braking = true; s.open = 0.1f; s.trigger(Sfx::Death, 0); } if (k % 700 == 0 && k) s.trigger(Sfx::Stage, 0); if (k > 1500 && k % 130 == 0) s.trigger(Sfx::Graze, 0); s.render(&b[(size_t)k * 480 * 2], 480); }
        double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); float pk = 0; double sq = 0, lo = 0, hi = 0; float lp = 0, hp = 0; int bad = 0;
        for (size_t n = 0; n < b.size(); n += 2) { float x = (b[n] + b[n + 1]) * 0.5f; bad += !std::isfinite(x); pk = std::max({pk, std::abs(b[n]), std::abs(b[n + 1])}); sq += x * x; lp += (x - lp) * 0.02f; hp += (x - hp) * 0.4f; lo += lp * lp; hi += (x - hp) * (x - hp); }
        double N = b.size() / 2.0; char q[256]; snprintf(q, 256, "%-14s peak %.2f  loudness %5.1f dB  low share %4.1f%%  high share %4.1f%%  bad samples %d  cost %.2f%% of one core", d.name, pk, 10 * std::log10(sq / N), 100 * lo / sq, 100 * hi / sq, bad, ms / (secs * 10.0)); out[i] = q;
        FILE* f = fopen((std::string(v[1]) + "/" + d.id + ".wav").c_str(), "wb"); uint32_t nb = (uint32_t)(b.size() * 2); auto u4 = [&](uint32_t x) { fwrite(&x, 4, 1, f); }; auto u2 = [&](uint16_t x) { fwrite(&x, 2, 1, f); };
        fwrite("RIFF", 4, 1, f); u4(36 + nb); fwrite("WAVEfmt ", 8, 1, f); u4(16); u2(1); u2(2); u4(kRate); u4(kRate * 4); u2(4); u2(16); fwrite("data", 4, 1, f); u4(nb); for (float x : b) { int16_t q2 = (int16_t)(clampf(x, -1, 1) * 32767); fwrite(&q2, 2, 1, f); } fclose(f); });
    for (auto& t : th) t.join(); for (auto& o : out) puts(o.c_str());
}
