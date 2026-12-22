/**
 * A Khmer voice over an explainer that was written in English.
 *
 * The skill writes beautiful videos and writes them in English, because the
 * on-screen text *is* the voice in that style. For a Khmer audience that is
 * half a video: the pictures carry, the words do not. So this leaves every
 * frame exactly as it is and puts a voice over the top.
 *
 * The timing is not guessed. The skill is told to leave a beat sheet at the
 * top of the page it writes — one row per moment, with its seconds, what
 * happens and which sound plays — so the narration is written against the
 * real windows of the real video, and each line is spoken into the window it
 * belongs to. A line that comes out too long for its window is tightened
 * rather than allowed to run over the next one.
 *
 * The music that came with the video stays; it is pushed down under the
 * voice and comes back up between lines, by the same measured ducking the
 * shorts use.
 */

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, unlink, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { EXPLAINER_DIR, FONT_DIR, WORK_DIR } from "../config.ts";
import { duration, ffmpeg } from "../ffmpeg.ts";
import { tidyKhmerChunk, writeOutRepeats } from "../khmerStyle.ts";
import { piecesFor, timeChunks, toAss, type Cue } from "../captions.ts";
import { FRAME_H, FRAME_W } from "../images.ts";
import { askJson } from "../llm.ts";
import { loudnessOf } from "../music.ts";
import { type Check, filmId, speak, waitForVoice } from "../voiceStudio.ts";
import { list, type ExplainerRequest, type ExplainerResult } from "./run.ts";
import { leadFor, lessonNarration, matchesPlan } from "./lesson/narration.ts";
import { recutLesson } from "./lesson/render.ts";
import { paceGiven, paceWord } from "./pace.ts";
import type { Plan } from "./lesson/plan.ts";
import type { Lesson } from "./lesson/write.ts";

/** The ducking, measured against a real reading — see the shorts pipeline. */
const DUCK = { threshold: 0.05, ratio: 3, attack: 25, release: 800 } as const;

/**
 * The pace dial on the page, in the words the voice engine uses.
 *
 * The page offers slow / normal / fast. The engine's three levels are slow /
 * natural / fast, so the two agree about everything except the middle name —
 * and that was never the problem. The problem is that the dial was read for
 * the *picture* and never for the voice: the page sends its choice at the top
 * of the request, the voice settings are built from `request.voice`, and no
 * caller ever put one into the other. So every line of every explainer was
 * spoken at "natural" however the dial was set, which is why turning it to
 * fast changed nothing you could hear. A 120-second lesson whose request says
 * `"pace": "fast"` has `"pace": "natural"` saved in the voice block beside it.
 *
 * Returns undefined for anything unrecognised, so a stray value falls through
 * to the default rather than reaching the engine and being refused.
 */
/**
 * How the explainer's narration should be read.
 *
 * It used to ask for nothing: `style: ""`, which the engine takes as an
 * undirected read, and no energy at all. Every other path directs it — a
 * short sends `narrative` at energy 3, the studio sends whatever the tuner is
 * set to — so the explainer was the one place asking the model to guess, and
 * it guessed flat. Measured against a short the same voice had recorded:
 * identical voice, identical mastering, and the only settings that differed
 * were these two.
 *
 * The read is picked from the film's own style, because a lesson and a promo
 * are not read the same way. Anything the caller sends wins over this.
 */
const READS: Record<string, { style: string; energy: number }> = {
  "explainer-teaching": { style: "narrative", energy: 3 },
  "explainer-default": { style: "narrative", energy: 3 },
  "explainer-engaging": { style: "narrative", energy: 4 },
  "explainer-high-energy": { style: "promo", energy: 4 },
};

/** The read for a film's style, falling back to the one a short uses. */
export function readFor(style: string | undefined): { style: string; energy: number } {
  return READS[style ?? ""] ?? { style: "narrative", energy: 3 };
}

export function voicePace(pace: string | number | undefined): string | undefined {
  // Nothing recognisable reaches the voice model: the caller has its own
  // fallback and must be allowed to use it. See `paceGiven`.
  if (paceGiven(pace) === undefined) return undefined;
  // The voice model's own dial has three positions, so the slider's finer
  // steps are rounded to the nearest of them here. They are not wasted: the
  // same number also sets how many words a card is given and how long the
  // steps are, and both of those move continuously. See explainer/pace.ts.
  const word = paceWord(pace);
  return word === "normal" ? "natural" : word;
}

/**
 * What a line that will not fit its beat is allowed to do about it.
 *
 * A short is cut to its voice: the scene lasts as long as the take, so a line
 * can never run over the next one. An explainer is the other way round — the
 * film is already rendered and the voice has to fit the picture — so a long
 * take has to give somewhere. In order: take any silence in front of it,
 * then tighten, and if it still does not fit, say so.
 *
 * Starting early is the gentler of the two. A narrator naming a thing a
 * moment before it is drawn is how a lesson is taught; two lines over each
 * other is never right. Past a fifth faster a take starts to sound hurried,
 * so that is where tightening stops.
 */
const MOST_PULL = 0.75;
/**
 * How far the *last* line may be pulled back instead of being sped up.
 *
 * The ordinary limit is three quarters of a second, because a line belongs to
 * the beat it was written for and dragging it off that beat is worse than a
 * touch of tightening. The sign-off is the exception: it plays over an end
 * card that holds still for about three seconds, so there is no beat to drag
 * it off, and nothing after it to crowd.
 *
 * It needed the room. A real three-minute lesson wrote its sign-off at 176.3s
 * of 180 — 3.7 seconds of film for a take that came out 4.73 — and with only
 * 0.75s of pull available the fit had to come from tempo instead: the one
 * line the viewer is being asked to act on, played 10% fast. The line before
 * it had finished at 174.78, so the room was there all along.
 */
const LAST_PULL = 3;
const TIGHTEST = 1.2;

/**
 * The most the narration may slide back, in total, to keep every take at its
 * own speed.
 *
 * Six seconds over a three-minute lesson is about a twentieth of it, spread
 * over however many lines needed it, and each line keeps its own beat until
 * one before it has taken some. Past that the voice would be talking about a
 * board two cards ago, which is the point at which being behind the picture
 * stops being how a lesson is narrated. See `drift`.
 */
const DRIFT = 6;


/** The quiet left between one line ending and the next beginning. */
const GAP = 0.1;

/**
 * How many times a line may be said before a wrong take is accepted.
 *
 * The engine checks its own work — words missing, a sentence said twice, a
 * read off the pace the rest of the film settled on — and rolling again is
 * the whole of the fix, because a take is one roll of a model. Three is from
 * the measurement in the loop below: one extra roll left three bad takes in a
 * 29-line lesson, and two of those three then had to be played fast as well.
 */
const ROLLS = 3;

