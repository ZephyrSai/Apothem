#import <Foundation/Foundation.h>
#include "pack.hpp"
#include <lua.hpp>
#include <tuple>

namespace apo {

// ---------------------------------------------------------------- Style colours
void Style::step(float ft, float mult) {
    swapNow += ft * mult; if (swapNow > maxSwap) swapNow = 0;
    hueNow += hueInc * ft * mult;
    if (hueNow < hueMin) { if (pingPong) { hueNow = hueMin; hueInc = -hueInc; } else hueNow = hueMax; }
    else if (hueNow > hueMax) { if (pingPong) { hueNow = hueMax; hueInc = -hueInc; } else hueNow = hueMin; }
    pulseNow += pulseInc * ft;
    if (pulseNow < pulseMin) { pulseInc = -pulseInc; pulseNow = pulseMin; } else if (pulseNow > pulseMax) { pulseInc = -pulseInc; pulseNow = pulseMax; }
}
Col Style::calc(const StyleColor& s) const {
    Col c = s.value;
    if (s.dynamic) {
        Col d = hue(std::fmod(hueNow + s.shift, 360.f) / 360.f);
        if (s.main) c = d;
        else if (s.offsetMode) { if (s.offset != 0) { auto wrap = [](float v) { return ((int)(v * 255.f + 0.001f) & 255) / 255.f; }; c.r = wrap(c.r + d.r / s.offset); c.g = wrap(c.g + d.g / s.offset); c.b = wrap(c.b + d.b / s.offset); } c.a = 1; }
        else c = s.darkness != 0 ? Col{d.r / s.darkness, d.g / s.darkness, d.b / s.darkness, 1} : d;
    }
    return {sat(c.r + s.pulse.r * pulseNow), sat(c.g + s.pulse.g * pulseNow), sat(c.b + s.pulse.b * pulseNow), sat(c.a + s.pulse.a * pulseNow)};
}
Col Style::bg(int i) const {
    if (colors.empty()) return {0, 0, 0, 1};
    int n = (int)colors.size(), rot = n > 1 ? (int)(swapNow / (maxSwap / 2.f)) + bgOffset : 0;
    return calc(colors[(size_t)mod(i + rot, n)]);
}
Col Style::capCol() const {
    switch (capMode) { case 0: return mainCol(); case 1: return mainCol().scaled(1 / 1.4f); case 3: return calc(cap); default: return bg(capIndex); }
}

// ---------------------------------------------------------------- Files
static NSDictionary* readJson(const std::string& path) {
    @autoreleasepool {
        NSData* d = [NSData dataWithContentsOfFile:@(path.c_str())]; if (!d) return nil;
        id o = [NSJSONSerialization JSONObjectWithData:d options:NSJSONReadingJSON5Allowed error:nil];
        return [o isKindOfClass:NSDictionary.class] ? o : nil;
    }
}
static std::string str(id o, const char* def = "") { return [o isKindOfClass:NSString.class] ? std::string([o UTF8String]) : std::string(def); }
static float num(NSDictionary* d, NSString* k, float def) { id o = d[k]; return [o isKindOfClass:NSNumber.class] ? [o floatValue] : def; }
static bool flag(NSDictionary* d, NSString* k, bool def) { id o = d[k]; return [o isKindOfClass:NSNumber.class] ? [o boolValue] : def; }
static Col color(id o, Col def) {
    if (![o isKindOfClass:NSArray.class] || [o count] < 3) return def;
    auto at = [&](NSUInteger i, float d) { return i < [o count] && [o[i] isKindOfClass:NSNumber.class] ? [o[i] floatValue] / 255.f : d; };
    return {at(0, 0), at(1, 0), at(2, 0), at(3, 1)};
}
static StyleColor styleColor(NSDictionary* d) {
    StyleColor c; if (![d isKindOfClass:NSDictionary.class]) return c;
    c.main = flag(d, @"main", false); c.dynamic = flag(d, @"dynamic", false); c.offsetMode = flag(d, @"dynamic_offset", false);
    c.darkness = num(d, @"dynamic_darkness", 1); c.shift = num(d, @"hue_shift", 0); c.offset = num(d, @"offset", 0);
    c.value = color(d[@"value"], {0, 0, 0, 1}); c.pulse = color(d[@"pulse"], {0, 0, 0, 1}); if ([d[@"pulse"] isKindOfClass:NSArray.class] && [d[@"pulse"] count] < 4) c.pulse.a = 0; return c;
}
static NSArray<NSString*>* jsonFiles(const std::string& dir) {
    NSMutableArray* out = [NSMutableArray new];
    for (NSString* f in [[NSFileManager.defaultManager contentsOfDirectoryAtPath:@(dir.c_str()) error:nil] sortedArrayUsingSelector:@selector(compare:)])
        if ([f.pathExtension.lowercaseString isEqualToString:@"json"]) [out addObject:[@(dir.c_str()) stringByAppendingPathComponent:f]];
    return out;
}

void PackLibrary::load(const std::vector<std::string>& roots) {
    packs.clear(); levels.clear();
    @autoreleasepool {
        for (size_t r = 0; r < roots.size(); ++r) for (NSString* f in [[NSFileManager.defaultManager contentsOfDirectoryAtPath:@(roots[r].c_str()) error:nil] sortedArrayUsingSelector:@selector(compare:)]) {
            std::string path = roots[r] + "/" + f.UTF8String; NSDictionary* j = readJson(path + "/pack.json"); if (!j) continue;
            Pack p; p.path = path; p.disamb = str(j[@"disambiguator"]); p.name = str(j[@"name"]); p.author = str(j[@"author"]); p.priority = num(j, @"priority", 100); p.bundled = r == 0;
            if (find(p.disamb, p.name, p.author)) continue;
            int pi = (int)packs.size();
            for (NSString* s in jsonFiles(path + "/Styles")) { NSDictionary* d = readJson(s.UTF8String); if (d) p.styles[str(d[@"id"])] = s.UTF8String; }
            for (NSString* s in jsonFiles(path + "/Music")) {
                NSDictionary* d = readJson(s.UTF8String); if (!d) continue; PackMusic m; m.title = str(d[@"name"]); m.author = str(d[@"author"]);
                std::string base = str(d[@"file_name"]); if (base.empty()) base = str(d[@"id"]) + ".ogg";
                m.file = path + "/Music/" + base;
                for (id g in d[@"segments"]) if ([g isKindOfClass:NSDictionary.class]) m.segments.push_back(num(g, @"time", 0));
                p.music[str(d[@"id"])] = m;
            }
            for (NSString* s in jsonFiles(path + "/Levels")) {
                NSDictionary* d = readJson(s.UTF8String); if (!d || !flag(d, @"selectable", true)) continue;
                PackLevel l; l.id = str(d[@"id"]); l.name = str(d[@"name"], l.id.c_str()); l.desc = str(d[@"description"]); l.author = str(d[@"author"]);
                l.styleId = str(d[@"styleId"]); l.musicId = str(d[@"musicId"]); l.lua = str(d[@"luaFile"]); l.priority = num(d, @"menuPriority", 0); l.pack = pi;
                l.mults.push_back(1); for (id m in d[@"difficultyMults"]) if ([m isKindOfClass:NSNumber.class] && [m floatValue] > 0) l.mults.push_back([m floatValue]);
                std::sort(l.mults.begin(), l.mults.end()); l.mults.erase(std::unique(l.mults.begin(), l.mults.end()), l.mults.end());
                for (char& c : l.desc) if (c == '\n') c = ' ';
                if (!l.lua.empty()) levels.push_back(l);
            }
            packs.push_back(std::move(p));
        }
        std::stable_sort(levels.begin(), levels.end(), [&](const PackLevel& a, const PackLevel& b) {
            const Pack &x = packs[(size_t)a.pack], &y = packs[(size_t)b.pack];
            if (a.pack != b.pack) return x.priority != y.priority ? x.priority < y.priority : a.pack < b.pack;
            return a.priority < b.priority; });
    }
}
const Pack* PackLibrary::find(const std::string& d, const std::string& n, const std::string& a) const {
    for (auto& p : packs) if (p.disamb == d && p.name == n && p.author == a) return &p;
    return nullptr;
}
bool PackLibrary::style(const Pack& p, const std::string& sid, Style& s) const {
    auto it = p.styles.find(sid); if (it == p.styles.end()) return false;
    @autoreleasepool {
        NSDictionary* d = readJson(it->second); if (!d) return false;
        s = Style{}; s.id = sid; s.hueMin = num(d, @"hue_min", 0); s.hueMax = num(d, @"hue_max", 360); s.hueInc = num(d, @"hue_increment", 0); s.pingPong = flag(d, @"hue_ping_pong", false);
        s.pulseMin = num(d, @"pulse_min", 0); s.pulseMax = num(d, @"pulse_max", 0); s.pulseInc = num(d, @"pulse_increment", 0); s.maxSwap = std::max(0.01f, num(d, @"max_swap_time", 100));
        s.depth = num(d, @"3D_depth", 15); s.skew = num(d, @"3D_skew", 0.18f); s.spacing = num(d, @"3D_spacing", 1); s.darken = num(d, @"3D_darken_multiplier", 1.5f);
        s.alphaMult = num(d, @"3D_alpha_multiplier", 0.5f); s.alphaFall = num(d, @"3D_alpha_falloff", 3); s.p3Max = num(d, @"3D_pulse_max", 3.2f); s.p3Min = num(d, @"3D_pulse_min", 0);
        s.p3Speed = num(d, @"3D_pulse_speed", 0.01f); s.persp = num(d, @"3D_perspective_multiplier", 1); s.over = color(d[@"3D_override_color"], {0, 0, 0, 0});
        s.mainC = styleColor(d[@"main"]); auto other = [&](NSString* k) { return d[k] ? styleColor(d[k]) : s.mainC; };
        s.player = other(@"player_color"); s.text = other(@"text_color"); s.wall = other(@"wall_color");
        id cap = d[@"cap_color"];
        if ([cap isKindOfClass:NSString.class]) s.capMode = [cap isEqualToString:@"main"] ? 0 : [cap isEqualToString:@"main_darkened"] ? 1 : 2;
        else if ([cap isKindOfClass:NSDictionary.class]) { if (flag(cap, @"legacy", true)) s.capIndex = (int)num(cap, @"index", 0); else { s.capMode = 3; s.cap = styleColor(cap); s.cap.main = false; if (!cap[@"value"]) s.cap.value = {1, 1, 1, 1}; } }
        for (id c in d[@"colors"]) s.colors.push_back(styleColor(c));
        s.hueNow = s.hueMin; return true;
    }
}

// ---------------------------------------------------------------- Script host
namespace {

template <class T> T arg(lua_State* L, int i) {
    if constexpr (std::is_same_v<T, std::string>) { size_t n = 0; const char* s = lua_tolstring(L, i, &n); return s ? std::string(s, n) : std::string(); }
    else if constexpr (std::is_same_v<T, bool>) return lua_toboolean(L, i) != 0;
    else return (T)lua_tonumber(L, i);
}
inline int push(lua_State* L, double v) { lua_pushnumber(L, v); return 1; }
inline int push(lua_State* L, float v) { lua_pushnumber(L, v); return 1; }
inline int push(lua_State* L, int v) { lua_pushnumber(L, v); return 1; }
inline int push(lua_State* L, bool v) { lua_pushboolean(L, v); return 1; }
inline int push(lua_State* L, const char* v) { lua_pushstring(L, v); return 1; }
inline int push(lua_State* L, Col c) { for (float f : {c.r, c.g, c.b, c.a}) lua_pushnumber(L, std::floor(f * 255.f + 0.01f)); return 4; }
inline int push(lua_State* L, V2 v) { lua_pushnumber(L, v.x); lua_pushnumber(L, v.y); return 2; }

class LuaDirector : public PackDirector {
public:
    LuaDirector(const PackLibrary& l, const PackLevel& lv) : lib(l), level(lv) { pack = &lib.packs[(size_t)lv.pack]; musicId = lv.musicId; lib.style(*pack, lv.styleId, style); }
    ~LuaDirector() override { if (L) lua_close(L); }

