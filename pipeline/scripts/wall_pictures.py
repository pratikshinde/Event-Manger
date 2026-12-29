"""A flat picture of each wall, cut from the video, to put on the drawn room.

    python wall_pictures.py <name.frames.json> <name.quick.json> <name.look.json>

Each spot of a wall is looked up in the pictures that saw it, straight on where possible, and left out where something
stood nearer in that picture (so a cycle does not get painted onto the wall behind it). What no picture saw is left in
the wall's colour. The pictures are added to the look file as `surfaces`; a wall hardly seen gets none. The floor is
left drawn: its tiles come out cleaner that way.
"""
import base64
import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

PER_METRE = 120
SIDES = ("north", "east", "south", "west")
SEEN_ENOUGH = 0.15
EDGE = 6  # pixels at the rim of a picture, where straightening the lens leaves black


def load(photo):
    raw = lambda s: Image.open(io.BytesIO(base64.b64decode(s.split(",", 1)[1])))
    f, u = (np.array(photo[k], dtype=float) / np.linalg.norm(photo[k]) for k in ("forward", "up"))
    image = np.asarray(raw(photo["image"]).convert("RGB"), dtype=np.float32)
    depth = np.asarray(raw(photo["depth"]), dtype=np.float32) / 20
    tall = np.tan(np.radians(photo["fov"]) / 2)
    return np.array(photo["pos"], dtype=float), f, u, np.cross(f, u), tall, image, depth


def surface(side, width, height, length, middle):
    """The points of one surface, row by row from the top, and the direction out of the room."""
    mx, mz = middle
    along = width if side in ("north", "south") else length
    a, y = np.meshgrid(np.arange(0.5, along * PER_METRE) / PER_METRE - along / 2,
                       height - np.arange(0.5, height * PER_METRE) / PER_METRE)
    out = {"north": (0, 0, -1), "east": (1, 0, 0), "south": (0, 0, 1), "west": (-1, 0, 0)}[side]
    out = np.array(out, dtype=float)
    right = np.array([-out[2], 0, out[0]])  # to the right of someone facing the wall
    half = (length if side in ("north", "south") else width) / 2
    centre = np.array([mx, 0, mz]) + out * half
    return centre + a[..., None] * right + y[..., None] * np.array([0, 1.0, 0]), out


def paint(points, out, shots):
    h, w = points.shape[:2]
    colour, best = np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.float32)
    for pos, f, u, r, tall, image, depth in shots:
        d = points - pos
        z = d @ f
        ih, iw = image.shape[:2]
        with np.errstate(divide="ignore", invalid="ignore"):
            across = (d @ r) / z / (tall * iw / ih)
            down = (d @ u) / z / tall
        px, py = (across + 1) / 2 * (iw - 1), (1 - down) / 2 * (ih - 1)
        inside = (z > 0.3) & (px >= EDGE) & (px <= iw - 1 - EDGE) & (py >= EDGE) & (py <= ih - 1 - EDGE)
        if not inside.any():
            continue
        px, py = np.where(inside, px, 0), np.where(inside, py, 0)
        dh, dw = depth.shape
        far = depth[(py / ih * dh).astype(int), (px / iw * dw).astype(int)]
        clear = far > z - (0.3 + 0.08 * z)  # nothing nearer than this spot in that picture
        dist = np.linalg.norm(d, axis=-1)
        # straight on, near, and in the middle of the picture, where the lens bends least
        centred = 1 - 0.5 * np.maximum(np.abs(px / iw * 2 - 1), np.abs(py / ih * 2 - 1))
        score = np.where(inside & clear, np.clip(d @ out / dist, 0, 1) ** 2 / np.maximum(dist, 1) * centred, 0)
        better = score > np.maximum(best, 0.01)
        x0, y0 = px.astype(int), py.astype(int)
        x1, y1 = np.minimum(x0 + 1, iw - 1), np.minimum(y0 + 1, ih - 1)
        fx, fy = (px - x0)[..., None], (py - y0)[..., None]
        sample = ((image[y0, x0] * (1 - fx) + image[y0, x1] * fx) * (1 - fy) + (image[y1, x0] * (1 - fx) + image[y1, x1] * fx) * fy)
        better &= sample.sum(-1) > 12  # black left by straightening the lens
        colour[better], best[better] = sample[better], score[better]
    return colour, best > 0


def blend(colour, seen, plain):
    """What was seen over the wall's colour: stray specks dropped and torn edges faded, the rest left sharp."""
    mask = Image.fromarray((seen * 255).astype(np.uint8))
    mask = mask.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(9))  # specks and threads go
    soft = np.asarray(mask.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(5)), np.float32) / 255
    soft = (soft * seen)[..., None]
    return Image.fromarray((colour * soft + np.array(plain) * (1 - soft)).astype(np.uint8))


def main():
    read = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))
    photos, info, look = read(sys.argv[1]), read(sys.argv[2]), read(sys.argv[3])
    if not photos:
        return
    width, height, length = info["estimated_size_m"]
    height = max(height, 3)  # the app draws no room lower than this
    shots = [load(p) for p in photos]
    spots = np.array([s[0] for s in shots])
    middle = info.get("middle") or ((spots.max(0) + spots.min(0)) / 2)[[0, 2]]
    paint_colour = look.get("wallColor", "#d6d4c8")
    plain = [int(paint_colour[i:i + 2], 16) for i in (1, 3, 5)]
    look["surfaces"] = {}
    for side in SIDES:
        colour, seen = paint(*surface(side, width, height, length, middle), shots)
        print(f"{side} wall: {seen.mean() * 100:.0f}% seen")
        if seen.mean() < SEEN_ENOUGH:
            continue
        data = io.BytesIO()
        blend(colour, seen, plain).save(data, "JPEG", quality=80)
        look["surfaces"][side] = "data:image/jpeg;base64," + base64.b64encode(data.getvalue()).decode()
    Path(sys.argv[3]).write_text(json.dumps(look, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
