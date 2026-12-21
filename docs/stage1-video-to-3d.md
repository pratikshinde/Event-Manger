# Stage 1: a video of a place -> a 3D model of it

## Run it

```powershell
cd D:\Projects\FCT-Test-Automation\3d-event-platform\pipeline
.\make_3d.ps1 C:\path\to\video.mp4 -Name hall1
```

Options: `-Start 4 -Seconds 24` (use part of a video), `-Minutes 18` (time budget), `-CameraHeight 1.5` (metres).
Close the 3D view in the browser while it runs: both need the graphics card.

Results in `pipeline\data\out`:

| File | What it is |
|---|---|
| `hall1.venue.splat` | the 3D model: viewer -> Hall -> Load scan... -> Walk in |
| `hall1.report.txt` | time taken, how much was filmed, how well the model matches the video |
| `hall1.compare\` | pictures: left the video, right the 3D model |

## Detail mode

Run from the pipeline directory with the venue3d WSL environment and CUDA available.

```powershell
.\make_3d.ps1 .\data\in\tankodrome\tank_clean.mp4 -Name tankodrome -Detail
```

This keeps the standard export and uses up to 300 camera views by default. It caches training images
on the CPU. Allow extra time beyond the training budget for source matching, four refinement passes
and video encoding. Native resolution affects GPU memory use. Tested at 1920 × 1080.

The detail pass matches the sampled frames to the input clip, saves high-quality JPEGs and corrects
lens distortion. It fits colour, opacity, centre and size against those images with a maximum centre
shift of 3 cm per axis in estimated venue coordinates. Every eighth registered view is excluded
from refinement. It uses the existing scan geometry and cannot recover hidden surfaces.

Open `<name>-refined.venue.splat` in Load scan. The preview follows interpolated camera poses
at eight frames per segment and 24 fps, so timing differs from the source. The comparison MP4 shows
undistorted source, standard export and refined export at matching poses. The metrics JSON records
source clip times, matching errors and full-resolution RGB PSNR. These scores compare the exported
scans using gsplat and differ from the training checkpoint evaluation in the standard report.
The separate procedural venue JSON and its authored tour are unchanged.

## Large halls with level, open aisles

```powershell
.\make_3d.ps1 .\data\in\tankodrome\tank_clean.mp4 -Name tankodrome -LevelAisle
```

This includes detail mode. Use it for a long, rectangular indoor hall filmed at a consistent
walking height. The route should have roughly a metre of clear space on each side. Use plain
`-Detail` for stairs, slopes, narrow aisles, crowds, or changing camera height. The level pass
checks camera height and floor detection and stops if they are unreliable.

The standard detailed scan stays available as `<name>-refined.venue.splat`. The next pass uses
overlapping floor observations to rebuild the aisle, filters unsupported geometry near the walk
and subdivides splats on edges seen in several views. Six passes fit this intermediate scan
(`<name>-aisle.venue.splat`). The last four passes refine floor colour and resample vertical
end walls if enough camera landmarks support those planes. Small objects close to the camera or
wall may be lost. Check these areas against the source before relying on the model.

Load `<name>-hall.venue.splat` in the viewer. Open `<name>-hall-preview.mp4` for the rendered
walkthrough and `<name>-hall-comparison.mp4` for the registered frames, detail scan and final scan.
The metrics JSON reports RGB PSNR, luminance SSIM and PSNR for the bottom quarter of each image.
The bottom quarter includes foreground objects and is only a proxy for floor quality.

For a second comparison directly against an original video with the same timing and dimensions,
run inside the venue3d environment, from the reconstruction work directory. Supply the paths
to the scripts, exports and video in `SCRIPTS`, `OUT` and `VIDEO`, and the run name in `NAME`.
Use the actual COLMAP model directory if it differs from `sparse/0`.

```bash
python "$SCRIPTS/refine_detail.py" native-detail sparse/0 "$OUT/$NAME-hall.venue.splat" \
  "$OUT/$NAME-original" --baseline "$OUT/$NAME-refined.venue.splat" --compare-only --original "$VIDEO"
