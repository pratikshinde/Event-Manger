"""Recover native frames for existing uniformly sampled Stage 1 camera registrations."""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np


def thumbnail(image):
    return cv2.resize(image, (160, 90), interpolation=cv2.INTER_AREA).astype(np.float32)


def recover(video, images, dest):
    files = sorted(images.glob("*.jpg"))
    cap = cv2.VideoCapture(str(video))
    count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    if not files or count < len(files):
        raise ValueError("Expected a video and its corresponding sampled frames")
    dest.mkdir(parents=True, exist_ok=True)
    manifest = {}
    # Look across adjacent sampling windows as well, to tolerate fps rounding.
    stride = count / len(files)
    # Retain only the best full-resolution frame for each overlapping window.
    refs = [thumbnail(cv2.imread(str(path))) for path in files]
    best = {}
    index = 0
    for i, path in enumerate(files):
        while index < min(count, (i + 1.5) * stride):
            ok, frame = cap.read()
            if not ok:
                break
            t = thumbnail(frame)
            for j in range(i, min(i + 3, len(files))):
                if index >= int((j - .5) * stride):
                    score = float(np.abs(t - refs[j]).mean())
                    if j not in best or score < best[j][0]:
                        best[j] = score, index, frame
            index += 1
        if i not in best:
            raise ValueError(f"Video ended before {path.name}")
        error, k, matched = best.pop(i)
        if error > 10:
            raise ValueError(f"Source mismatch at {path.name}: mean error {error:.2f}")
        if not cv2.imwrite(str(dest / path.name), matched, [cv2.IMWRITE_JPEG_QUALITY, 98]):
            raise IOError(path)
        manifest[path.name] = dict(frame=k, seconds=k / cap.get(cv2.CAP_PROP_FPS), error=error)
    cap.release()
    (dest / "frames.json").write_text(json.dumps(manifest, indent=2))
    print(f"Matched {len(files)} frames, median thumbnail error",
          np.median([v["error"] for v in manifest.values()]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("video", "images", "dest"):
        parser.add_argument(arg, type=Path)
    recover(**vars(parser.parse_args()))
