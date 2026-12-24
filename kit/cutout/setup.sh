#!/usr/bin/env bash
# The drawing library, in a folder of its own. About 80 MB, once. Safe to run again.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v pkg-config >/dev/null || ! pkg-config --exists cairo; then
  echo "The 2D drawing kit needs cairo. Run: brew install cairo pkg-config" >&2; exit 1
fi
for py in python3.11 python3.12 python3.13 python3.14 python3; do
  if command -v "$py" >/dev/null && "$py" -c 'import sys; sys.exit(sys.version_info < (3, 11))'; then break; fi
  py=""
done
[ -n "${py:-}" ] || { echo "The 2D drawing kit needs Python 3.11 or newer. Run: brew install python@3.11" >&2; exit 1; }
rm -rf "$here/.venv.new"
"$py" -m venv "$here/.venv.new"
"$here/.venv.new/bin/python" -m pip install --quiet --disable-pip-version-check -r "$here/requirements.txt"
"$here/.venv.new/bin/python" -c 'import cairo, uharfbuzz, numpy, PIL'
rm -rf "$here/.venv"; mv "$here/.venv.new" "$here/.venv"
echo ready
