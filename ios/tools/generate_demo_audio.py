#!/usr/bin/env python3
"""Synthesize the two original demo tracks for NYM (NewYearMusic).

Outputs 16-bit stereo WAV files to ios/NewYearMusic/Resources/Demo/. Convert
them to MP3 with ffmpeg afterwards (see README). No samples, no third-party
recordings.
"""
from __future__ import annotations

import math
import os
import random
import struct
import sys
import wave

SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "NewYearMusic", "Resources", "Demo")


def db(x: float) -> float:
    return 10 ** (x / 20)


class Mix:
    def __init__(self, seconds: float) -> None:
        self.n = int(round(seconds * SR))
        self.l = [0.0] * self.n
        self.r = [0.0] * self.n

    def add(self, start: float, samples: list[float], gain: float = 1.0, pan: float = 0.0) -> None:
        s = int(round(start * SR))
        gl = gain * math.cos((pan + 1) * math.pi / 4)
        gr = gain * math.sin((pan + 1) * math.pi / 4)
        n = min(len(samples), self.n - s)
        if n <= 0 or s < 0:
            return
        l_buf, r_buf = self.l, self.r
        for i in range(n):
            v = samples[i]
            l_buf[s + i] += v * gl
            r_buf[s + i] += v * gr

    def add_stereo(self, start: float, left: list[float], right: list[float], gain: float = 1.0) -> None:
        s = int(round(start * SR))
        n = min(len(left), self.n - s)
        if n <= 0 or s < 0:
            return
        for i in range(n):
            self.l[s + i] += left[i] * gain
            self.r[s + i] += right[i] * gain

    def master(self, peak_target: float = 0.89) -> tuple[list[float], list[float]]:
        drive = 1.45
        left = [math.tanh(v * drive) for v in self.l]
        right = [math.tanh(v * drive) for v in self.r]
        peak = max(max(abs(v) for v in left), max(abs(v) for v in right), 1e-9)
        k = peak_target / peak
        return [v * k for v in left], [v * k for v in right]


def kick(strength: float = 1.0) -> list[float]:
    n = int(0.42 * SR)
    out = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SR
        freq = 44 + 96 * math.exp(-t * 34)
        phase += 2 * math.pi * freq / SR
        env = math.exp(-t * 9.5) * (1 - math.exp(-t * 900))
        click = math.exp(-t * 500) * math.sin(2 * math.pi * 1800 * t) * 0.22
        out[i] = (math.sin(phase) * env + click) * strength
    return out


def hat(rng: random.Random, decay: float = 55.0, strength: float = 0.3) -> list[float]:
    n = int(0.16 * SR)
    out = [0.0] * n
    prev = 0.0
    for i in range(n):
        t = i / SR
        raw = rng.uniform(-1, 1)
        high = raw - prev
        prev = raw
        out[i] = high * math.exp(-t * decay) * strength
    return out


def clap(rng: random.Random, strength: float = 0.5) -> list[float]:
    n = int(0.3 * SR)
    out = [0.0] * n
    prev = 0.0
    for i in range(n):
        t = i / SR
        raw = rng.uniform(-1, 1)
        band = raw - prev * 0.82
        prev = raw
        env = 0.0
        for offset, amp in ((0.0, 0.7), (0.013, 0.55), (0.029, 0.5)):
            if t >= offset:
                env += amp * math.exp(-(t - offset) * 42)
        env += 0.35 * math.exp(-t * 16)
        out[i] = band * env * strength
    return out


def tone(
    freq: float,
    seconds: float,
    harmonics: tuple[tuple[float, float], ...] = ((1.0, 1.0),),
    attack: float = 0.01,
    release: float = 0.08,
    decay: float = 0.0,
    vibrato: float = 0.0,
    glide_to: float | None = None,
    detune: float = 0.0,
) -> list[float]:
    n = int(seconds * SR)
    out = [0.0] * n
    phase = 0.0
    f0 = freq * (2 ** (detune / 1200))
    f1 = (glide_to if glide_to is not None else freq) * (2 ** (detune / 1200))
    two_pi = 2 * math.pi
    for i in range(n):
        t = i / SR
        frac = t / seconds if seconds > 0 else 0
        f = f0 * ((f1 / f0) ** frac) if glide_to is not None else f0
        if vibrato:
            f *= 1 + vibrato * math.sin(two_pi * 5.1 * t)
        phase += two_pi * f / SR
        v = 0.0
        for mult, amp in harmonics:
            v += amp * math.sin(phase * mult)
        env = 1.0
        if attack > 0 and t < attack:
            env *= 0.5 - 0.5 * math.cos(math.pi * t / attack)
        if release > 0 and t > seconds - release:
            env *= max(0.0, (seconds - t) / release)
        if decay:
            env *= math.exp(-t * decay)
        out[i] = v * env
    return out


