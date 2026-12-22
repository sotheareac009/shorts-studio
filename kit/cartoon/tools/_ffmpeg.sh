# Find an ffmpeg that actually starts.
#
# A broken Homebrew install is common and it does not fail politely: it aborts in the dynamic linker before main,
# so "is ffmpeg on PATH" is the wrong question and "does ffmpeg run" is the right one. Each candidate is asked for
# its version, and the first one that answers is the one used.
pick_ffmpeg() {
  local want="$1" c
  for c in "${FFMPEG_DIR:-}/$want" "$want" \
           /opt/homebrew/opt/ffmpeg@7/bin/"$want" /usr/local/opt/ffmpeg@7/bin/"$want" \
           /opt/homebrew/bin/"$want" /usr/local/bin/"$want" /usr/bin/"$want"; do
    [ -n "$c" ] || continue
    if command -v "$c" >/dev/null 2>&1 && "$c" -version >/dev/null 2>&1; then printf '%s' "$c"; return 0; fi
  done
  printf '%s' "$want"
}
