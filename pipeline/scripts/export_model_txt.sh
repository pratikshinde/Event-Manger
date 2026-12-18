#!/usr/bin/env bash
# Writes a finished COLMAP model as text so the Windows side can read it:  export_model_txt.sh <work name> <output dir>
set -euo pipefail
source /opt/pipeline/env.sh
model=$(ls -S /root/work/"$1"/sparse/*/images.bin | grep -v "/0_chosen/" | head -1 | xargs dirname)  # the one with most frames, as video_to_splat.sh picks it
mkdir -p "$2"
colmap model_converter --input_path "$model" --output_path "$2" --output_type TXT > /dev/null
echo "model: $model ($(grep -c . "$2/images.txt") lines of images)"
