/**
 * What a list of cartoons remembers.
 *
 * A list is the only thing in this app that can be interrupted and still owe
 * somebody twenty hours of work, so the note under it has one job: after the
 * allowance runs out on film three of ten, the seven ideas nobody has started
 * are still a list of seven ideas. These tests pin down that the note says
 * what is left, that a finished list stops asking to be finished, and that
 * throwing one away never takes a finished film with it.
 */
import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { CARTOON_DIR, WORK_DIR } from "./config.ts";
import { workFolder } from "./cartoonResume.ts";
import {
  batchNote,
  discardBatch,
  dropBatch,
  left,
  openBatches,
  pickCartoonIdeas,
  readBatch,
  type CartoonBatch,
} from "./cartoonBatch.ts";

let failed = 0;
async function check(what: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}

/* Real folders under ids nothing else will use; swept up at the end. */
const ids = ["zzBatchOpen", "zzBatchDone", "zzBatchKeep"];
const films = ["zzBatchKeep-1", "zzBatchKeep-2"];
const sweep = async () => {
  for (const id of ids) await rm(path.join(WORK_DIR, "cartoon", `batch-${id}.json`), { force: true });
  for (const id of films) {
    await rm(workFolder(id), { recursive: true, force: true });
    await rm(path.join(CARTOON_DIR, `${id}.json`), { force: true });
  }
};
await sweep();

const sample = (id: string, over: Partial<CartoonBatch> = {}): CartoonBatch => ({
  id,
  title: "3 cartoons",
  ideas: [
    { idea: "the frogs knew it would rain", state: "waiting" },
    { idea: "the tractor that was not broken", state: "waiting" },
    { idea: "nobody believed the water level", state: "waiting" },
  ],
  settings: { seconds: 60, language: "Khmer", voice: { key: "x" } },
  created: Date.now(),
  updated: Date.now(),
  ...over,
});

await check("a list is written down before a single film is made", async () => {
  await batchNote(sample("zzBatchOpen"));
  const back = await readBatch("zzBatchOpen");
  assert.equal(back?.ideas.length, 3);
  assert.equal(left(back!).length, 3, "none of them started yet");
  assert.equal(back?.settings.seconds, 60, "and every choice they share is kept with them");
});

await check("what is left is what has neither been made nor finally failed", async () => {
  const list = sample("zzBatchOpen", {
    ideas: [
      { idea: "one", state: "done", film: "zzBatchKeep-1", title: "The Frogs" },
      { idea: "two", state: "failed", why: "the model would not write it" },
      { idea: "three", state: "waiting" },
    ],
  });
  assert.deepEqual(
    left(list).map((one) => one.idea),
    ["three"],
    "a film that failed for a real reason is not retried by a timer",
  );
});

await check("a list with nothing left stops offering itself", async () => {
  await batchNote(
    sample("zzBatchDone", { ideas: [{ idea: "one", state: "done", film: "zzBatchKeep-1" }] }),
  );
  const open = await openBatches();
  assert.ok(!open.some((one) => one.id === "zzBatchDone"), "finished, so not in the list");
  assert.equal(await readBatch("zzBatchDone"), null, "and its note is cleaned up rather than left");
});

await check("one still part way through is offered, newest first", async () => {
  await batchNote(sample("zzBatchOpen", { updated: Date.now() }));
  const open = await openBatches();
  const mine = open.find((one) => one.id === "zzBatchOpen");
  assert.ok(mine, "it is offered");
  assert.equal(left(mine!).length, 3);
});

await check("throwing a list away keeps the films that finished", async () => {
  /*
   * The distinction the whole function turns on: a list of ten stopped at six
   * has six films in the library, which are not rubbish, and one folder of
   * half-drawn frames, which is.
   */
  await mkdir(workFolder("zzBatchKeep-1"), { recursive: true });
  await mkdir(workFolder("zzBatchKeep-2"), { recursive: true });
  await writeFile(path.join(CARTOON_DIR, "zzBatchKeep-1.json"), "{}");
  await batchNote(
    sample("zzBatchKeep", {
      ideas: [
        { idea: "made", state: "done", film: "zzBatchKeep-1" },
        { idea: "half drawn", state: "waiting", film: "zzBatchKeep-2" },
      ],
    }),
  );

  await discardBatch("zzBatchKeep");
  assert.ok(existsSync(workFolder("zzBatchKeep-1")), "the finished film's folder is untouched");
  assert.ok(existsSync(path.join(CARTOON_DIR, "zzBatchKeep-1.json")), "and so is the film itself");
  assert.ok(!existsSync(workFolder("zzBatchKeep-2")), "the half-drawn one is gone");
  assert.equal(await readBatch("zzBatchKeep"), null, "and so is the list");
});

await check("a damaged note reads as no note at all", async () => {
  await writeFile(path.join(WORK_DIR, "cartoon", "batch-zzBatchOpen.json"), '{"id":"zzBatchOpen"}');
  assert.equal(await readBatch("zzBatchOpen"), null, "half a note is worse than none");
  await dropBatch("zzBatchOpen");
});

await check("bare ideas and ideas with their scripts attached both read", async () => {
  const got = pickCartoonIdeas([
    "the frogs went quiet",
    { idea: "the well was poisoned", script: "ពូម៉ៅ…", title: "The Ducks Moved" },
  ]);
  assert.equal(got.length, 2);
  assert.equal(got[0].script, undefined, "a bare idea writes its own script when its turn comes");
  assert.equal(got[1].script, "ពូម៉ៅ…", "and one that was read and edited is kept word for word");
  assert.equal(got[1].title, "The Ducks Moved");
});

await check("a pasted list loses its bullets and numbers, not its words", async () => {
  const got = pickCartoonIdeas([
    "- the buffalo would not cross",
    "4) the rice grew early",
    "\u2022 nobody believed the well",
    { idea: "  2. the tractor was fine  " },
    "",
    "   ",
  ]);
  assert.deepEqual(
    got.map((one) => one.idea),
    [
      "the buffalo would not cross",
      "the rice grew early",
      "nobody believed the well",
      "the tractor was fine",
    ],
    "blank lines are spacing, not ideas",
  );
});

await check("a list longer than a fortnight is cut rather than quietly queued", async () => {
  const many = Array.from({ length: 30 }, (_, i) => `idea ${i}`);
  assert.equal(pickCartoonIdeas(many).length, 10);
  assert.equal(pickCartoonIdeas("not a list").length, 0);
  assert.equal(pickCartoonIdeas(undefined).length, 0);
});

await check("a script handed over survives being written down and read back", async () => {
  /*
   * The case: ten ideas, the scripts read and edited, the list stopped on the
   * limit at film three. The seven that are left have to be made from the
   * scripts that were approved — scripts written fresh tomorrow would be
   * different films, which is not what anybody read.
   */
  await batchNote(
    sample("zzBatchOpen", {
      ideas: [
        { idea: "the frogs", state: "done", film: "zzBatchKeep-1" },
        { idea: "the well", state: "waiting", script: "ពូម៉ៅមើលទឹក។", title: "The Ducks Moved" },
      ],
    }),
  );
  const back = await readBatch("zzBatchOpen");
  const waiting = left(back!)[0];
  assert.equal(waiting.script, "ពូម៉ៅមើលទឹក។", "Khmer survives the round trip");
  assert.equal(waiting.title, "The Ducks Moved");
  await dropBatch("zzBatchOpen");
});

await check("an id that is not an id is refused rather than joined into a path", async () => {
  assert.equal(await readBatch("../../etc/passwd"), null);
  await assert.rejects(() => dropBatch("../../x"), /not a list id/);
});

await sweep();
console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
