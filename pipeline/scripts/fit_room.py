#!/usr/bin/env python
"""Finds the room in a COLMAP camera model: floor, wall lines and a rectangle, from the sparse points alone.

The splat itself is a cloud of blobs. This reads the sparse 3D points that COLMAP already made (real surfaces, no noise
blobs), turns them upright, finds the directions the walls run in, and reports the walls that stand out.

Scale is the weak point of a video: it has none. By default it is guessed from the camera height (CAMERA_HEIGHT, 1.5 m).
Give one real length to correct it:  --real-length 4.2 --along long   (the long side of the rectangle is 4.2 m)

Usage: fit_room.py --model <COLMAP model dir> [--out room.json] [--plot room.png] [--real-length M --along long|short]
"""
import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from align_scan import gravity, read_colmap  # noqa: E402


def peaks(values, lo, hi, bin_m=0.05, min_share=0.06):
    """Wall candidates along one axis: narrow, strong peaks in the histogram of where points lie."""
    edges = np.arange(lo, hi + bin_m, bin_m)
    h, _ = np.histogram(values, edges)
    h = h.astype(float)
    sm = np.convolve(h, [0.25, 0.5, 0.25], mode="same")
    wide = np.convolve(h, np.ones(13) / 13, mode="same")  # the surroundings, about 0.65 m
    found = []
    for i in range(1, len(sm) - 1):
        if sm[i] >= sm[i - 1] and sm[i] > sm[i + 1] and sm[i] > 2.2 * wide[i] and sm[i] > min_share * sm.max():
            found.append((edges[i] + bin_m / 2, float(sm[i])))
    # merge peaks closer than 0.25 m, keeping the stronger
    found.sort(key=lambda p: -p[1])
    kept = []
    for p in found:
        if all(abs(p[0] - q[0]) > 0.25 for q in kept):
            kept.append(p)
    return sorted(kept)


