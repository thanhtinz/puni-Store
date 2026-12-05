#!/usr/bin/env python3
"""Convert ONE official Discord profile-effect APNG into an
infinitely-looping animated WebP.

Why PIL decodes instead of ffmpeg reading the APNG directly: the
VPS's ffmpeg 6.1.1 APNG decoder fails on ~1/3 of Discord's files
("streams received no packets") while PIL reads every one of them.
ffmpeg here only encodes raw RGBA frames to WebP (loop 0 = forever).

Usage: apng-to-loop-webp.py <in.png> <out.webp>
Frames are sampled on a fixed 100ms grid over the APNG's own
timeline (the frame active at time t), resized to width 252.
"""
import subprocess
import sys

from PIL import Image

OUT_W = 252
STEP_MS = 100
MAX_MS = 9000


def main() -> int:
    src, dst = sys.argv[1], sys.argv[2]
    im = Image.open(src)
    n = getattr(im, "n_frames", 1)
    frames: list[Image.Image] = []
    starts: list[int] = []
    t = 0
    for i in range(n):
        im.seek(i)
        dur = int(im.info.get("duration", 100) or 100)
        starts.append(t)
        t += max(dur, 10)
        frames.append(im.convert("RGBA").copy())
    total = min(t, MAX_MS)
    w, h = frames[0].size
    out_h = round(h * OUT_W / w)
    small = [f.resize((OUT_W, out_h), Image.LANCZOS) for f in frames]

    def frame_at(ms: int) -> Image.Image:
        idx = 0
        for i, s in enumerate(starts):
            if s <= ms:
                idx = i
            else:
                break
        return small[idx]

    times = list(range(0, total, STEP_MS)) or [0]
    proc = subprocess.run(
        [
            "ffmpeg", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgba",
            "-s", f"{OUT_W}x{out_h}", "-r", "10",
            "-i", "-",
            "-c:v", "libwebp_anim", "-loop", "0",
            "-q:v", "58", "-compression_level", "4",
            "-f", "webp", dst,
        ],
        input=b"".join(frame_at(ms).tobytes() for ms in times),
        capture_output=True,
        timeout=120,
    )
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr.decode("utf-8", "ignore")[-400:])
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
