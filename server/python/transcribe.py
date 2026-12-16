"""Transcribe speech with word-level timings, and group it into dubbing phrases.

Run with the voice engine's own interpreter: transformers and torch are
already installed there, so dubbing needs no environment of its own and no
second copy of PyTorch. Usage:

    python transcribe.py <audio.wav> <out.json> [model] [--language auto|en|km|…]

The model is chosen from the language rather than fixed. `whisper-small.en`
is the better listener for English and understands nothing else, so it is used
only when the source is known to be English; anything else — including "I do
not know what this video is in" — gets the multilingual model, which can both
detect the language and transcribe it.

Two decisions worth knowing about:

* **Word timestamps, not chunk timestamps.** Asked for chunk timing, Whisper
  returned a single 66-second "segment" covering most of a 79-second video,
  which is useless for dubbing. Words are timed individually here and grouped
  below, where the rules are visible and can be changed.
* **The audio is read here, not by the pipeline.** transformers shells out to
  whatever `ffmpeg` is on PATH, which is one more thing that can be broken on
  a given machine — and was, on the machine this was written on.
"""
import argparse
import json
import os
import sys

import soundfile as sf
import torch
from transformers import pipeline

MAX_SECONDS = 6.0   # a line longer than this is hard to dub in one breath
PAUSE = 0.35        # a gap this long is a phrase boundary


def usable(words):
    """Drop what cannot be true, whatever the model says.

    A word with no duration cannot be spoken, and a word that starts before
    the one before it finished cannot be either. Both appear when a model
    repeats itself, and both wreck a dub far out of proportion to their
    number — so they are removed here rather than trusted downstream.
    """
    clean, last_end = [], 0.0
    for word in words:
        start, end = word["timestamp"]
        if start is None or end is None:
            continue
        if end - start <= 0.001:
            continue
        if start < last_end - 0.25:        # the clock went backwards
            continue
        clean.append(word)
        last_end = max(last_end, end)
    return clean


def phrases(words):
    """Words into phrases, broken at sentence ends, pauses and length."""
    out, current = [], None
    for word in words:
        text, (start, end) = word["text"], word["timestamp"]
        if start is None or end is None:
            continue
        if current is None:
            current = {"start": start, "end": end, "text": text.strip()}
            continue
        if start - current["end"] > PAUSE or end - current["start"] > MAX_SECONDS:
            out.append(current)
            current = {"start": start, "end": end, "text": text.strip()}
        else:
            current["text"] = f"{current['text']} {text.strip()}".strip()
            current["end"] = end
        if current["text"].rstrip().endswith((".", "?", "!")):
            out.append(current)
            current = None
    if current:
        out.append(current)
    return [p for p in out if p["text"].strip()]


ENGLISH_ONLY = "openai/whisper-small.en"
MULTILINGUAL = "openai/whisper-small"


class Implausible(Exception):
    """The transcript cannot be right, so nothing should be built on it."""


def check(lines, seconds: float) -> None:
    """Refuse a transcript that cannot describe real speech.

    This exists because a bad one is not obvious until twenty minutes of
    voice have been generated on top of it. A repetition loop once produced
    563 words for 55 seconds of audio — ten a second, which nobody speaks —
    along with 316 words of zero length and a clock that jumped backwards.
    Each of those is cheap to detect here and ruinous to discover later.
    """
    if not lines:
        raise Implausible("no speech was found in that video")

    words = sum(len(line["text"].split()) for line in lines)
    rate = words / max(seconds, 1.0)
    if rate > 6.0:
        raise Implausible(
            f"the transcript has {words} words in {seconds:.0f}s ({rate:.1f} a second), "
            "which is faster than speech — the recogniser was most likely repeating itself"
        )

    spoken = sum(line["end"] - line["start"] for line in lines)
    if spoken > seconds * 1.05:
        raise Implausible(
            f"the phrases add up to {spoken:.0f}s inside a {seconds:.0f}s video, "
            "so some of them overlap"
        )

    texts = [line["text"].strip().lower() for line in lines]
    for i in range(len(texts) - 2):
        if texts[i] and texts[i] == texts[i + 1] == texts[i + 2]:
            raise Implausible(f"the same phrase repeats three times in a row: {texts[i][:40]!r}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("audio")
    parser.add_argument("out")
    parser.add_argument("model", nargs="?", default="")
    parser.add_argument("--language", default="auto",
                        help="ISO code of the speech, or 'auto' to detect it")
    args = parser.parse_args()

    audio_path, out_path = args.audio, args.out
    spoken = (args.language or "auto").strip().lower()
    model = args.model or (ENGLISH_ONLY if spoken == "en" else MULTILINGUAL)

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    print(f"[dub] loading {model} on {device}", flush=True)
    # No `chunk_length_s`. Cutting the audio into 30-second windows is
    # transformers' own "very experimental" path, and on a 55-second video it
    # fell into a repetition loop: 563 words where there were 206, 316 of them
    # with zero duration, and a clock that jumped backwards ten seconds so the
    # last stretch was transcribed twice. Dubbed, that plays eighteen clips on
    # one instant and the voice doubles. Whisper's own long-form decoding
    # handles audio longer than its window and returned 206 words, none
    # zero-length, none out of order.
    asr = pipeline(
        "automatic-speech-recognition",
        model=model,
        device=device,
    )
    audio, rate = sf.read(audio_path, dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    print(f"[dub] transcribing {len(audio)/rate:.1f}s", flush=True)
    # Telling Whisper the language when it is known stops it guessing wrong on
    # a quiet opening; "auto" leaves it to detect, which is what an unknown
    # upload needs.
    extra = {}
    if spoken not in ("", "auto") and not model.endswith(".en"):
        extra["generate_kwargs"] = {"language": spoken, "task": "transcribe"}
    result = asr({"raw": audio, "sampling_rate": rate}, return_timestamps="word", **extra)

    words = usable([w for w in result["chunks"] if w["text"].strip()])
    dropped = len([w for w in result["chunks"] if w["text"].strip()]) - len(words)
    if dropped:
        print(f"[dub] ignored {dropped} impossible word timings", flush=True)
    lines = phrases(words)

    # A last guard on the phrases themselves: no two may overlap, and a phrase
    # with no room to be spoken in is not one.
    tidy, previous_end = [], 0.0
    for line in lines:
        if line["end"] - line["start"] < 0.15:
            continue
        if line["start"] < previous_end:
            line["start"] = previous_end
        if line["end"] - line["start"] < 0.15:
            continue
        tidy.append(line)
        previous_end = line["end"]
    if len(tidy) != len(lines):
        print(f"[dub] dropped {len(lines) - len(tidy)} unusable phrases", flush=True)
    lines = tidy
    check(lines, len(audio) / rate)
    # Written aside and moved into place, because a dub resumes from this
    # file: a half-written one would be found by every later attempt and
    # fail it, which is worse than not having it at all.
    part = out_path + ".part"
    with open(part, "w") as handle:
        json.dump(lines, handle, indent=2, ensure_ascii=False)
    os.replace(part, out_path)
    print(f"[dub] {len(lines)} phrases", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Implausible as problem:
        # Exit non-zero with one sentence the interface can show as-is.
        print(f"[dub] transcript rejected: {problem}", flush=True)
        raise SystemExit(2)
