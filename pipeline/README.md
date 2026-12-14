# Pipeline: drone video to Gaussian splat

**Status: planned, not run.** Nothing in this file has been tested on this PC. The only script that exists and works
is `make-sample-splat.mjs`, which writes a synthetic test scan so the viewer can be tried without a real capture.

## Goal

Input: a drone video (or photos) of an empty venue. Output: one `.ply` or `.spz` Gaussian splat file that the viewer's
Venue tab can load, then be calibrated (upright, real size, floor, entrance) by the manager.

## Steps

| # | Step | Tool (all free) | Notes |
|---|---|---|---|
| 1 | Capture | Drone, 4K, slow orbit plus a walk-through pass inside | Even light, no people, locked exposure, 70 to 80% overlap. Most failures start here. |
| 2 | Extract frames | ffmpeg | About 2 to 3 frames per second of video; drop blurry ones. ffmpeg is not installed on the host: run it in the container. |
| 3 | Camera poses | COLMAP (BSD), run by Nerfstudio's `ns-process-data` | Produces camera positions and a sparse point cloud. |
| 4 | Train | Nerfstudio `splatfacto` (gsplat, Apache 2.0) | `ns-train splatfacto --data <processed-dir>` |
| 5 | Export | `ns-export gaussian-splat` | Gives a `.ply`. |
| 6 | Compress | `.spz` via Spark's tools, or SuperSplat | A raw `.ply` can be hundreds of MB; compressed is far smaller for the web. |
| 7 | Load | Viewer, Venue tab, Load scan | Then upright, size, floor, entrance. |

## Where to run it

- The host has Python 3.14, which Nerfstudio does not support, and no ffmpeg. Run the whole pipeline in a Docker
  container with GPU access (Docker Desktop on WSL2 is installed).
- The GPU is an RTX 5050 laptop (8 GB VRAM, Blackwell, compute capability sm_120). Older PyTorch/CUDA builds do not
  target sm_120, so use a CUDA 12.8+ image and a recent PyTorch. **This is the biggest risk and is untested.**
  Expect a small scene (a few hundred frames) to fit in 8 GB; large venues may need fewer or smaller frames.
- Fallback: Google Colab's free T4. Same steps, no local setup.

## Licence notes

- Use Nerfstudio and gsplat (Apache 2.0). Do **not** use the original Inria Gaussian Splatting code (non-commercial).
- COLMAP is BSD. OpenMVS and WebODM are AGPL, so avoid them in a product.

## Sample file

```powershell
node make-sample-splat.mjs ../poc/viewer/public/samples/sample-venue.splat
```

Writes a 12 x 8 x 3 hall with a door, windows and two pillars (47,102 splats, 1.5 MB). It is deliberately built at half
size: measure the door (1.3 units), type 2.6 m, and the scale becomes about 2.
