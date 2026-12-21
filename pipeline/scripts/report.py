#!/usr/bin/env python
"""Plain-words summary of one video -> 3D run, and a few side-by-side pictures (left: video, right: 3D model).

Usage: report.py <work dir> <out dir> <name> <seconds camera> <seconds training> <seconds total> <steps>
"""
import glob
import json
import os
import sys

import cv2

work, out, name = sys.argv[1], sys.argv[2], sys.argv[3]
t_camera, t_train, t_total, steps = (int(v) for v in sys.argv[4:8])


def load(path):
    try:
        return json.load(open(path))
    except (OSError, ValueError):
        return {}


cover = load(os.path.join(work, "coverage.json"))
scan = load(os.path.join(out, f"{name}.venue.splat.json"))
psnr = load(os.path.join(work, "eval.json")).get("results", {}).get("psnr")

pictures = sorted(glob.glob(os.path.join(work, "eval-renders", "*.png")))
if pictures:
    folder = os.path.join(out, f"{name}.compare")
    os.makedirs(folder, exist_ok=True)
    for i, path in enumerate(pictures[::max(1, len(pictures) // 4)][:4], 1):
        cv2.imwrite(os.path.join(folder, f"{i}.jpg"), cv2.imread(path), [cv2.IMWRITE_JPEG_QUALITY, 90])

lines = [f"{name}: video to 3D",
         f"Time: {t_total / 60:.1f} min (camera positions {t_camera / 60:.1f}, training {t_train / 60:.1f}, {steps} steps)"]
if cover:
    lines.append(f"Filmed: {cover['degrees_around']} of 360 degrees around, {cover['lowest_view_deg']} to "
                 f"{cover['highest_view_deg']} degrees up and down")
    if cover["degrees_around"] < 300:
        lines.append("  -> Part of the place was never filmed and is empty. Film a full loop to fill it.")
if psnr:
    word = "good" if psnr >= 25 else "usable" if psnr >= 22 else "poor: film again, slower and with more light"
    lines.append(f"Match with the video: {psnr:.1f} dB PSNR ({word}). Compare the pictures in {name}.compare")
if scan.get("estimated_size_m"):
    w, h, d = scan["estimated_size_m"]
    lines.append(f"Size: about {w} x {d} m, {h} m high. A GUESS: measure one real length in the viewer to correct it.")
open(os.path.join(out, f"{name}.report.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
print("\n".join(lines))
