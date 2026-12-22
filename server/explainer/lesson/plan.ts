/**
 * When each beat is on screen.
 *
 * The length of a lesson is decided here and nowhere else, which is the whole
 * reason this style exists beside the one the skill makes. A film written by
 * a model is whatever length the model felt like: ask for three minutes and a
 * real run came back with eighty seconds, and the only way to find out was to
 * render it. Here the video is as long as it was asked for, exactly, because
 * the seconds are divided up before a single frame is drawn.
 *
 * Every beat gets a floor and a share. The floors are what the beat cannot be
 * shorter than and still do its job — four seconds of quiz is the shortest
 * time in which anyone has actually chosen an answer — and the seconds left
 * over are split by weight. A longer video is therefore the same lesson with
 * more room in it, not a lesson with more crammed in.
 */

import { ceilingFor } from "../length.ts";
import { paceValue } from "../pace.ts";
import type { Lesson } from "./write.ts";

export type BeatKind = "open" | "explain" | "example" | "quiz" | "answer" | "recap" | "close";

export interface Beat {
  kind: BeatKind;
  /** Which step this belongs to, counting from zero; -1 for the ones outside the steps. */
  step: number;
  at: number;
  length: number;
}

export interface Plan {
  /** The length of the finished video, to the frame. */
  seconds: number;
  beats: Beat[];
  steps: number;
}

/** The shortest a card of this kind is ever drawn for. */
/**
 * The shortest a card of this kind is ever drawn for, at this pace.
 *
 * Its speech, slowed or quickened by the dial, with the quiet either side —
 * which is the whole of what a card is.
 */
export const floorFor = (kind: BeatKind, pace?: string | number): number =>
  // Up to the tenth, never down: rounding down takes the hundredths out of
  // the quiet at the end, which is the one place they are not spare.
  Math.ceil((leadFor(kind) + SHAPE[kind].say / paceValue(pace) + tailFor(kind)) * 10) / 10;

/** The floor and the share for every kind of beat, at a normal pace. */
/**
 * The quiet before a card's voice starts, and after it stops.
 *
 * They live here because they are properties of the clock rather than of the
 * script, and every length in this file is built out of them. narration.ts
 * re-exports them, since that is where they are reasoned about.
 *
 * `LEAD` and `BREATH` are two halves of one number: the silence between the
 * last word of one card and the first word of the next is `BREATH + LEAD`,
 * and that total is what a listener hears as the lesson's rhythm. It is
 * 0.4s, measured off a voiceover whose steadiness was the thing to copy —
 * see the note on BREATH. The split is uneven on purpose: the cut falls
 * early in the gap, so the picture changes and the voice follows it.
 */
export const LEAD = 0.25;

/**
 * When the current card is drawn as settled, and the reveal is over.
 *
 * The answer card resolves on its own clock — page.ts starts turning the
 * right option green at 0.95s and is done half a second later — and that is
 * the one moment in the lesson the eye is being pulled somewhere. So the
 * voice waits for it: the card appears, the answer lights up with a sound on
 * it, and *then* it is explained. Starting the line at 0.35 like every other
 * card means the explanation is already underway while the viewer is still
 * finding out which one was right, and the sound lands under the voice,
 * where the ducking takes it.
 */
export const REVEAL = 1.5;
export const QUIET = 2;

/**
 * The quiet a card keeps at its end, before the cut.
 *
 * This was 0.9, and 0.9 was wrong. The reasoning behind it was sound — a
 * lesson at 1.25x once ran 13.5 unbroken seconds across three cards, one
 * sentence ending exactly where the next began — but the cure was three
 * times the disease. With `LEAD` it put 1.25s between every pair of lines,
 * against the ~0.3s the engine already breathes *inside* a line, and two gap
 * lengths in one film is what a listener hears as unsteady.
 *
 * The number comes off the reference voiceover, measured with
 * explainer/measure.ts: 67 silences, median 0.40s, spread 0.11s, longest
 * 0.76s, the voice talking 86% of the film. Ours, on the same measure,
 * read median 0.47s but spread 0.55s and longest 1.89s — bimodal, exactly
 * as a 0.3s breath mixed with a 1.25s gap must be. So `BREATH + LEAD` is
 * now 0.4s, which is both the reference's median and near enough to the
 * engine's own in-line breath that the two cannot be told apart.
 *
 * `QUIET` and `REVEAL` stay long, and are the only two long gaps left: they
 * are the style's two deliberate silences, one for thinking and one for the
 * answer landing. A steady film is not a film with no pauses — it is a film
 * whose pauses all mean something.
 */
export const BREATH = 0.15;

