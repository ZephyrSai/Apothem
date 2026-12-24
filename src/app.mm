// Apothem - the Mac app: window, display timing, keyboard, mouse and controller.
#import <AppKit/AppKit.h>
#import <GameController/GameController.h>
#import <Metal/Metal.h>
#import <QuartzCore/CAMetalDisplayLink.h>
#import <QuartzCore/CAMetalLayer.h>
#include <mach/mach.h>
#include <malloc/malloc.h>
#include "audio.hpp"

using namespace apo;

static double footprintMB() { task_vm_info_data_t i; mach_msg_type_number_t n = TASK_VM_INFO_COUNT; return task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&i, &n) == KERN_SUCCESS ? i.phys_footprint / 1048576.0 : 0; }

// Command-line switches, used by the tests: --silent (never opens sound), --data <folder>,
// --play <collection:level:exposure:seconds>, --set <name=value>, --size <w>x<h>, --unlocked (keep drawing in the background)
struct Args { bool silent = false, keep = false, full = false; std::string data, play, report; std::vector<std::string> sets; int w = 1280, h = 720, buffers = 2; };
static Args gArgs;

@interface GameView : NSView <CAMetalDisplayLinkDelegate>
@end

@interface AppDelegate : NSObject <NSApplicationDelegate, NSWindowDelegate>
@end

static GameView* gView; static NSWindow* gWindow; static bool gLeaving = false;

@implementation GameView {
    CAMetalLayer* _layer; id<MTLDevice> _dev; CAMetalDisplayLink* _link; std::unique_ptr<Renderer> _r; std::unique_ptr<Sound> _snd; AudioOut* _out; std::unique_ptr<Game> _game;
    double _target, _called, _statT, _began, _until; int _frames, _fps, _late; double _gpu, _cpu, _worst; bool _hdr, _shift, _active; id<NSObject> _awake; uint32_t _pad; std::string _shown;
    double _sumCpu, _sumGpu; long _n, _slow; std::vector<float> _gaps;
}
- (instancetype)initWithFrame:(NSRect)f {
    if (!(self = [super initWithFrame:f])) return nil;
    _dev = MTLCreateSystemDefaultDevice(); NSString* lib = [NSBundle.mainBundle pathForResource:@"default" ofType:@"metallib"]; if (_dev && lib) _r = Renderer::make((__bridge void*)_dev, lib.UTF8String);
    if (!_r) { NSAlert* a = [NSAlert new]; a.messageText = @"Apothem could not start its graphics."; a.informativeText = @"The app may be damaged. Try copying it again."; [a runModal]; exit(1); }
    self.wantsLayer = YES; self.layerContentsRedrawPolicy = NSViewLayerContentsRedrawNever;
    NSString* base = gArgs.data.empty() ? [NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject stringByAppendingPathComponent:@"Apothem"] : @(gArgs.data.c_str());
    if (gArgs.silent) _snd = std::make_unique<Sound>(); else { auto o = AudioOut::make([NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"music"].UTF8String); _out = o.get(); _snd = std::move(o); }
    _r->configure((int)(f.size.width), (int)(f.size.height), false, Settings{});
    _game = std::make_unique<Game>(*_r, *_snd, base.UTF8String, std::vector<std::string>{[NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"Packs"].UTF8String, [base stringByAppendingPathComponent:@"Packs"].UTF8String});
    malloc_zone_pressure_relief(nullptr, 0);      // hand back what reading the packs used
    [self applyTestSettings]; _snd->gains(_game->set.music, _game->set.sfx);
    _link = [[CAMetalDisplayLink alloc] initWithMetalLayer:_layer]; _link.delegate = self; _link.preferredFrameLatency = 1; _fps = -1; [self resize]; [_link addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes]; _active = true;
    return self;
}
- (void)applyTestSettings {
    Settings& s = _game->set; for (auto& a : gArgs.sets) { size_t e = a.find('='); std::string k = a.substr(0, e); float v = e == std::string::npos ? 1 : (float)atof(a.c_str() + e + 1); s.welcomed = true;
        if (k == "preset") Game::preset(s, (int)v); if (k == "fps") s.fps = (int)v; if (k == "scale") s.scale = (int)v; if (k == "backdrop") s.backdrop = (int)v; if (k == "echo") s.echo = v > 0; if (k == "split") s.split = v > 0; if (k == "kaleido") s.kaleido = v > 0; if (k == "hdr") s.hdr = v > 0; if (k == "stats") s.stats = v > 0; if (k == "demo") s.demo = v > 0; if (k == "glow") s.glow = v > 0; if (k == "smoothing") s.smoothing = v > 0; }
    if (!gArgs.play.empty()) { int c = 0, l = 0, e = 0; float t = 10; sscanf(gArgs.play.c_str(), "%d:%d:%d:%f", &c, &l, &e, &t); s.welcomed = true; if (c < 2) { _game->open(c, l, e); _game->autoplay = true; _game->begin(5); } else _game->go(c == 3 ? Screen::Options : c == 4 ? Screen::Paused : Screen::Menu); _until = t; }
}
- (CALayer*)makeBackingLayer { _layer = [CAMetalLayer layer]; _layer.device = MTLCreateSystemDefaultDevice(); _layer.framebufferOnly = YES; _layer.opaque = YES; _layer.maximumDrawableCount = gArgs.buffers; _layer.contentsGravity = kCAGravityResize; return _layer; }
- (BOOL)acceptsFirstResponder { return YES; }
- (BOOL)isFlipped { return YES; }
- (BOOL)mouseDownCanMoveWindow { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent*)e { return YES; }

