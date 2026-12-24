#!/usr/bin/env bash
# Turn the rendered frames and the mix into the film, then check it.
#
#   bash tools/finish.sh "The Soldier Who Never Left" [frames dir] [mix.wav]
#
# Loudness is one linear gain to about -14 LUFS followed by a peak limiter at -1 dBFS. One gain, not a compressor:
# the voice-to-music ratio was set in mix.py and nothing here is allowed to move it.
#
# Then it looks for the two faults that survive a good render and ruin a short: a frozen picture (a span of
# identical frames, usually a shot whose motion was never wired up) and a black frame (a camera inside geometry).
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/_ffmpeg.sh"
FFMPEG="${FFMPEG:-$(pick_ffmpeg ffmpeg)}"
FFPROBE="${FFPROBE:-$(pick_ffmpeg ffprobe)}"
title="${1:?usage: finish.sh \"Title\" [frames dir] [mix.wav]}"
frames="${2:-frames}"
mix="${3:-mix.wav}"
fps="${FPS:-30}"
mkdir -p out
slug=$(printf '%s' "$title" | tr '[:upper:]' '[:lower:]' | sed -e 's/[^a-z0-9][^a-z0-9]*/-/g' -e 's/^-//' -e 's/-$//')
film="out/${slug:-short}.mp4"

[ -d "$frames" ] || { echo "no frames directory at $frames" >&2; exit 1; }
[ -f "$mix" ] || { echo "no mix at $mix" >&2; exit 1; }

# Captions, when something has written some.
#
# They are burned here, in the one encode that makes the film, rather than in
# a pass of their own afterwards: a second pass over a finished h264 file
# costs minutes and a generation of quality for a line of text that could
# have ridden along with the first. Nothing in this kit writes the file; the
# engine that speaks the voiceover does, because it is the only thing that
# knows when each word is said.
#
# CAPTIONS points somewhere else; CAPTION_FONTS is a folder of .ttf files for
# libass to look in, which matters because the caption font is a static Black
# cut that is usually not installed on the machine.
captions="${CAPTIONS:-work/captions.ass}"
vfargs=()
if [ -f "$captions" ]; then
  # ffmpeg filter arguments treat ':' and '\' as syntax, even inside a path.
  esc() { local v=$1; v=${v//\\/\\\\}; v=${v//:/\\:}; v=${v//\'/\\\'}; printf '%s' "$v"; }
  filter="ass=filename=$(esc "$captions")"
  # `[ -n x ] && y` would be a bug here: with `set -e` an AND-list whose
  # test fails takes the whole script down with it.
  if [ -n "${CAPTION_FONTS:-}" ]; then filter="$filter:fontsdir=$(esc "$CAPTION_FONTS")"; fi
  vfargs=(-vf "$filter")
  echo "burning the captions in $captions"
fi

echo "measuring the mix"
# The summary ebur128 prints at the end is an info-level message, so quieting ffmpeg right down would throw
# away the very number this is here to read.
lufs=$("$FFMPEG" -hide_banner -nostats -i "$mix" -af ebur128=peak=true -f null - 2>&1 | awk '/^ *I: +-?[0-9.]+ LUFS/ { v=$2 } END { print v }')
case "$lufs" in
  -[0-9]*|[0-9]*) ;;
  *) echo "  could not measure the mix; leaving its level alone" >&2; lufs=-14 ;;
esac
gain=$(awk -v l="$lufs" 'BEGIN { printf "%.2f", -14.0 - l }')
echo "  integrated ${lufs} LUFS, applying ${gain} dB"

# The sound goes with the picture when the film has an ending. The engine says from when, and for how long.
fade=""
if [ -s work/fade.txt ]; then
  read -r from long < work/fade.txt
  case "$from$long" in *[!0-9.]*) ;; *) fade=",afade=t=out:st=$from:d=$long" ;; esac
fi

echo "encoding"
"$FFMPEG" -v error -y -framerate "$fps" -pattern_type glob -i "$frames/f*.jpg" -i "$mix" \
  ${vfargs[@]+"${vfargs[@]}"} \
  -af "volume=${gain}dB,alimiter=limit=0.891:level=disabled$fade" \
  -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -profile:v high -level 4.2 \
  -c:a aac -b:a 192k -ar 48000 -ac 2 \
  -movflags +faststart -shortest \
  -metadata title="$title" \
  "$film"

# A note for whoever asked for the captions, so it can tell the difference
# between a film with them and a film encoded some other way.
if [ -f "$captions" ]; then printf '%s\n' "$film" > "$(dirname "$captions")/captions.burned"; fi

secs=$("$FFPROBE" -v error -show_entries format=duration -of csv=p=0 "$film")
echo "  $film  ${secs}s  $(du -h "$film" | cut -f1)"

echo "checking for frozen and black frames"
# Not the closing card, which is meant to be plain.
froze=$("$FFMPEG" -v info ${fade:+-t "$from"} -i "$film" -vf "freezedetect=n=-55dB:d=0.4" -map 0:v -f null - 2>&1 | grep -c "freeze_start" || true)
black=$("$FFMPEG" -v info -i "$film" -vf "blackdetect=d=0.05:pix_th=0.05" -map 0:v -f null - 2>&1 | grep -c "black_start" || true)
echo "  frozen spans of 0.4 s or more: $froze"
echo "  black spans: $black"
[ "$froze" = "0" ] || echo "  ^ look at these: a shot with nothing moving reads as a bug to a viewer"
[ "$black" = "0" ] || echo "  ^ look at these: usually the camera is inside something"

echo "QA sheet"
tmp=$(mktemp -d)
"$FFMPEG" -v error -y -i "$film" -vf "fps=1,scale=480:480:force_original_aspect_ratio=decrease,tile=6x4:margin=8:padding=6:color=0x11131a" -frames:v 1 -q:v 3 "out/qa_sheet.jpg" || true
rm -rf "$tmp"
echo "  out/qa_sheet.jpg"
echo "done: $film"
