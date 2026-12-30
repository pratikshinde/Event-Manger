"""The real room, built from simple shapes by Claude looking at pictures from the video.

    python room_builder.py <name.frames.json> <name.quick.json> <out.venue.json>
                           [--size 4.6 4.6 3.2] [--model claude-opus-5-6] [--rounds 1]

The room is first turned so that its walls run along the axes (from the depth in the pictures, photo_depth.py), and
Claude can ask where a point of a picture is in the room instead of judging by eye.

The pictures (with where each was taken from) go to Anthropic's API, which is charged to the account signed in on this
computer (`ant auth login` or ANTHROPIC_API_KEY). After the first answer the room is drawn from the same spots as the
photos, and Claude is shown the two side by side to correct it. The result opens in the app with Hall > Load venue file.

`--reply <file>` uses a saved answer instead of calling Claude, to test the rest without sending or paying anything.
"""
import argparse
import base64
import io
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

PRICES = {"claude-opus-5-6": (4, 20, 0.2), "claude-sonnet-5-6": (2, 10, 0.1), "claude-fable-5-2": (8, 40, 0.2)}  # $ per million: in, out, cache read
PICTURES, CHECKS, WIDTH = 30, 8, 1024
MEASURES = 15  # how many times Claude may ask for positions in one answer

GUIDE = """You are building a 3D model of one real room or porch from photos taken while walking through it. An event
planner will show decorations in it to customers, who must recognise the place: the walls, doors, windows, gates, grilles,
pillars, beams, stairs, built-in cabinets, ledges, meter boxes, signs, floor pattern and colours. Leave out loose things
that are cleared before a function: vehicles, cycles, helmets, buckets, loose furniture, people.

Coordinates are metres. y is up, the floor is y = 0, the room is centred on x = 0, z = 0. +x is east and -z is north
(north is the way the camera faced at the start, turned to lie along the walls). The room is roughly {width} wide (x),
{length} long (z), {height} high; measure it yourself. The entrance side is +z. Each photo comes with the camera's position, the direction it looks, and its vertical field of
view in degrees: use these to work out where and how big each thing is, and check a thing seen in several photos against
all of them.

Use the measure tool to find where things are: give it pixels of a photo and what each pixel lies on (the floor, a wall
plane you know, or the depth estimate, which is rougher). First find the floor's corners and the wall planes, then place
doors, windows, stairs and furniture. Ask for many points at once.

Answer with one JSON object and nothing else:
{{"floor": [min_x, min_z, max_x, max_z], "parts": [...], "openings": {{"entrance": [], "stage": [], "left": [], "right": []}}, "pillars": [...], "solids": [...]}}

floor: the inside faces of the four outer walls, in the same coordinates as everything else.
pillars: free-standing pillars as [x, z, side], so that decoration is kept clear of them. Draw them as parts too.

parts (colours are "#rrggbb"):
- {{"t":"box","at":[x,y,z],"size":[sx,sy,sz],"ry":radians,"color":c}}  `at` is its centre
- {{"t":"cyl","at":[x,y,z],"r":r,"h":h,"color":c}}
- {{"t":"rod","from":[x,y,z],"to":[x,y,z],"r":r,"color":c}}  rails, pipes
- {{"t":"slab","points":[[x,z],...],"y0":y,"y1":y,"color":c}}  a flat shape given thickness
- {{"t":"tiles","points":[[x,z],...],"y":0.005,"size":metres,"origin":[x,z],"colors":[c1,c2]}}  a checker floor
- {{"t":"bars","from":[x,z],"to":[x,z],"y0":y,"y1":y,"pitch":m,"bar":m,"dir":"v" or "h","color":c}}  grilles, gates, railings
- {{"t":"crop","photo":number,"box":[left,top,right,bottom],"at":[x,y,z],"size":[w,h],"ry":radians}}  a flat picture cut
  from a photo (box as fractions 0..1), for a sign, a carved panel or a door's face. It faces +z when ry is 0, +x when
  ry is pi/2, -z when ry is pi, -x when ry is -pi/2; place it 1-2 cm in front of its wall. At most 12.
The four outer walls need "out":[x,z], the direction they face outwards, so they can be hidden when seen from outside;
so do things fixed on them. Anything overhead needs "roof": true. Build stairs step by step. Where a side was never
filmed, make a plain wall in the room's wall colour.

openings: the doorways and windows on each side ("entrance" +z, "stage" -z, "left" -x, "right" +x), each
{{"type":"door" or "window","fromLeft":m,"width":m,"height":m,"sill":m}}, fromLeft measured along the wall from its left
end as seen from inside.
openings are measured along the walls of your floor rectangle.
solids: what a person cannot walk through, as [x1, z1, x2, z2, thickness]."""


