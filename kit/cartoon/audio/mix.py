# Put the voice, the music bed and the effects together, and say out loud what it measured.
#
#   python3 mix.py voice.mp3 music.wav sfx.wav [-o mix.wav]
#
# The voice has to win. Everything here is arranged around that one rule, because a narrated cartoon whose
# narration cannot be made out is not a cartoon with a mixing problem, it is a wasted render.
#
# This started at -6 dB for both stems, read off the reference channel's measured "music 5-10 dB below speech".
# On real films it buried the voice, and the reason is that the reference is not comparable: its narrator is
# fast, flat and heavily compressed (LRA ~2.4 LU), so it cuts through a loud bed, while a cloned voice reading
# at a natural pace has far more range and keeps dropping underneath one. Two stems at -6 dB also sum to about
# -3 dB under the voice between them, which is nearly as loud as the speech.
#
# What is levelled is the *bed*: the music and the effects added together, not each on its own. Setting them
# separately is what went wrong the second time — the music was taken down to -16 dB and the film was still
# hard to follow, because the effects track turned out not to be a handful of hits at all. It sounded 66% of
# the time, which makes it a second bed, and -16 and -12 dB side by side sum to about -10.6 dB under the voice.
# Two stems that are each "quiet enough" are not quiet enough together, and only the total can be judged.
#
# So MUSIC_DB and SFX_DB now set the balance *between* the two stems, and BED_DB sets how loud the pair of them
# end up against the voice. Then the whole bed steps back while anybody is actually speaking and returns in the
# gaps. The ducking is what lets the bed be present at all — without it, quiet enough to never mask a word is
# too quiet to hear in the pauses.
#
# The effects the *story* depends on — a laugh, a fall, a crash, a coin — are not part of that bed. For a while they
# were, and the bed rule did to them what it is meant to do to a breeze: on a real film the neighbours laughed 15 to
# 25 dB under the voice and nobody could hear a joke land. They come in on their own stem, hits.wav (key_sfx.py
# writes it), are set by HIT_DB against the voice, and step back only HIT_DUCK_DB under speech. A few short sounds
# do not mask a sentence; it was the two-thirds-of-the-time bed that did. hits.wav is looked for beside sfx.wav, so
# the command is the same as before and a film that has no such stem is mixed exactly as it always was.
#
# The numbers are overridable from the environment (BED_DB, DUCK_DB, MUSIC_DB, SFX_DB, HIT_DB) so a caller can offer
# them as a setting without editing this file.
#
# Gated, not plain, RMS: a voice track is mostly silence between sentences, and plain RMS would measure the
# silence as much as the speech, so a sparse read would come out quiet and a dense one loud. The gate keeps only
# the blocks that are within 20 dB of the loud ones, which is roughly "the parts where someone is talking".
import os
import sys
import subprocess
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dsp import SR, write_wav, true_peak  # noqa: E402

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
BED_DB = float(os.environ.get("BED_DB", -20.0))      # music and effects together, against the voice
DUCK_DB = float(os.environ.get("DUCK_DB", 8.0))      # how much further the bed drops while the voice speaks
MUSIC_DB = float(os.environ.get("MUSIC_DB", -18.0))  # the balance between the two stems, before BED_DB
SFX_DB = float(os.environ.get("SFX_DB", -14.0))      # effects a little above the music, so a hit still reads
HIT_DB = float(os.environ.get("HIT_DB", -8.0))       # a "mid" key effect at its loudest moment, against the voice
HIT_DUCK_DB = 2.0 # and how much a key effect steps back while the voice speaks
HIT_REF = 0.05    # the level key_sfx.py writes a "mid" effect at
HIT_PEAK = 0.85   # no key effect peaks higher than this much of the voice's peak
SFX_PEAK = 0.7    # and no hit louder than this much of the voice's peak


def load(path):
    """Any audio file as mono float at 48 kHz. Everything goes through ffmpeg, wav included, so a stem that was
    written at another rate or in another channel count cannot quietly come in at the wrong speed."""
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
        check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype="<f4").astype(np.float64)


