// Apothem - runs Open Hexagon 2.1 level packs.
//
// The packs themselves are unmodified files from SSVOpenHexagon, (c) 2013-2016 Vittorio Romeo and
// contributors, Academic Free License 3.0. This loader and script interface are Apothem's own code,
// written to match the interface those packs expect. See res/NOTICES.txt.
#pragma once
#include "sim.hpp"
#include <map>

namespace apo {

struct StyleColor { bool main = false, dynamic = false, offsetMode = false; float darkness = 1, shift = 0, offset = 0; Col value{0, 0, 0, 1}, pulse{0, 0, 0, 0}; };
struct Style {
    std::string id; float hueMin = 0, hueMax = 360, hueInc = 0; bool pingPong = false;
    float pulseMin = 0, pulseMax = 0, pulseInc = 0, maxSwap = 100;
    float depth = 15, skew = 0.18f, spacing = 1, darken = 1.5f, alphaMult = 0.5f, alphaFall = 3, p3Max = 3.2f, p3Min = 0, p3Speed = 0.01f, persp = 1;
    Col over{0, 0, 0, 0}; StyleColor mainC, player, text, wall; std::vector<StyleColor> colors;
    int capMode = 2, capIndex = 0; StyleColor cap;    // 0 main, 1 main darkened, 2 by index, 3 own colour
    float tileRadius = 4500, bgRot = 0; int bgOffset = 0;
    float hueNow = 0, swapNow = 0, pulseNow = 0;
    void step(float ft, float mult);
    Col calc(const StyleColor& c) const;
    Col mainCol() const { return calc(mainC); }
    Col bg(int i) const;
    Col capCol() const;
    Col overCol() const { return over.a > 0 ? over : mainCol(); }
};

struct PackMusic { std::string file, title, author; std::vector<float> segments; };
struct PackLevel { std::string id, name, desc, author, styleId, musicId, lua; std::vector<float> mults; float priority = 0; int pack = 0; };
struct Pack {
    std::string path, disamb, name, author; float priority = 0; bool bundled = false;
    std::map<std::string, std::string> styles; std::map<std::string, PackMusic> music;
};

class PackLibrary {
public:
    std::vector<Pack> packs; std::vector<PackLevel> levels;
    void load(const std::vector<std::string>& roots);
    const Pack* find(const std::string& disamb, const std::string& name, const std::string& author) const;
    bool style(const Pack& p, const std::string& id, Style& out) const;
    std::string key(const PackLevel& l) const { const Pack& p = packs[(size_t)l.pack]; return "oh:" + p.disamb + ":" + p.name + ":" + l.id; }
};

struct PackDirector : Director { Style style; std::string musicId; const Pack* pack = nullptr; virtual std::string status() { return {}; } virtual std::string shown() { return {}; } };       // the level's own lines under the timer, and what it counts instead of time
inline constexpr int kPackRules = 2;       // raised when these levels start to play differently, so runs recorded before are not replayed wrongly
std::unique_ptr<Director> makePackLevel(const PackLibrary& lib, int index);

} // namespace apo