/**
 * How wrong a take is, for choosing between two that both failed.
 *
 * Not every fault is the same size, and the engine's `ok` flag cannot say so:
 * a take 1.5 dB off its loudness target and a take reading at a seventh of
 * the film's speed are both simply "not ok". Ranked, they are nothing alike —
 * one is inaudible, the other is the only thing a listener will hear.
 *
 * So pace dominates, because length is what a listener notices and what the
 * picture is then cut to; a misread sentence is next, because it costs
 * meaning; drift is last, because it is a shade of voice. Loudness is not
 * here at all: it is fixed in the mix afterwards.
 */
export const wrongness = (check: Check | undefined): number =>
  check === undefined || check.ok
    ? 0
    : Math.min(check.offPace, 6) * 2 + check.misread + check.drifted * 0.25;

/** Whichever of two takes is the worse one, for keeping the other. */
export const worseOf = (a: Check | undefined, b: Check | undefined): Check | undefined =>
  wrongness(b) < wrongness(a) ? a : b;



/**
 * Close enough to fitting.
 *
 * A twentieth of a second is under the error in measuring a wav and nobody
 * hears it, and without a tolerance the arithmetic trips over itself: a line
 * moved to where it fits exactly comes back 4.199999999999999 seconds of room
 * for a 4.2 second take, which would run a whole ffmpeg pass to speed it up
 * by a billionth.
 */
const SLACK = 0.05;

/**
 * Where a take goes and what has to be done to it to fit.
 *
 * `at` is the beat the line was written for, `until` is when the next line's
 * beat arrives, and `after` is the second the line before it stopped
 * speaking. Pure arithmetic, so it can be checked without an engine: see
 * placement.test.ts.
 */
export function placement(
  at: number,
  length: number,
  until: number,
  after: number,
  mostPull: number = MOST_PULL,
): { at: number; tempo: number; room: number; over: number } {
  // A beat always gets a little room even if the next one is right behind it,
  // or a dense passage would tighten every line to nothing.
  const roomAt = (start: number) => Math.max(0.8, until - start - 0.15);
  let start = at;
  let room = roomAt(start);
  if (length > room + SLACK) {
    const earliest = Math.max(0, after > 0 ? after + GAP : 0, at - mostPull);
    // Only as far back as it needs: a line that is a tenth over moves a tenth.
    if (earliest < start) {
      start = Math.max(earliest, at - (length - room));
      room = roomAt(start);
    }
  }
  const tempo = length > room + SLACK ? Math.min(TIGHTEST, length / room) : 1;
  const over = length / tempo - room;
  return { at: start, tempo, room, over: over > SLACK ? over : 0 };
}

/**
 * The same, with the film allowed to give the line seconds instead of speed.
 *
 * `budget` is what is left of the slack at the end of the film (see `DRIFT`).
 * `granted` is how much of it this line took, which every line after it then
 * starts later by.
 *
 * Tried before tempo, and only kept if it actually buys the fit: a line that
 * is short of room because the line before it ran long is short at its
 * *start*, and no amount of room at its end can give it that. Pure
 * arithmetic, so it can be checked without an engine — see placement.test.ts.
 */
export function placeWithSlack(
  at: number,
  length: number,
  until: number,
  after: number,
  mostPull: number,
  budget: number,
): { at: number; tempo: number; room: number; over: number; granted: number } {
  const plan = placement(at, length, until, after, mostPull);
  if (plan.tempo <= 1 || budget <= SLACK) return { ...plan, granted: 0 };
  const need = Math.min(budget, length - plan.room + SLACK);
  const given = placement(at, length, until + need, after, mostPull);
  if (given.tempo >= plan.tempo) return { ...plan, granted: 0 };
  return { ...given, granted: need };
}
const KEY_ABOVE = 4;
const duckDepth = (voice: number) =>
  Math.max(0, (voice + KEY_ABOVE - 20 * Math.log10(DUCK.threshold)) * (1 - 1 / DUCK.ratio));

/** How fast this voice reads, per language, in characters a second. */
const RATE: Record<string, number> = { Khmer: 15, English: 14, Thai: 15, Vietnamese: 14 };

const LineSchema = z.object({
  at: z.number().min(0),
  say: z.string().min(1).max(260),
});
/**
 * How many lines a video of this length may have.
 *
 * This was a flat 24, which is a sensible number of things to say over a
 * minute and far too few over three: a 180-second video wants something like
 * thirty lines, and a model that writes them would have had its answer thrown
 * away by the schema and been asked again. One line per three and a half
 * seconds is more than any narration should actually use — it is a ceiling to
 * stop nonsense, not a target — and it never drops below the old 24.
 */
export const mostLines = (seconds: number) =>
  Math.min(80, Math.max(24, Math.ceil(seconds / 3.5)));

const scriptSchema = (seconds: number) =>
  z.object({ lines: z.array(LineSchema).min(2).max(mostLines(seconds)) });

export interface VoiceRequest {
  id: string;
  language?: string;
  voice: {
    key: string;
    style?: string;
    energy?: number;
    pace?: string;
    mastering?: string;
  };
  /** How far under the voice the video's own sound sits while a line plays. */
  under?: number;
  /** Burn the spoken words on, one at a time, as they are said. */
  captions?: boolean;
  /** Write the narration again instead of reusing the one already saved. */
  rewrite?: boolean;
  /**
   * The narration, edited.
   *
   * Given, these are spoken instead of anything saved or written: it is the
   * script as the person last left it. A line marked `retake` is spoken
   * again even when its words are unchanged — for when the words were right
   * and the reading was not.
   */
  lines?: { at: number; say: string; retake?: boolean }[];
  colours?: { highlight: string; text: string };
}