def pad_chord(freqs: list[float], seconds: float, cutoff: float = 0.5, attack: float = 0.5, release: float = 0.8, bright: bool = False) -> tuple[list[float], list[float]]:
    n = int(seconds * SR)
    left = [0.0] * n
    right = [0.0] * n
    h_counts = 7 if bright else 4
    for idx, base in enumerate(freqs):
        for side, det in ((0, -6 - idx), (1, 7 + idx)):
            f = base * (2 ** (det / 1200))
            phase = 0.0
            target = right if side else left
            for i in range(n):
                t = i / SR
                phase += 2 * math.pi * f / SR
                v = 0.0
                for h in range(1, h_counts + 1):
                    hf = h * f
                    if hf > 9000:
                        break
                    rolloff = (cutoff ** (h - 1)) * (1.0 / h) * (1.35 if bright else 1.0)
                    v += rolloff * math.sin(phase * h)
                env = 1.0
                if t < attack:
                    env *= 0.5 - 0.5 * math.cos(math.pi * t / attack)
                if t > seconds - release:
                    env *= max(0.0, (seconds - t) / release)
                target[i] += v
    return left, right


def noise_riser(rng: random.Random, seconds: float, strength: float = 0.35) -> list[float]:
    n = int(seconds * SR)
    out = [0.0] * n
    prev = 0.0
    phase = 0.0
    for i in range(n):
        t = i / SR
        frac = t / seconds
        raw = rng.uniform(-1, 1)
        high = raw - prev * 0.7
        prev = raw
        phase += 2 * math.pi * (180 + 1500 * frac * frac) / SR
        env = (frac ** 2.2) * (1 - frac) * 6
        out[i] = (high * 0.55 + math.sin(phase) * 0.25) * env * strength
    return out


def write_wave(path: str, left: list[float], right: list[float]) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        frames = bytearray()
        for l, r in zip(left, right):
            li = max(-32767, min(32767, int(l * 32767)))
            ri = max(-32767, min(32767, int(r * 32767)))
            frames += struct.pack("<hh", li, ri)
        w.writeframes(frames)


