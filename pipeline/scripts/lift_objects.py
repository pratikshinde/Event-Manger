#!/usr/bin/env python
"""Puts the objects found in video frames (ai/detect_objects.py) at real places in the room, using the COLMAP cameras.

For each box, the sparse 3D points that COLMAP saw INSIDE that box are the object's points, so the position comes
from the measured geometry, not from the vision model's guess. The result is a venue file (what the planner reads).

Scale: a video has none. By default it is guessed from the camera height (CAMERA_HEIGHT, 1.5 m). Fix it with one or two
real lengths:  --known gate=2.8 --known door=1.4   (widths, in metres). The median scale from all of them is used.

Usage: lift_objects.py --model-txt <COLMAP model as TXT> --detections detections.json --out room.venue.json [--plot room.png]
"""
import argparse
import json
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from align_scan import gravity  # noqa: E402

WALL_THINGS = ("gate", "door", "window", "grille", "archway")
# furniture and features: how near two sightings must be to be the same piece, and its usual size (along, into, height) in metres
RADIUS = {"chairs": 2.0, "stage": 3.0, "mandap": 2.5, "arch": 1.0, "chair": 0.45, "armchair": 0.7, "table": 1.3, "desk": 1.0, "lamp": 0.5, "plant": 0.5, "rug": 1.5, "chandelier": 1.2}
TYPICAL = {"table": (1.8, 0.9, 0.75), "desk": (1.4, 0.7, 0.75), "chair": (0.45, 0.45, 0.9), "sofa": (1.8, 0.85, 0.85),
           "armchair": (0.8, 0.8, 0.9), "bed": (1.6, 2.0, 0.6), "fireplace": (1.6, 0.5, 1.3), "bookcase": (1.2, 0.4, 2.0),
           "piano": (1.5, 0.6, 1.1), "clock": (0.45, 0.3, 2.0), "painting": (0.7, 0.05, 0.5), "mirror": (0.7, 0.05, 1.0),
           "chandelier": (0.9, 0.9, 0.7), "lamp": (0.35, 0.35, 1.3), "rug": (2.0, 1.4, 0.02), "curtain": (1.2, 0.1, 2.4),
           "plant": (0.5, 0.5, 1.0), "tv": (1.0, 0.1, 0.6), "bench": (1.2, 0.4, 0.45), "box": (0.6, 0.6, 0.6),
           "chairs": (3.0, 2.0, 0.9), "stage": (6.0, 3.0, 2.2), "mandap": (3.0, 3.0, 3.0), "arch": (2.0, 0.3, 2.6)}
HANGING = ("painting", "mirror", "chandelier", "curtain")


def quat_to_mat(q):
    w, x, y, z = q / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def read_model(folder):
    cams = {}
    for l in open(os.path.join(folder, "cameras.txt")):
        if l.startswith("#") or not l.strip():
            continue
        p = l.split()
        cams[int(p[0])] = (int(p[2]), int(p[3]), [float(v) for v in p[4:]])
    pts = {}
    for l in open(os.path.join(folder, "points3D.txt")):
        if l.startswith("#") or not l.strip():
            continue
        p = l.split()
        pts[int(p[0])] = np.array([float(v) for v in p[1:4]])
    imgs, lines = {}, [l for l in open(os.path.join(folder, "images.txt")) if not l.startswith("#")]
    for head, obs in zip(lines[::2], lines[1::2]):
        p = head.split()
        R = quat_to_mat(np.array([float(v) for v in p[1:5]]))
        t = np.array([float(v) for v in p[5:8]])
        o = np.array(obs.split(), dtype=float).reshape(-1, 3) if obs.strip() else np.zeros((0, 3))
        imgs[p[9]] = {"R": R, "t": t, "centre": -R.T @ t, "cam": int(p[8]), "obs": o}
    return cams, imgs, pts


def peaks(values, bin_m=0.05, min_share=0.08):
    edges = np.arange(values.min() - bin_m, values.max() + 2 * bin_m, bin_m)
    h = np.histogram(values, edges)[0].astype(float)
    sm = np.convolve(h, [0.25, 0.5, 0.25], mode="same")
    wide = np.convolve(h, np.ones(13) / 13, mode="same")
    found = [(edges[i] + bin_m / 2, sm[i]) for i in range(1, len(sm) - 1)
             if sm[i] >= sm[i - 1] and sm[i] > sm[i + 1] and sm[i] > 2.0 * wide[i] and sm[i] > min_share * sm.max()]
    found.sort(key=lambda p: -p[1])
    kept = []
    for p in found:
        if all(abs(p[0] - q[0]) > 0.3 for q in kept):
            kept.append(p)
    return sorted(kept)


