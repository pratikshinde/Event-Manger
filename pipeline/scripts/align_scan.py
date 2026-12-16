#!/usr/bin/env python
"""Turns a raw Nerfstudio splat into a venue a manager can design in.

Raw exports are tilted, have no real size and are full of stray blobs. This script:
  1. finds gravity from the camera path and the floor plane, and turns the scan upright (floor at y = 0),
  2. estimates the real size from how high the camera was held above that floor (CAMERA_HEIGHT, default 1.5 m),
  3. puts the spot where filming started at the origin, looking towards -Z (the viewer's "yaw 0"),
  4. removes faint, oversized, isolated and far-away splats,
  5. writes a compact .venue.splat (32 bytes per splat; view-dependent colour is dropped).

The size is an ESTIMATE. The manager can correct it in the viewer by measuring something of known length.

Usage: align_scan.py --ply raw.ply --model <COLMAP model dir> --run <nerfstudio run dir> --out name.venue.splat
"""
import argparse
import json
import os
import struct
import subprocess
import sys
import tempfile

import numpy as np


def read_ply(path):
    with open(path, "rb") as f:
        names, count = [], 0
        while True:
            line = f.readline().decode("ascii", "replace").strip()
            if line.startswith("element vertex"):
                count = int(line.split()[-1])
            elif line.startswith("property"):
                kind, name = line.split()[1], line.split()[2]
                names.append((name, "<f4" if kind == "float" else "u1"))
            elif line == "end_header":
                break
        return np.fromfile(f, dtype=np.dtype(names), count=count)


