/**
 * The one-frame preview: what it accepts as a character, and that it draws.
 * Asks Claude nothing.
 */
import assert from "node:assert/strict";
import { designPrompt, drawHero, heroFrom, needsDesign } from "./cartoonPreview.ts";

let failed = 0;
const check = async (what: string, run: () => void | Promise<void>) => {
  try {
    await run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
};

console.log("the character preview");

const prompt = await designPrompt("Srey Mom", "a girl in a yellow dress");
const example = /An example[\s\S]*?(```ts[\s\S]*?```)/.exec(prompt)![1];

await check("the prompt has the words and the kit's own type", () => {
  assert.ok(prompt.includes("a girl in a yellow dress") && prompt.includes("Srey Mom"));
  assert.ok(/export type Outfit/.test(prompt) && /export type HeadAt/.test(prompt));
});
await check("the usual look asks for no design; new words do", async () => {
  assert.equal(await needsDesign({ appearance: "  " }), false);
  assert.equal(await needsDesign({ appearance: `nobody ${Date.now()}` }), true);
});
await check("a reply that is more than a character is refused", () => {
  assert.throws(() => heroFrom("Sorry, no."), /HERO/);
  assert.throws(() => heroFrom('import x from "fs";\nexport const HERO = {};'), /only/);
  assert.throws(() => heroFrom("export const HERO = {}; fetch('x');"), /fetch/);
  assert.throws(() => heroFrom("export const HERO = {}; import ('x');"), /import/);
});
await Promise.all([
  check("the usual man draws", async () => assert.ok((await drawHero(null)).length > 20_000)),
  check("the example the prompt teaches from draws", async () => {
    assert.ok((await drawHero(heroFrom(example))).startsWith("data:image/png"));
  }),
  check("a design that breaks says how, for the second try", async () => {
    await assert.rejects(drawHero('export const HERO = { jacket: "red", pants: "#000000", boots: "#000000" };'), /jacket/);
    await assert.rejects(drawHero("export const HERO = {"), /compile/);
  }),
]);

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
