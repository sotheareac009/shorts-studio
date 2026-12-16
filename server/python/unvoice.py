"""Pull the voice out of a soundtrack, leaving the music and effects.

Dubbing means replacing the narration, not the whole soundtrack: a video whose
music is removed along with its voice sounds broken. Demucs is already in the
voice engine's environment for cleaning cloning samples, and separating a
vocal from a mix is the same job.

    python unvoice.py <audio.wav> <out.wav>
"""
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model


def main() -> None:
    source, out = Path(sys.argv[1]), Path(sys.argv[2])
    audio, rate = sf.read(str(source), dtype="float32")
    if audio.ndim == 1:
        audio = np.stack([audio, audio])
    else:
        audio = audio.T

    model = get_model("htdemucs")
    model.eval()
    wav = torch.from_numpy(audio)
    reference = wav.mean(0)
    deviation = float(reference.std()) or 1.0
    wav = (wav - reference.mean()) / deviation

    with torch.no_grad():
        # CPU on purpose: the voice model may be holding the GPU, and competing
        # for that memory is how a dub ends up out of memory halfway through.
        stems = apply_model(model, wav[None], device="cpu", progress=False)[0]

    keep = sum(
        stems[model.sources.index(name)]
        for name in model.sources
        if name != "vocals"
    )
    keep = keep * deviation + reference.mean()
    sf.write(str(out), keep.numpy().T, rate)
    print(f"[dub] music bed written, {keep.shape[-1]/rate:.1f}s", flush=True)


if __name__ == "__main__":
    main()
