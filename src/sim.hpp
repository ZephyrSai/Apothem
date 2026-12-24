// Apothem - the simulation. Runs at 240 steps a second, has no graphics, sound or clock of its
// own, and always gives the same result for the same seed and key presses.
//
// The level-state fields and their meaning follow the Open Hexagon 2.1 level interface so that
// its level packs can run here (SSVOpenHexagon, (c) 2013-2016 Vittorio Romeo, Academic Free
// License 3.0). The implementation is Apothem's own.
#pragma once
#include "core.hpp"

namespace apo {

struct SpeedData {
    float v = 0, acc = 0, lo = 0, hi = 0; bool pingPong = false;
    void step(float ft) {
        if (acc == 0) return;
        v += acc * ft;
        if (v > hi) { v = hi; if (pingPong) acc = -acc; } else if (v < lo) { v = lo; if (pingPong) acc = -acc; }
    }
};

// One wall: four corners in polar form. Corner order is inner-left, inner-right, outer-right, outer-left.
struct Wall {
    float ang[4], rad[4];
    // Moving by speed (pack levels)
    SpeedData speed, curve; float hueMod = 0;
    // Timed to land on a beat (original levels)
    bool timed = false;
    float arrive = 0, hold = 0;       // seconds: when the front lands, and how long the wall lasts
    float vel = 0, rush = 0;          // units per second, and extra distance when far away
    float swirl = 0, breathe = 0;     // turns while approaching; sways in and out
    float baseAng = 0, half = 0, offIn = 0, offOut = 0;
    uint8_t shade = 0, join = 0;       // colour step; which neighbours touch (1 left, 2 right)
    bool grazed = false, dead = false;
};

struct FreeWall {                     // free-form walls made by pack scripts
    V2 p[4], old[4]; Col c[4]; int killSide = 0; bool alive = false, collide = true, deadly = false;
};

struct Action { enum Kind : uint8_t { Do, WaitFor, WaitUntil } kind; int64_t ms = 0; std::function<void()> fn; };
struct Timeline {
    std::vector<Action> acts; size_t idx = 0; int64_t start = -1;
    void clear() { acts.clear(); }
    void reset() { idx = 0; start = -1; }
    void run(std::function<void()> f) { acts.push_back({Action::Do, 0, std::move(f)}); }
    void waitMs(int64_t ms) { acts.push_back({Action::WaitFor, ms, nullptr}); }
    void waitS(double s) { waitMs((int64_t)(s * 1000.0)); }
    void untilS(double s) { acts.push_back({Action::WaitUntil, (int64_t)(s * 1000.0), nullptr}); }
    bool step(int64_t now);           // true when finished
};

struct LevelState {                   // set by the level
    float speedMult = 1, playerSpeedMult = 1, speedInc = 0, speedMax = 0;
    float rotationSpeed = 0, rotationSpeedInc = 0, rotationSpeedMax = 0;
    float delayMult = 1, delayInc = 0, delayMin = 0, delayMax = 0, fastSpin = 0, incTime = 15;
    float pulseMin = 75, pulseMax = 80, pulseSpeed = 0, pulseSpeedR = 0, pulseDelayMax = 0, pulseInitialDelay = 0;
    float swapCooldownMult = 1, beatPulseInitialDelay = 0, beatPulseMax = 0, beatPulseDelayMax = 0, beatPulseSpeedMult = 1;
    float radiusMin = 72, wallSkewLeft = 0, wallSkewRight = 0, wallAngleLeft = 0, wallAngleRight = 0, wallSpawnDistance = 1600;
    float cameraShake = 0;
    int sides = 6, sidesMax = 6, sidesMin = 6, currentIncrements = 0;
    bool swapEnabled = false, tutorial = false, needs3d = false, needsShaders = false, incEnabled = true, rndSides = true;
    bool darkenUneven = true, manualPulse = false, manualBeatPulse = false, syncMusic = true;
    float musicPitch = 1;
};

struct Input { int8_t move = 0; bool focus = false, swap = false; };

struct Event { enum Type : uint8_t { Sound, Message, StageUp, Death, Swap, Graze, StyleChange, Music } type; Sfx sfx = Sfx::Beep; std::string text; float value = 0; };

class Sim;
// Whatever drives a level: an original level or a pack script.
struct Director {
    virtual ~Director() = default;
    virtual void init(Sim&) {}
    virtual void load(Sim&) {}
    virtual void step(Sim&, float) {}          // every step while alive
    virtual bool input(Sim&, float, Input) { return false; }   // true blocks the player
    virtual void increment(Sim&) {}
    virtual void preDeath(Sim&) {}
    virtual void death(Sim&) {}
    virtual void swapped(Sim&) {}
    virtual void after(Sim&, float) {}         // every step while alive, even when the clock is stopped
    virtual bool native() const { return false; }
    virtual float bpm(const Sim&) const { return 120; }
    std::string error;
};

class Sim {
public:
    Sim(std::unique_ptr<Director> d, uint64_t seed, float difficulty, bool practice, bool first = true);
    void begin();                             // starts the clock
    void step(Input in);                      // one 240th of a second

