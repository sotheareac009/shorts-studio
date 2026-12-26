/** 3D cartoons: told as the Cartoon page tells them, acted in the round. Run it with:  tsx server/cartoon3d.test.ts */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { animationPrompt, briefForStory, lengthOf, scriptPrompt, settled, type CartoonRequest } from "./cartoon.ts";
import { heroRules3d, hearVoice, loudnessOf } from "./cartoon3d.ts";
import type { Unfinished } from "./cartoonResume.ts";
import { addLook, castList, findCast, isRound, readLook, removeCast } from "./castStore.ts";
import { CARTOON_KIT, KIT_3D } from "./config.ts";
import { ANIMALS, BOTTOMS, from3dKit, HAIR, LookSchema, styleOf } from "./cutoutLook.ts";
import { drawAgain, setUp3d } from "./explain3d.ts";
import { drawLook3d, lookFile, PU_MAO_3D } from "./look3d.ts";

let failed = 0;
async function check(what: string, run: () => void | Promise<void>) {
  try {
    await run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n").slice(0, 3).join(" ")}`);
  }
}
const ask = (more: Partial<CartoonRequest> = {}): CartoonRequest => ({ idea: "Why a clay pot keeps water cool", formula: "test", style: "toon3d", seconds: 25, voice: { key: "x" }, ...more } as CartoonRequest);
const cola = { name: "Coca-Cola", about: "A sweet, fizzy cola drink.", seconds: 15 };

