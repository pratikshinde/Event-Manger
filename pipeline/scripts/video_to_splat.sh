#!/usr/bin/env bash
# Drone video (or a folder of photos) -> Gaussian splat .ply
#
#   video-to-splat <video file | photo folder> [name]
#
# Paths are relative to the input folder (pipeline/data/in on the host). The result to design in is
# <out folder>/<name>.venue.splat (upright, floor at zero, estimated real size). The raw <name>.ply is kept too,
# and every intermediate step is kept in <work folder>/<name>/ so a failed run can be resumed.
#
# Folders (environment variables; run.ps1 sets them, Docker uses the defaults):
#   DATA_IN=/data/in   DATA_OUT=/data/out   WORK_ROOT=/data/work
#
# Settings (environment variables, all optional):
#   FPS=6            frames per second to pull out of a video
#   MAX_FRAMES=300   if the video would give more frames than this, the rate is lowered
#   WIDTH=1600       frames are shrunk to this width (smaller = less memory, faster)
#   ITERS=15000      training steps (30000 is the Nerfstudio default; 15000 is good enough to judge a scan)
#   MATCHER=...          "exhaustive" (default up to 400 frames) or "sequential" (default above that)
#   CAMERA_HEIGHT=1.5    how high the camera was held, in metres: sets the estimated real size (use the flying height for a drone)
#   FORCE=1          redo every step even if its result already exists
set -euo pipefail

