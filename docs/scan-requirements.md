# Real world to 3D world: requirements (agreed 2026-12-18)

These come from the product owner's answers. The scan pipeline (`pipeline/`) is judged against them.

| # | Requirement | Decided |
|---|---|---|
| 1 | Output is **measured and realistic**: real walls, floor, doors and sizes within about 5 cm, so items fit exactly, plus a photo-like look to show customers | Yes |
| 2 | Places: **indoor halls and rooms**, and **small spaces** such as an entrance or porch (about 50 m² and under) | Yes |
| 3 | Capture: **Android phone video plus 2 or 3 real measurements** (tape or laser meter) given by the manager. No LiDAR, no iPhone | Yes |
| 4 | Time: **the whole process, from video to a usable 3D world, within 5 minutes.** "No user wants to spend 30 minutes." | Yes |

Not yet decided: where it runs (the owner's laptop, RTX 5050 8 GB, or a rented GPU) and the budget for that.

## What the tests say about each requirement (2026-12-17 and 18, 300 frames of a porch)

| Requirement | Today | Gap |
|---|---|---|
| 5 cm sizes | **Not met.** Scale was a guess from the camera height: the same frames gave 6.9 x 8.4, 6.0 x 10.3 and 9.5 x 13.2 m. A splat is a cloud of blobs, with no walls to measure. A first wall-finding script (`pipeline/scripts/fit_room.py`) works on 1 of 4 scans and is not usable yet. | Needs the manager's measurements to set the scale, and wall and floor fitting that works |
| Photo-like | Met along the filmed path (PSNR 21.6 for the 15,000-step scan). Looks smeared from other angles. | Show it as a flight-through video, not a free-roaming view |
| 5 minutes | **Not met for the full scan:** 20 min at the best settings on the laptop. The `PREVIEW=1` setting takes 2 to 3 min, but its pictures are streaky and it placed only 61 of 100 frames on a hard video. | Needs a faster route (see below) |

## Proposed shape: two stages, so the user is never left waiting

1. **Measured world (target: under 2 minutes).** Pick about 60 to 100 sharp frames, solve the cameras, scale the model with the manager's 2 or 3 measurements, fit floor, walls, openings and pillars, and write the app's room file. The manager can design as soon as this is done.
2. **Photo-like layer (target: within 5 minutes in total).** Train the splat in the background and attach it when ready.

## The product flow (owner's idea, 2026-12-18)

The manager uploads **one video**, with the directions, the event wishes and a few measurements **spoken in the video**. The output is the clean designed 3D venue, like the hand-built design made for test_video_1 and 2.

1. **Audio** (already built, `ai/`): Whisper + local model give the brief (guests, stage side, catering side) and the spoken lengths ("the gate is 2.8 metres").
2. **Frames, vision model**: the local qwen3.5:9b reads about 8 frames and lists the openings, pillars, stairs, cabinets, floor and colours. Tested on the porch: 45 s, found the gate, red door, window, grille, checker floor, cabinet and stairs. It missed one pillar (said 2, there are 3) and its left/right placement was partly wrong. Sizes are guesses.
3. **Cameras, COLMAP** (built): gives where things really are and, with the spoken lengths, the true scale.
4. **Merge**: place what the vision model found at the positions COLMAP gives, scale with the spoken lengths, and write the venue file the planner already understands.
5. **Photo-like layer**: the 3.5-minute splat, attached as the backdrop.

### Built and first tested (2026-12-18)

| Piece | File | Run |
|---|---|---|
| Vision: boxes around gate, door, window, grille, pillar, stairs, cabinet in 24 frames, plus floor and pillar colour | `ai/detect_objects.py` | needs the model server; 97 to 136 s |
| Lift to 3D and write the venue file: the COLMAP points seen inside each box give its position; walls are straightened from the points; the room is the box the wall things span | `pipeline/scripts/lift_objects.py` | seconds |

```
colmap model_converter --input_path <sparse/0> --output_path <dir> --output_type TXT
python ai/detect_objects.py --frames <frames> --model-txt <dir> --out det.json
python pipeline/scripts/lift_objects.py --model-txt <dir> --detections det.json --out room.venue.json --bearing 180 [--known gate=2.8]
```

Result on the porch (3.5-minute scan): the viewer accepted the file and showed a recognisable porch with the gate, checker floor, stairs, cabinet, pillars, brown door and grille. **Not yet good enough:**
- Size is a guess from camera height (7.7 x 7.8 m and 8.8 x 7.8 m on two runs; the hand-built design assumed 5 x 6). Use `--known name=width` with a real length. Not yet read from the spoken audio.
- Layout stability (fixed 2026-12-18): detection runs at temperature 0 with a fixed seed (two runs gave identical boxes), objects need 3+ frames for the room box, and the box snaps to real wall lines in the points. Four detection runs on the same model gave the same room (7.1 x 7.8 m), same walls and openings within 5 cm. Not yet tested on a different video or a second scan of the same place.
- Heights are not measured (3 m ceiling, standard door and window heights); widths of openings are clamped because they are measured at an angle.
- Not yet joined into one command with the audio brief and the 3.5-minute scan.

## Ideas to test, none proven yet

- Choose the sharpest frames instead of every nth frame.
- Smaller frames (about 1,000 px wide) and fewer rounds, judged on the same held-out frames each time.
- A free feed-forward model for the camera step (VGGT or MASt3R-SfM): seconds instead of minutes, but a large download and an unknown fit in 8 GB of memory.
- A rented GPU for stage 2.

## One command, tested on an internet video (2026-12-18)

`pipeline/video_to_design.ps1 <video> <name> [-Bearing] [-Known gate=2.8] [-NoSplat]` runs camera step, vision, placing and room fit, then (unless -NoSplat) the splat. The camera model is checked (a floor must exist below nearly all cameras, floor/walls/ceiling must form a box, camera-height and door-height size guesses must agree within 1.6x); if not, the camera step is redone with another method, up to 3 tries.

- Porch frames (own video): 6.3 min including the vision model; the first run's camera model was bad (no floor surface), which the checks now catch.
- 90 s clip of Copped Hall (Wikimedia Commons, CC BY-SA 4.0, a large dining hall): 5.8 min. First camera model rejected (size guesses disagreed 1.7x), the second try gave a 7.2 x 9.7 m room with 4 windows, 1 archway/door and 1 side door. Only 43 of 100 frames were placed; no pillars or fixtures (the vision model has no label for fireplaces, tables or chandeliers). Size is a guess.

## Real usage, as the owner described it (2026-12-18, later)

- **One hall or room at a time.** Users mostly show the design to customers inside the same hall or room they filmed. So one space per run, not a campus or a street.
- **Input is most likely a drone video with spoken directions.** The narrator says what they want in each direction ("stage on the east wall", "catering on the north-west"). A drone video is fast and not steady, and the audio carries the brief.
- **Time: 3 to 5 minutes end to end.** If the pipeline handles a drone-style video of one hall and finishes inside that, it is efficient enough to use.
- **Customers see the result, and the manager may change it** (for example the stage size) afterwards. Generating a first design quickly matters more than a perfect one.

What this means for the pipeline (measured, not guessed, see the next section for the numbers): the camera step and the vision step are the two big costs; the audio step has to be joined to the design (the voice brief already exists in the viewer, it is not yet fed from the same video); and a drone path needs the sharp-frame picking that is now in `video_to_splat.sh`.

## Drone hall test (Anantapur wedding hall, 2026-12-18)

Run on 31 s of an 85 s edited drone video (hall part only), `lift_objects.py --drone`. What it showed:
- Vision: 20 frames in about 125 s. The model boxes stage, pillars, arch, carpet, plants, curtains and whole blocks of chair rows.
- A drone flying straight down the aisle gives a funnel of points: side walls and ceiling are not reconstructed, no doors or windows are found.
  The room is therefore built from the detected objects (blocks of chairs with a side aisle either side, the stage) and a typical 4.5 m height.
- Chair blocks have no tracked points (plain covers). They are placed by casting the box edges onto the floor and chair-back height.
- Scale: no camera height for a drone. A single chair or door of known size sets it; with none the size is only a guess and the script says so.
- Not solved: blocks far from the camera are missed, so the hall is smaller than the real one. Fly along the walls for better results.

## Dense route (2026-12-18): what changed and what it measured

The earlier route (sparse COLMAP points + a 9B vision model drawing boxes) could not give a correct design: 20-43k points, boxes guessed.
The new route (`pipeline/video_to_design_dense.ps1`) uses a feed-forward dense model, MapAnything (Apache-2.0 weights
`facebook/map-anything-apache`, 4.9 GB, kept on C: in `C:\Users\<user>\venue3d-hf`), cloned to `ai/vendor/map-anything`:

1. frames (ffmpeg) -> 2. `ai/dense_geometry.py`: one 3D point per pixel, metric-ish scale, in one shared frame -> 3. `pipeline/scripts/fit_dense.py`:
floor RANSAC, level, square to the rows/walls -> 4. `pipeline/scripts/dense_to_venue.py`: room size, ceiling, aisle carpet, blocks of
chair rows (rows, pitch), stage platform, plus a coloured **detail layer** (`*.detail.venue.splat`, every point that is not an editable
object: flowers, mandap carving, drapes, ceiling). The viewer draws the editable objects and the detail layer together when the splat file
name contains `.detail.`.

Measured on the Anantapur wedding-hall clip (RTX 5050 8 GB): whole run 63 s (frames 7, dense 46 incl. 21 s one-time model load, level 8,
design 3). 12 views and 36 views agree on the room to within 0.3 m (22.1-22.3 x 25.1-25.4 x 5.0-5.4 m). 8 GB GPU: the big model parts are
kept in bf16 (peak 3.7-5.2 GB); more than ~36 views, or a busy GPU, needs fewer views (the script retries with fewer).

Known limits: (1) SCALE. The model's metric scale was about 1.6x too small on this promo clip. Without a real length the scale is a GUESS from
typical banquet chairs/rows (printed in the log). Give `-Aisle <m>` or `-CeilingHeight <m>` to make it exact. (2) Side drapes/walls are only
as good as the points seen. (3) Chairs are drawn as measured blocks, not individual photographed chairs. (4) The stage platform is an editable
box; mandap and backdrop come from the detail layer (not editable yet). (5) A promo video with cuts, split screens and a black frame must be
trimmed to the hall part (`-Start`, `-Seconds`).

## General room mode (2026-12-18)

`pipeline\video_to_design_dense.ps1 <video> <name> -Mode room` (default) runs `pipeline/scripts/room_from_dense.py` on the dense cloud:
normals -> Manhattan frame (perpendicular wall/floor directions) -> "up" = the axis the camera looks along least (works with a rolled
phone) -> floor and ceiling levels, outermost wall planes -> furniture boxes from the occupied space left over -> venue file with
`floorColor` + a photo detail layer. `-Mode hall` keeps the wedding-hall extractor (aisle, chair rows, stage).
Tested on a 24 s single-room clip (Copped Hall dining room): 51 s end to end, room 6.6 x 8.1 x 4.4 m, 5 boxes (table etc.).
Limits: ONE room per clip (a tour through several rooms fits one wrong box: trim to one room with -Start/-Seconds); walls/ceiling that
were never filmed are guessed and the log says so; doors and windows are in the photo layer but not yet separate editable openings; the
size is the model's own unless `-CeilingHeight` / `-KnownWidth` is given (log warns when the ceiling comes out unusual).
