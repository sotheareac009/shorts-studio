/**
 * The lesson's clock.
 *
 * The one thing this style promises that the skill-written styles cannot is
 * that a video is the length it was asked for. A real teaching film came
 * back at eighty seconds when three minutes had been asked for, and nothing
 * found out until it had been rendered — so the arithmetic that replaces
 * that guess is pinned down here, at every length the form offers.
 *
 * The other half is the quiz. Four seconds is the floor because under that
 * nobody has chosen an answer; a plan that quietly gives the question two
 * seconds has turned the lesson back into a lecture, which is the exact
 * failure this style exists to avoid.
 */
import assert from "node:assert/strict";
import { ceilingFor } from "../length.ts";
import { floorFor, planLesson, sheetFor, shortestFor, stepsFor, targetFor } from "./plan.ts";
import type { Lesson, Step } from "./write.ts";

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
  explain: { head: "What is true", board: { kind: "points", points: ["One", "Two"] } },
  example: { head: "In practice", board: { kind: "tiles", tiles: ["192", "168"] } },
  quiz: { ask: "Which one?", options: ["This", "That"], correct: 1 },
  answer: { head: "That", why: "Because of the thing just shown." },
});

const lessonOf = (steps: number): Lesson => ({
  title: "How a packet finds its way",
  words: {
    explain: "Explain", example: "Example", quiz: "Quiz",
    answer: "Answer", think: "Think", recap: "Recap",
  },
  promise: "You will be able to read an address",
  steps: Array.from({ length: steps }, (_, i) => step(i + 1)),
  recap: ["Private stays inside", "Public is what the world sees"],
  close: "Next: the router",
});

check("a length too short to hold a lesson is known in advance", () => {
  // Not a rule, a consequence: every beat has a floor in seconds of speech
  // and a step is four of them, so two steps plus the furniture cannot be
  // said in half a minute. The point of having it as a number is that the
  // engine can say so before it spends twenty minutes proving it.
  for (const asked of [20, 30, 45, 60, 90, 120, 180]) {
    const steps = stepsFor(asked, 1);
    const least = shortestFor(steps, 1);
    const plan = planLesson(lessonOf(steps), asked);
    assert.ok(
      plan.seconds >= least - 0.6,
      `${asked}s planned ${plan.seconds}s, under its own floor of ${least}s`,
    );
  }
  // And it has to actually bite where the bug was: 30 seconds cannot be done.
  assert.ok(shortestFor(stepsFor(30, 1), 1) > 40, "a 30s ask was reported as achievable");
  // A brisker dial shortens every floor, so it must not report the same one.
  assert.ok(
    shortestFor(2, 1.3) < shortestFor(2, 1),
    "the pace dial did not move the floor",
  );
});

console.log("dividing a lesson's seconds up before a frame is drawn");

/** Every length the picker offers for this style. */
const LENGTHS = [45, 60, 75, 90, 105, 120, 150, 180, 210, 240];

check("the film is never shorter than the length asked for", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    assert.ok(
      plan.seconds >= want,
      `${want}s was planned as ${plan.seconds}s, which is short`,
    );
  }
});

check("and never padded past the ceiling the brief allows", () => {
  // Past the ceiling only when its own minimums put it there — never from
  // handing out spare seconds. At 45s a two-step lesson whose questions are
  // read out loud and held for two seconds of thinking is about 54s of card
  // and cannot be less; the planner says so rather than cutting the hold.
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    if (plan.seconds <= ceilingFor(want)) continue;
    const floors = plan.beats.reduce((sum, b) => sum + floorFor(b.kind), 0);
    assert.ok(
      plan.seconds <= floors + 0.1 * plan.beats.length,
      `${want}s was planned as ${plan.seconds}s, past both the ${ceilingFor(want)}s ` +
        `ceiling and its own ${floors.toFixed(1)}s of minimums`,
    );
  }
});


