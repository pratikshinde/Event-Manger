"""The finishing steps after training, for any video: preview path, blur cleanup, and a plain floor, walls and ceiling.

    python polish.py <frames folder> <COLMAP model> <scan.venue.splat> <out prefix> [seconds] (--indoor-only | --outside-recorded) [--no-walls]

Writes <out prefix>-final.venue.splat and <out prefix>-final.venue.json. In the viewer load the venue file, then the
scan, and untick "Hide the placeholder building". The floor picture is cut out of one of the video's own frames;
walls and ceiling are plain, in the colours of the scan. --no-walls is for places that are not a closed room.

The outside is invented only when the video did not record it, and whoever runs this says which it is (a guess from the
picture colours was wrong too often):
    --indoor-only       an imagined building is put round the room; the preview starts with it, labelled as imagined
    --outside-recorded  nothing is invented: no walls are put up, and the scanned ground is kept
"""
import base64, json, subprocess, sys
from pathlib import Path

import cv2
import numpy as np
from nerfstudio.data.utils.colmap_parsing_utils import read_points3D_binary

from refine_detail import DTYPE, cameras, reference

FLOOR_M = 1.6  # the square of floor that is cut out, in metres


def floor_picture(frames, cams, points):
    """A square of bare floor seen from straight above, from the frame that shows it best."""
    found = []
    for cam in cams[::4]:
        _, pose, K, _ = cam
        eye, ahead = pose[:3, 3], pose[:3, 2] * [1, 0, 1]
        if np.linalg.norm(ahead) < 0.3:
            continue
        ahead /= np.linalg.norm(ahead)
        right = np.array([-ahead[2], 0, ahead[0]])
        for dist in (1.8, 2.6, 3.5):
            mid = eye * [1, 0, 1] + ahead * dist
            # something standing there would end up printed on the floor
            near = (np.abs(points[:, 0] - mid[0]) < 1) & (np.abs(points[:, 2] - mid[2]) < 1)
            if ((points[near, 1] > 0.15) & (points[near, 1] < 1.8)).sum() > 3:
                continue
            h = FLOOR_M / 2
            corners = np.array([mid + right * a * h + ahead * b * h for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))])
            local = (corners - eye) @ pose[:3, :3]
            if local[:, 2].min() < 0.3:
                continue
            px = local @ K.T
            px = (px[:, :2] / px[:, 2:]).astype(np.float32)
            image = reference(frames, cam)
            if (px < 0).any() or (px[:, 0] >= image.shape[1]).any() or (px[:, 1] >= image.shape[0]).any():
                continue
            square = np.float32([[0, 0], [383, 0], [383, 383], [0, 383]])
            patch = cv2.warpPerspective(image, cv2.getPerspectiveTransform(px, square), (384, 384), flags=cv2.INTER_CUBIC)
            grey = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY)
            found.append((patch, patch.reshape(-1, 3).mean(0), cv2.Laplacian(grey, cv2.CV_32F).var(), grey.std()))
    if not found:
        return None
    usual = np.median([f[1] for f in found], 0)
    sharp = np.median([f[2] for f in found])
    # the usual colour, reasonably sharp, and even: a rug edge or a shadow would repeat all over the room
    patch = min((f for f in found if f[2] >= sharp), key=lambda f: np.linalg.norm(f[1] - usual) + f[3])[0]
    top = np.hstack([patch, patch[:, ::-1]])  # mirrored both ways, so that repeating it shows no joins
    return np.vstack([top, top[::-1]])