    // What pack scripts and original levels can use
    void spawnWall(int side, float thickness, SpeedData sp, SpeedData cu, float hueMod);
    void setSides(int n);
    void incrementDifficulty();
    void addMessage(std::string m, double sixtieths, bool sound);
    void swapPlayer(bool sound);
    void kill(bool force);
    void sound(Sfx s) { if (events.size() < 64) events.push_back({Event::Sound, s, {}, 0}); }
    float speedMultDM() const, delayMultDM() const;
    float dmSync() const { return std::pow(difficulty, 0.12f); }
    double seconds() const { return played / 60.0; }
    double totalSeconds() const { return total / 60.0; }
    double musicSeconds(bool own) const { return !own ? totalSeconds() : played <= 0 ? -std::max(0.0, pause) / 60.0 : seconds(); }     // counts up to zero before a run
    int64_t playedMs() const { return (int64_t)(played / 60.0 * 1000.0); }
    int64_t totalMs() const { return (int64_t)(total / 60.0 * 1000.0); }
    bool timePaused() const { return pause > 0; }
    void pauseFor(double s) { pause += s * 60.0; }
    void resetTime() { total = played = 0; pause = 6; incClock = 0; }
    void refreshBeatPulse();
    int makeFree(bool deadly, bool collide);
    FreeWall* freeWall(int h) { return h >= 0 && h < (int)freeWalls.size() && freeWalls[h].alive ? &freeWalls[h] : nullptr; }
    float swapCooldown() const;
    bool swapReady() const { return swapTimer <= 0; }
    bool blocked(float angle) const;          // would a player at this angle be inside a wall?

    std::unique_ptr<Director> dir;
    Rng rng, fxRng; float difficulty; bool practice, first;       // first: started from the menu, not a retry
    LevelState ls;
    std::vector<Wall> walls; std::vector<FreeWall> freeWalls;
    Timeline timeline, eventTimeline, messageTimeline; std::vector<Timeline> customTimelines;
    std::vector<Event> events;                // drained by the app each frame
    std::string message;

    // Player
    float angle = 0, lastAngle = 0, tiltDir = 0, swapTimer = 0; bool justSwapped = false; float hitFlash = 0;
    // Moment-to-moment state
    double total = 0, played = 0, pause = 6, incClock = 0; int64_t ticks = 0;
    float pulse = 75, pulseDir = 1, pulseDelay = 0, beatPulse = 0, beatPulseDelay = 0, pulse3D = 1, pulse3DDir = 1;
    float flash = 0; Col flashCol{1, 1, 1, 1}; float radius = 75, fastSpin = 0, rotation = 0, lastRotation = 0;
    float pulse3DSpeed = 0.01f, pulse3DMin = 0, pulse3DMax = 3.2f;
    bool started = false, dead = false, mustChangeSides = false, showTrail = true, scoreOverridden = false;
    float customScore = 0; double deathTime = 0; int stage = 0; int grazes = 0;
    Input lastInput; float stride = 0; bool moved = false;       // how far one step carries the player, and whether a script moved the player this step
    float score() const { return scoreOverridden ? customScore : (float)seconds(); }

private:
    void moveWalls(int move);
    void resolve(int move);
    void packWalls(int move);
    bool wallHits(const Wall& w, float a) const;
    bool freeHits(const FreeWall& w, float a) const;
};

void placeTimed(Wall& w, double now, float orbit, float apoScale);   // corners of a timed wall at a moment

// Works out how to survive: drives the menu demo and proves in tests that levels can be beaten.
class Autopilot {
public:
    Input think(const Sim& s);
    void reset() { target = 0; have = false; cool = 0; }
private:
    float target = 0; bool have = false, wantSwap = false; int cool = 0;
};

} // namespace apo
