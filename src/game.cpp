#include "game.hpp"
#include <cstdio>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <random>
#include <sstream>

namespace apo {
namespace fs = std::filesystem;

static const Col kInk{0.97f, 0.96f, 0.93f, 1};
static Col ink(float a) { return kInk.alpha(a); }
static std::string num(float v, int dp) { char b[32]; std::snprintf(b, sizeof b, "%.*f", dp, v); return b; }
static std::string today() { std::time_t t = std::time(nullptr); std::tm m; localtime_r(&t, &m); char b[16]; std::strftime(b, sizeof b, "%Y-%m-%d", &m); return b; }
static uint64_t freshSeed() { std::random_device d; return (uint64_t)d() << 32 | d(); }

// ---------------------------------------------------------------- replays
static constexpr uint32_t kMagic = 0x31525041;   // "APR1"
bool Replay::save(const std::string& path) const {
    std::ofstream f(path, std::ios::binary); if (!f) return false; auto put = [&](const auto& v) { f.write((const char*)&v, sizeof v); };
    const std::string name = key + (key.starts_with("oh:") ? "#" + std::to_string(kPackRules) : ""); put(kMagic); uint32_t n = (uint32_t)name.size(); put(n); f.write(name.data(), n); put(seed); put(difficulty); put(ticks); put(score); n = (uint32_t)moments.size(); put(n); for (auto& m : moments) { put(m.tick); put(m.bits); } return (bool)f;
}
bool Replay::load(const std::string& path) {
    std::ifstream f(path, std::ios::binary); if (!f) return false; auto get = [&](auto& v) { f.read((char*)&v, sizeof v); return (bool)f; };
    uint32_t m = 0, n = 0; if (!get(m) || m != kMagic || !get(n) || n > 512) return false; key.resize(n); f.read(key.data(), n); if (key.starts_with("oh:")) { const std::string v = "#" + std::to_string(kPackRules); if (!key.ends_with(v)) { old = true; return false; } key.resize(key.size() - v.size()); } if (!get(seed) || !get(difficulty) || !get(ticks) || !get(score) || !get(n) || n > 2000000) return false;
    moments.resize(n); for (auto& q : moments) if (!get(q.tick) || !get(q.bits)) return false; return true;
}

// ---------------------------------------------------------------- saving
Game::Game(Renderer& r, Sound& s, std::string dir, std::vector<std::string> roots) : r_(r), snd_(s), dir_(std::move(dir)), roots_(std::move(roots)) {
    std::error_code e; fs::create_directories(dir_ + "/Replays", e); loadAll(); lib.load(roots_); findSongs(); buildSections();
    for (size_t i = 0; i < lib.levels.size(); ++i) if (lib.levels[i].id == "pointless") level_[1] = (int)i;      // the classic first level
    collect(0); screen = set.welcomed ? Screen::Menu : Screen::Welcome; if (!set.welcomed) preset(set, 2); demo();
}
Game::~Game() { save(); }

#define APO_FIELDS(X) X(fps) X(scale) X(smoothing) X(glow) X(depth) X(backdrop) X(particles) X(hdr) X(trip) X(spin) X(tilt) X(field) X(pulse) X(drift) X(warp) X(shake) X(flash) X(echo) X(split) X(kaleido) \
    X(flare) X(trail) X(banners) X(demo) X(vary) X(replays) X(stats) X(speed) X(practice) X(contrast) X(music) X(sfx) X(packMusic) X(welcomed)

void Game::save() {
    if (!dirty_) return; dirty_ = false;
    { std::ofstream f(dir_ + "/settings.txt"); 
#define X(n) f << #n << ' ' << set.n << '\n';
      APO_FIELDS(X)
#undef X
    }
    std::string tmp = dir_ + "/records.new"; { std::ofstream f(tmp); for (auto& [k, v] : rec_) f << v.best << ' ' << v.last << ' ' << v.played << ' ' << v.runs << ' ' << v.stage << ' ' << k << '\n'; if (!f) return; }
    std::error_code e; fs::rename(tmp, dir_ + "/records.txt", e);     // replaced in one step, so a crash cannot lose scores
}
void Game::loadAll() {
    std::ifstream f(dir_ + "/settings.txt"); std::string line; while (std::getline(f, line)) { std::istringstream i(line); std::string k; i >> k;
#define X(n) if (k == #n) { auto v = set.n; if (i >> v) set.n = v; continue; }
        APO_FIELDS(X)
#undef X
    }
    set.fps = std::clamp(set.fps, 0, 2); set.scale = std::clamp(set.scale, 0, 2); set.backdrop = std::clamp(set.backdrop, 0, 2); set.speed = std::clamp(set.speed, 0, 4); set.trip = sat(set.trip); set.music = sat(set.music); set.sfx = sat(set.sfx);
    std::ifstream g(dir_ + "/records.txt"); while (std::getline(g, line)) { std::istringstream i(line); Record r; std::string k; if (i >> r.best >> r.last >> r.played >> r.runs >> r.stage && std::getline(i >> std::ws, k)) rec_[k] = r; }
}

// ---------------------------------------------------------------- levels
float Game::exposure(int ex) const { if (collection_ == 0) return ex ? 1.35f : 1.f; auto& m = lib.levels[(size_t)level_[1]].mults; return m.empty() ? 1.f : m[(size_t)std::clamp(ex, 0, (int)m.size() - 1)]; }
int Game::exposures() const { return collection_ == 0 ? 2 : std::max(1, (int)lib.levels[(size_t)level_[1]].mults.size()); }
std::string Game::exposureName(int ex) const { if (collection_ == 0) return ex ? "OVEREXPOSED" : "NORMAL"; float m = exposure(ex); std::string s = num(m, 2); while (s.back() == '0') s.pop_back(); if (s.back() == '.') s.pop_back(); return "×" + s; }
std::string Game::levelKey(int col, int lv, int ex) const {
    if (col == 0) { const LevelDef& d = kLevels[(size_t)lv]; return std::string("apothem:") + d.id + (d.mods & Daily ? ":" + today() : "") + (ex ? ":over" : ""); }
    const PackLevel& l = lib.levels[(size_t)lv]; return lib.key(l) + ":x" + num(ex < (int)l.mults.size() ? l.mults[(size_t)ex] : 1.f, 3);
}
std::string Game::recordKey() const { return levelKey(collection_, level_[collection_], exposure_[collection_]); }

// The player's own copies of Open Hexagon's songs, found by name anywhere in the Music folder: "arcadia.ogg" and "Arcadia.mp3" both belong to the level that asks for arcadia.
static std::string lower(std::string t) { for (char& c : t) c = (char)std::tolower((unsigned char)c); return t; }
void Game::findSongs() {
    namespace fs = std::filesystem; mySongs_.clear(); std::error_code e; int seen = 0;
    for (fs::recursive_directory_iterator i(fs::path(dir_) / "Music", fs::directory_options::skip_permission_denied, e), end; !e && i != end && ++seen < 5000; i.increment(e)) { const std::string x = lower(i->path().extension().string()); for (const char* k : {".ogg", ".mp3", ".m4a", ".flac", ".wav"}) if (x == k) mySongs_.emplace(lower(i->path().stem().string()), i->path().string()); }
}
std::string Game::songFile(const PackMusic& m) const { std::error_code e; if (std::filesystem::exists(m.file, e)) return m.file; auto i = mySongs_.find(lower(std::filesystem::path(m.file).stem().string())); return i == mySongs_.end() ? std::string() : i->second; }
// The song of the level on screen. In the menu it blends in once you stop on a level; a song that is already playing carries on.
bool Game::packSong(const std::string& id, double at) {
    const PackDirector* p = packDir(); if (!p || !set.packMusic) return false; auto t = p->pack->music.find(id); if (t == p->pack->music.end()) return false; findSongs(); const std::string f = songFile(t->second); if (f.empty()) return false;
    auto& g = t->second.segments; if (at < 0) at = g.empty() ? 0 : g[first_ || mode_ != Mode::Run ? 0 : (size_t)(freshSeed() % g.size())]; const std::string key = "file " + f; if (mode_ == Mode::Demo && key == song_) return true; if (!snd_.song(f, at, sim_->ls.syncMusic ? sim_->dmSync() : 1)) return false; song_ = key; mine_ = &t->second; playing_ = nullptr; songBpm_ = sim_->dir->bpm(*sim_); songAt_ = lead_; songT_ = 0; return true;
}
void Game::music(float fade, uint64_t seed) {
    songWait_ = 0; if (!sim_) return; if (const PackDirector* p = packDir()) if (packSong(p->musicId, -1)) return; mine_ = nullptr;
    float bpm = sim_->dir->bpm(*sim_); std::string id = def() ? def()->id : lib.levels[(size_t)simLv_].id, key = id + " " + num(bpm, 1);
    if (mode_ == Mode::Demo && key == song_) return; song_ = key; songBpm_ = bpm; songAt_ = lead_; songT_ = 0; playing_ = tune_.track; playFrom_ = from_; snd_.music(playing_, bpm, songAt_, fade, from_);
}

void Game::build(Mode m, uint64_t seed) {
    const Mode was = sim_ ? mode_ : Mode::Run; mode_ = m; simCol_ = collection_; simLv_ = level_[collection_]; simEx_ = exposure_[collection_]; float dm = exposure(simEx_); std::unique_ptr<Director> d = simCol_ == 0 ? makeLevel(simLv_) : makePackLevel(lib, simLv_); if (!d) { toast("That level could not be opened."); return; }
    if (m == Mode::Watch) { seed = play_.seed; dm = play_.difficulty; }
    view_.start(def()); bot_.reset(); sim_ = std::make_unique<Sim>(std::move(d), seed, dm, set.practice && m == Mode::Run, m == Mode::Run && first_); sim_->begin(); view_.start(def()); lead_ = sim_->musicSeconds(def()) * sim_->dir->bpm(*sim_) / 60; acc_ = 0; playAt_ = 0; lastBits_ = 0; swapBuf_ = 0; flare_ = flareOn_ = 0; ramp_ = 1; bannerT_ = 9; titleT_ = 0; newBest_ = beatBest_ = false; deadT_ = 0; queue_.clear();
    unscored_ = set.practice || set.speed > 0 || autoplay; if (m == Mode::Run) { tape_ = {}; tape_.key = recordKey(); tape_.seed = seed; tape_.difficulty = dm; auto i = rec_.find(tape_.key); bestBefore_ = i == rec_.end() ? 0 : i->second.best; }
    if (!sim_->dir->error.empty()) toast("This level's script stopped: " + sim_->dir->error);
    plan(); if (m != Mode::Demo || was != Mode::Demo) { song_.clear(); songWait_ = 0; } if (songWait_ <= 0) music(m != Mode::Demo ? 0.12f : was != Mode::Demo ? 0.9f : 1.2f, seed);
}
// Which track, from where, and on which beats the level evolves. Apothem levels evolve at fixed times, so the whole run is known from the start. Open Hexagon levels keep to their own scripts.
void Game::plan() {
    tune_ = tuneFor(def() ? def()->id : lib.levels[(size_t)simLv_].id); const bool demo = mode_ == Mode::Demo; from_ = tune_.starts[demo || !set.vary ? 0 : (size_t)(freshSeed() % tune_.starts.size())]; cues_ = {Cue{}}; said_ = 0; if (demo) return;
    if (def()) { const double bps = sim_->dir->bpm(*sim_) / 60; for (int i = 1; i < kStages; ++i) cues_.push_back({(double)std::lround(kStageAt[i] * bps), i}); }
}
void Game::demo() { build(Mode::Demo, freshSeed() % 100000 + 1); iris_ = set.demo ? 0.0f : 1; }
void Game::preview() { wait_ = 0; demo(); }
void Game::open(int c, int l, int e) { collect(c); level_[collection_] = std::clamp(l, 0, levels() - 1); exposure_[collection_] = std::clamp(e, 0, exposures() - 1); slide_ = (float)level_[collection_]; preview(); }
void Game::begin(uint64_t seed) {
    if (collection_ == 0 && kLevels[(size_t)level_[0]].mods & Daily) seed = hashStr("apothem " + recordKey());
    first_ = mode_ == Mode::Demo; wait_ = 0; build(Mode::Run, seed ? seed : freshSeed()); go(Screen::Play); if (def()) iris_ = 0.12f; else { iris_ = 1; left_ = held_ & 1; right_ = held_ & 2; focus_ = held_ & 4; swap_ = held_ & 8; if (first_) beep(Sfx::Select); beep(Sfx::Beep); }       // Open Hexagon starts at once, and a key you still hold still counts
    beep(Sfx::Start); Record& r = rec_[tape_.key]; if (!unscored_) { ++r.runs; dirty_ = true; }
}
void Game::watch(const Replay& r) { play_ = r; wait_ = 0; build(Mode::Watch, r.seed); go(Screen::Play); iris_ = def() ? 0.12f : 1; }

void Game::ended() {
    Sim& s = *sim_; endScore_ = s.score(); endStage_ = def() ? s.stage : 0; deadT_ = 0; go(Screen::Dead); if (mode_ == Mode::Watch) return;
    tape_.ticks = (uint32_t)s.ticks; tape_.score = endScore_; if (unscored_) return;
    Record& r = rec_[tape_.key]; r.last = endScore_; r.played += (float)s.seconds(); r.stage = std::max(r.stage, endStage_); dirty_ = true;
    if (endScore_ > r.best) { r.best = endScore_; newBest_ = true; if (bestBefore_ > 0 || !def()) beep(Sfx::Best); if (set.replays) { char n[32]; std::snprintf(n, sizeof n, "%016llx.apr", (unsigned long long)hashStr(tape_.key)); tape_.save(dir_ + "/Replays/" + n); } } else if (!def()) beep(Sfx::Over);
    saveT_ = 0.8f;
}

// ---------------------------------------------------------------- input
void Game::go(Screen s) { screen = s; inScreen_ = 0; hits_.clear(); left_ = right_ = focus_ = slow_ = false; swap_ = false; wantCursor = s != Screen::Play; }
void Game::collect(int c) { if (c == 1 && lib.levels.empty()) { toast("No Open Hexagon packs found."); return; } collection_ = c; exposure_[c] = std::clamp(exposure_[c], 0, exposures() - 1); if (c == 1) { exposure_[1] = 0; for (int i = 0; i < exposures(); ++i) if (std::abs(exposure(i) - 1) < std::abs(exposure(exposure_[1]) - 1)) exposure_[1] = i; } slide_ = (float)level_[c]; }
void Game::select(int d) {
    int n = levels(), to = mod(level_[collection_] + d, n); if (std::abs(to - level_[collection_]) > n / 2 && n > 2) slide_ += d > 0 ? -(float)n : (float)n;
    level_[collection_] = to; int keep = exposure_[collection_]; exposure_[collection_] = collection_ == 0 ? keep : 0; if (collection_ == 1) for (int i = 0; i < exposures(); ++i) if (std::abs(exposure(i) - 1) < std::abs(exposure(exposure_[1]) - 1)) exposure_[1] = i;
    beep(Sfx::Move, (float)to); wait_ = 0.16f; songWait_ = 0.5f; titleT_ = 0;
}
void Game::key(Key k, bool down, double time) {
    if (const uint8_t b = k == Key::Left ? 1 : k == Key::Right ? 2 : k == Key::Focus ? 4 : k == Key::Act ? 8 : 0) held_ = down ? held_ | b : held_ & ~b;
    if (screen == Screen::Play && mode_ == Mode::Run) {
        if (!def() && (k == Key::Up || k == Key::Replay)) { if (down) { if (!unscored_ && sim_->score() > bestBefore_) ended(); begin(0); } return; }      // starts over at any time, as in Open Hexagon
        uint8_t w = k == Key::Left ? 0 : k == Key::Right ? 1 : k == Key::Focus ? 2 : k == Key::Act || k == Key::Up ? 3 : k == Key::Down || k == Key::Slow ? 4 : 255;
        if (w != 255) { if (queue_.size() < 256) queue_.push_back({time, w, down}); return; }
    }
    if (!down) return;
    nav(k);
}
void Game::steer(int side, bool down, double t) { if (screen == Screen::Play && mode_ == Mode::Run) { if (queue_.size() < 256) queue_.push_back({t, (uint8_t)side, down}); } }
void Game::focusLost() { if (screen == Screen::Play && mode_ == Mode::Run && !autoplay) { go(Screen::Paused); } left_ = right_ = focus_ = slow_ = swap_ = false; held_ = 0; save(); }

void Game::nav(Key k) {
    switch (screen) {
        case Screen::Welcome: {
            static const int pre[3] = {2, 1, 3}; int was = welcome_;
            if (k == Key::Left) welcome_ = std::max(0, welcome_ - 1); if (k == Key::Right) welcome_ = std::min(2, welcome_ + 1);
            if (was != welcome_) { preset(set, pre[welcome_]); settingsChanged = true; beep(Sfx::Move); }
            if (k == Key::Act || k == Key::Enter) { set.welcomed = true; dirty_ = true; save(); beep(Sfx::Select); go(Screen::Menu); } break; }
        case Screen::Menu:
            if (k == Key::Left) select(-1); if (k == Key::Right) select(1);
            if (k == Key::Up || k == Key::Down) { int e = std::clamp(exposure_[collection_] + (k == Key::Up ? 1 : -1), 0, exposures() - 1); if (e != exposure_[collection_]) { exposure_[collection_] = e; beep(Sfx::Move, (float)e); wait_ = 0.16f; songWait_ = 0.5f; } }
            if (k == Key::Tab) { collect(1 - collection_); beep(Sfx::Select); songWait_ = 0.35f; preview(); titleT_ = 0; }
            if (k == Key::Act || k == Key::Enter) begin(0); if (k == Key::Options) { beep(Sfx::Select); go(Screen::Options); }
            if (k == Key::Replay || k == Key::Watch) { Replay r; char n[32]; std::snprintf(n, sizeof n, "%016llx.apr", (unsigned long long)hashStr(recordKey())); if (r.load(dir_ + "/Replays/" + n)) watch(r); else toast(r.old ? "Your saved run was recorded before these levels played as they do now." : "No saved run for this level yet."); } break;
        case Screen::Options: {
            auto& rows = sections_[(size_t)section_].rows; int n = (int)rows.size();
            if (k == Key::Up) { row_ = mod(row_ - 1, n); beep(Sfx::Move, (float)row_); } if (k == Key::Down) { row_ = mod(row_ + 1, n); beep(Sfx::Move, (float)row_); }
            if (k == Key::Tab) { section_ = (section_ + 1) % (int)sections_.size(); row_ = 0; beep(Sfx::Select); }
            if (k == Key::Left || k == Key::Right || k == Key::Act || k == Key::Enter) { rows[(size_t)row_].change(set, k == Key::Left ? -1 : k == Key::Right ? 1 : 0); snd_.gains(set.music, set.sfx); settingsChanged = dirty_ = true; beep(Sfx::Move); if (rows[(size_t)row_].name[0] == 'L' && set.demo != shown_.demo) demo(); shown_ = set; }
            if (k == Key::Back || k == Key::Options) { save(); beep(Sfx::Back); go(Screen::Menu); } break; }
        case Screen::Play: if (k == Key::Back) { if (mode_ == Mode::Watch) { go(Screen::Menu); demo(); } else { beep(Sfx::Back); go(Screen::Paused); } } if (mode_ == Mode::Watch && (k == Key::Act || k == Key::Enter)) { go(Screen::Menu); demo(); } break;
        case Screen::Paused: if (k == Key::Act || k == Key::Enter) { go(Screen::Play); ramp_ = 0; } if (k == Key::Replay) begin(0); if (k == Key::Back) { beep(Sfx::Back); if (!unscored_) { ended(); save(); } go(Screen::Menu); demo(); } break;
        case Screen::Dead: if (deadT_ < (def() ? 0.28f : 0.167f)) break;
            if (k == Key::Act || k == Key::Enter || k == Key::Up || (!def() && k == Key::Replay)) { if (mode_ == Mode::Watch) { go(Screen::Menu); demo(); } else begin(0); }
            if ((k == Key::Watch || (def() && k == Key::Replay)) && !tape_.moments.empty() && set.replays && screen == Screen::Dead) watch(tape_); if (k == Key::Back) { save(); beep(Sfx::Back); go(Screen::Menu); demo(); } break;
    }
}

void Game::pointer(float x, float y, bool down, bool click, float scroll) {
    if (screen == Screen::Play) return; V2 was = mouse_; mouse_ = {x, y};
    if (scroll != 0) { drag_ += scroll; while (std::abs(drag_) >= 1) { int d = drag_ > 0 ? 1 : -1; drag_ -= (float)d; nav(screen == Screen::Options ? (d > 0 ? Key::Down : Key::Up) : (d > 0 ? Key::Right : Key::Left)); } return; }
    if (click) { for (size_t i = hits_.size(); i-- > 0;) { Hit h = hits_[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) { h.go(); return; } } if (screen == Screen::Paused || (screen == Screen::Dead && (def() || deadT_ > 0.5f))) nav(Key::Act); }
    mouseDown_ = down; (void)was;
}

// ---------------------------------------------------------------- time
int Game::wantedFps() const { int cap = set.fps == 0 ? 0 : set.fps == 1 ? 120 : 60; if (screen == Screen::Play || (screen == Screen::Dead && deadT_ < 1.5f)) return cap; return screen == Screen::Paused || (mode_ == Mode::Demo && !set.demo && inScreen_ > 1.5f) ? 30 : 60; }

void Game::update(double now) {
    if (last_ < 0) last_ = now; float dt = clampf((float)(now - last_), 0, 0.1f); double from = now - dt; last_ = now; dt_ = dt; t_ += dt; inScreen_ += dt; bannerT_ += dt; titleT_ += dt; toastT_ += dt; if (screen == Screen::Dead) deadT_ += dt;
    slide_ = approach(slide_, (float)level_[collection_], 14, dt); iris_ = std::min(1.f, iris_ + dt / 0.42f); if (saveT_ > 0 && (saveT_ -= dt) <= 0) save();
    if (wait_ > 0 && (wait_ -= dt) <= 0) preview(); if (songWait_ > 0 && (songWait_ -= dt) <= 0) music(1.2f, freshSeed());
    if (mode_ == Mode::Demo && sim_) {       // Behind the menu the music keeps its own steady time. A new round waits for the next beat and joins it, however soon the last one ended.
        const double was = songAt_; if (songT_ > 0) songAt_ += (now - songT_) * songBpm_ / 60; songT_ = now;
        if ((sim_->seconds() > 100 || (sim_->dead && (deadT_ += dt) > 1.6f)) && std::floor(songAt_ - lead_) > std::floor(was - lead_)) demo();
    }
    const bool frozen = screen == Screen::Paused || (mode_ == Mode::Demo && !set.demo);
    if (sim_ && !frozen) {
        Sim& s = *sim_; const bool run = mode_ == Mode::Run && screen == Screen::Play; if (ramp_ < 1) ramp_ = std::min(1.f, ramp_ + dt / 0.7f);
        bool slow = run && slow_ && flare_ > 0 && set.flare && def() && !s.dead; flareOn_ = approach(flareOn_, slow ? 1 : 0, slow ? 14 : 8, dt); if (slow) { flare_ = std::max(0.f, flare_ - dt / 3.2f); if (flare_ <= 0) slow_ = false; }
        float rate = (run ? set.speedFactor() : 1) * mix(1, 0.45f, flareOn_) * smooth(0.15f + 0.85f * ramp_); acc_ += dt * rate * kTickRate; int n = std::min((int)acc_, 60); acc_ -= n; if (acc_ > 1) acc_ = 0; swapBuf_ = std::max(0.f, swapBuf_ - dt);
        for (int i = 0; i <= n; ++i) {
            double at = i == n ? now : from + (now - from) * (i + 1) / std::max(1, n);
            while (!queue_.empty() && queue_.front().t <= at) { Press p = queue_.front(); queue_.erase(queue_.begin()); switch (p.what) { case 0: left_ = p.down; if (p.down) lastDir_ = -1; break; case 1: right_ = p.down; if (p.down) lastDir_ = 1; break; case 2: focus_ = p.down; break; case 3: swap_ = p.down; if (p.down) swapBuf_ = 0.12f; break; case 4: slow_ = p.down; if (p.down && flare_ > 0.02f && set.flare && def()) beep(Sfx::Slow); break; } }
            if (i == n) break;
            Input in; if (mode_ == Mode::Watch) { while (playAt_ < play_.moments.size() && play_.moments[playAt_].tick <= (uint32_t)s.ticks) lastBits_ = play_.moments[playAt_++].bits; in.move = (int8_t)((lastBits_ & 3) - 1); in.focus = lastBits_ & 4; in.swap = lastBits_ & 8; }
            else if (mode_ == Mode::Demo || autoplay) in = bot_.think(s);
            else { in.move = (int8_t)(left_ && right_ ? lastDir_ : left_ ? -1 : right_ ? 1 : 0); in.focus = focus_; if (def()) { in.swap = swapBuf_ > 0 && s.ls.swapEnabled && s.swapReady(); if (in.swap) swapBuf_ = 0; } else in.swap = swap_; }      // Open Hexagon: held down, it jumps again as soon as it can
            if (mode_ == Mode::Run && !s.dead) { uint8_t b = (uint8_t)((in.move + 1) | (in.focus ? 4 : 0) | (in.swap ? 8 : 0)); if (b != lastBits_ || tape_.moments.empty()) { tape_.moments.push_back({(uint32_t)s.ticks, b}); lastBits_ = b; } }
            s.step(in);
            for (size_t e = 0; e < s.events.size(); ++e) { Event ev = s.events[e]; view_.event(ev, s, set); const bool loud = mode_ != Mode::Demo;
                switch (ev.type) {
                    case Event::Sound: if (loud && (!def() || ev.sfx != Sfx::Stage)) beep(ev.sfx, ev.value); break;
                    case Event::Graze: if (loud) { beep(Sfx::Graze); if (set.flare) flare_ = std::min(1.f, flare_ + 0.07f + 0.10f * ev.value); } break;
                    case Event::Music: { const bool was = first_; first_ = true; packSong(ev.text, ev.value); first_ = was; break; }
                    case Event::Death: deadT_ = 0; break;
                    default: break; } }
            s.events.clear();
            if (run && def() && !beatBest_ && !unscored_ && bestBefore_ > 0 && s.score() > bestBefore_ && !s.dead) { beatBest_ = true; beep(Sfx::Best); banner_ = "NEW BEST"; bannerSub_.clear(); bannerT_ = 0; }
            if (!s.dir->error.empty() && toastT_ > 6) toast("This level's script stopped: " + s.dir->error);
        }
        if (s.dead && screen == Screen::Play) ended();
        const bool menu = mode_ == Mode::Demo, waiting = menu && songWait_ > 0; float bpm = s.dir->bpm(s), pr = def() ? rate : rate * s.ls.musicPitch; const double beat = menu ? songAt_ : s.musicSeconds(def()) * bpm / 60;
        const int lv = !def() ? 0 : menu ? s.stage : levelOf(cues_, beat);
        if (!menu && lv > said_ && !s.dead) { static const char* word[] = {"", "OPENING", "WIDER", "BRIGHTER", "BURNING", "CLEAR", "BLINDING", "WIDE OPEN"}; said_ = lv; beep(Sfx::Stage, (float)lv); banner_ = kStageNames[lv]; bannerSub_ = word[lv]; bannerT_ = 0; }
        Settings v = set; if (screen == Screen::Menu) v.trip = std::min(v.trip, 0.8f); view_.update(s, v, def(), dt, (float)acc_, {playing_, playFrom_, playing_ && set.music > 0.001f ? snd_.curves(playing_) : nullptr, beat, lv, def() ? bpm : bpm * s.ls.musicPitch}); view_.look.flare = run && set.flare && def() ? flare_ : 0; view_.look.flareOn = flareOn_;
        // The menu plays a slightly closed version, and dips a little more while you flick through levels.
        // The sound closes for the last beat before a level evolves, and opens again as it lands.
        bool near = false; if (!menu) for (const Cue& c : cues_) near |= c.beat > beat && c.beat - beat < 1; snd_.sync(beat, menu ? 1 : pr, menu ? (waiting ? 0.70f : 0.90f) : std::min(mix(1, 0.62f, flareOn_), near ? 0.58f : 1), s.dead && !menu); if (!def() && s.dead && !menu) snd_.stop();
    }
    if (screen == Screen::Paused || (mode_ == Mode::Demo && !set.demo)) snd_.stop();
}

// ---------------------------------------------------------------- drawing helpers
std::string Game::clock(float t) const { return num(t, 2); }
float Game::fit(Font f, float size, float x, float y, const std::string& in, Col c, float maxW, float align, float track) {
    std::string s = in; float w = r_.measure(f, size, s, track); if (w > maxW) { float k = std::max(0.68f, maxW / w); size *= k; track *= k; while (s.size() > 4 && r_.measure(f, size, s + "…", track) > maxW) { do s.pop_back(); while (!s.empty() && ((uint8_t)s.back() & 0xC0) == 0x80); if (s.back() == ' ') s.pop_back(); } if (s != in) s += "…"; }
    return r_.text(f, size, x, y, s, c, align, track);
}
int Game::wrap(Font f, float size, float x, float y, float maxW, float lead, const std::string& s, Col c, int maxLines, float align) {
    int lines = 0; std::string line; auto flush = [&] { if (lines < maxLines) r_.text(f, size, x, y + lead * lines, line, c, align); ++lines; line.clear(); };
    std::string word; for (size_t i = 0; i <= s.size(); ++i) { char ch = i < s.size() ? s[i] : ' '; if (ch != ' ' && ch != '\n') { word += ch; continue; }
        if (!word.empty()) { std::string t = line.empty() ? word : line + " " + word; if (!line.empty() && r_.measure(f, size, t) > maxW) { flush(); line = word; } else line = t; word.clear(); } if (ch == '\n') flush(); }
    if (!line.empty()) flush(); return lines;
}

// Closing and opening blades between scenes.
void Game::wipe() {
    if (iris_ >= 1) return; float o = smoother(iris_), rr = 20 + o * 820, tw = (1 - o) * 0.9f; V2 c{r_.width() / 2 + (mode_ == Mode::Demo ? r_.width() * 0.16f : 0), 360}; const int n = 8; Col a = view_.look.deep.scaled(0.55f), b = view_.look.deep.scaled(0.9f); a.a = b.a = 1;
    for (int i = 0; i < n; ++i) { float a0 = i * kTau / n + tw, a1 = (i + 1) * kTau / n + tw; V2 p = c + polar(a0, rr), q = c + polar(a1, rr), u = c + polar(a1 + 0.5f, 2600), v = c + polar(a0 + 0.5f, 2600); r_.quad(p, q, u, v, i & 1 ? a : b, i & 1 ? a : b); r_.line(p, c + polar(a0 + 0.5f, 2600), 1.2f, view_.look.accent.alpha(0.25f)); }
}

void Game::draw() {
    r_.begin(); hits_.clear(); const float W = r_.width(); Settings v = set; if (set.contrast) v.backdrop = std::min(1, v.backdrop);
    bool world = sim_ != nullptr; Look k = view_.look; float shade = 0;
    if (screen == Screen::Menu || screen == Screen::Welcome || screen == Screen::Options) { k.shake.x += W * (screen == Screen::Welcome ? 0.f : 0.17f) * kViewHeight / 720; k.shake.y += screen == Screen::Welcome ? 0 : 34; if (screen == Screen::Menu) k.zoom *= 0.96f; }
    float ox = 0; if (screen == Screen::Welcome) {       // the title's O is the level itself
        float a = r_.measure(Font::Display, 118, "AP", 22), b = r_.measure(Font::Display, 118, "THEM", 22), o = 130; ox = W / 2 - (a + o + b) / 2 + a + o / 2; k.shake = {(ox - W / 2) * kViewHeight / 720, (158 - 360) * kViewHeight / 720.f}; k.zoom = 0.92f * (1 + (k.zoom - 1) * 0.6f); k.pitch *= 0.5f; k.bowl *= 0.5f; k.twist *= 0.5f; titleO_ = ox; }
    if (world) r_.world(*sim_, k, v);
    // Flashes are drawn on top, limited, and can be turned off.
    if (sim_ && set.flash) { float f = def() ? (sim_->dead ? sat(1 - deadT_ / 0.22f) * 0.55f : 0) : sat(sim_->flash / 255) * 0.85f; if (mode_ == Mode::Demo) f *= 0.3f; if (f > 0.004f) r_.rect(0, 0, W, 720, sim_->flashCol.alpha(f)); }
    if (sim_ && def() && sim_->practice && sim_->hitFlash > 0) { float a = sim_->hitFlash * 0.5f; Col c{1, 0.2f, 0.15f, a}, z = c.alpha(0); r_.quad({0, 0}, {W, 0}, {W, 90}, {0, 90}, c, z); r_.quad({0, 720}, {W, 720}, {W, 630}, {0, 630}, c, z); }
    (void)shade; wipe();
    switch (screen) { case Screen::Welcome: drawWelcome(); break; case Screen::Menu: drawMenu(); break; case Screen::Options: drawOptions(); break; case Screen::Play: drawHud(); break; case Screen::Dead: drawDead(); break; case Screen::Paused: drawPaused(); break; }
    if (toastT_ < 5 && !toast_.empty()) { float a = sat((5 - toastT_) * 2) * sat(toastT_ * 6); r_.rect(0, 0, W, 34, Col{0, 0, 0, 0.7f * a}); fit(Font::Label, 14, W / 2, 22, toast_, ink(a), W - 60, 0.5f); }
    if (set.stats && !stats.empty()) { r_.rect(W - 250, 694, 250, 26, {0, 0, 0, 0.5f}); r_.text(Font::Label, 12, W - 12, 711, stats, ink(0.85f), 1, 0.3f, true); }
}

// ---------------------------------------------------------------- playing
void Game::drawHud() {
    if (!def()) { drawPackHud(); return; } const Sim& s = *sim_; const float W = r_.width(), M = 34; Col ac = view_.look.accent; auto say = [&](Font f, float size, float x, float y, const std::string& t, Col c, float al = 0, float tr = 0, bool fd = false) { if (!def()) r_.text(f, size, x + size * 0.03f + 1, y + size * 0.03f + 1, t, Col{0, 0, 0, 0.75f * c.a}, al, tr, fd); return r_.text(f, size, x, y, t, c, al, tr, fd); };
    { Col p{0, 0, 0, def() ? 0.55f : 0.75f}; auto shade = [&](V2 o, float rx, float ry) { for (int i = 0; i < 10; ++i) { float a = i * kPi / 20, b = (i + 1) * kPi / 20; r_.quad(o, o, o + V2{std::cos(b) * rx, std::sin(b) * ry}, o + V2{std::cos(a) * rx, std::sin(a) * ry}, p, p.alpha(0)); } }; shade({0, 0}, 420, 210); if (def()) shade({W, 0}, -620, 150); }
    float sc = s.score(); say(Font::Display, 62, M, 72, clock(sc), kInk, 0, 0.5f, true);
    // the ring being filled: how far to the next stop, or to the best
    if (def()) {
        int st = s.stage; float a = kStageAt[st], b = st + 1 < kStages ? kStageAt[st + 1] : a + 60, f = sat(((float)s.seconds() - a) / (b - a)); r_.rect(M, 84, 150, 3, ink(0.18f)); r_.rect(M, 84, 150 * f, 3, ac);
        for (int i = 0; i < kStages; ++i) { float x = W - M - (kStages - 1 - i) * 44.f; bool on = i <= st; r_.text(Font::Label, i == st ? 17 : 13, x, 52, kStageNames[i] + 2, on ? (i == st ? ac : ink(0.75f)) : ink(0.28f), 0.5f); r_.rect(x - 0.75f, 60, 1.5f, i == st ? 10 : 6, on ? ac : ink(0.28f)); }
    }
    if (bestBefore_ > 0 && mode_ == Mode::Run) say(Font::Label, 14, M, 108, beatBest_ ? "NEW BEST" : "BEST " + clock(bestBefore_), beatBest_ ? ac : ink(0.6f), 0, 0.6f, true);
    if (mode_ == Mode::Watch) say(Font::Label, 14, W - M, 690, "REPLAY   Space to leave", ink(0.75f), 1, 0.6f); else if (s.practice) say(Font::Label, 14, W - M, 690, "PRACTICE   not scored", ink(0.75f), 1, 0.6f); else if (set.speed) say(Font::Label, 14, W - M, 690, num(set.speedFactor() * 100, 0) + " % SPEED   not scored", ink(0.75f), 1, 0.6f);
    if (titleT_ < 2.6f && mode_ == Mode::Run) { float a = sat((2.6f - titleT_) * 1.6f); const char* tip = def() ? (def()->mods & Blinks ? "Space jumps to the far side" : titleT_ < 9 && set.flare && rec_[tape_.key].runs < 4 ? "Close calls charge the ring. Hold ↓ to slow time." : def()->line) : ""; say(Font::Display, 40, W / 2, 640, def() ? def()->name : lib.levels[(size_t)simLv_].name, ink(a), 0.5f, 3); if (*tip) say(Font::Label, 16, W / 2, 668, tip, ink(a * 0.75f), 0.5f); if (set.music > 0.001f && playing_) say(Font::Label, 13, W / 2, 694, credit(playing_), ink(a * 0.6f), 0.5f); }
    if (set.banners && bannerT_ < 1.5f) {              // slams in, holds, and flies past
        const float t = bannerT_, a = sat(t * 9) * sat((1.5f - t) * 2.6f), z = t < 0.14f ? mix(2.6f, 0.94f, 1 - (1 - t / 0.14f) * (1 - t / 0.14f)) : t < 0.24f ? mix(0.94f, 1, (t - 0.14f) / 0.10f) : t < 1.05f ? 1 + 0.03f * (t - 0.24f) : mix(1.024f, 1.5f, (t - 1.05f) / 0.45f * (t - 1.05f) / 0.45f), y = def() ? 178 : 612;       // Open Hexagon levels write their own words at the top
        say(Font::Display, 132 * z, W / 2, y + 132 * (z - 1) * 0.35f, banner_, mixc(kInk, ac, 0.2f).alpha(a), 0.5f, 2); if (!bannerSub_.empty()) say(Font::Display, 34, W / 2, y + 44, bannerSub_, ac.alpha(a * sat((t - 0.05f) * 6)), 0.5f, 11 + 26 * std::exp(-t * 11)); }
    if (!s.message.empty() && !def()) { std::istringstream i(s.message); std::string l; float y = 176; while (std::getline(i, l) && y < 330) { float w = r_.measure(Font::Display, 42, l, 1), z = w > W - 120 ? 42 * (W - 120) / w : 42; say(Font::Display, z, W / 2, y, l, kInk, 0.5f, 1); y += z * 1.08f; } }
}

// Open Hexagon levels keep Open Hexagon's own screen: the time in the corner, the level's lines under it and its messages at the top, all in the level's colour with an outline.
void Game::drawPackHud() {
    const Sim& s = *sim_; PackDirector* p = static_cast<PackDirector*>(sim_->dir.get()); const float W = r_.width(), u = 720 / 768.f, M = 16; const PackLevel& lv = lib.levels[(size_t)simLv_]; const bool mono = set.contrast; Col c = mono ? kInk : p->style.calc(p->style.text), o = mono ? Col{0, 0, 0, 1} : p->style.bg(0); c.a = 1; o.a = 0.85f;
    auto say = [&](Font f, float size, float x, float y, const std::string& t, float line, float al = 0, bool fixed = false) { for (int i = 0; i < 8; ++i) { const V2 d = polar(i * kTau / 8, line); r_.text(f, size, x + d.x, y + d.y, t, o, al, 0.5f, fixed); } r_.text(f, size, x, y, t, c, al, 0.5f, fixed); };
    auto upper = [](std::string t) { for (char& q : t) q = (char)std::toupper((unsigned char)q); return t; };
    say(Font::Display, 70 * u, M, M + 50, s.scoreOverridden ? p->shown() : num(std::floor(s.seconds() * 1000) / 1000, 3), 2, 0, true);
    std::string t; if (s.ls.tutorial) t += "TUTORIAL MODE\n"; if (s.practice) t += "PRACTICE, NOT SCORED\n"; if (s.ls.swapEnabled) t += "SWAP ENABLED\n"; if (set.speed) t += num(set.speedFactor() * 100, 0) + " % SPEED, NOT SCORED\n"; if (mode_ == Mode::Watch) t += "REPLAY, SPACE TO LEAVE\n"; else if (s.dead) { t += "PRESS SPACE TO RESTART\n"; if (set.replays) t += "PRESS Y TO REPLAY\n"; t += "PRESS ESC FOR THE MENU\n"; }
    { const std::string own = p->status(); if (!own.empty()) t += "\n" + own; float y = M + 76; std::istringstream in(t); std::string l; while (std::getline(in, l)) { if (!l.empty()) say(Font::Label, 20 * u, M, y, l, 1.2f); y += l.empty() ? 12 : 23; } }
    if (!s.message.empty()) { std::istringstream in(s.message); std::string l; float y = 720 / 5.5f + 26; while (std::getline(in, l) && y < 420) { const float w = r_.measure(Font::Display, 34 * u, l, 0.5f), z = w > W - 80 ? 34 * u * (W - 80) / w : 34 * u; say(Font::Display, z, W / 2, y, l, 1.2f, 0.5f); y += 37; } }
    if (s.dead && newBest_ && !unscored_ && mode_ == Mode::Run) say(Font::Display, 64 * u + 8 * std::sin(deadT_ * 3.6f), W / 2, 596, "NEW PERSONAL BEST!", 3, 0.5f);
    say(Font::Label, 17, M, 720 - M - 18, upper(lv.name), 1.2f); { const std::string x = exposure(simEx_) != 1 && simLv_ == level_[1] ? "   " + exposureName(simEx_) : ""; say(Font::Label, 13, M, 720 - M, upper(lib.packs[(size_t)lv.pack].name) + x, 1); }
    if (titleT_ < 5 && (mine_ || playing_) && set.music > 0.001f) say(Font::Label, 13, W - M, 720 - M, mine_ ? credit(*mine_) : credit(playing_), 1, 1);
}

void Game::drawDead() {
    if (!def()) { drawPackHud(); return; }
    const float W = r_.width(), a = smooth(deadT_ / 0.35f); Col ac = view_.look.accent; if (a <= 0) return;
    Col z{0, 0, 0, 0.80f * a}; r_.quad({0, 0}, {W, 0}, {W, 330}, {0, 330}, z, z.alpha(0.25f * a)); r_.quad({0, 330}, {W, 330}, {W, 460}, {0, 460}, z.alpha(0.25f * a), z.alpha(0.78f * a)); r_.rect(0, 460, W, 260, z.alpha(0.78f * a));
    std::string top = mode_ == Mode::Watch ? "END OF REPLAY" : newBest_ && !unscored_ ? (bestBefore_ > 0 ? "NEW BEST" : "FIRST MARK SET") : def() ? def()->name : lib.levels[(size_t)simLv_].name; bool win = mode_ != Mode::Watch && newBest_ && !unscored_;
    r_.text(Font::Label, win ? 20 : 17, W / 2, 92, top, win ? ac.alpha(a) : ink(0.75f * a), 0.5f, 4);
    float up = deadT_ > 0.6f ? endScore_ : endScore_ * (1 - std::exp(-deadT_ * 9)); r_.text(Font::Display, 168, W / 2, 250, clock(up), ink(a), 0.5f, 2, true);
    if (def()) { float x0 = W / 2 - 280, w = 560, yy = 494; r_.rect(x0, yy, w, 2, ink(0.25f * a)); auto px = [&](float t) { for (int i = 0; i + 1 < kStages; ++i) if (t < kStageAt[i + 1]) return x0 + w * (i + (t - kStageAt[i]) / (kStageAt[i + 1] - kStageAt[i])) / (kStages - 1); return x0 + w; };
        r_.rect(x0, yy - 1, px(std::max(0.f, up)) - x0, 4, ac.alpha(a)); for (int i = 0; i < kStages; ++i) { float x = x0 + w * i / (kStages - 1); bool on = i <= endStage_; r_.rect(x - 1, yy - 6, 2, 14, on ? ac.alpha(a) : ink(0.35f * a)); r_.text(Font::Label, 14, x, yy + 28, kStageNames[i], on ? ink(a) : ink(0.4f * a), 0.5f); }
        if (bestBefore_ > 0) { float x = px(bestBefore_); r_.quad({x, yy - 9}, {x, yy - 9}, {x + 5, yy - 18}, {x - 5, yy - 18}, ink(a), ink(a)); } }
    if (!unscored_ && mode_ == Mode::Run) { auto i = rec_.find(tape_.key); if (i != rec_.end()) r_.text(Font::Label, 16, W / 2, 570, "Best " + clock(i->second.best) + "      Run " + std::to_string(i->second.runs) + (sim_->grazes ? "      Close calls " + std::to_string(sim_->grazes) : ""), ink(0.75f * a), 0.5f, 0.3f, true); } else if (mode_ == Mode::Run) r_.text(Font::Label, 16, W / 2, 570, "This run is not scored", ink(0.75f * a), 0.5f);
    r_.text(Font::Label, 18, W / 2, 634, mode_ == Mode::Watch ? "Space  back to the menu" : "Space  again", ink(a), 0.5f, 0.6f); if (mode_ == Mode::Run) r_.text(Font::Label, 14, W / 2, 664, set.replays ? "R  watch that run          Esc  menu" : "Esc  menu", ink(0.6f * a), 0.5f, 0.4f);
}

void Game::drawPaused() {
    const float W = r_.width(); r_.rect(0, 0, W, 720, {0, 0, 0, 0.62f}); r_.text(Font::Display, 96, W / 2, 236, "PAUSED", kInk, 0.5f, 6); r_.text(Font::Label, 18, W / 2, 520, "Space  carry on", kInk, 0.5f, 0.6f); r_.text(Font::Label, 14, W / 2, 552, "R  start again          Esc  menu", ink(0.6f), 0.5f, 0.4f);
}

// ---------------------------------------------------------------- menu
void Game::barrel(float y) {
    const float W = r_.width(), R = W * 0.56f, step = 0.29f; const int n = levels(); Col ac = view_.look.accent; Col a{0.03f, 0.03f, 0.04f, 0.92f}, b{0.10f, 0.10f, 0.12f, 0.92f};
    r_.quad({0, y}, {W, y}, {W, y + 34}, {0, y + 34}, a, b); r_.quad({0, y + 34}, {W, y + 34}, {W, y + 78}, {0, y + 78}, b, a); r_.rect(0, y, W, 1, ink(0.22f)); r_.rect(0, y + 78, W, 1, ink(0.12f));
    for (int k = -28; k <= 28; ++k) { float d = std::floor(slide_ * 5) / 5 + k * 0.2f - slide_, g = d * step; if (std::abs(g) > 1.45f) continue; float x = W / 2 + std::sin(g) * R, c = std::cos(g); int m = (int)std::lround((slide_ + d) * 5); bool big = m % 5 == 0; r_.rect(x - 0.6f, y + 3, 1.2f, big ? 13 : 7, ink(0.5f * c * (big ? 1 : 0.6f))); }
    for (int i = -5; i <= 5; ++i) { int at = (int)std::lround(slide_) + i, id = mod(at, n); if (n < 11 && (at < 0 || at >= n)) continue; float g = (at - slide_) * step; if (std::abs(g) > 1.4f) continue; float x = W / 2 + std::sin(g) * R, c = std::cos(g); std::string s = collection_ == 0 ? kLevels[(size_t)id].name : lib.levels[(size_t)id].name; bool on = id == level_[collection_] && std::abs(at - slide_) < 0.6f; float maxW = R * (std::sin(std::abs(g) + step / 2) - std::sin(std::abs(g) - step / 2)) * 0.88f; fit(Font::Label, 17, x, y + 46, s, on ? ac : ink(0.15f + 0.6f * c * c), maxW, 0.5f, 0.6f);
        auto it = rec_.find(levelKey(collection_, id, id == level_[collection_] ? exposure_[collection_] : 0)); if (it != rec_.end() && it->second.best > 0) { bool clear = collection_ == 0 && it->second.stage >= kClearStage; float w = r_.measure(Font::Label, 11, clock(it->second.best), 0.3f, true), tx = x + (clear ? 6 : 0); r_.text(Font::Label, 11, tx, y + 65, clock(it->second.best), clear ? ac.alpha(0.3f + 0.7f * c * c) : ink(0.5f * c * c), 0.5f, 0.3f, true); if (clear) r_.arc({tx - w / 2 - 8, y + 61}, 3.2f, 1.6f, 0, kTau, ac.alpha(0.3f + 0.7f * c * c)); } int dd = i + (int)std::lround(slide_) - (int)std::lround((float)level_[collection_]); if (dd) hit(x - maxW / 2, y, maxW, 78, [this, dd] { select(dd); }); else hit(x - maxW / 2, y, maxW, 78, [this] { nav(Key::Act); }); }
    r_.quad({W / 2, y + 9}, {W / 2, y + 9}, {W / 2 + 7, y - 4}, {W / 2 - 7, y - 4}, ac, ac);
}

void Game::drawMenu() {
    const float W = r_.width(), L = 56, y0 = 582; Col ac = view_.look.accent; Col z{0.01f, 0.01f, 0.02f, set.demo ? 0.80f : 0.92f};
    r_.quad({0, 0}, {0, 720}, {W * 0.62f, 720}, {W * 0.62f, 0}, z, z.alpha(0)); r_.quad({0, 720}, {W, 720}, {W, 470}, {0, 470}, z, z.alpha(0));
    r_.quad({0, 0}, {W, 0}, {W, 130}, {0, 130}, z.alpha(own_() ? 0.45f : 0.8f), z.alpha(0));
    r_.text(Font::Display, 34, L, 68, "APOTHEM", kInk, 0, 7);
    struct Tab { const char* n; int c; }; float x = W - L; for (Tab t : {Tab{"SETTINGS", 2}, Tab{"OPEN HEXAGON", 1}, Tab{"APOTHEM LEVELS", 0}}) { float w = r_.measure(Font::Label, 15, t.n, 1.2f); bool on = t.c == collection_; r_.text(Font::Label, 15, x - w, 64, t.n, on ? kInk : ink(0.55f), 0, 1.2f); if (on) r_.rect(x - w, 74, w, 2, ac); int c = t.c; hit(x - w - 10, 40, w + 20, 44, [this, c] { if (c == 2) nav(Key::Options); else if (c != collection_) nav(Key::Tab); }); x -= w + 34; }
    const int lv = level_[collection_], ex = exposure_[collection_]; const bool own = collection_ == 0; const PackLevel* pl = own ? nullptr : &lib.levels[(size_t)lv]; std::string name = own ? kLevels[(size_t)lv].name : pl->name; for (char& c : name) c = (char)std::toupper((unsigned char)c);
    float in = 1 - std::exp(-titleT_ * 11), a = sat(in), dx = (1 - in) * 18; char cnt[24]; std::snprintf(cnt, sizeof cnt, "%d / %d", lv + 1, levels()); r_.text(Font::Label, 15, L, 232, cnt, ink(0.55f), 0, 1, true);
    fit(Font::Display, 108, L - 3 + dx, 326, name, ink(a), std::min(W * 0.52f, 620.f), 0, 1.5f);
    float y = 360; if (own) y += 24.f * wrap(Font::Label, 18, L, y, 440, 24, kLevels[(size_t)lv].line, ink(0.8f * a), 2); else { y += 22.f * wrap(Font::Label, 16, L, y, 460, 22, pl->desc, ink(0.8f * a), 3); const Pack& pk = lib.packs[(size_t)pl->pack]; r_.text(Font::Label, 13, L, y + 2, "by " + pl->author + ", " + pk.name + " pack", ink(0.5f * a)); y += 22; }
    { const PackMusic* m = nullptr; if (!own && set.packMusic) { auto& all = lib.packs[(size_t)pl->pack].music; auto i = all.find(pl->musicId); if (i != all.end() && !songFile(i->second).empty()) m = &i->second; } r_.text(Font::Label, 13, L, y + 2, m ? credit(*m) : credit(tuneFor(own ? std::string(kLevels[(size_t)lv].id) : pl->id).track), ink(0.5f * a)); y += 22; }
    y = std::max(y + 14, 418.f); auto it = rec_.find(recordKey()); Record rc = it == rec_.end() ? Record{} : it->second;
    float sx = L; auto stat = [&](const char* n, const std::string& v) { r_.text(Font::Label, 12, sx, y, n, ink(0.5f), 0, 1); sx += std::max(76.f, r_.text(Font::Display, 34, sx, y + 34, v, kInk, 0, 0.5f, true) - sx + 34); };
    stat("BEST", rc.best > 0 ? clock(rc.best) : "0.00"); if (own) stat("REACHED", rc.runs ? kStageNames[std::clamp(rc.stage, 0, 7)] : "none"); stat("RUNS", std::to_string(rc.runs));
    // exposure
    y += 66; float ey = y; x = L; int n = exposures(), from = std::clamp(ex - 2, 0, std::max(0, n - 5)); for (int i = from; i < std::min(n, from + 5); ++i) { std::string s = exposureName(i); float w = r_.measure(Font::Label, 15, s, 0.8f) + 26; bool on = i == ex; if (on) r_.rect(x, ey, w, 30, ac); else { r_.rect(x, ey, w, 30, Col{0, 0, 0, 0.45f}); r_.rect(x, ey + 29, w, 1, ink(0.35f)); } r_.text(Font::Label, 15, x + 13, ey + 20.5f, s, on ? Col{0.03f, 0.03f, 0.05f, 1} : ink(0.75f), 0, 0.8f); hit(x, ey, w, 30, [this, i] { if (i != exposure_[collection_]) { exposure_[collection_] = i; beep(Sfx::Move); wait_ = 0.16f; } }); x += w + 8; }
    barrel(y0); std::string keys = "← →  level      ↑ ↓  " + std::string(own ? "exposure" : "difficulty") + "      Space  play      Tab  " + (own ? "Open Hexagon" : "Apothem levels") + "      R  best run      ,  settings"; r_.text(Font::Label, 13, W / 2, 697, keys, ink(0.62f), 0.5f, 0.3f);
}

void Game::drawWelcome() {
    const float W = r_.width(); Col z{0.01f, 0.01f, 0.02f, 0.10f}; r_.quad({0, 0}, {W, 0}, {W, 230}, {0, 230}, z, z.alpha(0.34f)); r_.quad({0, 230}, {W, 230}, {W, 330}, {0, 330}, z.alpha(0.34f), z.alpha(0.82f)); r_.rect(0, 330, W, 390, z.alpha(0.82f)); Col ac = view_.look.accent;
    r_.text(Font::Display, 118, titleO_ - 64, 200, "AP", kInk, 1, 22); r_.text(Font::Display, 118, titleO_ + 66, 200, "THEM", kInk, 0, 22); r_.text(Font::Label, 19, W / 2, 278, "Stay in the light as the iris closes.", ink(0.85f), 0.5f);
    r_.text(Font::Label, 17, W / 2, 336, "How much trip would you like?", kInk, 0.5f, 0.4f);
    struct O { const char *n, *a, *b; } o[3] = {{"FULL", "Every effect on: strong", "motion, flashing light"}, {"BALANCED", "Moving light,", "brief flashes"}, {"STILL", "Little motion,", "fewest flashes"}}; const float bw = 250, gap = 22, x0 = W / 2 - (bw * 3 + gap * 2) / 2;
    for (int i = 0; i < 3; ++i) { float x = x0 + i * (bw + gap); bool on = i == welcome_; r_.rect(x, 372, bw, 132, on ? ac : Col{0, 0, 0, 0.55f}); if (!on) r_.rect(x, 503, bw, 1, ink(0.35f)); Col t = on ? Col{0.03f, 0.03f, 0.05f, 1} : kInk; r_.text(Font::Display, 40, x + bw / 2, 420, o[i].n, t, 0.5f, 2); r_.text(Font::Label, 15, x + bw / 2, 452, o[i].a, t.alpha(0.8f), 0.5f); r_.text(Font::Label, 15, x + bw / 2, 473, o[i].b, t.alpha(0.8f), 0.5f);
        hit(x, 372, bw, 132, [this, i] { if (welcome_ == i) { nav(Key::Act); return; } while (welcome_ < i) nav(Key::Right); while (welcome_ > i) nav(Key::Left); }); }
    r_.text(Font::Label, 16, W / 2, 566, "← →  choose          Space  start", kInk, 0.5f, 0.5f); r_.text(Font::Label, 14, W / 2, 600, "If flashing light can affect you, choose Still and stay off the Open Hexagon levels: some of them flash strongly by design.", ink(0.95f), 0.5f); r_.text(Font::Label, 14, W / 2, 620, "Everything can be changed later in settings.", ink(0.65f), 0.5f);
}

// ---------------------------------------------------------------- settings
void Game::preset(Settings& s, int w) {
    Settings d; auto keep = s; s = d; s.welcomed = keep.welcomed; s.music = keep.music; s.sfx = keep.sfx; s.packMusic = keep.packMusic; s.speed = keep.speed; s.practice = keep.practice; s.contrast = keep.contrast; s.flare = keep.flare; s.banners = keep.banners; s.vary = keep.vary; s.replays = keep.replays; s.stats = keep.stats;
    if (w == 0) { s.fps = 2; s.scale = 1; s.glow = false; s.backdrop = 1; s.particles = false; s.demo = false; s.warp = false; }
    if (w == 2) { s.trip = 1; s.echo = s.split = s.kaleido = true; s.hdr = true; }
    if (w == 3) { s.trip = 0.2f; s.flash = s.shake = s.tilt = s.field = s.warp = s.pulse = false; s.backdrop = 1; }
}
int Game::presetOf() const { for (int i = 0; i < 4; ++i) { Settings s = set; preset(s, i); bool same = true;
#define X(n) same = same && s.n == set.n;
    APO_FIELDS(X)
#undef X
    if (same) return i; } return 4; }

void Game::buildSections() {
    using S = Settings; auto onoff = [](const char* n, const char* h, bool S::*m) { return Row{n, h, [m](const S& s) { return std::string(s.*m ? "On" : "Off"); }, [m](S& s, int) { s.*m = !(s.*m); }, nullptr}; };
    auto pick = [](const char* n, const char* h, int S::*m, std::vector<const char*> v) { int c = (int)v.size(); return Row{n, h, [m, v](const S& s) { return std::string(v[(size_t)(s.*m)]); }, [m, c](S& s, int d) { s.*m = mod(s.*m + (d ? d : 1), c); }, nullptr}; };
    auto slide = [](const char* n, const char* h, float S::*m) { return Row{n, h, [m](const S& s) { return num(s.*m * 100, 0) + " %"; }, [m](S& s, int d) { int v = (int)std::lround(s.*m * 10) + d; if (!d) v = v >= 10 ? 0 : v + 1; s.*m = std::clamp(v, 0, 10) / 10.f; }, [m](const S& s) { return s.*m; }}; };
    auto artist = [this](const char* n, const char* by, const char* url, const char* at) {
        std::string list; for (const Track& t : allTracks()) if (t.by == by) list += (list.empty() ? "" : ", ") + t.title; notes_.push_back(list + ". CC BY 4.0, cut to loops.");
        return Row{n, notes_.back().c_str(), [at](const S&) { return std::string(at); }, [this, url](S&, int d) { if (!d) request = url; }, nullptr};
    };
    notes_.clear(); sections_ = {
        {"GRAPHICS", {{"Preset", "Sets everything on this page and the next in one go. Lean uses the least power.", [this](const S&) { static const char* n[] = {"Lean", "Balanced", "Spectacle", "Still", "Your own"}; return std::string(n[presetOf()]); }, [this](S& s, int d) { int p = presetOf(); preset(s, p == 4 ? 1 : mod(p + (d ? d : 1), 4)); }, nullptr},
            pick("Frame rate", "The most frames drawn each second while playing. Menus always use 60.", &S::fps, {"As fast as the screen", "Up to 120", "Up to 60"}), pick("Resolution", "Lower values draw fewer pixels and scale them up.", &S::scale, {"Full", "Three quarters", "Half"}),
            onoff("Edge smoothing", "Smooths jagged edges. Uses no extra memory on Apple chips.", &S::smoothing), onoff("Glow", "Soft light around walls, sparks and the player.", &S::glow), onoff("Depth", "Raised walls here, stacked layers in Open Hexagon levels.", &S::depth),
            pick("Background", "Living adds bending light and beat rings. This is the heaviest effect.", &S::backdrop, {"Black", "Plain", "Living"}), onoff("Particles", "Sparks on close calls, new stops and the end of a run.", &S::particles), onoff("HDR highlights", "Brighter wall edges on displays that support it.", &S::hdr)}},
        {"TRIP", {slide("Strength", "Scales every effect on this page together. At 0 the room holds still. Open Hexagon levels keep the look their makers gave them.", &S::trip), onoff("Spinning room", "The whole room turns.", &S::spin), onoff("Circling camera", "The view leans over and circles the room. Leans further as a level evolves.", &S::tilt), onoff("Bending field", "The floor and walls sink into tunnels, swell into domes and ripple on the beat.", &S::field), onoff("Move to the music", "The room swells softly on the main beats, and the light follows.", &S::pulse), onoff("Colour changes", "New colours each time a level evolves.", &S::drift), onoff("Ripple", "The background bends like water.", &S::warp), onoff("Shake", "Jolts when a level evolves and at the end of a run.", &S::shake), onoff("Flashes", "Bright flashes on the beat and when a level evolves. Turn off if flashing light affects you.", &S::flash),
            onoff("Light trails", "", &S::echo), onoff("Colour split", "", &S::split), onoff("Kaleidoscope", "", &S::kaleido)}},
        {"EXTRAS", {onoff("Slow time", "Passing close to a wall charges a ring. Hold ↓ to spend it. Apothem levels only.", &S::flare), onoff("Player trail", "A streak of light behind the player.", &S::trail), onoff("Call-outs", "Names each evolution as it lands.", &S::banners), onoff("Live menu", "Plays the chosen level behind the menu. Off saves power.", &S::demo), onoff("Vary the start", "Each run starts at a different place in the track.", &S::vary), onoff("Replays", "Keeps your last run and your best run on each level. About 2 KB each.", &S::replays), onoff("Performance readout", "Shows frame rate, graphics time and memory in the corner.", &S::stats),
            {"Open Hexagon packs", "Put your own packs, with their music, in this folder and reopen the game.", [](const S&) { return std::string("Show folder"); }, [this](S&, int) { request = "packs"; }, nullptr}}},
        {"ASSIST", {pick("Game speed", "Slower runs are not scored.", &S::speed, {"100 %", "90 %", "80 %", "70 %", "60 %"}), onoff("Practice", "Walls pass through you. Runs are not scored.", &S::practice), onoff("High contrast", "White walls on black, with a yellow player.", &S::contrast)}},
        {"SOUND", {slide("Music", "By Eric Skiff and Shane Ivers. Credits are below.", &S::music), slide("Effects", "Clicks, close calls and cues.", &S::sfx), onoff("Original songs", "Open Hexagon levels play their own songs once you have added them. Until then they use tracks from this game.", &S::packMusic),
            {"Add your songs", "Put the .ogg files from your copy of Open Hexagon in this folder. Each pack has a Music folder; whole folders work too.", [](const S&) { return std::string("Show folder"); }, [this](S&, int) { request = "music"; }, nullptr},
            artist("Music by Eric Skiff", "Eric Skiff", "https://ericskiff.com/music/", "ericskiff.com"), artist("Music by Shane Ivers", "Shane Ivers", "https://www.silvermansound.com/", "silvermansound.com")}},
    };
    shown_ = set;
}
std::vector<std::string> Game::sectionNames() const { std::vector<std::string> v; for (auto& s : sections_) v.push_back(s.name); return v; }

void Game::drawOptions() {
    const float W = r_.width(), L = 56, P = 600; Col ac = view_.look.accent; Col z{0.015f, 0.015f, 0.025f, 0.90f}; r_.rect(0, 0, L + P, 720, z); r_.quad({L + P, 0}, {L + P, 720}, {L + P + 120, 720}, {L + P + 120, 0}, z, z.alpha(0));
    r_.text(Font::Display, 34, L, 68, "SETTINGS", kInk, 0, 5); float x = L; for (size_t i = 0; i < sections_.size(); ++i) { const char* n = sections_[i].name; float w = r_.measure(Font::Label, 15, n, 1.2f); bool on = (int)i == section_; r_.text(Font::Label, 15, x, 116, n, on ? kInk : ink(0.5f), 0, 1.2f); if (on) r_.rect(x, 125, w, 2, ac); int k = (int)i; hit(x - 8, 94, w + 16, 38, [this, k] { section_ = k; row_ = 0; beep(Sfx::Select); }); x += w + 28; }
    auto& rows = sections_[(size_t)section_].rows; const float h = rows.size() > 11 ? 38 : 42; float y = 150; for (size_t i = 0; i < rows.size(); ++i, y += h) {
        const Row& r = rows[i]; bool on = (int)i == row_; if (on) r_.rect(L - 14, y, P, h - 4, ink(0.10f)); if (on) r_.rect(L - 14, y, 3, h - 4, ac); r_.text(Font::Label, 18, L, y + 25, r.name, on ? kInk : ink(0.78f)); std::string v = r.value(set); bool off = v == "Off"; float vx = L + P - 30;
        if (r.bar) { float f = r.bar(set), bw = 150, bx = vx - 60 - bw; r_.rect(bx, y + 17, bw, 4, ink(0.2f)); r_.rect(bx, y + 17, bw * f, 4, ac); r_.rect(bx + bw * f - 2, y + 11, 4, 16, kInk); }
        else if (v == "On" || off) { float bx = vx - 40; r_.rect(bx, y + 10, 40, 18, off ? ink(0.16f) : ac); r_.rect(off ? bx + 2 : bx + 22, y + 12, 16, 14, off ? ink(0.7f) : Col{0.03f, 0.03f, 0.05f, 1}); vx -= 52; }
        r_.text(Font::Label, 16, vx, y + 25, v, off ? ink(0.5f) : kInk, 1, 0.2f, true); int k = (int)i; hit(L - 14, y, P, h - 4, [this, k] { row_ = k; nav(mouse_.x < 330 || !sections_[(size_t)section_].rows[(size_t)k].bar ? Key::Act : mouse_.x < 56 + 600 - 165 ? Key::Left : Key::Right); });
    }
    std::string help = rows[(size_t)row_].help; if (help.empty()) { static const std::map<std::string, const char*> m{{"Light trails", "Bright things leave spiralling echoes."}, {"Colour split", "Colours separate towards the edges of the screen."}, {"Kaleidoscope", "Mirrors the echoes six ways around the edge."}}; help = std::string(m.at(rows[(size_t)row_].name)) + " Uses extra memory only while on."; }
    wrap(Font::Label, 15, L, 640, P - 20, 20, help, ink(0.75f), 2); r_.text(Font::Label, 13, L, 697, "↑ ↓  choose      ← →  change      Tab  next page      Esc  done", ink(0.6f), 0, 0.3f);
    if (!stats.empty()) { r_.text(Font::Label, 13, W - 30, 697, stats, ink(0.8f), 1, 0.3f, true); }
}

} // namespace apo
