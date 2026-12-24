// Apothem - the real sound output. Tests never create this.
#pragma once
#include "game.hpp"
#include "synth.hpp"
namespace apo {
struct AudioOut : Sound {
    static std::unique_ptr<AudioOut> make(const std::string& tracks);      // the folder with the music
    virtual void allow(bool on) = 0;      // false while the window is in the background
    virtual void tick() = 0;              // call once a frame from the main thread
    virtual bool isOpen() const = 0; virtual uint32_t misses() const = 0;
};
} // namespace apo
