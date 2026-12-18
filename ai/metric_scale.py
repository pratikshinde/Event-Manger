#!/usr/bin/env python
"""Real scale (metres per COLMAP unit) with no tape: a metric depth model guesses how far each surface is IN METRES from
one photo; COLMAP knows the same distances in its own units. The median ratio over many frames is the scale.

Typical error indoors is a few to ten percent. Cross-checks and a one-tap correction in the app should follow it.

Usage: .venv\\Scripts\\python.exe metric_scale.py --frames <frames> --model-txt <COLMAP TXT model> --out scale.json [--count 20]
"""
import argparse
import glob
import json
import os
import sys

import numpy as np
import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForDepthEstimation

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "pipeline", "scripts"))
from lift_objects import read_model  # noqa: E402

MODEL = os.path.join(HERE, "models", "depth-anything-v2-metric-indoor-small")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames", required=True)
    ap.add_argument("--model-txt", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--count", type=int, default=20)
    a = ap.parse_args()

    files = sorted(glob.glob(os.path.join(a.frames, "*.jpg")) + glob.glob(os.path.join(a.frames, "*.png")))
    cams, imgs, pts = read_model(a.model_txt)
    names = sorted(imgs)
    chosen = names[:: max(1, len(names) // a.count)][: a.count]
    proc = AutoImageProcessor.from_pretrained(MODEL)
    net = AutoModelForDepthEstimation.from_pretrained(MODEL).cuda().half().eval()

    per_frame = []
    for n in chosen:
        idx = int(os.path.splitext(n)[0]) - 1
        if idx >= len(files):
            continue
        im = imgs[n]
        w, h, _ = cams[im["cam"]]
        pic = Image.open(files[idx]).convert("RGB").resize((w, h))
        with torch.no_grad():
            x = proc(images=pic, return_tensors="pt")
            out = net(pixel_values=x["pixel_values"].cuda().half())
            depth = proc.post_process_depth_estimation(out, target_sizes=[(h, w)])[0]["predicted_depth"].float().cpu().numpy()
        ob = im["obs"]
        ob = ob[ob[:, 2] >= 0]
        ratios = []
        for x_px, y_px, pid in ob:
            X = pts.get(int(pid))
            if X is None:
                continue
            z = (im["R"] @ X + im["t"])[2]
            xi, yi = int(min(w - 1, max(0, x_px))), int(min(h - 1, max(0, y_px)))
            d = float(depth[yi, xi])
            if z > 1e-6 and 0.2 < d < 20:
                ratios.append(d / z)
        if len(ratios) >= 30:
            per_frame.append((n, float(np.median(ratios)), len(ratios)))
            print(f"{n}: {np.median(ratios):.3f} metres per unit from {len(ratios)} points", flush=True)
    r = np.array([p[1] for p in per_frame])
    scale = float(np.median(r))
    spread = float(np.percentile(r, 75) - np.percentile(r, 25)) / scale
    json.dump({"metres_per_unit": scale, "frames_used": len(r), "spread_iqr_fraction": spread, "per_frame": per_frame,
               "model": "Depth-Anything-V2-Metric-Indoor-Small"}, open(a.out, "w"), indent=1)
    print(f"scale {scale:.3f} metres per COLMAP unit from {len(r)} frames; middle half of frames within {spread * 100:.0f}% of it")


if __name__ == "__main__":
    main()