/** The quiet before this kind of card's voice starts. */
export const leadFor = (kind: BeatKind): number => (kind === "answer" ? REVEAL : LEAD);

/** The quiet a card of this kind keeps at its end. */
export const tailFor = (kind: BeatKind): number => (kind === "quiz" ? QUIET : BREATH);

/**
 * The least each kind of card is, as seconds of *speech* at a natural pace,
 * and its share of whatever is left over.
 *
 * Seconds of speech rather than seconds of card, because that is the thing
 * that does not change when the pace does. A question takes the same words to
 * read out whatever speed they are read at; at 0.7x those words simply take
 * longer, so the card has to be longer, and `floorFor` works that out. Stated
 * as a card length instead, a slow lesson would plan a six-second question
 * card, fit four seconds of speech in it, and have nothing left to think in.
 *
 * Multiply by the rate in narration.ts to read them as characters: at Khmer's
 * 14 a second, a question card is never given less than about 58 characters,
 * which is a question and two options.
 */
const SHAPE: Record<BeatKind, { say: number; weight: number }> = {
  // The title card. Long enough to say the promise, and no longer: nobody
  // came to watch a title.
  open: { say: 1.8, weight: 4 },
  // The longest beat, because it is the one carrying the idea.
  explain: { say: 3.8, weight: 10 },
  example: { say: 3.4, weight: 8 },
  // The question, read out in full — the words of it and the options — and
  // then the hold. Both, or the viewer who is listening rather than looking
  // has been asked nothing.
  quiz: { say: 4.2, weight: 9 },
  answer: { say: 3.2, weight: 7 },
  recap: { say: 3.2, weight: 6 },
  close: { say: 1.6, weight: 3 },
};

/**
 * Roughly how long one step should be, before the seconds are divided.
 *
 * Thirty seconds at the natural pace, and the dial scales it: slower means
 * longer steps, which means fewer of them in the same minutes and more room
 * inside each. A step is never allowed past the ends of that range, because
 * a lesson of two enormous steps and a lesson of nine tiny ones are both
 * worse than the one in between.
 */
const IDEAL = 30;

/** What sits outside the steps: the title card, the recap and the sign-off. */
const AROUND = floorFor("open") + floorFor("recap") + floorFor("close");

/**
 * How many steps a lesson of this length has room for.
 *
 * Six is the ceiling and two is the floor, and both are about the learner
 * rather than the arithmetic: nobody remembers seven things from one video,
 * and one thing is not a lesson.
 */
/**
 * The shortest a lesson of this many steps can honestly be.
 *
 * Every beat has a floor in seconds of speech, and a step is four beats, so a
 * lesson cannot be squeezed under the sum of them however few seconds are
 * asked for. Worth knowing because the asking is silent about it: 30 seconds
 * was asked for and a 51.5-second film came back, 72% over, with nothing in
 * the log to say why. `stepsFor` will not go below two steps — one thing is
 * not a lesson — and two steps plus the title, the recap and the sign-off
 * come to the better part of a minute.
 */
export const shortestFor = (steps: number, pace?: string | number): number =>
  Math.round(
    (AROUND +
      steps *
        (floorFor("explain", pace) +
          floorFor("example", pace) +
          floorFor("quiz", pace) +
          floorFor("answer", pace))) *
      10,
  ) / 10;

export function stepsFor(seconds: number, pace?: string | number): number {
  const target = targetFor(seconds);
  const ideal = IDEAL / paceValue(pace);
  return Math.max(2, Math.min(6, Math.round((target - AROUND) / ideal)));
}

/**
 * The length to aim for.
 *
 * Not the number that was asked for: a little above it. The narration is laid
 * over this film afterwards and it needs about a second of silence between
 * one line and the next — a lesson cut to the exact number came back with
 * 0.42 seconds between its lines and lurched. `HEADROOM` is the fifth that
 * buys that silence; this takes a little under half of it, which is enough
 * room to breathe without the video feeling padded.
 */
export function targetFor(seconds: number): number {
  return Math.min(ceilingFor(seconds), Math.round(seconds * 1.08));
}

/**
 * The timeline.
 *
 * `want` is what was asked for; what comes back is as close to it as the
 * floors allow, and the floors only win when a very short video has been
 * asked to hold a lot of steps.
 */