def draw_plot(path, Pw, Cw, objs):
    """Left: from above (entrance at the bottom). Right: from the side (entrance on the left). Metres."""
    from PIL import Image, ImageDraw
    colours = {"gate": (220, 40, 40), "door": (40, 60, 220), "window": (230, 140, 0), "grille": (150, 40, 180), "pillar": (0, 140, 0),
               "stairs": (0, 160, 170), "cabinet": (200, 0, 160), "archway": (0, 0, 0)}
    cell = 0.04
    lo = np.array([Pw[:, 0].min(), Pw[:, 2].min()]) if len(Pw) else np.zeros(2)
    lo = np.maximum(lo, np.array([-8.0, -8.0])) - 0.5
    hi = np.minimum(np.array([Pw[:, 0].max(), Pw[:, 2].max()]), np.array([8.0, 10.0])) + 0.5
    w, h = ((hi - lo) / cell).astype(int)
    top = Image.new("RGB", (w, h), "white")
    d = ImageDraw.Draw(top)
    for q in Pw[(Pw[:, 1] > 0.15) & (Pw[:, 1] < 2.4)]:
        x, y = (q[0] - lo[0]) / cell, h - (q[2] - lo[1]) / cell
        d.point((x, y), fill=(120, 120, 120))
    d.line([((c[0] - lo[0]) / cell, h - (c[2] - lo[1]) / cell) for c in Cw[:, [0, 2]].reshape(-1, 2).tolist() and Cw[:, [0, 2]]], fill=(0, 170, 0), width=2) if False else None
    pts = [((c[0] - lo[0]) / cell, h - (c[1] - lo[1]) / cell) for c in Cw[:, [0, 2]]]
    d.line(pts, fill=(0, 170, 0), width=2)
    for o in objs:
        x, y = (o["pos"][0] - lo[0]) / cell, h - (o["pos"][2] - lo[1]) / cell
        r = max(4, o["w"] / 2 / cell)
        c = colours.get(o["label"], (90, 90, 90))
        d.ellipse([x - r, y - r, x + r, y + r], outline=c, width=3)
        d.text((x + 3, y - 6), o.get("kind") or o["label"], fill=c)
    sw, sh = int((hi[1] - lo[1]) / cell), int(3.5 / cell)
    side = Image.new("RGB", (sw, sh), "white")
    d2 = ImageDraw.Draw(side)
    for q in Pw[np.abs(Pw[:, 0]) < 4]:
        if 0 <= q[1] < 3.5:
            d2.point(((q[2] - lo[1]) / cell, sh - q[1] / cell), fill=(120, 120, 120))
    for c in Cw:
        x, y = (c[2] - lo[1]) / cell, sh - c[1] / cell
        d2.ellipse([x - 3, y - 3, x + 3, y + 3], fill=(0, 170, 0))
    d2.line([(0, sh - 1), (sw, sh - 1)], fill=(255, 0, 0))
    out = Image.new("RGB", (w + sw + 10, max(h, sh)), "white")
    out.paste(top, (0, 0))
    out.paste(side, (w + 10, 0))
    out.save(path)


def find_planes(P, unit, n_planes=30, seed=0):
    """Big flat surfaces in the points (floor, walls, ceiling), by repeated RANSAC: list of (normal, point_on_plane, inlier_count)."""
    rng = np.random.default_rng(seed)
    tol = 0.02 * unit
    left = np.arange(len(P))
    found = []
    for _ in range(n_planes):
        if len(left) < 150:
            break
        Q = P[left]
        best = (0, None, None)
        for _ in range(1500):
            a, b, c = Q[rng.choice(len(Q), 3, replace=False)]
            n = np.cross(b - a, c - a)
            ln = np.linalg.norm(n)
            if ln < 1e-12:
                continue
            n /= ln
            inl = int((np.abs((Q - a) @ n) < tol).sum())
            if inl > best[0]:
                best = (inl, n, a)
        if best[0] < max(80, 0.012 * len(P)):
            break
        m = np.abs((Q - best[2]) @ best[1]) < tol
        pts = Q[m]
        mid = pts.mean(0)
        n = np.linalg.svd(pts - mid)[2][2]
        found.append((n, mid, int(m.sum())))
        left = left[~(np.abs((P[left] - mid) @ n) < tol)]
    return found


def manhattan_up(planes, up_prior):
    """Rooms are boxes: floor, ceiling and walls come in three directions at right angles. Find the turn of that box that fits
    the big planes best; its axis nearest to the phone's average 'up' is the true up. Returns (up, how well it fits 0..1)."""
    N = np.array([p[0] for p in planes])
    w = np.array([p[2] for p in planes], dtype=float)
    a = np.cross(up_prior, [1.0, 0.0, 0.0])
    if np.linalg.norm(a) < 0.1:
        a = np.cross(up_prior, [0.0, 0.0, 1.0])
    a /= np.linalg.norm(a)
    b = np.cross(up_prior, a)

    def frame(ta, tb, yaw):
        u = up_prior + a * math.tan(ta) + b * math.tan(tb)
        u /= np.linalg.norm(u)
        e1 = np.cross(u, a)
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(u, e1)
        c, s_ = math.cos(yaw), math.sin(yaw)
        return u, c * e1 + s_ * e2, -s_ * e1 + c * e2

    def fit(ax):
        d = np.abs(N @ np.stack(ax).T)  # |cos| to each axis
        return float((w * d.max(1) ** 2).sum() / w.sum())

    best = (-1.0, None)
    for ta in np.radians(np.arange(-30, 30.1, 3.0)):
        for tb in np.radians(np.arange(-30, 30.1, 3.0)):
            for yaw in np.radians(np.arange(0, 90, 3.0)):
                ax = frame(ta, tb, yaw)
                sc = fit(ax)
                if sc > best[0]:
                    best = (sc, (ta, tb, yaw))
    ta0, tb0, y0 = best[1]
    for step in (1.5, 0.5, 0.2):
        r = np.radians(np.arange(-3 * step, 3 * step + 1e-6, step))
        cand = best
        for ta in ta0 + r:
            for tb in tb0 + r:
                for yaw in y0 + r:
                    sc = fit(frame(ta, tb, yaw))
                    if sc > cand[0]:
                        cand = (sc, (ta, tb, yaw))
        best = cand
        ta0, tb0, y0 = best[1]
    return frame(*best[1])[0], best[0]


