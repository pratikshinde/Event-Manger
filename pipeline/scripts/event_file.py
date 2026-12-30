"""Put what was said and what was filmed into one file the app opens: <name>.event.json.

    python event_file.py --name hall1 --out hall1.event.json [--speech hall1.speech.json]
                         [--scan hall1.venue.splat.json] [--tour hall1.tour.json]

Every part is optional: a video with no sound still gives the room, and speech alone still gives the requirements.
"""
import argparse
import json
from pathlib import Path


def build(name, speech=None, scan=None, tour=None, look=None, photos=None, venue=None):
    out = {"format": "venue3d-event", "version": 1, "name": name, "heard": "", "original": "", "brief": {}}
    if speech:
        out["heard"] = speech.get("english", {}).get("text", "")
        out["original"] = speech.get("heard", {}).get("text", "")
        out["brief"] = speech.get("brief", {})
    if scan and scan.get("estimated_size_m"):
        width, height, length = scan["estimated_size_m"]  # the scan's x, y (up), z
        out["hall"] = {"width": width, "length": length, "height": height}
    if scan and scan.get("middle"):
        out["middle"] = scan["middle"]
    if photos:
        out["photos"] = photos
    if look:
        out["look"] = look
    if venue:
        out["venue"] = venue  # the room itself, built by room_builder.py: used in place of one drawn from `look`
    if tour:
        # the walk as filmed: [camera, what it looks at] points, thinned to what a smooth preview needs
        points = [p for stop in tour for p in stop.get("path", [])]
        step = max(1, len(points) // 200)
        out["filmed"] = points[::step]
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", required=True)
    ap.add_argument("--out", required=True)
    for part in ("speech", "scan", "tour", "look", "photos", "venue"):
        ap.add_argument(f"--{part}")
    args = ap.parse_args()
    read = lambda path: json.loads(Path(path).read_text(encoding="utf-8")) if path and Path(path).is_file() else None
    result = build(args.name, read(args.speech), read(args.scan), read(args.tour), read(args.look), read(args.photos), read(args.venue))
    Path(args.out).write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Said: {len(result['brief'])} requirements. Room: {result.get('hall', 'not measured')}. "
          f"Filmed path: {len(result.get('filmed', []))} points.")


if __name__ == "__main__":
    main()
