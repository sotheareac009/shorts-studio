# Find out when each line of the script is actually spoken, so the picture can be cut to the voice instead of the
# voice being stretched to fit the picture.
#
#   python3 timing.py voice.mp3 script.txt --out work
#
# Writes work/phrases.json: one entry per phrase with its first and last frame, and the silences between them.
# Everything downstream (the shot plan, the camera keys, the sound cues) is built from this file, so it is the one
# place where "where are we in the story" is decided.
#
# How it works, in order of preference:
#   1. If faster-whisper or whisper is installed, use its word timestamps. That is the exact answer.
#   2. Otherwise, listen for where the speech is: the loudness envelope gives speech segments and the silences
#      between them. Phrases are laid over that speech time in proportion to how long they take to say, and each
#      boundary is then pulled to a nearby silence, because a real pause is a far better guess at a phrase end
#      than arithmetic is. A boundary with no silence near it stays where the arithmetic put it.
#
# There is no third way: Claude cannot hear the audio, so with no script and no speech recognition this stops and
# says so rather than inventing times.
import argparse
import json
import math
import os
import re
import subprocess
import sys

import numpy as np

SR = 16000          # plenty for finding speech, and cheap
FPS = 30
def _ffmpeg():
    """The first ffmpeg that actually starts. A broken Homebrew build aborts in the dynamic linker before main,
    so being on PATH proves nothing; each candidate is asked for its version instead."""
    here = os.environ.get("FFMPEG")
    tries = ([here] if here else []) + [
        "ffmpeg",
        "/opt/homebrew/opt/ffmpeg@7/bin/ffmpeg", "/usr/local/opt/ffmpeg@7/bin/ffmpeg",
        "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg",
    ]
    for cand in tries:
        try:
            if subprocess.run([cand, "-version"], capture_output=True).returncode == 0:
                return cand
        except OSError:
            continue
    return "ffmpeg"


FFMPEG = _ffmpeg()


def decode(path):
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype="<f4").astype(np.float64)


# ---------------------------------------------------------------- the script
SENTENCE_END = tuple(".!?\u17d4\u2026")      # . ! ? and the Khmer khan


def phrases_of(text):
    """Split into the units a narrator pauses between: sentences, and clauses inside long sentences."""
    out, buf = [], ""
    for ch in text.replace("\n", " "):
        buf += ch
        if ch in SENTENCE_END or ch in ",;:\u2014":
            if buf.strip():
                out.append(buf.strip())
            buf = ""
    if buf.strip():
        out.append(buf.strip())
    # A fragment of one or two words is not a phrase anyone pauses around; fold it into its neighbour.
    merged = []
    for p in out:
        if merged and len(p.split()) <= 2 and not merged[-1].endswith(SENTENCE_END):
            merged[-1] = merged[-1] + " " + p
        else:
            merged.append(p)
    return merged


def cost(text):
    """Roughly how long this takes to say, in syllables.

    English syllables are vowel groups, with a silent trailing 'e' discounted. Scripts that are not written in
    Latin letters (Khmer, for one) have no vowel groups to count, so they are costed by how many letters they
    have, which tracks speaking time about as well for a language whose clusters are a fairly even size."""
    total = 0.0
    for word in re.findall(r"[^\s]+", text):
        latin = re.sub(r"[^A-Za-z]", "", word)
        other = re.sub(r"[\sA-Za-z0-9\W]", "", word, flags=re.UNICODE)
        if latin:
            groups = len(re.findall(r"[aeiouy]+", latin.lower()))
            if latin.lower().endswith("e") and groups > 1:
                groups -= 1
            total += max(1, groups)
        elif other:
            total += max(1.0, len(other) / 2.5)
        elif re.search(r"\d", word):
            total += max(1, len(re.sub(r"\D", "", word)))
    return max(1.0, total)


