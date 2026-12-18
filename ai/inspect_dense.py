import sys, numpy as np
from PIL import Image, ImageDraw
d = np.load(sys.argv[1])
P, C, M, I = d["pts3d"], d["conf"].astype(np.float32), d["mask"], d["img"]
print("views", P.shape, "mask coverage %.0f%%" % (100 * M.mean()))
pts = P[M]; col = I[M]
print("conf pctl 10/50/90:", np.percentile(C[M], [10, 50, 90]).round(2))
for i, n in enumerate("xyz"):
    print(n, "2-98 pctl:", np.percentile(pts[:, i], [2, 98]).round(1))
cams = d["pose"][:, :3, 3]
print("camera path span (m):", (cams.max(0) - cams.min(0)).round(1))

def raster(a, b, W=700, H=520, flipb=False, path=None):
    lo = np.array([np.percentile(a, 1), np.percentile(b, 1)]); hi = np.array([np.percentile(a, 99), np.percentile(b, 99)])
    sc = min((W - 20) / (hi[0] - lo[0]), (H - 20) / (hi[1] - lo[1]))
    x = ((a - lo[0]) * sc + 10).astype(int); y = ((b - lo[1]) * sc + 10).astype(int)
    if flipb: y = H - 1 - y
    ok = (x >= 0) & (x < W) & (y >= 0) & (y < H)
    img = np.full((H, W, 3), 255, np.uint8)
    order = np.argsort(b[ok]) if not flipb else np.argsort(-b[ok])
    img[y[ok], x[ok]] = col[ok]
    im = Image.fromarray(img); dr = ImageDraw.Draw(im)
    if path is not None:
        pa, pb = path
        for u, v in zip(((pa - lo[0]) * sc + 10), ((pb - lo[1]) * sc + 10)):
            vv = H - 1 - v if flipb else v
            dr.ellipse([u - 3, vv - 3, u + 3, vv + 3], fill=(255, 0, 0))
    return im
sel = np.random.default_rng(0).choice(len(pts), min(600000, len(pts)), replace=False)
q = pts[sel]; col = col[sel]
tiles = [raster(q[:, 0], q[:, 2], path=(cams[:, 0], cams[:, 2])), raster(q[:, 0], -q[:, 1], flipb=True), raster(q[:, 2], -q[:, 1], flipb=True)]
out = Image.new("RGB", (2100, 520), "white")
for i, t in enumerate(tiles): out.paste(t, (i * 700, 0))
out.save(sys.argv[2]); print("saved", sys.argv[2])