- (void)resize {
    if (!_game) return; const Settings& s = _game->set; CGFloat k = self.window ? self.window.backingScaleFactor : 1; double q = s.scale == 0 ? 1 : s.scale == 1 ? 0.75 : 0.5; NSSize z = self.bounds.size; int w = std::max(16, (int)lround(z.width * k * q)), h = std::max(16, (int)lround(z.height * k * q));
    bool hdr = s.hdr && self.window.screen.maximumPotentialExtendedDynamicRangeColorComponentValue > 1.05; if (hdr != _hdr || !_layer.colorspace) { _hdr = hdr; _layer.pixelFormat = hdr ? MTLPixelFormatRGBA16Float : MTLPixelFormatBGRA8Unorm; _layer.wantsExtendedDynamicRangeContent = hdr; CGColorSpaceRef c = CGColorSpaceCreateWithName(hdr ? kCGColorSpaceExtendedDisplayP3 : kCGColorSpaceDisplayP3); _layer.colorspace = c; CGColorSpaceRelease(c); }
    _layer.contentsScale = k; _layer.drawableSize = CGSizeMake(w, h); _r->configure(w, h, hdr, s);
}
- (void)setFrameSize:(NSSize)n { [super setFrameSize:n]; [self resize]; }
- (void)viewDidChangeBackingProperties { [super viewDidChangeBackingProperties]; [self resize]; _fps = -1; }
- (void)viewDidMoveToWindow { [self resize]; NSTrackingArea* t = [[NSTrackingArea alloc] initWithRect:NSZeroRect options:NSTrackingMouseMoved | NSTrackingActiveInKeyWindow | NSTrackingInVisibleRect owner:self userInfo:nil]; [self addTrackingArea:t]; }

- (void)metalDisplayLink:(CAMetalDisplayLink*)link needsUpdate:(CAMetalDisplayLinkUpdate*)u { @autoreleasepool {
    double now = CACurrentMediaTime(); double tgt = u.targetTimestamp; if (_target > 0 && _gaps.size() < 200000 && _until > 0) _gaps.push_back((float)(tgt - _target)); _target = tgt; _called = now; if (_began == 0) _began = now;
    [self pad:now]; _game->update(tgt);
    if (_game->settingsChanged) { _game->settingsChanged = false; [self resize]; }
    if (!_game->request.empty()) { const std::string ask = std::exchange(_game->request, {}); if (ask.starts_with("https://")) [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:@(ask.c_str())]]; else [self showFolder:ask == "music" ? @"Music" : @"Packs"]; }
    if (_out) _out->tick();
    int want = _game->wantedFps(), top = (int)(self.window.screen.maximumFramesPerSecond ?: 60); want = want == 0 ? top : std::min(want, top); if (want != _fps) { _fps = want; link.preferredFrameRateRange = CAFrameRateRangeMake((float)std::min(want, 30), (float)want, (float)want); }
    _game->draw(); _r->draw((__bridge void*)u.drawable, nullptr);
    double cpu = (CACurrentMediaTime() - now) * 1000; ++_frames; _cpu += cpu; _gpu = _gpu * 0.95 + _r->gpuMs * 0.05; _sumCpu += cpu; _sumGpu += _r->gpuMs; ++_n; _worst = std::max(_worst, cpu);
    if (now - _statT > 0.5) { char b[96]; snprintf(b, sizeof b, "%.0f fps    graphics %.1f ms    game %.1f ms    %.0f MB", _frames / (now - _statT), _gpu, _cpu / _frames, footprintMB()); if (_game->set.stats || _game->screen == Screen::Options) _game->stats = b; else _game->stats.clear(); _frames = 0; _cpu = 0; _statT = now; }
    bool play = _game->screen == Screen::Play; if (play && !_awake) _awake = [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiated | NSActivityIdleDisplaySleepDisabled reason:@"Playing"]; else if (!play && _awake) { [NSProcessInfo.processInfo endActivity:_awake]; _awake = nil; }
    if (_until > 0 && now - _began > _until) { std::vector<float> g = _gaps; std::sort(g.begin(), g.end()); float med = g.empty() ? 0 : g[g.size() / 2]; long slow = std::count_if(g.begin(), g.end(), [&](float x) { return x > med * 1.5f; });
        printf("frames %ld  rate %.1f  cpu/frame %.3f ms (worst %.2f)  gpu/frame %.3f ms  late %ld  memory %.1f MB  reached %.1f s  size %dx%d\n", _n, _n / (now - _began), _sumCpu / _n, _worst, _sumGpu / _n, slow, footprintMB(), _game->sim() ? _game->sim()->seconds() : 0, (int)_layer.drawableSize.width, (int)_layer.drawableSize.height); fflush(stdout); [NSApp terminate:nil]; }
} }

