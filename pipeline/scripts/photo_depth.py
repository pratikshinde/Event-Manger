"""How far away everything in each real picture is, so that real pillars and walls can stand in front of the decoration.

    python photo_depth.py <name.photos.json> [<name.quick.json>]

A depth model guesses metres from the picture alone; the points whose distance the camera step measured correct its scale.
Writes `depth` (a small grey PNG, grey value / 20 = metres) into each photo, in place of `samples`.

With the room measurement given, its size is corrected to the walls seen in the pictures: the camera step alone takes in
everywhere the walk went and could see to, such as the road outside an open gate.
"""
import base64
import io
import json
import sys
from pathlib import Path

import numpy as np

MODEL = Path(__file__).resolve().parents[2] / "ai" / "models" / "depth-anything-v2-metric-indoor-small"
SIZE = (192, 108)
LARGEST = 14  # the pictures see only about this far: a bigger hall keeps the camera step's size


def points(photo, depth):
    """Where the things in a picture are, on the floor plan: those between knee and head height."""
    f, u = (np.array(photo[k], dtype=float) / np.linalg.norm(photo[k]) for k in ("forward", "up"))
    r = np.cross(f, u)
    h, w = depth.shape
    step = max(1, w // 96)
    y, x = np.mgrid[0:h:step, 0:w:step]
    tall = np.tan(np.radians(photo["fov"]) / 2)
    across = (((x + 0.5) / w) * 2 - 1) * tall * w / h
    down = (1 - ((y + 0.5) / h) * 2) * tall
    d = depth[y, x]
    at = np.array(photo["pos"]) + (f + across[..., None] * r + down[..., None] * u) * d[..., None]
    keep = (d > 0.3) & (d < 8) & (at[..., 1] > 0.5) & (at[..., 1] < 2.5)
    return at[keep][:, [0, 2]]


def walls(photos, found, size):
    """(width, length, middle [x, z]) from the farthest well seen surface on each side of where the camera mostly was."""
    pts = np.concatenate(found)
    centre = np.median(np.array([[p["pos"][0], p["pos"][2]] for p in photos]), axis=0)
    ends = []
    for axis in (0, 1):
        near = pts[np.abs(pts[:, 1 - axis] - centre[1 - axis]) < 2]
        for sign in (-1, 1):
            d = (near[:, axis] - centre[axis]) * sign
            count, edges = np.histogram(d, bins=30, range=(0.8, 6.8))
            if count.max() < 30:
                return None
            ends.append(centre[axis] + sign * edges[np.nonzero(count >= 0.3 * count.max())[0][-1] + 1])
    width, length = ends[1] - ends[0], ends[3] - ends[2]
    middle = [(ends[0] + ends[1]) / 2, (ends[2] + ends[3]) / 2]
    if not (2.5 <= width <= size[0] + 1 and 2.5 <= length <= size[2] + 1):
        return None
    return round(float(width), 1), round(float(length), 1), [round(float(v), 2) for v in middle]


def main():
    import torch
    from PIL import Image
    from transformers import AutoImageProcessor, AutoModelForDepthEstimation

    path = Path(sys.argv[1])
    photos = json.loads(path.read_text(encoding="utf-8"))
    device = "cuda" if torch.cuda.is_available() else "cpu"
    proc = AutoImageProcessor.from_pretrained(MODEL)
    net = AutoModelForDepthEstimation.from_pretrained(MODEL).to(device).eval()
    seen = []
    for photo in photos:
        picture = Image.open(io.BytesIO(base64.b64decode(photo["image"].split(",", 1)[1]))).convert("RGB")
        w, h = picture.size
        with torch.no_grad():
            x = proc(images=picture, return_tensors="pt").to(device)
            depth = proc.post_process_depth_estimation(net(**x), target_sizes=[(h, w)])[0]["predicted_depth"].float().cpu().numpy()
        ratios = [z / depth[int(v * h), int(u * w)] for u, v, z in photo.pop("samples", []) if depth[int(v * h), int(u * w)] > 0.1]
        if len(ratios) >= 20:
            depth = depth * float(np.median(ratios))
        seen.append(points(photo, depth))
        size = SIZE if w >= h else SIZE[::-1]
        small = Image.fromarray(np.clip(depth * 20, 0, 255).astype(np.uint8)).resize(size, Image.NEAREST)
        data = io.BytesIO()
        small.save(data, "PNG")
        photo["depth"] = "data:image/png;base64," + base64.b64encode(data.getvalue()).decode()
    path.write_text(json.dumps(photos, separators=(",", ":")), encoding="utf-8")
    print(f"depth worked out for {len(photos)} pictures")
    if len(sys.argv) > 2 and photos:
        measured = Path(sys.argv[2])
        info = json.loads(measured.read_text(encoding="utf-8"))
        size = info["estimated_size_m"]
        room = walls(photos, seen, size) if max(size[0], size[2]) <= LARGEST else None
        if room:
            info["estimated_size_m"] = [room[0], size[1], room[1]]
            info["middle"] = room[2]
            measured.write_text(json.dumps(info), encoding="utf-8")
            print(f"walls seen in the pictures: about {room[0]} x {room[1]} m")


if __name__ == "__main__":
    main()
