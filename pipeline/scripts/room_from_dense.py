"""Any indoor room: MapAnything dense cloud -> measured venue (floor, walls, ceiling, furniture boxes) + coloured detail layer.

python room_from_dense.py dense.npz out.venue.json [--name Room] [--known-height 2.8] [--known-width 4.0] [--known-length 6.0]

No assumption that the phone was upright or that the room has an aisle/stage:
 1. a normal for every pixel from the neighbouring 3D points
 2. Manhattan frame: the three perpendicular directions walls, floor and ceiling share (found from the normals)
 3. which of the three is "up": the one the camera looks along least (people film sideways), sign from where the clutter and cameras are
 4. floor and ceiling = the lowest / highest big flat horizontal surfaces; walls = outermost big flat vertical surfaces on each axis
 5. what is left inside the room is grouped into furniture boxes
Plan coords: x from the left wall, y from the entrance wall (where the camera started, the room z axis runs away from it).
"""
import argparse
import json
import numpy as np
from scipy import ndimage as ndi

rng = np.random.default_rng(3)


def load(path):
    d = np.load(path)
    P, M, I, pose, C = d["pts3d"], d["mask"], d["img"], d["pose"], d["conf"].astype(np.float32)
    cams = pose[:, :3, 3]
    V, H, W, _ = P.shape
    # per-pixel normals from the points on either side (central differences), pointing towards the camera
    dx = P[:, 1:-1, 2:] - P[:, 1:-1, :-2]
    dy = P[:, 2:, 1:-1] - P[:, :-2, 1:-1]
    n = np.cross(dx, dy)
    ln = np.linalg.norm(n, axis=-1, keepdims=True)
    n = n / np.maximum(ln, 1e-9)
    inner = P[:, 1:-1, 1:-1]
    to_cam = cams[:, None, None, :] - inner
    n = np.where((n * to_cam).sum(-1, keepdims=True) < 0, -n, n)
    depth = np.linalg.norm(to_cam, axis=-1)
    smooth = (np.linalg.norm(dx, axis=-1) < 0.04 * depth) & (np.linalg.norm(dy, axis=-1) < 0.04 * depth)   # no depth jumps
    cut = np.percentile(C[M], 10) if M.any() else 0
    ok = M[:, 1:-1, 1:-1] & (C[:, 1:-1, 1:-1] >= cut) & (depth < 40)
    pts, nrm, col, view, good = [], [], [], [], []
    for i in range(V):
        k = ok[i]
        pts.append(inner[i][k]); nrm.append(n[i][k]); col.append(I[i][1:-1, 1:-1][k]); view.append(np.full(k.sum(), i)); good.append(smooth[i][k])
    return (np.concatenate(pts), np.concatenate(nrm), np.concatenate(col), np.concatenate(view), np.concatenate(good), pose)


def refine_axis(nv):
    w, v = np.linalg.eigh(nv.T @ nv)
    return v[:, -1]


def ransac_axis(n, allowed=None, iters=600, tol_deg=9):
    cs = np.cos(np.radians(tol_deg))
    sub = n[rng.choice(len(n), min(len(n), 60000), replace=False)]
    best, bc = None, -1
    for _ in range(iters):
        a = sub[rng.integers(len(sub))]
        if allowed is not None:                      # must be perpendicular to the axes already found
            for u in allowed:
                a = a - (a @ u) * u
            l = np.linalg.norm(a)
            if l < 0.2:
                continue
            a = a / l
        c = (np.abs(sub @ a) > cs).sum()
        if c > bc:
            best, bc = a, c
    inl = n[np.abs(n @ best) > cs]
    a = refine_axis(inl)
    if allowed is not None:
        for u in allowed:
            a = a - (a @ u) * u
        a /= np.linalg.norm(a)
    return a, float(bc) / len(sub)


def manhattan(n):
    a1, f1 = ransac_axis(n)
    perp = n[np.abs(n @ a1) < 0.2]
    a2, f2 = ransac_axis(perp, allowed=[a1])
    a3 = np.cross(a1, a2)
    return np.stack([a1, a2, a3]), (f1, f2)


