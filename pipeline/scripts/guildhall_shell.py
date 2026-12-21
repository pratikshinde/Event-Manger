"""Imagined building around the Guildhall crypt scan. Everything outside the scan is invented.

    python guildhall_shell.py <frames dir (../data/in/guildhall/shell-frames) with 00045/00090/00270.jpg> [scan in] [scan out]
"""
import base64, io, json, math, random, sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).parent
FRAMES = Path(sys.argv[1])
rnd = random.Random(3)

# the crypt is turned 45 degrees: u runs along it, v across. Parts are built in a group, so x = u and z = -v.
U0, U1, W0, W1 = -22.6, 29.4, -7.4, 9.6
RY = -3 * math.pi / 4


def url(im):
    b = io.BytesIO()
    im.save(b, "jpeg", quality=84)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


def frame(n):
    return Image.open(FRAMES / f"{n}.jpg").convert("RGB")


def seamless(im):
    """mirrored on both sides, so that repeating it shows no joins"""
    w, h = im.size
    out = Image.new("RGB", (w * 2, h * 2))
    for i in (0, 1):
        for j in (0, 1):
            t = im.transpose(Image.FLIP_LEFT_RIGHT) if i else im
            out.paste(t.transpose(Image.FLIP_TOP_BOTTOM) if j else t, (i * w, j * h))
    return out


textures = {
    "stone": url(seamless(frame("00090").crop((320, 250, 760, 690)).resize((256, 256)))),
    "floor": url(seamless(frame("00270").transform((384, 384), Image.QUAD, (720, 660, 520, 1000, 1360, 1000, 1180, 660), Image.BICUBIC))),
    "glass": url(frame("00045").crop((374, 20, 586, 380)).resize((192, 320))),
}
parts = []
STONE, TRIM, DARK, SLATE, WOOD = "#b4a58a", "#cfc3a8", "#6f6453", "#474d57", "#4b2f20"


def box(x0, x1, y0, y1, z0, z1, color, **kw):
    parts.append({"t": "box", "at": [round((x0 + x1) / 2, 3), round((y0 + y1) / 2, 3), round((z0 + z1) / 2, 3)],
                  "size": [round(abs(x1 - x0), 3), round(abs(y1 - y0), 3), round(abs(z1 - z0), 3)], "color": color, **kw})


def quad(a, b, c, d, color="#ffffff", **kw):
    parts.append({"t": "quad", "p": [a, b, c, d], "color": color, **kw})


def cyl(x, y, z, r, h, color, r2=None):
    parts.append({"t": "cyl", "at": [x, y, z], "r": r, "h": h, "color": color, **({} if r2 is None else {"r2": r2})})


def prism(at, pts, w, color, ry=0.0, **kw):
    parts.append({"t": "prism", "at": at, "points": pts, "w": w, "color": color, "ry": ry, **kw})


# ---- inside: stone floor, walls and ceiling behind the scan, to fill what the camera never saw
L, D = U1 - U0, W1 - W0
quad([U0, -0.05, W1], [U1, -0.05, W1], [U1, -0.05, W0], [U0, -0.05, W0], "#9a8d80", tex="floor", repeat=[L / 4, D / 4], glow=0.15, flat=True)
H_IN = 6.2
for a, b, length in (((U1, W1), (U0, W1), L), ((U0, W0), (U1, W0), L), ((U0, W1), (U0, W0), D), ((U1, W0), (U1, W1), D)):
    quad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], H_IN, b[1]], [a[0], H_IN, a[1]], "#b9ab96", tex="stone",
         repeat=[length / 3.2, H_IN / 3.2], glow=0.22, flat=True)
quad([U0, H_IN, W0], [U1, H_IN, W0], [U1, H_IN, W1], [U0, H_IN, W1], "#8d7c66", tex="stone", repeat=[L / 3, D / 3], glow=0.12, flat=True, roof=True)

# ---- outside: walls, plinth, parapet
T, H = 0.6, 7.4
for z in (W0 - T - 0.02, W1 + 0.02):
    box(U0 - T, U1 + T, -0.2, H, z, z + T, STONE)
for x in (U0 - T - 0.02, U1 + 0.02):
    box(x, x + T, -0.2, H, W0, W1, STONE)
