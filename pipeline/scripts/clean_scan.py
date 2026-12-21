"""Take the blur out of a finished scan: haze where the camera walked, stray blobs, big soft smears and needles.

    python clean_scan.py <in.venue.splat> <COLMAP model> <scan.venue.splat.json> <out.venue.splat> [--no-floor]

--no-floor also removes the scanned floor, which a video filmed at head height leaves smeared: the venue file's
own floor shows instead.

It only removes. Put a modelled floor and walls behind the scan (a venue file) so that nothing shows through.
"""
import json, sys
from pathlib import Path

import numpy as np
from nerfstudio.data.utils.colmap_parsing_utils import read_images_binary, read_points3D_binary
from scipy.spatial import cKDTree

from align_scan import quat_to_mat

src, model, meta, out = Path(sys.argv[1]), Path(sys.argv[2]), json.loads(Path(sys.argv[3]).read_text()), Path(sys.argv[4])
d = np.fromfile(src, dtype=[("pos", "<f4", 3), ("scale", "<f4", 3), ("rgba", "u1", 4), ("rot", "u1", 4)])
T = meta["colmap_to_venue"]
A, s, t = np.array(T["rotation"]), T["scale"], np.array(T["translation"])
venue = lambda p: p @ A.T * s + t

# points matched in several frames with a small error: where something really stands
pts = venue(np.array([p.xyz for p in read_points3D_binary(model / "points3D.bin").values() if len(p.image_ids) >= 3 and p.error < 1.5]))
cams = venue(np.array([-quat_to_mat(i.qvec).T @ i.tvec for i in sorted(read_images_binary(model / "images.bin").values(), key=lambda i: i.name)]))

pos, y = d["pos"].astype(np.float64), d["pos"][:, 1]
size = np.sort(d["scale"], axis=1)
big, mid = size[:, 2], size[:, 1]
alpha = d["rgba"][:, 3] / 255
floor = y < 0.2
walk = cKDTree(cams[:, [0, 2]]).query(pos[:, [0, 2]])[0]
gap = cKDTree(pts).query(pos, workers=-1)[0]
spread = cKDTree(pos).query(pos, k=9, workers=-1)[0][:, 1:].mean(1)

# plain plaster has few matched points and large splats, so only what is also thin or see-through goes
loose = (spread > 0.09) | (alpha < 0.45)
tests = {
    "haze where the camera walked": (walk < 0.55) & (y > 0.2) & (y < 2.3),
    "floating, far from any matched point": (y > 0.08) & (y < 2.6) & (gap > 0.3 + 0.025 * walk) & loose,
    "blobs over the floor": (y > 0.06) & (y < 0.9) & (gap > 0.22),
    "faint smears": (big > 0.9) | (big > 0.12) & (alpha < 0.25),
    "needles": (big > 0.15) & (big > 8 * np.maximum(mid, 1e-4)),
    "lonely": ~floor & (spread > 0.3),
}
if "--no-floor" in sys.argv:
    tests["the scanned floor"] = y < 0.18
drop = np.logical_or.reduce(list(tests.values()))
print("removing: " + ", ".join(f"{int(v.sum())} {k}" for k, v in tests.items()))
d[~drop].tofile(out)
print(f"{len(d)} -> {int((~drop).sum())} splats")
