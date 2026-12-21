#!/usr/bin/env python
"""Works out the camera lens from short stretches of the video, before the whole walk is solved.

Solving the zoom and lens bend together with a few hundred camera positions at once can go badly wrong: on a large hall the
fast method returned two different zoom values for one lens and every camera position was off. A short stretch, solved one
frame after another, gets the lens right. That answer is then used for the whole video.

Usage: calibrate_lens.py <images> <work dir>
Prints "f,cx,cy,k1,k2" (COLMAP's RADIAL camera), or nothing if no stretch gave a believable answer.
"""
import os
import shutil
import subprocess
import sys

STRETCH = 50  # frames in one stretch


def colmap(*args):
    return subprocess.run(["colmap", *args], capture_output=True, text=True).returncode == 0


def solve(images, names, work):
    """Lens answers from one stretch: a list of (frames placed, width, parameters)."""
    shutil.rmtree(work, ignore_errors=True)
    own, sparse, db = os.path.join(work, "images"), os.path.join(work, "sparse"), os.path.join(work, "database.db")
    os.makedirs(own)
    os.makedirs(sparse)
    for name in names:
        os.symlink(os.path.abspath(os.path.join(images, name)), os.path.join(own, name))
    colmap("feature_extractor", "--database_path", db, "--image_path", own, "--ImageReader.single_camera", "1",
           "--ImageReader.camera_model", "RADIAL", "--FeatureExtraction.use_gpu", "1",
           "--SiftExtraction.max_num_features", "4096")
    colmap("sequential_matcher", "--database_path", db, "--FeatureMatching.use_gpu", "1",
           "--SequentialMatching.overlap", "20")
    colmap("mapper", "--database_path", db, "--image_path", own, "--output_path", sparse)
    found = []
    for model in sorted(os.listdir(sparse)):
        txt = os.path.join(work, "txt" + model)
        os.makedirs(txt)
        if not colmap("model_converter", "--input_path", os.path.join(sparse, model), "--output_path", txt,
                      "--output_type", "TXT"):
            continue
        camera = [l.split() for l in open(os.path.join(txt, "cameras.txt")) if not l.startswith("#")][0]
        placed = sum(1 for l in open(os.path.join(txt, "images.txt")) if not l.startswith("#")) // 2
        found.append((placed, int(camera[2]), [float(v) for v in camera[4:]]))
    return found


def main():
    images, work = sys.argv[1], sys.argv[2]
    names = sorted(os.listdir(images))
    size = min(STRETCH, len(names))
    answers = []
    for n, start in enumerate(sorted({int(f * (len(names) - size)) for f in (0.15, 0.5, 0.8)})):
        found = solve(images, names[start:start + size], os.path.join(work, str(n)))
        for placed, width, p in sorted(found, reverse=True)[:1]:
            f, k1 = p[0], p[3]
            good = placed >= 0.6 * size and 0.35 * width < f < 2.0 * width and abs(k1) < 0.5
            print(f"lens from frames {start + 1}-{start + size}: zoom {f:.0f} px, bend {k1:+.3f}, "
                  f"{placed} of {size} placed{'' if good else ' (not believable, ignored)'}", file=sys.stderr)
            if good:
                answers.append((f, placed, p))
    shutil.rmtree(work, ignore_errors=True)
    if not answers:
        print("No stretch gave the lens: it will be worked out from the whole video.", file=sys.stderr)
        return
    answers.sort()
    if len(answers) == 2:  # no middle one: trust the stretch that placed more frames
        best = max(answers, key=lambda a: a[1])
    else:
        best = answers[len(answers) // 2]
    print(",".join(f"{v:.6f}" for v in best[2]))


if __name__ == "__main__":
    main()
