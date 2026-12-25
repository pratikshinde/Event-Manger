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
#   MATCHER=sequential   "sequential" (neighbouring frames, default) or "exhaustive" (every pair: slower, reconnects a walk that doubles back)
#   CAMERA_HEIGHT=1.5    how high the camera was held, in metres: sets the estimated real size (use the flying height for a drone)
#   MAPPER=global        how camera positions are solved: "global" (all at once, default) or "incremental" (one frame at a time, much slower)
#   PREVIEW=1            fastest, for a first look: FAST=1 plus at most 100 frames, 1000 px wide, 3500 training steps
#   FAST=1               draft: the defaults with 7000 training steps. About 11 min on 300 frames, but a visibly worse picture.
#   FORCE=1          redo every step even if its result already exists
#   SHARP=0          do not pick the sharpest frames (default: look at 3x as many and keep the sharpest of each stretch)
#   CALIBRATE=1      learn the lens from short stretches of the video before placing every frame
#   STOP_AFTER=camera  stop once the camera positions are known (the design needs only these)
#   MATCHER=walk         neighbouring frames, plus the start against the end (for one continuous walk round a place)
#   MATCHER=hybrid       next 20 frames plus every 4th with every 4th: nearly as reliable as exhaustive, much faster
#   FEATURES=4096        picture features per frame (COLMAP default 8192)
#   MAPPER_OPTS="..."    extra options for the chosen mapper
#   TRAIN_OPTS="..."     extra options for ns-train splatfacto
set -euo pipefail