for side, z in ((-1, W0 - T), (1, W1 + T)):
    box(U0 - T, U1 + T, -0.2, 0.8, z, z + side * 0.18, DARK)
    box(U0 - T, U1 + T, H - 0.2, H + 0.05, z - side * 0.1, z + side * 0.22, TRIM)
    x = U0 - T + 0.4
    while x < U1 + T - 0.4:
        box(x, x + 0.7, H, H + 0.55, z - side * 0.35, z + side * 0.05, STONE)
        x += 1.35
    # buttresses with a tall pointed stained-glass window between each pair
    n = 10
    for i in range(n + 1):
        x = U0 + 0.3 + (L - 0.6) * i / n
        box(x - 0.35, x + 0.35, -0.2, 4.4, z, z + side * 0.75, STONE)
        box(x - 0.3, x + 0.3, 4.4, 6.2, z, z + side * 0.45, STONE)
        box(x - 0.45, x + 0.45, 4.35, 4.55, z, z + side * 0.85, TRIM)
        cyl(x, H + 0.95, z - side * 0.15, 0.2, 0.9, TRIM, r2=0.0)
        if i == n:
            continue
        m = x + (L - 0.6) / n / 2
        zf = z + side * 0.04
        quad(*(([m - 0.8, 2.0, zf], [m + 0.8, 2.0, zf], [m + 0.8, 4.7, zf], [m - 0.8, 4.7, zf]) if side > 0 else
               ([m + 0.8, 2.0, zf], [m - 0.8, 2.0, zf], [m - 0.8, 4.7, zf], [m + 0.8, 4.7, zf])), tex="glass", glow=0.45, flat=True)
        for e in (-0.92, 0.0, 0.92):
            box(m + e - 0.06, m + e + 0.06, 1.9, 4.75, z, z + side * 0.14, TRIM)
        box(m - 1.05, m + 1.05, 1.72, 1.95, z, z + side * 0.3, TRIM)
        prism([m, 4.7, z + side * 0.07], [[-1.0, 0], [1.0, 0], [0, 1.15]], 0.14, TRIM)
        prism([m, 4.72, z + side * 0.1], [[-0.72, 0], [0.72, 0], [0, 0.8]], 0.12, "#31404f")

# ---- roof: two slopes, ridge, gable ends, chimneys
ZM, RISE = (W0 + W1) / 2, 4.4
e0, e1 = W0 - T - 0.1, W1 + T + 0.1
quad([U0 - 0.5, H, e1], [U1 + 0.5, H, e1], [U1 + 0.5, H + RISE, ZM], [U0 - 0.5, H + RISE, ZM], SLATE, roof=True, flat=True)
quad([U1 + 0.5, H, e0], [U0 - 0.5, H, e0], [U0 - 0.5, H + RISE, ZM], [U1 + 0.5, H + RISE, ZM], SLATE, roof=True, flat=True)
box(U0 - 0.6, U1 + 0.6, H + RISE - 0.08, H + RISE + 0.16, ZM - 0.18, ZM + 0.18, DARK, roof=True, flat=True)
for i in range(1, 12):  # courses of slate
    f = i / 12
    for zz in (e0 + (ZM - e0) * f, e1 + (ZM - e1) * f):
        box(U0 - 0.5, U1 + 0.5, H + RISE * f - 0.02, H + RISE * f + 0.05, zz - 0.06, zz + 0.06, "#3b414a", roof=True, flat=True)
half = (e1 - e0) / 2
for x in (U0 - 0.3, U1 + 0.3):
    prism([x, H, ZM], [[-half, 0], [half, 0], [0, RISE]], 0.5, STONE, ry=math.pi / 2, roof=True)
    box(x - 0.12, x + 0.12, H + RISE, H + RISE + 1.3, ZM - 0.08, ZM + 0.08, TRIM, roof=True)
    box(x - 0.1, x + 0.1, H + RISE + 0.75, H + RISE + 0.95, ZM - 0.4, ZM + 0.4, TRIM, roof=True)

# ---- corner turrets
for x in (U0 - T, U1 + T):
    for z in (W0 - T, W1 + T):
        cyl(x, H / 2 + 0.7, z, 1.15, H + 1.8, STONE)
        for y in (0.6, 4.4, H + 0.2, H + 1.5):
            cyl(x, y, z, 1.3, 0.22, TRIM)
        cyl(x, H + 3.2, z, 1.25, 3.2, SLATE, r2=0.0)
        cyl(x, H + 5.1, z, 0.07, 0.8, DARK)

