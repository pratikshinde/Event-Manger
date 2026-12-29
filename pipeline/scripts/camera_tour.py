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


def lens(cam):
    """The camera matrix and distortion of a COLMAP camera, as OpenCV wants them."""
    p = cam.params
    if cam.model in ("OPENCV",):
        fx, fy, cx, cy, dist = p[0], p[1], p[2], p[3], list(p[4:8])
    elif cam.model in ("PINHOLE",):
        fx, fy, cx, cy, dist = p[0], p[1], p[2], p[3], []
    else:  # SIMPLE_PINHOLE, SIMPLE_RADIAL, RADIAL: one focal length, up to two radial terms
        fx, fy, cx, cy = p[0], p[0], p[1], p[2]
        radial = list(p[3:5]) + [0, 0]
        dist = [radial[0], radial[1], 0, 0]
    return np.array([[fx, 0, cx], [0, fy, cy], [0, 0, 1.0]]), np.array(dist, dtype=float)


def photos(frames, out, count=12):
    """Real pictures from the video with where each was taken, so that the app can show the decoration on them.

    Each has some points of known distance (`samples`: across, down, metres), used to scale the depth worked out later.
    """
    import base64

    import cv2
    from nerfstudio.data.utils.colmap_parsing_utils import read_cameras_binary, read_points3D_binary

    cams, pts = read_cameras_binary(model / "cameras.bin"), read_points3D_binary(model / "points3D.bin")
    images = sorted(read_images_binary(model / "images.bin").values(), key=lambda i: i.name)
    count = min(count, len(images))
    result = []
    for k in range(count):
        # the sharpest frame of each stretch of the walk
        stretch = images[k * len(images) // count:(k + 1) * len(images) // count]
        best = max(stretch, key=lambda i: cv2.Laplacian(cv2.imread(str(frames / i.name), cv2.IMREAD_GRAYSCALE), cv2.CV_64F).var())
        K, dist = lens(cams[best.camera_id])
        picture = cv2.imread(str(frames / best.name))
        h, w = picture.shape[:2]
        sx, sy = w / cams[best.camera_id].width, h / cams[best.camera_id].height
        K[0] *= sx
        K[1] *= sy
        # straight lines made straight, with the lens's middle moved to the picture's middle: a plain 3D camera
        flat = np.array([[K[0, 0], 0, w / 2], [0, K[1, 1], h / 2], [0, 0, 1.0]])
        picture = cv2.undistort(picture, K, dist, None, flat)
        small = cv2.resize(picture, (1280, round(1280 * h / w)), interpolation=cv2.INTER_AREA)
        ok, jpeg = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 82])
        R = quat_to_mat(best.qvec)
        centre = np.array(T["translation"]) + T["scale"] * A @ (-R.T @ best.tvec)
        samples = []
        for pid in best.point3D_ids:
            if pid < 0 or pid not in pts:
                continue
            x, y, z = R @ pts[pid].xyz + best.tvec
            if z <= 1e-6:
                continue
            u, v = (flat[0, 0] * x / z + w / 2) / w, (flat[1, 1] * y / z + h / 2) / h
            if 0 <= u < 1 and 0 <= v < 1:
                samples.append([round(float(u), 3), round(float(v), 3), round(float(z * T["scale"]), 2)])
        three = lambda a: [round(float(v), 3) for v in a]
        result.append({"image": "data:image/jpeg;base64," + base64.b64encode(jpeg.tobytes()).decode(),
                       "pos": three(centre), "forward": three(A @ R[2]), "up": three(-(A @ R[1])),
                       "fov": round(float(np.degrees(2 * np.arctan(h / 2 / flat[1, 1]))), 2), "samples": samples[::max(1, len(samples) // 300)]})
    out.write_text(json.dumps(result, separators=(",", ":")))
    print(len(result), "real pictures kept")


if len(sys.argv) > 6:
    photos(Path(sys.argv[5]), Path(sys.argv[6]), int(sys.argv[7]) if len(sys.argv) > 7 else 12)
