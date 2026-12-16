"""Check the transcript guards against the output that once broke a dub.

`testdata/looped-words.json` is not invented: it is the real word list the
chunked recogniser produced for a 55-second video, with 316 zero-length words
and a clock that jumped backwards ten seconds. Dubbed, it laid eighteen clips
on one instant and the voice doubled from 45 seconds on.

Run it with the voice engine's interpreter:

    python server/python/selftest.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from transcribe import Implausible, check, phrases, usable  # noqa: E402

HERE = Path(__file__).parent
FAILURES = 0


def expect(name: str, condition: bool, detail: str = "") -> None:
    global FAILURES
    print(f"  {'ok  ' if condition else 'FAIL'} {name}{f' — {detail}' if detail and not condition else ''}")
    if not condition:
        FAILURES += 1


def main() -> None:
    words = json.loads((HERE / "testdata" / "looped-words.json").read_text())
    print(f"the recording that broke a dub: {len(words)} words")

    zero = [w for w in words if w["timestamp"][0] is not None and w["timestamp"][1] is not None
            and w["timestamp"][1] - w["timestamp"][0] <= 0.001]
    expect("the fixture still contains the fault it records", len(zero) > 100, f"{len(zero)} zero-length")

    kept = usable(words)
    expect("zero-length words are removed",
           all(w["timestamp"][1] - w["timestamp"][0] > 0.001 for w in kept))
    expect("the clock never goes backwards",
           all(b["timestamp"][0] >= a["timestamp"][0] - 0.25 for a, b in zip(kept, kept[1:])))

    lines = phrases(kept)
    expect("phrases do not overlap",
           all(b["start"] >= a["end"] - 0.01 for a, b in zip(lines, lines[1:])))
    expect("no phrase has zero length", all(l["end"] - l["start"] > 0.0 for l in lines))

    # And the loop itself must be refused outright, not merely tidied.
    try:
        check(phrases(words), 54.6)
        expect("an impossible transcript is rejected", False, "it was accepted")
    except Implausible as problem:
        expect("an impossible transcript is rejected", True)
        print(f"       reason: {problem}")

    # A sane transcript must still pass.
    sane = [{"start": i * 2.0, "end": i * 2.0 + 1.6, "text": f"this is line number {i}"} for i in range(10)]
    try:
        check(sane, 22.0)
        expect("a sane transcript is accepted", True)
    except Implausible as problem:
        expect("a sane transcript is accepted", False, str(problem))

    print(f"\n{'all checks passed' if not FAILURES else f'{FAILURES} CHECK(S) FAILED'}")
    raise SystemExit(1 if FAILURES else 0)


if __name__ == "__main__":
    main()
