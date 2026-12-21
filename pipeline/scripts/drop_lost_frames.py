#!/usr/bin/env python
"""Removes frames that were placed somewhere a walking camera could not have been.

One frame flung far away is enough to ruin the training, because the trainer shrinks the whole scene to fit the furthest
camera. A frame is lost if it sees hardly any points, or is far from where the frames filmed just before and after it are.

Usage: drop_lost_frames.py <COLMAP model> <out model>
Prints the out model's folder if frames were removed, nothing if the model is fine as it is.
"""
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np

from align_scan import quat_to_mat


def read(model):
    """Frame names (in filming order), camera centres and how many points each frame sees."""
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["colmap", "model_converter", "--input_path", model, "--output_path", tmp, "--output_type", "TXT"],
                       check=True, capture_output=True)
        lines = [l for l in open(os.path.join(tmp, "images.txt")) if not l.startswith("#")]
    cams = []
    for head, points in zip(lines[::2], lines[1::2]):
        p = head.split()
        R = quat_to_mat(np.array([float(v) for v in p[1:5]]))
        t = np.array([float(v) for v in p[5:8]])
        cams.append((p[9], -R.T @ t, sum(1 for k in points.split()[2::3] if k != "-1")))
    cams.sort(key=lambda c: c[0])
    return [c[0] for c in cams], np.array([c[1] for c in cams]), np.array([c[2] for c in cams])


def main():
    model, out = sys.argv[1], sys.argv[2]
    names, centres, seen = read(model)
    if len(names) < 20:
        return
    step = np.median(np.linalg.norm(np.diff(centres, axis=0), axis=1))
    off = np.array([np.linalg.norm(centres[i] - np.median(centres[max(0, i - 5):i + 6], axis=0))
                    for i in range(len(centres))])
    lost = (seen < 30) | (off > 6 * step)
    if not lost.any():
        return
    if lost.sum() > 0.15 * len(names):
        print(f"{lost.sum()} of {len(names)} frames look misplaced: too many to be sure, so none are removed.",
              file=sys.stderr)
        return
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    listing = out.rstrip("/") + ".txt"
    with open(listing, "w") as f:
        f.writelines(names[i] + "\n" for i in np.flatnonzero(lost))
    subprocess.run(["colmap", "image_deleter", "--input_path", model, "--output_path", out,
                    "--image_names_path", listing], check=True, capture_output=True)
    print(f"removed {lost.sum()} misplaced frames: {', '.join(names[i] for i in np.flatnonzero(lost)[:12])}",
          file=sys.stderr)
    print(out)


if __name__ == "__main__":
    main()
