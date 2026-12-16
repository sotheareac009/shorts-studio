/**
 * Background music, generated here rather than downloaded.
 *
 * A short needs a bed under the voice, and every free music library comes with
 * a licence to read and attribution to carry. Three sine voices tuned to a
 * chord, low-passed so they sit under speech, with a little echo for depth,
 * are indistinguishable from a cheap ambient pad once they are 15 % under a
 * voiceover — and they are unambiguously yours to publish.
 */

import { duration, ffmpeg, ffmpegText } from "./ffmpeg.ts";
import type { Script } from "./prompts.ts";

type Mood = Script["musicMood"];

/** Root chords, in Hz. Minor and suspended voicings for the darker moods. */
const CHORDS: Record<Mood, number[][]> = {
  upbeat: [[261.63, 329.63, 392.0], [293.66, 369.99, 440.0]],
  calm: [[220.0, 277.18, 329.63], [196.0, 246.94, 293.66]],
  dramatic: [[164.81, 196.0, 246.94], [146.83, 174.61, 220.0]],
  mysterious: [[174.61, 207.65, 261.63], [155.56, 185.0, 233.08]],
  inspiring: [[261.63, 311.13, 392.0], [233.08, 293.66, 349.23]],
};

/**
 * Write `seconds` of pad to `file`.
 *
 * Each chord is its own eight-second swell; the two alternate for the whole
 * length, so nothing loops audibly. The low-pass at 1.2 kHz is what keeps it
 * out of the voice's way — speech lives above it.
 */
export async function generateMusic(
  mood: Mood,
  seconds: number,
  file: string,
  { voice, signal }: { voice?: number; signal?: AbortSignal } = {},
): Promise<void> {
  const chords = CHORDS[mood] ?? CHORDS.calm;
  const bar = 8;
  const bars = Math.max(2, Math.ceil(seconds / bar));

  const inputs: string[] = [];
  const parts: string[] = [];
  for (let i = 0; i < bars; i++) {
    const chord = chords[i % chords.length];
    chord.forEach((hz, note) => {
      inputs.push("-f", "lavfi", "-i", `sine=frequency=${hz.toFixed(2)}:duration=${bar}`);
      const index = i * chord.length + note;
      // Each note swells in and out so the bar breathes instead of switching.
      // `adelay` is what puts this bar at its own place in time; without it
      // every bar would start at zero and the whole piece would be one chord.
      parts.push(
        `[${index}:a]volume=${(0.22 / chord.length).toFixed(3)},` +
          `afade=t=in:st=0:d=2.2,afade=t=out:st=${bar - 2.4}:d=2.4,` +
          `adelay=${i * bar * 1000}[n${index}]`,
      );
    });
  }

  const noteCount = bars * chords[0].length;
  const mixInputs = Array.from({ length: noteCount }, (_, i) => `[n${i}]`).join("");
  const graph = [
    ...parts,
    // Bars are laid end to end by mixing each one at its own offset.
    `${mixInputs}amix=inputs=${noteCount}:normalize=0[raw]`,
    `[raw]lowpass=f=1200,aecho=0.8:0.85:420|680:0.28|0.18,` +
      `atrim=0:${seconds.toFixed(2)},` +
      // Three sine voices add up to about -47 dB, which is not a quiet bed,
      // it is an absent one. Brought to the same loudness as a real track so
      // the volume slider means the same thing whichever bed is under it.
      `loudnorm=I=${bedTarget(voice).toFixed(1)}:TP=-2:LRA=11,` +
      `afade=t=in:st=0:d=${fadeIn(seconds).toFixed(2)}:curve=qsin,` +
      `afade=t=out:st=${Math.max(0, seconds - fadeOut(seconds)).toFixed(2)}:d=${fadeOut(seconds).toFixed(2)}:curve=qsin[out]`,
  ].join(";");

  await ffmpeg(
    [...inputs, "-filter_complex", graph, "-map", "[out]", "-ac", "2", "-ar", "48000", file],
    "music",
    signal,
  );
}

/**
 * How long the music takes to come up at the start, in seconds.
 *
 * The music now starts at the track's strongest moment rather than at its
 * first bar, and a strong moment dropped in at full volume on frame one is a
 * slam — the viewer hears the edit before they hear the video. So it comes up
 * from silence over two and a half seconds, which is long enough to feel like
 * the track was already playing and short enough that the bed is there under
 * the first sentence. A very short video gets a proportionally shorter one so
 * the fade is never a quarter of the whole thing.
 */
function fadeIn(seconds: number): number {
  return Math.max(0.6, Math.min(2.5, seconds / 6));
}

/** And how long it takes to go away at the end. */
function fadeOut(seconds: number): number {
  return Math.max(0.6, Math.min(2.5, seconds / 8));
}

