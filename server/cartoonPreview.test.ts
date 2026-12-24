/**
 * The one-frame preview: what it accepts as a character, and that it draws.
 * Asks Claude nothing.
 */
import assert from "node:assert/strict";
import { designPrompt, drawHero, heroFrom, lookFrom, needsDesign, pictureIn } from "./cartoonPreview.ts";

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
await check("a picture is a new design, with or without words", async () => {
  const one = "data:image/jpeg;base64,AAAA";
  assert.equal(await needsDesign({ pictures: [one] }), true);
  assert.throws(() => pictureIn({ pictures: [one, one] }), /One picture/);
  assert.throws(() => pictureIn({ pictures: ["https://a.b/c.jpg"] }), /cannot be read/);
  const alone = await designPrompt("Srey Mom", "", true);
  assert.ok(/LOOK:/.test(alone) && !alone.includes('""') && !alone.includes("${"));
  assert.ok((await designPrompt("Srey Mom", "a red hat", true)).includes('"a red hat"'));
  assert.ok(!/LOOK:|picture/.test(prompt), "words alone are asked for as before");
});
await check("what was seen in the picture is read from the reply", () => {
  assert.equal(lookFrom("LOOK: A girl of ten,\nred dress.\n\n```ts\nx\n```"), "A girl of ten, red dress.");
  assert.equal(lookFrom("**LOOK:** An old man.\n```ts\nx\n```"), "An old man.");
  assert.throws(() => lookFrom("NOBODY"), /anybody in that picture/);
  assert.throws(() => lookFrom("```ts\nx\n```"), /LOOK/);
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