def floor_height(planes, up, centres):
    """The floor: the biggest plane facing up that lies below the phone. Returns its height along `up`, or None."""
    h_cam = centres @ up
    cands = [(cnt, float(mid @ up)) for n, mid, cnt in planes
             if abs(n @ up) > 0.95 and float((h_cam > mid @ up + 0.02).mean()) >= 0.95]  # nearly all cameras are above a floor
    return max(cands)[1] if cands else None


def ceiling_height(planes, up, centres):
    """The ceiling: the biggest plane facing up that lies above nearly all cameras. Height along `up`, or None."""
    h_cam = centres @ up
    cands = [(cnt, float(mid @ up)) for n, mid, cnt in planes
             if abs(n @ up) > 0.95 and float((h_cam < mid @ up - 0.02).mean()) >= 0.95]
    return max(cands)[1] if cands else None


def straighten(up, P, C, unit):
    """Walls stand upright, so seen from the true 'up' they collapse into thin lines. Search tilts of `up` (coarse, then fine)
    and keep the one that makes the top-down picture of the points sharpest."""
    near = np.array([np.min(np.linalg.norm(C - p, axis=1)) for p in P]) < 3.0 * unit
    Q = P[near]
    if len(Q) < 500:
        return 0.0, up
    a = np.cross(up, [1.0, 0.0, 0.0])
    if np.linalg.norm(a) < 0.1:
        a = np.cross(up, [0.0, 0.0, 1.0])
    a /= np.linalg.norm(a)
    b = np.cross(up, a)
    cell = 0.1 * unit

    def score(u):
        u = u / np.linalg.norm(u)
        e1 = np.cross(u, a if abs(u @ a) < 0.9 else b)
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(u, e1)
        x, y = Q @ e1, Q @ e2
        h = np.histogram2d(x, y, bins=[np.arange(x.min(), x.max() + cell, cell), np.arange(y.min(), y.max() + cell, cell)])[0]
        return float((h ** 2).sum()), u

    best = (-1.0, up)
    for step, span, centre in ((2.0, 14.0, (0.0, 0.0)), (0.5, 2.0, None)):
        c0 = centre if centre else best_t
        for ta in np.radians(np.arange(c0[0] - span, c0[0] + span + 1e-6, step)):
            for tb in np.radians(np.arange(c0[1] - span, c0[1] + span + 1e-6, step)):
                sc, u = score(up + a * math.tan(ta) + b * math.tan(tb))
                if sc > best[0]:
                    best, best_t = (sc, u), (math.degrees(ta), math.degrees(tb))
    return best


COLOURS = [("maroon", "#7e2a38"), ("red", "#7e2a38"), ("brown", "#6b3a22"), ("wood", "#8a5a33"), ("orange", "#8a5a33"),
           ("white", "#e6dfc9"), ("cream", "#e6dfc9"), ("beige", "#d9c9a3"), ("grey", "#8c8f94"), ("gray", "#8c8f94"),
           ("blue", "#3c434d"), ("black", "#2a2a2a"), ("green", "#2f5d3a"), ("silver", "#b8bcc2"), ("metal", "#b8bcc2"),
           ("gold", "#c9a24a"), ("yellow", "#d9c27a"), ("pink", "#c98a9a"), ("purple", "#6b4a8a"), ("tan", "#b8956a"), ("teal", "#3a7a7a")]
LIMITS = {"gate": (1.0, 3.6), "door": (0.8, 2.0), "window": (0.6, 2.0), "grille": (0.6, 2.0), "archway": (1.0, 3.0)}


def colour(name):
    t = (name or "").lower()
    if len(t) == 7 and t[0] == "#":
        return t  # already a colour read from the picture
    return next((hx for k, hx in COLOURS if k in t), None)