- (void)setActive:(bool)on {
    if (gLeaving) on = false; else if (gArgs.keep) on = true; if (_out) { _out->allow(on); if (!on) _out->tick(); } if (on == _active) return; _active = on; if (!on) { _game->focusLost(); _game->update(CACurrentMediaTime()); if (_awake) { [NSProcessInfo.processInfo endActivity:_awake]; _awake = nil; } } _link.paused = !on; _statT = CACurrentMediaTime(); _frames = 0;
}
// Leaving: the window goes at once, the sound sinks away behind it, and only then does the app end.
- (BOOL)leave { if (!_game) return YES; [self setActive:false]; _link.paused = YES; _game->save(); return !_out || !_out->isOpen(); }
- (BOOL)quiet { return !_out || !_out->isOpen(); }
- (void)close { if (!_game) return; _link.paused = YES; [_link invalidate]; _link = nil; _game->save(); _game.reset(); _out = nullptr; _snd.reset(); }
- (void)showFolder:(NSString*)name { NSString* p = [(gArgs.data.empty() ? [NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject stringByAppendingPathComponent:@"Apothem"] : @(gArgs.data.c_str())) stringByAppendingPathComponent:name]; [NSFileManager.defaultManager createDirectoryAtPath:p withIntermediateDirectories:YES attributes:nil error:nil]; [NSWorkspace.sharedWorkspace openURL:[NSURL fileURLWithPath:p]]; }
- (void)options { if (_game->screen == Screen::Menu) _game->key(Key::Options, true, 0); else if (_game->screen == Screen::Play) _game->key(Key::Back, true, 0); }

