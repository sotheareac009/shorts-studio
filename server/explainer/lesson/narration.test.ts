/**
 * The voice stays on the card it was written for.
 *
 * This is the whole fix recorded as checks. A real 97-second lesson had
 * fifteen cards and was narrated with ten free-form lines at 9, 17, 25, 33,
 * 41, 50, 62, 71 and 87 seconds — numbers the model chose rather than read.
 * By 50 seconds the picture was on step 2's example and the voice was asking
 * step 3's question, and nothing downstream could recover from that.
 *
 * So the clock belongs to this module: one line per card, anchored to the
 * card. What is checked here is that the anchoring holds at every length,
 * that no line is given more to say than its card can hold, and that the
 * question keeps the silence a question is for.
 */
import assert from "node:assert/strict";
import { BREATH, budgetFor, fitToVoice, leadFor, matchesPlan, QUIET, spokenCost, worthRecutting } from "./narration.ts";
import { placement } from "../voice.ts";
import { floorFor, planLesson, stepsFor } from "./plan.ts";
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
  explain: { head: "What is true", board: { kind: "points", points: ["One"] } },
  example: { head: "In practice", board: { kind: "tiles", tiles: ["192", "168"] } },
  quiz: { ask: "Which one?", options: ["This", "That"], correct: 1 },
  answer: { head: "That", why: "Because of the thing just shown." },
});

const lessonOf = (steps: number): Lesson => ({
  title: "How a packet finds its way",
  words: { explain: "Explain", example: "Example", quiz: "Quiz", answer: "Answer", think: "Think", recap: "Recap" },
  promise: "You will be able to read an address",
  steps: Array.from({ length: steps }, (_, i) => step(i + 1)),
  recap: ["Private stays inside"],
  close: "Next: the router",
});

/** What `lessonNarration` does with whatever the model returns. */
const anchor = (plan: ReturnType<typeof planLesson>) =>
  plan.beats.map((b) => ({ at: Math.round((b.at + leadFor(b.kind)) * 10) / 10, say: "x" }));

const LENGTHS = [45, 60, 90, 120, 180, 240];

/**
 * Seconds the voice actually speaks for on this card.
 *
 * The rate moves with the pace, which is the point: at 1.25x the voice says
 * a quarter more characters in the same second, so a budget a quarter bigger
 * takes the same time to say.
 */
const spoken = (beat: { kind: string; length: number }, language: string, pace = 1) =>
  budgetFor(beat as never, language, pace) / ((language === "Khmer" ? 14 : 13.5) * pace);

check("a line of digits is counted at what it costs to say", () => {
  // The measurement behind this is on DIGIT in narration.ts. Words are
  // counted as they are written; digits are counted at six times that,
  // because a reader says each one as its own word.
  assert.equal(spokenCost("Network"), 7, "a plain word was weighted");
  assert.equal(spokenCost("router DNS packet"), 17, "Latin words inside Khmer were weighted");
  // "192.168.1.24" is 12 characters and 9 digits: 12 + 9 x 5.
  assert.equal(spokenCost("192.168.1.24"), 57);
  // The line that started this. 69 characters, 18 digits, and the card it was
  // written for was sized for 59 characters of speech.
  const real = "iPhone \u1798\u17b6\u1793\u179b\u17c1\u1781 192.168.1.24 \u17a0\u17be\u1799 Smart TV \u1798\u17b6\u1793\u179b\u17c1\u1781 192.168.1.30 \u1781\u17bb\u179f\u1782\u17d2\u1793\u17b6\u17d4";
  assert.ok(
    spokenCost(real) > real.length * 2,
    `two addresses cost ${spokenCost(real)} against ${real.length} characters written`,
  );
  // And a line with no digits is exactly its own length, so nothing that was
  // fitting before is pushed over by this.
  const plain = "\u1793\u17c1\u178f\u179c\u17bc\u1780\u1782\u17ba\u17a7\u1794\u1780\u179a\u178e\u17cd\u1797\u17d2\u1787\u17b6\u1794\u17cb\u1782\u17d2\u1793\u17b6\u17d4";
  assert.equal(spokenCost(plain), plain.length);
});

console.log("keeping a lesson's voice on the card it was written for");

check("there is exactly one line for every card", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    assert.equal(anchor(plan).length, plan.beats.length, `${want}s`);
  }
});

check("every line starts inside its own card, at every length", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    assert.ok(matchesPlan(anchor(plan), plan), `${want}s drifted off its cards`);
  }
});

check("a narration with the wrong number of lines is rejected", () => {
  const plan = planLesson(lessonOf(3), 120);
  assert.equal(matchesPlan(anchor(plan).slice(0, -1), plan), false);
});

