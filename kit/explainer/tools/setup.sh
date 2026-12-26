#!/usr/bin/env bash
# Start a 3D explainer:  bash kit/explainer/tools/setup.sh toon|inside|story <project dir>
#
# The page comes from here. The renderer, the sounds, the mixer and the encoder are the cartoon kit's own, and so are
# the packages, so there is one copy of each. `work/phrases.json` has to be there already: the page reads its times.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cartoon="$here/../cartoon"; cartoon="$(cd "$cartoon" && pwd)"
look="${1:?usage: setup.sh toon|inside|story <project dir>}"; dest="${2:?usage: setup.sh toon|inside|story <project dir>}"
[ -d "$here/$look" ] && [ "$look" != common ] && [ "$look" != tools ] || { echo "there is no look called $look" >&2; exit 2; }
mkdir -p "$dest/web" "$dest/work" "$dest/frames" "$dest/stills" "$dest/out"; dest="$(cd "$dest" && pwd)"
[ -f "$dest/work/phrases.json" ] || { echo "no work/phrases.json in $dest" >&2; exit 2; }
[ -f "$dest/work/words.json" ] || printf '{}\n' > "$dest/work/words.json"
[ -f "$dest/work/voice.json" ] || printf '{}\n' > "$dest/work/voice.json"
cp "$here"/common/* "$dest/web/"; [ "$look" != story ] || cp "$here"/toon/* "$dest/web/"   # a story is the bright look with people in it
cp "$here/$look"/* "$dest/web/"; rm -f "$dest/web/portrait.ts"
# Without ink a tree's corners show, so its leaves are rounder. `-i.old` is what both kinds of sed understand.
if [ "$look" = story ]; then sed -i.old 's/IcosahedronGeometry(d, 2)/IcosahedronGeometry(d, 7)/' "$dest/web/parts.ts"; rm -f "$dest/web/parts.ts.old" "$dest/web/ink.ts"; fi
cp -R "$cartoon/tools" "$dest/tools"; cp -R "$cartoon/audio" "$dest/audio"; cp "$here/tools/audio.py" "$dest/audio/audio.py"; printf '%s\n' "$look" > "$dest/audio/look.txt"
cp "$cartoon/LICENSE.upstream" "$dest/LICENSE.upstream" 2>/dev/null || true
[ -e "$dest/node_modules" ] || ln -s "$cartoon/node_modules" "$dest/node_modules"
cat > "$dest/package.json" <<'JSON'
{ "name": "explainer-3d", "private": true, "type": "module",
  "scripts": { "bundle": "esbuild web/main.ts --bundle --format=esm --outfile=web/bundle.js --target=chrome120 --log-level=warning" } }
JSON
cd "$dest"; ./node_modules/.bin/esbuild web/main.ts --bundle --format=esm --outfile=web/bundle.js --target=chrome120 --log-level=warning
echo "project ready at $dest"