// ---------------------------------------------------------------- input
- (double)when:(NSEvent*)e { return e.timestamp + (_target - _called); }          // from the event's clock to the frame's
- (int)map:(unsigned short)c { switch (c) { case 123: case 0: case 38: return (int)Key::Left; case 124: case 2: case 37: return (int)Key::Right; case 126: case 13: return (int)Key::Up; case 125: case 1: return (int)Key::Down; case 49: return (int)Key::Act; case 36: case 76: return (int)Key::Enter; case 53: case 12: case 51: return (int)Key::Back; case 48: return (int)Key::Tab; case 15: return (int)Key::Replay; case 16: return (int)Key::Watch; case 43: return (int)Key::Options; default: return -1; } }
- (void)keyDown:(NSEvent*)e {
    if (e.keyCode == 3 && !e.isARepeat && _game->screen != Screen::Play) { [self.window toggleFullScreen:nil]; return; } int k = [self map:e.keyCode]; if (k < 0) return;
    if (e.isARepeat && (_game->screen == Screen::Play || k > (int)Key::Down)) return; [NSCursor setHiddenUntilMouseMoves:YES]; _game->key((Key)k, true, [self when:e]);
}
- (void)keyUp:(NSEvent*)e { int k = [self map:e.keyCode]; if (k >= 0) _game->key((Key)k, false, [self when:e]); }
- (void)flagsChanged:(NSEvent*)e { bool s = e.modifierFlags & NSEventModifierFlagShift; if (s != _shift) { _shift = s; _game->key(Key::Focus, s, [self when:e]); } }
- (void)cancelOperation:(id)x {}
- (V2)at:(NSEvent*)e { NSPoint p = [self convertPoint:e.locationInWindow fromView:nil]; float k = 720 / std::max(1.f, (float)self.bounds.size.height); return {(float)p.x * k, (float)p.y * k}; }
- (void)mouseMoved:(NSEvent*)e { V2 p = [self at:e]; _game->pointer(p.x, p.y, false, false, 0); }
- (void)mouseDown:(NSEvent*)e { if (_game->screen == Screen::Play) { _game->steer(0, true, [self when:e]); return; } V2 p = [self at:e]; _game->pointer(p.x, p.y, true, true, 0); }
- (void)mouseUp:(NSEvent*)e { _game->steer(0, false, [self when:e]); }
- (void)rightMouseDown:(NSEvent*)e { _game->steer(1, true, [self when:e]); }
- (void)rightMouseUp:(NSEvent*)e { _game->steer(1, false, [self when:e]); }
- (void)otherMouseDown:(NSEvent*)e { if (_game->screen == Screen::Play) _game->steer(3, true, [self when:e]); else if (_game->screen == Screen::Dead) { _game->key(Key::Act, true, [self when:e]); _game->key(Key::Act, false, [self when:e]); } }
- (void)otherMouseUp:(NSEvent*)e { _game->steer(3, false, [self when:e]); }
- (void)scrollWheel:(NSEvent*)e { if (e.momentumPhase != NSEventPhaseNone) return; float d = (float)(std::abs(e.scrollingDeltaX) > std::abs(e.scrollingDeltaY) ? e.scrollingDeltaX : e.scrollingDeltaY); V2 p = [self at:e]; _game->pointer(p.x, p.y, false, false, -d * (e.hasPreciseScrollingDeltas ? 0.022f : 0.8f)); }
- (void)pad:(double)now {     // controller: read once a frame
    if (!GCController.current) { if (_pad) { for (int i = 0; i < (int)Key::Count; ++i) if (_pad >> i & 1) _game->key((Key)i, false, _target); _pad = 0; } return; }
    GCExtendedGamepad* g = GCController.current.extendedGamepad; if (!g) return; const bool play = _game->screen == Screen::Play; float x = g.leftThumbstick.xAxis.value, y = g.leftThumbstick.yAxis.value; uint32_t b = 0; auto on = [&](Key k, bool v) { if (v) b |= 1u << (int)k; };
    on(Key::Left, g.dpad.left.pressed || x < -0.45f || (play && g.leftShoulder.pressed)); on(Key::Right, g.dpad.right.pressed || x > 0.45f || (play && g.rightShoulder.pressed)); on(Key::Up, !play && (g.dpad.up.pressed || y > 0.6f)); on(Key::Down, !play && (g.dpad.down.pressed || y < -0.6f)); on(Key::Act, g.buttonA.pressed); on(Key::Back, g.buttonB.pressed || g.buttonMenu.pressed); on(Key::Replay, g.buttonX.pressed); on(Key::Tab, g.buttonY.pressed); on(Key::Slow, g.leftTrigger.value > 0.4f); on(Key::Focus, g.rightTrigger.value > 0.4f);
    uint32_t d = b ^ _pad; _pad = b; for (int i = 0; i < (int)Key::Count; ++i) if (d >> i & 1) _game->key((Key)i, b >> i & 1, _target);
}
@end