```

The matcher checks a short window near each registered timestamp against the cached source
image, then applies the calibrated lens correction. It never uses a rendered image to choose
the reference. Use a new output prefix for each comparison.

## How to film

The model can only show what the camera saw. Anything not filmed is a hole.

1. Wipe the lens. Switch on all the lights. Hold the phone sideways (landscape), at chest height.
2. Walk **slowly** in a full loop around the room, keeping the camera pointed across the room.
3. Walk a second loop with the camera tilted up, for the ceiling and the tops of the walls.
4. Outside: walk a loop around the building, then go in through the door **without stopping the recording**.
5. End where you started. Keep people out of the picture.
6. Measure three real lengths (a door width, two walls) and write them down.

Use the original file from the phone, not a copy sent over WhatsApp.

## What the run does to protect itself

- **Lens first.** It works out the lens from three short stretches of the video, then places every frame with that answer.
  Solving both at once failed completely on a large hall.
- **One frame at a time.** Camera positions are solved along the walk, in order. The faster all-at-once method broke the
  path wherever the camera swung round near a bare wall.
- **No matching across the hall.** Each frame is compared with frames filmed around it, and the start with the end.
  Look-alike aisles compared with each other were folded onto each other. So **end where you started**.
- **Lost frames are removed.** A frame placed where nobody could have walked is dropped before training. One such frame is
  enough to turn the whole model into noise.

## What it cannot do

- Unfilmed places stay empty. Glass, mirrors, shiny metal and blank walls come out smeared.
- The size is a guess until you measure one length in the viewer.
- The model is one solid scene: furniture that was in the room cannot be moved. New decorations are placed on top.

## Final settings (approved on the Guildhall crypt example, 2026-12-21)

**Viewer** (already the defaults in the code)
- Splat drawing: `blurAmount 0`, `focalAdjustment 2`, `maxStdDev sqrt(5)` (`poc/viewer/src/scan/ScanLayer.tsx`).
- Preview draws at pixel ratio 1.
- A venue file's tour can carry a `path`: the preview then repeats the filmed camera path and angles.
- "Save video" renders frame by frame to a 1920 x 1080, 30 fps MP4 (software H.264), about 6 minutes for 2 minutes of
  video on a laptop's built-in graphics.

**Scan**, run in the pipeline environment after training and sharpening (`refine_detail.py`, 4 passes; 8 passes on a
cleaned scan made it worse):

    python camera_tour.py <COLMAP model> <scan.venue.splat.json> <tour.json> 120
    python clean_scan.py <scan.venue.splat> <COLMAP model> <scan.venue.splat.json> <final.venue.splat> --no-floor

`clean_scan.py` only removes, so it needs a venue file with a modelled floor and walls behind the scan. It is not
part of the automatic `make_3d` run.

**Guildhall only:** `guildhall_shell.py` builds the imagined building and trims the scan to it (pillar positions and
sizes are written into the script):

    python guildhall_shell.py ../data/in/guildhall/shell-frames <sharpened scan> <trimmed scan>

Load in the viewer: `pipeline/data/out/guildhall-final.venue.json`, then `guildhall-final.venue.splat`, and untick
"Hide the placeholder building".

**Any new video, in one command** (does the steps above; not the Guildhall-only building):

    .\make_3d.ps1 <video> -Name <name> -Polish -Outside indoor-only   # or -Outside recorded

Result: `data/out/<name>-final.venue.json` and `<name>-final.venue.splat`. Allow about 40 minutes and several GB free
on the drive that holds the WSL environment. The floor picture is cut from a video frame; walls and ceiling are plain,
in the scan's colours.

The outside is imagined only when the video did not record it. Say which with `-Outside`: `indoor-only` adds a plain
building with a roof, grounds and trees, labelled "Imagined" in the preview; `recorded` invents nothing and keeps the
scanned ground. (`-NoWalls` is for a place that is not a closed room.) The Guildhall building is a more detailed one
written by hand.

**Known limits:** surfaces very close to the camera stay smeared; the floor is reconstructed, not scanned; the live
preview runs at about 36 fps on Intel UHD graphics, so send customers the saved video.
