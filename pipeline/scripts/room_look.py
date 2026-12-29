"""What the room looks like, so that the app can build it cleanly: a frame facing each side is picked from the video and
a local vision model says what stands there (doors, windows, pillars, furniture) and what colour things are.

    python room_look.py <video> <tour.json> <measured size json> <out look.json> [--rotate left] [--start 0]

Positions come out in metres along each wall. A side the camera never faced is listed in "imagined"; the app fills it in.
Needs the language model server on 127.0.0.1:11435 (video_to_event.ps1 starts it).
"""
import argparse
import base64
import io
import json
import math
from pathlib import Path

URL = "http://127.0.0.1:11435"
MODEL = "qwen3.5:9b"
SIDES = {"north": 0, "east": 90, "south": 180, "west": 270}
KINDS = ["door", "window", "gate", "grille", "stairs", "pillar", "cabinet", "table", "chair", "plant", "bookcase", "tv",
         "painting", "clock", "curtain", "sofa", "bed", "box", "sign"]
# flat on a wall: their picture is cut out of the video and put on the wall as it looked
FLAT = {"door", "window", "gate", "painting", "clock", "curtain", "tv", "sign"}
HFOV = 75  # across a phone's picture held sideways, degrees
ASK = ("This photo looks straight at one side of a room. List what stands on or against that wall, largest first: doors, windows, gates, "
       "grilles, stairs, pillars, cabinets, tables, plants and so on. Ignore vehicles and people. left and right are where the object "
       "starts and ends across the photo, 0 = left edge, 1000 = right edge; top and bottom are where it starts and ends down the photo, "
       "0 = top edge, 1000 = bottom edge. A wall hanging or ornament is a painting; a signboard or name plate is a sign. "
       "A railing or slats standing on a half wall is a grille whose bottom is the top of the half wall. Colours as #rrggbb.")
OBJECT = {"type": "object", "required": ["kind", "left", "right", "top", "bottom", "color"], "properties": {
    "top": {"type": "integer"}, "bottom": {"type": "integer"},
    "kind": {"type": "string", "enum": KINDS}, "left": {"type": "integer"}, "right": {"type": "integer"}, "color": {"type": "string"}}}
SCHEMA = {"type": "object", "required": ["wallColor", "pillarColor", "floor", "floorColor", "objects"], "properties": {
    "wallColor": {"type": "string"}, "pillarColor": {"type": "string"}, "floor": {"type": "string", "enum": ["checkered tiles", "plain"]},
    "floorColor": {"type": "string"}, "objects": {"type": "array", "items": OBJECT, "maxItems": 10}}}


def facing(path):
    """The compass direction of each [camera, looks at] point of the walk; north is -z."""
    return [math.degrees(math.atan2(look[0] - eye[0], -(look[2] - eye[2]))) % 360 for eye, look in path]


def turn(a, b):
    """The smallest angle from b to a, signed."""
    return (a - b + 180) % 360 - 180


def best_frames(path, most=50):
    """For each side, the point of the walk that looks most squarely at it; sides never looked at are left out."""
    heads = facing(path)
    out = {}
    for side, d in SIDES.items():
        i = min(range(len(heads)), key=lambda i: abs(turn(heads[i], d)))
        if abs(turn(heads[i], d)) <= most:
            out[side] = i
    return out


def place(objects, eye, head, side, width, length, pitch=0.0, shape=9 / 16, height=4.0):
    """Positions across the photo -> metres along the wall, to the right of its middle as seen from inside."""
    d = SIDES[side]
    x, z = eye[0], eye[2]
    # how far the wall is, and how far to the right of the room's middle the camera stands
    far, over = {"north": (z + length / 2, x), "east": (width / 2 - x, z), "south": (length / 2 - z, -x), "west": (x + width / 2, -z)}[side]
    far = max(1.0, far)
    wall = width if side in ("north", "south") else length
    spread = math.tan(math.radians(HFOV / 2))

    def along(u):
        angle = math.atan((u / 1000 - 0.5) * 2 * spread) + math.radians(turn(head, d))
        return max(-wall / 2, min(wall / 2, over + far * math.tan(max(-1.3, min(1.3, angle)))))

    def up(v):
        angle = pitch - math.atan((v / 1000 - 0.5) * 2 * spread * shape)
        return max(0.0, min(height, eye[1] + far * math.tan(angle)))

    out = []
    for o in objects:
        left, right = sorted((max(0, min(1000, o["left"])), max(0, min(1000, o["right"]))))
        # something "as wide as the whole photo" is the model describing the wall itself; a grille really can be
        if right - left < 10 or (right - left > 850 and o["kind"] != "grille"):
            continue
        a, b = along(left), along(right)
        if b - a < 0.15:
            continue
        item = {"kind": o["kind"], "at": round((a + b) / 2, 2), "width": round(b - a, 2), "color": o["color"]}
        # the model often lists one thing twice
        if any(k["kind"] == item["kind"] and abs(k["at"] - item["at"]) < (k["width"] + item["width"]) / 2 * 0.7 for k in out):
            continue
        if "top" in o and "bottom" in o:
            top, bottom = sorted((max(0, min(1000, o["top"])), max(0, min(1000, o["bottom"]))))
            if bottom - top >= 10:
                item["bottom"], item["top"] = round(up(bottom), 2), round(up(top), 2)
                item["box"] = [left, top, right, bottom]
        out.append(item)
    return out


