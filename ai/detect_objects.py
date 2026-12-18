#!/usr/bin/env python
"""Finds the things that make a space what it is (gate, doors, windows, pillars, stairs, cabinets) in video frames,
with a box around each, using the local vision model. It does NOT say where they are in metres: that comes from the
camera positions (pipeline/scripts/lift_objects.py). It only says what is in the picture and where in the picture.

Needs the model server (see README): OLLAMA_MODELS=ai/ollama OLLAMA_HOST=127.0.0.1:11435 ollama serve

Usage: python detect_objects.py --frames <folder of frames> --model-txt <COLMAP model exported as TXT> --out detections.json [--count 24]
Frame names in the COLMAP model (00001.jpg, ...) are matched to the sorted frames in the folder, in order.
"""
import argparse
import base64
import glob
import io
import json
import os
import time
import urllib.error
import urllib.request

from PIL import Image

URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11435")
MODEL = os.environ.get("VISION_MODEL", "qwen3.5:9b")
LABELS = ["gate", "door", "window", "grille", "pillar", "stairs", "cabinet", "archway"]

STRUCTURE = {"gate": "gate", "door": "door", "doors": "door", "doorway": "door", "window": "window", "windows": "window", "grille": "grille",
             "pillar": "pillar", "column": "pillar", "stairs": "stairs", "staircase": "stairs", "archway": "archway", "arch": "archway",
             "cabinet": "cabinet", "sideboard": "cabinet", "cupboard": "cabinet", "dresser": "cabinet", "chest of drawers": "cabinet"}
# words in what the model calls a piece of furniture -> the kind the viewer can draw (first match wins)
KINDS = [("mandap", "mandap"), ("canopy", "mandap"), ("pavilion", "mandap"), ("stage", "stage"), ("dais", "stage"), ("platform", "stage"),
         ("backdrop", "stage"), ("flower arch", "arch"), ("arch", "arch"), ("aisle", "rug"), ("runner", "rug"),
         ("fireplace", "fireplace"), ("hearth", "fireplace"), ("chimney", "fireplace"), ("grandfather", "clock"), ("clock", "clock"),
         ("chandelier", "chandelier"), ("light fitting", "chandelier"), ("candelabra", "lamp"), ("candlestick", "lamp"), ("lamp", "lamp"),
         ("bookcase", "bookcase"), ("bookshelf", "bookcase"), ("shelf", "bookcase"), ("piano", "piano"), ("armchair", "armchair"),
         ("sofa", "sofa"), ("couch", "sofa"), ("settee", "sofa"), ("bed", "bed"), ("desk", "desk"), ("table", "table"), ("chair", "chair"),
         ("bench", "bench"), ("stool", "bench"), ("mirror", "mirror"), ("painting", "painting"), ("picture", "painting"),
         ("artwork", "painting"), ("poster", "painting"), ("frame", "painting"), ("map", "painting"), ("rug", "rug"), ("carpet", "rug"),
         ("curtain", "curtain"), ("drape", "curtain"), ("plant", "plant"), ("tv", "tv"), ("television", "tv"), ("screen", "tv")]
SKIP = ("person", "people", "man", "woman", "visitor", "child", "cup", "plate", "glass", "bottle", "book", "bag", "bucket", "helmet",
        "mop", "bicycle", "bike", "candle", "vase", "bowl", "cutlery", "napkin", "sign", "label", "switch", "socket", "extinguisher")


def normalise(name):
    """What the model called it -> ('structure', label) or ('item', kind) or None to ignore."""
    t = str(name or "").lower().strip()
    if not t or any(w in t for w in SKIP):
        return None
    if t in STRUCTURE:
        return "structure", STRUCTURE[t]
    if "chair" in t and any(w in t for w in ("rows", "block", "section", "seating", "chairs", "group")):
        return "item", "chairs"  # a whole block of seating as one box
    for word, kind in KINDS:
        if word in t:
            return "item", kind
    for word, label in STRUCTURE.items():
        if word in t:
            return "structure", label
    return None


PROMPT = """This is one frame from a walk-through video of a room. List everything clearly visible that makes the room what it is, each with a tight box around the WHOLE object, in thousandths of the picture: [x_left, y_top, x_right, y_bottom], each 0 to 1000.
Structure: gate, door, window, grille (bars), pillar (a column standing in the room), stairs, archway.
Event decoration: stage or dais with its flower backdrop, mandap (canopy on four pillars), flower arch, carpet or aisle runner, drapes. For seating: box each whole BLOCK of chair rows as ONE object named "block of chair rows" (the left block and the right block separately), and ALSO box the single chair nearest to the camera as "chair" (it gives the size of a chair).
Furniture and features: table, chair (each chair separately), sofa, armchair, bed, fireplace, bookcase or cabinet or sideboard, piano, clock, painting or framed picture, mirror, chandelier, lamp, rug, curtain, plant, TV, desk, bench.
Use a short plain name for each, such as "dining table", "chair", "fireplace", "grandfather clock", "framed picture", "chandelier".
Do NOT list small things (cups, plates, books, bottles, candles, bags), people, or parts of the wall or floor.
Reply with JSON only, one short array per object, at most 14 objects, the most important first:
{"objects": [["dining table", 120, 400, 640, 700], ["chair", 300, 450, 380, 650]]}
If there is nothing, reply {"objects": []}."""


def registered_names(model_txt):
    names = []
    lines = [l for l in open(os.path.join(model_txt, "images.txt")) if not l.startswith("#")]
    for head in lines[::2]:
        names.append(head.split()[9])
    return sorted(names)


def encode(path, side=896):
    im = Image.open(path).convert("RGB")
    im.thumbnail((side, side))
    b = io.BytesIO()
    im.save(b, "JPEG", quality=88)
    return base64.b64encode(b.getvalue()).decode()


