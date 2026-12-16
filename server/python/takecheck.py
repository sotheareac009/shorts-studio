"""Judge a spoken line: is it this voice, and is it clean?

The voice engine already knows how to tell whether two clips are the same
person — `consistency.py` measures pitch in semitones and timbre as an MFCC
distance, and combines them into one "drift" figure where 1.0 is its own
limit. Dubbing generates every line as a separate request, so nothing carries
the voice from one line to the next and that limit is exactly what is needed.

Three things are reported per take:

* **drift** against the voice's own reference — the clip `/tts` clones from.
  This catches both "wrong register" and "wrong person", which pitch alone
  does not: a take can sit at the right frequency and still sound like someone
  else.
* **voiced ratio** — how much of the clip is steadily pitched. A low ratio is
  the signature of a creaky, breathy or mumbled take, which is what "I cannot
  understand it" usually sounds like.
* **length against what the text should take** — a take far longer than its
  words can account for is usually repeating itself, and one far shorter has
  swallowed something.

    python takecheck.py --voice male --chars 42 take.wav [take2.wav ...]
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

# The engine's own modules; this runs with its interpreter, so they are here.
#
# `sys.prefix` is the virtualenv, whose parent is the engine directory.
# `sys.executable` looks like it would do as well and does not: inside a
# virtualenv `bin/python` is a symlink, and resolving it lands in Homebrew's
# Cellar, nowhere near this project.
ENGINE = Path(os.environ.get("VOICE_ENGINE_DIR") or Path(sys.prefix).parent)
sys.path.insert(0, str(ENGINE))

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402

from consistency import drift_score, voice_print  # noqa: E402

#: Khmer characters a second, measured on this engine. Used only to sanity
#: check a take's length, never to change it.
CHARS_PER_SECOND = 16.0


def reference_for(voice: str) -> Path | None:
    """The clip this voice is cloned from, which every line should match."""
    voices = Path(ENGINE) / "data" / "voices"
    if not voices.is_dir():
        return None
    builtin = re.compile(rf"^_builtin_{re.escape(voice)}_[0-9a-f]+\.wav$")
    for path in sorted(voices.iterdir()):
        if builtin.match(path.name):
            return path
    for name in (f"{voice}.clean.wav", f"{voice}.wav"):   # a cloned voice
        if (voices / name).exists():
            return voices / name
    return None


def read(path: Path) -> tuple[np.ndarray, int]:
    audio, rate = sf.read(str(path), dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    return audio, rate


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", required=True)
    parser.add_argument("--chars", type=int, default=0)
    parser.add_argument("takes", nargs="+")
    args = parser.parse_args()

    reference = reference_for(args.voice)
    anchor = None
    if reference:
        audio, rate = read(reference)
        anchor = voice_print(audio, rate)

    expected = args.chars / CHARS_PER_SECOND if args.chars else 0.0
    out = {}
    for take in args.takes:
        audio, rate = read(Path(take))
        seconds = len(audio) / rate
        print_ = voice_print(audio, rate)
        drift = drift_score(anchor, print_) if anchor and anchor.usable and print_.usable else float("nan")
        out[take] = {
            "seconds": round(seconds, 2),
            "expected": round(expected, 2),
            "length_ratio": round(seconds / expected, 2) if expected else None,
            "f0": round(float(print_.f0_hz), 1) if np.isfinite(print_.f0_hz) else None,
            "voiced": round(float(print_.voiced_ratio), 3),
            "drift": round(float(drift), 3) if np.isfinite(drift) else None,
        }
    print(json.dumps({"reference": str(reference) if reference else None, "takes": out}))


if __name__ == "__main__":
    main()
