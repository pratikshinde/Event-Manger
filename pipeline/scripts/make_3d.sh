#!/usr/bin/env bash
# One video -> a 3D model of the place, inside a time budget. Run it through ../make_3d.ps1.
#
#   make_3d.sh <video> <name> [start seconds] [length seconds]     (0 0 = the whole video)
#
# Environment: DATA_OUT (results), WORK_ROOT (working files), BUDGET_MIN=18, CAMERA_HEIGHT=1.5, MAX_FRAMES=180,
#              MAX_STEPS=15000 (lower it for a rough, quick run)
#              QUICK=1: camera positions only (about 3 min): room size and filmed path, no 3D picture of the room
#              POLISH=1: the finished walk-through (about 40 min). Longer training, the detail pass, then polish.py:
#              preview path, blur cleanup, plain floor and walls. NO_WALLS=1 for places that are not a closed room.
#              OUTSIDE=indoor-only (imagine the outside) or outside-recorded (invent nothing): required with POLISH.
set -euo pipefail

SRC="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
video="$1"; name="$2"; start="${3:-0}"; length="${4:-0}"
export DATA_OUT="${DATA_OUT:-/data/out}" WORK_ROOT="${WORK_ROOT:-/root/work/make3d}"
if [[ "${POLISH:-0}" == 1 ]]; then
  # asked now, not after half an hour of work
  [[ "${OUTSIDE:-}" == indoor-only || "${OUTSIDE:-}" == outside-recorded ]] || { echo "POLISH=1 needs OUTSIDE=indoor-only or outside-recorded"; exit 1; }
  export DETAIL=1; MAX_STEPS="${MAX_STEPS:-20000}"