# ---- entrance at the u = U1 end, and a great window over it; a window at the other end
def great_window(x, side, y0, y1, hw):
    xf = x + side * 0.05
    a, b = ZM - hw, ZM + hw
    pts = ([xf, y0, b], [xf, y0, a], [xf, y1, a], [xf, y1, b]) if side > 0 else ([xf, y0, a], [xf, y0, b], [xf, y1, b], [xf, y1, a])
    quad(*pts, tex="glass", repeat=[3, 1], glow=0.45, flat=True)
    for k in range(7):
        z = a + (b - a) * k / 6
        box(x, x + side * 0.18, y0 - 0.1, y1 + 0.1, z - 0.07, z + 0.07, TRIM)
    box(x, x + side * 0.3, y0 - 0.3, y0, a - 0.3, b + 0.3, TRIM)
    prism([x + side * 0.09, y1, ZM], [[-hw - 0.2, 0], [hw + 0.2, 0], [0, 1.6]], 0.18, TRIM, ry=math.pi / 2)


end, far = U1 + T, U0 - T
great_window(end, 1, 4.6, 7.0, 3.2)
great_window(far, -1, 1.8, 6.4, 3.4)
box(end, end + 0.3, 0, 3.1, ZM - 1.5, ZM + 1.5, WOOD)
box(end + 0.3, end + 0.34, 0, 3.1, ZM - 0.04, ZM + 0.04, DARK)
for k in (-1, 1):
    for y in (0.6, 1.5, 2.4):
        box(end + 0.3, end + 0.34, y, y + 0.08, ZM + k * 0.15, ZM + k * 1.4, "#22201c")
    box(end, end + 0.75, 0, 3.3, ZM + k * 1.6, ZM + k * 2.2, TRIM)
    cyl(end + 0.55, 3.7, ZM + k * 1.9, 0.16, 0.4, "#ffd98a")
    parts[-1]["glow"] = 1.4
prism([end + 0.3, 3.1, ZM], [[-2.3, 0], [2.3, 0], [0, 1.4]], 0.6, TRIM, ry=math.pi / 2)
for i in range(4):
    box(end, end + 1.4 + 0.4 * i, -0.2, 0.0 - 0.05 * i, ZM - 2.6 - 0.3 * i, ZM + 2.6 + 0.3 * i, "#b7ae9c")

# ---- grounds: paving, paths, lawns, trees, lamps, benches
G = -0.2
box(U0 - 9, U1 + 16, G - 0.06, G + 0.02, W0 - 9, W1 + 9, "#8f877a", flat=True)
for x in np.arange(U0 - 9, U1 + 16, 2.0):
    box(x, x + 0.05, G + 0.02, G + 0.035, W0 - 9, W1 + 9, "#736c61", flat=True)
for z0, z1 in ((W0 - 22, W0 - 9), (W1 + 9, W1 + 22)):
    box(U0 - 9, U1 + 16, G - 0.06, G + 0.05, z0, z1, "#6d8549", flat=True)


def tree(x, z, s):
    cyl(x, 1.2 * s, z, 0.24 * s, 2.6 * s, "#5a4331")
    for k in range(3):
        cyl(x, (3.0 + 1.1 * k) * s, z, (2.0 - 0.45 * k) * s, 1.9 * s, ["#41632f", "#4b7036", "#567b3c"][k], r2=0.25 * s)


for i in range(12):
    x = U0 - 6 + i * 5.6
    for z in (W0 - 14, W1 + 14):
        tree(round(x + rnd.uniform(-1, 1), 2), round(z + rnd.uniform(-2, 2), 2), round(rnd.uniform(0.8, 1.2), 2))
for i in range(9):
    x = U0 - 2 + i * 7.0
    for z in (W0 - 5.5, W1 + 5.5):
        cyl(x, 1.7, z, 0.07, 3.8, "#26282b")
        cyl(x, 3.75, z, 0.2, 0.36, "#ffd98a", r2=0.12)
        parts[-1]["glow"] = 1.2
        box(x + 2.6, x + 4.2, 0.2, 0.32, z - 0.25, z + 0.25, "#7a4a2c")
        box(x + 2.6, x + 4.2, 0.32, 0.85, z + math.copysign(0.2, z), z + math.copysign(0.28, z), "#7a4a2c")