/** ffmpeg filter arguments treat ':' and '\' as syntax, even inside a path. */
function filterPath(file: string): string {
  return file.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * The beat sheet the skill left in the page.
 *
 * Without it the narration would have to be written against guesses about
 * when things happen. With it, every line has a real window.
 *
 * The windows are wide on purpose. They were 4000 characters for the labelled
 * sheet and 3000 for an unlabelled one, which is about a minute's worth of
 * beats — and because the quantifier is lazy, a sheet longer than its window
 * does not match *at all*: a three-minute video's beat sheet would be skipped
 * whole, and the fallback would then hand back some unrelated comment that
 * happened to be short enough. The exact length never mattered, only that it
 * is past anything real, so now it is.
 */
export function beatSheet(html: string): string {
  const found = /\/\*\s*BEAT SHEET([\s\S]{0,20000}?)\*\//i.exec(html);
  if (found) return found[1].trim();
  // Some pages number their scenes instead; take the first long comment.
  const comment = /\/\*([\s\S]{200,8000}?)\*\//.exec(html);
  return comment ? comment[1].trim() : "";
}

/**
 * Everything the viewer reads on screen, in order, as a fallback for timing.
 *
 * How many is worth keeping depends on how long the video is: forty lines of
 * on-screen text is most of a one-minute demo and a third of a three-minute
 * one, and the ones dropped are the ending.
 */
function onScreenText(html: string, seconds: number): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/["'`]([A-Z][^"'`<>{}]{6,70})["'`]/g)) {
    const text = m[1].trim();
    if (/[a-z]/.test(text) && !/[{};]|function|return|https?:/.test(text)) out.add(text);
  }
  return [...out].slice(0, Math.max(40, Math.ceil(seconds / 3)));
}

/** The size of a finished video, so captions drawn for one shape are not put on another. */
async function probeSize(file: string): Promise<{ w: number; h: number }> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { ffmpegInfo } = await import("../ffmpeg.ts");
  const { probe } = await ffmpegInfo();
  const { stdout } = await promisify(execFile)(probe, [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height", "-of", "csv=p=0", file,
  ]);
  const [w, h] = stdout.trim().split(",").map(Number);
  return { w: w || 0, h: h || 0 };
}

/**
 * The rules the narration is written to.
 *
 * Pulled out of `narrate` so they can be read in a test. They depend on
 * nothing but the language, its reading rate and the length, and several of
 * them exist because a specific video came back wrong — losing one to an
 * accidental edit would not fail anything otherwise.
 */
export function narrationRules(language: string, rate: number, seconds: number): string[] {
  return [
    `Rules:`,
    `- "at" is when the line starts, in seconds. Start a line a touch after its`,
    `  moment begins, never before it.`,
    // A line's window is the gap to the *next line*, not to the next beat.
    // Sized against one beat, a line could never be longer than a beat, and
    // that is what produced a narration of two-second fragments.
    `- This voice reads ${language} at about ${rate} characters a second, so a`,
    `  line must fit the room you leave it: the gap from where it starts to`,
    `  where the next line starts, less four tenths of a second. Space your`,
    `  line starts six to nine seconds apart and each line has room to be a`,
    `  real sentence.`,
    // This rule said "at least a second, prefer a second and a half" and it
    // was wrong, in a way that is worth recording because the reasoning
    // looked sound.
    //
    // It came from a three-minute lesson measured at a 0.42s median gap,
    // which lurched. The gap was blamed. But the same paragraph named the
    // real cause and walked past it: that film's voice ran anywhere from
    // 10.0 to 17.9 characters a second. Unsteady reading is cured by
    // steadying the reading, not by padding what comes after it — and the
    // padding bought a second fault, because a gap written as "at least a
    // second, prefer one and a half" is a gap nobody is counting.
    //
    // Measured against the reference voiceover in `references/voiceover.md`,
    // a three-minute film whose narration is the thing this is trying to
    // sound like:
    //
    //                    that film      ours, before this
    //   pause, median      0.40s            0.47s
    //   pause, mean        0.36s            0.75s
    //   pause, spread      0.11s            0.55s   ← the whole difference
    //   longest pause      0.76s            1.89s
    //   over 0.7s          1 in 67         13 in 29
    //   talking            86% of it        70% of it
    //
    // So 0.42s was never the fault. The fault is that ours are all over the
    // place: a third of a second here, nearly two seconds there. What a
    // listener hears as "consistent" is the spread, not the size — every
    // pause in that film is the same pause.
    `- **Leave about four tenths of a second between one line and the next —`,
    `  and the same four tenths every time.** Not "about a second", not`,
    `  "whatever is left over": the one thing a clean voiceover does is keep`,
    `  every gap the same length. Measured on the reference film, every pause`,
    `  in three minutes sits between 0.2 and 0.5 seconds, bar one. Lines must`,
    `  never overlap, and no gap should run past three quarters of a second`,
    `  unless it is the question gap below. A long pause is not restraint; at`,
    `  this spacing it reads as the file having stopped.`,
    `- If a line will not fit its gap, make the gap wider by dropping the next`,
    `  line and covering both beats in this one — never by cutting the sentence`,
    `  down to a fragment, and never by starting it before the line before it`,
    `  has finished.`,
    // Without this a three-minute video came back with the same handful of
    // lines a one-minute video gets, and nearly all of it played silent.
    //
    // A guide and not a quota, said so out loud, because it used to read as
    // one and it contradicted the card rule below: a three-minute lesson was
    // told "about 20 lines" by this rule and needed 29 to give every card its
    // three, so it wrote the 29 and took the difference out of the gaps —
    // 0.42 seconds between lines, which is the thing the rule above exists to
    // stop. The spacing wins; the count follows from it.
    `- A ${seconds.toFixed(0)}-second video wants roughly ${Math.round(seconds / 9)} lines —`,
    `  a guide, not a quota. Write the lines the video needs, each with its`,
    `  silence either side, and let the count be whatever that comes to. If`,
    `  they will not fit, drop a line and cover its beat in its neighbour;`,
    `  never close the gaps to make room.`,
    `  Never leave more than about 15 seconds without a word unless that part`,
    `  of the video is deliberately quiet — a long silence over a demo reads`,
    `  as a mistake, not as restraint.`,
    // The one that decides whether this sounds like the rest of the app.
    //
    // A three-minute lesson came back as 45 lines with a median length of
    // 2.25 seconds and twelve of them under two. A short the same voice had
    // recorded ran 19 lines with a median of 7.0 seconds and none under
    // two, and that is the one that sounds right. Fifteen characters is not
    // a sentence: the model has nothing to shape, so it starts flat and
    // ends flat, and because every line is levelled and pitched on its own,
    // a run of fragments wobbles in energy from one to the next.
    `- **Write full thoughts, not fragments.** Each line is two or three short`,
    `  sentences spoken as one breath — about ${Math.round(rate * 5)}–${Math.round(rate * 8)}`,
    `  characters, which is five to eight seconds of speech. A line may cover`,
    `  several beats: start it at the first one and let it run across them.`,
    // The lesson format puts a deliberate silence between a question and
    // its answer, and every other rule here pushes against leaving one: fill
    // the gaps, never more than 15 seconds without a word, lines of five to
    // eight seconds. Without naming the exception the narration reads the
    // question and the answer as one sentence, which is the one thing the
    // card must not do.
    // Three lines a card, not one a beat.
    //
    // The card's beats are three to six seconds. Every other rule here asks
    // for five to eight. Told to voice each beat, the writer can only break
    // its own rule, and the first version of this got the worst of both: a
    // run of fragments where there were words at all.
    `- **A teaching card is three spoken lines, not one per beat.** The card's`,
    `  parts are picture beats, and they are shorter than a spoken line should`,
    `  be. Do not write one line each. Write:`,
    `  1. **one line covering the title, the explanation and the example** —`,
    `     start it at the title and let it run across all three, which gives`,
    `     it the room to be a proper sentence;`,
    `  2. **the question**, at the moment the question appears, asked the way`,
    `     a teacher asks it;`,
    `  3. **the answer**, the moment the answer appears on screen.`,
    // Said plainly in both directions, because the version that only said
    // "stop" produced videos where the answer was never spoken at all.
    `- **Stop between the question and the answer — then say the answer.**`,
    `  After asking, leave the gap silent: do not fill it, do not hint, do not`,
    `  start the next line early. That silence is the only part of the video`,
    `  where the viewer is working, and a voice across it undoes the card. The`,
    `  15-second rule above does not apply to it.`,
    `  **Then speak the answer.** It is the most important line of the card and`,
    `  must never be left to the picture alone — the viewer has just committed`,
    `  to an answer and is waiting to hear whether they were right. Say it as a`,
    `  full sentence: the answer, then the rule it came from. A card whose`,
    `  answer is silent has asked the viewer a question and ignored them.`,
    `- **Never write a line under about ${Math.round(rate * 2.5)} characters.** One clause`,
    `  on its own gives the voice no sentence to perform, and it is heard`,
    `  immediately: flat, clipped, and a different loudness from the line`,
    `  before it. Two short beats sharing one spoken sentence is better than`,
    `  two lines of four words each.`,
    `- Do not narrate what the screen already says word for word. Say what it`,
    `  means. Technical names (JavaScript, API, Server) stay in English.`,
    // The voice reads two capitals as two letters, because that is what
    // capitals mean. A lesson on file sizes came back saying *em bee* every
    // time its own subject came up, which left the lesson with no spoken word
    // for the thing it was teaching. The engine now writes the common units
    // out before the model sees them, so this rule is not the only guard —
    // but the caption band shows the spoken line, so a unit written as a word
    // here is also a unit the viewer reads as a word.
    `- **A short form on the board is spoken as the word it stands for.** The`,
    `  screen may say "512 MB" or "100 Mbps"; your line must not, because the`,
    `  voice reads two capitals as two letters — "em bee" — and a lesson about`,
    `  sizes then never says the word "megabyte" out loud. Write the unit the`,
    `  way a ${language} teacher says it: megabyte, gigabyte, kilobyte,`,
    `  megabits per second, millisecond, gigahertz. Initials people genuinely`,
    `  do say letter by letter — API, HTTP, IP, CPU, SSD, DNS — stay as they`,
    `  are written. The board keeps the short form; you say the long one.`,
    `- Leave the first second alone, and stop before ${(seconds - 0.5).toFixed(1)}s.`,
    `- Invent nothing that is not in the video.`,
    // The one exception, and it needs saying out loud: the rule above is
    // what used to stop a voiceover ending on anything at all. The video
    // just stopped, and a viewer who liked it was never asked for anything.
    // A sign-off is the one line that is allowed not to come from the
    // picture, because it is addressed to the viewer rather than about the
    // subject — and spoken, it works over an older video whose end card has
    // no ask written on it.
    `- **End on a sign-off**, as the last line, over the end card: thank them`,
    `  in one breath and ask them to like and follow for more. Short and warm,`,
    `  four to eight words, in ${language}. This is the only line that may be`,
    `  an instruction to the viewer instead of an explanation, and the only`,
    `  one that need not come from the picture. Do not read the end card out`,
    `  loud — say the ask in your own words.`,
    // Measured on a real three-minute lesson: its 22 full-length lines came
    // back at 14.4 characters a second, within a whisker of the rate above,
    // and its 38-character sign-off at 8.0 — 44% slower for every
    // character. A short line is mostly its own pauses, so the rate above
    // does not describe it, and the writer that trusted it put the sign-off
    // at 176.3s of 180 with 3.7 seconds of film left for a 4.7-second take.
    `- **Start the sign-off by ${Math.max(0, seconds - 10).toFixed(0)}s.** Being short, it does not`,
    `  obey the rate above: a closing line reads at roughly half that speed,`,
    `  because most of it is the pauses around it. Budget about eight seconds`,
    `  for it however short it looks, and never let it be the line that runs`,
    `  up against the end of the video.`,
  ];
}