def box_colour(img, x1, y1, x2, y2):
    """The middle of the box, as one colour read from the picture itself: cheaper and more exact than asking the model."""
    w, h = img.size
    cx, cy, bw, bh = (x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / 4, (y2 - y1) / 4
    crop = img.crop((int((cx - bw) * w), int((cy - bh) * h), max(int((cx + bw) * w), int((cx - bw) * w) + 1), max(int((cy + bh) * h), int((cy - bh) * h) + 1)))
    raw = crop.resize((8, 8)).tobytes()
    r, g, b = (sorted(raw[i::3])[len(raw) // 6] for i in range(3))
    return "#%02x%02x%02x" % (r, g, b)


class Pairs(list):
    """a JSON object read as a list of (key, value), so that a repeated key (many "chair") is not lost"""


def objects_from(content):
    """The model answers with arrays, or sometimes with {"chair": [box], "chair": [box]}: take either form."""
    try:
        data = json.loads(content, object_pairs_hook=Pairs)
    except ValueError:
        # cut off at the length cap: keep everything up to the last whole box and close the brackets
        cut = content[: content.rfind("]") + 1]
        for tail in ("]}", "}]}"):
            try:
                data = json.loads(cut + tail, object_pairs_hook=Pairs)
                break
            except ValueError:
                continue
        else:
            return []
    items = next((v for k, v in data if k == "objects"), []) if isinstance(data, Pairs) else []
    out = []
    for it in items if isinstance(items, list) else []:
        if isinstance(it, Pairs):
            d = dict(it)
            if "box" in d:
                out.append({"name": d.get("name") or d.get("label"), "box": d["box"], "colour": d.get("colour")})
            else:
                out += [{"name": k, "box": v} for k, v in it if isinstance(v, list) and len(v) == 4]
        elif isinstance(it, list) and len(it) >= 5:
            out.append({"name": it[0], "box": it[1:5]})
    return out


def ask(image_b64):
    body = {"model": MODEL, "stream": False, "think": False, "format": "json",
            "options": {"temperature": 0, "seed": 7, "num_ctx": 4096, "num_predict": 480},
            "messages": [{"role": "user", "content": PROMPT, "images": [image_b64]}]}
    for attempt in range(2):
        if attempt:  # the model got stuck repeating itself (the same answer would come back): loosen it up and ask once more
            body["options"].update({"temperature": 0.5, "seed": 11, "repeat_penalty": 1.15})
        try:
            req = urllib.request.Request(URL + "/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
            r = json.load(urllib.request.urlopen(req, timeout=600))
            return objects_from(r["message"]["content"])
        except urllib.error.HTTPError as e:
            print(f"  model server said {e.code} ({'stuck repeating' if e.code == 500 else 'error'}), asking again", flush=True)
        except Exception:
            return []
    return []


ROOM_PROMPT = """These frames are from one walk-through video of a room or covered entrance. Reply with JSON only:
{"floor": "checker|plain|wood|carpet|stone|other", "pillar_colour": "a colour word, or none", "wall_colour": "a colour word"}"""


def room_look(files, n=4):
    pick = [files[i] for i in range(0, len(files), max(1, len(files) // n))][:n]
    body = {"model": MODEL, "stream": False, "think": False, "format": "json", "options": {"temperature": 0, "seed": 7, "num_ctx": 4096},
            "messages": [{"role": "user", "content": ROOM_PROMPT, "images": [encode(p, 640) for p in pick]}]}
    req = urllib.request.Request(URL + "/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        return json.loads(json.load(urllib.request.urlopen(req, timeout=600))["message"]["content"])
    except Exception:
        return {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames", required=True)
    ap.add_argument("--model-txt", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--count", type=int, default=20)
    a = ap.parse_args()

    files = sorted(glob.glob(os.path.join(a.frames, "*.jpg")) + glob.glob(os.path.join(a.frames, "*.png")))
    names = registered_names(a.model_txt)
    step = max(1, len(names) // a.count)
    chosen = names[::step][: a.count]
    out, t0 = [], time.time()
    for n in chosen:
        idx = int(os.path.splitext(n)[0]) - 1  # the pipeline numbers frames 00001.. in sorted order
        if idx >= len(files):
            continue
        objs = []
        img = Image.open(files[idx]).convert("RGB")
        for o in ask(encode(files[idx])):
            box = o.get("box")
            norm = normalise(o.get("name") or o.get("label"))
            if norm and isinstance(box, list) and len(box) == 4:
                try:
                    x1, y1, x2, y2 = [max(0.0, min(1000.0, float(v))) / 1000 for v in box]
                except (TypeError, ValueError):
                    continue
                if x2 - x1 > 0.02 and y2 - y1 > 0.02:
                    o["colour"] = o.get("colour") or box_colour(img, x1, y1, x2, y2)
                    if norm[0] == "structure":
                        objs.append({"label": norm[1], "box": [x1, y1, x2, y2], "colour": o.get("colour"), "style": None})
                    else:
                        objs.append({"label": "item", "kind": norm[1], "name": str(o.get("name"))[:40], "box": [x1, y1, x2, y2],
                                     "colour": o.get("colour"), "style": None})
        out.append({"image": n, "frame": os.path.basename(files[idx]), "objects": objs})
        print(f"{n}: {', '.join((o.get('kind') or o['label']) for o in objs) or '-'}", flush=True)
    room = room_look(files)
    print("room:", room)
    json.dump({"model": MODEL, "seconds": round(time.time() - t0), "room": room, "frames": out}, open(a.out, "w"), indent=1)
    print(f"{len(out)} frames in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
