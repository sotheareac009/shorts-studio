/**
 * The voice for a lesson, written one beat at a time.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * Everywhere else in this app the narration is written against a beat sheet
 * the model left in its own page, and the model then decides both the words
 * and when they are said. That is the only thing possible when a skill wrote
 * the film: nothing here knows what is on screen at 48 seconds.
 *
 * A lesson is not like that. Every beat, its exact window and its exact
 * content are known before a frame is drawn — and handing all of that to a
 * free-form writer anyway produced exactly the failure you would predict. On
 * a real 97-second lesson the film had fifteen cards and the narration came
 * back as ten lines at 9, 17, 25, 33, 41, 50, 62, 71 and 87 seconds: round
 * numbers, invented rather than read off the sheet. By 50 seconds the screen
 * was showing step 2's example and the voice was asking step 3's question.
 * The two never met again.
 *
 * So the model is not asked when to speak. It is asked what to say about
 * *this* card, and the clock stays here: one line per beat, anchored to the
 * beat it belongs to. A lesson cannot drift out of sync, because there is
 * nothing in it that is free to drift.
 *
 * ── The budget ─────────────────────────────────────────────────────────
 *
 * Each line gets a character count worked out from its beat's length and the
 * language's reading rate, so a line fits in its own beat and leaves silence
 * at the end of it. The quiz beat gets much less than the others on purpose:
 * it is a hold, the viewer is reading the question and choosing, and a voice
 * still talking over that is the one thing that turns a lesson back into a
 * lecture.
 */

import { z } from "zod";
import { askJson } from "../../llm.ts";
import { paceValue } from "../pace.ts";
import { BREATH, floorFor, LEAD, leadFor, QUIET, REVEAL, tailFor, type Beat, type Plan } from "./plan.ts";
import type { Lesson } from "./write.ts";

/**
 * Characters a second, measured on this engine's own takes.
 *
 * voice.ts reads Khmer at 15 and that is a shade optimistic: timed against
 * the silence detector on a finished lesson, a 68-character line took 4.74
 * seconds and a 58-character one took 4.12 — 14.3 and 14.1. The difference
 * sounds like nothing and is not: at 15 the budget hands out half a second
 * more speech than the card can hold, and half a second is the whole gap
 * between one card and the next.
 */
const RATE: Record<string, number> = { Khmer: 14, English: 13.5, Thai: 14, Vietnamese: 13.5 };

/**
 * Characters a second at the pace that was asked for.
 *
 * This is the one place the pace dial belongs, and getting it wrong is what
 * made a brisker lesson sound worse instead of fuller. A voice set to 1.25×
 * says a quarter more in the same second — so at the same asked-for length it
 * should be given a quarter more script, not the same script read faster or,
 * as it was, a *shorter* one.
 *
 * It compounds with the cards: `stepsFor` already turns a brisker pace into
 * more steps, each of them shorter, and this keeps each of those shorter
 * cards holding as many words as a slower long one. More cards, same words
 * per card, same total length, more lesson — which is what asking for a
 * brisker pace is for.
 */
const rateFor = (language: string, pace?: string | number): number =>
  (RATE[language] ?? 14) * paceValue(pace);


/** The words start just after the card does, not with it. */
export { LEAD, leadFor, REVEAL };

/**
 * The silence a question keeps, after it has been read out.
 *
 * Under two seconds nobody has chosen anything — the question is read, the
 * answer arrives, and the one thing this style is for has not happened. It
 * is what the question card is *for*, so it is subtracted before a single
 * character of the question is budgeted, not left over afterwards.
 */
export { QUIET };

/**
 * The gap at the end of every other card.
 *
 * Measured, not guessed: on a lesson made at 1.25× the voice ran for 13.5
 * unbroken seconds across three cards — one sentence ending exactly where
 * the next began, three times, with nothing in between. A listener cannot
 * tell where one idea stops. Four of that film's twenty stretches of speech
 * ran past their own card.
 */
export { BREATH };

/**
 * The longest line this beat can hold, in characters.
 *
 * The pace dial moves this as well as the timeline. Slowing a lesson down by
 * giving its steps more seconds and then filling those seconds with more
 * words is not slowing it down at all, so the share of a card the voice may
 * use shrinks with the dial: at 0.7 it says about a tenth less on a card that
 * is on screen a good deal longer, and the difference is silence.
 */
