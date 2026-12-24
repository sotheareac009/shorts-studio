#!/usr/bin/env bash
# A contact sheet of rendered stills, so a whole sequence can be looked at in one picture.
#
#   bash tools/sheet.sh stills/a stills/sheet_a.jpg [columns]
#
# Built with ffmpeg rather than Pillow so the kit needs no imaging library beyond what it already uses.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/_ffmpeg.sh"
FFMPEG="${FFMPEG:-$(pick_ffmpeg ffmpeg)}"
dir="${1:?usage: sheet.sh <dir of jpgs> <out.jpg> [columns]}"
out="${2:?usage: sheet.sh <dir of jpgs> <out.jpg> [columns]}"
cols="${3:-5}"
count=$(find "$dir" -name 'f*.jpg' | wc -l | tr -d ' ')
[ "$count" -gt 0 ] || { echo "no frames in $dir" >&2; exit 1; }
rows=$(( (count + cols - 1) / cols ))
mkdir -p "$(dirname "$out")"
"$FFMPEG" -v error -y -pattern_type glob -i "$dir/f*.jpg" \
  -frames:v 1 -vf "scale=480:480:force_original_aspect_ratio=decrease,tile=${cols}x${rows}:margin=8:padding=6:color=0x11131a" \
  -q:v 3 "$out"
echo "$count frame(s) -> $out"
