/** The picture's shape, and what follows from it. Run it with:  tsx server/cartoonShape.test.ts */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { captionBandFor, popLine, toAss } from "./captions.ts";
import { shapeRules } from "./cartoon.ts";
import { firstShape, shapesOf, turnWide } from "./cartoonShape.ts";
import { canDrawWide, orderOf } from "./cartoonWide.ts";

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
const cues = [{ start: 0, end: 1, text: "សួស្តី", space: false }];
const look = { style: "pop", position: "bottom", uppercase: false } as const;
const dir = await mkdtemp(path.join(tmpdir(), "shape-"));

await check("tall unless something else was asked for", () => {
  assert.deepEqual(shapesOf(undefined), ["tall"]);
  assert.deepEqual(shapesOf(["round"]), ["tall"]);
  assert.deepEqual(shapesOf(["wide"]), ["wide"]);
  assert.deepEqual(shapesOf(["wide", "tall"]), ["tall", "wide"]);
  assert.equal(firstShape(["wide", "tall"]), "tall");
});
await check("the kit's own page can be turned wide, once or twice", async () => {
  const kit = await readFile(new URL("../kit/cartoon/web/main.ts", import.meta.url), "utf8");
  await writeFile(path.join(dir, "main.ts"), kit);
  await turnWide(dir);
  await turnWide(dir);
  const now = await readFile(path.join(dir, "main.ts"), "utf8");
  assert.equal(now, kit.replace("WIDE = 1080, TALL = 1920", "WIDE = 1920, TALL = 1080"));
  assert.notEqual(now, kit);
});
await check("a page with its size somewhere else is refused, not guessed at", async () => {
  await writeFile(path.join(dir, "main.ts"), "const W = 1080;");
  await assert.rejects(turnWide(dir));
});
await check("captions are laid out on the picture they go on", () => {
  assert.match(toAss(cues, { ...look }), /PlayResX: 1080\nPlayResY: 1920/);
  assert.match(toAss(cues, { ...look, shape: "wide" }), /PlayResX: 1920\nPlayResY: 1080/);
  assert.match(toAss(cues, { ...look, shape: "wide" }), /\\pos\(960,966\)/);
});
await check("saying tall is the same as saying nothing", () => {
  assert.equal(toAss(cues, { ...look, shape: "tall" }), toAss(cues, { ...look }));
});
await check("the wide band holds the wide line, inside the picture", () => {
  for (const at of ["bottom", "middle"] as const) {
    const band = captionBandFor(at, "wide");
    assert.ok(band.top < popLine(at, "wide") && popLine(at, "wide") < band.bottom && band.bottom < 1080);
  }
});
await check("the brief only speaks of shape when it is not the usual one", () => {
  assert.deepEqual(shapeRules(undefined), []);
  assert.match(shapeRules(["wide"]).join("\n"), /16:9, not vertical/);
  assert.match(shapeRules(["tall", "wide"]).join("\n"), /also be shown in 16:9/);
});
await check("another language's cut is read back off its links", async () => {
  const cut = path.join(dir, "cut");
  await mkdir(cut);
  for (const [i, n] of [0, 0, 1, 3].entries()) await symlink(`/gone/f000${n}.jpg`, path.join(cut, `f000${i}.jpg`));
  assert.deepEqual(await orderOf(cut), [0, 0, 1, 3]);
  await writeFile(path.join(cut, "f0004.jpg"), "");
  assert.deepEqual(await orderOf(cut), [], "a frame that is no link says nothing about where it came from");
  assert.deepEqual(await orderOf(path.join(dir, "nowhere")), []);
});
await check("a film whose folder is gone cannot be drawn again", () => {
  assert.equal(canDrawWide("zzNoSuchFilm"), false);
  assert.equal(canDrawWide("../cast"), false);
});

await rm(dir, { recursive: true, force: true });
if (failed) process.exit(1);
console.log("\nall ok");
