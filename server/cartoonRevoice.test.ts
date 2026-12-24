/** Another voice over a finished film. Run it with:  tsx server/cartoonRevoice.test.ts */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CartoonRequest } from "./cartoon.ts";
import { cutOf } from "./cartoonLanguages.ts";
import { canRevoice, voicesNow, withVoices } from "./cartoonRevoice.ts";

let failed = 0;
async function check(what: string, run: () => void | Promise<void>) {
  try {
    await run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}
const asked = (more: Partial<CartoonRequest> = {}): CartoonRequest => ({ idea: "a", voice: { key: "old", pace: "slow" }, ...more });
const dir = await mkdtemp(path.join(tmpdir(), "revoice-"));

await check("a film with one voice only changes that one", () => {
  const got = withVoices(asked(), { voice: { key: "new" } });
  assert.deepEqual(got.voice, { key: "new", pace: "slow" });
  assert.equal("voices" in got, false);
});
await check("the story's own narrator is the one that changes", () => {
  const got = withVoices(asked({ voices: { narrator: { key: "teller" }, main: { key: "elder", sex: "man" } } }), { voice: { key: "new" } });
  assert.equal(got.voices?.narrator?.key, "new");
  assert.equal(got.voices?.main?.key, "elder");
});
await check("somebody who talks gets theirs and keeps the rest of what they are", () => {
  const was = asked({ voices: { main: { key: "elder", sex: "man", cast: "usual" }, p1: { key: "young" } } });
  const got = withVoices(was, { voice: { key: "new" }, voices: { main: "rough", p1: "" } });
  assert.deepEqual(got.voices?.main, { key: "rough", sex: "man", cast: "usual" });
  assert.equal(got.voices?.p1?.key, "young");
  assert.equal(was.voices?.main?.key, "elder");
});
await check("a version is cut from its own folder, and the drawn film from its own once its voice has changed", async () => {
  assert.equal(cutOf(dir, "a", "a-2"), path.join(dir, "lang", "a-2"));
  assert.equal(cutOf(dir, "a", "a"), dir);
  await mkdir(path.join(dir, "lang", "a", "work"), { recursive: true });
  await writeFile(path.join(dir, "lang", "a", "work", "phrases.json"), "{}");
  assert.equal(cutOf(dir, "a", "a"), path.join(dir, "lang", "a"));
});
await check("not offered without the pictures, for a 16:9 copy, or for a name that is a path", () => {
  assert.equal(canRevoice({ id: "nothere" }), false);
  assert.equal(canRevoice({ id: "a-wide", set: "a", shape: "wide" }), false);
  assert.equal(canRevoice({ id: "../a" }), false);
});
await check("asking about no film says so", () => assert.rejects(voicesNow("nothere"), /no such cartoon/));

await rm(dir, { recursive: true, force: true });
if (failed) process.exit(1);
console.log("\nall good");