def rays(photo, x, y, w, h):
    """The direction through pixel (x, y) of a w x h picture; one metre of it is one metre along the camera's axis."""
    f, u = (photo[k] / np.linalg.norm(photo[k]) for k in ("forward", "up"))
    tall = math.tan(math.radians(photo["fov"]) / 2)
    across = (np.asarray(x) / w * 2 - 1) * tall * w / h
    down = (1 - np.asarray(y) / h * 2) * tall
    return f + across[..., None] * np.cross(f, u) + down[..., None] * u


def wall_turn(photos):
    """The angle, in radians, to turn the room by so that its walls run along x and z; 0 when it cannot be told."""
    total = np.zeros(90)
    for p in photos:
        d = p.get("depth")
        if d is None:
            continue
        h, w = d.shape
        y, x = np.mgrid[0:h, 0:w]
        at = p["pos"] + rays(p, x + 0.5, y + 0.5, w, h) * d[..., None]
        right = (at[:, 4:] - at[:, :-4])[2:-2]  # a few pixels apart, so the grey steps of the depth picture do not matter
        below = (at[4:] - at[:-4])[:, 2:-2]
        n = np.cross(right, below)
        long = np.linalg.norm(n, axis=-1)
        near = d[2:-2, 2:-2]
        flat = (long > 1e-6) & (np.abs(n[..., 1]) < 0.2 * long) & (near > 0.3) & (near < 6) \
            & (np.linalg.norm(right, axis=-1) < 0.4) & (np.linalg.norm(below, axis=-1) < 0.4)
        angles = np.degrees(np.arctan2(n[..., 2][flat], n[..., 0][flat])) % 90
        total += np.histogram(angles, bins=90, range=(0, 90))[0]
    if total.sum() < 500:
        return 0.0
    smooth = sum(np.roll(total, k) for k in range(-4, 5))
    peak = int(np.argmax(smooth))
    around = np.arange(-7, 8)
    best = peak + 0.5 + float((around * total[(peak + around) % 90]).sum() / total[(peak + around) % 90].sum())
    return -math.radians((best + 45) % 90 - 45)


def floor_scale(photo):
    """What the depth of a picture must be multiplied by for the floor in its lower part to lie at height 0, where the
    camera step found it. The depth model guesses metres from the picture alone and is often well out."""
    d = photo["depth"]
    h, w = d.shape
    y, x = np.mgrid[int(h * 0.7):h, 0:w]
    down = rays(photo, x + 0.5, y + 0.5, w, h)[..., 1]
    near = d[int(h * 0.7):h]
    seen = (down < -0.2) & (near > 0.2)
    if seen.sum() < 200:
        return 1.0
    ratio = float(np.median(-photo["pos"][1] / down[seen] / near[seen]))
    return ratio if 0.6 < ratio < 2 else 1.0


def turn_y(angle, v):
    c, s = math.cos(angle), math.sin(angle)
    return np.array([c * v[0] - s * v[2], v[1], s * v[0] + c * v[2]])