export async function narrate(
  request: VoiceRequest,
  jobId: string,
  log: (line: string) => void = () => {},
  signal?: AbortSignal,
): Promise<ExplainerResult> {
  const stop = () => {
    if (signal?.aborted) throw new Error("Cancelled.");
  };
  const all = await list();
  const asked = all.find((item) => item.id === request.id);
  if (!asked) throw new Error("No such explainer.");
  // Speaking again goes back to the video the voice was laid over, never to
  // the voiced copy — a second pass on that would be a voice over a voice,
  // with the old narration still buried under the new one.
  //
  // The recorded source is the right way to know, and the name is the way to
  // know for everything voiced before that was recorded: a voiced copy is
  // always "<id>-<two letters>", and the original is still on disk beside it.
  const byName = /^(.+)-[a-z]{2}$/.exec(asked.id)?.[1];
  const made =
    (asked.source ? all.find((item) => item.id === asked.source) : undefined) ??
    (byName ? all.find((item) => item.id === byName) : undefined) ??
    asked;
  if (made !== asked) log(`Speaking "${made.title}" again — the original, not the voiced copy`);
  const video = path.join(EXPLAINER_DIR, made.file);
  if (!existsSync(video)) throw new Error("That explainer's video is missing.");

  const language = request.language?.trim() || "Khmer";
  const seconds = made.seconds || (await duration(video));
  const work = path.join(WORK_DIR, "explainer", `${jobId}-voice`);
  await mkdir(work, { recursive: true });

  // ── 1. What happens, and when ──────────────────────────────────────────
  //
  // A lesson knows this exactly. Its meta file holds the lesson itself and
  // the timeline every frame was drawn from, so there is nothing to infer:
  // the narration is written card by card and anchored to the cards. See
  // lesson/narration.ts for what reading it off a beat sheet cost instead.
  const lessonMeta = await lessonFor(made.id);

  const pageFile = made.page ? path.join(EXPLAINER_DIR, made.page) : "";
  const html = pageFile && existsSync(pageFile) ? await readFile(pageFile, "utf8") : "";
  const sheet = html ? beatSheet(html) : "";
  const reads = html && !sheet ? onScreenText(html, seconds) : [];
  log(
    sheet
      ? "Reading the beat sheet the video was built from…"
      : "No beat sheet in the page — timing the narration from the words on screen…",
  );

  // ── 2. The narration, written to those windows ─────────────────────────
  //
  // Or the one already written. Changing a caption colour should not cost a
  // fresh script and two minutes of the voice model, and re-asking also
  // means a different script every time, which makes a second pass a
  // different video rather than the same one adjusted.
  stop();
  const pinned = Boolean(lessonMeta);
  /**
   * Speaking a lesson that is already drawn re-cuts its picture to the takes.
   *
   * The film it leaves behind lives in the work folder, not the library: it
   * is the picture *this* voice goes on, and the original stays exactly as it
   * was, so speaking the same lesson in a second language starts from the
   * same place rather than from the first language's timings.
   */
  const draw = lessonMeta
    ? (takes: number[]) =>
        recutLesson(
          {
            id: made.id,
            lesson: lessonMeta.lesson,
            plan: lessonMeta.plan,
            request: lessonMeta.request ?? made.request,
          },
          takes,
          work,
          log,
          signal,
        )
    : undefined;
  if (request.lines?.length) {
    log(`Speaking the ${request.lines.length} lines as you left them`);
    return await speakAndMix(
      request.lines,
      { made, video, language, seconds, work, request, pinned, lesson: lessonMeta ?? undefined, draw },
      log,
      signal,
    );
  }
  const kept = path.join(EXPLAINER_DIR, `${made.id}-${language.toLowerCase().slice(0, 2)}.json`);
  if (!request.rewrite && existsSync(kept)) {
    try {
      const before = JSON.parse(await readFile(kept, "utf8")) as { narration?: unknown };
      const parsed = scriptSchema(seconds).safeParse({ lines: before.narration });
      // A lesson's saved narration is only reused when it still lines up with
      // the cards — see `matchesPlan`.
      const stale = lessonMeta && parsed.success && !matchesPlan(parsed.data.lines, lessonMeta.plan);
      if (stale) {
        log(`The narration saved last time does not line up with this lesson's cards — writing it again`);
      }
      if (parsed.success && !stale) {
        log(`Reusing the ${parsed.data.lines.length} lines written last time`);
        return await speakAndMix(
          parsed.data.lines,
          { made, video, language, seconds, work, request, pinned, lesson: lessonMeta ?? undefined, draw },
          log,
          signal,
        );
      }
    } catch {
      /* unreadable: write a new one */
    }
  }

  if (lessonMeta) {
    const lines = await lessonNarration(
      lessonMeta.lesson,
      lessonMeta.plan,
      language,
      log,
      made.request?.callToAction,
      // What this reading was asked for wins over what the film was made at:
      // speaking it again with the dial moved is the whole point of being
      // able to speak it again. The same order the voice model's own setting
      // is picked in, a few lines below.
      paceGiven(request.voice.pace) ?? made.request?.pace,
    );
    return await speakAndMix(
      lines,
      { made, video, language, seconds, work, request, pinned: true, lesson: lessonMeta ?? undefined, draw },
      log,
      signal,
    );
  }

  const rate = RATE[language] ?? 14;
  const script = await writtenWithRetry(
    seconds,
    [
      `Write a ${language} voiceover for a ${seconds.toFixed(0)}-second video that already exists.`,
      `Every frame of it is finished and will not change. The words on screen are`,
      `in English; the audience is ${language}. The voice explains what they are`,
      `seeing, in ${language}, at the moment they see it.`,
      ``,
      `The video is about: ${made.request?.idea ?? made.title}`,
      made.request?.takeaway ? `The one thing to remember: ${made.request.takeaway}` : "",
      ``,
      sheet ? `This is the beat sheet it was built from — the times are real:` : `The words that appear on screen, in order:`,
      sheet || reads.map((r) => `  - ${r}`).join("\n"),
      ``,
      `Return ONLY JSON: {"lines":[{"at":6.0,"say":"…"}]}`,
      ``,
      ...narrationRules(language, rate, seconds),
    ]
      .filter(Boolean)
      .join("\n"),
    log,
  );
  log(`${script.lines.length} lines of ${language}`);
  return await speakAndMix(
    script.lines,
    { made, video, language, seconds, work, request, pinned, lesson: lessonMeta ?? undefined, draw },
    log,
    signal,
  );
}