def quat_to_mat(q):  # w, x, y, z
    w, x, y, z = q / np.linalg.norm(q)
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def mat_to_quat(m):
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1.0) * 2
        q = [0.25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s]
    else:
        i = int(np.argmax(np.diag(m)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s = np.sqrt(1.0 + m[i, i] - m[j, j] - m[k, k]) * 2
        q = [0.0, 0.0, 0.0, 0.0]
        q[0] = (m[k, j] - m[j, k]) / s
        q[1 + i] = 0.25 * s
        q[1 + j] = (m[j, i] + m[i, j]) / s
        q[1 + k] = (m[k, i] + m[i, k]) / s
    return np.array(q) / np.linalg.norm(q)


def read_colmap(model):
    """Camera centres, up and forward directions (ordered by image name) and the sparse points."""
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["colmap", "model_converter", "--input_path", model, "--output_path", tmp,
                        "--output_type", "TXT"], check=True, capture_output=True)
        lines = [l for l in open(os.path.join(tmp, "images.txt")) if not l.startswith("#")]
        cams = []
        for head in lines[::2]:
            p = head.split()
            R = quat_to_mat(np.array([float(v) for v in p[1:5]]))  # world -> camera
            t = np.array([float(v) for v in p[5:8]])
            cams.append((p[9], -R.T @ t, -R[1], R[2]))  # name, centre, up (image top), viewing direction
        pts = [l.split()[1:4] for l in open(os.path.join(tmp, "points3D.txt")) if not l.startswith("#")]
    cams.sort(key=lambda c: c[0])
    return (np.array([c[1] for c in cams]), np.array([c[2] for c in cams]), np.array([c[3] for c in cams]),
            np.array(pts, dtype=float))


def to_splat_frame(run_dir, points, splats):
    """The transform from COLMAP coordinates to the exported splat's coordinates, checked against the data."""
    d = json.load(open(os.path.join(run_dir, "dataparser_transforms.json")))
    T, s = np.eye(4)[:3], float(d["scale"])
    T = np.array(d["transform"], dtype=float)[:3]
    swap = np.array([[0, 1, 0], [1, 0, 0], [0, 0, -1]], dtype=float)  # Nerfstudio's COLMAP world convention
    sample = points[np.random.default_rng(0).choice(len(points), min(400, len(points)), replace=False)]
    ref = splats[np.random.default_rng(1).choice(len(splats), min(60000, len(splats)), replace=False)]
    size = np.median(np.linalg.norm(ref - np.median(ref, 0), axis=1))
    best = None
    for P in (np.eye(3), swap):
        q = (sample @ P.T @ T[:, :3].T + T[:, 3]) * s
        near = np.concatenate([np.sqrt(((q[i:i + 50, None] - ref[None]) ** 2).sum(2)).min(1)
                               for i in range(0, len(q), 50)])
        err = np.median(near) / size
        if best is None or err < best[0]:
            best = (err, P)
    err, P = best
    if err > 0.1:
        sys.exit(f"Cannot match the camera model to the splat (error {err:.2f}). Not writing a misaligned scan.")
    A = T[:, :3] @ P  # rotation
    return A, T[:, 3], s, err


def gravity(ups, points, centres, unit):
    """Start from how the phone was held at the beginning, then snap to the floor plane found near that."""
    n0 = max(10, len(ups) // 8)
    first = ups[:n0]
    votes = [(first @ u > np.cos(np.radians(30))).sum() for u in first]
    up = first[first @ first[int(np.argmax(votes))] > np.cos(np.radians(30))].mean(0)
    up /= np.linalg.norm(up)

    # RANSAC: large planes roughly perpendicular to `up` that lie below the first cameras.
    rng = np.random.default_rng(0)
    tol = 0.02 * unit
    start = centres[:n0]
    best = (0, None, None)
    for _ in range(4000):
        a, b, c = points[rng.choice(len(points), 3, replace=False)]
        n = np.cross(b - a, c - a)
        length = np.linalg.norm(n)
        if length < 1e-12:
            continue
        n /= length
        if n @ up < 0:
            n = -n
        if n @ up < np.cos(np.radians(25)):
            continue
        h = (start - a) @ n
        if np.median(h) < 0.15 * unit:  # a floor is clearly below the phone
            continue
        inliers = int((np.abs((points - a) @ n) < tol).sum())
        if inliers > best[0]:
            best = (inliers, n, a)
    if best[1] is None:
        print("No floor plane found: using the phone's upright direction. Set the floor in the viewer.")
        return up, np.percentile(points @ up, 3), False
    inl = points[np.abs((points - best[2]) @ best[1]) < tol]
    mid = inl.mean(0)
    n = np.linalg.svd(inl - mid)[2][2]
    if n @ best[1] < 0:
        n = -n
    print(f"floor plane: {best[0]} of {len(points)} points, {np.degrees(np.arccos(min(1, n @ up))):.1f} deg from the phone's up")
    return n, mid @ n, True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ply", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--run", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    camera_height = float(os.environ.get("CAMERA_HEIGHT") or 1.5)

    v = read_ply(a.ply)
    xyz = np.stack([v["x"], v["y"], v["z"]], 1).astype(np.float64)
    centres, ups, forwards, points = read_colmap(a.model)
    A, t, s, err = to_splat_frame(a.run, points, xyz)
    centres = (centres @ A.T + t) * s
    points = (points @ A.T + t) * s
    ups, forwards = ups @ A.T, forwards @ A.T
    print(f"camera model matched to splat (relative error {err:.3f})")

    unit = np.median(np.linalg.norm(points - np.median(points, 0), axis=1))  # a length typical of this scene
    up, floor, found = gravity(ups, points, centres, unit)

    n0 = max(10, len(centres) // 8)
    held = np.median(centres[:n0] @ up - floor)
    scale = camera_height / held if held > 1e-6 else 1.0

    # Rotation: `up` becomes +Y, and the first viewing direction (flattened) becomes -Z.
    fwd = forwards[:n0].mean(0)
    fwd = fwd - up * (fwd @ up)
    if np.linalg.norm(fwd) < 1e-6:
        fwd = np.cross(up, [1.0, 0.0, 0.0])
    fwd /= np.linalg.norm(fwd)
    z_axis, x_axis = -fwd, np.cross(up, -fwd)
    R = np.stack([x_axis, up, z_axis])
    origin = R @ centres[:n0].mean(0)
    origin[1] = floor

    pos = (xyz @ R.T - origin) * scale
    cams = (centres @ R.T - origin) * scale
    sizes = np.exp(np.stack([v["scale_0"], v["scale_1"], v["scale_2"]], 1)) * scale  # ply units -> metres
    alpha = 1 / (1 + np.exp(-v["opacity"].astype(np.float64)))

    # Cleaning. Distance is measured to the camera path: what was never filmed closely is mostly noise.
    path = cams[::max(1, len(cams) // 120)]
    near = np.concatenate([np.sqrt(((pos[i:i + 20000, None] - path[None]) ** 2).sum(2)).min(1)
                           for i in range(0, len(pos), 20000)])
    # The limits grow with how far the camera was from what it filmed: a few metres when walking, far more for a drone.
    pts_m = (points @ R.T - origin) * scale
    pts_m = pts_m[::max(1, len(pts_m) // 3000)]
    subject = np.median(np.concatenate([
        np.sqrt(((pts_m[i:i + 500, None] - path[None]) ** 2).sum(2)).min(1) for i in range(0, len(pts_m), 500)]))
    print(f"typical distance from camera to surfaces: {subject:.1f} m")
    keep = ((alpha > 0.08) & (sizes.max(1) < max(0.8, 0.05 * subject)) & (near < max(20.0, 3.0 * subject))
            & (pos[:, 1] > -max(6.0, 0.3 * subject)))
    cell = np.floor(pos / max(0.25, 0.0125 * subject)).astype(np.int64)
    _, inverse, counts = np.unique(cell, axis=0, return_inverse=True, return_counts=True)
    keep &= counts[inverse.ravel()] >= 6

    q = np.stack([v["rot_0"], v["rot_1"], v["rot_2"], v["rot_3"]], 1).astype(np.float64)
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    w0, x0, y0, z0 = mat_to_quat(R)
    w, x, y, z = q.T
    q = np.stack([w0 * w - x0 * x - y0 * y - z0 * z, w0 * x + x0 * w + y0 * z - z0 * y,
                  w0 * y - x0 * z + y0 * w + z0 * x, w0 * z + x0 * y - y0 * x + z0 * w], 1)
    rgb = 0.5 + 0.28209479177387814 * np.stack([v["f_dc_0"], v["f_dc_1"], v["f_dc_2"]], 1)

    out = np.zeros(int(keep.sum()), dtype=[("pos", "<f4", 3), ("scale", "<f4", 3), ("rgba", "u1", 4), ("rot", "u1", 4)])
    out["pos"] = pos[keep]
    out["scale"] = sizes[keep]
    out["rgba"] = np.clip(np.concatenate([rgb[keep], alpha[keep, None]], 1) * 255 + 0.5, 0, 255)
    out["rot"] = np.clip(q[keep] * 128 + 128, 0, 255)
    order = np.argsort(-(alpha[keep] * sizes[keep].prod(1)))  # most visible first
    out[order].tofile(a.out)

    lo, hi = np.percentile(pos[keep], 1, axis=0), np.percentile(pos[keep], 99, axis=0)
    info = {
        "splats_in": int(len(v)), "splats_out": int(keep.sum()), "floor_found": bool(found),
        "camera_height_m_assumed": camera_height, "estimated_size_m": [round(float(d), 1) for d in hi - lo],
        "camera_path": [[round(float(c), 2) for c in p] for p in cams[::max(1, len(cams) // 100)]],
    }
    json.dump(info, open(a.out + ".json", "w"))
    print(f"kept {info['splats_out']} of {info['splats_in']} splats; about {info['estimated_size_m'][0]} x "
          f"{info['estimated_size_m'][2]} m, {info['estimated_size_m'][1]} m high (estimate from a {camera_height} m camera height)")


if __name__ == "__main__":
    main()
