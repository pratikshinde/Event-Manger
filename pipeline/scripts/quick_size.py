"""Room size and level from the camera positions alone, without training a 3D picture of the room.

    python quick_size.py <COLMAP model dir> <out.json>

The design built from a video needs only the room's size and the path that was filmed, and both come from the camera step
(about 3 minutes) instead of training (about 14 more). The output has the fields of a <name>.venue.splat.json that
event_file.py and camera_tour.py read. The size is an ESTIMATE, as it is for a full scan.
"""
import json
import os
import sys

import numpy as np

from align_scan import gravity, read_colmap


def main():
    model, out = sys.argv[1], sys.argv[2]
    camera_height = float(os.environ.get("CAMERA_HEIGHT") or 1.5)
    centres, ups, forwards, points = read_colmap(model)
    unit = np.median(np.linalg.norm(points - np.median(points, 0), axis=1))
    up, floor, found = gravity(ups, np.cross(forwards, ups), points, centres, unit)
    held = np.median(centres @ up - floor)
    scale = camera_height / held if held > 1e-6 else 1.0

    n0 = max(10, len(centres) // 8)  # the first viewing direction becomes -Z, as in align_scan.py
    fwd = forwards[:n0].mean(0)
    fwd -= up * (fwd @ up)
    fwd /= np.linalg.norm(fwd)
    R = np.stack([np.cross(up, -fwd), up, -fwd])
    origin = R @ centres[:n0].mean(0)
    origin[1] = floor

    cams = (centres @ R.T - origin) * scale
    pts = (points @ R.T - origin) * scale
    everything = np.concatenate([pts, cams])  # the room holds everywhere the camera was
    lo, hi = np.percentile(everything, 0.5, axis=0), np.percentile(everything, 99.5, axis=0)
    size = [round(float(d), 1) for d in hi - lo]
    info = {"colmap_to_venue": {"rotation": R.tolist(), "scale": float(scale), "translation": (-origin * scale).tolist()},
            "floor_found": bool(found), "camera_height_m_assumed": camera_height, "estimated_size_m": size}
    with open(out, "w") as f:
        json.dump(info, f)
    print(f"Size: about {size[0]} x {size[2]} m, {size[1]} m high. A GUESS: check it on the review screen.")


if __name__ == "__main__":
    main()