/**
 * The lesson a video was built from, if it was built from one.
 *
 * Only the lesson style writes these two keys into its meta file, so their
 * presence is the test: anything else — a skill-written explainer, an older
 * lesson from before this existed — comes back null and takes the beat-sheet
 * path above.
 */
async function lessonFor(
  id: string,
): Promise<{ lesson: Lesson; plan: Plan; request?: ExplainerRequest } | null> {
  const file = path.join(EXPLAINER_DIR, `${id}.json`);
  if (!existsSync(file)) return null;
  try {
    const saved = JSON.parse(await readFile(file, "utf8")) as {
      lesson?: Lesson;
      plan?: Plan;
      request?: ExplainerRequest;
    };
    if (!saved.lesson?.steps?.length || !saved.plan?.beats?.length) return null;
    // The request comes with it because re-cutting the picture has to draw it
    // in the colours and the shape it was drawn in the first time.
    return { lesson: saved.lesson, plan: saved.plan, request: saved.request };
  } catch {
    return null;
  }
}

/**
 * Ask once, and once more if the CLI itself falls over.
 *
 * Several Claude processes running at the same time can make one of them
 * exit non-zero — it happened on the second pass here, after a long-running
 * agent was already working. That is not a reason to lose the job: a short
 * wait and one more attempt is almost always enough.
 */
async function writtenWithRetry(
  seconds: number,
  prompt: string,
  log: (line: string) => void,
): Promise<{ lines: { at: number; say: string }[] }> {
  const schema = scriptSchema(seconds);
  try {
    return await askJson(prompt, schema, { timeoutMs: 10 * 60_000 });
  } catch (e) {
    log(`  the model did not answer (${(e as Error).message.slice(0, 80)}) — trying once more`);
    await new Promise((r) => setTimeout(r, 8000));
    return askJson(prompt, schema, { timeoutMs: 10 * 60_000 });
  }
}

/**
 * Speak a lesson whose picture has not been drawn yet.
 *
 * The other way in — `narrate` — starts from a finished film. This one
 * starts from a script, and is what "make it and speak it" uses for a
 * lesson: the lines are spoken, measured, and only then is the film drawn,
 * once, to their lengths. `draw` is what does the drawing, and it is also
 * what puts the film in the library, because only it knows how long the film
 * turned out to be.
 */
export async function speakLesson(
  args: {
    made: ExplainerResult;
    lesson: { lesson: Lesson; plan: Plan; request?: ExplainerRequest };
    lines: { at: number; say: string }[];
    draw: (takes: number[]) => Promise<{ file: string; page: string; plan: Plan } | null>;
    request: VoiceRequest;
    work: string;
  },
  log: (line: string) => void = () => {},
  signal?: AbortSignal,
): Promise<ExplainerResult> {
  return await speakAndMix(
    args.lines,
    {
      made: args.made,
      // Nothing on disk yet. `draw` is what makes this, in step 3b, before
      // anything downstream of it reads a frame.
      video: "",
      language: args.request.language?.trim() || "Khmer",
      seconds: args.lesson.plan.seconds,
      work: args.work,
      request: args.request,
      pinned: true,
      lesson: args.lesson,
      draw: args.draw,
    },
    log,
    signal,
  );
}

