"""Median pitch of each line, so a line that came out in the wrong voice can
be found and spoken again.

Dubbing generates every line as its own request, and each one is an
independent roll of the model: on a 22-line video the medians ranged from 92
to 158 Hz, which a listener hears as a different narrator every few sentences.
Measuring them is what makes that fixable instead of merely regrettable.

    python pitch.py file1.wav file2.wav ...   ->  {"file1.wav": 117.2, ...}
"""
import json
import sys

import librosa
import numpy as np


def median_pitch(path: str) -> float:
    y, sr = librosa.load(path, sr=22050, mono=True)
    if y.size < sr // 4:
        return float("nan")
    f0 = librosa.yin(y, fmin=60, fmax=350, sr=sr)
    voiced = f0[(f0 > 70) & (f0 < 330)]
    return float(np.median(voiced)) if voiced.size else float("nan")


if __name__ == "__main__":
    print(json.dumps({path: median_pitch(path) for path in sys.argv[1:]}))
