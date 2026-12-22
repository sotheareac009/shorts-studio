/**
 * The voice half of a cartoon: speaking a script, and writing down exactly
 * when every line of it lands.
 *
 * This is apart from cartoon.ts because it is wanted twice. The first
 * language speaks its script and the picture is built to those measurements;
 * every language after it speaks the same story again, against the frames
 * that language already drew. Both need the identical treatment — one line
 * per request, all under one film id, a real breath between them, and the
 * length of each line read back from the engine rather than estimated — so
 * there is one copy of it here instead of two that drift apart.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { duration, ffmpeg } from "./ffmpeg.ts";
import { speak, type SpeakOptions } from "./voiceStudio.ts";
import {
  piecesFor,
  timeChunks,
  toAss,
  type CaptionColours,
  type CaptionPosition,
  type Cue,
} from "./captions.ts";
import type { Log } from "./skill.ts";

/** Words a second, spoken. The skill's own figure, and it matches this engine's voices. */
export const WORDS_PER_SECOND = 3.7;

/** The breath between one sentence and the next, in seconds. */
export const BREATH = 0.32;

/**
 * The most silence that may be added to the end of a line to make it fill a
 * shot that was drawn for a longer one.
 *
 * There has to be a ceiling. Holding on a finished shot for a moment reads as
 * a beat; holding for three seconds reads as a video that has frozen.
 */
export const MOST_HELD = 1.0;

/**
 * How long to hold on a shot after its line has finished.
 *
 * The whole of a short line's shortfall, up to the ceiling. Zero when the
 * line is as long as its shot or longer, and zero when there is no drawn
 * shot to fit — the first language of a film has nothing to fit itself to.
 */
export function heldFor(spoken: number, drawn: number | undefined): number {
  if (!drawn || !Number.isFinite(drawn)) return 0;
  return Math.min(MOST_HELD, Math.max(0, drawn - spoken));
}

/** Frames a second. The kit renders at thirty and so does everything here. */
export const FPS = 30;

/**
 * A voice as the window names one.
 *
 * Deliberately *not* `SpeakOptions`: the window calls the voice `key` and the
 * engine calls it `voice`, and a type that quietly accepted both let a
 * request through with no voice in it at all — the voice engine answered
 * "unknown voice" and the only clue was a 404. One shape here, converted in
 * one place, below.
 */
export interface CartoonVoice {
  key: string;
  style?: string;
  energy?: number;
  pace?: string;
  mastering?: string;
}

export const speakWith = (voice: CartoonVoice, film: string): SpeakOptions => ({
  voice: voice.key,
  style: voice.style,
  energy: voice.energy,
  pace: voice.pace,
  mastering: voice.mastering,
  film,
});

/** One line of narration, and the frames of film it occupies. */
export interface Timed {
  i: number;
  text: string;
  start: number;
  end: number;
  /**
   * How much of the span is speech.
   *
   * The same as `end - start` for the language a film is drawn in, and less
   * for one re-spoken over those frames: a line that comes out shorter than
   * its shot is held, and the held silence is inside its span. Captions are
   * timed to this rather than to the span, or the last word of a short line
   * would sit there alone through the hold.
   */
  spoken: number;
  f0: number;
  f1: number;
  ends_sentence: boolean;
}

export interface Spoken {
  file: string;
  seconds: number;
  phrases: Timed[];
}

/**
 * Sentences, as a narrator would pause between them.
 *
 * Khmer ends a sentence with the khan (។) and does not put spaces between
 * words, so splitting on ". " would hand the whole script back as one line
 * and the film would get one shot.
 */
export function sentences(script: string): string[] {
  return script
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?\u17d4\u2026])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Speak lines that have already been separated, and write down when each
 * one lands.
 *
 * Takes the lines rather than the script because a translation must keep
 * them one for one: line four of the Khmer is the same beat of the story as
 * line four of the English, and that correspondence is the only thing that
 * lets one set of frames serve both. Splitting a translated script again
 * here would hand that guarantee to a regular expression.
 *
 * One line per request, all under one film id. The engine speaks a line at a
 * time anyway, and naming the film is what keeps the fifteenth line matching
 * the first instead of being levelled and paced against itself.
 */
