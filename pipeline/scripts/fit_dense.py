"""Dense MapAnything cloud -> levelled, squared room frame, with height map and room measurements.

python fit_dense.py dense.npz out_prefix
Writes out_prefix.frame.npz (points in room frame: x across, y up, z along the hall toward the stage -> see below) and
out_prefix.top.png (colour top view) / out_prefix.height.png (height map). Prints floor tilt, room size, ceiling height.
Room frame: y up from the floor, x across, z along; z grows toward the direction the camera flew (toward the stage).
"""
import sys
import numpy as np
from PIL import Image

rng = np.random.default_rng(1)


def load(path):
    d = np.load(path)
    P, M, I, pose, C = d["pts3d"], d["mask"], d["img"], d["pose"], d["conf"].astype(np.float32)
    cut = np.percentile(C[M], 10) if M.any() else 0
    keep = M & (C >= cut)   # drop the least confident 10% (all equal is fine: nothing is dropped)
    # drop pixels near the frame border and anything far away (sky, outside)
    H, W = M.shape[1:]
    border = np.zeros((H, W), bool); border[6:-6, 6:-6] = True
    keep &= border[None]
    cams = pose[:, :3, 3]
    pts, col, view = [], [], []
    for i in range(len(P)):
        p = P[i][keep[i]]
        r = np.linalg.norm(p - cams[i], axis=1)
        ok = r < 30
        pts.append(p[ok]); col.append(I[i][keep[i]][ok]); view.append(np.full(ok.sum(), i))
    return np.concatenate(pts), np.concatenate(col), np.concatenate(view), pose


def fit_floor(pts, up_prior, iters=1500, tol=0.05):
    n = len(pts)
    best, best_cnt = None, 0
    sub = pts[rng.choice(n, min(n, 150000), replace=False)]
    for _ in range(iters):
        a, b, c = sub[rng.choice(len(sub), 3, replace=False)]
        nv = np.cross(b - a, c - a)
        l = np.linalg.norm(nv)
        if l < 1e-9:
            continue
        nv /= l
        if nv @ up_prior < 0:
            nv = -nv
        if nv @ up_prior < np.cos(np.radians(35)):
            continue
        dist = (sub - a) @ nv
        cnt = int((np.abs(dist) < tol).sum())
        # the floor lies under the cameras: most points are above it
        if cnt > best_cnt and (dist > tol).mean() > (dist < -tol).mean():
            best, best_cnt = (nv, a), cnt
    nv, a = best
    for _ in range(3):  # refine on inliers
        dist = (pts - a) @ nv
        inl = pts[np.abs(dist) < tol]
        a = inl.mean(0)
        u, s, vt = np.linalg.svd(inl - a, full_matrices=False)
        nv = vt[2]
        if nv @ up_prior < 0:
            nv = -nv
    return nv, a, float((np.abs((pts - a) @ nv) < tol).mean())


def basis_from_up(up):
    t = np.array([1.0, 0, 0]) if abs(up[0]) < 0.9 else np.array([0, 0, 1.0])
    x = np.cross(up, t); x /= np.linalg.norm(x)
    z = np.cross(x, up)
    return x, up, z


def entropy(v, bins=120):
    h, _ = np.histogram(v, bins=bins)
    h = h / max(h.sum(), 1); h = h[h > 0]
    return -(h * np.log(h)).sum()