export function budgetFor(beat: Beat, language: string, pace?: string | number): number {
  // The card, less the quiet at each end, is the speaking time; the rate is
  // how much speech fits in a second. That is the whole of it — there is no
  // separate share per kind of card, because the share *is* the quiet: a
  // question keeps its thinking silence and everything else keeps its gap,
  // and what is left over is what there is to say.
  const tail = tailFor(beat.kind);
  // Rounded down, not to nearest: rounding up gives back a character or two
  // of the quiet, and the point of the quiet is that nothing borrows from it.
  // The 12 is a guard against a nonsense card, not a real floor: every kind
  // of card has a floor of its own in `SHAPE`, in seconds of speech, and at
  // that floor this arithmetic already comes out at the characters those
  // seconds are worth.
  return Math.max(12, Math.floor((beat.length - leadFor(beat.kind) - tail) * rateFor(language, pace)));
}

/** What is on screen during a beat, said in one line for the writer to read. */
function onScreen(lesson: Lesson, beat: Beat): string {
  const step = beat.step >= 0 ? lesson.steps[beat.step] : null;
  switch (beat.kind) {
    case "open":
      return `The title card: "${lesson.title}", and under it "${lesson.promise}".`;
    case "explain":
      return `Headline "${step!.explain.head}". On the board: ${boardLine(step!.explain.board)}`;
    case "example":
      return `Headline "${step!.example.head}". On the board: ${boardLine(step!.example.board)}`;
    case "quiz":
      return (
        `The question "${step!.quiz.ask}" with the options ` +
        step!.quiz.options.map((o, i) => `${"ABC"[i]}. ${o}`).join("  ") +
        `, and a countdown running.`
      );
    case "answer":
      return (
        `${"ABC"[step!.quiz.correct]}, "${step!.quiz.options[step!.quiz.correct]}", turns green. ` +
        `Headline "${step!.answer.head}". Underneath: "${step!.answer.why}"`
      );
    case "recap":
      return `The recap, ticked off: ${lesson.recap.join(" / ")}`;
    case "close":
      return `The end card: "${lesson.close}"`;
  }
}

function boardLine(board: Lesson["steps"][number]["explain"]["board"]): string {
  switch (board.kind) {
    case "points":
      return board.points.join(" / ");
    case "compare":
      return `${board.left.name} (${board.left.items.join(", ")}) beside ${board.right.name} (${board.right.items.join(", ")})`;
    case "flow":
      return board.nodes.map((n) => n.name + (n.note ? ` — ${n.note}` : "")).join(" → ");
    case "tiles":
      return `${board.label ? `${board.label}: ` : ""}${board.tiles.join(" ")}${board.note ? ` — ${board.note}` : ""}`;
    case "rows":
      return board.rows.map((r) => `${r[0]} = ${r[1]}`).join("; ");
  }
}

/** What the voice is doing on each kind of beat, told to the writer once. */
const JOBS: Record<Beat["kind"], string> = {
  open: "Name the lesson and say what they will be able to do. One sentence, no welcome.",
  explain:
    "Say the headline as a whole spoken sentence first — not the words on the " +
    "card repeated, but the same thing said properly, the way a teacher says " +
    "it out loud, so somebody listening without looking still gets it. Then " +
    "teach it. Do not read the board out item by item: the viewer can read. " +
    "Say the thing the board is evidence for.",
  example:
    "Walk through this one concrete case, using the names and numbers that " +
    "are on the card. Never explain the idea again — it was explained on the " +
    "card before — and never bring in notation the lesson has not taught yet. " +
    "A learner three cards into their first lesson does not know what .10 or " +
    "port 80 means, and a sentence containing both teaches neither.",
  quiz:
    "**Ask the question out loud, in full.** Say the whole question as a " +
    "sentence, then say each option — \"A, ...; or B, ...\" — and stop. " +
    "Somebody listening with the phone in their pocket must be able to answer " +
    "without looking at it, so a line like \"which one is it?\" is useless: " +
    "it names neither the question nor the choices. No hint, no \"the answer " +
    "is coming\", and never a word about which one is right. The silence " +
    "after the options is the thinking time and it is the point.",
  answer:
    "Say the whole answer as a sentence — the letter *and* what it says, not " +
    "the letter alone — then why that one is right. Never explain " +
    "the wrong option instead: \"B, because a lone laptop has nobody to share " +
    "with\" sounds like B is the lone laptop, and a learner hearing it has to " +
    "stop and work out which one you meant.",
  recap: "The two or three things to leave with, each as a whole sentence.",
  close: "The sign-off, in one short line.",
};