@implementation AppDelegate
- (void)applicationDidFinishLaunching:(NSNotification*)n {
    NSMenu* bar = [NSMenu new]; NSMenuItem* a = [bar addItemWithTitle:@"" action:nil keyEquivalent:@""]; NSMenu* m = [NSMenu new]; a.submenu = m; [m addItemWithTitle:@"About Apothem" action:@selector(about:) keyEquivalent:@""].target = self; [m addItem:NSMenuItem.separatorItem]; [m addItemWithTitle:@"Settings…" action:@selector(settings:) keyEquivalent:@","].target = self; [m addItemWithTitle:@"Show Packs Folder" action:@selector(packs:) keyEquivalent:@""].target = self; [m addItem:NSMenuItem.separatorItem]; [m addItemWithTitle:@"Hide Apothem" action:@selector(hide:) keyEquivalent:@"h"]; [m addItemWithTitle:@"Quit Apothem" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenuItem* w = [bar addItemWithTitle:@"" action:nil keyEquivalent:@""]; NSMenu* wm = [[NSMenu alloc] initWithTitle:@"Window"]; w.submenu = wm; [wm addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@"m"]; NSMenuItem* fs = [wm addItemWithTitle:@"Enter Full Screen" action:@selector(toggleFullScreen:) keyEquivalent:@"f"]; fs.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagControl; [wm addItemWithTitle:@"Close" action:@selector(performClose:) keyEquivalent:@"w"]; NSApp.mainMenu = bar; NSApp.windowsMenu = wm;
    NSRect r = NSMakeRect(0, 0, gArgs.w, gArgs.h); gWindow = [[NSWindow alloc] initWithContentRect:r styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable | NSWindowStyleMaskFullSizeContentView backing:NSBackingStoreBuffered defer:NO];
    gWindow.title = @"Apothem"; gWindow.titlebarAppearsTransparent = YES; gWindow.titleVisibility = NSWindowTitleHidden; gWindow.backgroundColor = NSColor.blackColor; gWindow.contentMinSize = NSMakeSize(640, 400); gWindow.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary; gWindow.releasedWhenClosed = NO; gWindow.delegate = self; gWindow.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    gView = [[GameView alloc] initWithFrame:r]; gWindow.contentView = gView; [gWindow center]; if (gArgs.data.empty()) [gWindow setFrameAutosaveName:@"Apothem"]; [gWindow makeFirstResponder:gView];
    if (gArgs.keep) [gWindow orderFrontRegardless]; else { [gWindow makeKeyAndOrderFront:nil]; [NSApp activate]; } [gView setActive:true]; if (gArgs.full) [gWindow toggleFullScreen:nil];
}
- (void)about:(id)x { [NSApp orderFrontStandardAboutPanelWithOptions:@{@"Credits": [[NSAttributedString alloc] initWithString:@"An original game. Also plays Open Hexagon level packs, © Vittorio Romeo and contributors, under the Academic Free License 3.0. Scripts run on LuaJIT, © Mike Pall, MIT licence. Full notices are inside the app, in NOTICES.txt." attributes:@{NSFontAttributeName: [NSFont systemFontOfSize:11], NSForegroundColorAttributeName: NSColor.secondaryLabelColor}]}]; }
- (void)settings:(id)x { [gView options]; }
- (void)packs:(id)x { [gView showFolder:@"Packs"]; }
- (void)windowDidBecomeKey:(NSNotification*)n { [gView setActive:true]; }
- (void)windowDidResignKey:(NSNotification*)n { [gView setActive:false]; }
- (void)windowDidChangeScreen:(NSNotification*)n { [gView resize]; }
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication*)a { return YES; }
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication*)a {
    if (gLeaving) return NSTerminateLater; gLeaving = true; if (gWindow.styleMask & NSWindowStyleMaskFullScreen) [NSApp hide:nil]; else [gWindow orderOut:nil]; if ([gView leave]) { [gView close]; return NSTerminateNow; }
    __block int left = 60; NSTimer* t = [NSTimer timerWithTimeInterval:0.05 repeats:YES block:^(NSTimer* q) { if (--left > 0 && ![gView quiet]) return; [q invalidate]; [gView close]; [NSApp replyToApplicationShouldTerminate:YES]; }]; [NSRunLoop.mainRunLoop addTimer:t forMode:NSRunLoopCommonModes]; [NSRunLoop.mainRunLoop addTimer:t forMode:NSModalPanelRunLoopMode]; return NSTerminateLater;
}
- (void)applicationWillTerminate:(NSNotification*)n { [gView close]; }
- (BOOL)applicationSupportsSecureRestorableState:(NSApplication*)a { return YES; }
@end

int main(int argc, char** argv) {
    for (int i = 1; i < argc; ++i) { std::string a = argv[i]; auto next = [&] { return i + 1 < argc ? std::string(argv[++i]) : std::string(); }; if (a == "--silent") gArgs.silent = true; else if (a == "--keep-drawing") gArgs.keep = true; else if (a == "--full") gArgs.full = true; else if (a == "--data") gArgs.data = next(); else if (a == "--buffers") gArgs.buffers = std::clamp(atoi(next().c_str()), 2, 3); else if (a == "--play") gArgs.play = next(); else if (a == "--set") gArgs.sets.push_back(next()); else if (a == "--size") sscanf(next().c_str(), "%dx%d", &gArgs.w, &gArgs.h); }
    @autoreleasepool { NSApplication* app = NSApplication.sharedApplication; app.activationPolicy = gArgs.keep ? NSApplicationActivationPolicyAccessory : NSApplicationActivationPolicyRegular; static AppDelegate* d = [AppDelegate new]; app.delegate = d; [app run]; }
    return 0;
}