/**
 * Loudness, one reading per second, in dB.
 *
 * `astats` measures whatever it is handed, so the trick is handing it exactly
 * one second at a time: `asetnsamples` cuts the stream into 48 000-sample
 * frames and `reset=1` makes the stats start again on each one. What comes
 * back is the shape of the track over time — quiet intro, verse, chorus — in
 * a few dozen numbers.
 */
async function loudnessBySecond(source: string): Promise<number[]> {
  const out = await ffmpegText(
    [
      "-i", source,
      "-map", "0:a:0",
      "-vn",
      "-af",
      "aresample=48000,asetnsamples=n=48000:p=0," +
        "astats=metadata=1:reset=1," +
        "ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-",
      "-f", "null", "-",
    ],
    "measure the music",
  );
  const db: number[] = [];
  for (const line of out.split("\n")) {
    const m = /RMS_level=(-?\d+(?:\.\d+)?|-?inf|nan)/.exec(line);
    if (!m) continue;
    const value = Number(m[1]);
    // Digital silence reports -inf; treat it as the floor so it still counts
    // as a second of the track rather than poisoning the average.
    db.push(Number.isFinite(value) ? value : -90);
  }
  return db;
}

/**
 * How loud something is, in LUFS — the integrated loudness of the whole file.
 *
 * This is what makes "20%" mean the same thing on every video. The voice is
 * measured, the music is brought to the voice's own loudness, and the slider
 * then takes it down from there by a known number of decibels. Without it the
 * music is set against an arbitrary fixed level and lands wherever the voice
 * happens to be that day.
 */
export async function loudnessOf(file: string): Promise<number> {
  const out = await ffmpegText(
    [
      "-i", file, "-map", "0:a:0", "-vn",
      "-af", "ebur128=metadata=1:framelog=quiet,ametadata=print:key=lavfi.r128.I:file=-",
      "-f", "null", "-",
    ],
    "measure the voice",
  );
  const all = [...out.matchAll(/lavfi\.r128\.I=(-?[\d.]+)/g)];
  const last = all.length ? Number(all[all.length - 1][1]) : NaN;
  return Number.isFinite(last) ? last : -16;
}

/**
 * The loudness the music is brought to.
 *
 * Normally the voice's own, measured from the finished body. It is clamped
 * because loudnorm will take any number and a wild one makes a bed that is
 * either inaudible or louder than the video.
 */
function bedTarget(voice: number | undefined): number {
  const want = Number.isFinite(voice) ? (voice as number) : -14;
  return Math.max(-30, Math.min(-8, want));
}

/** Average power across a span, in dB. Loud seconds weigh more, as they should. */
function power(db: number[], from: number, to: number): number {
  const a = Math.max(0, from);
  const b = Math.min(db.length, to);
  if (b <= a) return -90;
  let sum = 0;
  for (let i = a; i < b; i++) sum += 10 ** (db[i] / 10);
  return 10 * Math.log10(sum / (b - a));
}

/**
 * Where in the track to start.
 *
 * A track does not begin at its best moment. It begins with four bars of
 * atmosphere, or a single piano note, or a count-in — which is why music cut
 * from the top sounds like nothing is happening for the first ten seconds of
 * the video, exactly where the viewer decides whether to keep watching. The
 * strongest part is somewhere in the middle, and this finds it.
 *
 * Three things decide it, in order of weight:
 *
 *  - **The opening.** The power of the first eight seconds, because that is
 *    what anyone hears before they decide whether to keep watching. Averaged
 *    over a longer window a chorus arriving ten seconds in scores the same as
 *    one arriving now, and they are not the same video.
 *  - **The body.** The power of the whole stretch the video would use, so a
 *    two-second stab followed by nothing cannot win on its opening alone.
 *  - **The lift into it.** A second that is louder than the four before it is
 *    a downbeat, a drop, a chorus coming in. Starting there sounds deliberate;
 *    starting one second later sounds like a tape splice.
 *  - **Earliness**, as a tie-break only. Between two equally good moments the
 *    earlier one leaves more of the track to run before it has to repeat.
 *
 * It is a heuristic, not a musicologist, so it can only be wrong about which
 * good moment it picked — and the fade-in covers the seam either way.
 */
