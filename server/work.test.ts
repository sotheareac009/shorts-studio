/**
 * Work that is put down and taken up again, against a `claude` that is a
 * small script: it writes down what it was asked, waits, and answers.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";

const dir = mkdtempSync(path.join(tmpdir(), "work-"));
const seen = path.join(dir, "seen");
writeFileSync(seen, "");
writeFileSync(
  path.join(dir, "claude"),
  `#!${process.execPath}
const fs = require("node:fs");
const asked = fs.readFileSync(0, "utf8");
fs.appendFileSync(${JSON.stringify(seen)}, asked + ">\\n");
setTimeout(() => {
  fs.appendFileSync(${JSON.stringify(seen)}, asked + "<\\n");
  console.log(JSON.stringify({ result: JSON.stringify({ said: asked }) }));
}, asked.startsWith("slow") ? 1500 : 50);
`,
);
chmodSync(path.join(dir, "claude"), 0o755);
process.env.PATH = `${dir}:${process.env.PATH}`;

const { askJson } = await import("./llm.ts");
const work = await import("./work.ts");
const Said = z.object({ said: z.string() });
const count = (line: string) => readFileSync(seen, "utf8").split("\n").filter((one) => one === line).length;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean) {
  for (let n = 0; n < 200 && !ok(); n++) await wait(50);
  assert.ok(ok(), "it never got there");
}

const make = async () => {
  const one = await askJson("one", Said);
  // A step whose failure is lived with, as the going over of a draft is.
  const two = await askJson("slow two", Said).catch(() => ({ said: "draft" }));
  return [one.said, two.said];
};

const id = work.start(make);
await until(() => count("slow two>") === 1);
assert.equal(work.pause(id)?.status, "paused");
await wait(1800);
assert.equal(count("slow two<"), 0, "Claude is really stopped");
assert.equal(work.get(id)?.status, "paused", "what it fell back on is not the answer");

// Twice over: what was answered before the first pause is still there after the second.
work.resume(id);
await until(() => count("slow two>") === 2);
work.pause(id);
work.resume(id);
await until(() => work.get(id)?.status === "done");
assert.deepEqual(work.get(id)?.result, ["one", "slow two"]);
assert.equal(count("one>"), 1, "an answer already given is not asked for again");
assert.equal(work.pause(id)?.status, "done", "one that has ended stays ended");
assert.equal(work.resume(id)?.status, "done");

const gone = work.start(() => askJson("slow three", Said));
await until(() => count("slow three>") === 1);
work.drop(gone);
await wait(1800);
assert.equal(work.get(gone), undefined);
assert.equal(count("slow three<"), 0);
assert.equal(count("slow three>"), 1, "and it is not tried again");

const bad = work.start(async () => {
  throw new Error("no");
});
await until(() => work.get(bad)?.status === "error");
assert.equal(work.get(bad)?.error, "no");
assert.equal(work.pause("nobody"), undefined);
console.log("work: ok");
process.exit(0);
