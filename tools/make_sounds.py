#!/usr/bin/env python3
"""
Makes Scene Dial's sounds: every .snd under src/sounds.

    python3 tools/make_sounds.py

A .snd file is plain sound samples with no header: 16-bit, little-endian, one channel, 44100 a second (what the
BUSY Bar firmware's own converter, scripts/audio.py, writes). The sounds are simple tones, computed outright.

A remote for lights should be nearly silent, so there are four short, quiet sounds: tick, a soft click when a room
is switched or a scene set; edge, a soft low note when the wheel turns past either end of brightness; paired, three
rising notes when the bridge accepts the app; nope, a low note when a command failed.
"""

import math
import struct
from pathlib import Path

RATE = 44100
OUT = Path(__file__).resolve().parent.parent / "src/sounds"


def tone(hz, seconds, volume=0.5):
    """A tone with a soft start and end, and a little of its octave so a small speaker carries it."""
    count = int(RATE * seconds)
    fade_in, fade_out = int(RATE * 0.004), int(RATE * 0.03)
    samples = []
    for i in range(count):
        envelope = min(1.0, i / fade_in, (count - i) / fade_out)
        wave = math.sin(2 * math.pi * hz * i / RATE) + 0.25 * math.sin(4 * math.pi * hz * i / RATE)
        samples.append(volume * envelope * wave / 1.25)
    return samples


def pluck(hz, seconds, volume=0.5):
    """A struck note that dies away at once: a click with a pitch."""
    count = int(RATE * seconds)
    fade_in = int(RATE * 0.002)
    return [volume * min(1.0, i / fade_in) * math.exp(-6.0 * i / count) * math.sin(2 * math.pi * hz * i / RATE) for i in range(count)]


def at(parts):
    """Lays sounds on a timeline: parts are (start in seconds, samples)."""
    length = max(int(RATE * start) + len(samples) for start, samples in parts)
    out = [0.0] * length
    for start, samples in parts:
        offset = int(RATE * start)
        for i, value in enumerate(samples):
            out[offset + i] += value
    return out


SOUNDS = {
    "tick": pluck(1174.7, 0.09, 0.35),
    "edge": tone(233.1, 0.08, 0.16),
    "paired": at([(0, tone(659.3, 0.14, 0.4)), (0.15, tone(784.0, 0.14, 0.4)), (0.30, tone(1046.5, 0.22, 0.4))]),
    "nope": tone(196.0, 0.26, 0.45),
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, samples in SOUNDS.items():
        data = b"".join(struct.pack("<h", int(max(-1.0, min(1.0, value)) * 32767)) for value in samples)
        (OUT / f"{name}.snd").write_bytes(data)
        print(f"  src/sounds/{name}.snd: {len(samples) / RATE:.2f} s, {len(data)} bytes")


if __name__ == "__main__":
    main()
