#!/usr/bin/env python
"""From many closely spaced frames keep the sharpest one in each short stretch of the walk, so a fast or shaky video still
gives clean frames. (Same idea as slowing the video down and picking frames: more candidates, the blurry ones dropped.)

Usage: pick_sharp.py <candidate frames dir> <output dir> <how many to keep>
Output frames are named 00001.jpg, 00002.jpg ... in the order of the walk.
"""
import glob
import os
import shutil
import sys

import cv2
import numpy as np

src, dst, keep = sys.argv[1], sys.argv[2], int(sys.argv[3])
files = sorted(glob.glob(os.path.join(src, "*.jpg")))
if not files:
    sys.exit("no candidate frames")
score = []
for f in files:
    g = cv2.imread(f, cv2.IMREAD_GRAYSCALE)
    g = cv2.resize(g, (640, int(640 * g.shape[0] / g.shape[1])))
    score.append(cv2.Laplacian(g, cv2.CV_64F).var())
score = np.array(score)
keep = min(keep, len(files))
edges = np.linspace(0, len(files), keep + 1).astype(int)
os.makedirs(dst, exist_ok=True)
chosen = []
for a, b in zip(edges[:-1], edges[1:]):
    if b > a:
        chosen.append(a + int(np.argmax(score[a:b])))
for i, k in enumerate(chosen, 1):
    shutil.copy(files[k], os.path.join(dst, f"{i:05d}.jpg"))
print(f"kept the sharpest of each {len(files) / keep:.1f} candidates: {len(chosen)} frames; "
      f"sharpness of kept {np.median(score[chosen]):.0f} vs all {np.median(score):.0f} (median)")
