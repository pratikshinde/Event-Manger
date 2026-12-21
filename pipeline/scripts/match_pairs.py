#!/usr/bin/env python
"""Which frames to compare: each with the next few (the walk), plus every few-th frame with each other, so that coming
back to a place already filmed (a loop) is still recognised. Far fewer pairs than comparing everything with everything.

Usage: match_pairs.py <frames dir> <output pair list> <how many next frames> <every how many for the loop check>
       match_pairs.py <frames dir> <output pair list> ends <n>     only the first n frames against the last n
"""
import os
import sys

files = sorted(f for f in os.listdir(sys.argv[1]) if f.lower().endswith((".jpg", ".jpeg", ".png")))
if sys.argv[3] == "ends":
    n = min(int(sys.argv[4]), len(files) // 2)
    pairs = {(i, j) for i in range(n) for j in range(len(files) - n, len(files))}
else:
    near, stride = int(sys.argv[3]), int(sys.argv[4])
    pairs = {(i, j) for i in range(len(files)) for j in range(i + 1, min(len(files), i + near + 1))}
    key = range(0, len(files), stride)
    pairs |= {(i, j) for i in key for j in key if i < j}
with open(sys.argv[2], "w") as out:
    out.writelines(f"{files[i]} {files[j]}\n" for i, j in sorted(pairs))
print(f"{len(pairs)} pairs of {len(files) * (len(files) - 1) // 2} possible")