def build_venue(objs, Cw, height, bearing, name, floor, pillar_colour, wall_pts=None):
    """A venue file (the format hall.ts reads) from the placed objects. Room = the box the wall things span."""
    start = Cw[0, [0, 2]]
    gates = [o for o in objs if o["label"] == "gate"]
    entrance = min(gates, key=lambda o: np.hypot(*(o["pos"][[0, 2]] - start))) if gates else None
    v0 = entrance["pos"][2] if entrance else float(Cw[:5, 2].min())
    side = [o for o in objs if o["label"] in WALL_THINGS and o is not entrance and o["pos"][2] > v0 + 0.8 and abs(o["pos"][2] - v0) < 12]
    others = [o for o in objs if o["label"] in ("stairs", "cabinet", "pillar") and o["pos"][2] > v0 - 0.3]
    if side:
        # the box the confident wall things span (seen in 3+ frames), then snapped to real wall lines in the points
        strong = [o for o in side if o["votes"] >= 3] or side
        u_lo = min(o["pos"][0] for o in strong)
        u_hi = max(o["pos"][0] for o in strong)
        v1 = max(o["pos"][2] for o in strong)
    else:
        # no doors or windows were seen (a decorated hall, say): the room is the box the wall points and the flight path fill
        if wall_pts is None or len(wall_pts) < 500:
            return None
        u_lo, u_hi = (float(x) for x in np.percentile(wall_pts[:, 0], [3, 97]))
        v0, v1 = (float(x) for x in np.percentile(wall_pts[:, 1], [3, 97]))
        u_lo, u_hi = min(u_lo, float(Cw[:, 0].min()) - 0.3), max(u_hi, float(Cw[:, 0].max()) + 0.3)
        v0, v1 = min(v0, float(Cw[:, 2].min()) - 0.3), max(v1, float(Cw[:, 2].max()) + 0.3)
        others = [o for o in others if o["pos"][2] > v0 - 0.3]
        for o in objs:  # whatever was seen inside the hall, with its own footprint, is inside the walls
            if o["label"] == "item" and o["votes"] >= 3 and o.get("kind") not in HANGING and "pts" in o:
                lo_u, hi_u = np.percentile(o["pts"][:, 0], [8, 92])
                lo_v, hi_v = np.percentile(o["pts"][:, 2], [8, 92])
                m = 0.3
                if o.get("kind") == "chairs":
                    lo_u, hi_u = np.percentile(o["pts"][:, 0], [3, 97])
                    lo_v, hi_v = np.percentile(o["pts"][:, 2], [3, 97])
                    m = 1.2
                if "foot" in o:  # a hall reaches past its outermost chairs: leave a side aisle
                    lo_u, hi_u, lo_v, hi_v, m = o["foot"][0], o["foot"][1], o["foot"][2], o["foot"][3], 1.2
                u_lo, u_hi, v1 = min(u_lo, float(lo_u) - m), max(u_hi, float(hi_u) + m), max(v1, float(hi_v) + m)
    for o in others:
        if o["votes"] >= 3:
            u_lo, u_hi, v1 = min(u_lo, o["pos"][0]), max(u_hi, o["pos"][0]), max(v1, o["pos"][2])
    for o in objs:  # furniture that was seen many times stands inside the room: the walls are at least that far out
        if o["label"] == "item" and o["votes"] >= 5 and o.get("kind") not in HANGING:
            u_lo, u_hi, v1 = min(u_lo, o["pos"][0] - 0.3), max(u_hi, o["pos"][0] + 0.3), max(v1, o["pos"][2] + 0.3)
    if entrance:
        u_lo, u_hi = min(u_lo, entrance["pos"][0] - 0.4), max(u_hi, entrance["pos"][0] + 0.4)
    if wall_pts is not None and len(wall_pts) > 500:
        def snap(value, axis, lo, hi, other):
            m = (wall_pts[:, other] > lo) & (wall_pts[:, other] < hi)
            if m.sum() < 200:
                return value
            near = [pk for pk in peaks(wall_pts[m][:, axis]) if abs(pk[0] - value) < 0.8]
            return float(max(near, key=lambda pk: pk[1])[0]) if near else value
        uu = (u_lo - 0.5, u_hi + 0.5)
        vv = (v0 - 0.2, v1 + 0.5)
        v1 = snap(v1, 1, *uu, 0)
        u_lo, u_hi = snap(u_lo, 0, *vv, 1), snap(u_hi, 0, *vv, 1)
    W, L = u_hi - u_lo, v1 - v0
    walls = {"entrance": [], "stage": [], "left": [], "right": []}

    def wall_of(u, v):
        d = {"entrance": abs(v - v0), "stage": abs(v - v1), "left": abs(u - u_lo), "right": abs(u - u_hi)}
        return min(d, key=d.get)

    def along(wall, u, v):  # distance of the centre from the wall's left corner, standing inside facing it
        return {"entrance": u_hi - u, "stage": u - u_lo, "left": v - v0, "right": v1 - v}[wall]

    for o in ([entrance] if entrance else []) + side:
        wall = wall_of(o["pos"][0], o["pos"][2]) if o is not entrance else "entrance"
        length = W if wall in ("entrance", "stage") else L
        lo_w, hi_w = LIMITS[o["label"]]
        width = float(np.clip(o["w"], lo_w, hi_w))
        c = along(wall, o["pos"][0], o["pos"][2])
        start_at = float(np.clip(c - width / 2, 0, max(0, length - width)))
        item = {"fromLeft": round(start_at, 2), "width": round(min(width, length), 2)}
        col = colour(o.get("colour"))
        if o["label"] in ("gate", "door", "archway"):
            item.update(type="door", name=o["label"].capitalize(), height=min(2.3, height - 0.3),
                        style="gate" if o["label"] == "gate" else "closed")
        else:
            grille = o["label"] == "grille"
            item.update(type="window", name=o["label"].capitalize(), height=1.9 if grille else 1.1, sill=0.45 if grille else 1.1,
                        style="grille" if grille else None)
        if col:
            item["color"] = col
        item = {k: v for k, v in item.items() if v is not None}
        # no overlaps on a wall: skip what would sit on top of something already placed
        if any(start_at < w["fromLeft"] + w["width"] - 1e-6 and w["fromLeft"] < start_at + item["width"] - 1e-6 for w in walls[wall]):
            continue
        walls[wall].append(item)

    pillars = [{"x": round(float(np.clip(o["pos"][0] - u_lo, 0.2, W - 0.2)), 2), "y": round(float(np.clip(o["pos"][2] - v0, 0.2, L - 0.2)), 2),
                "size": 0.3} for o in others if o["label"] == "pillar"]
    fixtures = []
    for o in others:
        if o["label"] not in ("stairs", "cabinet"):
            continue
        wall = wall_of(o["pos"][0], o["pos"][2])
        alng = float(np.clip(o["w"], 1.0, 3.0)) if o["label"] == "cabinet" else 1.05
        into = 0.45 if o["label"] == "cabinet" else 1.55
        hh = 0.85 if o["label"] == "cabinet" else min(2.4, height - 0.4)
        c = along(wall, o["pos"][0], o["pos"][2])
        u_plan, v_plan = o["pos"][0] - u_lo, o["pos"][2] - v0
        if wall in ("left", "right"):
            wx, dy = into, alng
            x = 0.0 if wall == "left" else W - wx
            y = v_plan - dy / 2
        else:
            wx, dy = alng, into
            y = 0.0 if wall == "entrance" else L - dy
            x = u_plan - wx / 2
        x, y = float(np.clip(x, 0, max(0, W - wx))), float(np.clip(y, 0, max(0, L - dy)))
        fixtures.append({"type": o["label"], "x": round(x, 2), "y": round(y, 2), "width": round(wx, 2), "depth": round(dy, 2),
                         "height": round(hh, 2), "wall": wall})
    # ---- furniture and features: footprint and height from the 3D points seen inside their boxes
    items = [o for o in objs if o["label"] == "item" and o.get("kind") in TYPICAL]
    items.sort(key=lambda o: -o["votes"])
    for o in items[:40]:
        kind = o["kind"]
        P3 = o["pts"]
        big, small = max(TYPICAL[kind][:2]), min(TYPICAL[kind][:2])
        lo_u, hi_u = np.percentile(P3[:, 0], [8, 92])
        lo_v, hi_v = np.percentile(P3[:, 2], [8, 92])
        if kind == "chairs":
            lo_u, hi_u = np.percentile(P3[:, 0], [3, 97])
            lo_v, hi_v = np.percentile(P3[:, 2], [3, 97])
        if "foot" in o:  # a block of chairs: where the chairs were seen, plus half a chair each side
            lo_u, hi_u, lo_v, hi_v = o["foot"][0] - 0.3, o["foot"][1] + 0.3, o["foot"][2] - 0.3, o["foot"][3] + 0.3
        eu, ev = hi_u - lo_u, hi_v - lo_v
        tu, tv = (big, small) if eu >= ev else (small, big)
        cap = 30.0 if ("foot" in o or kind == "chairs") else 3.0 * big
        width = float(np.clip(max(eu, 0.9 * tu), 0.7 * small, cap))
        depth = float(np.clip(max(ev, 0.9 * tv), 0.7 * small, cap))
        if "foot" in o or kind == "chairs":
            width, depth = float(max(eu, 0.5)), float(max(ev, 0.5))
        cu, cv = (lo_u + hi_u) / 2, (lo_v + hi_v) / 2
        if not (u_lo - 0.3 < cu < u_hi + 0.3 and v0 - 0.3 < cv < v1 + 0.3):
            continue  # seen through a window, not in the room
        hs = P3[:, 1]
        hang = kind in HANGING
        if hang:
            elev = float(np.clip(np.percentile(hs, 8), 0.3, height - 0.3))
            top = float(np.percentile(hs, 92))
            hgt = float(np.clip(top - elev, 0.1, TYPICAL[kind][2] * 2.2))
        else:
            elev = 0.0
            hgt = float(np.clip(np.percentile(hs, 92), TYPICAL[kind][2] * 0.6, min(height - 0.2, TYPICAL[kind][2] * 1.6)))
        hgt = 0.03 if kind == "rug" else float(min(hgt, height))
        x = float(np.clip(cu - width / 2 - u_lo, 0, max(0, W - width)))
        y = float(np.clip(cv - depth / 2 - v0, 0, max(0, L - depth)))
        edge = {"entrance": y, "stage": L - (y + depth), "left": x, "right": W - (x + width)}
        item = {"type": "item", "kind": "chair" if kind == "chairs" else kind, "x": round(x, 2), "y": round(y, 2), "width": round(width, 2), "depth": round(depth, 2),
                "height": round(hgt, 2), "wall": min(edge, key=edge.get)}
        if o.get("name"):
            item["name"] = str(o["name"])[:40]
        if elev > 0.05:
            item["elev"] = round(elev, 2)
        col = colour(o.get("colour"))
        if col:
            item["color"] = col
        cx, cy = item["x"] + item["width"] / 2, item["y"] + item["depth"] / 2
        if any(f.get("kind") == kind and np.hypot(cx - (f["x"] + f["width"] / 2), cy - (f["y"] + f["depth"] / 2))
               < 0.5 * max(f["width"], f["depth"], item["width"], item["depth"]) for f in fixtures):
            continue  # the same piece seen as two clusters
        fixtures.append(item)

    venue = {"name": name, "size": {"width": round(float(W), 2), "length": round(float(L), 2), "height": height},
             "walls": {k: v for k, v in walls.items()}, "pillars": pillars, "fixtures": fixtures}
    if bearing is not None:
        venue["bearing"] = bearing
    if floor:
        venue["floor"] = floor
    if pillar_colour:
        venue["pillarColor"] = pillar_colour
    return venue


