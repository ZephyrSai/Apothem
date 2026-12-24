// Apothem - shared maths, random numbers, colours and settings.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace apo {

constexpr float kPi = 3.14159265358979f, kTau = 6.28318530717959f;
constexpr int kTickRate = 240;                 // simulation steps per second
constexpr float kFt = 60.f / kTickRate;        // step length in sixtieths of a second
constexpr float kPlayerSpeed = 9.45f;          // degrees per sixtieth of a second
constexpr float kPlayerFocus = 4.625f;
constexpr float kViewHeight = 768.f;           // world units visible top to bottom

inline float clampf(float v, float a, float b) { return v < a ? a : v > b ? b : v; }
inline float sat(float v) { return clampf(v, 0.f, 1.f); }
inline float mix(float a, float b, float t) { return a + (b - a) * t; }
inline float smooth(float t) { t = sat(t); return t * t * (3.f - 2.f * t); }
inline float smoother(float t) { t = sat(t); return t * t * t * (t * (t * 6.f - 15.f) + 10.f); }
inline float rad(float d) { return d * kPi / 180.f; }
inline float deg(float r) { return r * 180.f / kPi; }
inline float wrapPi(float a) { a = std::fmod(a + kPi, kTau); return (a < 0 ? a + kTau : a) - kPi; }
inline float wrapTau(float a) { a = std::fmod(a, kTau); return a < 0 ? a + kTau : a; }
inline int mod(int a, int n) { int r = a % n; return r < 0 ? r + n : r; }
// Frame-rate independent approach towards a target.
inline float approach(float cur, float target, float rate, float dt) { return target + (cur - target) * std::exp(-rate * dt); }

struct V2 { float x = 0, y = 0; };
inline V2 operator+(V2 a, V2 b) { return {a.x + b.x, a.y + b.y}; }
inline V2 operator-(V2 a, V2 b) { return {a.x - b.x, a.y - b.y}; }
inline V2 operator*(V2 a, float s) { return {a.x * s, a.y * s}; }
inline V2 polar(float a, float r) { return {std::cos(a) * r, std::sin(a) * r}; }

struct Col {
    float r = 0, g = 0, b = 0, a = 1;
    Col scaled(float s) const { return {r * s, g * s, b * s, a}; }
    Col alpha(float v) const { return {r, g, b, v}; }
};
inline Col mixc(Col a, Col b, float t) { return {mix(a.r, b.r, t), mix(a.g, b.g, t), mix(a.b, b.b, t), mix(a.a, b.a, t)}; }
inline Col hue(float h) {   // h in turns
    h -= std::floor(h); h *= 6.f; int i = (int)h; float f = h - i, q = 1.f - f;
    switch (i) { case 0: return {1, f, 0}; case 1: return {q, 1, 0}; case 2: return {0, 1, f};
                 case 3: return {0, q, 1}; case 4: return {f, 0, 1}; default: return {1, 0, q}; }
}
inline Col hexc(uint32_t v) { return {((v >> 16) & 255) / 255.f, ((v >> 8) & 255) / 255.f, (v & 255) / 255.f, 1}; }

// Small, fast, repeatable random numbers (xoshiro128++ seeded with splitmix64).
struct Rng {
    uint32_t s[4]{1, 2, 3, 4}; uint64_t seedValue = 0;
    explicit Rng(uint64_t seed = 1) { reseed(seed); }
    void reseed(uint64_t seed) {
        seedValue = seed;
        for (int i = 0; i < 4; i += 2) {
            uint64_t z = (seed += 0x9E3779B97F4A7C15ull);
            z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull; z = (z ^ (z >> 27)) * 0x94D049BB133111EBull; z ^= z >> 31;
            s[i] = (uint32_t)z; s[i + 1] = (uint32_t)(z >> 32);
        }
    }
    static uint32_t rotl(uint32_t x, int k) { return (x << k) | (x >> (32 - k)); }
    uint32_t next() {
        uint32_t r = rotl(s[0] + s[3], 7) + s[0], t = s[1] << 9;
        s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 11);
        return r;
    }
    float real() { return (next() >> 8) * (1.f / 16777216.f); }
    float range(float a, float b) { return a + (b - a) * real(); }
    int irange(int a, int b) { if (b < a) std::swap(a, b); return a + (int)(((uint64_t)next() * (uint64_t)(b - a + 1)) >> 32); }
    bool chance(float p) { return real() < p; }
};
inline uint64_t hashStr(const std::string& s) { uint64_t h = 1469598103934665603ull; for (unsigned char c : s) h = (h ^ c) * 1099511628211ull; return h; }

// ---- Settings. Every extra and every visual effect has its own switch. ----
struct Settings {
    // Graphics
    int fps = 0;              // 0 display maximum, 1 = 120, 2 = 60
    int scale = 0;            // 0 full, 1 three quarters, 2 half
    bool smoothing = true;    // 4x edge smoothing (tile memory only)
    bool glow = true;
    bool depth = true;        // raised walls
    int backdrop = 2;         // 0 black, 1 plain, 2 living
    bool particles = true;
    bool hdr = false;
    // Trippiness
    float trip = 0.7f;        // master
    bool spin = true, tilt = true, field = true, pulse = true, drift = true, warp = true, shake = true, flash = true;
    bool echo = false, split = false, kaleido = false;
    // Extras
    bool flare = true;        // close calls charge slow time
    bool trail = true, banners = true, demo = true, vary = true, replays = true, stats = false;
    // Assist
    int speed = 0;            // 0 = 100 %, 1 = 90, 2 = 80, 3 = 70, 4 = 60
    bool practice = false, contrast = false;
    // Sound
    float music = 0.7f, sfx = 0.8f;
    bool packMusic = true;
    bool welcomed = false;
    float speedFactor() const { return 1.f - 0.1f * speed; }
    bool needsPost() const { return trip > 0.01f && (echo || split || kaleido); }
};

enum class Sfx : uint8_t { Move, Select, Back, Start, Stage, Graze, Blink, BlinkReady, Beep, Death, Best, Slow, Rise, Over, Count };

} // namespace apo
