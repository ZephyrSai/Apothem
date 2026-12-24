// Apothem - the game: screens, scoring, replays and everything that moves on screen.
// Knows nothing about windows or audio hardware, so tests can run all of it silently.
#pragma once
#include "render.hpp"
#include <deque>
#include <filesystem>
#include <map>
#include <unordered_map>

namespace apo {

// The game's view of the sound system. The tests use a silent one.
struct Sound {
    virtual ~Sound() = default;
    virtual void music(const Track*, float /*bpm*/, double /*beat*/, float /*fade*/, double /*from which beat of the track*/) {}     // blends into a level's track
    virtual const Curves* curves(const Track*) { return nullptr; }          // what is heard in it, once it has loaded
    virtual bool song(const std::string& /*file*/, double /*at*/, float /*speed*/) { return false; }        // a pack's own music, if the user has it
    virtual void stop() {}
    virtual void sync(double /*beat*/, float /*rate*/, float /*open*/, bool /*dying*/) {}
    virtual void sfx(Sfx, float) {}
    virtual void gains(float /*music*/, float /*sfx*/) {}
};

struct Moment { uint32_t tick; uint8_t bits; };         // an input change: 0-1 move, 2 focus, 3 swap
struct Replay { std::string key; uint64_t seed = 0; float difficulty = 1; uint32_t ticks = 0; float score = 0; std::vector<Moment> moments; bool old = false;      // old: recorded under earlier rules
    bool save(const std::string& path) const; bool load(const std::string& path); };
struct Record { float best = 0, last = 0, played = 0; int runs = 0, stage = 0; };

// Turns simulation state into what is drawn, and holds everything that is purely for show.
class View {
public:
    Look look; std::vector<Spark> sparks; std::vector<V2> trail;
    void start(const LevelDef* def);
    void event(const Event& e, const Sim& s, const Settings& set);
    void update(const Sim& s, const Settings& set, const LevelDef* def, float dt, float frac, const Tune& tune); int level() const { return lv_; }
private:
    void evolve(const Settings& set); void original(const Sim& s, const Settings& set, float dt);
    void burst(V2 at, int n, float speed, Col c, float size, float span);
    Rng rng_{77}; float t_ = 0, rot_ = 0, lastRot_ = 0, shake_ = 0, dead_ = 0, wave_ = 9, az_ = kPi / 2, whirl_ = 0, push_ = 0, pushTo_ = 0, hear_ = 0, spin_ = 0, wasRot_ = 0, pose_[6]{}, jolt_ = 0, blink_ = 0, narrow_ = 0; int sides_ = 6, lv_ = 0; bool init_ = false; Pulse pulse_;
};

enum class Key : uint8_t { Left, Right, Up, Down, Act, Enter, Back, Tab, Focus, Slow, Replay, Options, Watch, Count };
enum class Screen : uint8_t { Welcome, Menu, Options, Play, Dead, Paused };

class Game {
public:
    Game(Renderer& r, Sound& s, std::string dataDir, std::vector<std::string> packRoots);
    ~Game();
    void key(Key k, bool down, double time);
    void pointer(float x, float y, bool down, bool click, float scroll);         // interface units
    void steer(int side, bool down, double time);                                 // mouse buttons while playing
    void update(double now);
    void draw();
    void focusLost();
    void save();

    Settings set; Screen screen = Screen::Menu; bool quit = false, settingsChanged = false; std::string stats, request; bool wantCursor = true;   // request: something only the window can do
    int wantedFps() const;                                                         // 0 = as fast as the display goes
    // For tests
    void open(int collection, int level, int exposure); void begin(uint64_t seed); void watch(const Replay& r); const Sim* sim() const { return sim_.get(); }
    PackLibrary lib; const Replay& last() const { return tape_; } bool autoplay = false; std::vector<std::string> sectionNames() const; void section(int i) { section_ = i; row_ = 0; }
    int levels() const { return collection_ == 0 ? (int)kLevels.size() : (int)lib.levels.size(); } int collection() const { return collection_; } int level() const { return level_[collection_]; } void dirtyForTest() { dirty_ = true; } int rowForTest() const { return row_; }
    static void preset(Settings& s, int which); int presetOf() const; void go(Screen s);
private:
    struct Row { const char *name, *help; std::function<std::string(const Settings&)> value; std::function<void(Settings&, int)> change; std::function<float(const Settings&)> bar; };
    struct Section { const char* name; std::vector<Row> rows; };
    struct Hit { float x, y, w, h; std::function<void()> go; };
    enum class Mode : uint8_t { Demo, Run, Watch };