check("the ten free-form lines that caused this are rejected", () => {
  // The real narration off the broken video, against its real fifteen cards.
  const plan = planLesson(lessonOf(3), 90);
  const was = [1.5, 9, 17, 25, 33, 41, 50, 62, 71, 87].map((at) => ({ at, say: "x" }));
  assert.equal(matchesPlan(was, plan), false);
});

check("no line is asked for more than its card can hold", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    for (const beat of plan.beats) {
      // 15 characters a second is the Khmer reading rate voice.ts measures at.
      const spoken = budgetFor(beat, "Khmer") / 15;
      assert.ok(
        spoken <= beat.length - leadFor(beat.kind),
        `a ${beat.length}s ${beat.kind} was given ${spoken.toFixed(1)}s of words`,
      );
    }
  }
});

check("the question leaves at least two seconds of silence to answer in", () => {
  for (const want of LENGTHS) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    for (const beat of plan.beats) {
      if (beat.kind !== "quiz") continue;
      const quiet = beat.length - leadFor(beat.kind) - spoken(beat, "Khmer");
      assert.ok(quiet >= 2, `${want}s left only ${quiet.toFixed(1)}s to think in`);
    }
  }
});

check("a question card keeps more silence than a teaching card", () => {
  const plan = planLesson(lessonOf(3), 120);
  const explain = plan.beats.find((b) => b.kind === "explain")!;
  const quiz = plan.beats.find((b) => b.kind === "quiz")!;
  const quiet = (b: typeof explain) => b.length - leadFor(b.kind) - spoken(b, "English");
  // Tied to the constants, not to a number: a teaching card keeps its breath
  // and no more, and the question keeps the whole thinking silence. Pinning
  // 0.5 here is what made this check pass while the gap was three times what
  // it should have been.
  assert.ok(
    quiet(explain) >= BREATH - 0.01,
    `the explain card runs straight into the next (${quiet(explain).toFixed(2)}s)`,
  );
  assert.ok(
    quiet(quiz) >= QUIET - 0.01 && quiet(quiz) > quiet(explain) * 1.8,
    `the question card does not hold long enough to think in (${quiet(quiz).toFixed(2)}s)`,
  );
});

check("a brisker pace writes a longer lesson, not a faster one", () => {
  // What the dial is for, and what it used to get backwards. The same asked
  // length at 1.25x must come back with more script — more cards, each one
  // shorter, each holding as many words as a slower long one.
  const total = (want: number, pace: number) => {
    const plan = planLesson(lessonOf(stepsFor(want, pace)), want, pace);
    return {
      chars: plan.beats.reduce((n, b) => n + budgetFor(b, "Khmer", pace), 0),
      seconds: plan.seconds,
      cards: plan.beats.length,
    };
  };
  for (const want of [90, 120, 180]) {
    const slow = total(want, 1);
    const brisk = total(want, 1.25);
    assert.ok(
      brisk.chars > slow.chars * 1.08,
      `${want}s: 1.25x wrote ${brisk.chars} characters against ${slow.chars} at 1x`,
    );
    // And it is the script that grew, not the video.
    assert.ok(
      Math.abs(brisk.seconds - slow.seconds) < want * 0.12,
      `${want}s: the video went from ${slow.seconds}s to ${brisk.seconds}s`,
    );
  }
});

check("the slowest pace writes a shorter lesson than the natural one", () => {
  const chars = (pace: number) => {
    const plan = planLesson(lessonOf(stepsFor(120, pace)), 120, pace);
    return plan.beats.reduce((n, b) => n + budgetFor(b, "Khmer", pace), 0);
  };
  assert.ok(chars(0.7) < chars(1), `0.7x wrote ${chars(0.7)} against ${chars(1)} at 1x`);
});

check("a question card is long enough to be read out and answered", () => {
  // A Khmer question with two options is about 60 characters to say; the card
  // has to hold that and still leave the thinking silence.
  for (const want of LENGTHS) {
    for (const pace of [0.7, 1, 1.3]) {
      const plan = planLesson(lessonOf(stepsFor(want, pace)), want, pace);
      for (const beat of plan.beats) {
        if (beat.kind !== "quiz") continue;
        assert.ok(
          budgetFor(beat, "Khmer", pace) >= 48,
          `${want}s at ${pace}x: ${budgetFor(beat, "Khmer", pace)} characters to ask a question in`,
        );
      }
    }
  }
});

check("a language nobody listed still gets a workable budget", () => {
  const plan = planLesson(lessonOf(2), 60);
  for (const beat of plan.beats) {
    assert.ok(budgetFor(beat, "Tagalog") >= 24, `${beat.kind} got nothing to say`);
  }
});