# ---- solid cores inside the filmed pillars, so that one seen from close up is not see-through (positions read off the scan)
def pillar(x, z, dark):
    u, w = (-x + z) / math.sqrt(2), -(x + z) / math.sqrt(2)
    lit = {"glow": 0.12, "flat": True}
    if dark:  # the old crypt: four slim shafts of dark marble round a core
        base, shaft = "#2f2a2a", "#3d302b"
        cyl(u, 1.45, w, 0.15, 2.7, shaft)
        parts[-1].update(lit)
        for du, dw in ((0.14, 0), (-0.14, 0), (0, 0.14), (0, -0.14)):
            cyl(u + du, 1.45, w + dw, 0.085, 2.6, shaft)
            parts[-1].update(lit)
    else:  # the newer half: plain eight-sided pale stone
        base, shaft = "#8d7755", "#a98d62"
        cyl(u, 1.3, w, 0.2, 2.4, shaft)
        parts[-1].update(lit)
    if dark:
        cyl(u, 0.12, w, 0.26, 0.24, base)


d_ = np.fromfile(HERE / "../data/out/guildhall-floor.venue.splat", dtype=[("pos", "<f4", 3), ("scale", "<f4", 3), ("rgba", "u1", 4), ("rot", "u1", 4)])
m_ = (d_["rgba"][:, 3] > 120) & (d_["pos"][:, 1] > 0.6) & (d_["pos"][:, 1] < 2.4) & (d_["scale"].max(1) < 0.25)
solid = d_["pos"][m_][:, [0, 2]]
# rough places on a top-down plot of the scan (pixels, 20 to the metre), refined to the middle of what is there
for px, py, dark in [(648, 210, 1), (559, 300, 1), (473, 383, 1), (715, 283, 1), (640, 360, 1), (546, 455, 1)]:
    c = np.array([px / 20 - 24, py / 20 - 24])
    for _ in range(3):
        near = solid[np.hypot(*(solid - c).T) < 0.6]
        if len(near) < 80:
            break
        c = (np.percentile(near, 10, 0) + np.percentile(near, 90, 0)) / 2
    print("pillar", np.round(c, 2), len(near))
    pillar(float(round(c[0], 2)), float(round(c[1], 2)), dark)

assert len(parts) <= 12000
groups = [{"t": "group", "at": [0, 0, 0], "ry": RY, "parts": parts[i:i + 400]} for i in range(0, len(parts), 400)]
venue = {"name": "Guildhall crypt with imagined building", "size": {"width": 60, "length": 60, "height": 13},
         "model": {"textures": textures, "parts": groups, "solids": [], "lights": []}}
tour_file = HERE / "../data/out/guildhall-tour.json"
if tour_file.exists():
    cu, cv = (U0 + U1) / 2, -(W0 + W1) / 2
    cx, cz = (-cu + cv) / math.sqrt(2), (cu + cv) / math.sqrt(2)

    def around(a, dist, high):  # a point out from the middle of the building, `a` radians round from its long side
        return [round(cx + dist * math.sin(math.pi / 4 + a), 2), high, round(cz + dist * math.cos(math.pi / 4 + a), 2)]

    outside = {"title": "Outside", "text": "Imagined: the video has no outside view", "secs": 8, "open": False,
               "from": around(-0.7, 70, 22), "to": around(0.4, 62, 14), "look": [cx, 4, cz], "lookTo": [cx, 3, cz]}
    venue["model"]["tour"] = [outside] + json.loads(tour_file.read_text())
out = HERE / "../data/out/guildhall-final.venue.json"
out.write_text(json.dumps(venue, separators=(",", ":")))
print(out.name, len(parts), "parts", out.stat().st_size // 1024, "KB")

if len(sys.argv) > 3:  # trim the scan to the building, so that nothing blurry sticks out of it
    d = np.fromfile(sys.argv[2], dtype=[("pos", "<f4", 3), ("scale", "<f4", 3), ("rgba", "u1", 4), ("rot", "u1", 4)])
    x, y, z = d["pos"].T
    u, v = (-x + z) / math.sqrt(2), (x + z) / math.sqrt(2)
    r = d["scale"].max(1)
    keep = (u > U0 + 0.05) & (u < U1 - 0.05) & (v > -W1 + 0.05) & (v < -W0 - 0.05) & (y > -0.2) & (y < H_IN) & (r < 2.5)
    d[keep].tofile(sys.argv[3])
    print("scan:", len(d), "->", int(keep.sum()))