export function planLesson(lesson: Lesson, want: number, pace?: string | number): Plan {
  const steps = lesson.steps.length;
  const kinds: { kind: BeatKind; step: number }[] = [{ kind: "open", step: -1 }];
  for (let i = 0; i < steps; i++) {
    kinds.push(
      { kind: "explain", step: i },
      { kind: "example", step: i },
      { kind: "quiz", step: i },
      { kind: "answer", step: i },
    );
  }
  kinds.push({ kind: "recap", step: -1 }, { kind: "close", step: -1 });

  const floor = kinds.reduce((sum, b) => sum + floorFor(b.kind, pace), 0);
  const weight = kinds.reduce((sum, b) => sum + SHAPE[b.kind].weight, 0);
  const target = targetFor(want);
  // A film that cannot fit its own floors is as short as its floors — the
  // alternative is a quiz nobody can answer, which is worse than a video
  // that overran by four seconds.
  const spare = Math.max(0, target - floor);

  const beats: Beat[] = [];
  let at = 0;
  for (const { kind, step } of kinds) {
    const w = SHAPE[kind].weight;
    // Rounded to a tenth: the page positions everything from these numbers
    // and a beat boundary at 12.333333 is a boundary that lands mid-frame.
    const length = Math.round((floorFor(kind, pace) + (spare * w) / weight) * 10) / 10;
    beats.push({ kind, step, at: Math.round(at * 10) / 10, length });
    at = Math.round((at + length) * 10) / 10;
  }
  return { seconds: Math.round(at * 10) / 10, beats, steps };
}

/** `12.3` → `"0:12.3"`, which is how a beat sheet reads to a person. */
function clock(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

/** What a board shows, in one line, for the beat sheet. */
function boardLine(board: Lesson["steps"][number]["explain"]["board"]): string {
  switch (board.kind) {
    case "points":
      return board.points.join(" / ");
    case "compare":
      return `${board.left.name} (${board.left.items.join(", ")}) vs ${board.right.name} (${board.right.items.join(", ")})`;
    case "flow":
      return board.nodes.map((n) => n.name).join(" → ");
    case "tiles":
      return `${board.label ? `${board.label}: ` : ""}${board.tiles.join(" ")}${board.note ? ` — ${board.note}` : ""}`;
    case "rows":
      return board.rows.map((r) => `${r[0]} = ${r[1]}`).join("; ");
  }
}

/**
 * The beat sheet, with real times.
 *
 * This goes into the page as a comment and the narration writer reads it back
 * out — see `beatSheet` in voice.ts. Everywhere else in the app that sheet is
 * the model's own estimate of when things happen. Here the times are not
 * estimates: they are the numbers the frames were drawn from, so a line
 * written for 48.6 seconds is spoken over exactly the thing it describes.
 */
export function sheetFor(lesson: Lesson, plan: Plan, language: string): string {
  const out: string[] = [
    `BEAT SHEET — "${lesson.title}"`,
    `${plan.seconds.toFixed(1)} seconds, ${plan.steps} steps, four beats each.`,
    `Every word on screen is in ${language}.`,
    ``,
    `The quiz beats are a hold: the question is on screen and the viewer is`,
    `choosing. Say the question, then stop talking until the answer beat begins.`,
    ``,
  ];
  for (const beat of plan.beats) {
    const when = `${clock(beat.at)}–${clock(beat.at + beat.length)}`;
    const step = lesson.steps[beat.step];
    switch (beat.kind) {
      case "open":
        out.push(`${when}  TITLE — "${lesson.title}". Under it: "${lesson.promise}"`);
        break;
      case "explain":
        out.push(
          `${when}  STEP ${beat.step + 1} "${step.title}" — EXPLAIN. ` +
            `Headline: "${step.explain.head}". On the board: ${boardLine(step.explain.board)}`,
        );
        break;
      case "example":
        out.push(
          `${when}  STEP ${beat.step + 1} — EXAMPLE. ` +
            `Headline: "${step.example.head}". On the board: ${boardLine(step.example.board)}`,
        );
        break;
      case "quiz":
        out.push(
          `${when}  STEP ${beat.step + 1} — QUESTION (a hold, stay quiet after asking it). ` +
            `"${step.quiz.ask}" Options: ${step.quiz.options.map((o, i) => `${"ABC"[i]}. ${o}`).join("  ")}`,
        );
        break;
      case "answer":
        out.push(
          `${when}  STEP ${beat.step + 1} — ANSWER. ` +
            `${"ABC"[step.quiz.correct]} is right: "${step.quiz.options[step.quiz.correct]}". ` +
            `Headline: "${step.answer.head}". Why: "${step.answer.why}"`,
        );
        break;
      case "recap":
        out.push(`${when}  RECAP — ${lesson.recap.join(" / ")}`);
        break;
      case "close":
        out.push(`${when}  END CARD — "${lesson.close}"`);
        break;
    }
  }
  return out.join("\n");
}