    void init(Sim& s) override {
        sim = &s; L = luaL_newstate(); if (!L) { fail("no memory for scripts"); return; }
        // Pack scripts get maths, strings and tables only: no files, no programs, no native code.
        for (auto [n, f] : std::initializer_list<std::pair<const char*, lua_CFunction>>{{"", luaopen_base}, {"table", luaopen_table}, {"string", luaopen_string}, {"math", luaopen_math}, {"bit", luaopen_bit}}) {
            lua_pushcfunction(L, f); lua_pushstring(L, n); lua_call(L, 1, 0); }
        luaJIT_setmode(L, 0, LUAJIT_MODE_ENGINE | LUAJIT_MODE_OFF);     // interpreter only: smaller, and can be interrupted
        for (const char* n : {"dofile", "loadfile", "load", "collectgarbage", "newproxy", "module", "require"}) { lua_pushnil(L); lua_setglobal(L, n); }
        lua_newtable(L); lua_setglobal(L, "io"); lua_newtable(L);
        lua_pushcfunction(L, [](lua_State* q) { lua_pushnumber(q, 0); return 1; }); lua_pushvalue(L, -1); lua_setfield(L, -3, "time"); lua_setfield(L, -2, "clock"); lua_setglobal(L, "os");
        lua_pushcfunction(L, [](lua_State*) { return 0; }); lua_setglobal(L, "print");
        bindAll(s); applyStyle(s);
        code("math.randomseed=function() end math.random=function(a,b) if not a then return u_rndReal() elseif not b then return u_rndInt(1,a) else return u_rndInt(a,b) end end");
        runFile(*pack, level.lua); call("onInit"); if (s.dead) s.dead = false;
    }
    void load(Sim&) override { call("onLoad"); }
    void step(Sim& s, float ft) override {
        call("onUpdate", ft); if (s.dead) return;
        if (s.timeline.step(s.playedMs()) && !s.mustChangeSides) { s.timeline.clear(); call("onStep"); s.timeline.reset(); }
    }
    void after(Sim& s, float ft) override {
        if (s.scoreOverridden && push_("__score")) { if (pcall(0, 1, "score")) { score = arg<std::string>(L, -1); s.customScore = (float)lua_tonumber(L, -1); lua_pop(L, 1); } }
        style.step(ft, std::pow(s.difficulty, 0.8f)); s.pulse3DSpeed = style.p3Speed; s.pulse3DMin = style.p3Min; s.pulse3DMax = style.p3Max;
    }
    std::string shown() override { return score; }
    std::string status() override {
        std::string o; if (!L) return o; for (auto& [v, n] : tracked) { lua_getglobal(L, v.c_str()); if (!lua_isnil(L, -1)) { std::string t = lua_isboolean(L, -1) ? (lua_toboolean(L, -1) ? "true" : "false") : arg<std::string>(L, -1), l = n + ": " + t; for (char& c : l) c = (char)std::toupper((unsigned char)c); o += l + "\n"; } lua_pop(L, 1); } return o;
    }
    bool input(Sim&, float ft, Input in) override {
        if (!push_("onInput")) return false;
        lua_pushnumber(L, ft); lua_pushnumber(L, in.move); lua_pushboolean(L, in.focus); lua_pushboolean(L, in.swap);
        if (!pcall(4, 1, "onInput")) return false; bool r = lua_toboolean(L, -1); lua_pop(L, 1); return r;
    }
    void increment(Sim&) override { call("onIncrement"); }
    void preDeath(Sim&) override { call("onPreDeath"); }
    void death(Sim&) override { call("onDeath"); }
    void swapped(Sim&) override { call("onCursorSwap"); }
    float bpm(const Sim& s) const override { float d = s.ls.beatPulseDelayMax; if (d < 4) return 130; float b = 3600.f / d; while (b < 95) b *= 2; while (b > 190) b *= 0.5f; return b * s.dmSync(); }

private:
    void fail(const std::string& m) { if (error.empty()) error = m; if (sim) sim->dead = true; }
    static void watchdog(lua_State* q, lua_Debug*) { luaL_error(q, "the script took too long"); }
    bool pcall(int args, int rets, const char* what) {
        bool outer = depth++ == 0; if (outer) lua_sethook(L, watchdog, LUA_MASKCOUNT, 20'000'000);
        bool ok = lua_pcall(L, args, rets, 0) == 0; if (!ok) { const char* m = lua_tostring(L, -1); fail(std::string(what) + ": " + (m ? m : "error")); lua_pop(L, 1); }
        if (--depth == 0) lua_sethook(L, nullptr, 0, 0);
        return ok;
    }
    bool push_(const char* f) { if (!L) return false; lua_getglobal(L, f); if (lua_isfunction(L, -1)) return true; lua_pop(L, 1); return false; }
    void call(const char* f) { if (push_(f)) pcall(0, 0, f); }
    void call(const char* f, float a) { if (push_(f)) { lua_pushnumber(L, a); pcall(1, 0, f); } }
    void code(const std::string& c) { if (luaL_loadbuffer(L, c.data(), c.size(), "=code")) { fail(lua_tostring(L, -1)); lua_pop(L, 1); } else pcall(0, 0, "code"); }
    void runFile(const Pack& p, const std::string& rel) {
        if (rel.find("..") != std::string::npos) { fail("script path leaves its pack: " + rel); return; }
        std::string full = p.path + "/" + rel; NSData* d; @autoreleasepool { d = [NSData dataWithContentsOfFile:@(full.c_str())]; }
        if (!d) { fail("missing script " + rel); return; }
        const char* b = (const char*)d.bytes; size_t n = d.length; if (n && b[0] == 27) { fail("compiled scripts are not allowed"); return; }
        if (n >= 3 && !memcmp(b, "\xEF\xBB\xBF", 3)) { b += 3; n -= 3; }
        const Pack* was = context; context = &p;
        if (luaL_loadbuffer(L, b, n, ("@" + rel).c_str())) { fail(lua_tostring(L, -1)); lua_pop(L, 1); } else pcall(0, 0, rel.c_str());
        context = was;
    }
    void applyStyle(Sim& s) { s.pulse3DSpeed = style.p3Speed; s.pulse3DMin = style.p3Min; s.pulse3DMax = style.p3Max; }