function bestStart(db: number[], need: number): number {
  const total = db.length;
  // Too short to have a shape worth reading.
  if (total < 12) return 0;

  const judge = Math.max(4, Math.min(Math.ceil(need), 24));
  const hook = Math.max(2, Math.min(Math.ceil(need), 8));
  // Prefer a start that covers the whole video without repeating. When the
  // track is shorter than the video it has to loop whatever we do, so then
  // allow any start that still leaves most of the track to play before the
  // first wrap — the seam lands late, where nobody is deciding anything.
  const latest =
    total - need > 1
      ? Math.floor(total - need)
      : Math.max(0, Math.min(total - judge, Math.floor(total / 2)));
  if (latest <= 0) return 0;

  let best = 0;
  let bestScore = -Infinity;
  for (let s = 0; s <= latest; s++) {
    const opening = power(db, s, s + hook);
    const body = power(db, s, s + judge);
    const before = s === 0 ? db[0] : power(db, s - 4, s);
    const lift = Math.max(0, Math.min(6, db[s] - before));
    const score = 0.6 * opening + 0.4 * body + 0.5 * lift - (s / total) * 1.5;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

/**
 * A track of your own, fitted to the video.
 *
 * The generated bed is sine pads behind a 1.2 kHz low-pass — deliberately
 * dull, so it never competes with the voice — and in a finished video it
 * measured -61 dB, which is not quiet, it is absent. Real music is what
 * people actually mean by background music, so this takes a file and makes
 * it fit: started at its strongest moment, looped if it is shorter than the
 * video, cut if longer, faded up from silence at the start and away at the
 * end, and brought to a known loudness first.
 *
 * The loudness pass is the part that matters. Tracks arrive mastered at wildly
 * different levels, and without it "15%" would mean something different for
 * every file — loud enough to bury the voice for one, inaudible for the next.
 * Normalised first, the slider means the same thing whatever you give it.
 *
 * The level it is brought to is the voice's own, measured from the finished
 * body, so the slider means a fixed number of decibels under the voice on
 * every video: 20% is 14 dB under, 50% is 6 dB under, whatever the track was
 * mastered at and however loud the voice came out.
 *
 * Returns the second of the track it started from, so the render can say.
 */
export async function fitMusic(
  source: string,
  seconds: number,
  file: string,
  { voice, signal }: { voice?: number; signal?: AbortSignal } = {},
): Promise<number> {
  let start = 0;
  let total = 0;
  try {
    total = await duration(source);
    const db = await loudnessBySecond(source);
    // Trust the clock over the count of readings: a file whose timestamps are
    // a mess can report more seconds than it has, and a start past the end of
    // the track is a seek that finds nothing.
    start = bestStart(total > 0 ? db.slice(0, Math.floor(total)) : db, seconds);
  } catch {
    // A track we cannot measure is still a track we can play. Starting at the
    // top is the old behaviour, and losing the music over a failed analysis
    // would be a far worse trade.
    start = 0;
  }
  if (!(total > 0) || start >= total) start = 0;

  // How many more times the track has to come round to cover the video, and
  // never `-1`.
  //
  // An endless loop is only endless if something always ends it, and `-t`
  // does not: a track with cover art in it has a picture stream that a seek
  // skips past, so every time round the loop that stream delivers nothing,
  // ffmpeg waits for it, and the render stops dead — one real file sat at
  // 144% of a processor for five minutes and wrote nothing. The picture is
  // dropped below, and the count makes the loop finite whatever the file is.
  const left = total > 0 ? Math.max(1, total - start) : seconds;
  const loops = total > 0 ? Math.ceil(Math.max(0, seconds - left) / total) + 1 : 1;

  const up = fadeIn(seconds);
  const down = fadeOut(seconds);
  await ffmpeg(
    [
      // -ss starts at the chosen moment; -stream_loop goes round again if the
      // track runs out before the video does, from the top of the file, so
      // nothing in it is lost — the track is rotated, not cut short. -t is
      // what makes the result exactly as long as the video.
      "-ss", start.toFixed(2),
      "-stream_loop", String(loops),
      "-i", source,
      // The music, and nothing else the file happens to carry: cover art,
      // lyrics, chapters. This is a bed under a voice, not an album.
      "-map", "0:a:0",
      "-vn", "-sn", "-dn",
      "-t", seconds.toFixed(2),
      // Seeking into a looped input leaves ffmpeg's timestamps overlapping at
      // the seam: the file claimed 60 seconds and carried 84 seconds of
      // samples, which is a bed that walks away from the voice. asetpts
      // renumbers every sample from zero, which is what this is — a new piece
      // of audio, not a copy of the track.
      "-filter:a",
      `asetpts=N/SR/TB,` +
        `loudnorm=I=${bedTarget(voice).toFixed(1)}:TP=-2:LRA=11,` +
        // qsin rises the way a hand on a fader does; a straight line sounds
        // like it jumps at the end of the fade.
        `afade=t=in:st=0:d=${up.toFixed(2)}:curve=qsin,` +
        `afade=t=out:st=${Math.max(0, seconds - down).toFixed(2)}:d=${down.toFixed(2)}:curve=qsin`,
      "-ac", "2",
      "-ar", "48000",
      file,
    ],
    "fit the music",
    signal,
  );
  return start;
}
