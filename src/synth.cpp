#include "synth.hpp"

namespace apo {

constexpr float kDt = 1.f / kRate;
static inline float sin1(float p) { p -= std::floor(p); p = p * 2 - 1; float y = 4 * p * (1 - std::abs(p)); return -(0.225f * (y * std::abs(y) - y) + y); }     // sine of p turns
static inline float soft(float x) { return x / (1.f + std::abs(x) * 0.55f); }
static inline float knee(float x) { float a = std::abs(x); if (a <= 0.62f) return x; float y = 0.62f + 0.36f * std::tanh((a - 0.62f) / 0.36f); return x < 0 ? -y : y; }     // straight until loud, then rounds off
static const int8_t kScale[2][7] = {{0, 2, 3, 5, 7, 8, 10}, {0, 2, 4, 5, 7, 9, 11}};

void Deck::render(float* L, float* R, float rate) {
    const float bt = kBlk * kDt, g0 = gain; gain = goal > gain ? std::min(goal, gain + slope * bt) : std::max(goal, gain - slope * bt); beat += (double)rate * bpm / 60 * bt; if (!pcm) return;
    const int16_t* d = pcm->data(); const double step = (double)rate * bpm / track->bpm * kPcm / kRate, last = (double)(pcm->size() / 2) - 4, span = track->beats * per_, end = kLead + span; const float i0 = in_; in_ = std::min(1.f, in_ + bt / 0.25f);
    const float hold = std::min(1.f, rate / 0.12f);       // a track that has slowed to a stop must be silent, not stuck on one value
    for (int i = 0; i < kBlk; ++i) {
        const double p = std::min(pos_, last); const size_t j = (size_t)p * 2; const float f = (float)(p - std::floor(p)), w0 = f * (-0.5f + f - 0.5f * f * f), w1 = 1 + f * f * (1.5f * f - 2.5f), w2 = f * (0.5f + 2 * f - 1.5f * f * f), w3 = f * f * (0.5f * f - 0.5f);
        float l = d[j - 2] * w0 + d[j] * w1 + d[j + 2] * w2 + d[j + 4] * w3, r = d[j - 1] * w0 + d[j + 1] * w1 + d[j + 3] * w2 + d[j + 5] * w3;
        if (x_ > 0) { const double o = std::min(old_, last); const size_t m = (size_t)o * 2; const float q = (float)(o - std::floor(o)); l += (d[m] + (d[m + 2] - d[m]) * q - l) * x_; r += (d[m + 1] + (d[m + 3] - d[m + 1]) * q - r) * x_; old_ += step; x_ -= 1 / 720.f; }
        const float t = (float)i / kBlk, g = (g0 + (gain - g0) * t) * (i0 + (in_ - i0) * t) * hold / 32768; L[i] += l * g; R[i] += r * g; pos_ += step; if (pos_ >= end) { old_ = pos_; pos_ -= span; x_ = 1; }
    }
}

float Synth::note(int d, int oct) const { int o = d >= 0 ? d / 7 : -((6 - d) / 7), i = d - o * 7; return 440.f * std::exp2((float)(root_ - 69 + 12 * (oct + o) + kScale[major_ ? 1 : 0][i]) / 12.f); }

void Synth::track(const Track* t, Pcm pcm, float bpm, double at, float fade, double from) { next_ = {true, t, std::move(pcm), bpm, std::max(0.02f, fade), at, from}; root_ = t->root; major_ = t->major; playing = true; braking = false; ease = 0.0008f; Deck& other = deck_[cur_ ^ 1]; if (other.gain > 0) { other.goal = 0; other.slope = 25; } }

void Synth::trigger(Sfx k, float v) {
    if (k == Sfx::Graze) { graze_ = std::min(graze_ + 1, 9.f); v = graze_; }
    Shot& s = shots_[(size_t)(shotAt_++ % (int)shots_.size())]; s = {}; s.kind = k; s.v = v;
}

void Synth::sfx(float& L, float& R) {
    float l = 0, r = 0; graze_ = std::max(0.f, graze_ - kDt * 1.1f);
    for (Shot& s : shots_) {
        if (s.kind == Sfx::Count) continue;
        float t = s.t, o = 0, pan = 0, attack = 700; s.t += kDt; auto tone = [&](float f) { s.ph += f * kDt; return sin1(s.ph); }; auto tone2 = [&](float f) { s.ph2 += f * kDt; return sin1(s.ph2); };
        float end = 0.3f, base = note(0, 0); while (base > 520) base *= 0.5f; while (base < 260) base *= 2;
        switch (s.kind) {
            // Menu sounds are soft and low: rounded starts, no clicks. Stepping through levels walks up and down a gentle scale.
            case Sfx::Move: { static const float up[5] = {1, 1.125f, 1.25f, 1.5f, 1.6875f}; float f = base * 0.5f * up[(int)s.v % 5]; o = (tone(f) + 0.18f * tone2(f * 2)) * std::exp(-t * 17) * 0.11f; attack = 90; end = 0.30f; break; }
            case Sfx::Select: { float f = base * (t < 0.07f ? 0.5f : 0.75f); o = (tone(f) + 0.2f * tone2(f * 2)) * std::exp(-t * 9) * 0.15f; attack = 110; end = 0.5f; break; }
            case Sfx::Back: { float f = base * (t < 0.07f ? 0.75f : 0.5f); o = (tone(f) + 0.15f * tone2(f * 2)) * std::exp(-t * 11) * 0.13f; attack = 110; end = 0.4f; break; }
            case Sfx::Start: { float n = noise(); s.lp += (n - s.lp) * sat(0.01f + t * 0.5f); o = s.lp * std::exp(-std::abs(t - 0.16f) * 14) * 0.34f + tone(base * 0.25f * (1 + 0.5f * std::exp(-t * 20))) * std::exp(-t * 5) * 0.34f; attack = 200; end = 0.8f; break; }
            case Sfx::Stage: { static const float iv[5] = {1, 1.25f, 1.5f, 2, 2.5f}; int k = std::min(4, (int)(t / 0.07f)); float q = t - k * 0.07f, f = base * iv[k]; o = (tone(f) + 0.35f * tone2(f * 2)) * std::exp(-q * 7) * 0.16f; pan = (k & 1) ? 0.3f : -0.3f; s.lp += (46 + 90 * std::exp(-t * 14)) * kDt; o += sin1(s.lp) * std::exp(-t * 3.6f) * 0.42f; end = 1.2f; break; }
            case Sfx::Graze: { float f = note((int)s.v, 0); while (f > 1500) f *= 0.5f; o = (tone(f) + 0.25f * tone2(f * 2)) * std::exp(-t * 24) * 0.13f; attack = 400; end = 0.25f; break; }
            case Sfx::Blink: { float f = 200 + 900 * std::exp(-t * 24); float n = noise(); s.lp += (n - s.lp) * 0.3f; o = tone(f) * std::exp(-t * 16) * 0.34f + s.lp * std::exp(-t * 34) * 0.22f; end = 0.35f; break; }
            case Sfx::BlinkReady: o = tone(base) * std::exp(-t * 30) * 0.07f; attack = 200; end = 0.14f; break;
            case Sfx::Beep: o = (tone(base) + 0.3f * tone2(base * 1.5f)) * std::exp(-t * 20) * 0.13f; attack = 300; end = 0.25f; break;
            case Sfx::Death: { float n = noise(), f = 30 + 210 * std::exp(-t * 6); s.lp += (n - s.lp) * (0.02f + 0.4f * std::exp(-t * 9)); o = soft(tone(f) * 1.6f) * std::exp(-t * 3) * 0.66f + s.lp * std::exp(-t * 4.5f) * 0.7f; end = 1.6f; break; }
            case Sfx::Best: { static const float iv[6] = {1, 1.5f, 2, 3, 4, 6}; int k = std::min(5, (int)(t / 0.09f)); float q = t - k * 0.09f; o = (tone(base * iv[k]) + 0.3f * tone2(base * iv[k] * 2)) * std::exp(-q * 5) * 0.17f; pan = 0.5f * std::sin(k * 2.f); end = 1.5f; break; }
            case Sfx::Rise: { const int k = t < 0.09f ? 0 : 1; const float q = t - k * 0.09f, f = base * (k ? 1.5f : 1); o = (tone(f) + 0.3f * tone2(f * 2)) * std::exp(-q * 11) * 0.15f; attack = 260; end = 0.55f; break; }
            case Sfx::Over: { static const float iv[3] = {1, 0.84f, 0.5f}; const int k = std::min(2, (int)(t / 0.16f)); const float q = t - k * 0.16f; o = (tone(base * iv[k]) + 0.25f * tone2(base * iv[k] * 2)) * std::exp(-q * 6) * 0.15f; attack = 160; end = 1.1f; break; }
            case Sfx::Slow: { float f = s.v > 0 ? 620 * std::exp(-t * 5) + 70 : 90 + 420 * sat(t * 4); o = tone(f) * std::exp(-t * 7) * 0.22f; attack = 200; end = 0.5f; break; }
            default: break;
        }
        float fade = sat((end - t) * 40.f) * sat(t * attack); o *= fade; l += o * (1 - pan); r += o * (1 + pan);
        if (t > end) s.kind = Sfx::Count;
    }
    L = l; R = r;
}

void Synth::render(float* out, int frames) {
    for (int at = 0; at + kBlk <= frames; at += kBlk) {
        float L[kBlk]{}, R[kBlk]{}; const float want = playing ? musicGain : 0; const bool quiet = want <= 0.001f && mg_ < 0.0015f;
        if (next_.on && (quiet || deck_[cur_ ^ 1].gain <= 0.001f)) { oldRate_ = speed * brake_; brake_ = 1; Deck &a = deck_[cur_], &b = deck_[cur_ ^ 1]; a.goal = 0; a.slope = 1.4f / next_.fade; b.start(next_.track, std::move(next_.pcm), next_.bpm, next_.beat, next_.from); b.gain = 0; b.goal = 1; b.slope = 1 / next_.fade; cur_ ^= 1; next_.on = false; next_.pcm = nullptr; }
        // When a run ends the track slows to a stop, like a record.
        if (!quiet) { if (!next_.on) brake_ += ((braking ? 0.f : 1.f) - brake_) * (braking ? 0.0019f : 0.06f); if (deck_[cur_].track) deck_[cur_].render(L, R, speed * brake_); Deck& o = deck_[cur_ ^ 1]; if (o.gain > 0.0005f) o.render(L, R, oldRate_); else if (o.pcm) o.pcm = nullptr; }
        for (int i = 0; i < kBlk; ++i) {
            open_ += (open - open_) * (open > open_ ? 0.0006f : 0.00012f); mg_ += (want - mg_) * ease; float l = L[i], r = R[i];
            // One master tone control: a little closed in menus, slammed shut on death.
            if (open_ < 0.985f) { float f = std::min(0.95f, 2 * std::sin(kPi * std::min(140 * std::exp2(open_ * 7.1f), 9000.f) * kDt)), w = sat((open_ - 0.9f) * 10); lp_[0] += (l - lp_[0]) * f; lp_[1] += (r - lp_[1]) * f; lp_[2] += (lp_[0] - lp_[2]) * f; lp_[3] += (lp_[1] - lp_[3]) * f; l = mix(lp_[2], l, w); r = mix(lp_[3], r, w); } else { lp_[0] = lp_[2] = l; lp_[1] = lp_[3] = r; }
            float a, b; sfx(a, b); l = l * mg_ * 0.9f + a * sfxGain; r = r * mg_ * 0.9f + b * sfxGain;
            out[(at + i) * 2] = knee(l); out[(at + i) * 2 + 1] = knee(r);     // gentle ceiling: never clips
        }
    }
}

} // namespace apo