def build_night_signal() -> tuple[list[float], list[float]]:
    """Intro: 24 s, 110 BPM, A minor, builds from pulse to riser."""
    rng = random.Random(1977)
    dur = 24.0
    mix = Mix(dur)
    beat = 60 / 110

    # Sub bass pulse from the start, growing in presence.
    bass_notes = [55.0, 55.0, 65.41, 65.41, 49.0, 49.0, 43.65, 49.0] * 5
    for i, note in enumerate(bass_notes):
        t = i * beat
        if t > dur - 2.2:
            break
        sec = beat * 0.86
        env_gain = 0.55 + 0.4 * min(1.0, t / 16)
        sample = tone(note, sec, ((1, 1.0), (2, 0.28), (3, 0.1)), attack=0.02, release=0.12, decay=1.2)
        mix.add(t, sample, gain=0.42 * env_gain, pan=0.0)

    # Soft heartbeat kick from bar 2, four-on-floor from bar 5.
    for b in range(int((dur - 1.0) / beat)):
        t = b * beat
        if t >= 4 * beat:
            mix.add(t, kick(1.0), gain=0.52 if t < 12 else 0.72, pan=0.0)

    # Hats enter after 8 beats, busier later.
    for b in range(int((dur - 0.8) / (beat / 2))):
        t = b * (beat / 2)
        if t < 4 * beat:
            continue
        strong = (b % 2 == 1)
        if not strong and t < 16:
            continue
        mix.add(t, hat(rng, 62 if strong else 90, 0.28 if strong else 0.16), gain=0.55, pan=0.22 if b % 4 == 1 else -0.18)

    # Warm pad: Am -> F -> C -> G, entering at bar 3 with opening color.
    chords = [
        [110.0, 164.81, 220.0, 261.63],
        [87.31, 130.81, 174.61, 220.0],
        [130.81, 196.0, 261.63, 329.63],
        [98.0, 146.83, 196.0, 246.94],
    ]
    bar = beat * 4
    for c in range(5):
        start = 8 * beat + c * 2 * bar
        if start >= dur - 1:
            break
        length = min(2 * bar + 0.5, dur - start - 0.1)
        bright = c >= 2
        le, ri = pad_chord(chords[c % 4], length, cutoff=0.42 if bright else 0.28, attack=0.9, release=1.0, bright=bright)
        mix.add_stereo(start, le, ri, gain=0.055 if bright else 0.042)

    # Plucked arpeggio from bar 4, wider as the track builds.
    arp = [440.0, 523.25, 659.25, 783.99, 659.25, 523.25, 587.33, 493.88]
    for i in range(int((dur - 1.2) / (beat / 2))):
        t = i * (beat / 2)
        if t < 12 * beat:
            continue
        note = arp[i % len(arp)]
        gain = (0.11 + 0.1 * min(1.0, (t - 12 * beat) / 12)) * (1.0 if i % 2 == 0 else 0.62)
        pan = -0.42 if i % 4 < 2 else 0.42
        mix.add(t, tone(note, 0.42, ((1, 1.0), (2, 0.33), (3, 0.14)), attack=0.004, release=0.16, decay=7.2), gain=gain, pan=pan)

    # Ticking clock motif (signals "time"): every bar, enters at bar 2.
    for c in range(1, 7):
        t = c * 2 * bar
        if t > dur - 1.5:
            break
        for k, gap in enumerate((0.0, beat * 0.5)):
            mix.add(t + gap, tone(1760 if k == 0 else 1318.5, 0.12, ((1, 1.0), (2.01, 0.3)), attack=0.002, release=0.09, decay=26), gain=0.12, pan=0.3 if k else -0.3)

    # Riser into the cut.
    riser_start = dur - 4.0
    mix.add(riser_start, noise_riser(rng, 4.0, 0.5), gain=0.55, pan=0.0)

    # Closing downbeat hit so the intro ends with a clean arrival.
    mix.add(dur - 0.62, kick(1.35), gain=0.8, pan=0.0)
    mix.add(dur - 0.62, clap(rng, 0.6), gain=0.35, pan=0.0)

    left, right = mix.master(0.84)
    # 2 ms safety fades at the boundaries.
    fade = int(0.004 * SR)
    for i in range(fade):
        k = i / fade
        left[i] *= k
        right[i] *= k
        left[-1 - i] *= k
        right[-1 - i] *= k
    return left, right