if [[ $# -lt 1 || "$1" == "-h" || "$1" == "--help" ]]; then
  sed -n '2,29p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
fi

DATA_IN="${DATA_IN:-/data/in}"
DATA_OUT="${DATA_OUT:-/data/out}"
WORK_ROOT="${WORK_ROOT:-/data/work}"
IN_ARG="$1"
NAME="${2:-$(basename "${IN_ARG%.*}")}"
if [[ "${PREVIEW:-0}" = "1" ]]; then FAST=1; MAX_FRAMES="${MAX_FRAMES:-100}"; WIDTH="${WIDTH:-1000}"; ITERS="${ITERS:-3500}"; fi
FPS="${FPS:-6}"
MAX_FRAMES="${MAX_FRAMES:-300}"
WIDTH="${WIDTH:-1600}"
if [[ "${FAST:-0}" = "1" ]]; then ITERS="${ITERS:-7000}"; fi
ITERS="${ITERS:-15000}"
FORCE="${FORCE:-0}"
MAPPER="${MAPPER:-global}"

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
    if [[ "${SHARP:-1}" = "1" ]]; then
      # look at 3x as many frames, then keep the sharpest of each stretch: fast or shaky footage still gives clean frames
      want=$(python -c "print(max(20, round($rate * $dur)))")
      cand="$W/candidates"; rm -rf "$cand"; mkdir -p "$cand"
      ffmpeg -loglevel error -stats -i "$IN" -vf "fps=$(python -c "print(round($rate * 3, 3))"),scale='min($WIDTH,iw)':-2" -q:v 2 "$cand/%05d.jpg"
      python "$(dirname "$(readlink -f "$0")")/pick_sharp.py" "$cand" "$IMG" "$want"
      rm -rf "$cand"
    else
      ffmpeg -loglevel error -stats -i "$IN" -vf "fps=$rate,scale='min($WIDTH,iw)':-2" -q:v 2 "$IMG/%05d.jpg"
    fi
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
  MATCHER=sequential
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
  step "2/4 camera positions (COLMAP, GPU, $MATCHER matching, $MAPPER mapper)"
  rm -rf "$SPARSE" "$W/database.db"; mkdir -p "$SPARSE"
  camera=(--ImageReader.camera_model OPENCV)
  if [[ "${CALIBRATE:-0}" = "1" ]]; then
    lens=""; saved=""
    if [[ -n "${PHONE:-}" && -n "${LENS_DIR:-}" ]]; then
      # a phone's lens does not change between videos of the same shape, so it is learned once
      saved="$LENS_DIR/$PHONE-$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=x "$IMG/$(ls "$IMG" | head -1)").txt"
      if [[ -s "$saved" ]]; then lens="$(cat "$saved")"; echo "lens: reusing the one learned for $PHONE"; fi
    fi
    if [[ -z "$lens" ]]; then
      lens="$(python "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/calibrate_lens.py" "$IMG" "$W/calibrate")" || lens=""
      if [[ -n "$saved" && -n "$lens" ]]; then mkdir -p "$LENS_DIR"; echo "$lens" > "$saved"; fi
    fi
    if [[ -n "$lens" ]]; then camera=(--ImageReader.camera_model RADIAL --ImageReader.camera_params "$lens"); fi
  fi
  colmap feature_extractor --database_path "$W/database.db" --image_path "$IMG" \
    --ImageReader.single_camera 1 "${camera[@]}" \
    --FeatureExtraction.use_gpu 1 ${FEATURES:+--SiftExtraction.max_num_features "$FEATURES"}
  if [[ "$MATCHER" = "walk" ]]; then
    # Each frame with frames filmed around it, plus the first frames against the last (the walk ends where it began).
    # Matching across a whole hall is left out on purpose: its aisles look alike and were folded onto each other.
    colmap sequential_matcher --database_path "$W/database.db" --FeatureMatching.use_gpu 1 --SequentialMatching.overlap 20
    python "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/match_pairs.py" "$IMG" "$W/pairs.txt" ends 25
    colmap matches_importer --database_path "$W/database.db" --match_list_path "$W/pairs.txt" --match_type pairs --FeatureMatching.use_gpu 1
  elif [[ "$MATCHER" = "hybrid" ]]; then
    python "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/match_pairs.py" "$IMG" "$W/pairs.txt" 20 4
    colmap matches_importer --database_path "$W/database.db" --match_list_path "$W/pairs.txt" --match_type pairs --FeatureMatching.use_gpu 1
  elif [[ "$MATCHER" = "sequential" ]]; then
    colmap sequential_matcher --database_path "$W/database.db" --FeatureMatching.use_gpu 1 --SequentialMatching.overlap 30
  else
    colmap exhaustive_matcher --database_path "$W/database.db" --FeatureMatching.use_gpu 1
  fi
  if [[ "$MAPPER" = "global" ]]; then
    # global_mapper changes the database it reads, so give it a copy
    cp "$W/database.db" "$W/database.global.db"
    colmap global_mapper --database_path "$W/database.global.db" --image_path "$IMG" --output_path "$SPARSE" ${MAPPER_OPTS:-} || true
    placed=0; if [[ -n "$(best_model)" ]]; then placed=$(count_images "$(best_model)"); fi
    if (( ${placed:-0} * 10 < $(ls "$IMG" | wc -l) * 6 )); then
      echo "The fast method placed only ${placed:-0} frames, so trying the slower one."
      rm -rf "$SPARSE"; mkdir -p "$SPARSE"
      colmap mapper --database_path "$W/database.db" --image_path "$IMG" --output_path "$SPARSE"
    fi
  else
    colmap mapper --database_path "$W/database.db" --image_path "$IMG" --output_path "$SPARSE" ${MAPPER_OPTS:-}
  fi
  merge_models
fi
MODEL="$(best_model)"
[[ -n "$MODEL" ]] || { echo "COLMAP could not build a camera model. The footage probably has too little overlap or too much blur."; exit 1; }
# one frame flung far from the walk would squash the whole scene in training, so such frames are removed
cleaned="$(python "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/drop_lost_frames.py" "$MODEL" "$W/clean_model")" || cleaned=""
[[ -z "$cleaned" ]] || MODEL="$cleaned"
# (COLMAP's log lines start with a date stamp, so take the number after "Registered images:", not the first number.)
registered=$(count_images "$MODEL")
total=$(ls "$IMG" | wc -l)
echo "COLMAP model: $MODEL  (registered images: ${registered:-unknown} of $total)"
if [[ -n "${registered:-}" ]] && (( registered * 10 < total * 6 )); then
  echo "WARNING: COLMAP placed only $registered of $total frames. The scan will cover only part of the space and look broken."
  echo "         Usual causes: low-resolution or heavily compressed video, fast turns, motion blur, plain walls. Film again with slower movement, and use the original file from the phone, not a forwarded copy."
fi

if [[ "${STOP_AFTER:-}" = "camera" ]]; then echo "Stopping after the camera step (STOP_AFTER=camera)."; exit 0; fi

# Nerfstudio's colmap loader wants images/ and sparse/0 side by side.
if [[ "$MODEL" != "$SPARSE/0" ]]; then rm -rf "$SPARSE/0_chosen"; cp -r "$MODEL" "$SPARSE/0_chosen"; REL="sparse/0_chosen"; else REL="sparse/0"; fi

# ---------------------------------------------------------------- 3. training
CFG="$(find "$W/outputs/$NAME" -name config.yml 2>/dev/null | sort | tail -1 || true)"
if need || [[ -z "$CFG" || ! -d "$(dirname "$CFG")/nerfstudio_models" ]]; then
  step "3/4 training ($ITERS steps)"
  ns-train splatfacto --data "$W" --output-dir "$W/outputs" --experiment-name "$NAME" \
    --max-num-iterations "$ITERS" --vis viewer --viewer.quit-on-train-completion True ${TRAIN_OPTS:-} \
    colmap --colmap-path "$REL" --images-path images --downscale-factor 1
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