def imagined_building(corners, top, stone):
    """A plain building round the room `corners` (in order), with windows, a door, a roof, grounds and trees."""
    c = [np.array(p) for p in corners]
    centre = sum(c) / 4
    out = [centre + (p - centre) * (1 + 0.5 / np.linalg.norm(p - centre)) for p in c]  # just outside the inner walls
    at = lambda p, y: [round(float(p[0]), 2), round(float(y), 2), round(float(p[1]), 2)]
    high = top + 0.8
    parts = []
    quad = lambda pts, color, **kw: parts.append({"t": "quad", "p": pts, "color": color, **kw})
    sides = [(0, 1), (1, 2), (2, 3), (3, 0)]
    long_side = max(range(4), key=lambda k: np.linalg.norm(out[sides[k][1]] - out[sides[k][0]]))
    for k, (i, j) in enumerate(sides):
        a, b = out[i], out[j]
        length = np.linalg.norm(b - a)
        along = (b - a) / length
        normal = (a + b) / 2 - centre
        normal /= np.linalg.norm(normal)
        quad([at(a, 0), at(b, 0), at(b, high), at(a, high)], stone, glow=0.05)
        quad([at(a + normal * 0.03, high - 0.25), at(b + normal * 0.03, high - 0.25), at(b + normal * 0.03, high), at(a + normal * 0.03, high)], "#d8d0bc")
        n = max(1, int(length // 3.5))
        for w in range(n):
            mid = a + along * (w + 0.5) * length / n + normal * 0.06
            door = k == long_side and w == n // 2
            wide, low, up = (1.0, 0.0, min(2.6, high - 0.4)) if door else (0.55, 0.9, min(2.7, high - 0.5))
            for grow, color, off in ((0.12, "#d8d0bc", 0.0), (0.0, "#4b2f20" if door else "#2f4256", 0.03)):
                p0, p1 = mid - along * (wide + grow) + normal * off, mid + along * (wide + grow) + normal * off
                quad([at(p0, max(0, low - grow)), at(p1, max(0, low - grow)), at(p1, up + grow), at(p0, up + grow)], color)
    # a pitched roof, its ridge along the longer side
    i, j = sides[long_side]
    k, m = sides[(long_side + 2) % 4]
    ends = [(out[j] + out[k]) / 2, (out[m] + out[i]) / 2]
    peak = high + min(3.5, 0.25 * np.linalg.norm(out[j] - out[k]))
    for a, b, e0, e1 in ((out[i], out[j], ends[1], ends[0]), (out[k], out[m], ends[0], ends[1])):
        quad([at(a, high), at(b, high), at(e1, peak), at(e0, peak)], "#474d57", roof=True)
    for a, b, e in ((out[j], out[k], ends[0]), (out[m], out[i], ends[1])):
        quad([at(a, high), at(b, high), at(e, peak), at(e, peak)], stone, roof=True)
    for grow, y, color in ((2.5, -0.09, "#9d9789"), (14.0, -0.13, "#6f8a45")):  # paving, then lawn
        ring = [centre + (p - centre) * (1 + grow / np.linalg.norm(p - centre)) for p in out]
        quad([at(p, y) for p in ring], color, flat=True)
    for i, j in sides:
        a, b = [centre + (p - centre) * (1 + 7 / np.linalg.norm(p - centre)) for p in (out[i], out[j])]
        for n in range(max(1, int(np.linalg.norm(b - a) // 7))):
            p = a + (b - a) * (n + 0.5) / max(1, int(np.linalg.norm(b - a) // 7))
            parts.append({"t": "cyl", "at": at(p, 0.6), "r": 0.18, "h": 1.2, "color": "#5b4330"})
            parts.append({"t": "cyl", "at": at(p, 2.7), "r": 1.3, "r2": 0.05, "h": 3.2, "color": "#3f6b35"})
    # the opening shot: a slow turn round the side with the door
    mid = (out[sides[long_side][0]] + out[sides[long_side][1]]) / 2 - centre
    mid /= np.linalg.norm(mid)
    far = max(np.linalg.norm(p - centre) for p in out) * 1.6 + 10

    def eye(turn, dist, up):
        cs, sn = np.cos(turn), np.sin(turn)
        return at(centre + np.array([cs * mid[0] - sn * mid[1], sn * mid[0] + cs * mid[1]]) * dist, up)

    stop = {"title": "Outside", "text": "Imagined: the video has no outside view", "secs": 8, "open": False,
            "from": eye(-0.6, far, far * 0.35), "to": eye(0.35, far * 0.9, far * 0.25),
            "look": at(centre, high / 2), "lookTo": at(centre, high / 2)}
    return parts, stop


def colour(splats, fallback):
    if len(splats) < 50:
        return fallback
    return "#%02x%02x%02x" % tuple(int(v) for v in np.median(splats["rgba"][:, :3], 0))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    frames, model, scan, prefix = map(Path, args[:4])
    recorded = "--outside-recorded" in sys.argv
    if recorded == ("--indoor-only" in sys.argv):
        sys.exit("Say whether the video recorded the outside: --indoor-only or --outside-recorded")
    walls = "--no-walls" not in sys.argv and not recorded
    seconds = float(args[4]) if len(args) > 4 else 120.0
    here = Path(__file__).parent
    meta_file = Path(str(scan) + ".json")
    meta = json.loads(meta_file.read_text())
    out_scan, out_venue = Path(str(prefix) + "-final.venue.splat"), Path(str(prefix) + "-final.venue.json")
    if out_scan.exists() or out_venue.exists():
        raise FileExistsError(out_scan)

    h, w = cv2.imread(str(next(frames.glob("*.jpg")))).shape[:2]
    cams = list(cameras(model, meta["colmap_to_venue"], w, h))
    T = meta["colmap_to_venue"]
    points = np.array([p.xyz for p in read_points3D_binary(model / "points3D.bin").values() if len(p.image_ids) >= 3])
    points = points @ np.array(T["rotation"]).T * T["scale"] + np.array(T["translation"])
    eyes = np.array([c[1][:3, 3] for c in cams])
    floor = floor_picture(frames, cams, points)

    tour_file = Path(str(prefix) + "-tour.json")
    subprocess.run([sys.executable, str(here / "camera_tour.py"), str(model), str(meta_file), str(tour_file),
                    str(min(120.0, max(20.0, seconds)))], check=True)
    # the scanned floor is only taken out when there is a picture to put in its place
    subprocess.run([sys.executable, str(here / "clean_scan.py"), str(scan), str(model), str(meta_file), str(out_scan)]
                   + (["--no-floor"] if floor is not None and not recorded else []), check=True)

    # the room: the smallest rectangle round where the camera went and nearly all that it matched
    near = points[(points[:, 1] > -0.3) & (points[:, 1] < 12)]
    lo, hi = np.percentile(near[:, [0, 2]], 1, axis=0), np.percentile(near[:, [0, 2]], 99, axis=0)
    flat = near[((near[:, [0, 2]] >= lo - 1) & (near[:, [0, 2]] <= hi + 1)).all(1)][:, [0, 2]]
    centre, (bw, bd), angle = cv2.minAreaRect(np.vstack([flat, eyes[:, [0, 2]]]).astype(np.float32))
    a = np.radians(angle)
    u, v = np.array([np.cos(a), np.sin(a)]), np.array([-np.sin(a), np.cos(a)])
    bw, bd = bw + 0.6, bd + 0.6
    c = [np.array(centre) + u * su * bw / 2 + v * sv * bd / 2 for su, sv in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
    at = lambda p, y: [round(float(p[0]), 2), round(float(y), 2), round(float(p[1]), 2)]

    d = np.fromfile(out_scan, dtype=DTYPE)
    y = d["pos"][:, 1]
    top = float(np.clip(np.percentile(points[:, 1], 99) + 0.2, 2.4, 12))
    textures, parts = {}, []
    ground = colour(d[y < 0.3], "#8a8078")
    part = {"t": "quad", "p": [at(p, -0.05) for p in c], "color": ground, "glow": 0.15, "flat": True}
    if floor is not None and not recorded:
        textures["floor"] = "data:image/jpeg;base64," + base64.b64encode(cv2.imencode(".jpg", floor)[1]).decode()
        part.update(color="#ffffff", tex="floor", repeat=[round(bw / FLOOR_M / 2, 2), round(bd / FLOOR_M / 2, 2)])
    parts.append(part)
    if walls:
        wall = colour(d[(y > 0.8) & (y < 2.0)], "#b4a890")
        for i, j, out in ((1, 0, v), (2, 1, u), (3, 2, -v), (0, 3, -u)):
            parts.append({"t": "quad", "p": [at(c[i], 0), at(c[j], 0), at(c[j], top), at(c[i], top)], "color": wall,
                          "out": [round(float(out[0]), 3), round(float(out[1]), 3)], "glow": 0.25, "flat": True})
        parts.append({"t": "quad", "p": [at(p, top) for p in (c[3], c[2], c[1], c[0])],
                      "color": colour(d[y > top - 0.8], "#d8d2c4"), "roof": True, "glow": 0.3, "flat": True})

    tour = json.loads(tour_file.read_text())
    if walls:  # an indoor-only video: invent what is round it, and keep the scan from poking through
        outer, opening = imagined_building(c, top, wall)
        parts += outer
        tour = [opening] + tour
        local = d["pos"][:, [0, 2]] - np.array(centre)
        keep = (np.abs(local @ u) < bw / 2) & (np.abs(local @ v) < bd / 2) & (y < top) & (y > -0.2)
        d[keep].tofile(out_scan)

    size = {"width": float(np.clip(np.ceil(2 * max(abs(p[0]) for p in c)), 5, 200)),
            "length": float(np.clip(np.ceil(2 * max(abs(p[1]) for p in c)), 5, 200)), "height": round(max(2.2, top), 1)}
    out_venue.write_text(json.dumps({"name": prefix.name[:60], "size": size, "model": {
        "textures": textures, "parts": parts, "solids": [], "lights": [], "tour": tour}},
        separators=(",", ":")))
    tour_file.unlink()
    print(f"floor picture: {'from the video' if textures else 'scanned floor kept'}; "
          f"room about {bw:.1f} x {bd:.1f} m, {top:.1f} m high")
    print("outside: " + ("recorded in the video, nothing invented" if recorded else
                         "not recorded, imagined building added" if walls else "not recorded, none added"))
    print(f"Finished: {out_venue.name} and {out_scan.name}")


if __name__ == "__main__":
    main()
