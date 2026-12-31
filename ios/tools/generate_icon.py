#!/usr/bin/env python3
"""Erzeugt das AppIcon (1024x1024 PNG) ohne externe Abhaengigkeiten.

Motiv: Tiefes Tintenblau, fuenf angedeutete Notenlinien, eine helle Horizontlinie,
ein kupferner Punkt, der genau auf der Linie landet, und ein kupferner Taktstrich.
Das Bild wird bei 2048x2048 gerastert und 2x2 auf 1024x1024 heruntergerechnet.
"""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

S = 2048          # Rastergroesse
OUT = 1024        # Zielgroesse
SS = 2            # Downsample-Faktor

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
    """Farbe an einem Abtastpunkt (2048er-Koordinaten)."""
    color = BG

    # Weicher, leicht hellerer Kreis als Buehnenlicht (dezent, kein Verlauf im UI-Sinn).
    dx = x - 1024
    dy = y - 900
    if dx * dx + dy * dy < 760 * 760:
        color = blend(color, RAISED, 0.55)

    # Fuenf angedeutete Notenlinien.
    for staff_y in (930, 1030, 1130, 1230, 1330):
        if 170 <= x <= 1878 and staff_y - 5 <= y <= staff_y + 5:
            color = blend(color, PAPER, 0.14)

    # Kleine Taktstriche auf den Notenlinien.
    for bar_x in (470, 790):
        if bar_x - 5 <= x <= bar_x + 5 and 900 <= y <= 1360:
            color = blend(color, PAPER, 0.16)

    # Helle Horizontlinie (Notenzeile), auf der der Punkt landet.
    if rounded_rect_hit(x, y, 160, 1482, 1888, 1512, 15):
        color = PAPER

    # Kupferner Taktstrich am Zielpunkt.
    if rounded_rect_hit(x, y, 1600, 860, 1644, 1660, 22):
        color = COPPER

    # Kleines Probenzeichen-Kaestchen ueber dem Taktstrich (ohne Text).
    if rounded_rect_hit(x, y, 1500, 700, 1744, 816, 34):
        color = COPPER
    if rounded_rect_hit(x, y, 1530, 730, 1714, 786, 16):
        color = BG

    # Der kupferne Punkt, dessen unterer Rand die Linie beruehrt.
    cx, cy, radius = 1150, 1352, 146
    ddx = x - cx
    ddy = y - cy
    if ddx * ddx + ddy * ddy <= radius * radius:
        color = COPPER
        # Kleiner dunkler Kern als Landemarke (bleibt bei 60 px lesbar).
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
    # Farbe ohne Alpha-Kanal (RGB, Farbtyp 2) – App-Icons duerfen nicht transparent sein.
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
    print(f"geschrieben: {out} ({out.stat().st_size} Bytes)")


if __name__ == "__main__":
    main()