# ---------------------------------------------------------------- the voice
def speech_spans(x, block=0.02, gate_db=26.0, join=0.12, least=0.08):
    """Where someone is talking, as (start, end) seconds."""
    n = int(block * SR)
    blocks = x[: len(x) // n * n].reshape(-1, n)
    power = np.sqrt(np.mean(blocks ** 2, axis=1))
    loud = np.percentile(power, 95)
    on = power > max(loud * 10 ** (-gate_db / 20), 1e-5)
    spans, start = [], None
    for i, live in enumerate(on):
        if live and start is None:
            start = i
        elif not live and start is not None:
            spans.append((start * block, i * block))
            start = None
    if start is not None:
        spans.append((start * block, len(on) * block))
    # Close the gaps inside a word, then drop the clicks.
    shut = []
    for a, b in spans:
        if shut and a - shut[-1][1] < join:
            shut[-1] = (shut[-1][0], b)
        else:
            shut.append((a, b))
    return [(a, b) for a, b in shut if b - a >= least]


def by_whisper(voice):
    """Word timestamps, if a recogniser is installed. Returns [(word, start, end)] or None."""
    try:
        from faster_whisper import WhisperModel           # type: ignore
        model = WhisperModel("base", device="cpu", compute_type="int8")
        segs, _ = model.transcribe(voice, word_timestamps=True)
        return [(w.word.strip(), w.start, w.end) for s in segs for w in (s.words or [])]
    except Exception:
        pass
    try:
        import whisper                                     # type: ignore
        got = whisper.load_model("base").transcribe(voice, word_timestamps=True)
        return [(w["word"].strip(), w["start"], w["end"]) for s in got["segments"] for w in s.get("words", [])]
    except Exception:
        return None


# ---------------------------------------------------------------- putting the two together
def lay_over(phrases, spans, duration):
    """Spread the phrases across the speech, then pull each boundary to the nearest real pause."""
    costs = [cost(p) for p in phrases]
    speech = sum(b - a for a, b in spans) or duration

    # A point in "speech time" (silences removed) back to a point on the clock.
    def clock(u):
        left = u * speech
        for a, b in spans:
            if left <= b - a:
                return a + left
            left -= b - a
        return spans[-1][1] if spans else duration

    edges = [0.0]
    run = 0.0
    for c in costs[:-1]:
        run += c
        edges.append(clock(run / sum(costs)))
    edges.append(duration)

    # The pauses: everything between one speech span and the next.
    gaps = [((spans[i][1] + spans[i + 1][0]) / 2, spans[i + 1][0] - spans[i][1]) for i in range(len(spans) - 1)]
    want = [(edges[i + 1] - edges[i]) for i in range(len(edges) - 1)]   # what the arithmetic asked for
    taken = set()
    for i in range(1, len(edges) - 1):
        near = [(abs(mid - edges[i]), j, mid) for j, (mid, _) in enumerate(gaps)
                if abs(mid - edges[i]) < 0.40 and j not in taken]
        if not near:
            continue
        _, j, mid = min(near)
        # A pause is a better boundary than arithmetic, but not at any price: moving one boundary shortens the
        # phrase on one side of it, and a phrase squeezed to a fraction of the time its words need will be on
        # screen for less time than it takes to say. Only take the pause if both neighbours survive it.
        before, after = mid - edges[i - 1], edges[i + 1] - mid
        if before < 0.55 * want[i - 1] or after < 0.55 * want[i]:
            continue
        taken.add(j)
        edges[i] = mid
    for i in range(1, len(edges)):           # never let a boundary go backwards
        edges[i] = max(edges[i], edges[i - 1] + 0.1)
    return edges, gaps


def main():
    ap = argparse.ArgumentParser(description="time a script against its voiceover")
    ap.add_argument("voice")
    ap.add_argument("script", nargs="?")
    ap.add_argument("--out", default="work")
    ap.add_argument("--fps", type=int, default=FPS)
    args = ap.parse_args()

    x = decode(args.voice)
    duration = len(x) / SR
    spans = speech_spans(x)
    if not spans:
        print("no speech found in the voice track", file=sys.stderr)
        return 1

    if not args.script or not os.path.exists(args.script):
        print("no script file: Claude cannot hear the audio, so the script text is needed to time it", file=sys.stderr)
        return 2
    text = open(args.script, encoding="utf-8").read().strip()
    phrases = phrases_of(text)
    if not phrases:
        print("the script is empty", file=sys.stderr)
        return 2

    words = by_whisper(args.voice)
    how = "arithmetic over the speech, snapped to the pauses"
    edges, gaps = lay_over(phrases, spans, duration)
    if words:
        # With real word times, walk the recognised words alongside the script and cut where the script cuts.
        how = "word timestamps"
        spoken = [w for w, _, _ in words]
        at, found = 0, [0.0]
        for p in phrases[:-1]:
            want = len(re.findall(r"[^\s]+", p))
            at = min(at + want, len(words) - 1)
            found.append(words[at][1])
        found.append(duration)
        if all(found[i] < found[i + 1] for i in range(len(found) - 1)):
            edges = found
        del spoken

    frames = int(round(duration * args.fps))
    out = {
        "fps": args.fps,
        "duration": round(duration, 3),
        "frames": frames,
        "aligned_by": how,
        "phrases": [],
        "pauses": [{"at": round(mid, 3), "length": round(length, 3)} for mid, length in gaps if length >= 0.12],
    }
    for i, p in enumerate(phrases):
        a, b = edges[i], edges[i + 1]
        out["phrases"].append({
            "i": i,
            "text": p,
            "cost": round(cost(p), 1),
            "start": round(a, 3),
            "end": round(b, 3),
            "f0": int(round(a * args.fps)),
            "f1": int(round(b * args.fps)) - 1,
            "ends_sentence": p.rstrip().endswith(SENTENCE_END),
        })

    os.makedirs(args.out, exist_ok=True)
    path = os.path.join(args.out, "phrases.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)

    print(f"{duration:.2f} s, {frames} frames at {args.fps} fps, {len(phrases)} phrases, aligned by {how}")
    for p in out["phrases"]:
        print(f"  {p['f0']:>5}-{p['f1']:<5} {p['end'] - p['start']:5.2f}s  {p['text'][:62]}")
    print(f"-> {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