def chosen(frames, info, size):
    """The pictures to send, with their camera places in the room's own coordinates."""
    measured_w, measured_h, measured_l = info["estimated_size_m"]
    width, length, height = size or (measured_w, measured_l, max(measured_h, 3))
    spots = np.array([f["pos"] for f in frames], dtype=float)
    middle = info.get("middle") or ((spots.max(0) + spots.min(0)) / 2)[[0, 2]]
    scale = math.sqrt(width * length / (measured_w * measured_l))
    count = min(PICTURES, len(frames))
    photos = []
    for f in (frames[round(k * (len(frames) - 1) / max(1, count - 1))] for k in range(count)):
        picture = Image.open(io.BytesIO(base64.b64decode(f["image"].split(",", 1)[1]))).convert("RGB")
        picture.thumbnail((WIDTH, WIDTH))
        pos = (np.array(f["pos"], float) - [middle[0], 0, middle[1]]) * scale
        photo = {"image": picture, "pos": pos, "forward": np.array(f["forward"], float), "up": np.array(f["up"], float), "fov": f["fov"]}
        if f.get("depth"):
            grey = Image.open(io.BytesIO(base64.b64decode(f["depth"].split(",", 1)[1]))).convert("L")
            photo["depth"] = np.array(grey, float) / 20 * scale
            photo["depth"] *= floor_scale(photo)
        photos.append(photo)
    angle = wall_turn(photos)
    for photo in photos:
        for k in ("pos", "forward", "up"):
            photo[k] = turn_y(angle, photo[k])
    print(f"walls: the room is turned by {math.degrees(angle):.1f} degrees" if any("depth" in p for p in photos) else "walls: no depth in the pictures, the room is not turned", flush=True)
    return photos, (round(float(width), 2), round(float(length), 2), round(float(height), 2))


def jpeg(picture):
    data = io.BytesIO()
    picture.save(data, "JPEG", quality=82)
    return base64.b64encode(data.getvalue()).decode()


