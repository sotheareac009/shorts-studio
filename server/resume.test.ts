/**
 * What a resumed dub is allowed to trust.
 *
 * Four dubs have been lost to something restarting mid-run, which is why a dub
 * resumes from files in its work folder. The danger that comes with that is the
 * opposite one: an attempt killed while writing one of those files leaves half a
 * file behind, and a half file that is trusted fails every later attempt for the
 * same video — permanently, with no way out the user can see. These tests pin
 * down that a damaged file is ignored, that a write cannot leave one, and that
 * takes spoken from a script we no longer have are thrown away rather than used.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { dropSpokenLines, readJson, writeJson } from "./dub.ts";

let failed = 0;
const ok = (what: string) => console.log(`  ok   ${what}`);
async function check(what: string, run: () => Promise<void>) {
  try {
    await run();
    ok(what);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}

const work = await mkdtemp(path.join(tmpdir(), "resume-"));
console.log("what a resumed dub trusts");

await check("a file that was never written reads as nothing", async () => {
  assert.equal(await readJson(path.join(work, "missing.json")), null);
});

await check("a half-written file reads as nothing, not as a crash", async () => {
  const half = path.join(work, "cut-off.json");
  // Exactly what a kill mid-write leaves: valid JSON up to the knife.
  await writeFile(half, '{\n  "reading": "a calm narrator",\n  "lines": [{"n": 1, "te');
  assert.equal(await readJson(half), null);
});

await check("a complete file is read back as itself", async () => {
  const file = path.join(work, "good.json");
  await writeJson(file, { reading: "a calm narrator", lines: [{ n: 1, text: "ជំរាបសួរ" }] });
  const back = await readJson<{ lines: { text: string }[] }>(file);
  assert.equal(back?.lines[0].text, "ជំរាបសួរ", "Khmer survives the round trip");
});

await check("a write leaves no part file behind", async () => {
  const file = path.join(work, "clean.json");
  await writeJson(file, { a: 1 });
  assert.ok(!existsSync(`${file}.part`), "the temporary file was not moved into place");
});

await check("a write that was interrupted leaves the real file absent", async () => {
  // A kill during writeJson can only have produced the .part; the resumed
  // attempt must see no translation at all rather than a damaged one.
  const file = path.join(work, "interrupted.json");
  await writeFile(`${file}.part`, '{"reading": "half of');
  assert.ok(!existsSync(file), "a .part must not be mistaken for the file");
  assert.equal(await readJson(file), null);
});

await check("takes spoken from a lost script are discarded", async () => {
  const lines: string[] = [];
  for (const name of ["line-0-kept.wav", "line-1-kept.wav", "line-2-kept.wav",
                       "line-2-take-1.wav", "speech.wav", "english.json"]) {
    await writeFile(path.join(work, name), "x");
  }
  await dropSpokenLines(work, (l) => lines.push(l));
  const left = await readdir(work);
  assert.ok(!left.some((f) => /^line-\d+-kept\.wav$/.test(f)), "a kept take survived");
  assert.ok(left.includes("speech.wav"), "the extracted audio was taken with it");
  assert.ok(left.includes("english.json"), "the transcript was taken with it");
  assert.match(lines.join(" "), /discarded 3 lines/);
});

await check("nothing is said when there are no takes to discard", async () => {
  const empty = await mkdtemp(path.join(tmpdir(), "resume-"));
  const lines: string[] = [];
  await dropSpokenLines(empty, (l) => lines.push(l));
  assert.deepEqual(lines, [], "a first attempt must not be told about discards");
});

console.log(failed === 0 ? "\nall checks passed" : `\n${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