fi
budget=$(( ${BUDGET_MIN:-18} * 60 ))
[[ "$name" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "The name may only contain letters, digits, - and _: $name"; exit 1; }
[[ -f "$video" ]] || { echo "Video not found: $video"; exit 1; }
mkdir -p "$DATA_OUT" "$WORK_ROOT"
# an earlier result is never overwritten
base="$name"; n=2
while [[ -e "$DATA_OUT/$name.venue.splat" || -e "$DATA_OUT/$name.ply" || -e "$WORK_ROOT/$name" ||
         -e "$DATA_OUT/$name-refined.venue.splat" || -e "$DATA_OUT/$name-aisle.venue.splat" ||
         -e "$DATA_OUT/$name-hall.venue.splat" || -e "$DATA_OUT/$name.quick.json" ]]; do name="$base-$n"; n=$((n + 1)); done

W="$WORK_ROOT/$name"
mkdir "$W"; mkdir "$W/scripts"
# the repository is checked out on Windows: strip line endings bash cannot read
for f in "$SRC"/*.py "$SRC"/video_to_splat.sh; do sed 's/\r$//' "$f" > "$W/scripts/$(basename "$f")"; done

SECONDS=0
trim=()
[[ "$start" != "0" ]] && trim+=(-ss "$start")
[[ "$length" != "0" ]] && trim+=(-t "$length")
# a video filmed with the phone on its side, without saying so in the file, would give a model lying on its side
turn=()
case "${ROTATE:-}" in
  "") ;;
  left) turn=(-vf transpose=2) ;;
  right) turn=(-vf transpose=1) ;;
  half) turn=(-vf "hflip,vflip") ;;
  *) echo "ROTATE must be left, right or half: $ROTATE"; exit 1 ;;
esac
if (( ${#trim[@]} + ${#turn[@]} )); then
  ffmpeg -nostdin -loglevel error "${trim[@]}" -i "$video" "${turn[@]}" -c:v libx264 -crf 12 -an "$W/clip.mp4"
  video="$W/clip.mp4"
fi

# about 1.6 million pixels a frame whatever the shape of the video (an upright phone video has its rotation noted in it)
if [[ -z "${WIDTH:-}" ]]; then
  WIDTH="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height:stream_side_data=rotation -of json "$video" | python -c '
import json, sys
s = json.load(sys.stdin)["streams"][0]
w, h = s["width"], s["height"]
if any(abs(int(d.get("rotation", 0))) % 180 == 90 for d in s.get("side_data_list", [])):
    w, h = h, w
print(min(w, int((1.6e6 * w / h) ** 0.5) // 2 * 2))')"
fi
export WIDTH
if [[ "${DETAIL:-0}" == 1 ]]; then
  # Keep more camera views without caching several GB of images on the GPU.
  export MAX_FRAMES="${MAX_FRAMES:-300}"
  export DETAIL_TRAIN="--pipeline.datamanager.cache-images cpu"
fi

# the lens is learned from short stretches first: solving it together with every position failed on a large hall
export FPS=6 MAX_FRAMES="${MAX_FRAMES:-180}" MATCHER=walk FEATURES=8192 MAPPER=incremental CALIBRATE=1
# one frame at a time: the all-at-once method broke the path wherever the camera swung round near a bare wall.
# These settings refine less often than the defaults; 300 frames of a large hall were placed in under 3 minutes.
export MAPPER_OPTS="--Mapper.ba_global_frames_ratio 1.4 --Mapper.ba_global_points_ratio 1.4 --Mapper.ba_global_max_num_iterations 20 --Mapper.ba_global_max_refinements 2 --Mapper.ba_local_max_num_iterations 12"

STOP_AFTER=camera bash "$W/scripts/video_to_splat.sh" "$video" "$name"
t_camera=$SECONDS
sleep 2 # the log is written through a pipe
model="$(grep -oE "COLMAP model: [^ ]+" "$W/pipeline.log" | tail -1 | awk '{print $3}')"
python "$W/scripts/coverage.py" "$model" "$W/coverage.json" | tee -a "$W/pipeline.log"

if [[ "${QUICK:-0}" == 1 ]]; then
  python "$W/scripts/quick_size.py" "$model" "$DATA_OUT/$name.quick.json"
  python "$W/scripts/camera_tour.py" "$model" "$DATA_OUT/$name.quick.json" "$DATA_OUT/$name.tour.json" 30 "$W/images" "$DATA_OUT/$name.photos.json" ||
    echo "Could not work out the filmed path"
  # many more views, for the pictures of the walls (video_to_event.ps1 deletes this file when it has used it)
  python "$W/scripts/camera_tour.py" "$model" "$DATA_OUT/$name.quick.json" "$W/tour-again.json" 30 "$W/images" "$DATA_OUT/$name.frames.json" 72 ||
    echo "Could not keep the views for the wall pictures"
  rm -rf "$W/database.db" "$W/clip.mp4"
  echo "Room measured in $((SECONDS / 60)) min $((SECONDS % 60)) s: $name.quick.json"
  exit 0
fi

# train for as long as the time budget allows (export and the quality check take about 2.5 minutes after it)
left=$(( budget - SECONDS - 150 ))
steps=$(python -c "print(min(${MAX_STEPS:-15000}, max(7000, int($left / 0.062) // 500 * 500)))")
# polishing always trains in full: a budget used up by slow camera solving must not cut the quality
stop=$((steps * 7 / 10))
if [[ "${POLISH:-0}" == 1 ]]; then steps="${MAX_STEPS}"; stop=$((steps * 6 / 10)); fi
echo "camera positions took $((t_camera / 60)) min $((t_camera % 60)) s: training $steps steps"
before=$SECONDS
# stop adding splats at 70% so that the rest of the training sharpens what is there
ITERS="$steps" TRAIN_OPTS="--pipeline.model.stop-split-at $stop ${DETAIL_TRAIN:-}" bash "$W/scripts/video_to_splat.sh" "$video" "$name"
t_train=$((SECONDS - before))

echo; echo "=== quality check ==="
config="$(find "$W/outputs/$name" -name config.yml | sort | tail -1)"
ns-eval --load-config "$config" --output-path "$W/eval.json" --render-output-path "$W/eval-renders" >"$W/eval.log" 2>&1 ||
  echo "The quality check failed (the 3D model is fine): see $W/eval.log"
echo
python "$W/scripts/report.py" "$W" "$DATA_OUT" "$name" "$t_camera" "$t_train" "$SECONDS" "$steps"
# the path and angles that were filmed, so a preview can repeat them
python "$W/scripts/camera_tour.py" "$model" "$DATA_OUT/$name.venue.splat.json" "$DATA_OUT/$name.tour.json" 30 ||
  echo "Could not work out the filmed path (the 3D model is fine)"
if [[ "${DETAIL:-0}" == 1 ]]; then
  echo "=== native detail pass (outside the training budget) ==="
  python "$W/scripts/align_scan.py" --ply "$DATA_OUT/$name.ply" --model "$model" \
    --run "$(dirname "$config")" --out "$W/detail.venue.splat" --detail
  python "$W/scripts/source_frames.py" "$video" "$W/images" "$W/native-detail"
  preview=(--preview)
  if [[ "${LEVEL_AISLE:-0}" == 1 ]]; then preview=(); fi
  python "$W/scripts/refine_detail.py" "$W/native-detail" "$model" "$W/detail.venue.splat" \
    "$DATA_OUT/$name-refined" --baseline "$DATA_OUT/$name.venue.splat" "${preview[@]}"
  echo "Detailed scan: $name-refined.venue.splat"
  if [[ "${LEVEL_AISLE:-0}" == 1 ]]; then
    python "$W/scripts/refine_detail.py" "$W/native-detail" "$model" "$DATA_OUT/$name-refined.venue.splat" \
      "$DATA_OUT/$name-aisle" --level-aisle --surface-support --epochs 6
    python "$W/scripts/refine_detail.py" "$W/native-detail" "$model" "$DATA_OUT/$name-aisle.venue.splat" \
      "$DATA_OUT/$name-hall" --baseline "$DATA_OUT/$name-refined.venue.splat" --end-walls --epochs 4 --preview
    echo "Level hall scan: $name-hall.venue.splat"
  fi
fi
if [[ "${POLISH:-0}" == 1 ]]; then
  echo "=== finishing: preview path, blur cleanup, floor and walls ==="
  length_s="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$video")"
  walls=(); [[ "${NO_WALLS:-0}" == 1 ]] && walls=(--no-walls)
  walls+=("--$OUTSIDE")
  python "$W/scripts/polish.py" "$W/native-detail" "$model" "$DATA_OUT/$name-refined.venue.splat" \
    "$DATA_OUT/$name" "$length_s" "${walls[@]}"
fi
rm -rf "$W/database.db" "$W/database.global.db" "$W/export" "$W/clip.mp4" "$W/eval-renders"
echo
echo "3D model: $name.venue.splat  (viewer: Hall -> Load scan...)"
