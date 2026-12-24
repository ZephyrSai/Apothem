// Draws game screens to PNG files without opening a window or any sound.
// usage: shots <out dir> <metallib> <packs dir> <width> <height> <scene>...
// scene: name=menu:c:l:e | play:c:l:e:seconds | dead:c:l:e | options:section | welcome | paused   (+ any of  echo split kaleido trip1 contrast noglow flat ...)
#import <AppKit/AppKit.h>
#import <Metal/Metal.h>
#include "../src/game.hpp"
#include <cstdio>
#include <sstream>
using namespace apo;
static void png(id<MTLTexture> t, const std::string& path) {
    int w = (int)t.width, h = (int)t.height; std::vector<uint8_t> b((size_t)(w * h * 4)); [t getBytes:b.data() bytesPerRow:(NSUInteger)(w * 4) fromRegion:MTLRegionMake2D(0, 0, (NSUInteger)w, (NSUInteger)h) mipmapLevel:0]; for (size_t i = 0; i < b.size(); i += 4) { std::swap(b[i], b[i + 2]); b[i + 3] = 255; }
    uint8_t* p = b.data(); NSBitmapImageRep* r = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:&p pixelsWide:w pixelsHigh:h bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:w * 4 bitsPerPixel:32]; [[r representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:@(path.c_str()) atomically:YES];
}
int main(int argc, char** argv) { @autoreleasepool {
    if (argc < 7) return 1; std::string out = argv[1]; int W = atoi(argv[4]), H = atoi(argv[5]); id<MTLDevice> dev = MTLCreateSystemDefaultDevice();
    MTLTextureDescriptor* d = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm width:(NSUInteger)W height:(NSUInteger)H mipmapped:NO]; d.usage = MTLTextureUsageRenderTarget; d.storageMode = MTLStorageModeShared; id<MTLTexture> tex = [dev newTextureWithDescriptor:d];
    std::string data = out + "/data"; [[NSFileManager defaultManager] createDirectoryAtPath:@(data.c_str()) withIntermediateDirectories:YES attributes:nil error:nil];
    for (int a = 6; a < argc; ++a) @autoreleasepool {
        std::string arg = argv[a]; size_t eq = arg.find('='); std::string name = arg.substr(0, eq), rest = arg.substr(eq + 1); std::istringstream ws(rest); std::string scene, opt; ws >> scene; for (char& c : scene) if (c == ':') c = ' '; std::istringstream i(scene); std::string kind; int c = 0, l = 0, e = 0; float secs = 12; i >> kind;
        auto r = Renderer::make((__bridge void*)dev, argv[2]); if (!r) return 2; Sound quiet; { std::string s = data + "/settings.txt"; if (kind != "welcome") { FILE* f = fopen(s.c_str(), "w"); fputs("welcomed 1\n", f); fclose(f); } else remove(s.c_str()); }
        r->configure(W, H, false, Settings{}); Game g(*r, quiet, data, {argv[3]});
        while (ws >> opt) { if (opt == "echo") g.set.echo = true; if (opt == "split") g.set.split = true; if (opt == "kaleido") g.set.kaleido = true; if (opt == "trip1") g.set.trip = 1; if (opt == "trip0") g.set.trip = 0; if (opt == "contrast") g.set.contrast = true; if (opt == "noglow") g.set.glow = false; if (opt == "flat") g.set.depth = false; if (opt == "plain") g.set.backdrop = 1; if (opt == "black") g.set.backdrop = 0; if (opt == "lean") Game::preset(g.set, 0); if (opt == "spectacle") Game::preset(g.set, 2), g.set.hdr = false; if (opt == "still") Game::preset(g.set, 3); if (opt == "stats") g.set.stats = true, g.stats = "120 fps   1.1 ms   61 MB"; }
        double t = 100; auto run = [&](float s) { int n = (int)(s * 60); for (int k = 0; k < n; ++k) { t += 1 / 60.0; g.update(t); if (k > n - 40) { r->configure(W, H, false, g.set); g.draw(); r->draw(nullptr, (__bridge void*)tex); } } };
        run(0.1f);
        if (kind == "menu") { i >> c >> l >> e; g.open(c, l, e); run(9); }
        else if (kind == "play" || kind == "dead" || kind == "paused") { i >> c >> l >> e >> secs; g.open(c, l, e); g.autoplay = kind != "dead"; g.begin(5); if (kind == "dead") { run(9); if (g.screen != Screen::Dead) run(10); } else run(secs); if (kind == "paused") { g.key(Key::Back, true, t); run(0.4f); } }
        else if (kind == "options") { i >> c; g.open(0, 2, 0); run(6); g.key(Key::Options, true, t); g.section(c); run(1); }
        else run(4);
        png(tex, out + "/" + name + ".png"); printf("%-14s gpu %.2f ms  vertices %.0f KB  t=%.1f dead=%d\n", name.c_str(), r->gpuMs, r->vertexBytes / 1024.0, g.sim() ? g.sim()->seconds() : 0, g.sim() ? g.sim()->dead : 0);
    } } return 0; }
