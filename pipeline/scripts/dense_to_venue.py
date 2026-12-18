"""Levelled dense cloud (fit_dense.py *.frame.npz) -> venue file for the viewer.

python dense_to_venue.py hall.frame.npz out.venue.json [--name "Hall"] [--scale auto|<number>] [--aisle 2.4] [--known-height 5.5]
Everything is measured from the cloud (in the cloud's own units): room size, ceiling, aisle carpet, blocks of chair rows (extent,
rows, row pitch, chair spacing), stage platform, mandap. ONE scale factor is applied at the end:
  --known-height M / --aisle M : a real length from the user (preferred, exact)
  --scale auto (default)        : assumes a covered banquet chair is 0.50 m wide (a guess; printed so it is never hidden)
Plan coords: x from the left wall, y from the entrance wall (the room z axis points from entrance to stage).
"""
import argparse
import json
import numpy as np
from scipy import ndimage as ndi

CELL = 0.05


def grid(q, x0, z0, W, H, sel):
    ix = ((q[sel, 0] - x0) / CELL).astype(int); iz = ((q[sel, 2] - z0) / CELL).astype(int)
    ok = (ix >= 0) & (ix < W) & (iz >= 0) & (iz < H)
    g = np.zeros((H, W), np.int32)
    np.add.at(g, (iz[ok], ix[ok]), 1)
    return g


