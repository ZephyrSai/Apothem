// Apothem - the original levels.
#pragma once
#include "sim.hpp"

namespace apo {

struct Palette { uint32_t deep, mid, wall, accent; float drift = 0; };

enum Mod : uint32_t { Slant = 1, Layers = 2, Blinks = 4, Swirl = 8, Breathe = 16, Dark = 32, Shifts = 64, Mixed = 128, Daily = 256, Tunnel = 512 };

struct LevelDef {
    const char *id, *name, *line;
    float bpm, vel; uint32_t mods; std::array<int8_t, 6> sides; float spin;
    Palette pal; uint32_t patterns;
};
extern const std::vector<LevelDef> kLevels;

// Progress is measured on an aperture ring.
constexpr int kStages = 8;
extern const char* const kStageNames[kStages];
extern const float kStageAt[kStages];
constexpr int kClearStage = 5;                // f/2.8 at 60 seconds

std::unique_ptr<Director> makeLevel(int index);

} // namespace apo
