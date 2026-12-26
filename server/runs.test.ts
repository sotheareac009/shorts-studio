/**
 * What pausing a short or a batch is allowed to promise.
 *
 * That it is offered back, that what was finished is not made again, and that
 * stopping one for good is not the same thing as pausing it.
 */
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BatchRequest } from "./batch.ts";
import { VIDEO_DIR, WORK_DIR } from "./config.ts";
import * as queue from "./jobs.ts";
import type { RenderResult } from "./render.ts";
import * as runs from "./runs.ts";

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

// The real folders, as in cartoonResume.test.ts, swept up at the end.
const VIDEO = path.join(VIDEO_DIR, "zzTestRuns.mp4");
const made = { id: "zz", file: "zzTestRuns.mp4", title: "Made" } as RenderResult;
const used: string[] = [];

const script = {
  title: "A test",
  scenes: [{ text: "zz one", imagePrompt: "a" }, { text: "zz two", imagePrompt: "b" }],
} as unknown as runs.ShortRequest["script"];
const settings = {
  voice: { key: "zz", style: "s", energy: 2, pace: "p", mastering: "m", speed: 1 },
  visuals: { style: "" },
  captions: { on: false, style: "pop", position: "bottom", uppercase: false },
  music: { on: false, volume: 0 },
  language: "English",
  languages: ["English"],
};
const batch = (ideas: string[]) =>
  runs.batchRun({ ...settings, ideas, seconds: 15, tone: "x" } as unknown as BatchRequest, "zz batch");
const short = (shots?: string[]) =>
  runs.shortRun({ ...settings, script } as unknown as runs.ShortRequest, shots);

const launch = (run: runs.Run) => {
  const job = runs.launch(run);
  used.push(run.id);
  return job;
};
const ended = (id: string) =>
  new Promise<string>((done) => {
    const off = queue.subscribe(id, (event) => {
      if (!["done", "error", "paused"].includes(event)) return;
      off();
      done(event);
    });
  });
/** Something in front, so that what follows it is still waiting its turn. */
const hold = () => {
  let go = () => {};
  queue.create("zz hold", () => new Promise<void>((done) => (go = done)));
  return () => go();
};
const settle = () => new Promise((done) => setTimeout(done, 80));
const mine = async (id: string) => (await runs.waiting()).find((one) => one.id === id);

console.log("shorts and batches, put down and taken up");
await writeFile(VIDEO, "");
try {
  await check("paused in the queue ends at once, and is offered back", async () => {
    const release = hold();
    const run = short(["a.jpg", ""]);
    const job = launch(run);
    await settle();
    assert.equal(await mine(run.id), undefined, "offered while it is going on");
    const end = ended(job.id);
    queue.cancel(job.id, "pause");
    assert.equal(await end, "paused");
    await settle();
    const got = await mine(run.id);
    release();
    assert.equal(got?.stopped?.why, "paused");
    assert.deepEqual([got?.made, got?.total], [0, 1]);
    assert.deepEqual(got?.now, { title: "A test", pictures: 1, lines: 0, scenes: 2 });
    assert.equal((await runs.waiting("batch")).some((one) => one.id === run.id), false);
  });

  await check("stopped for good is not offered back", async () => {
    const release = hold();
    const run = short();
    const job = launch(run);
    await settle();
    queue.cancel(job.id);
    await settle();
    release();
    assert.equal(await runs.read(run.id), null);
  });

  await check("a finished idea is not made again, and the note goes when all are", async () => {
    const run = batch(["one", "two"]);
    run.items[0] = { ...run.items[0], state: "done", made: { English: made } };
    run.items[1] = { ...run.items[1], state: "failed", why: "no" };
    const job = launch(run);
    assert.equal(await ended(job.id), "done");
    const got = queue.get(job.id)?.result as { videos: RenderResult[]; failed: unknown[] };
    assert.deepEqual(got.videos, [made]);
    assert.deepEqual(got.failed, [{ idea: "two", why: "no" }]);
    await settle();
    assert.equal(await runs.read(run.id), null);
  });

  await check("a batch starts from the scripts and pictures the page had", async () => {
    const ready = { spokenIn: "Khmer", scripts: { Khmer: script, English: { ...script, title: "Said again" } }, shots: ["a.jpg", ""], projects: { Khmer: "0123456789abcdef" } };
    const run = runs.batchRun({ ...settings, ideas: ["one", "two"], seconds: 15, tone: "x" } as unknown as BatchRequest, "zz batch", [ready, null]);
    assert.equal(run.items[0].script, script);
    assert.equal(run.items[0].spokenIn, "Khmer");
    assert.equal(run.items[0].scripts.English.title, "Said again");
    assert.deepEqual([run.items[0].idea, run.items[0].state, run.items[0].shots], ["one", "waiting", ["a.jpg", ""]]);
    assert.deepEqual([run.items[1].script, run.items[1].shots], [undefined, []]);
  });

  await check("when nothing came out, everything is worth another go", async () => {
    const run = batch(["one"]);
    run.items[0] = { ...run.items[0], state: "failed", why: "no" };
    const job = launch(run);
    assert.equal(await ended(job.id), "error");
    await settle();
    const got = await runs.read(run.id);
    assert.equal(got?.stopped?.why, "failed");
    assert.equal(got?.items[0].state, "waiting");
  });

  await check("a resumed one keeps the name its videos have", async () => {
    const run = batch(["one"]);
    run.items[0] = { ...run.items[0], state: "done", made: { English: made } };
    run.id = "00000000000000zz".replace(/z/g, "f");
    const job = launch(run);
    assert.notEqual(job.id, run.id);
    assert.equal(runs.isActive(run.id), true);
    await ended(job.id);
    assert.equal(runs.isActive(run.id), false);
  });

  await check("discarding forgets the note and never a video", async () => {
    const release = hold();
    const run = short();
    const job = launch(run);
    await assert.rejects(runs.discard(run.id), /being made/);
    queue.cancel(job.id, "pause");
    await settle();
    await runs.discard(run.id);
    release();
    assert.equal(await runs.read(run.id), null);
    await assert.rejects(runs.discard("../videos"));
    await rm(VIDEO);
  });
} finally {
  await rm(VIDEO, { force: true });
  for (const id of used) await rm(path.join(WORK_DIR, "runs", `${id}.json`), { force: true });
}

console.log(failed ? `${failed} failed` : "all good");
process.exit(failed ? 1 : 0);