    // --- binding helpers: any function object becomes a script function
    struct Fn { std::function<int(lua_State*)> f; }; std::vector<std::unique_ptr<Fn>> fns;
    template <class R, class... A, size_t... I> static std::function<int(lua_State*)> wrap(std::function<R(A...)> f, std::index_sequence<I...>) {
        return [f](lua_State* q) -> int { if constexpr (std::is_void_v<R>) { f(arg<std::decay_t<A>>(q, (int)I + 1)...); return 0; } else return push(q, f(arg<std::decay_t<A>>(q, (int)I + 1)...)); };
    }
    template <class R, class... A> void reg(const std::string& n, std::function<R(A...)> f) {
        fns.push_back(std::make_unique<Fn>(Fn{wrap(std::move(f), std::index_sequence_for<A...>{})})); lua_pushlightuserdata(L, fns.back().get());
        lua_pushcclosure(L, [](lua_State* q) { return ((Fn*)lua_touserdata(q, lua_upvalueindex(1)))->f(q); }, 1); lua_setglobal(L, n.c_str());
    }
    template <class F> void fn(const std::string& n, F f) { reg(n, std::function(std::move(f))); }
    template <class T> void var(const std::string& pre, const char* n, T* p) {
        using N = std::conditional_t<std::is_same_v<T, bool>, bool, std::conditional_t<std::is_same_v<T, int>, int, float>>;
        reg(pre + "_get" + n, std::function<N()>([p] { return (N)*p; })); reg(pre + "_set" + n, std::function<void(N)>([p](N v) { *p = (T)v; }));
    }
    void nothing(std::initializer_list<const char*> names) { for (auto n : names) fn(n, [] {}); }

