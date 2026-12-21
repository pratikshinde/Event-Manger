#!/usr/bin/env python
"""How much of the surroundings was filmed. A splat can only show what the camera looked at: anything else is a hole.

Usage: coverage.py <COLMAP model dir> <out.json>
"""
import json
import os
import subprocess
import sys
import tempfile

import numpy as np


def quat_to_mat(q):  # w, x, y, z
    w, x, y, z = q / np.linalg.norm(q)
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


model, out = sys.argv[1], sys.argv[2]
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["colmap", "model_converter", "--input_path", model, "--output_path", tmp, "--output_type", "TXT"],
                   check=True, capture_output=True)
    cam = next(l.split() for l in open(os.path.join(tmp, "cameras.txt")) if not l.startswith("#"))
    lines = [l for l in open(os.path.join(tmp, "images.txt")) if not l.startswith("#")]

width, height, fx, fy = float(cam[2]), float(cam[3]), float(cam[4]), float(cam[5])  # OPENCV: fx fy cx cy ...
half_h, half_v = np.degrees(np.arctan(width / 2 / fx)), np.degrees(np.arctan(height / 2 / fy))
rots = [quat_to_mat(np.array(h.split()[1:5], float)) for h in lines[::2]]
forwards = np.array([R[2] for R in rots])
up = -np.mean([R[1] for R in rots], axis=0)
up /= np.linalg.norm(up)
side = np.cross(up, forwards[0])
side /= np.linalg.norm(side)
ahead = np.cross(side, up)

yaw = np.degrees(np.arctan2(forwards @ side, forwards @ ahead))
pitch = np.degrees(np.arcsin(np.clip(forwards @ up, -1, 1)))
seen = np.zeros(360, bool)
for y in yaw:
    seen[np.arange(int(np.floor(y - half_h)), int(np.ceil(y + half_h))) % 360] = True

result = {
    "degrees_around": int(seen.sum()),
    "highest_view_deg": round(float(np.percentile(pitch, 98) + half_v)),
    "lowest_view_deg": round(float(np.percentile(pitch, 2) - half_v)),
}
json.dump(result, open(out, "w"))
print(f"filmed {result['degrees_around']} of 360 degrees around; from {result['lowest_view_deg']} to "
      f"{result['highest_view_deg']} degrees up and down")
if result["degrees_around"] < 300:
    print("WARNING: part of the surroundings was never filmed and will be empty in the 3D view.")
