#!/usr/bin/env bash
# Drone video (or a folder of photos) -> Gaussian splat .ply
#
#   video-to-splat <video file | photo folder> [name]
#
# Paths are relative to the input folder (pipeline/data/in on the host). The result is <out folder>/<name>.ply,
# and every intermediate step is kept in <work folder>/<name>/ so a failed run can be resumed.
#
# Folders (environment variables; run.ps1 sets them, Docker uses the defaults):
#   DATA_IN=/data/in   DATA_OUT=/data/out   WORK_ROOT=/data/work
#
# Settings (environment variables, all optional):
#   FPS=2            frames per second to pull out of a video
#   MAX_FRAMES=300   if the video would give more frames than this, the rate is lowered
#   WIDTH=1600       frames are shrunk to this width (smaller = less memory, faster)
#   ITERS=15000      training steps (30000 is the Nerfstudio default; 15000 is good enough to judge a scan)
#   MATCHER=sequential   "sequential" for video, "exhaustive" for unordered photos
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
FPS="${FPS:-2}"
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

if [[ -d "$IN" ]]; then MATCHER="${MATCHER:-exhaustive}"; else MATCHER="${MATCHER:-sequential}"; fi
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
best_model() { # the reconstruction that registered the most images
  ls -S "$SPARSE"/*/images.bin 2>/dev/null | head -1 | xargs -r dirname
}
if need || [[ -z "$(best_model)" ]]; then
  step "2/4 camera positions (COLMAP, GPU)"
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
fi
MODEL="$(best_model)"
[[ -n "$MODEL" ]] || { echo "COLMAP could not build a camera model. The footage probably has too little overlap or too much blur."; exit 1; }
registered=$(colmap model_analyzer --path "$MODEL" 2>&1 | grep -i "registered images" | grep -oE "[0-9]+" | head -1 || true)
echo "COLMAP model: $MODEL  (registered images: ${registered:-unknown} of $(ls "$IMG" | wc -l))"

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

step "done"
ls -lh "$OUT"
echo "Open the viewer's Venue tab, click \"Load scan...\" and pick this file (it is in pipeline/data/out)."
echo "Then turn it upright, set the real size by measuring a door, and set the floor."