    void build(Mode m, uint64_t seed); void music(float fade, uint64_t seed); bool packSong(const std::string& id, double at); void findSongs(); std::string songFile(const PackMusic& m) const; std::unordered_map<std::string, std::string> mySongs_; const PackMusic* mine_ = nullptr; void ended(); void demo(); void buildSections(); void loadAll();
    void nav(Key k); void drawMenu(); void drawOptions(); void drawHud(); void drawDead(); void drawPackHud(); void drawPaused(); void drawWelcome(); void barrel(float y); void wipe(); void toast(const std::string& s) { toast_ = s; toastT_ = 0; }
    std::string levelKey(int col, int lv, int ex) const; std::string recordKey() const; float exposure(int ex) const; int exposures() const; std::string exposureName(int ex) const;
    std::string credit(const PackMusic& m) const { return "♪ " + (m.title.empty() ? std::filesystem::path(m.file).stem().string() : m.title) + (m.author.empty() ? "" : ", " + m.author); }
    std::string credit(const Track* t) const { return t ? "♪ " + t->title + ", " + t->by : std::string(); }
    float fit(Font f, float size, float x, float y, const std::string& s, Col c, float maxW, float align = 0, float track = 0);
    int wrap(Font f, float size, float x, float y, float maxW, float lead, const std::string& s, Col c, int maxLines, float align = 0); void hit(float x, float y, float w, float h, std::function<void()> go) { hits_.push_back({x, y, w, h, std::move(go)}); }
    std::deque<std::string> notes_; Cues cues_{Cue{}}; Pick tune_; const Track* playing_ = nullptr; double from_ = 0, playFrom_ = 0, lead_ = 0, songT_ = 0; int said_ = 0; std::string bannerSub_; void plan();
    bool own_() const { return collection_ == 0; }
    void select(int d); void collect(int c); void preview();
    std::string clock(float t) const; const LevelDef* def() const { return simCol_ == 0 ? &kLevels[(size_t)simLv_] : nullptr; } const PackDirector* packDir() const { return simCol_ == 1 && sim_ ? static_cast<const PackDirector*>(sim_->dir.get()) : nullptr; }
    bool fx(const Settings& s) const { return s.sfx > 0.001f; } void beep(Sfx s, float v = 0) { snd_.sfx(s, v); }

    Renderer& r_; Sound& snd_; std::string dir_; std::vector<std::string> roots_; std::unique_ptr<Sim> sim_; View view_; Autopilot bot_; Mode mode_ = Mode::Demo;
    int collection_ = 0, level_[2]{0, 0}, exposure_[2]{0, 0}, simCol_ = 0, simLv_ = 0, simEx_ = 0; std::unordered_map<std::string, Record> rec_; Replay tape_, play_; size_t playAt_ = 0;
    struct Press { double t; uint8_t what; bool down; }; std::vector<Press> queue_; bool left_ = false, right_ = false, focus_ = false, slow_ = false; float swapBuf_ = 0; bool swap_ = false, first_ = true; uint8_t held_ = 0; int lastDir_ = 0; uint8_t lastBits_ = 0;
    double last_ = -1, acc_ = 0; float t_ = 0, inScreen_ = 0, iris_ = 1, flare_ = 0, flareOn_ = 0, ramp_ = 1, slide_ = 0, titleT_ = 9, bannerT_ = 9, toastT_ = 9, deadT_ = 0, wait_ = 0, dt_ = 0, saveT_ = 0, songWait_ = 0; double songAt_ = 0; float songBpm_ = 120; std::string song_; std::string banner_, toast_; bool newBest_ = false, beatBest_ = false, unscored_ = false, dirty_ = false;
    float bestBefore_ = 0, titleO_ = 640; int endStage_ = 0; float endScore_ = 0; std::vector<Section> sections_; int section_ = 0, row_ = 0, welcome_ = 1; std::vector<Hit> hits_; V2 mouse_{-1, -1}; bool mouseDown_ = false; float drag_ = 0; Settings shown_;
};

} // namespace apo
