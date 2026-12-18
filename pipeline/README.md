# Pipeline: drone video to Gaussian splat

**Status (2026-12-16): the pipeline has run end to end on a real phone video, on this PC.** See "First real runs".
The pipeline writes `<name>.venue.splat`: upright, floor at zero, estimated real size, stray blobs removed, ready to
design on. Quality depends heavily on the footage.

## First real runs (37-second phone video, 478 x 850 pixels, outside a building and then inside)

| Run | Frames used / given to COLMAP | Splats | `.ply` size | Result |
|---|---|---|---|---|
| 2 frames per second | 19 of 75 (3 fragments) | 505,277 | 120 MB | Poor: covers very little |
| `FPS=6` | 87 of 224 (4 fragments) | 753,352 | 187 MB | 10 of 11 held-out views look almost like the real frames (PSNR 21.7, SSIM 0.81). The eleventh, indoors, is broken. **Best result for the outside.** `.venue.splat`: 22 MB |
| `FPS=6`, exhaustive matching | 215 of 224 (one model) | 1,880,813 | 466 MB | Covers the whole walk, but most indoor views are blur and the front is noisier than above (PSNR 15.1, SSIM 0.61, not like for like because it includes the indoor views). `.venue.splat`: 55 MB |

- Each run took roughly 10 to 13 minutes, almost all of it training (15,000 steps).
- The held-out views are frames next to the ones it trained on, so they flatter it. Views from elsewhere look smeared.
- Placing more frames did not mean a better scan. The video walks from the street through narrow indoor spaces, with
  people moving and the phone being rotated; 15,000 training steps spread over all of it gave a blurry interior.
- Worth trying, none tested yet: film each space separately with nobody in it, use the original high-resolution video,
  and train longer (`ITERS=30000`).
- To check a run: `ns-eval --load-config <config.yml> --output-path m.json --render-output-path renders` inside the
  distro writes real-frame and rendered pairs.

## Speed (2026-12-18, 300 frames from two phone videos of a small porch, RTX 5050 8 GB)

| Settings | Total | Picture, held-out frames (PSNR / SSIM / LPIPS) |
|---|---|---|
| Old: exhaustive matching, incremental mapper, 15,000 steps | 47 min | 20.9 / 0.73 / 0.42 |
| **Now the default:** sequential matching, global mapper, 15,000 steps | **20 min** | **21.6 / 0.76 / 0.37** |
| `FAST=1`: the default with 7,000 steps | 11 min | 17.8 / 0.65 / 0.63 |
| `PREVIEW=1`: 100 frames, 1000 px wide, 3,500 steps | 2 min | 17.8 / 0.67 / 0.44 (a different, smaller held-out set: not like for like) |

- The loss in `FAST=1` came from the 7,000 steps, not from the faster camera solving.
- The camera step depends on the footage: 4 to 5 min on the porch frames, but 24 min on a 90 s handheld walk through a
  house (Wikimedia Commons, CC BY-SA 4.0, Acabashi) with people and fast turns. `PREVIEW=1` on that video took 3 min but
  placed only 61 of 100 frames, and the corridor render was streaky.
- The estimated size (it assumes a 1.5 m camera height) changed between runs of the same frames (6.9 x 8.4, 6.0 x 10.3,
  9.5 x 13.2 m): do not trust it until one real length has been measured.

## What is done and what is not

| Item | State |
|---|---|
| GPU visible from Docker and from WSL | Checked: the RTX 5050 (8 GB) shows up in both |
| WSL2 distro `venue3d` (Ubuntu 24.04) on `D:\WSL\venue3d` | Created and fully set up |
| `wsl/setup.sh` toolchain install | **Done.** COLMAP 4.2.1 (CUDA, built for sm_120), PyTorch 2.7.1+cu128, Nerfstudio 1.1.5, gsplat with its GPU kernels compiled. It took four tries; the fixes are listed below. |
| `./run.ps1 check` | **Passes:** PyTorch sees the GPU and runs a kernel on it (arch list includes sm_120), gsplat renders on it, COLMAP, ffmpeg and `ns-train` all run |
| `scripts/video_to_splat.sh` (frames, COLMAP, `splatfacto`, export) | **Runs end to end** (two runs, see above) |
| Docker route (`docker/`) | Parked and never built. Docker Desktop's disk image is on C: (about 26 GB free), and the toolchain is large. Kept in case the pipeline moves to a cloud GPU worker. |
| Test footage | None yet |

## Running it (PowerShell, in this folder)

