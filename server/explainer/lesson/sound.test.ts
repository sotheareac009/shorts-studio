/**
 * Where the lesson's sounds land.
 *
 * The sounds themselves need ffmpeg and ears; this checks the part that can
 * be wrong silently — the arithmetic that places them. A chime a second late
 * is worse than no chime, because it lands on the explanation instead of the
 * reveal and the viewer hears two separate events.
 */
import assert from "node:assert/strict";
import { cuesFor } from "./sound.ts";
import { leadFor, planLesson, QUIET, stepsFor } from "./plan.ts";
import type { Lesson, Step } from "./write.ts";

let failed = 0;
function check(what: string, run: () => void) {
  try {
    run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}`);
    console.log(`       ${(e as Error).message.split("\n")[0]}`);
  }
}

const step = (i: number): Step => ({
  title: `Step ${i + 1}`,
  explain: { head: "What is true", board: { kind: "points", points: ["One", "Two"] } },
  example: { head: "In practice", board: { kind: "tiles", tiles: ["192", "168"] } },
  quiz: { ask: "Which one?", options: ["A thing", "Another"], correct: 0 },
  answer: { head: "A thing", why: "Because it is the one that is true" },
});
const lessonOf = (steps: number): Lesson => ({
  title: "A lesson",
  words: { explain: "Explain", example: "Example", quiz: "Quiz", answer: "Answer", think: "Think", recap: "Recap" },
  promise: "You will be able to read an address",
  steps: Array.from({ length: steps }, (_, i) => step(i)),
  recap: ["The one thing to keep"],
  close: "Next: the router",
});

const LENGTHS = [45, 60, 90, 120, 180, 240];

console.log("\nthe lesson's sounds\n");

check("every sound is inside the film", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    for (const cue of cuesFor(plan)) {
      assert.ok(cue.at >= 0, `${cue.kind} at ${cue.at}s`);
      assert.ok(cue.at < plan.seconds, `${cue.kind} at ${cue.at}s of a ${plan.seconds}s film`);
    }
  }
});

check("the answer chime lands on the reveal, before the voice explains it", () => {
  // page.ts starts turning the right option green at 0.95s into the card and
  // the voice waits until `leadFor("answer")`. The chime has to be inside
  // that gap: after the card is up, before a word is said.
  const plan = planLesson(lessonOf(4), 180);
  const chimes = cuesFor(plan).filter((cue) => cue.kind === "right");
  assert.equal(chimes.length, 4, `${chimes.length} chimes for 4 answers`);
  for (const [i, chime] of chimes.entries()) {
    const card = plan.beats.filter((b) => b.kind === "answer")[i];
    const into = chime.at - card.at;
    assert.ok(into > 0.5, `the chime is ${into.toFixed(2)}s in, before the card has settled`);
    assert.ok(
      into < leadFor("answer"),
      `the chime is ${into.toFixed(2)}s in and the voice starts at ${leadFor("answer")}s`,
    );
  }
});

check("the countdown ticks fall in the silence, not over the question", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    const cues = cuesFor(plan);
    for (const beat of plan.beats) {
      if (beat.kind !== "quiz") continue;
      const ticks = cues.filter(
        (cue) => (cue.kind === "tick" || cue.kind === "last") &&
          cue.at >= beat.at && cue.at < beat.at + beat.length,
      );
      assert.ok(ticks.length >= 2, `${want}s: ${ticks.length} ticks on a question`);
      for (const tick of ticks) {
        const left = beat.at + beat.length - tick.at;
        assert.ok(
          left <= QUIET + 0.001,
          `a tick with ${left.toFixed(1)}s still to run — the question is still being read`,
        );
      }
    }
    // The last one is the bright one, and there is exactly one of it a question.
    const quizzes = plan.beats.filter((b) => b.kind === "quiz").length;
    assert.equal(cues.filter((c) => c.kind === "last").length, quizzes);
  }
});

check("the film does not open on a knock, and the answer card has no knock", () => {
  const plan = planLesson(lessonOf(3), 120);
  const cues = cuesFor(plan);
  assert.ok(!cues.some((cue) => cue.kind === "card" && cue.at === 0), "it opens on a click");
  for (const beat of plan.beats) {
    if (beat.kind !== "answer") continue;
    assert.ok(
      !cues.some((cue) => cue.kind === "card" && Math.abs(cue.at - beat.at) < 0.01),
      "a knock right before the chime",
    );
  }
});

check("no two sounds land on the same hundredth", () => {
  // Two cues at one moment is one louder cue, which is how a mix turns into
  // a clatter. The question's own ping is offset from its card's knock for
  // exactly this reason.
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    const cues = cuesFor(plan);
    for (let i = 1; i < cues.length; i++) {
      assert.ok(
        cues[i].at - cues[i - 1].at > 0.05,
        `${want}s: ${cues[i - 1].kind} and ${cues[i].kind} both at ${cues[i].at}s`,
      );
    }
  }
});

check("a lesson of any length has a sound on every question and every answer", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    const cues = cuesFor(plan);
    const steps = plan.beats.filter((b) => b.kind === "quiz").length;
    assert.equal(cues.filter((c) => c.kind === "ask").length, steps, "a question with no ping");
    assert.equal(cues.filter((c) => c.kind === "right").length, steps, "an answer with no chime");
    assert.equal(cues.filter((c) => c.kind === "end").length, 1, "no sign-off");
  }
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