def period(v, lo, hi):
    v = v - v.mean()
    ac = np.correlate(v, v, "full")[len(v) - 1:]
    ac /= max(ac[0], 1e-9)
    hi = min(hi, len(ac) - 1)
    k = lo + int(np.argmax(ac[lo:hi]))
    return k, float(ac[k])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("frame"); ap.add_argument("out")
    ap.add_argument("--name", default="Scanned hall")
    ap.add_argument("--scale", default="auto")
    ap.add_argument("--aisle", type=float, default=None, help="real width of the aisle carpet in metres")
    ap.add_argument("--known-height", type=float, default=None, help="real ceiling height in metres")
    ap.add_argument("--chair-width", type=float, default=0.50)
    ap.add_argument("--no-splat", action="store_true", help="do not write the coloured detail layer")
    ap.add_argument("--voxel", type=float, default=0.03, help="detail layer resolution in cloud units")
    ap.add_argument("--row-pitch", type=float, default=0.95)
    a = ap.parse_args()
    d = np.load(a.frame)
    q, col, cams = d["q"], d["col"], d["cams"]
    inner = (q[:, 1] > -0.1) & (q[:, 1] < 8)
    q, col = q[inner], col[inner]

    # ---- room extents (cloud units)
    ceil = float(np.percentile(q[q[:, 1] > 1.5, 1], 98))
    side = q[(q[:, 1] > 0.4) & (q[:, 1] < ceil - 0.3)]
    x_lo, x_hi = np.percentile(side[:, 0], [0.5, 99.5])
    z_back = float(np.percentile(q[q[:, 1] > 0.8, 2], 99.5))
    z_front = float(cams[:, 2].min() - 0.5)

    x0, z0 = x_lo - 0.3, z_front - 0.2
    W, H = int((x_hi - x_lo + 0.6) / CELL), int((z_back - z_front + 0.4) / CELL)
    xs = x0 + (np.arange(W) + .5) * CELL; zs = z0 + (np.arange(H) + .5) * CELL
    tall = grid(q, x0, z0, W, H, (q[:, 1] > 1.0) & (q[:, 1] < ceil - 0.2))

    # ---- where the stage starts: first z where a raised platform covers most of the hall width (chair rows leave the aisle gap)
    plat = grid(q, x0, z0, W, H, (q[:, 1] > 0.25) & (q[:, 1] < 1.1)) > 1
    cover = np.convolve(plat.sum(1) / float(W), np.ones(9) / 9, "same")
    idx = np.where((cover > 0.7) & (zs > z_front + 0.3 * (z_back - z_front)))[0]
    stage_z = float(zs[idx[0]]) if len(idx) else z_back - 3.5
    print("stage platform starts at z=%.2f (%.1f m deep to the back wall)" % (stage_z, z_back - stage_z))

    # ---- aisle carpet: red floor points in front of the stage, away from both ends
    zin = (q[:, 2] > z_front + 1.0) & (q[:, 2] < stage_z - 1.0)
    red = (col[:, 0] > 110) & (col[:, 0] > col[:, 1] * 1.5) & (col[:, 0] > col[:, 2] * 1.5) & (q[:, 1] < 0.12) & zin
    ax0, ax1 = np.percentile(q[red, 0], [5, 95]) if red.sum() > 500 else (-0.85, 0.85)

    # ---- blocks of chair rows on each side of the aisle (chair seats/covers occupy 0.08-0.5 in cloud units)
    seatband = (q[:, 1] > 0.08) & (q[:, 1] < 0.55) & (q[:, 2] > z_front + 0.3) & (q[:, 2] < stage_z - 1.3)
    blocks = []
    for name, side_sel in (("right", (q[:, 0] < ax0 - 0.1)), ("left", (q[:, 0] > ax1 + 0.1))):
        p = q[seatband & side_sel]
        if len(p) < 2000:
            continue
        xa, xb = np.percentile(p[:, 0], [1.5, 98.5]); za, zb = np.percentile(p[:, 2], [1, 99])
        rows_h, _ = np.histogram(p[:, 2], bins=np.arange(za, zb + 0.025, 0.025))
        k, c = period(rows_h.astype(float), int(0.35 / 0.025), int(1.6 / 0.025))
        # the strongest peak can be a multiple of the real pitch: take the shortest period that is nearly as strong
        v = rows_h.astype(float) - rows_h.mean(); ac = np.correlate(v, v, "full")[len(v) - 1:]; ac /= max(ac[0], 1e-9)
        for kk in range(int(0.35 / 0.025), k):
            if ac[kk] >= ac[kk - 1] and ac[kk] >= ac[kk + 1] and ac[kk] > 0.7 * ac[k]:
                k, c = kk, float(ac[kk]); break
        pitch = k * 0.025
        cols_h, _ = np.histogram(p[:, 0], bins=np.arange(xa, xb + 0.025, 0.025))
        k2, c2 = period(cols_h.astype(float), int(0.22 / 0.025), int(0.9 / 0.025))
        gap = k2 * 0.025
        nrows = max(1, int(round((zb - za) / pitch)) + 1)
        print("%s block: x %.2f..%.2f  z %.2f..%.2f  row pitch %.2f (corr %.2f)  chair gap %.2f (corr %.2f)  ~%d rows" % (name, xa, xb, za, zb, pitch, c, gap, c2, nrows))
        blocks.append(dict(name=name, x0=float(xa), x1=float(xb), z0=float(za), z1=float(zb), pitch=pitch, gap=gap, rows=nrows, c_gap=c2))

    # ---- stage platform and the tall decor (mandap + backdrop)
    st = (q[:, 2] > stage_z) & (q[:, 1] > 0.2) & (q[:, 1] < 1.0)
    sx0, sx1 = np.percentile(q[st, 0], [2, 98]); sz0 = float(np.percentile(q[st, 2], 2)); sz1 = float(min(np.percentile(q[st, 2], 99), z_back))
    stage_h = float(np.clip(np.percentile(q[st, 1], 55), 0.25, 0.9))
    mt = (q[:, 2] > stage_z) & (q[:, 1] > 1.3) & (q[:, 1] < ceil - 0.3)
    mx0, mx1 = np.percentile(q[mt, 0], [8, 92]); mz0, mz1 = np.percentile(q[mt, 2], [5, 95])

    # ---- scale
    why = ""
    if a.scale != "auto":
        s = float(a.scale); why = "given"
    elif a.known_height:
        s = a.known_height / ceil; why = "real ceiling height %.2f m" % a.known_height
    elif a.aisle:
        s = a.aisle / (ax1 - ax0); why = "real aisle width %.2f m" % a.aisle
    else:
        cues = []
        gaps = [b["gap"] for b in blocks if b["c_gap"] > 0.3 and b["gap"] > 0.235]
        if gaps:
            cues.append(a.chair_width / float(np.median(gaps)))
            print("   cue 1: chairs %.2f m wide, measured spacing %.2f -> x%.2f" % (a.chair_width, float(np.median(gaps)), cues[-1]))
        if blocks:
            cues.append(a.row_pitch / float(np.median([b["pitch"] for b in blocks])))
            print("   cue 2: rows %.2f m apart, measured %.2f -> x%.2f" % (a.row_pitch, float(np.median([b["pitch"] for b in blocks])), cues[-1]))
        if cues:
            s = float(np.exp(np.mean(np.log(cues)))); why = "ASSUMPTION from typical banquet chairs/rows (chair %.2f m, row pitch %.2f m), give a real length to replace this" % (a.chair_width, a.row_pitch)
        else:
            s = 1.0; why = "no reference found, kept as the model gave it"
    print("scale x%.2f  (%s)" % (s, why))
    print("raw cloud: room x %.1f..%.1f z %.1f..%.1f ceiling %.1f | stage starts z=%.2f | aisle %.2f..%.2f (%.2f wide) | stage x %.1f..%.1f z %.1f..%.1f h %.2f | tall x %.1f..%.1f z %.1f..%.1f"
          % (x_lo, x_hi, z_front, z_back, ceil, stage_z, ax0, ax1, ax1 - ax0, sx0, sx1, sz0, sz1, stage_h, mx0, mx1, mz0, mz1))

    def XR(xa, xb): return round(float((x_hi - xb) * s), 2)   # plan x runs from the LEFT wall; the cloud's x grows to the left
    def Y(z): return round(float((z - z_front) * s), 2)
    def S(v): return round(float(v * s), 2)
    fx = []
    fx.append(dict(type="item", kind="rug", name="aisle carpet", color="#b3262d", x=XR(ax0, ax1), y=Y(z_front), width=S(ax1 - ax0), depth=S(stage_z - z_front), height=0.03, wall="stage"))
    for b in blocks:
        fx.append(dict(type="item", kind="chair", name="%s chairs, %d rows" % (b["name"], b["rows"]), color="#efe6d4", x=XR(b["x0"], b["x1"]), y=Y(b["z0"]),
                       width=S(b["x1"] - b["x0"]), depth=S(b["z1"] - b["z0"]), height=0.95, wall="stage", pitch=S(b["pitch"]), gap=0.52))
    fx.append(dict(type="item", kind="stage", name="stage", color="#d8b4c8", x=XR(sx0, sx1), y=Y(sz0), width=S(sx1 - sx0), depth=S(sz1 - sz0), height=S(stage_h), wall="stage"))
    fx.append(dict(type="item", kind="mandap", name="mandap", color="#e9c46a", x=XR(mx0, mx1), y=Y(mz0), width=S(mx1 - mx0), depth=S(mz1 - mz0),
                   height=S(min(ceil - 0.3, 2.6)), elev=S(stage_h), wall="stage"))
    # ---- wall drapes and the backdrop behind the stage, in the colours seen on those walls
    def wall_colour(sel):
        c = col[sel]
        if len(c) < 300:
            return None
        c = c[(c.max(1) > 60)]
        if len(c) < 200:
            return None
        m = np.median(c, axis=0).astype(int)
        return "#%02x%02x%02x" % tuple(int(v) for v in m)
    hm = (q[:, 1] > 0.8) & (q[:, 1] < ceil - 0.3)
    drape_h = S(ceil - 0.4)
    for nm, sel, x_edge in (("right", hm & (q[:, 0] < x_lo + 0.7) & (q[:, 2] < stage_z), x_lo), ("left", hm & (q[:, 0] > x_hi - 0.7) & (q[:, 2] < stage_z), x_hi)):
        cc = wall_colour(sel)
        if cc:
            fx.append(dict(type="item", kind="curtain", name="%s wall drape" % nm, color=cc, x=0.02 if nm == "left" else S(x_hi - x_lo) - 0.17, y=Y(z_front),
                           width=0.15, depth=S(stage_z - z_front), height=drape_h, wall=nm))
            print("%s wall colour %s" % (nm, cc))
    cc = wall_colour(hm & (q[:, 2] > z_back - 1.0) & (q[:, 1] < 2.6))
    if cc:
        fx.append(dict(type="item", kind="curtain", name="stage backdrop", color=cc, x=0.1, y=round(S(z_back - z_front) - 0.4, 2), width=round(S(x_hi - x_lo) - 0.2, 2), depth=0.3, height=drape_h, wall="stage"))
        print("backdrop colour %s" % cc)
    size = dict(width=S(x_hi - x_lo), length=S(z_back - z_front), height=S(ceil))
    hall = dict(name=a.name, size=size, bearing=0, floor="#9a2b2f", pillarColor="#d9c27a", walls=dict(entrance=[], stage=[], left=[], right=[]), pillars=[], fixtures=fx)
    if not a.no_splat:
        write_detail(a, q, col, s, x_hi, z_front, z_back, ceil, size, blocks, stage_z, (sx0, sx1, sz0, sz1, stage_h), (ax0, ax1))
        # the real stage decor is in the detail layer now: keep only the editable stage platform (coloured like the real one)
        fx[:] = [f for f in fx if f.get("kind") not in ("mandap",) and f.get("name") != "stage backdrop"]
    json.dump(hall, open(a.out, "w"), indent=1)
    print("hall %.1f x %.1f x %.1f m, %d fixtures -> %s" % (size["width"], size["length"], size["height"], len(fx), a.out))