def main():
    src, prefix = sys.argv[1], sys.argv[2]
    pts, col, view, pose = load(src)
    print("points kept:", len(pts))
    cams = pose[:, :3, 3]
    cam_down = pose[:, :3, 1].mean(0); cam_down /= np.linalg.norm(cam_down)
    up0 = -cam_down
    up, a, frac = fit_floor(pts, up0)
    print("floor plane: %.0f%% of points within 5 cm; tilt vs camera-down prior %.1f deg" % (100 * frac, np.degrees(np.arccos(np.clip(up @ up0, -1, 1)))))
    bx, by, bz = basis_from_up(up)
    R = np.stack([bx, by, bz])           # rows
    q = (pts - a) @ R.T                  # x, y(height), z
    qc = (cams - a) @ R.T
    # square the room: choose yaw that makes the projections onto x and z sharpest (walls/rows are axis aligned)
    sel = q[:, 1] > 0.15
    xz = q[sel][:, [0, 2]]
    xz = xz[rng.choice(len(xz), min(len(xz), 300000), replace=False)]
    best, bya = 1e9, 0
    for ang in np.arange(0, 90, 0.5):
        t = np.radians(ang); c, s = np.cos(t), np.sin(t)
        e = entropy(xz[:, 0] * c + xz[:, 1] * s) + entropy(-xz[:, 0] * s + xz[:, 1] * c)
        if e < best: best, bya = e, ang
    t = np.radians(bya); c, s = np.cos(t), np.sin(t)
    x2 = q[:, 0] * c + q[:, 2] * s; z2 = -q[:, 0] * s + q[:, 2] * c
    q = np.stack([x2, q[:, 1], z2], 1)
    qc = np.stack([qc[:, 0] * c + qc[:, 2] * s, qc[:, 1], -qc[:, 0] * s + qc[:, 2] * c], 1)
    # z should point the way the camera flew
    fly = qc[-1] - qc[0]
    if abs(fly[2]) >= abs(fly[0]):
        flip_z = fly[2] < 0
    else:  # flew sideways: rotate quarter turn so z = flight direction
        q = np.stack([-q[:, 2] * np.sign(fly[0]), q[:, 1], q[:, 0] * np.sign(fly[0])], 1)
        qc = np.stack([-qc[:, 2] * np.sign(fly[0]), qc[:, 1], qc[:, 0] * np.sign(fly[0])], 1)
        flip_z = False
    if flip_z:
        q[:, 2] *= -1; qc[:, 2] *= -1; q[:, 0] *= -1; qc[:, 0] *= -1
    print("yaw %.1f deg; camera heights above floor: %s" % (bya, np.round(qc[:, 1], 1)))
    np.savez_compressed(prefix + ".frame.npz", q=q.astype(np.float32), col=col, view=view.astype(np.int16), cams=qc.astype(np.float32))
    inner = (q[:, 1] > -0.2) & (q[:, 1] < 12)
    # histograms to read the room
    hy, ey = np.histogram(q[inner, 1], bins=np.arange(-0.2, 10.2, 0.2))
    print("height histogram (0.2 m bins, peaks):")
    for i in np.argsort(-hy)[:8]:
        print("   y=%.1f..%.1f m  %d pts" % (ey[i], ey[i + 1], hy[i]))
    for ax, name in ((0, "x (across)"), (2, "z (along)")):
        v = q[inner & (q[:, 1] > 0.5) & (q[:, 1] < 3.5), ax]
        print("%s 1/5/50/95/99 pctl: %s" % (name, np.percentile(v, [1, 5, 50, 95, 99]).round(1)))
    # top view colour and height map
    lo = np.percentile(q[inner][:, [0, 2]], 1, axis=0); hi = np.percentile(q[inner][:, [0, 2]], 99, axis=0)
    cell = 0.05
    W = int((hi[0] - lo[0]) / cell) + 1; H = int((hi[1] - lo[1]) / cell) + 1
    top = np.full((H, W, 3), 255, np.uint8); hmax = np.full((H, W), -1.0, np.float32)
    ix = ((q[:, 0] - lo[0]) / cell).astype(int); iz = ((q[:, 2] - lo[1]) / cell).astype(int)
    ok = (ix >= 0) & (ix < W) & (iz >= 0) & (iz < H) & inner
    order = np.argsort(q[ok, 1])
    ixo, izo, yo, co = ix[ok][order], iz[ok][order], q[ok, 1][order], col[ok][order]
    top[H - 1 - izo, ixo] = co
    np.maximum.at(hmax, (H - 1 - izo, ixo), yo)
    Image.fromarray(top).resize((W * 2, H * 2), Image.NEAREST).save(prefix + ".top.png")
    hm = np.clip(hmax / 4.0, 0, 1)
    img = (np.stack([hm, 1 - np.abs(hm - 0.5) * 2, 1 - hm], -1) * 255).astype(np.uint8); img[hmax < 0] = 255
    Image.fromarray(img).resize((W * 2, H * 2), Image.NEAREST).save(prefix + ".height.png")
    print("top view %dx%d cells of %.0f cm; extent x %.1f..%.1f z %.1f..%.1f" % (W, H, cell * 100, lo[0], hi[0], lo[1], hi[1]))


main()
