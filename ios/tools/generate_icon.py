#!/usr/bin/env python3
"""Creates the AppIcon (1024x1024 PNG) without external dependencies.

Motif: deep ink blue, five suggested staff lines, a light horizon line,
a copper dot landing exactly on the line, and a copper bar line.
The image is rasterized at 2048x2048 and downsampled 2x2 to 1024x1024.
"""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

S = 2048          # raster size
OUT = 1024        # target size
SS = 2            # downsample factor

BG = (12, 27, 42)         # #0C1B2A
RAISED = (22, 45, 66)     # #162D42
PAPER = (241, 240, 232)   # #F1F0E8
COPPER = (255, 107, 61)   # #FF6B3D


def blend(base, overlay, alpha):
    return tuple(int(round(base[i] * (1 - alpha) + overlay[i] * alpha)) for i in range(3))


def rounded_rect_hit(x, y, x0, y0, x1, y1, r):
    if x < x0 or x > x1 or y < y0 or y > y1:
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    dx = x - cx
    dy = y - cy
    return dx * dx + dy * dy <= r * r


def coverage_at(x, y):
    """Color at a sample point (2048 coordinates)."""
    color = BG

    # Soft, slightly lighter circle as stage light (subtle, not a UI-style gradient).
    dx = x - 1024
    dy = y - 900
    if dx * dx + dy * dy < 760 * 760:
        color = blend(color, RAISED, 0.55)

    # Five suggested staff lines.
    for staff_y in (930, 1030, 1130, 1230, 1330):
        if 170 <= x <= 1878 and staff_y - 5 <= y <= staff_y + 5:
            color = blend(color, PAPER, 0.14)

    # Small bar lines on the staff lines.
    for bar_x in (470, 790):
        if bar_x - 5 <= x <= bar_x + 5 and 900 <= y <= 1360:
            color = blend(color, PAPER, 0.16)

    # Light horizon line (staff line) on which the dot lands.
    if rounded_rect_hit(x, y, 160, 1482, 1888, 1512, 15):
        color = PAPER

    # Copper bar line at the target.
    if rounded_rect_hit(x, y, 1600, 860, 1644, 1660, 22):
        color = COPPER

    # Small rehearsal-mark box above the bar line (without text).
    if rounded_rect_hit(x, y, 1500, 700, 1744, 816, 34):
        color = COPPER
    if rounded_rect_hit(x, y, 1530, 730, 1714, 786, 16):
        color = BG

    # The copper dot whose bottom edge touches the line.
    cx, cy, radius = 1150, 1352, 146
    ddx = x - cx
    ddy = y - cy
    if ddx * ddx + ddy * ddy <= radius * radius:
        color = COPPER
        # Small dark core as a landing mark (stays readable at 60 px).
        if ddx * ddx + ddy * ddy <= 34 * 34:
            color = BG

    return color


def build_rows():
    rows = []
    for py in range(OUT):
        row = bytearray()
        for px in range(OUT):
            r = g = b = 0
            for sy in range(SS):
                y = py * SS + sy
                for sx in range(SS):
                    x = px * SS + sx
                    cr, cg, cb = coverage_at(x, y)
                    r += cr
                    g += cg
                    b += cb
            n = SS * SS
            row.extend((r // n, g // n, b // n))
        rows.append(bytes(row))
    return rows


def write_png(path: Path, rows):
    raw = b"".join(b"\x00" + row for row in rows)

    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    png = b"\x89PNG\r\n\x1a\n"
    # Color without an alpha channel (RGB, color type 2) – app icons must not be transparent.
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", OUT, OUT, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)


def main():
    root = Path(__file__).resolve().parent.parent
    out_dir = root / "NewYearMusic" / "Assets.xcassets" / "AppIcon.appiconset"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / "AppIcon-1024.png"
    rows = build_rows()
    write_png(out, rows)
    print(f"written: {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
