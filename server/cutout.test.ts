/** 2D animations: the plan, the people and the picture. Run it with:  tsx server/cutout.test.ts */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { lengthOf, longestFor, scriptPrompt, type CartoonRequest } from "./cartoon.ts";
import { addLook, castList, findCast, readEntry, readFrame, readLook, removeCast, renameCast } from "./castStore.ts";
import { drawFrames } from "./cutout.ts";
import { ANIMALS, animalIn, colour, drawLook, lookPrompt, LookSchema, PU_MAO, styleOf } from "./cutoutLook.ts";
import { breakable, checkPrompt, corrected, partsOf, planPrompt, thingIn, tidyShots, wordsOf, readShots, type Plan } from "./cutoutPlan.ts";
import { translatePrompt } from "./cartoonLanguages.ts";
import type { Timed } from "./cartoonVoice.ts";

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
const said = (i: number, text: string, who?: string): Timed => ({ i, text, start: i, end: i + 0.8, spoken: 0.8, f0: i * 30, f1: i * 30 + 23, ends_sentence: true, ...(who ? { who } : {}) });
const lines = [said(0, "មួយ"), said(1, "ពីរ", "p1"), said(2, "បី"), said(3, "បួន", "main")];
const shot = (over: object) => ({ from: 0, place: "village", time: "day", weather: undefined, camera: "in", on: undefined, people: [], acts: [], shows: [], ...over }) as Parameters<typeof tidyShots>[0][number];
const ask: CartoonRequest = { idea: "a well", voice: { key: "v" } };