def write_detail(a, q, col, s, x_hi, z_front, z_back, ceil, size, blocks, stage_z, stage, aisle):
    """Coloured detail layer: every dense point that is NOT an editable object, as tiny splats in the venue's world frame."""
    vox = a.voxel
    sx0, sx1, sz0, sz1, sh = stage
    keep = (q[:, 1] > 0.08) & (q[:, 1] < ceil + 0.1) & (q[:, 2] > z_front - 0.2) & (q[:, 2] < z_back + 0.3)
    for b in blocks:                                    # chairs, drawn as editable blocks
        keep &= ~((q[:, 0] > b["x0"] - 0.15) & (q[:, 0] < b["x1"] + 0.15) & (q[:, 2] > b["z0"] - 0.2) & (q[:, 2] < b["z1"] + 0.2) & (q[:, 1] < 1.3))
    keep &= ~((q[:, 0] > sx0) & (q[:, 0] < sx1) & (q[:, 2] > sz0 - 0.1) & (q[:, 2] < sz1) & (q[:, 1] < sh + 0.12))   # stage platform
    p, c = q[keep], col[keep]
    cell = np.floor(p / vox).astype(np.int64)
    _, inv, cnt = np.unique(cell, axis=0, return_inverse=True, return_counts=True)
    inv = inv.ravel()
    sums = np.zeros((len(cnt), 3)); np.add.at(sums, inv, c.astype(np.float64))
    pos = np.zeros((len(cnt), 3)); np.add.at(pos, inv, p.astype(np.float64))
    good = cnt >= 2
    pos = pos[good] / cnt[good, None]; rgb = sums[good] / cnt[good, None]
    while len(pos) > 1_500_000:                         # keep the file small enough to load quickly
        pos, rgb = pos[::2], rgb[::2]
    Wd, Ld = size["width"], size["length"]
    world = np.stack([(x_hi - pos[:, 0]) * s - Wd / 2, pos[:, 1] * s, Ld / 2 - (pos[:, 2] - z_front) * s], 1)
    out = np.zeros(len(world), dtype=[("pos", "<f4", 3), ("scale", "<f4", 3), ("rgba", "u1", 4), ("rot", "u1", 4)])
    out["pos"] = world; out["scale"] = vox * s * 0.75
    out["rgba"][:, :3] = np.clip(rgb, 0, 255); out["rgba"][:, 3] = 255
    out["rot"] = (255, 128, 128, 128)
    path = a.out[:-len(".venue.json")] + ".detail.venue.splat" if a.out.endswith(".venue.json") else a.out + ".detail.venue.splat"
    out.tofile(path)
    print("detail layer: %d coloured splats (%.0f MB) -> %s" % (len(out), out.nbytes / 1e6, path))


main()