    void timelineFns(const char* pre, Timeline* t) {
        std::string p = pre; Sim* s = sim;
        fn(p + "_eval", [this, t](std::string c) { t->run([this, c] { code(c); }); });
        fn(p + "_kill", [t, s] { t->run([s] { s->kill(true); }); });
        fn(p + "_wait", [t](double d) { t->waitS(d / 60); }); fn(p + "_waitS", [t](double d) { t->waitS(d); }); fn(p + "_waitUntilS", [t](double d) { t->untilS(d); });
        fn(p + "_stopTime", [t, s](double d) { t->run([s, d] { s->pauseFor(d / 60); }); }); fn(p + "_stopTimeS", [t, s](double d) { t->run([s, d] { s->pauseFor(d); }); });
    }
    void bindAll(Sim& sr) {
        Sim* s = &sr; LevelState* l = &s->ls;
        // u_: utilities
        fn("u_rndReal", [s] { return s->rng.real(); }); fn("u_rndInt", [s](int a, int b) { return s->rng.irange(a, b); }); fn("u_rndIntUpper", [s](int b) { return s->rng.irange(1, b); });
        fn("u_rndSwitch", [s](int m, int a, int b) -> float { return m == 0 ? s->rng.real() : (float)(m == 1 ? s->rng.irange(1, b) : s->rng.irange(a, b)); });
        fn("u_getAttemptRandomSeed", [s] { return (double)(s->rng.seedValue & 0xFFFFFFFF); });
        fn("u_log", [](std::string) {}); fn("u_inMenu", [] { return false; }); fn("u_isHeadless", [] { return false; });
        fn("u_getVersionMajor", [] { return 2; }); fn("u_getVersionMinor", [] { return 1; }); fn("u_getVersionMicro", [] { return 7; }); fn("u_getVersionString", [] { return "2.1.7"; });
        fn("u_getWidth", [] { return 1920.f; }); fn("u_getHeight", [] { return 1080.f; });
        fn("u_isKeyPressed", [s](int k) { return (k == 71 && s->lastInput.move < 0) || (k == 72 && s->lastInput.move > 0) || (k == 38 && s->lastInput.focus) || (k == 57 && s->lastInput.swap); });
        fn("u_isMouseButtonPressed", [s](int b) { return (b == 0 && s->lastInput.move < 0) || (b == 1 && s->lastInput.move > 0) || (b == 2 && s->lastInput.swap); });
        fn("u_getPlayerAngle", [s] { return s->angle; }); fn("u_setPlayerAngle", [s](float a) { s->angle = a; s->moved = true; });
        fn("u_isFastSpinning", [s] { return s->fastSpin > 0; }); fn("u_forceIncrement", [s] { s->incrementDifficulty(); });
        fn("u_getDifficultyMult", [s] { return s->difficulty; }); fn("u_getSpeedMultDM", [s] { return s->speedMultDM(); }); fn("u_getDelayMultDM", [s] { return s->delayMultDM(); });
        fn("u_swapPlayer", [s](bool snd) { s->swapPlayer(snd); }); fn("u_haltTime", [s](double d) { s->pauseFor(d / 60); }); fn("u_clearWalls", [s] { s->walls.clear(); });
        fn("u_setFlashEffect", [s](float v) { s->flash = clampf(v, 0, 255); }); fn("u_setFlashColor", [s](int r, int g, int b) { s->flashCol = {r / 255.f, g / 255.f, b / 255.f, 1}; });
        fn("u_execScript", [this](std::string f) { runFile(context ? *context : *pack, "Scripts/" + f); });
        fn("u_execDependencyScript", [this](std::string d, std::string n, std::string a, std::string f) { const Pack* p = lib.find(d, n, a); if (p) runFile(*p, "Scripts/" + f); else fail("needs the pack \"" + n + "\" by " + a); });
        // a_: sound
        auto play = [s](std::string id) { static const std::map<std::string, Sfx> m{{"beep.ogg", Sfx::Beep}, {"increment.ogg", Sfx::Rise}, {"gameOver.ogg", Sfx::Over}, {"failure.ogg", Sfx::Over}, {"error.ogg", Sfx::Over}, {"personalBest.ogg", Sfx::Best}, {"fanfare.ogg", Sfx::Best}, {"levelUp.ogg", Sfx::Stage}, {"swap.ogg", Sfx::Blink}, {"swapBlip.ogg", Sfx::BlinkReady}, {"death.ogg", Sfx::Death}, {"go.ogg", Sfx::Start}, {"select.ogg", Sfx::Select}, {"restart.ogg", Sfx::Start}};
            auto i = m.find(id); s->sound(i == m.end() ? Sfx::Beep : i->second); };
        fn("a_playSound", play); fn("u_playSound", play); fn("a_playPackSound", play); fn("u_playPackSound", play);
        auto music = [this, s](std::string id, float t) { musicId = id; s->events.push_back({Event::Music, Sfx::Beep, id, t}); };
        fn("a_setMusic", [music](std::string id) { music(id, -1); }); fn("a_setMusicSeconds", [music](std::string id, float t) { music(id, t); });
        fn("a_setMusicSegment", [this, music](std::string id, int g) { auto i = pack->music.find(id); music(id, i != pack->music.end() && g >= 0 && g < (int)i->second.segments.size() ? i->second.segments[(size_t)g] : 0.f); });
        fn("a_syncMusicToDM", [l](bool v) { l->syncMusic = v; }); fn("a_setMusicPitch", [l](float v) { l->musicPitch = v; });
        nothing({"a_overrideBeepSound", "a_overrideIncrementSound", "a_overrideSwapSound", "a_overrideDeathSound", "steam_unlockAchievement"});
        auto drop = [this](const std::string& v) { std::erase_if(tracked, [&](auto& t) { return t.first == v; }); };
        fn("l_addTracked", [this](std::string v, std::string n) { for (auto& t : tracked) if (t.first == v) { t.second = n; return; } if (tracked.size() < 32) tracked.push_back({v, n}); }); fn("l_removeTracked", [drop](std::string v) { drop(v); }); fn("l_clearTracked", [this] { tracked.clear(); });
        // t_, e_, ct_: timelines
        timelineFns("t", &s->timeline); timelineFns("e", &s->eventTimeline); fn("t_clear", [s] { s->timeline.clear(); });
        auto msg = [s](bool always, bool snd) { return [s, always, snd](std::string m, double d) { if (always || s->first) s->eventTimeline.run([=] { s->addMessage(m, d, snd); }); }; };       // ordinary messages show on the first go only
        fn("e_messageAdd", msg(false, true)); fn("e_messageAddImportant", msg(true, true)); fn("e_messageAddImportantSilent", msg(true, false));
        fn("m_messageAdd", msg(false, true)); fn("m_messageAddImportant", msg(true, true)); fn("m_messageAddImportantSilent", msg(true, false));
        for (const char* n : {"e_clearMessages", "m_clearMessages"}) fn(n, [s] { s->messageTimeline.clear(); s->messageTimeline.reset(); });
        fn("u_kill", [s] { s->timeline.run([s] { s->kill(true); }); }); fn("u_eventKill", [s] { s->eventTimeline.run([s] { s->kill(true); }); });
        fn("e_eventStopTime", [s](double d) { s->eventTimeline.run([s, d] { s->pauseFor(d / 60); }); }); fn("e_eventStopTimeS", [s](double d) { s->eventTimeline.run([s, d] { s->pauseFor(d); }); });
        fn("e_eventWait", [s](double d) { s->eventTimeline.waitS(d / 60); }); fn("e_eventWaitS", [s](double d) { s->eventTimeline.waitS(d); }); fn("e_eventWaitUntilS", [s](double d) { s->eventTimeline.untilS(d); });
        s->customTimelines.reserve(64);
        fn("ct_create", [s] { if (s->customTimelines.size() < 64) s->customTimelines.emplace_back(); return (int)s->customTimelines.size() - 1; });
        auto ct = [s](int h) -> Timeline* { return h >= 0 && h < (int)s->customTimelines.size() ? &s->customTimelines[(size_t)h] : nullptr; };
        fn("ct_eval", [this, ct](int h, std::string c) { if (auto t = ct(h)) t->run([this, c] { code(c); }); }); fn("ct_kill", [s, ct](int h) { if (auto t = ct(h)) t->run([s] { s->kill(true); }); });
        fn("ct_wait", [ct](int h, double d) { if (auto t = ct(h)) t->waitS(d / 60); }); fn("ct_waitS", [ct](int h, double d) { if (auto t = ct(h)) t->waitS(d); }); fn("ct_waitUntilS", [ct](int h, double d) { if (auto t = ct(h)) t->untilS(d); });
        fn("ct_stopTime", [s, ct](int h, double d) { if (auto t = ct(h)) t->run([s, d] { s->pauseFor(d / 60); }); }); fn("ct_stopTimeS", [s, ct](int h, double d) { if (auto t = ct(h)) t->run([s, d] { s->pauseFor(d); }); });
        // l_: level state
        var("l", "SpeedMult", &l->speedMult); var("l", "PlayerSpeedMult", &l->playerSpeedMult); var("l", "SpeedInc", &l->speedInc); var("l", "SpeedMax", &l->speedMax);
        var("l", "RotationSpeed", &l->rotationSpeed); var("l", "RotationSpeedInc", &l->rotationSpeedInc); var("l", "RotationSpeedMax", &l->rotationSpeedMax);
        var("l", "DelayMult", &l->delayMult); var("l", "DelayInc", &l->delayInc); var("l", "DelayMin", &l->delayMin); var("l", "DelayMax", &l->delayMax); var("l", "FastSpin", &l->fastSpin); var("l", "IncTime", &l->incTime);
        var("l", "PulseMin", &l->pulseMin); var("l", "PulseMax", &l->pulseMax); var("l", "PulseSpeed", &l->pulseSpeed); var("l", "PulseSpeedR", &l->pulseSpeedR); var("l", "PulseDelayMax", &l->pulseDelayMax); var("l", "PulseInitialDelay", &l->pulseInitialDelay);
        var("l", "SwapCooldownMult", &l->swapCooldownMult); var("l", "BeatPulseMax", &l->beatPulseMax); var("l", "BeatPulseDelayMax", &l->beatPulseDelayMax); var("l", "BeatPulseInitialDelay", &l->beatPulseInitialDelay); var("l", "BeatPulseSpeedMult", &l->beatPulseSpeedMult);
        var("l", "RadiusMin", &l->radiusMin); var("l", "WallSkewLeft", &l->wallSkewLeft); var("l", "WallSkewRight", &l->wallSkewRight); var("l", "WallAngleLeft", &l->wallAngleLeft); var("l", "WallAngleRight", &l->wallAngleRight); var("l", "WallSpawnDistance", &l->wallSpawnDistance);
        var("l", "3dRequired", &l->needs3d); var("l", "ShadersRequired", &l->needsShaders); var("l", "CameraShake", &l->cameraShake); var("l", "SidesMax", &l->sidesMax); var("l", "SidesMin", &l->sidesMin); var("l", "Sides", &l->sides);
        fn("l_setSides", [l](int n) { l->sides = std::max(3, n); });
        var("l", "SwapEnabled", &l->swapEnabled); var("l", "TutorialMode", &l->tutorial); var("l", "IncEnabled", &l->incEnabled); var("l", "DarkenUnevenBackgroundChunk", &l->darkenUneven); var("l", "ManualPulseControl", &l->manualPulse); var("l", "ManualBeatPulseControl", &l->manualBeatPulse); var("l", "CurrentIncrements", &l->currentIncrements);
        var("l", "Pulse", &s->pulse); var("l", "PulseDirection", &s->pulseDir); var("l", "PulseDelay", &s->pulseDelay); var("l", "BeatPulse", &s->beatPulse); var("l", "BeatPulseDelay", &s->beatPulseDelay); var("l", "ShowPlayerTrail", &s->showTrail);
        fn("l_enableRndSideChanges", [l](bool v) { l->rndSides = v; }); fn("l_getLevelTime", [s] { return s->seconds(); }); fn("l_resetTime", [s] { s->resetTime(); }); fn("l_getOfficial", [] { return true; });
        fn("l_setRotation", [s](float v) { s->rotation = v; s->lastRotation = v; }); fn("l_getRotation", [s] { return s->rotation; });
        fn("l_overrideScore", [this](std::string v) { sim->scoreOverridden = true; code("function __score() return " + v + " end"); });
        fn("l_forceSetPulse", [s](float v) { s->pulse = v; }); fn("l_forceSetBeatPulse", [s](float v) { s->beatPulse = v; s->refreshBeatPulse(); });
        // s_: style
        Style* y = &style;
        var("s", "HueMin", &y->hueMin); var("s", "HueMax", &y->hueMax); var("s", "HueInc", &y->hueInc); var("s", "HueIncrement", &y->hueInc); var("s", "PulseMin", &y->pulseMin); var("s", "PulseMax", &y->pulseMax); var("s", "PulseInc", &y->pulseInc); var("s", "PulseIncrement", &y->pulseInc); var("s", "HuePingPong", &y->pingPong); var("s", "MaxSwapTime", &y->maxSwap);
        var("s", "3dDepth", &y->depth); var("s", "3dSkew", &y->skew); var("s", "3dSpacing", &y->spacing); var("s", "3dDarkenMult", &y->darken); var("s", "3dAlphaMult", &y->alphaMult); var("s", "3dAlphaFalloff", &y->alphaFall); var("s", "3dPulseMax", &y->p3Max); var("s", "3dPulseMin", &y->p3Min); var("s", "3dPulseSpeed", &y->p3Speed); var("s", "3dPerspectiveMult", &y->persp);
        var("s", "BGTileRadius", &y->tileRadius); var("s", "BGColorOffset", &y->bgOffset); var("s", "BGRotationOffset", &y->bgRot);
        fn("s_setCapColorMain", [y] { y->capMode = 0; }); fn("s_setCapColorMainDarkened", [y] { y->capMode = 1; }); fn("s_setCapColorByIndex", [y](int i) { y->capMode = 2; y->capIndex = i; });
        fn("s_getMainColor", [y] { return y->mainCol(); }); fn("s_getPlayerColor", [y] { return y->calc(y->player); }); fn("s_getTextColor", [y] { return y->calc(y->text); }); fn("s_get3DOverrideColor", [y] { return y->overCol(); }); fn("s_getCapColorResult", [y] { return y->capCol(); }); fn("s_getColor", [y](int i) { return y->bg(i); });
        fn("s_setStyle", [this, s](std::string id) { Style n; if (lib.style(*pack, id, n)) { style = n; applyStyle(*s); s->events.push_back({Event::StyleChange, Sfx::Beep, {}, 0}); } });
        // w_: walls, queued on the main timeline
        auto wall = [s](int side, float th, auto sp, SpeedData cu, float hm) { s->timeline.run([=] { s->spawnWall(side, th, sp(), cu, hm); }); };
        fn("w_wall", [wall, s](int a, float t) { wall(a, t, [s] { return SpeedData{s->speedMultDM()}; }, {}, 0); });
        fn("w_wallAdj", [wall, s](int a, float t, float k) { wall(a, t, [s, k] { return SpeedData{k * s->speedMultDM()}; }, {}, 0); });
        fn("w_wallAcc", [wall, s](int a, float t, float k, float ac, float lo, float hi) { wall(a, t, [=] { float m = s->speedMultDM(); return SpeedData{k * m, ac / std::pow(s->difficulty, 0.65f), lo * m, hi * m}; }, {}, 0); });
        fn("w_wallHModSpeedData", [wall, s](float h, int a, float t, float k, float ac, float lo, float hi, bool pp) { wall(a, t, [=] { return SpeedData{k * s->speedMultDM(), ac, lo, hi, pp}; }, {}, h); });
        fn("w_wallHModCurveData", [wall, s](float h, int a, float t, float k, float ac, float lo, float hi, bool pp) { wall(a, t, [s] { return SpeedData{s->speedMultDM()}; }, SpeedData{k, ac, lo, hi, pp}, h); });
        // cw_: free-form walls
        fn("cw_create", [s] { return s->makeFree(false, true); }); fn("cw_createDeadly", [s] { return s->makeFree(true, true); }); fn("cw_createNoCollision", [s] { return s->makeFree(false, false); });
        fn("cw_destroy", [s](int h) { if (auto w = s->freeWall(h)) w->alive = false; }); fn("cw_clear", [s] { s->freeWalls.clear(); });
        fn("cw_setVertexPos", [s](int h, int i, float x, float y2) { if (auto w = s->freeWall(h); w && i >= 0 && i < 4) { w->old[i] = w->p[i]; w->p[i] = {x, y2}; } });
        fn("cw_moveVertexPos", [s](int h, int i, float x, float y2) { if (auto w = s->freeWall(h); w && i >= 0 && i < 4) { w->old[i] = w->p[i]; w->p[i] = w->p[i] + V2{x, y2}; } });
        fn("cw_moveVertexPos4Same", [s](int h, float x, float y2) { if (auto w = s->freeWall(h)) for (int i = 0; i < 4; ++i) { w->old[i] = w->p[i]; w->p[i] = w->p[i] + V2{x, y2}; } });
        fn("cw_setVertexPos4", [s](int h, float a, float b, float c, float d, float e, float f, float g, float k) { if (auto w = s->freeWall(h)) { V2 n[4] = {{a, b}, {c, d}, {e, f}, {g, k}}; for (int i = 0; i < 4; ++i) { w->old[i] = w->p[i]; w->p[i] = n[i]; } } });
        fn("cw_getVertexPos", [s](int h, int i) { auto w = s->freeWall(h); return w && i >= 0 && i < 4 ? w->p[i] : V2{}; });
        fns.push_back(std::make_unique<Fn>(Fn{[s](lua_State* q) { auto w = s->freeWall((int)lua_tonumber(q, 1)); for (int i = 0; i < 4; ++i) push(q, w ? w->p[i] : V2{}); return 8; }}));
        lua_pushlightuserdata(L, fns.back().get()); lua_pushcclosure(L, [](lua_State* q) { return ((Fn*)lua_touserdata(q, lua_upvalueindex(1)))->f(q); }, 1); lua_setglobal(L, "cw_getVertexPos4");
        auto c4 = [](int r, int g, int b, int a) { return Col{r / 255.f, g / 255.f, b / 255.f, a / 255.f}; };
        fn("cw_setVertexColor", [s, c4](int h, int i, int r, int g, int b, int a) { if (auto w = s->freeWall(h); w && i >= 0 && i < 4) w->c[i] = c4(r, g, b, a); });
        fn("cw_setVertexColor4Same", [s, c4](int h, int r, int g, int b, int a) { if (auto w = s->freeWall(h)) for (Col& c : w->c) c = c4(r, g, b, a); });
        fn("cw_setVertexColor4", [s, c4](int h, int a, int b, int c, int d, int e, int f, int g, int k, int m, int n, int o, int p, int q, int r, int t, int u) { if (auto w = s->freeWall(h)) { w->c[0] = c4(a, b, c, d); w->c[1] = c4(e, f, g, k); w->c[2] = c4(m, n, o, p); w->c[3] = c4(q, r, t, u); } });
        fn("cw_setCollision", [s](int h, bool v) { if (auto w = s->freeWall(h)) w->collide = v; }); fn("cw_getCollision", [s](int h) { auto w = s->freeWall(h); return w && w->collide; });
        fn("cw_setDeadly", [s](int h, bool v) { if (auto w = s->freeWall(h)) w->deadly = v; }); fn("cw_getDeadly", [s](int h) { auto w = s->freeWall(h); return w && w->deadly; });
        fn("cw_setKillingSide", [s](int h, int v) { if (auto w = s->freeWall(h)) w->killSide = v; }); fn("cw_getKillingSide", [s](int h) { auto w = s->freeWall(h); return w ? w->killSide : 0; });
        // shdr_: pack shaders are not run; levels fall back to their plain colours
        fn("shdr_getShaderId", [](std::string) { return 0; }); fn("shdr_getDependencyShaderId", [](std::string) { return 0; });
        nothing({"shdr_setActiveFragmentShader", "shdr_resetActiveFragmentShader", "shdr_resetAllActiveFragmentShaders", "shdr_setUniformF", "shdr_setUniformFVec2", "shdr_setUniformFVec3", "shdr_setUniformFVec4", "shdr_setUniformI", "shdr_setUniformIVec2", "shdr_setUniformIVec3", "shdr_setUniformIVec4"});
    }

    const PackLibrary& lib; PackLevel level; Sim* sim = nullptr; lua_State* L = nullptr; const Pack* context = nullptr; int depth = 0; std::string score; std::vector<std::pair<std::string, std::string>> tracked;
};

} // namespace

std::unique_ptr<Director> makePackLevel(const PackLibrary& lib, int i) { return std::make_unique<LuaDirector>(lib, lib.levels[(size_t)i]); }

} // namespace apo
