"""A preview walk-through that repeats the filmed path and viewing angles.

    python camera_tour.py <COLMAP model> <scan.venue.splat.json> <out tour.json> [video seconds]

The result is the "tour" list of a venue file (poc/viewer/src/venue/model.ts).
"""
import json, sys
from pathlib import Path

import numpy as np
from nerfstudio.data.utils.colmap_parsing_utils import read_images_binary

from align_scan import quat_to_mat

model, meta, out = Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()), Path(sys.argv[3])
seconds = float(sys.argv[4]) if len(sys.argv) > 4 else 120.0
T = meta["colmap_to_venue"]
A = np.array(T["rotation"])

pos, fwd = [], []
for im in sorted(read_images_binary(model / "images.bin").values(), key=lambda i: i.name):
    R = quat_to_mat(im.qvec)  # world to camera
    pos.append(np.array(T["translation"]) + T["scale"] * A @ (-R.T @ im.tvec))
    fwd.append(A @ R[2])  # the camera looks along +z


def smooth(a, n=11):
    a = np.array(a)
    pad = np.concatenate([np.repeat(a[:1], n // 2, 0), a, np.repeat(a[-1:], n // 2, 0)])
    return np.stack([np.convolve(pad[:, k], np.ones(n) / n, "valid") for k in range(3)], 1)


pos, fwd = smooth(pos), smooth(fwd)
fwd /= np.linalg.norm(fwd, axis=1, keepdims=True)
points = [[[round(float(v), 2) for v in p], [round(float(v), 2) for v in p + 4 * d]] for p, d in zip(pos, fwd)]

parts = max(1, int(np.ceil(seconds / 30)))
tour = []
for k in range(parts):
    a, b = k * (len(points) - 1) // parts, (k + 1) * (len(points) - 1) // parts
    path = points[a:b + 1]
    tour.append({"title": f"Inside {k + 1}", "text": "The same path and angles as the video", "secs": round(seconds / parts, 1), "open": False,
                 "from": path[0][0], "to": path[-1][0], "look": path[0][1], "lookTo": path[-1][1], "path": path})
out.write_text(json.dumps(tour, separators=(",", ":")))
print(len(points), "camera positions ->", parts, "stops,", seconds, "s")