def build_first_light() -> tuple[list[float], list[float]]:
    """Outro: 30 s, 120 BPM, F major/C major lift, starts on the downbeat."""
    rng = random.Random(2027)
    dur = 30.0
    mix = Mix(dur)
    beat = 0.5
    bar = 2.0

    # Opening impact + kick pattern, dropping out for a short break at 18-20 s.
    mix.add(0.0, kick(1.5), gain=0.85, pan=0.0)
    mix.add(0.0, clap(rng, 0.8), gain=0.46, pan=0.0)
    for b in range(int((dur - 1.5) / beat)):
        t = b * beat
        if 16.0 <= t < 20.0:
            continue
        mix.add(t, kick(1.0), gain=0.64, pan=0.0)
        if b % 2 == 1 and not (16.0 <= t < 20.0):
            mix.add(t, clap(rng, 0.55), gain=0.42, pan=0.05)
        mix.add(t + beat * 0.5, hat(rng, 60, 0.3), gain=0.5, pan=0.1 if b % 2 else -0.1)
        mix.add(t + beat * 0.25, hat(rng, 95, 0.14), gain=0.34, pan=-0.25)
        mix.add(t + beat * 0.75, hat(rng, 95, 0.14), gain=0.34, pan=0.25)

    # Bass line: F - C - Dm - Bb (two bars each = 4 s), bright and driving.
    roots = [87.31, 65.41, 73.42, 58.27]
    for bar_idx in range(15):
        t0 = bar_idx * bar
        if t0 >= dur - 1.5:
            break
        root = roots[(bar_idx // 2) % 4]
        for b in range(4):
            t = t0 + b * beat
            if 16.0 <= t < 19.75:
                continue
            note = root * (2 if (b == 2 and bar_idx % 2 == 1) else 1)
            sample = tone(note, 0.45, ((1, 1.0), (2, 0.52), (3, 0.26), (4, 0.12), (5, 0.07)), attack=0.006, release=0.08, decay=2.2)
            mix.add(t, sample, gain=0.36, pan=0.0)

    # Pads: F, C/E, Dm, Bb; brighter after the break.
    chords = [
        [174.61, 261.63, 349.23, 440.0],
        [164.81, 261.63, 329.63, 392.0],
        [146.83, 220.0, 293.66, 349.23],
        [116.54, 174.61, 233.08, 293.66],
    ]
    for c in range(8):
        start = c * 4.0
        if start >= dur - 1.0:
            break
        length = min(4.6, dur - start)
        le, ri = pad_chord(chords[c % 4], length, cutoff=0.58, attack=0.12, release=0.9, bright=True)
        mix.add_stereo(start, le, ri, gain=0.06)
        # Octave sparkle layer in the second half.
        if c >= 3:
            hi = [f * 2 for f in chords[c % 4][1:]]
            le2, ri2 = pad_chord(hi, length, cutoff=0.46, attack=0.25, release=0.9, bright=False)
            mix.add_stereo(start, le2, ri2, gain=0.032)

    # Lead melody / arpeggio, enters right at 0 and opens up after the break.
    melody_chords = [
        [698.46, 880.0, 1046.5, 880.0, 698.46, 880.0, 1174.66, 1046.5],
        [659.25, 783.99, 987.77, 783.99, 659.25, 783.99, 1046.5, 987.77],
        [587.33, 698.46, 880.0, 698.46, 587.33, 698.46, 880.0, 1046.5],
        [587.33, 698.46, 880.0, 932.33, 880.0, 698.46, 587.33, 698.46],
    ]
    for i in range(int((dur - 1.8) / (beat / 2))):
        t = i * (beat / 2)
        if 17.0 <= t < 19.5:
            continue
        seq = melody_chords[(i // 16) % 4]
        note = seq[i % 8]
        intro_bonus = 0.9 if t < 4.0 else 0.0
        gain = (0.115 + intro_bonus * 0.04 + (0.045 if t >= 20 else 0.0)) * (1.0 if i % 2 == 0 else 0.66)
        pan = 0.28 if (i % 4 < 2) else -0.28
        mix.add(t, tone(note, 0.4, ((1, 1.0), (2, 0.36), (3, 0.15), (4, 0.06)), attack=0.004, release=0.16, decay=6.5, vibrato=0.002), gain=gain, pan=pan)
        # Lower counter pluck.
        if i % 2 == 0:
            mix.add(t, tone(note / 2, 0.34, ((1, 1.0), (2, 0.2)), attack=0.006, release=0.16, decay=6.0), gain=0.06, pan=-pan)

    # Break lift: reverse-style swell 17.2-20 s.
    for k in range(1, 8):
        t = 17.0 + k * 0.375
        mix.add(t, hat(rng, 34, 0.22 + 0.03 * k), gain=0.5, pan=0.0)
    mix.add(19.0, noise_riser(rng, 1.0, 0.42), gain=0.5, pan=0.0)
    mix.add(20.0, kick(1.25), gain=0.72, pan=0.0)
    mix.add(20.0, clap(rng, 0.7), gain=0.4, pan=0.0)

    left, right = mix.master(0.86)

    # Musical fade out over the final 3.5 s, plus a hard start.
    fade_start = int(26.5 * SR)
    for i in range(fade_start, mix.n):
        k = (mix.n - 1 - i) / (mix.n - 1 - fade_start)
        k = k * k * (3 - 2 * k)
        left[i] *= k
        right[i] *= k
    start_fade = int(0.003 * SR)
    for i in range(start_fade):
        k = i / start_fade
        left[i] *= k
        right[i] *= k
    return left, right


def main() -> None:
    print("Synthesizing night-signal ...", flush=True)
    write_wave(os.path.join(OUT, "night-signal.wav"), *build_night_signal())
    print("Synthesizing first-light ...", flush=True)
    write_wave(os.path.join(OUT, "first-light.wav"), *build_first_light())
    print("Done:", OUT)


if __name__ == "__main__":
    sys.exit(main())