check("the extra seconds are the room the narration needs, not padding", () => {
  // A twentieth to a fifth over: enough for a second of silence between
  // lines, not so much that the film feels slow. See HEADROOM in length.ts.
  for (const want of LENGTHS) {
    const over = targetFor(want) - want;
    assert.ok(over >= want * 0.04, `${want}s got only ${over.toFixed(1)}s of room`);
    assert.ok(over <= want * 0.2 + 1, `${want}s got ${over.toFixed(1)}s, which is padding`);
  }
});

check("a question is never on screen for less than four seconds", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    for (const beat of plan.beats) {
      if (beat.kind !== "quiz") continue;
      assert.ok(
        beat.length >= 4,
        `${want}s left the question in step ${beat.step + 1} only ${beat.length}s`,
      );
    }
  }
});

check("a short lesson gets two steps and a long one gets six", () => {
  assert.equal(stepsFor(45), 2);
  assert.equal(stepsFor(240), 6, "four minutes should fill the rail");
  // Never more than six whatever is asked for: nobody remembers seven things.
  assert.equal(stepsFor(600), 6);
  // And never fewer than two, which is the point at which it stops being a
  // lesson and becomes a card.
  assert.equal(stepsFor(10), 2);
});

check("a brisker pace buys more steps, a slower one fewer", () => {
  assert.ok(stepsFor(180, "fast") >= stepsFor(180, "normal"));
  assert.ok(stepsFor(180, "slow") <= stepsFor(180, "normal"));
});

check("the beats run end to end with no gap and no overlap", () => {
  const plan = planLesson(lessonOf(4), 120);
  let at = 0;
  for (const beat of plan.beats) {
    assert.ok(
      Math.abs(beat.at - at) < 1e-9,
      `a beat starts at ${beat.at} when the one before ended at ${at}`,
    );
    at = Math.round((at + beat.length) * 10) / 10;
  }
  assert.equal(plan.seconds, at);
});

check("every step gets its four beats, in order", () => {
  const plan = planLesson(lessonOf(3), 120);
  const kinds = plan.beats.map((b) => b.kind).join(" ");
  assert.equal(
    kinds,
    "open " +
      "explain example quiz answer ".repeat(3).trim() +
      " recap close",
  );
});

check("every beat lands on a tenth of a second, so none of them starts mid-frame", () => {
  const plan = planLesson(lessonOf(5), 180);
  for (const beat of plan.beats) {
    assert.equal(Math.round(beat.at * 10), beat.at * 10, `${beat.kind} starts at ${beat.at}`);
    assert.equal(Math.round(beat.length * 10), beat.length * 10);
  }
});

check("a lesson that comes back with fewer steps than asked still fits its length", () => {
  // The schema lets the model return one step either side of the number it
  // was given. The timeline is built from what actually came back.
  const plan = planLesson(lessonOf(2), 180);
  assert.ok(plan.seconds >= 180 && plan.seconds <= ceilingFor(180));
});

check("the beat sheet carries the real times and the quiz holds", () => {
  const lesson = lessonOf(2);
  const plan = planLesson(lesson, 90);
  const sheet = sheetFor(lesson, plan, "Khmer");
  assert.ok(sheet.includes("Every word on screen is in Khmer."));
  assert.ok(/QUESTION \(a hold, stay quiet after asking it\)/.test(sheet));
  // The last line's time must be the end of the film, or the narration will
  // be written against a clock that stops early.
  const last = plan.beats[plan.beats.length - 1];
  const end = last.at + last.length;
  assert.ok(
    sheet.includes(`${Math.floor(end / 60)}:${(end % 60).toFixed(1).padStart(4, "0")}`),
    "the sheet does not reach the end of the film",
  );
});

check("the right answer is named in the sheet, so the narration can say it", () => {
  const lesson = lessonOf(1);
  const sheet = sheetFor(lesson, planLesson(lesson, 60), "English");
  assert.ok(sheet.includes("B is right"), sheet.slice(0, 200));
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