if [[ $# -lt 1 || "$1" == "-h" || "$1" == "--help" ]]; then
  sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
fi

DATA_IN="${DATA_IN:-/data/in}"
DATA_OUT="${DATA_OUT:-/data/out}"
WORK_ROOT="${WORK_ROOT:-/data/work}"
IN_ARG="$1"
NAME="${2:-$(basename "${IN_ARG%.*}")}"
FPS="${FPS:-6}"
MAX_FRAMES="${MAX_FRAMES:-300}"
WIDTH="${WIDTH:-1600}"
ITERS="${ITERS:-15000}"
FORCE="${FORCE:-0}"

if [[ "$IN_ARG" = /* ]]; then IN="$IN_ARG"; else IN="$DATA_IN/$IN_ARG"; fi
W="$WORK_ROOT/$NAME"
OUT="$DATA_OUT/$NAME.ply"
[[ -e "$IN" ]] || { echo "Input not found: $IN (put it in pipeline/data/in)"; exit 1; }
mkdir -p "$W" "$DATA_OUT"
exec > >(tee -a "$W/pipeline.log") 2>&1

step() { echo; echo "=== $(date +%H:%M:%S)  $* ==="; }
need() { [[ "$FORCE" = "1" ]] || return 1; }   # true when a step must be redone even though its result exists

# ---------------------------------------------------------------- 1. frames
IMG="$W/images"
if need || [[ -z "$(ls -A "$IMG" 2>/dev/null)" ]]; then
  step "1/4 frames"
  rm -rf "$IMG"; mkdir -p "$IMG"
  if [[ -d "$IN" ]]; then
    n=0
    for f in "$IN"/*.{jpg,jpeg,png,JPG,JPEG,PNG}; do
      [[ -e "$f" ]] || continue
      n=$((n + 1)); ffmpeg -loglevel error -i "$f" -vf "scale='min($WIDTH,iw)':-2" -q:v 2 "$IMG/$(printf %05d "$n").jpg"
    done
  else
    dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$IN")
    rate=$(python - <<EOF
d=float("$dur"); fps=float("$FPS"); mx=float("$MAX_FRAMES")
print(round(min(fps, mx / d), 3))
EOF
)
    echo "video is ${dur}s long: taking $rate frames per second"
    ffmpeg -loglevel error -stats -i "$IN" -vf "fps=$rate,scale='min($WIDTH,iw)':-2" -q:v 2 "$IMG/%05d.jpg"
  fi
  echo "frames: $(ls "$IMG" | wc -l)"
else
  echo "(frames already extracted: $(ls "$IMG" | wc -l))"
fi
[[ $(ls "$IMG" | wc -l) -ge 20 ]] || { echo "Fewer than 20 frames. A scan needs many overlapping views."; exit 1; }

# ---------------------------------------------------------------- 2. camera positions (COLMAP)
SPARSE="$W/sparse"
# Exhaustive matching compares every frame with every other one. It is slower than "sequential" but it reconnects the
# walk when the phone turns or passes a doorway: on the first test video it placed 121 frames instead of 87.
if [[ -z "${MATCHER:-}" ]]; then
  if (( $(ls "$IMG" | wc -l) <= 400 )); then MATCHER=exhaustive; else MATCHER=sequential; fi
fi
best_model() { # the reconstruction that registered the most images (0_chosen is only a copy made below)
  ls -S "$SPARSE"/*/images.bin 2>/dev/null | grep -v "/0_chosen/" | head -1 | xargs -r dirname
}
count_images() { colmap model_analyzer --path "$1" 2>&1 | grep -oiE "Registered images: *[0-9]+" | grep -oE "[0-9]+$" | head -1 || true; }
# COLMAP often returns several separate pieces. Pieces that share a few frames can be joined into one.
merge_models() {
  local base other log joined=0
  base="$(best_model)"
  [[ -n "$base" ]] || return 0
  for other in "$SPARSE"/[0-9] "$SPARSE"/[0-9][0-9]; do
    [[ -f "$other/images.bin" && "$other" != "$base" ]] || continue
    rm -rf "$W/merge_tmp"; mkdir -p "$W/merge_tmp"
    log="$(colmap model_merger --input_path1 "$base" --input_path2 "$other" --output_path "$W/merge_tmp" 2>&1 || true)"
    if [[ "$log" == *"Merge succeeded"* ]] && (( $(count_images "$W/merge_tmp") > $(count_images "$base") )); then
      rm -rf "$SPARSE/merged"; mv "$W/merge_tmp" "$SPARSE/merged"; base="$SPARSE/merged"; joined=1
      echo "joined $(basename "$other"): now $(count_images "$base") frames"
    fi
  done
  rm -rf "$W/merge_tmp"
  if (( joined )); then colmap bundle_adjuster --input_path "$SPARSE/merged" --output_path "$SPARSE/merged"; fi
}
if need || [[ -z "$(best_model)" ]]; then
  step "2/4 camera positions (COLMAP, GPU, $MATCHER matching)"
  rm -rf "$SPARSE" "$W/database.db"; mkdir -p "$SPARSE"
  colmap feature_extractor --database_path "$W/database.db" --image_path "$IMG" \
    --ImageReader.single_camera 1 --ImageReader.camera_model OPENCV \
    --FeatureExtraction.use_gpu 1
  if [[ "$MATCHER" = "sequential" ]]; then
    colmap sequential_matcher --database_path "$W/database.db" --FeatureMatching.use_gpu 1 --SequentialMatching.overlap 15
  else
    colmap exhaustive_matcher --database_path "$W/database.db" --FeatureMatching.use_gpu 1
  fi
  colmap mapper --database_path "$W/database.db" --image_path "$IMG" --output_path "$SPARSE"
  merge_models
fi
MODEL="$(best_model)"
[[ -n "$MODEL" ]] || { echo "COLMAP could not build a camera model. The footage probably has too little overlap or too much blur."; exit 1; }
# (COLMAP's log lines start with a date stamp, so take the number after "Registered images:", not the first number.)
registered=$(count_images "$MODEL")
total=$(ls "$IMG" | wc -l)
echo "COLMAP model: $MODEL  (registered images: ${registered:-unknown} of $total)"
if [[ -n "${registered:-}" ]] && (( registered * 10 < total * 6 )); then
  echo "WARNING: COLMAP placed only $registered of $total frames. The scan will cover only part of the space and look broken."
  echo "         Usual causes: low-resolution or heavily compressed video, fast turns, motion blur, plain walls. Film again with slower movement, and use the original file from the phone, not a forwarded copy."
fi

# Nerfstudio's colmap loader wants images/ and sparse/0 side by side.
if [[ "$MODEL" != "$SPARSE/0" ]]; then rm -rf "$SPARSE/0_chosen"; cp -r "$MODEL" "$SPARSE/0_chosen"; REL="sparse/0_chosen"; else REL="sparse/0"; fi

# ---------------------------------------------------------------- 3. training
CFG="$(find "$W/outputs/$NAME" -name config.yml 2>/dev/null | sort | tail -1 || true)"
if need || [[ -z "$CFG" || ! -d "$(dirname "$CFG")/nerfstudio_models" ]]; then
  step "3/4 training ($ITERS steps)"
  ns-train splatfacto --data "$W" --output-dir "$W/outputs" --experiment-name "$NAME" \
    --max-num-iterations "$ITERS" --vis viewer --viewer.quit-on-train-completion True \
    colmap --colmap-path "$REL" --images-path images
  CFG="$(find "$W/outputs/$NAME" -name config.yml | sort | tail -1)"
fi

# ---------------------------------------------------------------- 4. export
if need || [[ ! -s "$OUT" ]]; then
  step "4/4 export"
  rm -rf "$W/export"; mkdir -p "$W/export"
  ns-export gaussian-splat --load-config "$CFG" --output-dir "$W/export"
  cp "$W/export/splat.ply" "$OUT"
fi

# ---------------------------------------------------------------- 5. make it ready to design in
VENUE="$DATA_OUT/$NAME.venue.splat"
step "upright, floor, size, clean-up"
python "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/align_scan.py" \
  --ply "$OUT" --model "$MODEL" --run "$(dirname "$CFG")" --out "$VENUE"

step "done"
ls -lh "$VENUE" "$OUT"
echo "Open the viewer's Venue tab, click \"Load scan...\" and pick $NAME.venue.splat (in pipeline/data/out)."
echo "It is already upright with the floor at zero. The size is an estimate: measure something of known length to correct it."