export interface NarrationLine {
  at: number;
  say: string;
}

/**
 * Whether a saved narration still belongs to this film's cards.
 *
 * Changing a caption colour should not cost a fresh script and two minutes of
 * the voice model, so a narration already on disk is reused — but the one
 * saved beside the broken lesson was ten free-form lines against fifteen
 * cards, and reusing *that* would make the fix invisible. A lesson's saved
 * narration is only its own if there is a line for every card and each line
 * starts inside the card it was written for; anything else is from before
 * and gets written again.
 */
/**
 * The timeline again, with every card as long as the voice that goes on it.
 *
 * The engine's older films are drawn first and spoken second, so a line that
 * came out longer than its beat had two ways to fit: start a little early, or
 * be played up to 20% fast. For a film of shots that is the right trade —
 * there is nothing on screen that a tenth of a second belongs to. For a
 * lesson it is the wrong one, and it is the thing that makes a lesson sound
 * rushed: the viewer is being taught, the card is a thing they are reading,
 * and the voice is the only part of it that got shortened.
 *
 * So for a lesson the order is the other way round. The takes are made and
 * measured first; this turns them back into the clock, giving every card
 * exactly the seconds its own line needs, plus the lead-in before it and the
 * gap behind it — and then the page is drawn again to that clock. A card
 * whose line ran long simply stays on screen longer, which is what a teacher
 * does, and nothing anywhere is ever played fast.
 *
 * Pure arithmetic, so it can be checked without an engine: see
 * narration.test.ts.
 *
 * @param takes Seconds each line actually came out at, one per card, in order.
 */
export function fitToVoice(plan: Plan, takes: number[], pace?: string | number): Plan {
  if (takes.length !== plan.beats.length) {
    throw new Error(`${takes.length} takes for ${plan.beats.length} cards`);
  }
  const tenths = (n: number) => Math.round(n * 10) / 10;
  let at = 0;
  const beats = plan.beats.map((beat, i) => {
    // The card holds for: quiet before the voice starts, the voice, and the
    // gap after it. A question keeps its longer hold, because the silence
    // there is the thinking time and not a gap. A card never goes below the
    // length it would have been planned at, so a one-word line does not
    // flash past.
    const tail = tailFor(beat.kind);
    const length = tenths(Math.max(floorFor(beat.kind, pace), leadFor(beat.kind) + takes[i] + tail));
    const placed: Beat = { ...beat, at: tenths(at), length };
    at = placed.at + length;
    return placed;
  });
  return { ...plan, beats, seconds: tenths(at) };
}

/** Whether re-cutting the picture would actually move anything. */
export function worthRecutting(plan: Plan, recut: Plan): boolean {
  if (Math.abs(recut.seconds - plan.seconds) > 0.1) return true;
  return plan.beats.some((beat, i) => Math.abs(beat.at - recut.beats[i].at) > 0.1);
}

export function matchesPlan(lines: { at: number }[], plan: Plan): boolean {
  if (lines.length !== plan.beats.length) return false;
  return plan.beats.every((beat, i) => {
    const at = lines[i].at;
    return at >= beat.at - 0.05 && at < beat.at + beat.length;
  });
}

/**
 * One line per beat, in the beat's own window.
 *
 * The returned `at` values are this module's, never the model's: the model
 * supplies words in an order, and the order is the beats.
 */
