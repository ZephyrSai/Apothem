#include "tracks.hpp"
#include <algorithm>
#include <map>
#include <sstream>

namespace apo {

namespace { struct Book { std::vector<Track> all; std::map<std::string, std::pair<std::string, int>> level; }; }
static const Book& book() {
    static const Book b = [] {
        Book q; std::istringstream in(
#include "tracks.inc"
        ); std::string l; auto split = [](const std::string& s, char c) { std::vector<std::string> v; std::istringstream i(s); std::string x; while (std::getline(i, x, c)) v.push_back(x); return v; };
        while (std::getline(in, l)) {
            if (l.empty() || l[0] == '#') continue; if (l[0] == '@') { auto w = split(l.substr(1), ' '); q.level[w[0]] = {w[1], w.size() > 2 ? std::atoi(w[2].c_str()) : -1}; continue; }
            auto w = split(l, '|'); if (w.size() < 9) continue; Track t; t.id = w[0]; t.bpm = std::strtof(w[1].c_str(), nullptr); t.beats = std::atoi(w[2].c_str()); t.root = std::atoi(w[3].c_str()); t.major = w[4] == "major"; for (auto& x : split(w[5], ',')) t.starts.push_back(std::atoi(x.c_str())); t.by = w[6]; t.page = w[7]; t.title = w[8]; q.all.push_back(t);
        } return q;
    }(); return b;
}
const std::vector<Track>& allTracks() { return book().all; }
Pick tuneFor(const std::string& id) {
    const Book& b = book(); auto i = b.level.find(id); int half = -1; Pick p; if (i != b.level.end()) { half = i->second.second; for (const Track& t : b.all) if (t.id == i->second.first) p.track = &t; } if (!p.track) p.track = &b.all[(size_t)(hashStr(id) % b.all.size())];
    for (size_t k = 0; k < p.track->starts.size(); ++k) if (half < 0 || (int)(k % 2) == half) p.starts.push_back(p.track->starts[k]); if (p.starts.empty()) p.starts = p.track->starts; return p;
}

size_t firstBeat(const Samples& d) { int top = 0; size_t at = 0; for (size_t i = 0; i < std::min<size_t>(d.size() / 2, 7056); ++i) { int v = std::abs((int)d[i * 2]); if (v > top) { top = v; at = i; } } return at + 8820; }

Curves listen(const int16_t* d, size_t frames) {
    const int n = (int)(frames / kHop); if (n < 10) return {}; std::vector<float> lo((size_t)n), mi((size_t)n), hi((size_t)n); std::vector<int> up((size_t)n); Curves out((size_t)n * 5); float a = 0, b = 0, c = 0; bool was = false;
    for (int t = 0; t < n; ++t) { float sl = 0, sm = 0, sh = 0; int z = 0; const int16_t* p = d + (size_t)t * kHop * 2; for (int i = 0; i < kHop; ++i) { float x = (float)(p[i * 2] + p[i * 2 + 1]) / 65536; a += (x - a) * 0.01975f; b += (a - b) * 0.01975f; c += (x - c) * 0.348f; float m = c - b, h = x - c; bool on = m > 0; z += on != was; was = on; sl += b * b; sm += m * m; sh += h * h; } lo[(size_t)t] = std::sqrt(sl); mi[(size_t)t] = std::sqrt(sm); hi[(size_t)t] = std::sqrt(sh); up[(size_t)t] = std::min(255, z); }
    auto high = [&](std::vector<float> e, float q) { std::sort(e.begin(), e.end()); return std::max(1e-6f, e[(size_t)std::min(n - 1, (int)((float)n * q))]); };
    // A hit is a sudden rise. Each one starts at its own strength and dies away.
    std::vector<int> note((size_t)n, -1); auto hits = [&](const std::vector<float>& e, int lane, float fall, int gap, bool tune) {
        std::vector<float> r((size_t)n), at((size_t)n); for (int t = 4; t < n; ++t) r[(size_t)t] = std::max(0.f, e[(size_t)t] - 0.5f * (e[(size_t)t - 3] + e[(size_t)t - 4])); const float top = high(r, 0.97f); int last = -99; auto R = [&](int t) { return t < n ? r[(size_t)t] : 0; };
        for (int t = 4; t < n; ++t) { if (R(t) < 0.3f * top || t - last < gap) continue; bool peak = true; for (int j = -4; j <= 4; ++j) if (R(t + j) > R(t)) peak = false; if (!peak) continue; last = t; at[(size_t)t - 2] = std::min(1.f, 0.35f + 0.65f * R(t) / top); if (tune) { int z = 0; for (int j = 0; j < 4; ++j) z += up[(size_t)std::min(n - 1, t + j)]; note[(size_t)t - 2] = std::clamp((int)std::lround(7 * std::log2(std::max(1.0, z * 12.5 / 130))), 0, 40); } }
        float v = 0; for (int t = 0; t < n; ++t) { v = std::max(v * fall, at[(size_t)t]); out[(size_t)(t * 5 + lane)] = (uint8_t)(v * 255); }
    };
    hits(lo, 0, 0.927f, 10, false); hits(hi, 1, 0.905f, 9, false); hits(mi, 3, 0.95f, 8, true);
    const float top = high(lo, 0.95f); float v = 0; int k = 0; for (int t = 0; t < n; ++t) { float e = std::min(1.f, lo[(size_t)t] / top); v += (e - v) * (e > v ? 0.5f : 0.14f); out[(size_t)t * 5 + 2] = (uint8_t)(v * 255); if (note[(size_t)t] >= 0) k = note[(size_t)t]; out[(size_t)t * 5 + 4] = (uint8_t)k; } return out;
}

} // namespace apo
