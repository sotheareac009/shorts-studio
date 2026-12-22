/**
 * The pace dial.
 *
 * Two things have to stay true at once. The dial is a number now, so it can
 * sit anywhere between slower and brisker — and every brief saved before it
 * was a number carries one of the three old words, so remaking one of those
 * has to produce the film it produced before.
 *
 * The third thing is the one the slider exists for: moving it has to actually
 * change something. A dial that reads prettily and makes the same video at
 * every position is worse than the three words it replaced.
 */
import assert from "node:assert/strict";
import { NATURAL, QUICKEST, SLOWEST, paceGiven, paceLabel, paceValue, paceWord } from "./pace.ts";
import { voicePace } from "./voice.ts";
import { budgetFor } from "./lesson/narration.ts";
import { QUIET, leadFor, planLesson, stepsFor } from "./lesson/plan.ts";
import type { Lesson, Step } from "./lesson/write.ts";

let failed = 0;
function check(what: string, run: () => void) {
  try {
    run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}

const step = (n: number): Step => ({
  title: `Step ${n}`,
  explain: { head: "What is true", board: { kind: "points", points: ["One"] } },
  example: { head: "In practice", board: { kind: "tiles", tiles: ["1", "2"] } },
  quiz: { ask: "Which?", options: ["This", "That"], correct: 1 },
  answer: { head: "That", why: "Because." },
});
const lessonOf = (steps: number): Lesson => ({
  title: "A lesson",
  words: { explain: "Explain", example: "Example", quiz: "Quiz", answer: "Answer", think: "Think", recap: "Recap" },
  promise: "You will be able to do a thing",
  steps: Array.from({ length: steps }, (_, i) => step(i + 1)),
  recap: ["One thing"],
  close: "Next time",
});

console.log("the pace dial");

check("the three old words still mean what they meant", () => {
  assert.equal(paceValue("slow"), 0.8);
  assert.equal(paceValue("normal"), NATURAL);
  assert.equal(paceValue("fast"), 1.2);
  // Nothing set at all is the style's own rhythm, not slow.
  assert.equal(paceValue(undefined), NATURAL);
  assert.equal(paceValue(""), NATURAL);
  assert.equal(paceValue("nonsense"), NATURAL);
});

check("the dial is held inside its own ends", () => {
  assert.equal(paceValue(5), QUICKEST);
  assert.equal(paceValue(0.1), SLOWEST);
  assert.equal(paceValue(Number.NaN), NATURAL);
});

check("a word is recovered from a number for the things that need one", () => {
  assert.equal(paceWord(0.7), "slow");
  assert.equal(paceWord(1), "normal");
  assert.equal(paceWord(1.3), "fast");
  // The middle of the dial is still "normal" either side of 1, so nudging it
  // does not swing the voice model between its three settings.
  assert.equal(paceWord(0.95), "normal");
  assert.equal(paceWord(1.05), "normal");
});

check("the voice model gets a setting it understands, or none", () => {
  assert.equal(voicePace(0.8), "slow");
  assert.equal(voicePace(1), "natural");
  assert.equal(voicePace(1.2), "fast");
  assert.equal(voicePace("slow"), "slow");
  assert.equal(voicePace(undefined), undefined);
});

check("moving the dial really changes the lesson", () => {
  const slow = stepsFor(180, SLOWEST);
  const brisk = stepsFor(180, QUICKEST);
  assert.ok(brisk > slow, `both ends gave ${slow} steps`);
});

check("a slower lesson says less per card, not more", () => {
  // The trap this guards: slowing down lengthens the cards, and words
  // measured off the card length alone would simply grow to fill them.
  const steps = 3;
  const slow = planLesson(lessonOf(steps), 150, SLOWEST);
  const brisk = planLesson(lessonOf(steps), 150, QUICKEST);
  const words = (plan: typeof slow, pace: number) =>
    plan.beats.reduce((n, b) => n + budgetFor(b, "Khmer", pace), 0);
  assert.ok(
    words(slow, SLOWEST) < words(brisk, QUICKEST),
    "the slow lesson was given at least as many words as the brisk one",
  );
});

check("every position of the slider still leaves the question its silence", () => {
  for (let dial = SLOWEST; dial <= QUICKEST + 1e-9; dial += 0.05) {
    for (const seconds of [45, 90, 180, 240]) {
      const plan = planLesson(lessonOf(stepsFor(seconds, dial)), seconds, dial);
      for (const beat of plan.beats) {
        if (beat.kind !== "quiz") continue;
        // Khmer's measured 14 characters a second, quickened or slowed by
        // the dial — a faster voice says the same budget in less time.
        const quiet = beat.length - leadFor(beat.kind) - budgetFor(beat, "Khmer", dial) / (14 * dial);
        assert.ok(
          quiet >= QUIET - 0.01,
          `at ${dial.toFixed(2)}× and ${seconds}s only ${quiet.toFixed(1)}s to think in`,
        );
      }
    }
  }
});

check("an unreadable value falls through instead of answering 'natural'", () => {
  // The voiceover reads the dial off the voice settings first and off the
  // brief second. A junk value in the first that answered "natural" would
  // swallow the real setting in the second.
  for (const junk of [undefined, "", "  ", "brisk", "1.5x", Number.NaN]) {
    assert.equal(paceGiven(junk), undefined, `${JSON.stringify(junk)} was taken as a setting`);
    assert.equal(voicePace(junk), undefined, `${JSON.stringify(junk)} reached the voice model`);
  }
  // A number that arrived as text, from a hand-edited request, is readable.
  assert.equal(paceGiven("1.2"), 1.2);
  assert.equal(paceGiven(" FAST "), 1.2);
});

check("the dial says what it is doing, in words", () => {
  assert.equal(paceLabel(1), "natural");
  assert.equal(paceLabel(SLOWEST), "much slower");
  assert.equal(paceLabel(QUICKEST), "much brisker");
  assert.notEqual(paceLabel(0.85), paceLabel(1.15));
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