export async function speakLines(
  lines: string[],
  voice: CartoonVoice,
  film: string,
  into: string,
  log: Log,
  signal?: AbortSignal,
  /**
   * How long each line's shot already runs, when there is one.
   *
   * Only a second language over frames that exist passes this. A line that
   * comes out shorter than the shot drawn for it is then held rather than
   * hurried: the silence goes inside that line's own span, so the shot plays
   * at the speed it was drawn at and the pause lands after it. Nothing can be
   * done the other way — speech cannot be shortened — so a line that runs
   * long still stretches its shot.
   */
  fit?: number[],
): Promise<Spoken> {
  if (!lines.length) throw new Error("There is nothing to say: the script is empty.");

  // The takes go in a folder of their own: the project root is where the
  // model works, and thirty numbered wavs in it is thirty chances to animate
  // to the wrong file.
  const takes = path.join(into, "takes");
  await mkdir(takes, { recursive: true });

  const parts: string[] = [];
  const phrases: Timed[] = [];
  let at = 0;

  log(`Speaking ${lines.length} line${lines.length === 1 ? "" : "s"}…`);
  for (const [i, text] of lines.entries()) {
    if (signal?.aborted) throw new Error("Cancelled.");
    const raw = path.join(takes, `line-${String(i).padStart(2, "0")}.wav`);
    const spoken = await speak(text, raw, speakWith(voice, film));
    const length = spoken.seconds || (await duration(raw).catch(() => 0));
    if (!length) throw new Error(`Line ${i + 1} came back with no sound in it.`);

    // Silence held at the end of this line, inside its own shot.
    const held = heldFor(length, fit?.[i]);
    // The breath goes after every line but the last: a film that ends on a
    // third of a second of silence reads as a video that was cut badly.
    const gap = i === lines.length - 1 ? 0 : BREATH;
    const quiet = held + gap;
    const padded = path.join(takes, `say-${String(i).padStart(2, "0")}.wav`);
    await ffmpeg([
      "-i", raw,
      "-af", `aresample=48000,aformat=sample_fmts=s16:channel_layouts=mono${quiet ? `,apad=pad_dur=${quiet}` : ""}`,
      "-ac", "1", "-ar", "48000", padded,
    ], "pad a line");
    parts.push(padded);

    // The held silence is part of the line's span, not of the breath after
    // it: that is what makes the shot play at the speed it was drawn at.
    phrases.push({
      i,
      text,
      start: Number(at.toFixed(3)),
      end: Number((at + length + held).toFixed(3)),
      spoken: Number(length.toFixed(3)),
      f0: Math.round(at * FPS),
      f1: Math.round((at + length + held) * FPS) - 1,
      ends_sentence: true,
    });
    log(`  ${i + 1}. ${length.toFixed(2)}s${held > 0.05 ? ` + ${held.toFixed(2)}s held` : ""}  ${text.slice(0, 60)}`);
    at += length + quiet;
  }

  const list = path.join(takes, "lines.txt");
  await writeFile(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n") + "\n");
  const file = path.join(into, "voice.wav");
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", file], "join the lines");

  const seconds = await duration(file);
  log(`The voiceover is ${seconds.toFixed(2)}s.`);
  return { file, seconds, phrases };
}

/**
 * Speak a whole script.
 *
 * Exported because it is the useful half on its own: it is what re-speaking
 * a cartoon in another voice needs, and it is the part worth checking
 * without waiting out an animation.
 */
export async function speakScript(
  script: string,
  voice: CartoonVoice,
  film: string,
  into: string,
  log: Log,
  signal?: AbortSignal,
): Promise<Spoken> {
  return speakLines(sentences(script), voice, film, into, log, signal);
}

/**
 * `work/phrases.json`, the file the render kit times itself from.
 *
 * Written from measurement, not estimation, which is the whole point of
 * speaking before drawing: `aligned_by` says so, because the kit's own
 * `timing.py` writes the same file by guessing at a finished voiceover and
 * the two must never be confused by whoever reads them next.
 */
export async function writePhrases(into: string, said: Spoken): Promise<number> {
  const frames = Math.round(said.seconds * FPS);
  await mkdir(path.join(into, "work"), { recursive: true });
  await writeFile(
    path.join(into, "work", "phrases.json"),
    JSON.stringify(
      {
        fps: FPS,
        duration: Number(said.seconds.toFixed(3)),
        frames,
        aligned_by: "spoken one line at a time and measured",
        phrases: said.phrases,
        pauses: said.phrases.slice(0, -1).map((p) => ({ at: p.end + BREATH / 2, length: BREATH })),
      },
      null,
      1,
    ),
  );
  return frames;
}

/**
 * `work/captions.ass`, which `tools/finish.sh` burns in as it encodes.
 *
 * Written here, before a single frame is drawn, for one reason: the film is
 * encoded exactly once, from the frames and the mix, and a caption laid in
 * during that encode costs nothing. Burning it afterwards would mean a second
 * pass over a finished h264 file — minutes of CPU and a generation of quality
 * for something that could have ridden along with the first.
 *
 * The timing needs no alignment pass. Every line was spoken on its own and
 * measured, so its words are spread across the seconds that line actually
 * takes and the highlight moves with the voice. `spoken` rather than the span
 * on purpose: a line re-spoken in another language may be holding its shot at
 * the end, and the words should finish when the speaking does.
 */
export async function writeCaptions(
  into: string,
  said: Spoken,
  look: { position?: CaptionPosition; colours?: CaptionColours } = {},
): Promise<number> {
  const cues: Cue[] = [];
  for (const line of said.phrases) {
    cues.push(...timeChunks(piecesFor(line.text, undefined), line.start, line.spoken));
  }
  await mkdir(path.join(into, "work"), { recursive: true });
  await writeFile(
    path.join(into, "work", "captions.ass"),
    toAss(cues, {
      style: "pop",
      // Bottom unless the person moved it. Whatever it is, it is also what
      // the brief reserved before a frame was drawn — see `captionBandFor`.
      position: look.position ?? "bottom",
      uppercase: false,
      colours: look.colours,
    }),
  );
  return cues.length;
}