await check("a cartoon unless something else was asked for", () => {
  assert.equal(styleOf({}), "toon");
  assert.equal(styleOf({ style: "oil" }), "toon");
  assert.equal(styleOf({ style: "cutout" }), "cutout");
});
await check("a 2D film may be ten minutes and a cartoon still ninety seconds", () => {
  assert.equal(lengthOf({ ...ask, seconds: 600 }), 90);
  assert.equal(lengthOf({ ...ask, style: "cutout", seconds: 600 }), 600);
  assert.equal(longestFor({}), 90);
});
await check("asking for a cartoon's script says what it always said", () => {
  assert.equal(scriptPrompt({ ...ask, seconds: 80 }, ""), scriptPrompt({ ...ask, seconds: 80, style: "cutout" }, ""));
});
await check("shots cover every line once, in order, whatever came back", () => {
  const got = tidyShots([shot({ from: 3 }), shot({ from: 1 }), shot({ from: 1 }), shot({ from: 99 })], 0, 3, new Set(["main", "p1"]), lines);
  assert.deepEqual(got.map((s) => [s.from, s.to]), [[0, 2], [3, 3]]);
});
await check("whoever speaks is in the picture, and nobody who does not exist is", () => {
  const got = tidyShots([shot({ people: [{ who: "ghost", pose: "idle", feel: "neutral" }] })], 0, 3, new Set(["main", "p1"]), lines);
  assert.deepEqual(got[0].people.map((p) => p.who), ["p1", "main"]);
});
await check("a sign with nothing on it is dropped, and one on another shot's line is moved in", () => {
  const got = tidyShots([shot({ shows: [{ line: 9, at: 0, kind: "title", text: "សួស្តី" }, { line: 0, at: 0, kind: "title" }, { line: 0, at: 0, kind: "swap", items: ["a"] }, { line: 0, at: 0, kind: "fall" }] })], 0, 3, new Set(), lines);
  assert.equal(got[0].shows.length, 1);
  assert.equal(got[0].shows[0].line, 3);
});
await check("Khmer is marked where it may be broken, and nothing in it changes", () => {
  const words = "ស្វាយធ្លាក់ត្រូវក្បាល ខ្ញុំហើយ!";
  assert.ok(breakable(words).includes("\u200b"));
  assert.equal(breakable(words).replace(/\u200b/g, ""), words);
  assert.equal(breakable("plain words"), "plain words");
});
await check("a colour is understood however it is written", () => {
  assert.deepEqual(["#F4C430", "f4c430", "#fc3", "Yellow", "rgb(1,2,3)", true].map(colour), ["#f4c430", "#f4c430", "#ffcc33", "#f4c430", undefined, undefined]);
  assert.equal(LookSchema.parse({ top: "f4c430", hair: "plaits" }).top, "#f4c430");
});
await check("an animal is that animal, whatever it was called, and draws without a stitch on", async () => {
  assert.deepEqual(["Cat", "orange cat", "cat-person", "gecko", "Dogs", "unicycle", "caterer", undefined].map(animalIn), ["cat", "cat", "cat", "lizard", "dog", undefined, undefined, undefined]);
  assert.equal(LookSchema.parse({ sex: "man" }).animal, undefined);
  assert.match(lookPrompt("Tom", "an orange cat", false), /never a person in its colours/);
  const { readFileSync } = await import("node:fs");
  const drawn = [...readFileSync("kit/cutout/beasts.py", "utf8").matchAll(/^    "(\w+)":\s+dict\(fur/gm)].map((m) => m[1]);
  assert.deepEqual(drawn, [...ANIMALS]);
  const [cat, man] = await Promise.all([drawLook(LookSchema.parse({ animal: "cat", build: "kid" })), drawLook(LookSchema.parse({ skin: "#e8923a" }))]);
  assert.notEqual(cat, man);
  const socks = LookSchema.parse({ animal: "cat", build: "kid", paws: "white", eyes: "yellow" });
  assert.deepEqual([socks.paws, socks.eyes], ["#f7f4ec", "#f4c430"]);
  assert.notEqual(await drawLook(socks), cat);
});
await check("a thing is found however it was named", () => {
  assert.deepEqual(["mango", "Mangoes", "ripe mangoes", "motorbike", "money bag", "dragon", undefined].map(thingIn), ["mango", "mango", "mango", "moto", "bag", undefined, undefined]);
  const got = readShots([{ from: 0, place: "village", people: [], acts: [], shows: [{ line: 0, at: 0.4, kind: "fall", text: "mango", b: 16 }] }]);
  assert.equal(tidyShots(got, 0, 3, new Set(), lines)[0].shows[0].thing, "mango");
});
await check("what stands in a place is known by its name, and anything else is left out", () => {
  const got = (scenery: unknown) => readShots([{ from: 0, scenery }])[0].scenery;
  assert.deepEqual(got(["Mango trees", "mango_tree", "water jar", "spaceship"]), ["mango tree", "jars"]);
  assert.equal(got("well"), undefined);
});
await check("a tree stands before its fruit falls and after, never in a room, and the fruit stays on the ground", async () => {
  const { execFileSync } = await import("node:child_process");
  const fall = (place: string, thing?: string) => ({ from: 0, to: 0, place, people: [], acts: [], shows: thing ? [{ line: 1, at: 0, kind: "fall", thing, b: 5 }] : [] });
  const shots = [fall("village"), fall("village", "mango"), fall("village"), fall("home", "mango"), fall("village")].map((s, i) => ({ ...s, from: i }));
  const timing = { duration: 5, frames: 150, phrases: Array.from({ length: 5 }, (_, i) => said(i, "x")) };
  const out = JSON.parse(execFileSync("python3", ["-c", "import json,sys;sys.path.insert(0,'kit/cutout');import plan;a=json.load(sys.stdin);print(json.dumps([[s['scenery'],s['lying']] for s in plan.resolve(a['p'],a['t'])['shots']]))"], { input: JSON.stringify({ p: { shots }, t: timing }), encoding: "utf8" }));
  assert.deepEqual(out, [[["mango tree"], []], [["mango tree"], []], [["mango tree"], [["mango", 5]]], [[], []], [["mango tree"], []]]);
});
const resolved = async (shots: object[], pick: string) => {
  const { execFileSync } = await import("node:child_process");
  const timing = { duration: shots.length, frames: 30, phrases: shots.map((_, i) => said(i, "x")) };
  const p = { shots: shots.map((s, i) => ({ from: i, to: i, place: "village", people: [], acts: [], shows: [], ...s })) };
  return JSON.parse(execFileSync("python3", ["-c", `import json,sys;sys.path.insert(0,'kit/cutout');import plan;a=json.load(sys.stdin);print(json.dumps([${pick} for s in plan.resolve(a['p'],a['t'])['shots']]))`], { input: JSON.stringify({ p, t: timing }), encoding: "utf8" }));
};
await check("whoever runs under an umbrella stays under it, on their side, until they step out or the place changes", async () => {
  const p = (who: string, over = {}) => ({ who, pose: "idle", feel: "neutral", ...over });
  const main = p("main", { holding: "umbrella" });
  const got = await resolved([
    { people: [p("p2"), p("p1"), main] },
    { people: [p("p1", { enter: "left" }), main, p("p2", { enter: "right" })], acts: [{ line: 1, at: 0.1, who: "p1", move: "under" }, { line: 1, at: 0.2, who: "p2", move: "under" }] },
    { people: [p("p1"), main, p("p2")], acts: [{ line: 2, at: 0.5, who: "p1", move: "out" }] },
    { people: [p("p1"), main, p("p2")] },
    { place: "home", people: [p("p1"), main, p("p2")] },
  ], "[[p['who'], bool(p['under']), p.get('enter')] for p in s['people']]");
  assert.deepEqual(got[1], [["p2", false, null], ["p1", false, null], ["main", false, null]]);
  assert.deepEqual(got[2], [["p2", true, null], ["main", false, null], ["p1", true, null]]);
  assert.deepEqual(got[3].map((x: unknown[]) => x[1]), [true, false, false]);
  assert.ok(got[4].every((x: unknown[]) => !x[1]));
});
await check("an umbrella covers everybody under it and nobody beside it, in both shapes", async () => {
  const { execFileSync } = await import("node:child_process");
  const code = `
import sys;sys.path.insert(0,'kit/cutout')
import film as F
for shape in ('tall','wide'):
  st=F.Stage(shape,'bottom')
  for kids in (0,1):
    cast={k:F.dressed({'build':'kid' if kids and k in('a','m') else 'adult'}) for k in 'mabc'}
    for n in (1,2,3):
      ids='abc'[:n]
      shot=dict(people=[dict(who=k) for k in ids]+[dict(who='m',holding='umbrella')],acts=[dict(who=k,t=1+i*.1,move='under') for i,k in enumerate(ids)],shows=[])
      folk=F.stand(st,shot,cast)
      for lt in (0,5):
        cx,half,rim,top=next(F.roofs(st,folk,lt))
        assert top>0 and cx-half>-40 and cx+half<st.w+40,(shape,n,lt,cx,half,top)
        for p in folk:
          x=F.along(p,lt)[0]; inside=cx-half<x-75*p['s'] and x+75*p['s']<cx+half and rim<=p['top']
          if lt==0 and p['who']!='m': inside=cx-half<x<cx+half
          assert inside==(lt==5 or p['who']=='m'),(shape,kids,n,lt,p['who'])
`;
  execFileSync("kit/cutout/.venv/bin/python", ["-c", code], { stdio: ["ignore", "pipe", "pipe"] });
});
await check("the coconut the story drops on somebody lands on them, from its own tree", async () => {
  const { execFileSync } = await import("node:child_process");
  const code = `
import sys;sys.path.insert(0,'kit/cutout')
import film as F, scenery
from unittest import mock
for shape in ('tall','wide'):
  st=F.Stage(shape,'bottom'); cast={k:F.dressed({}) for k in 'abc'}
  for who in 'abc':
    shot=dict(people=[dict(who=k) for k in 'abc'],acts=[],shows=[],scenery=['coconut tree'])
    folk=F.stand(st,shot,cast); p=next(q for q in folk if q['who']==who); at=[]
    c=mock.Mock(); c.translate=lambda x,y:at.append((x,y))
    with mock.patch.object(scenery,'fruit'):
      for i in range(1,60): F.falling(c,st,dict(kind='fall',thing='coconut',b=1,t=0,who=who),i/60,folk,shot)
    hit=next(a for a,b in zip(at,at[1:]) if b[1]<a[1])
    assert abs(hit[0]-p['path'][0][1])<40,(shape,who,hit,p['path'])
    assert any(lo*st.w<=at[0][0]<=hi*st.w for lo,hi in scenery.drops('coconut',['coconut tree']))
`;
  execFileSync("kit/cutout/.venv/bin/python", ["-c", code], { stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(thingIn("life jacket"), "lifejacket");
});
await check("a corrected shot takes the place of its own and of no other", () => {
  const plan = tidyShots([shot({ from: 0 }), shot({ from: 2 })], 0, 3, new Set(["main", "p1"]), lines);
  const got = corrected(plan, readShots([{ from: 2, place: "river" }, { from: 1, place: "roof" }]), 0, 3, new Set(["main", "p1"]), lines);
  assert.deepEqual(got.map((s) => [s.from, s.to, s.place]), [[0, 1, "village"], [2, 3, "river"]]);
  assert.deepEqual(got[1].people.map((p) => p.who), ["main"]);
  assert.deepEqual(partsOf(60).map(([a, b]) => b - a + 1), [20, 20, 20]);
  const asked = checkPrompt({ title: "T", language: "Khmer", lines, from: 0, to: 3, names: { main: "Dara" }, shots: plan, again: false });
  for (const part of ["main is Dara", "3. [0.8s, main] បួន", "- pose".slice(2), "under is running in"]) assert.ok(asked.includes(part), part);
});
await check("a name with no other spelling is written as it sounds", () => {
  const to = (name: string) => translatePrompt([{ text: "x", seconds: 1 }], "Khmer", "English", undefined, name);
  assert.match(to("មេស្វាយ"), /way it sounds/);
  assert.match(to("Me Svay (មេស្វាយ)"), /is Me Svay — use exactly/);
});
await check("the words to translate are each named once, and numbers are not", () => {
  const plan = { shots: [{ shows: [{ text: "a", sub: "b", items: ["a", "c"] }, { text: "100" }] }] } as unknown as Plan;
  assert.deepEqual(wordsOf(plan), ["a", "b", "c"]);
});
await check("the plan is asked for with every line and every person", () => {
  const got = planPrompt({ title: "T", language: "Khmer", lines, from: 0, to: 3, free: false, people: [{ key: "main", name: "Dara", about: "calm", look: PU_MAO }, { key: "p1", name: "Srey", about: "a neighbour" }] });
  for (const part of ["0. [0.8s] មួយ", "1. [0.8s, p1] ពីរ", "- main: Dara. calm (drawn already)", "- p1: Srey. a neighbour\n"]) assert.ok(got.includes(part), part);
});
await check("a character is kept, found, renamed and removed apart from the cartoons' own", async () => {
  const before = (await castList()).length;
  const image = await drawLook(PU_MAO);
  const one = await addLook(PU_MAO, { name: "zz", appearance: "zz test look nobody types" }, image);
  try {
    assert.match(one.id, /^flat-/);
    assert.deepEqual(await readLook(one.id), LookSchema.parse(PU_MAO));
    assert.ok((await readFrame(one.id))!.length > 5000);
    assert.equal((await findCast("ZZ test look nobody types", undefined, "cutout"))?.id, one.id);
    assert.equal(await findCast("zz test look nobody types"), null);
    assert.equal((await castList()).length, before);
    assert.equal((await renameCast(one.id, "yy")).name, "yy");
  } finally {
    await removeCast(one.id);
  }
  assert.equal(await readEntry(one.id), null);
});
await check("every place, sign and thing draws, in both shapes, and only missing frames are drawn", async () => {
  const { SCENERY, PLACES, SIGNS, THINGS, POSES, FEELS, MOVES } = await import("./cutoutPlan.ts");
  const dir = await mkdtemp(path.join(tmpdir(), "cutout-"));
  try {
    const n = Math.max(PLACES.length, SIGNS.length, THINGS.length);
    const all = Array.from({ length: n }, (_, i) => said(i, "ពាក្យ", "main"));
    const plan = {
      title: "T", music: "calm", cast: { main: PU_MAO, kid: { sex: "woman", build: "kid", hair: "bun", bottomKind: "dress" }, ...Object.fromEntries(ANIMALS.map((animal, i) => [`a${i}`, { animal, build: i % 2 ? "kid" : "adult" }])) },
      shots: all.map((_, i) => ({
        from: i, to: i, place: PLACES[i % PLACES.length], scenery: [SCENERY[i % SCENERY.length], SCENERY[(i + 3) % SCENERY.length]], time: ["day", "gold", "dusk", "night"][i % 4], weather: [undefined, "rain", "wind"][i % 3], camera: ["in", "out", "left", "right", "close"][i % 5], on: "main",
        people: [{ who: "main", pose: POSES[i % POSES.length], feel: FEELS[i % FEELS.length], holding: THINGS[i], enter: i % 2 ? "left" : undefined }, { who: "kid", pose: "idle", feel: FEELS[(i + 3) % FEELS.length] }, { who: `a${i % ANIMALS.length}`, pose: POSES[(i + 2) % POSES.length], feel: FEELS[i % FEELS.length], holding: THINGS[(i + 9) % n] }],
        acts: [{ line: i, at: 0.3, who: "kid", pose: POSES[(i + 5) % POSES.length], move: MOVES[i % MOVES.length] }],
        shows: [{ line: i, at: 0, kind: SIGNS[i % SIGNS.length], text: breakable("ស្វាយធ្លាក់ហើយ"), sub: "sub", who: "main", thing: THINGS[i], items: ["មួយ", "two"], a: 0, b: 9 }],
      })),
    };
    await writeFile(path.join(dir, "plan.json"), JSON.stringify(plan));
    // One frame of each second is enough to know that nothing in it breaks.
    await writeFile(path.join(dir, "phrases.json"), JSON.stringify({ duration: n, frames: 70, phrases: all.map((l) => ({ ...l, start: l.i * 2 / 30, end: l.i * 2 / 30 + 0.06, spoken: 0.06 })) }));
    for (const shape of ["tall", "wide"] as const) {
      const into = path.join(dir, shape);
      const how = { plan: path.join(dir, "plan.json"), timing: path.join(dir, "phrases.json"), into, shape, captions: "bottom" as const, log: () => {} };
      assert.equal(await drawFrames(how), 70);
      const first = await readFile(path.join(into, "f0000.jpg"));
      await rm(path.join(into, "f0007.jpg"));
      await writeFile(path.join(into, "f0000.jpg"), "kept");
      assert.equal(await drawFrames(how), 70);
      assert.equal(String(await readFile(path.join(into, "f0000.jpg"))), "kept");
      assert.ok(first.length > 20_000);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
if (failed) process.exit(1);
