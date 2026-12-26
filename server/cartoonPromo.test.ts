/**
 * A product promoted inside a talked story.
 *
 * Every formula can have it, its seconds come on top of the
 * story's, and nothing that was sent can reach further than a name, a few
 * words and one kept picture.
 */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pickCartoonIdeas } from "./cartoonBatch.ts";
import { brief, lengthOf, promoOf, scriptPrompt, storyOf, type CartoonRequest } from "./cartoon.ts";
import { bringStand, joinPrompt, keepPicture, names, planStand, promoLines, readPromo, shapeOf, standSize } from "./cartoonPromo.ts";

const promo = { name: "តែបៃតង Fresh Tea", about: "Cold green tea in a bottle.", seconds: 10 };
const ask: CartoonRequest = { idea: "a hot day", seconds: 25, language: "Khmer", voice: { key: "v" }, formula: "test", promo };

const told = scriptPrompt(ask, "");
for (const part of [promo.name, promo.about, "5. The promotion scene, about 10 seconds", "6. The twist"]) assert.ok(told.includes(part), part);
const plain = scriptPrompt({ ...ask, promo: undefined }, "");
assert.ok(plain.includes("5. The twist") && !/promot/i.test(plain));
assert.equal(scriptPrompt({ ...ask, promo: { name: "  ", about: "x", seconds: 10 } }, ""), plain);
console.log("  ok   the promotion is a step before the twist, and leaves no trace when there is none");

// Told by one storyteller it comes before the explanation, which stays next to its twist.
const byOne = scriptPrompt({ ...ask, formula: "character" }, "");
const order = ["3. Escalation", "4. The promotion scene", "5. The pivot", "6. The twist"].map((step) => byOne.indexOf(step));
assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), String(order));
assert.ok(scriptPrompt({ ...ask, formula: "character", promo: undefined }, "").includes("4. The pivot"));
for (const asked of [told, byOne]) for (const part of ["It is one scene", "The way in", "The way out", "Everywhere else the story"]) assert.ok(asked.includes(part), part);
const again = joinPrompt(byOne, { title: "T", script: "the draft" }, promo);
assert.ok(again.startsWith(byOne) && again.includes("the draft"));
console.log("  ok   it is one scene joined to the story at both ends, and is gone over for that");

const own = { id: "o", name: "Mine", story: "1. Somebody is hot.\n2. The end.", people: [{ key: "a", name: "Dara", about: "a neighbour" }] };
const others: Partial<CartoonRequest>[] = [
  { formula: "character" }, { formula: "skill" }, { formula: "voiced", voices: { main: { key: "v" } } as CartoonRequest["voices"] },
  { formula: "own", own: own as CartoonRequest["own"] }, { formula: "own", own: { ...own, narrated: true } as CartoonRequest["own"] },
];
for (const other of others) for (const style of ["toon", "cutout"] as const) for (const language of ["Khmer", "English"]) {
  const one = { ...ask, style, language, ...other };
  assert.equal(promoOf(one)?.name, promo.name);
  assert.equal(lengthOf(one), 35);
  const asked = scriptPrompt(one, "");
  for (const part of [promo.name, promo.about, "The promotion scene, about 10 seconds", `no brand but ${promo.name}`]) assert.ok(asked.includes(part), `${other.formula}: ${part}`);
  assert.ok(!asked.includes("no brands, no logos"));
  assert.ok(!/promot/i.test(scriptPrompt({ ...one, promo: undefined }, "")));
}
assert.equal(promoOf({ ...ask, style: "explain3d" }), undefined);
console.log("  ok   every formula has it, and a 3D explainer does not");

assert.deepEqual([storyOf(ask), lengthOf(ask)], [25, 35]);
assert.equal(lengthOf({ ...ask, promo: { ...promo, seconds: 15 } }), 40);
assert.equal(lengthOf({ ...ask, promo: { ...promo, seconds: 900 } }), 40);
assert.equal(lengthOf({ ...ask, promo: undefined }), 25);
console.log("  ok   it adds 10 or 15 seconds, and never more");