def block(picture):
    return {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": jpeg(picture)}}


def words(text):
    return {"type": "text", "text": text}


def about(number, p):
    at = lambda v: "[" + ", ".join(f"{x:.2f}" for x in v) + "]"
    w, h = p["image"].size
    return words(f"Photo {number} ({w} x {h} pixels): camera at {at(p['pos'])}, looking {at(p['forward'])}, vertical fov {p['fov']:.1f}")


# ---- measuring ----

MEASURE = {
    "name": "measure",
    "description": "Where points of the photos are in the room, in metres [x, y, z]. x and y are pixels of that photo, from its top left.",
    "eager_input_streaming": True,
    "input_schema": {"type": "object", "required": ["points"], "properties": {"points": {"type": "array", "items": {
        "type": "object", "required": ["photo", "x", "y", "on"], "properties": {
            "photo": {"type": "integer"}, "x": {"type": "number"}, "y": {"type": "number"},
            "on": {"type": "string", "enum": ["floor", "x", "y", "z", "depth"], "description": "floor: the point is on the floor. x, y or z: on the plane where that coordinate equals `value`. depth: use the depth estimate."},
            "value": {"type": "number"}}}}}},
}


def locate(photos, q):
    if not isinstance(q, dict) or not isinstance(q.get("photo"), int) or not 0 <= q["photo"] < len(photos) or not all(isinstance(q.get(k), (int, float)) and math.isfinite(q[k]) for k in ("x", "y")):
        return "bad point"
    p = photos[q["photo"]]
    w, h = p["image"].size
    if not (0 <= q["x"] <= w and 0 <= q["y"] <= h):
        return "outside the photo"
    ray = rays(p, q["x"], q["y"], w, h)
    on = q.get("on")
    if on == "depth":
        d = p.get("depth")
        if d is None:
            return "no depth for this photo"
        t = d[min(d.shape[0] - 1, int(q["y"] / h * d.shape[0])), min(d.shape[1] - 1, int(q["x"] / w * d.shape[1]))]
    elif on in ("floor", "x", "y", "z"):
        axis, value = (1, 0) if on == "floor" else ("xyz".index(on), q.get("value"))
        if not num(value):
            return "value is missing"
        if abs(ray[axis]) < 1e-6:
            return "the view runs along that plane"
        t = (value - p["pos"][axis]) / ray[axis]
    else:
        return "unknown kind of point"
    if not 0 < t < 60:
        return "that plane is not in view at this pixel"
    return [round(float(v), 2) for v in p["pos"] + ray * t]


# ---- checking the answer ----

def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and abs(v) < 500


def nums(v, n):
    return isinstance(v, list) and len(v) == n and all(num(x) for x in v)


def colour(v):
    return isinstance(v, str) and len(v) == 7 and v[0] == "#" and all(c in "0123456789abcdefABCDEF" for c in v[1:])


def valid(p):
    if not isinstance(p, dict) or ("out" in p and not nums(p["out"], 2)) or ("ry" in p and not num(p["ry"])):
        return False
    t, c = p.get("t"), colour(p.get("color"))
    pts = isinstance(p.get("points"), list) and 3 <= len(p["points"]) <= 64 and all(nums(q, 2) for q in p["points"])
    high = num(p.get("y0")) and num(p.get("y1")) and p["y1"] > p["y0"]
    positive = lambda *k: all(num(p.get(x)) and p[x] > 0 for x in k)
    if t == "box":
        return c and nums(p.get("at"), 3) and nums(p.get("size"), 3)
    if t == "cyl":
        return c and nums(p.get("at"), 3) and positive("r", "h")
    if t == "rod":
        return c and nums(p.get("from"), 3) and nums(p.get("to"), 3) and positive("r")
    if t == "slab":
        return c and pts and high
    if t == "tiles":
        return pts and num(p.get("y")) and positive("size") and p["size"] > 0.05 and nums(p.get("origin"), 2) and isinstance(p.get("colors"), list) and len(p["colors"]) == 2 and all(map(colour, p["colors"]))
    if t == "bars":
        return c and nums(p.get("from"), 2) and nums(p.get("to"), 2) and high and positive("pitch", "bar") and p["pitch"] >= 0.03 and p.get("dir") in ("v", "h")
    if t == "crop":
        return nums(p.get("at"), 3) and nums(p.get("size"), 2) and nums(p.get("box"), 4) and isinstance(p.get("photo"), int)
    return False


def read_reply(text):
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        raise ValueError("the answer holds no JSON")
    return json.loads(text[start:end + 1])


def moved(part, dx, dz):
    """A part shifted over the floor."""
    out = dict(part)
    for k in ("at", "from", "to"):
        if k in out:
            v = out[k]
            out[k] = [v[0] - dx, v[1] - dz] if len(v) == 2 else [v[0] - dx, v[1], v[2] - dz]
    if "points" in out:
        out["points"] = [[x - dx, z - dz] for x, z in out["points"]]
    if "origin" in out:
        out["origin"] = [out["origin"][0] - dx, out["origin"][1] - dz]
    return out


def venue(reply, photos, size):
    """A venue file from the answer: only well formed parts get through. The app's hall is centred, so the room is
    moved to put the middle of its floor at 0, 0; returns (venue, that middle)."""
    width, length, height = size
    dx = dz = 0.0
    floor = reply.get("floor")
    if nums(floor, 4) and 2 <= floor[2] - floor[0] <= 60 and 2 <= floor[3] - floor[1] <= 60:
        dx, dz = (floor[0] + floor[2]) / 2, (floor[1] + floor[3]) / 2
        width, length = round(max(3, floor[2] - floor[0]), 2), round(max(3, floor[3] - floor[1]), 2)
    parts, textures = [], {}
    for p in reply.get("parts", [])[:3000]:
        if not valid(p):
            continue
        if p["t"] == "crop":
            if len(textures) >= 12 or not 0 <= p["photo"] < len(photos):
                continue
            picture = photos[p["photo"]]["image"]
            left, top, right, bottom = (min(1, max(0, v)) for v in p["box"])
            if right - left < 0.01 or bottom - top < 0.01:
                continue
            name = f"crop{len(textures)}"
            textures[name] = "data:image/jpeg;base64," + jpeg(picture.crop((round(left * picture.width), round(top * picture.height), round(right * picture.width), round(bottom * picture.height))))
            p = {"t": "picture", "at": p["at"], "size": p["size"], "ry": p.get("ry", 0), "tex": name, **({"out": p["out"]} if "out" in p else {})}
        parts.append(moved(p, dx, dz))
    if not parts:
        raise ValueError("the answer holds no usable part")
    walls = {}
    for side in ("entrance", "stage", "left", "right"):
        along = width if side in ("entrance", "stage") else length
        walls[side] = []
        for n, o in enumerate((reply.get("openings") or {}).get(side, [])[:8]):
            if isinstance(o, dict) and o.get("type") in ("door", "window") and all(num(o.get(k)) for k in ("fromLeft", "width", "height", "sill")) \
                    and o["width"] > 0.2 and o["height"] > 0.2 and o["sill"] >= 0 and o["fromLeft"] >= 0 and o["fromLeft"] + o["width"] <= along and o["sill"] + o["height"] <= height:
                walls[side].append({**{k: o[k] for k in ("type", "fromLeft", "width", "height", "sill")}, "name": f"{o['type'].title()} {n + 1}", **({"style": "closed"} if o["type"] == "door" else {})})
    solids = [[s[0] - dx, s[1] - dz, s[2] - dx, s[3] - dz, s[4]] for s in reply.get("solids", [])[:800] if nums(s, 5)]
    pillars = []
    for q in reply.get("pillars", [])[:20]:
        if nums(q, 3) and 0.1 <= q[2] <= 3:
            x, y = q[0] - dx + width / 2, length / 2 - (q[1] - dz)  # the app measures these from the left and entrance walls
            if 0 <= x <= width and 0 <= y <= length:
                pillars.append({"x": round(x, 2), "y": round(y, 2), "size": q[2]})
    return {"name": "Your room", "size": {"width": width, "length": length, "height": height}, "walls": walls, "pillars": pillars, "fixtures": [],
            "model": {"textures": textures, "parts": parts, "solids": solids, "lights": [[0, height - 0.3, 0]]}}, (dx, dz)


# ---- drawing the answer from where a photo was taken ----

def turned(ry, v):
    c, s = math.cos(ry), math.sin(ry)
    return np.array([v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c])


def hexed(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def box_faces(centre, size, ry, c):
    h = np.array(size, float) / 2
    corner = lambda x, y, z: np.array(centre, float) + turned(ry, [x * h[0], y * h[1], z * h[2]])
    for axis in range(3):
        a, b = [i for i in range(3) if i != axis]
        for side in (-1, 1):
            quad = []
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                q = [0, 0, 0]
                q[axis], q[a], q[b] = side, u, v
                quad.append(corner(*q))
            yield quad, tuple(int(x * (1.0, 0.92, 0.82)[axis]) for x in c)


def faces(part, textures):
    """(corners, colour) for every face of a part."""
    t = part["t"]
    if t == "box":
        yield from box_faces(part["at"], part["size"], part.get("ry", 0), hexed(part["color"]))
    elif t == "cyl":
        x, y, z = part["at"]
        yield from box_faces((x, y, z), (part["r"] * 1.8, part["h"], part["r"] * 1.8), 0, hexed(part["color"]))
    elif t == "rod":
        a, b = np.array(part["from"], float), np.array(part["to"], float)
        side = np.array([0, max(part["r"], 0.015), 0])
        yield [a - side, b - side, b + side, a + side], hexed(part["color"])
    elif t == "slab":
        low = [np.array([x, part["y0"], z]) for x, z in part["points"]]
        high = [np.array([x, part["y1"], z]) for x, z in part["points"]]
        c = hexed(part["color"])
        yield high, c
        for i in range(len(low)):
            j = (i + 1) % len(low)
            yield [low[i], low[j], high[j], high[i]], tuple(int(v * 0.85) for v in c)
    elif t == "tiles":
        pts = np.array(part["points"], float)
        s, (ox, oz) = max(part["size"], 0.15), part["origin"]
        for i in range(math.floor((pts[:, 0].min() - ox) / s), math.ceil((pts[:, 0].max() - ox) / s)):
            for k in range(math.floor((pts[:, 1].min() - oz) / s), math.ceil((pts[:, 1].max() - oz) / s)):
                x0, x1 = max(ox + i * s, pts[:, 0].min()), min(ox + (i + 1) * s, pts[:, 0].max())
                z0, z1 = max(oz + k * s, pts[:, 1].min()), min(oz + (k + 1) * s, pts[:, 1].max())
                yield [np.array([x, part["y"], z]) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))], hexed(part["colors"][(i + k) % 2])
    elif t == "bars":
        (ax, az), (bx, bz) = part["from"], part["to"]
        run, y0, y1, bar, c = math.hypot(bx - ax, bz - az), part["y0"], part["y1"], part["bar"], hexed(part["color"])
        ry = math.atan2(-(bz - az), bx - ax)
        if part["dir"] == "v":
            for i in range(min(200, int(run / part["pitch"]) + 1)):
                f = i * part["pitch"] / max(run, 1e-6)
                yield from box_faces((ax + (bx - ax) * f, (y0 + y1) / 2, az + (bz - az) * f), (bar, y1 - y0, bar), ry, c)
        else:
            for i in range(min(200, int((y1 - y0) / part["pitch"]) + 1)):
                yield from box_faces(((ax + bx) / 2, y0 + i * part["pitch"], (az + bz) / 2), (run, bar, bar), ry, c)
    elif t == "picture":
        w, h = part["size"]
        picture = Image.open(io.BytesIO(base64.b64decode(textures[part["tex"]].split(",", 1)[1]))).convert("RGB")
        n = 6  # in small squares of the picture's own colours, which is enough to check size and place
        small = picture.resize((n, n))
        at = lambda u, v: np.array(part["at"], float) + turned(part.get("ry", 0), [(u - 0.5) * w, (0.5 - v) * h, 0])
        for i in range(n):
            for k in range(n):
                yield [at(i / n, k / n), at((i + 1) / n, k / n), at((i + 1) / n, (k + 1) / n), at(i / n, (k + 1) / n)], small.getpixel((i, k))


