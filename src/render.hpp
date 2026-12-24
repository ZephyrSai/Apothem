// Apothem - Metal renderer. Draws the world from a Sim, then the interface on top.
#pragma once
#include "levels.hpp"
#include "tracks.hpp"
#include "pack.hpp"

namespace apo {

struct Spark { V2 p, v; float life = 0, span = 1, size = 4; Col c; };

struct Look {                                  // everything visual about this moment
    Col deep, mid, wall, accent, hot{1, 1, 1, 1};
    float rot = 0, pitch = 0, az = kPi / 2, bowl = 0, twist = 0, ripple = 0, phase = 0, lift = 1, punch = 1, burst = 0, light = 1, zoom = 1, time = 0, beat = 0, kick = 0, even = 0, leadAt = 0, leadAmt = 0, trip = 0.7f, beatGap = 200;
    float sidesA = 6, sidesB = 6, morph = 1, wave = 0, waveAmt = 0, gone = 0, flash = 0, iris = 0.2f; Col flashCol{1, 1, 1, 1};
    V2 shake; float flare = 0, flareOn = 0, dark = 0, blinkReady = 0; float frac = 1;       // how far between two steps
    const Style* style = nullptr;              // set for pack levels, with the original's own look: how deep the copies go, how far the picture is squashed, and the player's lean, width, colour and end
    float effect = 0, squash = 1, lean = 0, wide = 4.5f, deadHue = -1; Col body{1, 1, 1, 1};
    const std::vector<Spark>* sparks = nullptr; const std::vector<V2>* trail = nullptr;    // trail: angle, age
};

enum class Font : uint8_t { Display, Label };  // tall engraved capitals; smaller engraved text

class Renderer {
public:
    virtual ~Renderer() = default;
    static std::unique_ptr<Renderer> make(void* device, const std::string& metallib);
    virtual void configure(int w, int h, bool hdr, const Settings& s) = 0;    // pixels
    virtual void begin() = 0;                                                  // start collecting shapes
    virtual void world(const Sim& sim, const Look& look, const Settings& s) = 0;
    // Interface units: the screen is always 720 high.
    virtual float width() const = 0;
    virtual void rect(float x, float y, float w, float h, Col c) = 0;
    virtual void quad(V2 a, V2 b, V2 c, V2 d, Col ca, Col cb) = 0;             // ca on a and b, cb on c and d
    virtual void line(V2 a, V2 b, float w, Col c) = 0;
    virtual void arc(V2 o, float r, float w, float a0, float a1, Col c) = 0;
    virtual float text(Font f, float size, float x, float y, const std::string& s, Col c, float align = 0, float track = 0, bool fixedDigits = false) = 0;
    virtual float measure(Font f, float size, const std::string& s, float track = 0, bool fixedDigits = false) = 0;
    virtual void draw(void* drawable, void* texture) = 0;                      // to the screen, or to a texture for tests
    virtual void releasePost() = 0;
    double gpuMs = 0; size_t vertexBytes = 0;
};

} // namespace apo
