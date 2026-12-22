/**
 * Re-cutting drawn frames to a second voice.
 *
 * The promise this feature makes is narrow and worth checking exactly: every
 * line of the new language sees the frames that were drawn for *that* line of
 * the story, however much longer or shorter it takes to say. If a frame from
 * the next shot can leak backwards, the reaction lands on the wrong word and
 * the whole point of speaking before drawing is gone — so most of these
 * checks are about that one property, at the ratios real translations
 * produce and at ratios they never should.
 */

import assert from "node:assert/strict";
import { mapFrames, stretchOf, translatePrompt, type Span } from "./cartoonLanguages.ts";
import { BREATH, FPS, MOST_HELD, heldFor } from "./cartoonVoice.ts";

let failed = 0;
const checks: { name: string; run: () => void }[] = [];
const check = (name: string, run: () => void) => checks.push({ name, run });

/** A phrase table the way speaking and measuring produces one. */
function table(lengths: number[]): { spans: Span[]; frames: number } {
  const spans: Span[] = [];
  let at = 0;
  for (const [i, length] of lengths.entries()) {
    spans.push({ f0: Math.round(at * FPS), f1: Math.round((at + length) * FPS) - 1 });
    at += length + (i === lengths.length - 1 ? 0 : BREATH);
  }
  return { spans, frames: Math.round(at * FPS) };
}

check("the same voice twice maps every frame to itself", () => {
  const { spans, frames } = table([2.4, 3.1, 1.8]);
  const order = mapFrames(spans, spans, frames, frames);
  assert.equal(order.length, frames);
  for (const [i, source] of order.entries()) assert.equal(source, i, `frame ${i}`);
});

check("the new film is exactly as long as the new voice", () => {
  const was = table([2.4, 3.1, 1.8]);
  const now = table([3.0, 2.2, 2.6]);
  const order = mapFrames(was.spans, now.spans, was.frames, now.frames);
  assert.equal(order.length, now.frames);
});

check("the picture never runs backwards", () => {
  const was = table([2.4, 3.1, 1.8, 2.0]);
  const now = table([3.3, 2.0, 2.9, 1.4]);
  const order = mapFrames(was.spans, now.spans, was.frames, now.frames);
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i] >= order[i - 1], `frame ${i} went back to ${order[i]} from ${order[i - 1]}`);
  }
});

check("each line is cut from its own shot, stretched or squeezed", () => {
  // Line 2 takes half as long in the new language and line 3 nearly double:
  // the two directions that break a naive mapping.
  const was = table([2.4, 4.0, 1.5]);
  const now = table([2.6, 2.0, 2.8]);
  const order = mapFrames(was.spans, now.spans, was.frames, now.frames);
  for (const [i, span] of now.spans.entries()) {
    for (let f = span.f0; f <= span.f1; f++) {
      const source = order[f];
      assert.ok(
        source >= was.spans[i].f0 && source <= was.spans[i].f1,
        `line ${i + 1}'s frame ${f} came from source frame ${source}, outside its drawn shot ` +
          `${was.spans[i].f0}–${was.spans[i].f1}`,
      );
    }
  }
});

check("a line's first word gets its shot's first frame, and its last its last", () => {
  const was = table([2.4, 4.0, 1.5]);
  const now = table([3.6, 2.0, 2.2]);
  const order = mapFrames(was.spans, now.spans, was.frames, now.frames);
  for (const [i, span] of now.spans.entries()) {
    assert.equal(order[span.f0], was.spans[i].f0, `line ${i + 1} does not open on its own first frame`);
    assert.equal(order[span.f1], was.spans[i].f1, `line ${i + 1} does not close on its own last frame`);
  }
});

check("a breath keeps the length it was really spoken at", () => {
  // The gaps are the same in both, so they are the one part that is copied
  // frame for frame rather than resampled.
  const was = table([2.4, 4.0]);
  const now = table([3.1, 2.2]);
  const order = mapFrames(was.spans, now.spans, was.frames, now.frames);
  const gapWas = was.spans[1].f0 - (was.spans[0].f1 + 1);
  const gapNow = now.spans[1].f0 - (now.spans[0].f1 + 1);
  assert.equal(gapWas, gapNow, "the breath should be the same length in both");
  for (let i = 0; i < gapNow; i++) {
    assert.equal(
      order[now.spans[0].f1 + 1 + i],
      was.spans[0].f1 + 1 + i,
      "the breath was resampled instead of copied",
    );
  }
});

check("a line that doubles repeats frames rather than inventing them", () => {
  const was = table([2.0]);
  const now = table([4.0]);
  const order = mapFrames(was.spans, now.spans, was.frames, now.frames);
  assert.equal(new Set(order).size, was.frames, "it should use every drawn frame and no more");
  // Repeated, not held: a doubled line shows each frame twice, which is a
  // fifteenth of a second — nowhere near the 0.4 s freezedetect calls a fault.
  const runs = order.reduce<number[]>((acc, f, i) => {
    if (i && f === order[i - 1]) acc[acc.length - 1]++;
    else acc.push(1);
    return acc;
  }, []);
  assert.ok(Math.max(...runs) <= 3, `a frame was held for ${Math.max(...runs)} frames`);
});