def split(quad, step=0.5):
    """A big four-cornered face in small ones, so that the far-to-near order of drawing comes out right."""
    if len(quad) != 4:
        yield quad
        return
    a, b, c, d = quad
    nu, nv = (min(14, max(1, math.ceil(np.linalg.norm(e) / step))) for e in (b - a, d - a))
    at = lambda u, v: (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
    for i in range(nu):
        for k in range(nv):
            yield [at(i / nu, k / nv), at((i + 1) / nu, k / nv), at((i + 1) / nu, (k + 1) / nv), at(i / nu, (k + 1) / nv)]


def draw(model, photo, middle=(0, 0)):
    w, h = photo["image"].size
    f = photo["forward"] / np.linalg.norm(photo["forward"])
    u = photo["up"] / np.linalg.norm(photo["up"])
    r = np.cross(f, u)
    focal = h / 2 / math.tan(math.radians(photo["fov"]) / 2)
    drawn = []
    for part in model["parts"]:
        for quad, c in faces(part, model["textures"]):
            for piece in split(quad):
                eye = photo["pos"] - [middle[0], 0, middle[1]]
                seen = [np.array([(q - eye) @ r, (q - eye) @ u, (q - eye) @ f]) for q in piece]
                cut = []  # the part of the face in front of the camera
                for i, p in enumerate(seen):
                    q = seen[(i + 1) % len(seen)]
                    if p[2] > 0.1:
                        cut.append(p)
                    if (p[2] > 0.1) != (q[2] > 0.1):
                        cut.append(p + (q - p) * ((0.1 - p[2]) / (q[2] - p[2])))
                if len(cut) >= 3:
                    drawn.append((float(np.mean([np.linalg.norm(p) for p in cut])), [(w / 2 + focal * p[0] / p[2], h / 2 - focal * p[1] / p[2]) for p in cut], c))
    picture = Image.new("RGB", (w, h), (20, 20, 20))
    pen = ImageDraw.Draw(picture)
    for _, shape, c in sorted(drawn, key=lambda d: -d[0]):
        pen.polygon(shape, fill=c)
    return picture


# ---- asking Claude ----

def price(model, usage):
    into, out, cached = PRICES[model]
    written = getattr(usage, "cache_creation_input_tokens", 0) or 0
    read = getattr(usage, "cache_read_input_tokens", 0) or 0
    return ((usage.input_tokens + 1.25 * written) * into + read * cached + usage.output_tokens * out) / 1e6


def ask(client, model, messages, photos, spent, limit):
    """One answer, after as much measuring as Claude asks for. The turns are added to `messages`; `spent` is a list
    whose one number is the cost so far. Streamed, because the answer is long."""
    for turn in range(MEASURES + 3):
        if spent[0] >= limit:
            raise SystemExit(f"Stopped: the cost limit of ${limit:.2f} was reached. Raise it with --max-cost.")
        with client.messages.stream(model=model, max_tokens=64000, messages=messages, tools=[MEASURE], output_config={"effort": "high"}) as stream:
            message = stream.get_final_message()
        spent[0] += price(model, message.usage)
        if message.stop_reason == "refusal":
            raise SystemExit("Claude declined this request.")
        if message.stop_reason == "max_tokens":
            raise SystemExit("The answer was cut off before the room was complete.")
        messages.append({"role": "assistant", "content": message.content})
        calls = [b for b in message.content if b.type == "tool_use"]
        if not calls:
            return "".join(b.text for b in message.content if b.type == "text")
        results = []
        for call in calls:
            points = call.input.get("points") if isinstance(call.input, dict) else None
            if turn >= MEASURES:
                answer = "No more measuring: answer with the JSON object now."
            elif not isinstance(points, list):
                answer = "points must be a list"
            else:
                answer = json.dumps([locate(photos, q) for q in points[:80]])
            results.append({"type": "tool_result", "tool_use_id": call.id, "content": answer})
        messages.append({"role": "user", "content": results})
        print(f"  measuring (${spent[0]:.2f} so far)", flush=True)
    raise SystemExit("Claude kept measuring and never answered.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("frames", "measured", "out"):
        ap.add_argument(name)
    ap.add_argument("--size", nargs=3, type=float, metavar=("WIDTH", "LENGTH", "HEIGHT"))
    ap.add_argument("--model", default="claude-opus-5-6", choices=sorted(PRICES))
    ap.add_argument("--rounds", type=int, default=1, help="how many times Claude compares its room with the photos")
    ap.add_argument("--reply")
    ap.add_argument("--max-cost", type=float, default=4.0, help="stop asking once this many dollars have been spent")
    args = ap.parse_args()
    read = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))
    photos, size = chosen(read(args.frames), read(args.measured), args.size)
    content = [words(GUIDE.format(width=f"{size[0]} m", length=f"{size[1]} m", height=f"{size[2]} m"))]
    for n, p in enumerate(photos):
        content += [about(n, p), block(p["image"])]
    content[-1]["cache_control"] = {"type": "ephemeral"}  # the pictures are sent again with every turn: cheaper cached
    messages = [{"role": "user", "content": content}]
    client = None
    if not args.reply:
        import anthropic

        client = anthropic.Anthropic()
    spent = [0.0]
    result = None
    for turn in range(args.rounds + 1):
        print(f"{'building' if turn == 0 else f'correction {turn}'}: {len(photos)} photos, {args.model}", flush=True)
        if args.reply:
            text = Path(args.reply).read_text(encoding="utf-8")
        else:
            try:
                text = ask(client, args.model, messages, photos, spent, args.max_cost)
            except anthropic.AuthenticationError:
                raise SystemExit("Claude did not accept the sign-in. Run `ant auth login` or set ANTHROPIC_API_KEY.")
            except (anthropic.APIError, TypeError) as e:  # TypeError: the library found no key at all
                if result is None:
                    raise SystemExit(f"Claude could not be reached: {e}")
                print(f"WARNING: the correction failed ({e}); the earlier room is kept.")
                break
            except SystemExit as e:
                if result is None:
                    raise
                print(f"WARNING: {e} The earlier room is kept.")
                break
            print(f"  ${spent[0]:.2f} spent so far", flush=True)
        try:
            result, middle = venue(read_reply(text), photos, size)
        except (ValueError, AttributeError, TypeError) as e:
            if result is None:
                raise SystemExit(f"The answer could not be used: {e}")
            print(f"WARNING: the correction could not be used ({e}); the earlier room is kept.")
            break
        Path(args.out).write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
        print(f"  {len(result['model']['parts'])} parts -> {args.out}")
        if turn == args.rounds or args.reply:
            break
        # the same spots, drawn from the answer, for Claude to compare with the photos
        check = [words("Here is your room drawn from where some of the photos were taken (plain shading, pictures shown roughly). "
                       "Compare each with its photo: what is missing, misplaced, the wrong size or colour, or in the way? "
                       "Answer with the whole corrected JSON object and nothing else.")]
        for k in range(min(CHECKS, len(photos))):
            n = round(k * (len(photos) - 1) / max(1, min(CHECKS, len(photos)) - 1))
            check += [words(f"Your room from photo {n}'s spot:"), block(draw(result["model"], photos[n], middle))]
        messages.append({"role": "user", "content": check})


if __name__ == "__main__":
    main()
