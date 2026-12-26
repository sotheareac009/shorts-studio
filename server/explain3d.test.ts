/** The 3D explainer: how its films are told, built and kept apart. Run it with:  tsx server/explain3d.test.ts */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { animationPrompt, briefFor3d, scriptPrompt, settled, type CartoonRequest } from "./cartoon.ts";
import { ideasPrompt } from "./cartoonIdeas.ts";
import type { Unfinished } from "./cartoonResume.ts";
import { KIT_3D } from "./config.ts";
import { styleOf } from "./cutoutLook.ts";
import { look3dOf, setUp3d, type Look3d } from "./explain3d.ts";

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
const ask = (more: Partial<CartoonRequest> = {}): CartoonRequest => ({ idea: "Why a remork tips up", style: "explain3d", seconds: 30, voice: { key: "x" }, ...more } as CartoonRequest);
const looks: Look3d[] = ["toon", "inside"];

await check("it is a style of its own, and anything unknown is still a cartoon", () => {
  assert.equal(styleOf({ style: "explain3d" }), "explain3d");
  assert.equal(styleOf({ style: "cutout" }), "cutout");
  assert.equal(styleOf({ style: "other" }), "toon");
  assert.equal(styleOf(undefined), "toon");
  assert.equal(look3dOf({ look: "nonsense" }), "toon");
});
await check("nobody from another page comes into it", () => {
  const got = settled(ask({ character: "Pu Mao", appearance: "a cap", cast: "abc", formula: "test", voices: { main: { voice: "a" } } as never }));
  assert.deepEqual([got.character, got.appearance, got.cast, got.voices, got.own, got.formula], [undefined, undefined, undefined, undefined, undefined, "skill"]);
});
await check("each look is told its own way, and neither as a cartoon", () => {
  const [toon, inside] = looks.map((look) => scriptPrompt(ask({ look }), ""));
  assert.match(toon, /The fix, two steps/);
  assert.match(inside, /goes into something/);
  for (const one of [toon, inside]) {
    assert.match(one, /It has to be true/);
    assert.match(one, /Khmer characters without spaces/);
    assert.doesNotMatch(one, /Pu Mao|ពូម៉ៅ|twist|joke\./);
  }
});
await check("ideas are asked for as explainers", () => {
  const { idea: _, ...rest } = ask();
  const got = ideasPrompt({ ...rest, wanted: "water pumps" });
  assert.match(got, /short 3D explainer video/);
  assert.match(got, /the true reason/);
  assert.doesNotMatch(got, /the formula's own people/);
});
await check("the brief has the right numbers, keeps the captions clear and names no cartoon skill", () => {
  for (const look of looks) {
    const got = briefFor3d(ask({ look }), 'A "title"', "មួយ។", 23, 690, 102, "x.mp4");
    assert.match(got, /frames 0-689/);
    assert.match(got, /last word is over at frame 588/);
    assert.match(got, /Keep the bottom of the frame clear/);
    assert.match(got, /finish\.sh "A title"/);
    assert.doesNotMatch(got, /cartoon-audio-short|undefined|NaN/);
  }
  assert.match(briefFor3d(ask({ captions: false }), "t", "s", 23, 690, 0, "x.mp4"), /No captions/);
  const state = { id: "a", request: ask(), outName: "a.mp4", frames: 690 } as unknown as Unfinished;
  const how = { carryingOn: false, inSession: false, drawn: 0 };
  assert.match(animationPrompt(state, how), /^Build the 3D explainer/);
  assert.match(animationPrompt({ ...state, request: { ...ask(), style: "toon" } } as Unfinished, how), /^Use the cartoon-audio-short skill/);
});

const dir = await mkdtemp(path.join(tmpdir(), "lesson-"));
const said = (n: number) => ({ fps: 30, duration: n * 3 + 3.4, frames: Math.round((n * 3 + 3.4) * 30), phrases: Array.from({ length: n }, (_, i) => ({ i, text: "x", start: i * 3, end: i * 3 + 2.6 })) });
for (const look of looks)
  await check(`the ${look} kit sets up, draws and makes its sound, even with fewer lines than its example`, async () => {
    const work = path.join(dir, look);
    await mkdir(path.join(work, "work"), { recursive: true });
    await writeFile(path.join(work, "work", "phrases.json"), JSON.stringify(said(3)));
    await setUp3d(work, look, look === "inside" ? "wide" : "tall", () => {});
    const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { cwd: work, env: { ...process.env, DRAW_ON: "gpu" }, stdio: "pipe" }).toString();
    const told = run("node", "tools/render.mjs", "stills/a", "0,100,300", "--scale", "0.2");
    assert.match(told, look === "inside" ? /of 372 in the film, at 384x216/ : /of 372 in the film, at 216x384/);
    run("python3", "audio/audio.py", "--work", "work", "--out", ".");
    assert.ok(["music.wav", "hits.wav", "sfx.wav"].every((name) => existsSync(path.join(work, name))));
    // Setting it up again leaves the film alone.
    await writeFile(path.join(work, "web", "story.ts"), "// mine");
    await setUp3d(work, look, "tall", () => {});
    assert.equal(await readFile(path.join(work, "web", "story.ts"), "utf8"), "// mine");
  });
await check("a look that does not exist is refused", () => {
  assert.throws(() => execFileSync("bash", [path.join(KIT_3D, "tools", "setup.sh"), "common", path.join(dir, "no")], { stdio: "pipe" }));
});
await rm(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : "\nall ok");
process.exit(failed ? 1 : 0);