check("a different number of lines is refused, not guessed at", () => {
  const was = table([2.0, 2.0, 2.0]);
  const now = table([2.0, 2.0]);
  assert.throws(
    () => mapFrames(was.spans, now.spans, was.frames, now.frames),
    /line for line/,
  );
});

check("frames the render never produced are not asked for", () => {
  const was = table([2.0, 2.0]);
  const now = table([3.0, 3.0]);
  // Only half the film was drawn: nothing may point past what is on disk.
  const short = Math.round(was.frames / 2);
  const order = mapFrames(was.spans, now.spans, short, now.frames);
  assert.ok(Math.max(...order) < short, "it pointed at a frame that was never drawn");
  assert.ok(Math.min(...order) >= 0);
});

check("the stretch of each shot is reported as a ratio", () => {
  const was = table([2.0, 4.0]);
  const now = table([3.0, 2.0]);
  const ratios = stretchOf(was.spans, now.spans);
  assert.equal(ratios.length, 2);
  assert.ok(Math.abs(ratios[0] - 1.5) < 0.02, `first shot ${ratios[0]}`);
  assert.ok(Math.abs(ratios[1] - 0.5) < 0.02, `second shot ${ratios[1]}`);
});

const said = (text: string, seconds: number) => ({ text, seconds });

check("the translation is asked for the same number of lines, twice over", () => {
  const prompt = translatePrompt(
    [said("One.", 1.2), said("Two.", 2.4), said("Three.", 0.8)],
    "Khmer",
    "English",
  );
  // Twice: once in the rules at the top and once on the answer shape at the
  // bottom. Both now read "exactly 3 lines"; the second used to say "exactly
  // 3 of them", which stopped making sense when the answer grew a title.
  assert.equal((prompt.match(/exactly 3 lines/g) ?? []).length, 2);
  assert.match(prompt, /same beat of the story/);
});

check("every line is given the length of the shot it has to fit", () => {
  // Without a number to count against, a translation runs systematically
  // long and its shots play in slow motion. This is the fix, so it is worth
  // a test: each line carries its own seconds and its own budget.
  const prompt = translatePrompt([said("One.", 1.2), said("Two.", 4.5)], "English", "Khmer");
  assert.match(prompt, /\[1\.2s, about \d+ Khmer characters\] One\./);
  assert.match(prompt, /\[4\.5s, about \d+ Khmer characters\] Two\./);
  // Khmer is counted in characters and English in words, and the budget has
  // to be in the unit the target language is actually measured by.
  assert.match(translatePrompt([said("One.", 1.2)], "Khmer", "English"), /about \d+ English words/);
  assert.match(prompt, /about 6 seconds/);
});

check("a budget grows with the length of the shot", () => {
  const short = /about (\d+) Khmer/.exec(translatePrompt([said("x", 1)], "English", "Khmer"))?.[1];
  const long = /about (\d+) Khmer/.exec(translatePrompt([said("x", 5)], "English", "Khmer"))?.[1];
  assert.ok(Number(long) > Number(short), `${long} should be more than ${short}`);
});

check("Khmer is asked for the khan, and other languages are not", () => {
  assert.match(translatePrompt([said("One.", 1)], "English", "Khmer"), /។/);
  assert.doesNotMatch(translatePrompt([said("One.", 1)], "Khmer", "Thai"), /។/);
});

check("a line shorter than its shot is held, not hurried", () => {
  // The asymmetry this rests on: speech cannot be shortened, but silence can
  // be added. So a short line gets its shot at exactly the drawn speed.
  assert.ok(Math.abs(heldFor(1.0, 1.68) - 0.68) < 1e-9);
  assert.equal(heldFor(2.0, 2.0), 0);
  // A line that runs long has nothing to give; its shot has to stretch.
  assert.equal(heldFor(3.0, 2.0), 0);
});

check("a wildly short line is held only so long", () => {
  // Beyond a point a held shot stops reading as a beat and starts reading as
  // a video that has frozen, so the shortfall is capped rather than filled.
  assert.equal(heldFor(0.5, 9.0), MOST_HELD);
});

check("the first language of a film holds nothing", () => {
  // Nothing is drawn yet, so there is no shot to fit — the voice is the
  // timing, and padding it would be inventing silence for no reason.
  assert.equal(heldFor(2.0, undefined), 0);
});

check("the translation is asked for the film's title in the new language", () => {
  // The file the person keeps is named after the title, and a Khmer film's
  // English version named with the Khmer title is two videos nobody can tell
  // apart in a folder.
  const prompt = translatePrompt(
    [said("One.", 1.2), said("Two.", 4.5)],
    "Khmer",
    "English",
    "អង្គរមិនដែលបាត់",
  );
  assert.match(prompt, /អង្គរមិនដែលបាត់/, "the title it has now was not shown");
  assert.match(prompt, /that title in English/);
  assert.match(prompt, /"title": "the title in English"/, "the answer shape never mentions a title");
});

check("a translation with no title to carry is asked for none", () => {
  // The lines are what the film is made of; an answer shape that demands a
  // title when there is no title would fail the whole language over it.
  const prompt = translatePrompt([said("One.", 1.2)], "Khmer", "English");
  assert.doesNotMatch(prompt, /"title"/);
  assert.match(prompt, /Answer as JSON: \{"lines"/);
});

for (const { name, run } of checks) {
  try {
    run();
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${(e as Error).message.split("\n")[0]}`);
  }
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