def fail(msg):
    """The scan cannot be trusted: say so and stop with code 3, so the caller can retry the camera step."""
    print("SCAN NOT TRUSTWORTHY: " + msg)
    sys.exit(3)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model-txt", required=True)
    ap.add_argument("--detections", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--plot")
    ap.add_argument("--known", action="append", default=[], help="label=width_in_metres, e.g. gate=2.8")
    ap.add_argument("--name", default="Scanned space")
    ap.add_argument("--depth-scale", help="scale.json from ai/metric_scale.py, as one more vote")
    ap.add_argument("--height", type=float, default=None, help="ceiling height in metres (default: estimated from the points)")
    ap.add_argument("--drone", action="store_true", help="the camera did not stay at eye height: do not use the camera-height guess for the scale")
    ap.add_argument("--bearing", type=float)
    ap.add_argument("--floor")
    ap.add_argument("--pillar-colour")
    a = ap.parse_args()
    camera_height = float(os.environ.get("CAMERA_HEIGHT") or 1.5)

    cams, imgs, pts = read_model(a.model_txt)
    names = sorted(imgs)
    centres = np.array([imgs[n]["centre"] for n in names])
    ups = np.array([-imgs[n]["R"][1] for n in names])
    fwds = np.array([imgs[n]["R"][2] for n in names])
    ids = np.array(sorted(pts))
    P = np.array([pts[i] for i in ids])
    index = {int(i): k for k, i in enumerate(ids)}
    unit = np.median(np.linalg.norm(P - np.median(P, 0), axis=1))

    # upright, floor at 0, metres (guessed scale), looking direction at the start = "inwards"
    prior = ups.mean(0) / np.linalg.norm(ups.mean(0))
    near_pts = np.array([np.min(np.linalg.norm(centres - p, axis=1)) for p in P]) < 3.0 * unit
    planes = find_planes(P[near_pts], unit)
    up, fitq = manhattan_up(planes, prior)
    if up @ prior < 0:
        up = -up
    print(f"'up': {math.degrees(math.acos(min(1.0, up @ prior))):.1f} deg from the phone's average up; "
          f"{len(planes)} flat surfaces found, box fit {fitq:.2f}")
    fl = floor_height(planes, up, centres)
    if fl is None:
        fail("no floor found: the camera model is not trustworthy (no flat surface below nearly all cameras)")
    if fitq < 0.85:
        fail(f"walls, floor and ceiling do not form a box (fit {fitq:.2f}): the camera model is probably distorted")
    floor = fl
    ceil_raw = ceiling_height(planes, up, centres)
    n0 = max(10, len(centres) // 8)
    held = np.median(centres[:n0] @ up - floor)
    scale = camera_height / held if held > 1e-6 else 1.0
    f0 = fwds[:n0].mean(0)
    f0 = f0 - up * (f0 @ up)
    f0 /= np.linalg.norm(f0)
    right = np.cross(f0, up)
    A = np.stack([right, up, f0])  # rows: u (to the right), height, v (inwards)

    def world(x):
        y = x @ A.T
        y[..., 1] -= floor
        return y * scale

    Pw, Cw = world(P), world(centres)

    # which way do the walls run? turn the axes (within 45 deg) until the wall points line up in spikes
    near = np.array([np.min(np.hypot(Cw[:, 0] - p[0], Cw[:, 2] - p[2])) for p in Pw])
    wall = (Pw[:, 1] > 0.3) & (Pw[:, 1] < 2.2) & (near < 3.5)
    W = Pw[wall][:, [0, 2]]

    def sharp(theta):
        c, s = math.cos(theta), math.sin(theta)
        t = 0.0
        for q in (W[:, 0] * c + W[:, 1] * s, -W[:, 0] * s + W[:, 1] * c):
            t += float((np.histogram(q, np.arange(q.min(), q.max() + 0.05, 0.05))[0].astype(float) ** 2).sum())
        return t

    ths = np.radians(np.arange(-45, 45, 1.0))
    theta = float(ths[int(np.argmax([sharp(t) for t in ths]))])
    c, s = math.cos(theta), math.sin(theta)
    Rz = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])  # turns (u, y, v) so that walls are axis-aligned
    Pw, Cw = Pw @ Rz.T, Cw @ Rz.T
    print(f"scale guess x{scale:.3f} (camera {camera_height} m high), walls turned {math.degrees(theta):.0f} deg from the first view")

    # ---- objects: the 3D points inside each box
    det = json.load(open(a.detections))["frames"]
    hits = []
    for fr in det:
        im = imgs.get(fr["image"])
        if im is None:
            continue
        w, h, prm = cams[im["cam"]]
        fx = prm[0]
        ob = im["obs"]
        ok = ob[:, 2] >= 0
        xy, pid = ob[ok][:, :2], ob[ok][:, 2].astype(int)
        for o in fr["objects"]:
            x1, y1, x2, y2 = o["box"]
            m = (xy[:, 0] > x1 * w) & (xy[:, 0] < x2 * w) & (xy[:, 1] > y1 * h) & (xy[:, 1] < y2 * h)
            k = [index[i] for i in pid[m] if i in index]
            if o.get("kind") in ("rug", "chandelier", "chairs"):
                # a rug lies on the floor and a chandelier hangs from the ceiling, where a plain surface has almost no tracked
                # points: cast the box out of the camera and see where it meets the floor or the ceiling
                R_cam = im["R"]
                cwv = Cw[names.index(fr["image"])]
                if o["kind"] == "chairs":
                    # the white covers hold no tracked points: the foot of the block meets the floor, its far top edge is at chair-back height
                    gx = np.tile(np.linspace(x1, x2, 6), 2)
                    gy = np.repeat([y2, y1], 6)
                    plane_v = np.repeat([0.0, 0.9], 6)
                else:
                    gx, gy = np.meshgrid(np.linspace(x1, x2, 7), np.linspace(y1, y2, 7)) if o["kind"] == "rug" else \
                        np.meshgrid(np.linspace(x1 + (x2 - x1) * 0.3, x2 - (x2 - x1) * 0.3, 3), np.array([y1]))
                    plane_v = None
                d_cam = np.stack([(gx.ravel() * w - prm[1]) / prm[0], (gy.ravel() * h - prm[2]) / prm[0], np.ones(gx.size)], 1)
                d_w = ((d_cam @ R_cam) @ A.T) @ Rz.T  # COLMAP camera -> COLMAP world -> upright -> wall-aligned
                plane = plane_v if plane_v is not None else (0.0 if o["kind"] == "rug" else (a.height or 3.0))
                with np.errstate(divide="ignore", invalid="ignore"):
                    tt = (plane - cwv[1]) / d_w[:, 1]
                good = (tt > 0.1) & (tt < 40)
                if good.sum() < 3:
                    continue
                q = cwv + d_w[good] * tt[good, None]
                if o["kind"] == "chandelier":
                    q = np.vstack([q + [0, -dy, 0] for dy in (0.05, 0.35, 0.7)])
                d = float(np.median(np.linalg.norm(q - cwv, axis=1)))
                if o["kind"] == "rug" and (d > 8 or (x2 - x1) * (y2 - y1) > 0.4):
                    continue  # that is the whole floor, not a rug
                hits.append({"label": o["label"], "pos": np.median(q, 0), "w": (x2 - x1) * w * d / fx, "h": (y2 - y1) * h * d / fx,
                             "colour": o.get("colour"), "style": o.get("style"), "n": len(q), "image": fr["image"],
                             "kind": o.get("kind"), "name": o.get("name"), "pts": q, "low": float(q[:, 1].min()), "high": float(q[:, 1].max())})
                continue
            if len(k) < 6:
                continue
            q = Pw[k]
            depth = (q - Cw[names.index(fr["image"])]) @ np.array([0.0, 0.0, 1.0])
            dist = np.linalg.norm(q - Cw[names.index(fr["image"])], axis=1)
            keep = dist <= np.median(dist) * 1.05  # the nearer half: what is in front, not what is seen through a gate
            if o.get("kind") == "chairs":
                keep = (q[:, 1] > 0.2) & (q[:, 1] < 1.5) & (dist <= np.median(dist) * 1.4)  # seats and backs, not the stage behind
                if keep.sum() < 6:
                    continue
            q, dd = q[keep], dist[keep]
            d = float(np.median(dd))
            hits.append({"label": o["label"], "pos": np.median(q, 0), "w": (x2 - x1) * w * d / fx, "h": (y2 - y1) * h * d / fx,
                         "colour": o.get("colour"), "style": o.get("style"), "n": len(q), "image": fr["image"],
                         "kind": o.get("kind"), "name": o.get("name"), "pts": q,
                         "low": float(np.percentile(q[:, 1], 5)), "high": float(np.percentile(q[:, 1], 95))})
    import collections
    seen = collections.Counter((h.get("kind") or h["label"]) for h in hits)
    print(f"{len(hits)} boxes lifted to 3D:", ", ".join(f"{k} {n}" for k, n in seen.most_common()))

    # rows of chairs are one thing, not a hundred: join the chair sightings that lie within a metre of each other into blocks
    chair_w = [h["w"] for h in hits if h.get("kind") == "chair"]
    group_by_hits = not any(h.get("kind") == "chairs" for h in hits)
    chair_hits = [h for h in hits if h.get("kind") == "chair"] if group_by_hits else []
    if group_by_hits:
        hits = [h for h in hits if h.get("kind") != "chair"]
    chair_blocks = []
    todo = list(range(len(chair_hits)))
    while todo:
        grp = [todo.pop(0)]
        k = 0
        while k < len(grp):
            near = [j for j in todo if np.hypot(*(chair_hits[grp[k]]["pos"] - chair_hits[j]["pos"])[[0, 2]]) < 1.1]
            grp += near
            todo = [j for j in todo if j not in near]
            k += 1
        if len(grp) >= 3:
            chair_blocks.append([chair_hits[j] for j in grp])

    def same(h1, h2):
        r = 0.55 if h1["label"] == "pillar" else RADIUS.get(h1.get("kind"), 0.9)
        return h1["label"] == h2["label"] and h1.get("kind") == h2.get("kind") and np.hypot(*(h1["pos"] - h2["pos"])[[0, 2]]) < r

    clusters = []
    for h in hits:
        for cl in clusters:
            if same(h, cl[0]):
                cl.append(h)
                break
        else:
            clusters.append([h])
    merged = True
    while merged:  # clusters can grow towards each other: join the ones that now overlap
        merged = False
        for i in range(len(clusters)):
            for j in range(i + 1, len(clusters)):
                a1 = {"label": clusters[i][0]["label"], "pos": np.mean([h["pos"] for h in clusters[i]], 0)}
                a2 = {"label": clusters[j][0]["label"], "pos": np.mean([h["pos"] for h in clusters[j]], 0)}
                if same(a1, a2):
                    clusters[i] += clusters.pop(j)
                    merged = True
                    break
            if merged:
                break
    objs = []
    for cl in clusters:
        if len(cl) < 2:
            continue
        objs.append({"label": cl[0]["label"], "pos": np.mean([h["pos"] for h in cl], 0), "w": float(np.median([h["w"] for h in cl])),
                     "h": float(np.median([h["h"] for h in cl])), "votes": len(cl),
                     "colour": next((h["colour"] for h in cl if h["colour"]), None),
                     "kind": cl[0].get("kind"), "name": next((h["name"] for h in cl if h.get("name")), None),
                     "pts": np.vstack([h["pts"] for h in cl])})
    for blk in chair_blocks:
        us = np.array([h["pos"][0] for h in blk])
        vs = np.array([h["pos"][2] for h in blk])
        objs.append({"label": "item", "kind": "chair", "pos": np.mean([h["pos"] for h in blk], 0), "w": float(np.median([h["w"] for h in blk])),
                     "h": 0.9, "votes": len(blk), "colour": next((h["colour"] for h in blk if h["colour"]), None), "name": "chairs",
                     "pts": np.vstack([h["pts"] for h in blk]), "foot": np.array([us.min(), us.max(), vs.min(), vs.max()])})
    for o in objs:
        print(f"  {(o.get('kind') or o['label']):9s} at u {o['pos'][0]:6.2f} v {o['pos'][2]:6.2f} h {o['pos'][1]:4.2f}  about {o['w']:.2f} wide  ({o['votes']} frames)")

    # ---- real scale from known widths
    k_scale = []
    for item in a.known:
        label, v = item.split("=")
        ws = [o["w"] for o in objs if o["label"] == label.strip()]
        if ws:
            k_scale.append(float(v) / max(ws))
    sources = {}
    if k_scale:
        r = float(np.median(k_scale))
        sources["given by the manager"] = r
        print(f"scale corrected by {r:.2f} from known widths {a.known}")
    else:
        # no real length given: let independent guesses vote. Each is a ratio to the camera-height scale used so far.
        if not a.drone:
            sources["camera held 1.5 m high"] = 1.0
        else:
            if len(chair_w) >= 3:
                sources["chairs are 0.5 m wide"] = 0.5 / float(np.median(chair_w))
        doors = [o["h"] for o in objs if o["label"] == "door" and o["votes"] >= 3]
        if doors:
            sources["doors are 2.1 m high"] = 2.1 / float(np.median(doors))
        if a.depth_scale:
            sources["metric depth model"] = json.load(open(a.depth_scale))["metres_per_unit"] / scale
        vals = np.array(list(sources.values()))
        if a.drone and not len(vals):
            print("WARNING: a drone video has no camera height to go by, and no single chair or door of known size was seen. "
                  "The size is only a guess: say one real length (--known label=metres) or give it in the voice brief.")
            r = 1.0
        elif len(vals) == 1 and a.drone:
            r = float(vals[0])
        elif len(vals) >= 3:
            r = float(np.median(vals))
        elif len(vals) == 2 and max(vals) / min(vals) < 1.6:
            r = float(np.exp(np.log(vals).mean()))
        else:
            r = 1.0
        print("scale guesses, as a factor on the camera-height scale: " + ", ".join(f"{k} x{v:.2f}" for k, v in sources.items()) + f" -> using x{r:.2f}")
        if "doors are 2.1 m high" in sources and not 0.6 < sources["doors are 2.1 m high"] < 1.6:
            fail("the camera-height scale and the door-height scale disagree by more than 1.6 times")
    if r != 1.0:
        scale *= r
        Pw, Cw = Pw * r, Cw * r
        for o in objs:
            o["pts"] = o["pts"] * r
            o["pos"] = o["pos"] * r
            o["w"] *= r
            o["h"] *= r
            if "foot" in o:
                o["foot"] = o["foot"] * r

    if a.plot:
        draw_plot(a.plot, Pw, Cw, objs)
    room = json.load(open(a.detections)).get("room", {})
    floor = a.floor or ("checker" if "check" in str(room.get("floor", "")).lower() else None)
    ceil_m = (ceil_raw - floor) * scale if ceil_raw is not None else None
    print("ceiling plane:", "none found" if ceil_m is None else f"{ceil_m:.1f} m", f"| cameras up to {float(Cw[:, 1].max()):.1f} m, points up to {float(np.percentile(Pw[:, 1], 99)):.1f} m")
    if ceil_m is not None and 2.4 <= ceil_m <= 10 and not a.height:
        a.height = round(float(ceil_m), 1)
        print(f"ceiling plane found {a.height} m above the floor")
    if a.drone and not a.height:
        a.height = 4.5
        print("no ceiling plane was reconstructed (a drone flying down the middle sees little of it): using a typical hall height of 4.5 m")
    ceiling = a.height or round(float(np.clip(max(np.percentile(Pw[:, 1], 97), float(Cw[:, 1].max()) + 0.4), 2.4, 8.0)), 1)
    print(f"ceiling height {ceiling} m" + ("" if a.height else " (estimated from the points)"))
    venue = build_venue(objs, Cw, ceiling, a.bearing, a.name, floor, a.pillar_colour or colour(room.get("pillar_colour")),
                         Pw[wall][:, [0, 2]])
    if venue:
        json.dump(venue, open(a.out, "w"), indent=1)
        print(f"venue file: {venue['size']['width']} x {venue['size']['length']} m, "
              f"{sum(len(v) for v in venue['walls'].values())} openings, {len(venue['pillars'])} pillars, {len(venue['fixtures'])} fixtures -> {a.out}")
    else:
        print("Could not build a room: too few walls found.")
    json.dump({"scale": scale, "objects": [{**{k: v for k, v in o.items() if k not in ("pts", "foot")}, "pos": [float(v) for v in o["pos"]]} for o in objs]},
              open(a.out + ".objects.json", "w"), indent=1)
    np.save(a.out + ".walls.npy", Pw[((Pw[:, 1] > 0.3) & (Pw[:, 1] < 2.2))][:, [0, 2]])
    np.save(a.out + ".path.npy", Cw[:, [0, 2]])


if __name__ == "__main__":
    main()