def peaks(h, edges, minfrac, minsep=0.25):
    cnt, _ = np.histogram(h, bins=edges)
    sm = np.convolve(cnt, np.ones(3) / 3, "same")
    thr = minfrac * len(h)
    pk = [i for i in range(1, len(sm) - 1) if sm[i] >= thr and sm[i] >= sm[max(0, i - 3):i + 4].max()]
    ctr = 0.5 * (edges[:-1] + edges[1:])
    out = []
    for i in pk:
        if out and ctr[i] - out[-1][0] < minsep:
            if sm[i] > out[-1][1]:
                out[-1] = (ctr[i], sm[i])
        else:
            out.append((ctr[i], sm[i]))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dense"); ap.add_argument("out")
    ap.add_argument("--name", default="Scanned room")
    ap.add_argument("--known-height", type=float, default=None, help="real ceiling height in metres (makes the size exact)")
    ap.add_argument("--known-width", type=float, default=None, help="real length of the SHORTER room side in metres")
    ap.add_argument("--known-length", type=float, default=None, help="real length of the LONGER room side in metres")
    ap.add_argument("--voxel", type=float, default=0.03)
    ap.add_argument("--no-splat", action="store_true")
    ap.add_argument("--debug-png", default=None, help="write a picture of the levelled cloud with the fitted room drawn on it")
    a = ap.parse_args()

    pts, nrm, col, view, smooth, pose = load(a.dense)
    cams = pose[:, :3, 3]
    print("points %d (smooth surface pixels %.0f%%)" % (len(pts), 100 * smooth.mean()))

    # ---- 1-2 perpendicular directions of the room
    ns = nrm[smooth]
    axes, fr = manhattan(ns)
    print("room directions found: %.0f%% / %.0f%% of surface normals along the first two" % (100 * fr[0], 100 * fr[1]))

    # ---- 3 which one is up
    fwd = pose[:, :3, 2]
    look = np.abs(fwd @ axes.T).mean(0)          # how much the camera looks along each axis (people look sideways, not up/down)
    k = int(np.argmin(look))
    up = axes[k]
    hz = [axes[i] for i in range(3) if i != k]
    down = -pose[:, :3, 1].mean(0)               # OpenCV y is down: camera "up" on average
    sign_cam = float(down @ up)
    c0 = pts.mean(0)
    hh = (pts - c0) @ up
    hn = np.abs(nrm @ up) > 0.9
    lo, hi = np.percentile(hh[hn], [10, 90]) if hn.sum() > 1000 else (-1, 1)
    # clutter lives near the floor: more flat horizontal surface mass in the lowest quarter than the highest quarter
    mass_lo = (hh[hn] < lo + 0.5 * (hi - lo) * 0.5).sum(); mass_hi = (hh[hn] > hi - 0.5 * (hi - lo) * 0.5).sum()
    sign_clutter = 1.0 if mass_lo >= mass_hi else -1.0
    sign = np.sign(sign_cam) if abs(sign_cam) > 0.35 else sign_clutter
    if sign < 0:
        up = -up
    print("camera look-along per axis %s -> up axis %d (camera says %+.2f, clutter says %+.0f)" % (look.round(2), k, sign_cam * (1 if sign > 0 else -1) if False else sign_cam, sign_clutter))
    # right-handed frame x (across), y up, z (along)
    x_ax, z_ax = hz[0], hz[1]
    if np.dot(np.cross(x_ax, up), z_ax) < 0:
        x_ax = -x_ax
    # z points away from where the camera started
    fly = (cams[-1] - cams[0])
    if (fly @ z_ax) < 0 and abs(fly @ z_ax) >= abs(fly @ x_ax):
        z_ax = -z_ax; x_ax = -x_ax
    elif abs(fly @ x_ax) > abs(fly @ z_ax):          # flew mostly along the other wall direction: swap so z is the flight axis
        x_ax, z_ax = z_ax, x_ax
        if np.dot(np.cross(x_ax, up), z_ax) < 0:
            x_ax = -x_ax
        if (fly @ z_ax) < 0:
            z_ax = -z_ax; x_ax = -x_ax
    R = np.stack([x_ax, up, z_ax])
    q = (pts - c0) @ R.T
    qn = nrm @ R.T
    qc = (cams - c0) @ R.T

    # ---- 4 floor, ceiling
    flat_up = np.abs(qn[:, 1]) > 0.9
    h = q[:, 1]
    edges = np.arange(np.percentile(h, 0.5) - 0.1, np.percentile(h, 99.5) + 0.1, 0.05)
    pk = peaks(h[flat_up], edges, 0.02)
    print("horizontal surface levels (m): %s" % [round(float(p[0]), 2) for p in pk])
    cam_lo, cam_hi = qc[:, 1].min(), qc[:, 1].max()
    below = [p for p in pk if p[0] < cam_lo - 0.4]
    above = [p for p in pk if p[0] > cam_hi + 0.3]
    floor_h = below[0][0] if below else float(np.percentile(h, 1))
    ceil_h = above[-1][0] if above else float(np.percentile(h, 99.5))
    if not below: print("WARNING: no flat floor seen below the camera, using the lowest points")
    if not above: print("WARNING: no flat ceiling seen, using the highest points")
    q[:, 1] -= floor_h; qc[:, 1] -= floor_h
    ceil_h -= floor_h
    print("floor level found, ceiling %.2f m above it (model units), camera height %.2f..%.2f" % (ceil_h, qc[:, 1].min(), qc[:, 1].max()))

    # ---- walls: outermost big flat vertical surfaces on each horizontal axis
    wall_sel = (q[:, 1] > 0.3) & (q[:, 1] < ceil_h - 0.3)
    ext = []
    for ax, nm in ((0, "x"), (2, "z")):
        m = wall_sel & (np.abs(qn[:, ax]) > 0.9)
        s = q[m, ax]
        lo_c, hi_c = float(min(qc[:, ax].min(), np.percentile(q[wall_sel, ax], 1))), float(max(qc[:, ax].max(), np.percentile(q[wall_sel, ax], 99)))
        edg = np.arange(np.percentile(s, 0.2) - 0.1, np.percentile(s, 99.8) + 0.1, 0.05)
        pks = peaks(s, edg, 0.015, 0.3)
        lows = [p[0] for p in pks if p[0] <= qc[:, ax].min() - 0.2]
        highs = [p[0] for p in pks if p[0] >= qc[:, ax].max() + 0.2]
        e0 = lows[0] if lows else lo_c
        e1 = highs[-1] if highs else hi_c
        ext.append((e0, e1))
        print("%s axis: walls at %.2f and %.2f (%s)  -> %.2f m" % (nm, e0, e1, "both found" if lows and highs else "an edge is a guess (no wall seen)", e1 - e0))
    (x0, x1), (z0, z1) = ext
    if not above:
        # plain ceilings are rarely reconstructed as a flat surface: the wall tops tell where it is
        near_wall = (np.minimum(np.abs(q[:, 0] - x0), np.abs(q[:, 0] - x1)) < 0.4) | (np.minimum(np.abs(q[:, 2] - z0), np.abs(q[:, 2] - z1)) < 0.4)
        wp = q[near_wall & (np.abs(qn[:, 1]) < 0.3) & (q[:, 1] > 1.0)]
        if len(wp) > 2000:
            ceil_h = float(np.percentile(wp[:, 1], 97))
            print("ceiling taken from where the walls end: %.2f m" % ceil_h)
    W_, L_, H_ = x1 - x0, z1 - z0, ceil_h

    if a.debug_png:
        from PIL import Image, ImageDraw
        sel = rng.choice(len(q), min(len(q), 500000), replace=False)
        def view(ax_a, ax_b, lims, size=(700, 520), lines=()):
            (a0, a1), (b0, b1) = lims
            sc = min((size[0] - 20) / (a1 - a0), (size[1] - 20) / (b1 - b0))
            im = np.full((size[1], size[0], 3), 255, np.uint8)
            u = ((q[sel, ax_a] - a0) * sc + 10).astype(int); v = size[1] - 1 - ((q[sel, ax_b] - b0) * sc + 10).astype(int)
            ok = (u >= 0) & (u < size[0]) & (v >= 0) & (v < size[1]); im[v[ok], u[ok]] = col[sel][ok]
            img = Image.fromarray(im); d = ImageDraw.Draw(img)
            for (xa, ya, xb, yb, c) in lines:
                d.line([((xa - a0) * sc + 10, size[1] - 1 - ((ya - b0) * sc + 10)), ((xb - a0) * sc + 10, size[1] - 1 - ((yb - b0) * sc + 10))], fill=c, width=2)
            for p_ in qc:
                d.ellipse([(p_[ax_a] - a0) * sc + 7, size[1] - 1 - ((p_[ax_b] - b0) * sc + 10) - 3, (p_[ax_a] - a0) * sc + 13, size[1] - 1 - ((p_[ax_b] - b0) * sc + 10) + 3], fill=(255, 0, 0))
            return img
        gx = (min(x0, qc[:, 0].min()) - 1, max(x1, qc[:, 0].max()) + 1); gz = (min(z0, qc[:, 2].min()) - 1, max(z1, qc[:, 2].max()) + 1)
        top = view(0, 2, (gx, gz), lines=[(x0, z0, x1, z0, (0, 160, 0)), (x1, z0, x1, z1, (0, 160, 0)), (x1, z1, x0, z1, (0, 160, 0)), (x0, z1, x0, z0, (0, 160, 0))])
        side = view(2, 1, (gz, (-0.5, ceil_h + 0.5)), lines=[(gz[0], 0, gz[1], 0, (0, 160, 0)), (gz[0], ceil_h, gz[1], ceil_h, (0, 160, 0))])
        front = view(0, 1, (gx, (-0.5, ceil_h + 0.5)), lines=[(gx[0], 0, gx[1], 0, (0, 160, 0)), (gx[0], ceil_h, gx[1], ceil_h, (0, 160, 0))])
        sheet = Image.new("RGB", (2100, 520), "white")
        for i, t in enumerate((top, side, front)): sheet.paste(t, (i * 700, 0))
        sheet.save(a.debug_png); print("debug picture ->", a.debug_png)

    # ---- scale from one real length
    s = 1.0; why = "as the model gave it"
    if a.known_height: s = a.known_height / H_; why = "real ceiling height %.2f m" % a.known_height
    elif a.known_width: s = a.known_width / min(W_, L_); why = "real shorter side %.2f m" % a.known_width
    elif a.known_length: s = a.known_length / max(W_, L_); why = "real longer side %.2f m" % a.known_length
    print("scale x%.2f (%s); room %.2f x %.2f x %.2f m" % (s, why, W_ * s, L_ * s, H_ * s))
    if not (a.known_height or a.known_width or a.known_length) and not (2.2 <= H_ * s <= 4.5):
        print("WARNING: ceiling comes out %.1f m, which is unusual for a room: the size is probably off. Give --known-height." % (H_ * s))

    # ---- 5 furniture: occupied space inside the room that is not floor, ceiling or wall
    v = 0.07
    inside = (q[:, 0] > x0 + 0.15) & (q[:, 0] < x1 - 0.15) & (q[:, 2] > z0 + 0.15) & (q[:, 2] < z1 - 0.15) & (q[:, 1] > 0.1) & (q[:, 1] < H_ - 0.3)
    ip, ic = q[inside], col[inside]
    items = []
    if len(ip) > 2000:
        g = np.floor((ip - [x0, 0, z0]) / v).astype(int)
        dims = g.max(0) + 1
        occ = np.zeros(dims, np.int32)
        np.add.at(occ, (g[:, 0], g[:, 1], g[:, 2]), 1)
        solid = ndi.binary_closing(occ >= 3, iterations=1)
        lab, nlab = ndi.label(solid, structure=np.ones((3, 3, 3)))
        sizes = ndi.sum(solid, lab, range(1, nlab + 1))
        order = np.argsort(-sizes)[:40]
        labp = lab[g[:, 0], g[:, 1], g[:, 2]]
        for oi in order:
            if sizes[oi] < 40:
                continue
            mk = labp == oi + 1
            pp = ip[mk]
            if len(pp) < 150:
                continue
            lo3, hi3 = np.percentile(pp, 2, axis=0), np.percentile(pp, 98, axis=0)
            ex = hi3 - lo3
            if (ex[0] > 0.8 * W_ and ex[2] > 0.8 * L_) or max(ex[0], ex[2]) < 0.3 or ex[1] < 0.1:
                continue                                  # spans the room (a wall remnant) or too small to be a piece of furniture
            hug = min(lo3[0] - x0, x1 - hi3[0], lo3[2] - z0, z1 - hi3[2]) < 0.6       # against a wall...
            if hug and (ex[0] > 0.6 * W_ or ex[2] > 0.6 * L_) and min(ex[0], ex[2]) < 1.5:
                continue                                  # ...and running most of its length: a curtain, panelling or wall remnant, not furniture
            items.append((lo3, hi3, np.median(ic[mk], 0), int(mk.sum())))
        print("furniture boxes found: %d" % len(items))

    # ---- venue file: plan x runs from the LEFT wall (the cloud's x grows to the left), plan y from the entrance (z = x1)
    def X(xa, xb): return round(float((x1 - xb) * s), 2)
    def Y(za): return round(float((za - z0) * s), 2)
    def S(vv): return round(float(vv * s), 2)
    fixtures = []
    taken = []
    for lo3, hi3, c, n in items:
        ex = hi3 - lo3
        hgt = ex[1]
        top = hi3[1]
        kind = "box"
        if top < 0.2 and ex[0] * ex[2] > 0.5: kind = "rug"
        elif hgt > 1.5 and min(ex[0], ex[2]) < 0.7: kind = "bookcase"
        elif 0.55 < top < 0.95 and max(ex[0], ex[2]) > 0.7 and lo3[1] < 0.25: kind = "table"
        elif 0.3 < top < 0.6 and lo3[1] < 0.2: kind = "bench"
        elev = 0.0
        if lo3[1] > 0.3:                                  # hanging or on a shelf: keep it as a raised box
            elev = lo3[1]; hgt = ex[1]
        fixtures.append(dict(type="item", kind=kind, name=kind, color="#%02x%02x%02x" % tuple(int(t) for t in c),
                             x=X(lo3[0], hi3[0]), y=Y(lo3[2]), width=S(ex[0]), depth=S(ex[2]), height=max(0.04, S(min(hgt, H_ - 0.05 - elev))), wall="stage",
                             **({"elev": S(elev)} if elev > 0 else {})))
        taken.append((lo3, hi3))
    fl = col[(q[:, 1] < 0.08) & (q[:, 0] > x0) & (q[:, 0] < x1) & (q[:, 2] > z0) & (q[:, 2] < z1)]
    floor_colour = "#%02x%02x%02x" % tuple(int(t) for t in np.median(fl, 0)) if len(fl) > 500 else "#b9a58a"
    size = dict(width=S(W_), length=S(L_), height=S(H_))
    hall = dict(name=a.name, size=size, bearing=0, floorColor=floor_colour, walls=dict(entrance=[], stage=[], left=[], right=[]), pillars=[], fixtures=fixtures)
    json.dump(hall, open(a.out, "w"), indent=1)
    print("room %.1f x %.1f x %.1f m, %d furniture boxes -> %s" % (size["width"], size["length"], size["height"], len(fixtures), a.out))

    # ---- detail layer: every point that is not one of the boxes, in the venue's world frame
    if not a.no_splat:
        keep = (q[:, 0] > x0 - 0.2) & (q[:, 0] < x1 + 0.2) & (q[:, 2] > z0 - 0.2) & (q[:, 2] < z1 + 0.2) & (q[:, 1] > -0.1) & (q[:, 1] < H_ + 0.1)
        for lo3, hi3 in taken:
            keep &= ~((q[:, 0] > lo3[0] - 0.05) & (q[:, 0] < hi3[0] + 0.05) & (q[:, 1] > lo3[1] - 0.05) & (q[:, 1] < hi3[1] + 0.05) & (q[:, 2] > lo3[2] - 0.05) & (q[:, 2] < hi3[2] + 0.05))
        p, c = q[keep], col[keep]
        cell = np.floor(p / a.voxel).astype(np.int64)
        _, inv, cnt = np.unique(cell, axis=0, return_inverse=True, return_counts=True)
        inv = inv.ravel()
        sums = np.zeros((len(cnt), 3)); np.add.at(sums, inv, c.astype(np.float64))
        pos = np.zeros((len(cnt), 3)); np.add.at(pos, inv, p.astype(np.float64))
        good = cnt >= 2
        pos, rgb = pos[good] / cnt[good, None], sums[good] / cnt[good, None]
        while len(pos) > 1_500_000:
            pos, rgb = pos[::2], rgb[::2]
        world = np.stack([(x1 - pos[:, 0]) * s - S(W_) / 2, pos[:, 1] * s, S(L_) / 2 - (pos[:, 2] - z0) * s], 1)
        o = np.zeros(len(world), dtype=[("pos", "<f4", 3), ("scale", "<f4", 3), ("rgba", "u1", 4), ("rot", "u1", 4)])
        o["pos"] = world; o["scale"] = a.voxel * s * 0.75
        o["rgba"][:, :3] = np.clip(rgb, 0, 255); o["rgba"][:, 3] = 255; o["rot"] = (255, 128, 128, 128)
        path = a.out[:-len(".venue.json")] + ".detail.venue.splat" if a.out.endswith(".venue.json") else a.out + ".detail.venue.splat"
        o.tofile(path)
        print("detail layer: %d coloured splats (%.0f MB) -> %s" % (len(o), o.nbytes / 1e6, path))


main()