def load_level(path):
    """The same for a stem whose level means something. ffmpeg folds stereo to mono 3 dB hot when it is writing
    floats, which no other stem notices because each is levelled again; so here the two channels are averaged."""
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
        check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype="<f4").astype(np.float64).reshape(-1, 2).mean(axis=1)


def gated_rms(x, block=0.4, gate_db=20.0):
    """RMS of the loud part only: blocks more than `gate_db` under the loudest are left out."""
    n = int(block * SR)
    if len(x) < n:
        return float(np.sqrt(np.mean(x ** 2))) if len(x) else 0.0
    blocks = x[: len(x) // n * n].reshape(-1, n)
    power = np.mean(blocks ** 2, axis=1)
    loud = power.max()
    if loud <= 0:
        return 0.0
    keep = power >= loud * 10 ** (-gate_db / 10)
    return float(np.sqrt(power[keep].mean()))


def db(a, b):
    return 20 * np.log10(max(a, 1e-12) / max(b, 1e-12))


def ducking(voice, depth_db, block=0.02, attack=0.08, release=0.40):
    """A gain curve that pulls the music down while the voice is speaking and lets it back up in the gaps.

    Keyed off the voice's own short-term level rather than the phrase table, so it follows the breath inside a
    sentence as well as the pause between two, and so it still works on a voiceover that arrived from outside
    with no timings at all.

    Down fast and up slow, which is the way round that does not draw attention to itself: the bed is out of the
    way before the first syllable lands, and a gap between two words is not long enough for it to swell back and
    pump. Both are one-pole smoothers, so the move is a curve and never a step."""
    n = int(block * SR)
    if depth_db <= 0 or len(voice) < n:
        return np.ones(len(voice))
    blocks = voice[: len(voice) // n * n].reshape(-1, n)
    level = np.sqrt(np.mean(blocks ** 2, axis=1))
    # 25 dB under the speech level: quiet enough to ignore room tone and the tail of a word, loud enough to
    # catch a softly spoken line.
    speaking = level > gated_rms(voice) * 10 ** (-25.0 / 20.0)
    down = 10 ** (-depth_db / 20.0)
    target = np.where(speaking, down, 1.0)

    a_att, a_rel = np.exp(-block / attack), np.exp(-block / release)
    smooth = np.empty_like(target)
    now = 1.0
    for i, want in enumerate(target):
        a = a_att if want < now else a_rel
        now = a * now + (1.0 - a) * want
        smooth[i] = now

    gain = np.repeat(smooth, n)
    return np.pad(gain, (0, len(voice) - len(gain)), mode="edge")


def loudest(x, block=0.1):
    n = int(block * SR)
    return float(np.sqrt(np.mean(x[: len(x) // n * n].reshape(-1, n) ** 2, axis=1).max())) if len(x) >= n else 0.0


def tame(x, ceiling, block=0.01, reach=5):
    """Turn down only the moments that go over `ceiling`, with the gain eased in and out over about 50 ms either side."""
    n = int(block * SR)
    if len(x) < n or float(np.max(np.abs(x))) <= ceiling:
        return x
    pad = np.pad(x, (0, -len(x) % n))
    top = np.max(np.abs(pad.reshape(-1, n)), axis=1)
    want = np.minimum(1.0, ceiling / np.maximum(top, 1e-9))
    # The lowest gain anywhere near, then averaged over the same span: smooth, and never above what is needed.
    wide = np.pad(want, 2 * reach, mode="edge")
    low = np.array([wide[i: i + 2 * reach + 1].min() for i in range(len(wide) - 2 * reach)])
    gain = np.convolve(low, np.ones(2 * reach + 1) / (2 * reach + 1), "valid")
    at = (np.arange(len(gain)) + 0.5) * n
    return x * np.interp(np.arange(len(x)), at, gain)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    out = "mix.wav"
    if "-o" in sys.argv:
        out = sys.argv[sys.argv.index("-o") + 1]
    if not args:
        print(__doc__.strip().splitlines()[2].strip())
        return 2
    voice = load(args[0])
    music = load(args[1]) if len(args) > 1 and os.path.exists(args[1]) else np.zeros(0)
    sfx = load(args[2]) if len(args) > 2 and os.path.exists(args[2]) else np.zeros(0)

    beside = os.path.join(os.path.dirname(os.path.abspath(args[2])), "hits.wav") if len(args) > 2 else ""
    hits = load_level(beside) if beside and os.path.exists(beside) else np.zeros(0)

    n = len(voice)                      # the picture is as long as the voice, so the mix is too
    fit = lambda x: np.pad(x[:n], (0, max(0, n - len(x))))
    music, sfx, hits = fit(music), fit(sfx), fit(hits)

    vr, vpk = gated_rms(voice), float(np.max(np.abs(voice))) if n else 0.0
    if vr <= 0:
        print("the voice track is silent; nothing to measure against", file=sys.stderr)
        return 1

    # 1. the balance between the two stems
    if music.any():
        music *= (vr * 10 ** (MUSIC_DB / 20)) / gated_rms(music)
    if sfx.any():
        sfx *= (vr * 10 ** (SFX_DB / 20)) / gated_rms(sfx)
        pk = float(np.max(np.abs(sfx)))
        cap = vpk * SFX_PEAK
        if pk > cap:
            sfx *= cap / pk     # one linear gain, so the effects keep their shape against each other

    # 2. the pair of them together, against the voice. This is the number that decides whether a word can be
    #    made out, and it is the only one that can be, because masking does not care which stem it came from.
    bed = music + sfx
    bed_rms = gated_rms(bed)
    if bed_rms > 0:
        bed *= (vr * 10 ** (BED_DB / 20)) / bed_rms

    # 3. and out of the way while anyone is speaking. Set the level first and duck second, so the number above
    #    is what the bed plays at in a gap and the ducking only ever takes away from it.
    bed *= ducking(voice, DUCK_DB)

    # 4. the effects the story needs, on top of all that. One gain for the whole stem, because key_sfx.py has
    #    already levelled each sound; and anything still too tall is turned down around itself, so one crash
    #    does not take every laugh in the film down with it.
    if hits.any():
        hits *= (vr * 10 ** (HIT_DB / 20)) / HIT_REF
        hits *= ducking(voice, HIT_DUCK_DB)
        hits = tame(hits, vpk * HIT_PEAK)

    mix = voice + bed + hits
    peak = float(np.max(np.abs(mix)))
    if peak > 0.98:
        mix *= 0.98 / peak      # headroom for the limiter in finish.sh; still one linear gain
    write_wav(out, mix)   # write_wav doubles a mono signal into two channels

    print(f"voice   gated RMS {20 * np.log10(vr):6.1f} dBFS   peak {vpk:.3f}")
    # The measured figure is the average of a ducked and an open bed, so on its own it says neither one. All
    # three are printed, because the number that decides whether a word is masked is the ducked one, and that
    # is not the one a meter shows.
    if bed.any():
        print(f"bed     {db(gated_rms(bed), vr):+6.1f} dB vs voice   peak {float(np.max(np.abs(bed))) / max(vpk, 1e-9):.2f}x voice")
        print(f"        {BED_DB:+.0f} dB in the gaps, {BED_DB - DUCK_DB:+.0f} dB under speech"
              f"   (music/effects balance {MUSIC_DB:+.0f}/{SFX_DB:+.0f})")
    else:
        print("bed     none")
    if hits.any():
        print(f"hits    {db(loudest(hits), vr):+6.1f} dB vs voice at the loudest   peak {float(np.max(np.abs(hits))) / max(vpk, 1e-9):.2f}x voice")
    print(f"mix     true peak {true_peak(mix):6.1f} dBTP   {len(mix) / SR:.2f} s -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