await check("it is a style of its own, drawn from the 3D kit", () => {
  assert.equal(styleOf({ style: "toon3d" }), "toon3d");
  assert.deepEqual(["toon", "cutout", "explain3d", "toon3d"].map((style) => from3dKit({ style })), [false, false, true, true]);
});
await check("its script is asked for word for word as a cartoon's, for every formula, with and without a promotion", () => {
  for (const formula of ["test", "skill", "own"] as const)
    for (const promo of [undefined, cola]) {
      const more = { formula, promo, ...(formula === "own" ? { own: { id: "own-a", name: "Mine", story: "Somebody doubts, somebody shows.", main: "calm", people: [], created: 0 } } : {}) } as unknown as Partial<CartoonRequest>;
      assert.equal(scriptPrompt(settled(ask(more)), ""), scriptPrompt(settled(ask({ ...more, style: "toon" })), ""));
    }
  assert.equal(lengthOf(ask({ seconds: 600 })), 90);
});
await check("the chosen character and voices stay, unlike in a 3D explainer", () => {
  const got = settled(ask({ character: "Dara", appearance: "a cap", cast: "round-1", voices: { main: { key: "a" } } as never }));
  assert.deepEqual([got.character, got.appearance, got.cast, !!got.voices], ["Dara", "a cap", "round-1", true]);
});
const brief = (more: Partial<CartoonRequest> = {}, drawn = false) => briefForStory(ask(more), 'A "title"', "មួយ។\n[ក្មួយ, teasing] ពីរ!", 23, 690, 102, "x.mp4", drawn, {}, ["មួយ។", "ពីរ!"]);
await check("the brief has the right numbers, and speaks of nothing that is not there", () => {
  for (const one of [brief(), brief({ promo: cola }), brief({ shapes: ["wide"] }), brief({ captions: false }), brief({ formula: "skill" }), brief({ character: "Dara", appearance: "a cap" }), brief({ character: "Dara", appearance: "a cap" }, true)]) {
    assert.match(one, /frames 0-689/);
    assert.match(one, /Between frames 0 and 588/);
    assert.match(one, /finish\.sh "A title"/);
    assert.match(one, /out\/x\.mp4/);
    assert.doesNotMatch(one, /cartoon-audio-short|STYLE_BIBLE|undefined|NaN|\[object/);
  }
  assert.match(brief(), /import \{ PU_MAO \} from "\.\/stage"/);
  assert.match(brief({ character: "Dara", appearance: "a cap" }, true), /import \{ HERO \} from "\.\/hero"/);
  assert.match(brief({ character: "Dara", appearance: "a cap" }), /export const HERO: Look/);
  assert.match(brief({ formula: "skill" }), /leave him out/);
  assert.match(brief({ promo: cola }), /Coca-Cola/);
  assert.match(brief(), /Keep the bottom of the frame clear/);
  assert.match(brief({ captions: false }), /No captions/);
  assert.match(brief(), /\*\*Cut\*\*[\s\S]*\*\*Glide\*\*[\s\S]*never two in a row/);
});
await check("whoever builds it is not sent to the cartoon skill, and one cut off carries on", () => {
  const state = { id: "a", request: ask(), outName: "a.mp4", frames: 690 } as unknown as Unfinished;
  assert.match(animationPrompt(state, { carryingOn: false, inSession: false, drawn: 0 }), /^Build the 3D cartoon/);
  assert.match(animationPrompt(state, { carryingOn: true, inSession: false, drawn: 40 }), /already holds 40 of the 690/);
  assert.equal(heroRules3d(undefined, []).join().includes("HERO"), false);
});
await check("the brief names only what the kit has", async () => {
  const kit = (await Promise.all(["story/who.ts", "story/act.ts", "story/props.ts", "story/stage.ts", "common/shapes.ts", "common/film.ts", "toon/parts.ts"].map((name) => readFile(path.join(KIT_3D, name), "utf8").catch(() => "")))).join("\n");
  for (const name of ["perform", "shot", "handOf", "actor", "PU_MAO", "room", "write", "titles"]) assert.match(kit, new RegExp(`\\b${name}\\b`), name);
  for (const mood of ["calm"]) assert.match(kit, new RegExp(`"?${mood}"?`));
  const sounds = await readFile(path.join(KIT_3D, "tools", "audio.py"), "utf8");
  assert.match(sounds, /^MOOD = /m);
});
await check("the channel's own man is the same here and in the kit", async () => {
  const kit = await readFile(path.join(KIT_3D, "story", "who.ts"), "utf8");
  const said = /export const PU_MAO: Look = (\{[\s\S]*?\n?\});/.exec(kit)?.[1];
  assert.ok(said);
  assert.deepEqual(new Function(`return ${said}`)(), PU_MAO_3D);
  assert.match(lookFile(PU_MAO_3D), /export const HERO: Look = \{/);
});
await check("lips open with a loud voice, close in silence, and a quiet recording counts the same", () => {
  const wave = (loud: number) => Float32Array.from({ length: 12000 }, (_, i) => (i < 6000 ? loud * Math.sin(i / 3) : 0));
  const a = loudnessOf(wave(0.8), 12000), b = loudnessOf(wave(0.05), 12000);
  assert.equal(a.length, 30);
  assert.ok(a[5] > 0.9 && a[25] === 0);
  assert.ok(Math.abs(a[5] - b[5]) < 0.03);
  assert.deepEqual(loudnessOf(new Float32Array(0), 12000), []);
  assert.ok(loudnessOf(new Float32Array(4000), 12000).every((v) => v === 0));
});

const dir = await mkdtemp(path.join(tmpdir(), "story-"));
const said = (n: number, each = 3) => ({ fps: 30, duration: n * each + 3.4, frames: Math.round((n * each + 3.4) * 30), phrases: Array.from({ length: n }, (_, i) => ({ i, text: "x", start: i * each, end: i * each + each - 0.4 })) });
for (const shape of ["tall", "wide"] as const)
  await check(`the kit sets up ${shape}, draws, and makes its sound, even with fewer lines than its example`, async () => {
    const work = path.join(dir, shape);
    await mkdir(path.join(work, "work"), { recursive: true });
    await writeFile(path.join(work, "work", "phrases.json"), JSON.stringify(said(3)));
    await setUp3d(work, "story", shape, () => {});
    assert.equal(existsSync(path.join(work, "web", "portrait.ts")), false);
    const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { cwd: work, env: { ...process.env, DRAW_ON: "gpu" }, stdio: "pipe" }).toString();
    assert.match(run("node", "tools/render.mjs", "stills/a", "0,100,300", "--scale", "0.2"), shape === "wide" ? /of 372 in the film, at 384x216/ : /of 372 in the film, at 216x384/);
    run("python3", "audio/audio.py", "--work", "work", "--out", ".");
    assert.ok(["music.wav", "hits.wav", "sfx.wav"].every((name) => existsSync(path.join(work, name))));
  });
await check("the kit's own code has no mistakes in its types", async () => {
  const web = path.join(dir, "tall", "web");
  await writeFile(path.join(dir, "tall", "tsconfig.json"), JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "bundler", strict: true, noEmit: true, skipLibCheck: true, resolveJsonModule: true, lib: ["ES2022", "DOM"], types: [] }, include: [`${web}/*.ts`] }));
  try {
    execFileSync(path.resolve("node_modules/.bin/tsc"), ["-p", path.join(dir, "tall", "tsconfig.json")], { stdio: "pipe" });
  } catch (e) {
    // three has no types of its own here, which is not a mistake in the kit.
    const wrong = String((e as { stdout: Buffer }).stdout).split("\n").filter((line) => /error/.test(line) && !/TS7016|TS2307.*three|TS2503|TS7006|TS7031/.test(line));
    assert.equal(wrong.length, 0, wrong.slice(0, 12).join("\n"));
  }
});
await check("it is drawn again for another language, to that language's lines and voice", async () => {
  const work = path.join(dir, "tall"), from = path.join(dir, "english"), page = path.join(dir, "again");
  await mkdir(path.join(from, "work"), { recursive: true });
  await writeFile(path.join(from, "work", "phrases.json"), JSON.stringify({ ...said(3, 0.6), duration: 2, frames: 24 }));
  execFileSync("python3", ["-c", "import sys,wave,struct,math\nw=wave.open(sys.argv[1],'wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(12000)\nw.writeframes(b''.join(struct.pack('<h',int(9000*math.sin(i/4))) for i in range(12000)))", path.join(from, "voice.wav")]);
  await hearVoice(path.join(from, "voice.wav"), from);
  assert.equal(JSON.parse(await readFile(path.join(from, "work", "voice.json"), "utf8")).loud.length, 30);
  const frames = await drawAgain({ work, from, page, shape: "tall", log: () => {} });
  assert.ok(existsSync(path.join(frames, "f00023.jpg")) || existsSync(path.join(frames, "f0023.jpg")) || existsSync(path.join(frames, "f000023.jpg")));
  assert.equal(JSON.parse(await readFile(path.join(page, "work", "voice.json"), "utf8")).loud.length, 30);
});
await check("a character can be drawn: the channel's own, an animal, and one with every other choice", async () => {
  const other = LookSchema.parse({ sex: "woman", build: "elder", skin: "#e8b88a", hair: HAIR[5], hairColour: "#eeeeee", top: "#b03060", bottom: "#223355", bottomKind: BOTTOMS[3], shoes: "#222222" });
  const animal = LookSchema.parse({ ...other, animal: ANIMALS[0] });
  const seen = [];
  for (const look of [PU_MAO_3D, other, animal]) {
    const shot = await drawLook3d(look);
    assert.match(shot, /^data:image\/(png|jpeg);base64,/);
    assert.ok(shot.length > 20_000);
    seen.push(shot);
  }
  assert.equal(new Set(seen).size, 3);
});
await check("a 3D character is kept apart from the others, and can be deleted", async () => {
  const words = `test only ${Date.now()}`;
  const one = await addLook(PU_MAO_3D, { name: "zzTest", appearance: words }, "data:image/png;base64,AAAA", "toon3d");
  try {
    assert.ok(isRound(one.id));
    assert.deepEqual(await readLook(one.id), LookSchema.parse(PU_MAO_3D));
    assert.equal((await findCast(words, undefined, "toon3d"))?.id, one.id);
    for (const style of ["toon", "cutout"] as const) assert.ok(!(await castList(style)).some((two) => two.id === one.id));
  } finally {
    await removeCast(one.id);
  }
  assert.equal(await readLook(one.id), null);
});
assert.ok(existsSync(CARTOON_KIT));
await rm(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : "\nall ok");
process.exit(failed ? 1 : 0);
