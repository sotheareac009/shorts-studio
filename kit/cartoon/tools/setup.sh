#!/usr/bin/env bash
# Start a cartoon project from this kit.
#
#   bash <kit>/tools/setup.sh ~/shorts/the-soldier-who-never-left
#
# Copies the engine, the tools and the audio library into the project, points it at the kit's installed three.js
# and Playwright instead of downloading anything, and bundles once so the page is ready to render. The kit itself
# stays read-only: everything after this happens inside the project.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dest="${1:?usage: setup.sh <project dir>}"
mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"

cp -R "$here/web" "$dest/web"
cp -R "$here/tools" "$dest/tools"
cp -R "$here/audio" "$dest/audio"
cp "$here/STYLE_BIBLE.md" "$dest/STYLE_BIBLE.md" 2>/dev/null || true
cp "$here/LICENSE.upstream" "$dest/LICENSE.upstream" 2>/dev/null || true
mkdir -p "$dest/work" "$dest/frames" "$dest/stills" "$dest/out" "$dest/web/assets"

# The packages are already installed in the kit; link rather than copy so a project costs no disk and no network.
[ -e "$dest/node_modules" ] || ln -s "$here/node_modules" "$dest/node_modules"
cat > "$dest/package.json" <<JSON
{
  "name": "cartoon-short",
  "private": true,
  "type": "module",
  "scripts": {
    "bundle": "esbuild web/main.ts --bundle --format=esm --outfile=web/bundle.js --target=chrome120",
    "watch": "esbuild web/main.ts --bundle --format=esm --outfile=web/bundle.js --target=chrome120 --watch"
  }
}
JSON

cd "$dest"
./node_modules/.bin/esbuild web/main.ts --bundle --format=esm --outfile=web/bundle.js --target=chrome120 >/dev/null
echo "project ready at $dest"
echo "  bundle after every edit:  cd $dest && npm run bundle"
echo "  stills:                   node tools/render.mjs stills/a 5,40,120 --scale 0.5 && bash tools/sheet.sh stills/a stills/sheet_a.jpg"
echo "  full render:              node tools/render.mjs frames 0-\$((N-1))"