def from_colmap(model, camera_height):
    centres, ups, forwards, points = read_colmap(model)
    unit = np.median(np.linalg.norm(points - np.median(points, 0), axis=1))
    up, floor, found = gravity(ups, points, centres, unit)
    n0 = max(10, len(centres) // 8)
    held = np.median(centres[:n0] @ up - floor)
    scale = camera_height / held if held > 1e-6 else 1.0
    ref = np.cross(up, [1.0, 0.0, 0.0])
    if np.linalg.norm(ref) < 1e-3:
        ref = np.cross(up, [0.0, 0.0, 1.0])
    ex = ref / np.linalg.norm(ref)
    R = np.stack([ex, up, np.cross(ex, up)])
    P, C = (points @ R.T) * scale, (centres @ R.T) * scale
    P[:, 1] -= floor * scale
    C[:, 1] -= floor * scale
    return P, C, scale, found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True, help="a COLMAP model folder, or a finished .venue.splat")
    ap.add_argument("--out")
    ap.add_argument("--plot")
    ap.add_argument("--real-length", type=float)
    ap.add_argument("--along", default="long", choices=["long", "short"])
    ap.add_argument("--reach", type=float, default=4.0, help="only points within this many metres of the camera path")
    a = ap.parse_args()
    camera_height = float(os.environ.get("CAMERA_HEIGHT") or 1.5)

    if a.model.endswith(".splat"):
        # a finished scan: upright, floor at 0, metres, and many more points than COLMAP's sparse ones
        v = np.fromfile(a.model, dtype=[("pos", "<f4", 3), ("scale", "<f4", 3), ("rgba", "u1", 4), ("rot", "u1", 4)])
        solid = (v["rgba"][:, 3] > 128) & (v["scale"].max(1) < 0.08)  # firm, small blobs sit on surfaces
        P = v["pos"][solid].astype(np.float64)
        C = np.array(json.load(open(a.model + ".json"))["camera_path"], dtype=float)
        scale, found = 1.0, True
    else:
        P, C, scale, found = from_colmap(a.model, camera_height)

    path = C[:: max(1, len(C) // 150)][:, [0, 2]]
    xz = P[:, [0, 2]]
    near = np.concatenate([np.sqrt(((xz[i:i + 4000, None] - path[None]) ** 2).sum(2)).min(1) for i in range(0, len(xz), 4000)])
    band = (P[:, 1] > 0.4) & (P[:, 1] < 2.0) & (near < a.reach)  # wall height, near where the camera went
    W = xz[band]
    if len(W) < 500:
        sys.exit("Too few wall points near the camera path to fit a room.")

    # the direction the walls run in: the turn that makes the histograms along both axes the spikiest
    def sharp(theta):
        c, s = np.cos(theta), np.sin(theta)
        u, v = W[:, 0] * c + W[:, 1] * s, -W[:, 0] * s + W[:, 1] * c
        tot = 0.0
        for q in (u, v):
            h, _ = np.histogram(q, np.arange(q.min(), q.max() + 0.05, 0.05))
            tot += float((h.astype(float) ** 2).sum())
        return tot

    thetas = np.radians(np.arange(0, 90, 1.0))
    theta = float(thetas[int(np.argmax([sharp(t) for t in thetas]))])
    c, s = np.cos(theta), np.sin(theta)
    U, V = W[:, 0] * c + W[:, 1] * s, -W[:, 0] * s + W[:, 1] * c
    pu = peaks(U, U.min(), U.max())
    pv = peaks(V, V.min(), V.max())

    def span(pk, vals, own):
        """Outermost strong walls, ignoring any beyond the points that really belong to the room."""
        if len(pk) < 2:
            return None
        return pk[0][0], pk[-1][0]

    su, sv = span(pu, U, 0), span(pv, V, 1)
    if su is None or sv is None:
        sys.exit("Could not find two walls along each direction.")
    size_u, size_v = su[1] - su[0], sv[1] - sv[0]

    k = 1.0
    if a.real_length:
        mine = max(size_u, size_v) if a.along == "long" else min(size_u, size_v)
        k = a.real_length / mine
    width, length = sorted([size_u * k, size_v * k])
    info = {
        "model": a.model, "points_used": int(len(W)), "assumed_camera_height_m": camera_height,
        "scale_corrected_with_real_length": bool(a.real_length), "wall_angle_deg": round(float(np.degrees(theta)), 1),
        "walls_across": [round(p[0] * k, 2) for p in pu], "walls_along": [round(p[0] * k, 2) for p in pv],
        "room_m": [round(float(width), 2), round(float(length), 2)], "ratio": round(float(length / width), 2),
        "ceiling_guess_m": round(float(np.percentile(P[:, 1], 99)) * k, 2),
    }
    print(f"{os.path.basename(os.path.dirname(os.path.dirname(a.model.rstrip('/'))))}: wall angle {info['wall_angle_deg']} deg, "
          f"{len(pu)}+{len(pv)} wall lines, room about {info['room_m'][0]} x {info['room_m'][1]} m (ratio {info['ratio']})"
          + ("" if a.real_length else f", scale guessed from a {camera_height} m camera height"))
    if a.out:
        json.dump(info, open(a.out, "w"), indent=1)
    if a.plot:
        from PIL import Image, ImageDraw
        pad, cell = 1.0, 0.04
        lo = np.array([min(U.min(), 0), min(V.min(), 0)]) - pad
        hi = np.array([U.max(), V.max()]) + pad
        w, h = ((hi - lo) / cell).astype(int)
        img = np.zeros((h, w), float)
        ix, iy = ((U - lo[0]) / cell).astype(int), ((V - lo[1]) / cell).astype(int)
        np.add.at(img, (np.clip(iy, 0, h - 1), np.clip(ix, 0, w - 1)), 1)
        img = np.clip(np.log1p(img) / np.log1p(np.percentile(img[img > 0], 99)), 0, 1)
        im = Image.fromarray((255 - img * 255).astype(np.uint8)).convert("RGB")
        d = ImageDraw.Draw(im)
        for p, _ in pu:
            x = (p - lo[0]) / cell
            d.line([(x, 0), (x, h)], fill=(220, 60, 60), width=1)
        for p, _ in pv:
            y = (p - lo[1]) / cell
            d.line([(0, y), (w, y)], fill=(60, 90, 220), width=1)
        cu = (C[:, 0] * c + C[:, 2] * s - lo[0]) / cell
        cv = (-C[:, 0] * s + C[:, 2] * c - lo[1]) / cell
        d.line(list(zip(cu, cv)), fill=(0, 150, 0), width=2)
        im.save(a.plot)


if __name__ == "__main__":
    main()