/** Speak the lines, lay them over the video, and write the result. */
async function speakAndMix(
  lines: { at: number; say: string; retake?: boolean }[],
  job: {
    made: ExplainerResult;
    video: string;
    language: string;
    seconds: number;
    work: string;
    request: VoiceRequest;
    /**
     * The lines belong to cards, and may not be moved off them.
     *
     * A lesson is written one line per card against the card's own window
     * (see lesson/narration.ts), so "borrow a second from the film and start
     * everything after this later" is exactly wrong here: it would slide the
     * voice off the picture it was written for, a little further with every
     * line. A pinned line that does not fit is held in place instead — and
     * on a lesson it does not have to be tightened either, because the card
     * is re-drawn to its length. See `lesson`.
     */
    pinned?: boolean;
    /**
     * The lesson this film was drawn from, when it is one.
     *
     * With it, the picture can be cut to the voice once every take has been
     * measured, so no line is ever played fast. See `draw`.
     */
    lesson?: { lesson: Lesson; plan: Plan; request?: ExplainerRequest };
    /**
     * How the picture is made, once the takes are measured.
     *
     * A lesson's film is the one film in this engine whose length is not
     * known until the voice exists, so the drawing of it waits here. Two
     * callers hand in two different jobs and get the same guarantee:
     *
     * - "make it and speak it" has drawn nothing yet, and draws once, to the
     *   voice. This is the whole point — the clock comes from the script,
     *   the voice comes from the script, and the picture is cut to the voice,
     *   so there is never a second render to correct the first.
     * - "speak this one again" has a film already, and re-cuts it.
     *
     * Returning null means the picture is right as it is and `video` stands.
     */
    draw?: (takes: number[]) => Promise<{ file: string; page: string; plan: Plan } | null>;
  },
  log: (line: string) => void,
  signal?: AbortSignal,
): Promise<ExplainerResult> {
  const { made, language, work, request } = job;
  // Both move if the picture is re-cut to the voice. See step 3b.
  let video = job.video;
  let seconds = job.seconds;

  /*
   * The narration, on disk before a word of it is spoken.
   *
   * Writing it costs a couple of minutes of the model, and until now it only
   * ever reached disk at the very end, as part of the finished result — so
   * anything that went wrong while speaking threw away the script as well as
   * the speech. That happened: a lesson rendered for five minutes, its
   * narration was written, and Voice Studio was still loading its model.
   *
   * Only ever written when there is nothing there to lose. A voiced copy
   * already on disk has a meta file that is the record of a real video, and
   * replacing that with a stub would drop a film the person still has out of
   * their library.
   */
  const keptFile = path.join(EXPLAINER_DIR, `${made.id}-${language.toLowerCase().slice(0, 2)}.json`);
  if (!existsSync(keptFile)) {
    await mkdir(EXPLAINER_DIR, { recursive: true });
    await writeFile(keptFile, JSON.stringify({ source: made.id, narration: lines }, null, 2)).catch(
      () => {},
    );
  }

  // Speaking starts here, so this is where a model that is still coming up is
  // waited for rather than failing the job. See `waitForVoice`.
  await waitForVoice(log, signal);

  /**
   * The words, as both the voice and the captions will get them.
   *
   * These two have to be the same text or the highlight drifts away from the
   * sound. Khmer gets the same tidying a short's narration gets: the symbols
   * a voice reads out loud removed, and the repetition sign ៗ written out —
   * it stands in for a word the reader says twice, the model cannot read it,
   * and left in the line it also appears as a caption word of its own.
   *
   * Every other language gets only the repetition sign, which they never
   * contain, so it does nothing: the Khmer tidy turns "?" into "។", which
   * would be wrong in an English narration.
   */
  const asSaid = (text: string) =>
    language === "Khmer" ? tidyKhmerChunk(text) : writeOutRepeats(text);
  const script = {
    lines: lines.map((line) => ({ ...line, say: asSaid(line.say) })).filter((line) => line.say),
  };
  const stop = () => {
    if (signal?.aborted) throw new Error("Cancelled.");
  };

  // ── 3. Speak them ──────────────────────────────────────────────────────
  const spoken: {
    at: number;
    file: string;
    seconds: number;
    say: string;
    /** What the engine still says is wrong with this take, if anything. */
    note?: string;
    take: string;
  }[] = [];
  const read = readFor(made.style);
  const voiceSettings = {
    voice: request.voice.key,
    // Directed, like every other path. See `readFor`.
    style: request.voice.style ?? read.style,
    energy: request.voice.energy ?? read.energy,
    // Explicit wins; otherwise the dial this video was made with, which is
    // the one the person actually set. See `voicePace`.
    pace: voicePace(request.voice.pace) ?? voicePace(made.request?.pace) ?? "natural",
    mastering: request.voice.mastering ?? "broadcast",
  };
  /**
   * The film every line of this narration belongs to.
   *
   * Without it the engine saw each line alone and levelled, paced and pitched
   * it against itself: twenty internally consistent reads laid over one video,
   * no two of them matching — which over a three-minute lesson is the thing a
   * listener notices before any of the words. Named a film, the first line
   * settles the voice, the loudness and the pace, and every line after it is
   * held to that, including one re-spoken days later from a kept take.
   *
   * The language is in the name because two languages are two different reads,
   * and the voice is in it because `filmId` puts it there.
   */
  const film = filmId(`${made.id}-${language.toLowerCase().slice(0, 2)}`, voiceSettings);
  // Takes live with the film, not in the job folder, so they outlive the job.
  const takes = path.join(EXPLAINER_DIR, "takes", made.id);
  await mkdir(takes, { recursive: true });
  const nameFor = (say: string) =>
    createHash("sha1")
      .update(`${say}\u0000${JSON.stringify(voiceSettings)}`)
      .digest("hex")
      .slice(0, 16);

  let spokenNow = 0;
  let reused = 0;
  let rolledAgain = 0;
  const stillWrong: string[] = [];
  const tooLong: string[] = [];
  // ── 3a. Every line said and measured, before any of them is placed ─────
  //
  // Two passes, because the one thing that decides how generous the fitting
  // can be is the *last* take's length, and a single pass does not know it
  // until it is too late to use. See `drift`.
  const said: { say: string; at: number; raw: string; length: number; verdict?: Check }[] = [];
  for (const [i, line] of script.lines.entries()) {
    stop();
    const raw = path.join(takes, `${nameFor(line.say)}.wav`);
    let verdict: Check | undefined;
    if (line.retake || !existsSync(raw)) {
      verdict = (await speak(line.say, raw, { ...voiceSettings, film })).check;
      spokenNow++;
      // The engine measured this line against the rest of the narration and
      // says it came out wrong — words missing, said twice, or off the voice
      // the film settled on. A take is one roll of a model, so another roll
      // is the whole of the fix, and it is cheap next to re-rendering a video.
      //
      // Rolled up to `ROLLS - 1` times, not once. Measured on a real
      // three-minute lesson: three of its 29 takes came back wrong, all three
      // were rolled once more, and all three failed again — so all three
      // shipped. Two of them had come out a third longer than the line needed
      // (10.0 and 11.5 characters a second against a 13-to-16 norm, which is
      // what "said twice" sounds like in seconds), and the fitting pass then
      // sped those two bad takes up by 13.6% to make them fit. A second roll
      // costs the engine about fifteen seconds; a third one is still nothing
      // beside the twenty-minute render it is protecting.
      //
      // Each new take goes somewhere else until it has proved itself: a retry
      // that comes back worse must not overwrite a take that was only
      // slightly wrong.
      for (let roll = 2; verdict && !verdict.ok && roll <= ROLLS; roll++) {
        log(`  line ${i + 1}: ${verdict.note} — saying it again (take ${roll} of ${ROLLS})`);
        const next = path.join(takes, `${nameFor(line.say)}-again.wav`);
        const again = (await speak(line.say, next, { ...voiceSettings, film })).check;
        rolledAgain++;
        // A take the engine passes always replaces one it failed. A take it
        // also fails replaces it when it is *less wrong* — which is the whole
        // of a bug that shipped a ruined line.
        //
        // The rule here used to be "only a passing take replaces a failed
        // one", on the reasoning that two failed takes are not an improvement
        // on each other. They very much can be. Measured: line 10 of a
        // 45-second lesson came back as 20.5 seconds of audio for fifteen
        // syllables — 0.73 syllables a second against the film's 5.06, which
        // the engine reported as 371% off. It was rolled twice more. Neither
        // roll came back perfect, so both were deleted and the 20.5-second
        // ruin was kept and shipped, in a 49-second film. One bad take in
        // eleven took the reading-speed spread from 14% to 43% on its own.
        if (again?.ok || worseOf(verdict, again) === verdict) {
          await rename(next, raw);
          verdict = again;
        } else {
          await unlink(next).catch(() => undefined);
        }
      }
      if (verdict && !verdict.ok) stillWrong.push(`line ${i + 1}: ${verdict.note}`);
    } else {
      reused++;
    }
    said.push({ say: line.say, at: line.at, raw, length: await duration(raw), verdict });
  }

  // ── 3b. A lesson re-cuts its picture to the voice ──────────────────────
  //
  // This is the one point in the pass where every take has been measured and
  // nothing has been committed to, so it is where a lesson gets to change its
  // own clock: each card is given the seconds its line actually needs and the
  // whole film is drawn again. Costs a second render, and buys a lesson where
  // no line is ever sped up to fit a card — which was the thing that made the
  // voice sound rushed, and the thing a viewer notices first.
  //
  // Only a lesson, and only when its narration is still one line per card: a
  // film of shots has nothing on screen that a card boundary belongs to, and
  // there the older way round (slide it, then tighten it) is right.
  let recutPage = "";
  let recutPlan: Plan | undefined;
  if (job.draw && job.lesson && said.length === job.lesson.plan.beats.length) {
    stop();
    const recut = await job.draw(said.map((one) => one.length));
    if (recut) {
      video = recut.file;
      seconds = recut.plan.seconds;
      recutPage = recut.page;
      recutPlan = recut.plan;
      // Each line now starts at its own card, on the new clock. Nothing below
      // has to move it: placement finds the room already there.
      for (const [i, one] of said.entries()) {
        one.at = Number((recut.plan.beats[i].at + leadFor(recut.plan.beats[i].kind)).toFixed(2));
      }
    }
  }

  // ── 3c. Where each one goes ────────────────────────────────────────────
  /**
   * Seconds the narration may borrow from the end of the film, and how many
   * of them are still unspent.
   *
   * A line that will not fit the gap to the next one used to have exactly two
   * ways out: start a little earlier, then be played fast. On a measured
   * three-minute lesson that meant 27 of 29 lines at their own natural speed
   * and two at 13.6% over it — and the ear picks out the two, not the 27.
   *
   * So there is a third way out, taken before tempo: let the line have its
   * seconds and start every line after it that much later. The cost is that
   * the voice sits further behind the picture — which for a lesson is the
   * harmless direction, since the board it is talking about has already been
   * drawn and is still on screen — and it is bounded by what the film was
   * never going to use anyway.
   *
   * That last figure is why the takes are all measured first. The spare
   * seconds are whatever the closing line leaves between its own end and the
   * end of the film, and the closing line is the one thing a forward pass
   * cannot know in time: guessed high, the budget shrinks to nothing and the
   * lines that needed it are played fast anyway; guessed low, the drift eats
   * the sign-off's room and *that* gets played fast instead. Measured, there
   * is no guess — on the lesson above it comes to 6.7 seconds, which covers
   * both of the two lines with room to spare.
   */
  const closing = said[said.length - 1];
  let drift = job.pinned
    ? 0
    : Math.min(
        DRIFT,
        Math.max(0, seconds - (closing ? closing.at + closing.length : seconds) - GAP),
      );
  let drifted = 0;
  for (const [i, line] of said.entries()) {
    stop();
    let file = line.raw;
    let length = line.length;
    const verdict = line.verdict;

    // Where it goes, and what fitting it costs: silence in front of it first,
    // then the film's own spare seconds, then tightening. The line before it
    // has already been placed, so its real end is known rather than assumed.
    //
    // The next line's beat moves by whatever the narration has borrowed so
    // far — but the *film's* end never moves, however much was borrowed, or
    // the last line would be placed past the end of the mix and cut off.
    const next = said[i + 1]?.at;
    const until = next === undefined ? seconds : next + drifted;
    const last = spoken[spoken.length - 1];
    const after = last ? last.at + last.seconds : 0;
    // The final line may move further back, because it has no beat to keep
    // and nothing behind it. See `LAST_PULL`.
    const isLast = i === said.length - 1;
    const pull = isLast ? LAST_PULL : MOST_PULL;
    // Seconds before speed: a take the film can make room for is never
    // played fast. See `drift` and `placeWithSlack`.
    //
    // Except the closing line, which gets none of the budget however short it
    // is of room. Borrowing means "and every line after this one starts
    // later", and there is no line after this one — so what it would actually
    // buy is seconds past the end of the film, where the mix is cut off and
    // the sign-off with it. Its own `LAST_PULL` is the room it has.
    // The beat this line is held to: the one it was written for, moved by
    // what earlier lines have already borrowed. Taken before this line's own
    // grant, which moves the lines *after* it and not this one.
    const beat = line.at + drifted;
    const plan = placeWithSlack(beat, length, until, after, pull, isLast ? 0 : drift);
    if (plan.granted > 0) {
      const spared = placement(beat, length, until, after, pull).tempo;
      drift -= plan.granted;
      drifted += plan.granted;
      log(
        `  line ${i + 1}: +${plan.granted.toFixed(1)}s of the film's own slack, ` +
          `rather than playing it ${((spared - 1) * 100).toFixed(0)}% fast`,
      );
    }
    const at = plan.at;

    if (plan.tempo > 1) {
      const fitted = path.join(work, `line-${i}-fit.wav`);
      await ffmpeg(
        ["-i", line.raw, "-filter:a", `atempo=${plan.tempo.toFixed(4)}`, "-ar", "48000", fitted],
        `fit line ${i + 1}`,
        signal,
      );
      file = fitted;
      length = await duration(fitted);
    }

    const notes: string[] = [];
    if (verdict && !verdict.ok) notes.push(verdict.note);
    if (length > plan.room + 0.05) {
      // Started as early as it could and tightened as far as it may, and it
      // still runs into the line after it. Nothing here can fix that — the
      // line is too many words for the beat it was written for, and only a
      // person can write a shorter one — so it is named rather than mixed in
      // quietly over its neighbour.
      const over = length - plan.room;
      notes.push(`${over.toFixed(1)}s too long for its beat — it speaks over the next line`);
      tooLong.push(`line ${i + 1}: ${over.toFixed(1)}s over`);
    }
    const note = notes.join(" · ");

    spoken.push({
      at,
      file,
      seconds: length,
      say: line.say,
      note: note || undefined,
      // Where the take lives, relative to the explainers folder — which is
      // already served, so the page can play it without a new route.
      take: path.relative(EXPLAINER_DIR, line.raw),
    });
    log(
      `  ${at.toFixed(1)}s · ${length.toFixed(1)}s · ${line.say.slice(0, 40)}` +
        (at < beat - 0.01 ? ` · ${(beat - at).toFixed(1)}s early, for room` : "") +
        (note ? ` · ${note}` : ""),
    );
  }
  if (reused) log(`  ${spokenNow} spoken, ${reused} kept from before`);
  if (rolledAgain) log(`  ${rolledAgain} said again after the engine marked them wrong`);
  if (drifted > 0) {
    log(
      `  the narration runs ${drifted.toFixed(1)}s behind the picture by the end — ` +
        `the film's own spare seconds, spent so no take had to be played fast`,
    );
  }
  if (stillWrong.length) {
    // Said plainly rather than buried: these are the lines to listen to, and
    // the page marks them so they can be re-taken one at a time.
    log(`  ${stillWrong.length} line(s) the engine is still unhappy with:`);
    for (const one of stillWrong) log(`    ${one}`);
  }
  if (tooLong.length) {
    // The one fault this pass cannot mend: too many words for the beat.
    log(`  ${tooLong.length} line(s) longer than the beat they were written for:`);
    for (const one of tooLong) log(`    ${one}`);
    log(`  shorten those lines and re-take them, or give the film more seconds`);
  }

  // ── 4. One voice track, each line at its own second ────────────────────
  stop();
  const voiceFile = path.join(work, "voice.wav");
  const inputs = spoken.flatMap((s) => ["-i", s.file]);
  const graph =
    spoken
      .map((s, i) => `[${i}:a]adelay=${Math.round(s.at * 1000)}:all=1[v${i}]`)
      .join(";") +
    `;${spoken.map((_, i) => `[v${i}]`).join("")}amix=inputs=${spoken.length}:normalize=0:dropout_transition=0[mix];` +
    // Padded *to* a length rather than padded and then trimmed: `apad` on its
    // own never ends, and a trim downstream discards the surplus without
    // telling it to stop. `-t` on the output is the second belt.
    `[mix]apad=whole_dur=${seconds.toFixed(2)},aresample=48000[out]`;
  await ffmpeg(
    [
      ...inputs,
      "-filter_complex", graph,
      "-map", "[out]",
      "-t", seconds.toFixed(2),
      "-ac", "2", "-ar", "48000",
      voiceFile,
    ],
    "voice track",
    signal,
    4 * 60_000,
  );

  // ── 5. The words, one at a time, as they are said ──────────────────────
  //
  // The narration is already cut into lines with a start and a measured
  // length, which is everything the caption timer needs: each line's words
  // are spread across the seconds that line actually takes, so the highlight
  // moves with the voice rather than on a guess.
  stop();
  let assFile = "";
  if (request.captions !== false) {
    const size = await probeSize(video);
    if (size.w !== FRAME_W || size.h !== FRAME_H) {
      log(`  no captions: they are drawn for ${FRAME_W}×${FRAME_H} and this is ${size.w}×${size.h}`);
    } else {
      const cues: Cue[] = [];
      for (const line of spoken) {
        cues.push(...timeChunks(piecesFor(line.say, undefined), line.at, line.seconds));
      }
      assFile = path.join(work, "captions.ass");
      await writeFile(
        assFile,
        toAss(cues, {
          style: "pop",
          // Bottom, and not a choice: the band run.ts claims and the stage
          // lesson/page.ts ends are both at the bottom, so the captions
          // cannot move without them. The explainer used to burn 316 px
          // lower still, on the grounds that its picture has text all over
          // the frame and the words should get out of the way — and they got
          // out of the way straight into TikTok's caption and buttons.
          position: "bottom",
          uppercase: false,
          colours: request.colours,
        }),
      );
      log(`  ${cues.length} caption cues, one word at a time`);
    }
  }

  // ── 6. Lay it over the video's own sound ───────────────────────────────
  stop();
  // Fourteen decibels is right for a music bed, which is what most films
  // have under them. A lesson's bed is its own sound effects — a tick, a
  // chime on the answer — and ducking those fourteen under a sentence is
  // ducking them out of existence. The compressor still pulls them down
  // while a line plays; this is only how far under they sit the rest of the
  // time. See lesson/sound.ts.
  const under = request.under ?? (job.lesson ? 6 : 14);
  const voiceLoud = await loudnessOf(voiceFile);
  const bedGain = Math.min(0, duckDepth(voiceLoud) - under);
  const outName = `${made.id}-${language.toLowerCase().slice(0, 2)}.mp4`;
  const outFile = path.join(EXPLAINER_DIR, outName);
  log(`Laying the voice over it — the video's own sound ${under} dB under while it speaks`);
  const audioChain =
    `[1:a]asplit=2[voice][key];` +
    `[0:a]volume=${bedGain.toFixed(2)}dB[bed];` +
    `[bed][key]sidechaincompress=` +
    `threshold=${DUCK.threshold}:ratio=${DUCK.ratio}:attack=${DUCK.attack}:release=${DUCK.release}[ducked];` +
    `[voice][ducked]amix=inputs=2:normalize=0:duration=first[aout]`;
  // Without captions the picture is copied untouched, which is the whole
  // point of this pass. Burning words on means drawing them, so that version
  // is re-encoded — at crf 18, which is visually the same film.
  const video_ = assFile
    ? [
        "-filter_complex",
        `[0:v]ass=filename=${filterPath(assFile)}:fontsdir=${filterPath(FONT_DIR)}[vout];${audioChain}`,
        "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
      ]
    : ["-filter_complex", audioChain, "-map", "0:v", "-map", "[aout]", "-c:v", "copy"];
  await ffmpeg(
    [
      "-i", video,
      "-i", voiceFile,
      ...video_,
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
      "-movflags", "+faststart",
      "-shortest",
      outFile,
    ],
    "voiceover",
    signal,
  );

  let page = made.page;
  if (recutPage) {
    page = `${made.id}-${language.toLowerCase().slice(0, 2)}.html`;
    await copyFile(recutPage, path.join(EXPLAINER_DIR, page)).catch(() => {
      page = made.page;
    });
  }

  const { size } = await stat(outFile);
  const result: ExplainerResult = {
    ...made,
    page,
    id: `${made.id}-${language.toLowerCase().slice(0, 2)}`,
    source: made.id,
    title: `${made.title} — ${language}`,
    file: outName,
    bytes: size,
    seconds: await duration(outFile),
    created: Date.now(),
  };
  await writeFile(
    path.join(EXPLAINER_DIR, `${result.id}.json`),
    JSON.stringify(
      {
        ...result,
        request: made.request,
        ...(recutPlan ? { plan: recutPlan } : {}),
        // The voice that said it, and the take for every line: enough to
        // play a line back, and enough to speak it again the same way.
        voice: voiceSettings,
        narration: spoken.map((line) => ({
          at: line.at,
          say: line.say,
          take: line.take,
          seconds: Number(line.seconds.toFixed(2)),
          ...(line.note ? { note: line.note } : {}),
        })),
      },
      null,
      2,
    ),
  );
  log(`Done: ${outName}`);
  return result;
}