assert.equal(readPromo({ ...promo, picture: "../../secret.jpg" })?.picture, undefined);
assert.equal(readPromo({ ...promo, picture: "0123456789abcdef.jpg" })?.picture, "0123456789abcdef.jpg");
assert.equal(readPromo({ name: "a\n\n`b`", about: 5 })?.name, "a b");
for (const bad of [null, 5, "x", {}, { name: 7 }]) assert.equal(readPromo(bad), undefined);
for (const bad of ["data:image/svg+xml;base64,AAAA", "http://x/y.png", 5, undefined]) await assert.rejects(keepPicture(bad), /not a picture/);
console.log("  ok   what is sent is made safe to use");

const picked = pickCartoonIdeas([{ idea: "x", script: "s", formula: "test", promo }, { idea: "y", formula: "test", promo: { name: "" } }, "z"]);
assert.deepEqual(picked.map((one) => one.promo?.name), [promo.name, undefined, undefined]);
console.log("  ok   a script in a list brings its own along");

const lines = ["a", "b", "ក្តៅណាស់", "មាន តែបៃតងFresh\u200b Tea", "c", "d", "e", "f", "g", "តែបៃតង fresh tea"];
assert.ok(names(lines[3], promo) && !names("តែ", promo));
assert.ok(names("ទិញ Coca Cola។", { ...promo, name: "Coca-Cola!" }));
assert.deepEqual(promoLines(lines, promo), [2, 4]);
assert.equal(promoLines(["a", "b"], promo), undefined);
console.log("  ok   the lines it is told in are found, and a joke at the end is not one");

const drawn = brief(ask, "T", "S", 35, 1050, "x.mp4", false, {}, 0, lines);
assert.ok(drawn.includes("promoStand()") && drawn.includes("phrases 2 to 4"));
assert.ok(!brief({ ...ask, promo: undefined }, "T", "S", 25, 750, "x.mp4", false).includes("promoStand"));

const work = await mkdtemp(path.join(tmpdir(), "promo-"));
try {
  await mkdir(path.join(work, "web", "assets"), { recursive: true });
  await writeFile(path.join(work, "web", "promoPicture.ts"), 'export const NAME = "";\n');
  assert.equal(await bringStand(work, promo), false);
  const own = await readFile(path.join(work, "web", "promoPicture.ts"), "utf8");
  assert.ok(own.includes(JSON.stringify(promo.name)));
  await bringStand(work, { ...promo, name: "Other" });
  assert.equal(await readFile(path.join(work, "web", "promoPicture.ts"), "utf8"), own);
  const planned = await planStand(work, promo, ["a", "b", "c", "d"]);
  assert.deepEqual([planned.from, planned.to, planned.picture], [2, 3, undefined]);
} finally {
  await rm(work, { recursive: true, force: true });
}
console.log("  ok   the banner stands in both kinds of film, and a film carried on keeps its own");

/* A banner of their own: whole, in its own shape. */
assert.equal(readPromo({ ...promo, banner: "../x.jpg" })?.banner, undefined);
assert.equal(readPromo({ ...promo, banner: "0123456789abcdef.jpg" })?.banner, "0123456789abcdef.jpg");
assert.equal(shapeOf(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc0, 0, 17, 8, 0, 100, 1, 0x2c, 3])), 3);
for (const bad of [Buffer.alloc(0), Buffer.from("nothing"), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])]) assert.equal(shapeOf(bad), undefined);
assert.deepEqual(standSize(), { w: 1, panel: 2, h: 2.1, wide: false });
assert.deepEqual([standSize(16 / 9).wide, standSize(1).wide, standSize(9 / 16).wide], [true, true, false]);
for (const shape of [0.01, 0.35, 0.8, 1.6, 4, 90]) assert.ok(standSize(shape).w >= 0.7 && standSize(shape).w <= 2.4 && standSize(shape).panel <= 2);
// One that is gone since is not missed: the banner is made here.
assert.equal((await planStand(tmpdir(), { ...promo, banner: "0000000000000000.jpg" }, ["a"])).whole, undefined);
console.log("  ok   a banner of their own keeps its shape, wide or tall");
