/**
 * What a batch of ideas is allowed to be, and what the bar does while it runs.
 *
 * The queue reads progress off the log lines a pipeline announces, which is
 * fine for one video and wrong for five: the same pipeline run five times
 * would send the bar back to the start four times over. A batch therefore
 * tells the queue which part it is on, and these checks pin down that the
 * sums work and — the point of the exercise — that a job which says nothing
 * about parts behaves exactly as it did before, because every other job in
 * this engine is one of those.
 */
import assert from "node:assert/strict";
import { pickIdeas, MOST_IDEAS, readPrepared } from "./batch.ts";
import * as queue from "./jobs.ts";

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
async function checkAsync(what: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}

console.log("a list of ideas, a video each");

check("blank lines and whitespace are not ideas", () => {
  assert.deepEqual(pickIdeas(["  one  ", "", "   ", "two"]), ["one", "two"]);
});

check("a pasted list loses its bullets and numbers", () => {
  assert.deepEqual(
    pickIdeas(["1. first", "2) second", "- third", "* fourth", "• fifth", "– sixth"]),
    ["first", "second", "third", "fourth", "fifth", "sixth"],
  );
});

check("a number that belongs to the idea is left alone", () => {
  // Not a list marker: no space after it, or not at the start.
  assert.deepEqual(pickIdeas(["3 things tourists get wrong", "Why 1.5 million people came"]), [
    "3 things tourists get wrong",
    "Why 1.5 million people came",
  ]);
});

check("more ideas than a batch takes are left, not queued", () => {
  const many = Array.from({ length: MOST_IDEAS + 7 }, (_, i) => `idea ${i + 1}`);
  const taken = pickIdeas(many);
  assert.equal(taken.length, MOST_IDEAS);
  assert.equal(taken[0], "idea 1", "it took them from the wrong end");
});

check("nothing usable is nothing, not a crash", () => {
  assert.deepEqual(pickIdeas(undefined), []);
  assert.deepEqual(pickIdeas("not a list"), []);
  assert.deepEqual(pickIdeas([" ", "- "]), []);
});

await checkAsync("scripts that were read on the page are taken as they are", async () => {
  const said = (title: string, ...texts: string[]) => ({ title, scenes: texts.map((text) => ({ text, imagePrompt: "p", chunks: [] })) });
  const one = { spokenIn: "Khmer", scripts: { Khmer: said("ក", "a", "b"), English: said("A", "c", "d") }, shots: ["", ""], projects: { Khmer: "0123456789abcdef", English: "../x" } };
  const [first, second] = await readPrepared([one, null], 2);
  assert.equal(first?.scripts.English.title, "A");
  assert.deepEqual(first?.projects, { Khmer: "0123456789abcdef" });
  assert.equal(second, null);
  assert.deepEqual(await readPrepared(undefined, 2), [null, null]);
  assert.deepEqual(await readPrepared([{ ...one, spokenIn: "Thai" }], 1), [null], "nothing to say again from");
  await assert.rejects(readPrepared([one], 2), /do not match the ideas/);
  await assert.rejects(readPrepared([{ ...one, shots: [""] }], 1), /pictures of/);
  await assert.rejects(readPrepared([{ ...one, shots: ["../../x.jpg", ""] }], 1), /not a scene picture/);
  await assert.rejects(readPrepared([{ ...one, scripts: { ...one.scripts, English: said("A", "c") } }], 1), /different number of scenes/);
  await assert.rejects(readPrepared([{ ...one, scripts: { ...one.scripts, English: said("A", "c", " ") } }], 1), /empty scene/);
});

/** Every progress figure the queue emitted for a job, in order. */
function watch(id: string, into: number[]) {
  return queue.subscribe(id, (event, data) => {
    if (event === "log") into.push((data as { progress: number }).progress);
  });
}
const settled = (id: string) =>
  new Promise<void>((done) => {
    const off = queue.subscribe(id, (event) => {
      if (event === "done" || event === "error") {
        off();
        done();
      }
    });
  });

await checkAsync("a job that says nothing about parts reports what it always did", async () => {
  const seen: number[] = [];
  const job = queue.create("one video", async (_id, log) => {
    log("Generating 8 images…");
    log("  image 4/8");
    log("Speaking");
    log("Done in 12s: x.mp4");
  });
  const off = watch(job.id, seen);
  await settled(job.id);
  off();
  // The figures progressOf has always produced for those four lines.
  assert.deepEqual(
    seen.map((p) => Number(p.toFixed(3))),
    [0.03, 0.14, 0.26, 1],
  );
});

await checkAsync("three videos in one job share the bar, a third each", async () => {
  const seen: number[] = [];
  const job = queue.create("3 videos", async (_id, log, _signal, _step, part) => {
    for (let i = 0; i < 3; i++) {
      part(i, 3);
      log(`── ${i + 1} of 3: an idea`);
      log("Generating 8 images…");
      log("Done in 12s: x.mp4");
    }
    part(3, 3);
  });
  const off = watch(job.id, seen);
  await settled(job.id);
  off();
  const at = seen.map((p) => Number(p.toFixed(3)));
  // The heading carries the figure part() just set: 0, a third, two thirds.
  assert.deepEqual([at[0], at[3], at[6]], [0, 0.333, 0.667]);
  // "Done" inside a part is the end of that part, never the end of the job.
  assert.deepEqual([at[2], at[5], at[8]], [0.333, 0.667, 1]);
  assert.ok(
    at.every((p, i) => i === 0 || p >= at[i - 1]),
    `the bar went backwards: ${at.join(" ")}`,
  );
});

await checkAsync("a video's own progress lands inside its own third", async () => {
  const seen: number[] = [];
  const job = queue.create("3 videos", async (_id, log, _signal, _step, part) => {
    part(1, 3);
    log("Generating 8 images…"); // 0.03 of the way through video two
    log("  image 8/8"); // 0.25 of the way through
  });
  const off = watch(job.id, seen);
  await settled(job.id);
  off();
  assert.ok(seen[0] > 1 / 3 && seen[0] < 0.35, `${seen[0]}`);
  assert.ok(seen[1] > 0.41 && seen[1] < 0.42, `${seen[1]}`);
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