check("every other card ends in a gap, not mid-sentence", () => {
  for (const want of LENGTHS) {
    for (const pace of [0.7, 1, 1.25, 1.3]) {
      const plan = planLesson(lessonOf(stepsFor(want, pace)), want, pace);
      for (const beat of plan.beats) {
        if (beat.kind === "quiz") continue;
        const gap = beat.length - leadFor(beat.kind) - spoken(beat, "Khmer", pace);
        assert.ok(
          gap >= BREATH - 0.01,
          `${want}s at ${pace}x: the ${beat.kind} card runs on with ${gap.toFixed(2)}s left`,
        );
      }
    }
  }
});

check("the floors hold even on the shortest card there can be", () => {
  // The floors come from SHAPE in plan.ts and move with the pace, so this
  // asks for them rather than naming them: whatever the shortest card of
  // each kind is, its own quiet has to survive it.
  for (const pace of [0.7, 1, 1.3]) {
    for (const kind of ["open", "explain", "example", "quiz", "answer", "recap", "close"] as const) {
      const beat = { kind, step: 0, at: 0, length: floorFor(kind, pace) } as const;
      const quiet = beat.length - leadFor(beat.kind) - spoken(beat, "Khmer", pace);
      const want = kind === "quiz" ? QUIET : BREATH;
      assert.ok(
        quiet >= want - 0.011,
        `${kind} at ${pace}x is ${beat.length}s and keeps only ${quiet.toFixed(2)}s quiet`,
      );
    }
  }
});


check("a card re-cut to the voice is long enough to hold it", () => {
  const plan = planLesson(lessonOf(3), 120);
  // Takes all over the place on purpose: some well under what was asked for,
  // some half as long again as the card was ever drawn for.
  const takes = plan.beats.map((b, i) => (i % 3 === 0 ? b.length * 1.5 : b.length * 0.4));
  const recut = fitToVoice(plan, takes);
  assert.equal(recut.beats.length, plan.beats.length, "cards went missing");
  for (const [i, beat] of recut.beats.entries()) {
    const tail = beat.kind === "quiz" ? QUIET : BREATH;
    assert.ok(
      beat.length + 0.051 >= leadFor(beat.kind) + takes[i] + tail,
      `card ${i + 1} (${beat.kind}) holds ${beat.length}s for a ${takes[i].toFixed(1)}s line`,
    );
  }
});

check("the re-cut leaves no gaps and no overlaps", () => {
  const plan = planLesson(lessonOf(4), 180);
  const recut = fitToVoice(plan, plan.beats.map((b) => b.length * 1.2));
  let at = 0;
  for (const beat of recut.beats) {
    assert.ok(Math.abs(beat.at - at) < 0.051, `card at ${beat.at}s, expected ${at.toFixed(1)}s`);
    at = beat.at + beat.length;
  }
  assert.ok(Math.abs(recut.seconds - at) < 0.051, "the film does not end where the last card does");
  assert.equal(recut.steps, plan.steps, "the rail lost a step");
});

check("nothing is ever played fast once the picture is re-cut", () => {
  // The whole promise of the re-cut: after it, every line fits where it was
  // put, so `placement` never reaches for tempo. This is the check that would
  // fail if a tail were ever taken out of `fitToVoice`.
  for (const want of [45, 90, 240]) {
    const plan = planLesson(lessonOf(stepsFor(want)), want);
    const takes = plan.beats.map((b, i) => b.length * (i % 2 ? 1.6 : 0.5));
    const recut = fitToVoice(plan, takes);
    for (const [i, beat] of recut.beats.entries()) {
      const at = beat.at + leadFor(beat.kind);
      const until = recut.beats[i + 1] ? recut.beats[i + 1].at : recut.seconds;
      const after = i === 0 ? 0 : recut.beats[i - 1].at + leadFor(recut.beats[i - 1].kind) + takes[i - 1];
      const where = placement(at, takes[i], until, after);
      assert.equal(where.tempo, 1, `${want}s: line ${i + 1} would be played ${where.tempo}x`);
      assert.ok(Math.abs(where.at - at) < 0.051, `${want}s: line ${i + 1} had to move to fit`);
    }
  }
});

check("a lesson whose lines all fit is not re-drawn for nothing", () => {
  const plan = planLesson(lessonOf(3), 120);
  const exact = fitToVoice(plan, plan.beats.map((b) =>
    b.length - leadFor(b.kind) - (b.kind === "quiz" ? QUIET : BREATH)));
  assert.equal(worthRecutting(plan, exact), false, "it would re-render four minutes for nothing");
  const longer = fitToVoice(
    plan,
    plan.beats.map((b, i) => b.length - leadFor(b.kind) - BREATH + (i === 5 ? 0.6 : 0)),
  );
  assert.equal(worthRecutting(plan, longer), true, "a card that has to move was called settled");
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