```powershell
./run.ps1 setup                       # installs the toolchain in the distro; safe to run again, resumes where it stopped
./run.ps1 check                       # confirms the GPU, CUDA, COLMAP and PyTorch work together
./run.ps1 splat hall.mp4 hall         # data\in\hall.mp4 in (a video, or a folder of photos), data\out\hall.ply out
./run.ps1 shell                       # open a shell inside the distro
./run.ps1 stop                        # stop the distro
```

To remove everything it installed: `wsl --unregister venue3d` (this deletes the distro and its disk; it does not touch Docker).
Setup downloads about 340 MB for the Ubuntu base image plus the CUDA toolkit, PyTorch and source code for COLMAP, so it
needs a working internet connection for a while.

## Goal

Input: a drone video (or photos) of an empty venue. Output: one `.ply` or `.spz` Gaussian splat file that the viewer's
Venue tab can load, then be calibrated (upright, real size, floor, entrance) by the manager.

## Steps

| # | Step | Tool (all free) | Notes |
|---|---|---|---|
| 1 | Capture | Drone, 4K, slow orbit plus a walk-through pass inside | Even light, no people, locked exposure, 70 to 80% overlap. Most failures start here. |
| 2 | Extract frames | ffmpeg | About 2 to 3 frames per second of video; drop blurry ones. |
| 3 | Camera poses | COLMAP (BSD), driven directly: feature extraction, exhaustive matching, mapper, then merging of pieces | Current COLMAP renamed its GPU flags (`--FeatureExtraction.use_gpu`), and Nerfstudio 1.1.5's `ns-process-data` wrapper predates that, so COLMAP is called directly. |
| 4 | Train | Nerfstudio `splatfacto` (gsplat, Apache 2.0) | `ns-train splatfacto ... colmap --colmap-path sparse/0 --images-path images` |
| 5 | Export | `ns-export gaussian-splat` | Gives a `.ply`. |
| 6 | Compress | `.spz` via Spark's tools, or SuperSplat | A raw `.ply` can be hundreds of MB; compressed is far smaller for the web. |
| 7 | Load | Viewer, Venue tab, Load scan | Then upright, size, floor, entrance. |

## The ready-to-design step (`scripts/align_scan.py`)

Runs after export. It finds the ground plane near the direction the phone was held, turns the scan level, sets the size
from an assumed camera height (`CAMERA_HEIGHT`, default 1.5 m), puts the filming start point at the origin looking
towards -Z, removes faint, oversized and isolated splats, and writes a 32-byte-per-splat file (view-dependent colour is
dropped). The viewer keeps `*.venue.splat` files exactly where they are and starts "Walk in" at the filming start.
The size is an estimate: correct it with "Measure two points". Tested on the runs above only.

## Problems met while installing (and the fixes, all already in the scripts)

1. A dropped connection stopped the COLMAP build while it fetched PoseLib. Setup is safe to re-run.
2. COLMAP 4.2.1 needs `libglew-dev` even with the GUI and OpenGL off, or CMake stops with `GLEW_INCLUDE_DIRS-NOTFOUND`.
3. WSL gets half the PC's RAM (7.8 GB here). With 6 parallel compile jobs the kernel killed a compiler for running out
   of memory; the build now uses 3.
4. `run.ps1` runs a copy of `setup.sh` from `/tmp`, so the script could not find `scripts/` at the end. `run.ps1` now
   passes the pipeline folder in.
5. PyTorch 2.6+ refused to load Nerfstudio's own checkpoint at export ("Weights only load failed").
   `TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1` is set in the distro's `env.sh`. Never load other people's checkpoints with it.
6. The script printed the log's date as the number of registered images. Fixed, and it now warns when under 60% of
   frames register.

## Known risks

- The GPU is a Blackwell laptop card (compute capability 12.0). The check shows PyTorch 2.7.1 (CUDA 12.8) and gsplat
  run on it. Two small real runs trained without running out of memory; **a large venue is still untested**.
- 8 GB of video memory: a small scene (a few hundred frames) should fit; a large venue may need fewer or smaller frames.
- Plain white walls, mirrors, glass and moving people make camera positions hard to find. Test with a real hall early.
- Fallback if it will not run locally: Google Colab's free T4 or a cloud GPU (RunPod, Modal), same steps.

## Licence notes

- Use Nerfstudio and gsplat (Apache 2.0). Do **not** use the original Inria Gaussian Splatting code (non-commercial).
- COLMAP is BSD. OpenMVS and WebODM are AGPL, so avoid them in a product.

## Sample file

```powershell
node make-sample-splat.mjs ../poc/viewer/public/samples/sample-venue.splat
```

Writes a 12 x 8 x 3 hall with a door, windows and two pillars (47,102 splats, 1.5 MB). It is deliberately built at half
size: measure the door (1.3 units), type 2.6 m, and the scale becomes about 2.