export async function lessonNarration(
  lesson: Lesson,
  plan: Plan,
  language: string,
  log: (line: string) => void = () => {},
  callToAction?: string,
  pace?: string | number,
): Promise<NarrationLine[]> {
  const beats = plan.beats;
  const schema = z.object({ lines: z.array(z.string().min(1)).length(beats.length) });

  /**
   * What reading this card's question out loud costs, in characters.
   *
   * A question card is the one card whose line is not free writing: it has to
   * contain the question and the options, or a listener cannot answer. So the
   * budget is never allowed below what those words are, however the card was
   * planned — better a question card that holds a second longer than a line
   * that asks nothing, which is what "which one is it?" was.
   */
  const toRead = (beat: Beat): number => {
    if (beat.kind !== "quiz") return 0;
    const quiz = lesson.steps[beat.step]?.quiz;
    if (!quiz) return 0;
    // Five characters an option for the "A, " and the joining words.
    return quiz.ask.length + quiz.options.reduce((n, one) => n + one.length + 5, 0);
  };

  const sheet = beats.map((beat, i) => {
    // Nine tenths of what the card can hold. Asked for the whole of it, the
    // answer comes back a little over about half the time — and a little over
    // is exactly the gap between two cards. Asked for nine tenths, a little
    // over still fits.
    const budget = Math.max(
      Math.round(budgetFor(beat, language, pace) * 0.9),
      toRead(beat),
    );
    const who = beat.step >= 0 ? `step ${beat.step + 1} — ${beat.kind}` : beat.kind;
    return [
      `${i + 1}. [${beat.at.toFixed(1)}s–${(beat.at + beat.length).toFixed(1)}s, ${who}]`,
      `   On screen: ${onScreen(lesson, beat)}`,
      `   Your job: ${JOBS[beat.kind]}`,
      `   At most ${budget} characters.`,
    ].join("\n");
  });

  const prompt = [
    `Write the ${language} voiceover for a lesson video that is already drawn.`,
    `Every card is finished: what is on each one, and the order they come in,`,
    `cannot change. Only how long each card holds can, and it holds for exactly`,
    `as long as your line for it takes to say.`,
    ``,
    `The video is ${beats.length} cards, one after another. Write **one line for each`,
    `card, in order** — ${beats.length} lines, no more and no fewer. Line 3 is spoken`,
    `while card 3 is on screen, so line 3 can only be about card 3.`,
    ``,
    `The lesson: "${lesson.title}"`,
    ``,
    `## The cards`,
    ``,
    ...sheet,
    ``,
    `## Rules`,
    ``,
    `- Every line is in ${language}, except technical names, which stay as they are`,
    `  written in the industry: IP, TCP, DNS, HTTPS, router, packet, port, API.`,
    `- **Stay inside the character limit on each card.** Nothing is ever played`,
    `  fast here — a line that runs long holds its card open until it finishes,`,
    `  and every card that does that makes the lesson longer than the length it`,
    `  was asked for. ${beats.length} lines a few characters over is half a`,
    `  minute of video nobody asked for.`,
    `- Never describe the screen. Not "here we see", not "on the left", not "this`,
    `  diagram shows". The viewer is looking at it. Teach the thing instead.`,
    `- Never say anything a later card will say. Each line earns its own card.`,
    `- Plain spoken words, the way a teacher talks out loud. No markdown, no`,
    `  brackets, no numbering, no emoji, no exclamation marks.`,
    callToAction?.trim()
      ? `- The last line is this, as close to word for word as the language allows: "${callToAction.trim()}"`
      : "",
    ``,
    `Return ONLY JSON: {"lines":["line for card 1","line for card 2", …]}`,
    `with exactly ${beats.length} strings.`,
  ]
    .filter(Boolean)
    .join("\n");

  log(`Writing ${beats.length} lines of ${language}, one for each card…`);
  const { lines } = await askJson(prompt, schema, { timeoutMs: 10 * 60_000 });

  const over = lines.filter((say, i) => say.length > budgetFor(beats[i], language, pace) * 1.25).length;
  if (over) {
    log(
      `  ${over} line(s) came back long for their card — those cards will hold ` +
        `longer rather than be read fast, so the lesson runs over its length`,
    );
  }
  return lines.map((say, i) => ({
    at: Math.round((beats[i].at + leadFor(beats[i].kind)) * 10) / 10,
    say: say.trim(),
  }));
}
