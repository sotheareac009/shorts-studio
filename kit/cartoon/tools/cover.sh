#!/usr/bin/env bash
# The picture for a film's cover, staged on its own page.
#
#   bash tools/cover.sh          make cover/, a copy of the film's page to change freely
#   bash tools/cover.sh 0        bundle it and draw frame 0 of it into cover/cover.jpg
#
# A copy, because the film may be drawn again from web/ (in 16:9, in another language) and has to come out the same.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[ -d work ] && [ -f web/main.ts ] || { echo "run this in a film's folder" >&2; exit 2; }
if [ ! -f cover/web/main.ts ]; then
  mkdir -p cover
  cp -R web cover/web; cp -R tools cover/tools; cp package.json cover/package.json
  [ -e cover/node_modules ] || ln -s ../node_modules cover/node_modules
  [ -e cover/work ] || ln -s ../work cover/work
  echo "cover/web is a copy of the page. Change that one, never web/."
fi
[ $# -gt 0 ] || exit 0
frame="$1"
cd cover
./node_modules/.bin/esbuild web/main.ts --bundle --format=esm --outfile=web/bundle.js --target=chrome120 --log-level=warning
rm -rf shot
node tools/render.mjs shot "$frame"
mv "shot/f$(printf '%04d' "$frame").jpg" cover.jpg
echo "cover/cover.jpg"