def middle_colour(colours):
    """The colour of middle brightness, so that one wall in shadow or in the sun does not decide."""
    good = [c for c in colours if isinstance(c, str) and len(c) == 7 and c[0] == "#" and all(x in "0123456789abcdefABCDEF" for x in c[1:])]
    good.sort(key=lambda c: sum(int(c[i:i + 2], 16) for i in (1, 3, 5)))
    return good[len(good) // 2] if good else None


def frames(video, picks, count, start, rotate):
    """The picked moments of the video as JPEG bytes. The walk's points are evenly spread over the video."""
    import av

    out = {}
    with av.open(video) as container:
        stream = container.streams.video[0]
        total = float(container.duration or 0) / av.time_base
        for side, i in picks.items():
            t = start + (total - start) * i / max(1, count - 1) * 0.995
            container.seek(int(t / stream.time_base), stream=stream)
            for frame in container.decode(stream):
                if frame.time >= t - 0.05:
                    break
            image = frame.to_image()
            turned = {"left": 90, "right": -90, "half": 180}.get(rotate, 0) + (getattr(frame, "rotation", 0) or 0)
            if turned:
                image = image.rotate(turned, expand=True)
            image.thumbnail((1024, 1024))
            data = io.BytesIO()
            image.save(data, "JPEG", quality=90)
            out[side] = data.getvalue()
    return out


def ask(jpeg):
    import urllib.request

    body = {"model": MODEL, "stream": False, "think": False, "format": SCHEMA, "options": {"temperature": 0, "num_ctx": 4096},
            "messages": [{"role": "user", "content": ASK, "images": [base64.b64encode(jpeg).decode()]}]}
    req = urllib.request.Request(URL + "/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return json.loads(json.load(r)["message"]["content"])


def cut(jpeg, box):
    """The part of the frame inside the box (0..1000 each way), as a small picture for a wall."""
    from PIL import Image

    image = Image.open(io.BytesIO(jpeg))
    w, h = image.size
    part = image.crop((box[0] * w // 1000, box[1] * h // 1000, box[2] * w // 1000, box[3] * h // 1000))
    part.thumbnail((448, 448))
    data = io.BytesIO()
    part.save(data, "JPEG", quality=82)
    return "data:image/jpeg;base64," + base64.b64encode(data.getvalue()).decode()


def build(path, size, picks, answers, pictures=None, middle=None):
    width, height, length = size
    # the walk is put in the middle of the room, as the app does when it repeats it
    # or, when the walls were found in the pictures, the middle between them
    middle = middle or [(max(p[0][a] for p in path) + min(p[0][a] for p in path)) / 2 for a in (0, 2)]
    heads = facing(path)
    walls = {}
    for side, answer in answers.items():
        eye, look = path[picks[side]]
        pitch = math.atan2(look[1] - eye[1], math.hypot(look[0] - eye[0], look[2] - eye[2]))
        shape = 9 / 16
        if pictures:
            from PIL import Image

            w, h = Image.open(io.BytesIO(pictures[side])).size
            shape = h / w
        walls[side] = place(answer["objects"], [eye[0] - middle[0], eye[1], eye[2] - middle[1]], heads[picks[side]], side, width, length,
                            pitch, shape, height)
        for item in walls[side]:
            box = item.pop("box", None)
            if box and pictures and item["kind"] in FLAT:
                item["photo"] = cut(pictures[side], box)
    floors = [a["floor"] for a in answers.values()]
    return {
        "wallColor": middle_colour([a["wallColor"] for a in answers.values()]),
        "pillarColor": middle_colour([a["pillarColor"] for a in answers.values()]),
        "floorColor": middle_colour([a["floorColor"] for a in answers.values()]),
        "floor": "checker" if floors.count("checkered tiles") * 2 > len(floors) else "plain",
        "walls": walls,
        "imagined": [s for s in SIDES if s not in walls],
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("video", "tour", "measured", "out"):
        ap.add_argument(name)
    ap.add_argument("--rotate", choices=["left", "right", "half"])
    ap.add_argument("--start", type=float, default=0)
    args = ap.parse_args()
    read = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))
    path = [point for stop in read(args.tour) for point in stop.get("path", [])]
    picks = best_frames(path)
    answers = {}
    pictures = frames(args.video, picks, len(path), args.start, args.rotate)
    for side, jpeg in pictures.items():
        try:
            answers[side] = ask(jpeg)
        except (OSError, ValueError, KeyError) as e:
            print(f"WARNING: the {side} side could not be read ({e}).")
    if not answers:
        raise SystemExit("No side of the room could be read.")
    measured = read(args.measured)
    result = build(path, measured["estimated_size_m"], picks, answers, pictures, measured.get("middle"))
    Path(args.out).write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
    print(f"Room drawn from {len(answers)} sides: " + ", ".join(f"{s} {len(v)}" for s, v in result["walls"].items()))


if __name__ == "__main__":
    main()
