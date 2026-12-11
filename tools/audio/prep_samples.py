#!/usr/bin/env python3
"""Trim and loudness-normalise the CC0 crash samples in public/assets/web/audio/
into the short MP3 cuts the game plays from public/assets/audio/.
Run from the repo root:  python3 tools/audio/prep_samples.py
Requires ffmpeg on PATH. Originals are left unchanged."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "public" / "assets" / "web" / "audio"
OUT = ROOT / "public" / "assets" / "audio"

# (source file in public/assets/web/audio, start s, end s, output in public/assets/audio)
JOBS = [
    ("crash-237375-squareal-car-crash-hq.mp3", 0.35, 2.0, "crash-01.mp3"),
    ("crash-592388-magnuswaker-car-crash-with-glass-hq.mp3", 0.0, 2.1, "crash-02.mp3"),
    ("crash-471190-audroger-metal-crash-hq.mp3", 0.10, 0.55, "crash-light.mp3"),
    ("thud-66964-evisneffo-door-slam-hq.mp3", 0.20, 1.02, "thud-01.mp3"),
    ("thud-440261-adriann-door-slam-no-reverb-hq.mp3", 0.12, 0.97, "thud-02.mp3"),
    ("glass-203377-crogers-glass-shattering-05-hq.mp3", 0.0, 0.87, "glass-01.mp3"),
    ("side-340539-car-door-hit-hq.mp3", 0.0, 0.48, "side-01.mp3"),
    ("side-767041-metal-door-impacted-swings-open-hq.mp3", 0.0, 0.55, "side-02.mp3"),
    ("scrape-641048-metallic-scrape-2-hq.mp3", 0.15, 1.25, "scrape-01.mp3"),
    ("scrape-385939-metal-rail-scrape-hq.mp3", 0.8, 2.0, "scrape-02.mp3"),
    ("frontcrash-346301-car-crash-ms-hq.mp3", 3.35, 4.65, "crash-03.mp3"),
    ("thud-640204-heavy-metal-thud-on-ground-hq.mp3", 0.0, 0.78, "deep-01.mp3"),
    ("thud-697751-metal-resonant-deep-thud-hq.mp3", 0.0, 0.9, "deep-02.mp3"),
]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for src_name, start, end, out_name in JOBS:
        src = SRC / src_name
        if not src.exists():
            print(f"MISSING {src}", file=sys.stderr)
            return 1
        out = OUT / out_name
        cmd = [
            "ffmpeg", "-y", "-ss", f"{start}", "-to", f"{end}", "-i", str(src),
            "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-ar", "44100", "-ac", "2", "-codec:a", "libmp3lame", "-b:a", "128k",
            str(out),
        ]
        subprocess.run(cmd, check=True, capture_output=True)
        print(f"{out_name}: {out.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
