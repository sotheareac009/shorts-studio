import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { brief, scriptPrompt, type CartoonRequest } from "./cartoon.ts";
import { pickCartoonIdeas } from "./cartoonBatch.ts";
import { formulaOf } from "./cartoonCast.ts";
import { usesOf } from "./cartoonInUse.ts";
import { translatePrompt } from "./cartoonLanguages.ts";
import { checkOwn, ownList, peopleOf, picturesIn, removeOwn, saveOwn, suggestPrompt, suggestSchema, talksIn, toldPlainly, voiceFor, withMain, withOwn, withSaved, withTelling } from "./cartoonOwn.ts";
import { heardLines, linesHeard, plainOf } from "./cartoonHeard.ts";
import { castOf, playersFor, saidLines, scriptOf } from "./cartoonRoles.ts";

const given = {
  name: "Market fight", story: "1. She sells.\n2. He bargains.", main: "Loud and greedy",
  people: [{ key: "", name: "Auntie (មីង)", about: "Sells fish." }, { key: "p1", name: "សុខ", about: "" }],
};
const own = checkOwn(given);
assert.deepEqual(own.people.map((one) => one.key), ["p2", "p1"], "a key somebody has is never given away");
for (const [bad, why] of [
  [{ ...given, name: " " }, /name/], [{ ...given, story: "" }, /story/],
  [{ ...given, people: [{ name: "" }] }, /every person/],
  [{ ...given, people: [{ name: "Auntie (មីង)" }, { name: "មីង" }] }, /Two people/],
  [{ ...given, people: Array(7).fill({ name: "x" }) }, /At most/],
] as const) assert.throws(() => checkOwn(bad), why);
assert.equal(checkOwn({ ...given, people: [{ name: "a]b[" }] }).people[0].name, "a b", "a name cannot end its own bracket");
console.log("  ok   a formula is tidied, or refused in words");

const dir = await mkdtemp(path.join(os.tmpdir(), "own-"));
try {
  const kept = await saveOwn(given, dir);
  assert.deepEqual(await ownList(dir), [kept]);
  const again = await saveOwn({ ...kept, name: "Renamed" }, dir);
  assert.equal(again.id, kept.id);
  assert.equal((await withSaved({ formula: "own" as const, own: kept }, dir)).own.name, "Renamed", "a page's old copy is not written from");
  const old = { formula: "own" as const, own: { ...kept, narrated: true, story: "As it was" } };
  const now = (await withTelling(old, dir)).own;
  assert.ok(!now.narrated && now.story === "As it was", "how many voices is what is saved now, and the rest is kept");
  const unsaved = { formula: "own" as const, own: { ...kept, id: "own-gone" } };
  assert.equal(await withSaved(unsaved, dir), unsaved);
  await writeFile(path.join(dir, "broken.json"), "{");
  assert.deepEqual((await ownList(dir)).map((one) => one.name), ["Renamed"], "changed in place, and a damaged file loses only itself");
  await assert.rejects(removeOwn("../x", dir));
  await removeOwn(kept.id, dir);
  assert.deepEqual(await ownList(dir), []);
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log("  ok   and kept, changed and deleted");

const ask = { idea: "fish", seconds: 30, language: "Khmer", formula: "own" as const, own, voice: { key: "n" }, character: "Pu Mao (ពូម៉ៅ)",
  voices: { main: { key: "m" }, p2: { key: "a", sex: "woman" as const, cast: "usual" }, p1: { key: "s" } } };
assert.equal(formulaOf(ask), "own");
assert.ok(talksIn(ask) && !talksIn({ formula: "character" }));
assert.throws(() => withOwn({ formula: "own" }), /name/, "one that did not arrive is not quietly another");
const people = peopleOf(ask);
const players = await playersFor(ask.voices, undefined, people);
const wrote = scriptPrompt(ask, "", players);
assert.ok(wrote.includes(own.story) && wrote.includes("[មីង] Sells fish") && wrote.includes("[សុខ]") && wrote.includes("Loud and greedy"));
assert.ok(!/doubt|ក្មួយ\]|village chief/.test(wrote), "nothing of the other formulas");
const lines = saidLines("តោះ។\n[មីង, annoyed] ត្រីថ្លៃណាស់ហ្នឹង!\n[សុខ] បញ្ចុះតម្លៃបន្តិចមក។\n[ពូម៉ៅ, calm] ខ្ញុំទិញទាំងអស់។\n[Nobody] អត់មានទេណា។", ask.character, people);
assert.deepEqual(lines.map((one) => one.who), [undefined, "p2", "p1", "main", undefined]);
assert.deepEqual(castOf(lines, ask.voice, ask.voices).map((one) => one.voice.key), ["n", "a", "s", "m", "n"]);
assert.ok(scriptOf(lines, ask.character, "English", people).includes("[Auntie, annoyed]"));
const drawn = brief({ ...ask }, "T", "S", 30, 900, "x.mp4", false, players);
assert.ok(drawn.includes("`main`, `p2` or `p1`, in the order below") && drawn.includes("[មីង] is `PU_MAO`") && drawn.includes("> 2. He bargains."));
assert.ok(translatePrompt([{ text: "a", seconds: 2, who: "p2" }], "Khmer", "English", "", ask.character, people).includes("said by Auntie]"));
console.log("  ok   its people are written, spoken, drawn and translated as themselves");

const [one, two] = pickCartoonIdeas([{ idea: "a", script: "s", formula: "own", own, voices: ask.voices }, "b"]);
assert.ok(one.formula === "own" && one.own?.name === own.name && one.voices?.p1?.key === "s" && !two.formula);
assert.throws(() => pickCartoonIdeas([{ idea: "a", formula: "own" }]));
console.log("  ok   on a list too");

const kept = { ...own, id: "own-a" };
const film = (title: string, over: object) => ({ title, request: { ...ask, ...over } });
const wait = (over: object, state = "waiting") => ({ title: "A list", settings: { ...ask, own: kept }, ideas: [{ idea: "i", id: "1", state, ...over }] }) as never;
assert.deepEqual(usesOf("own-a", [film("Mine", { own: kept }), film("Other", { own: { ...kept, id: "own-b" } }), film("Usual", { formula: "character", own: kept })], []), ["Mine"]);
assert.deepEqual(usesOf("own-a", [], [wait({})]), ["A list"], "an idea with none of its own has the list's");
assert.deepEqual(usesOf("own-a", [], [wait({ formula: "test" }), wait({}, "done")]), [], "one told another way, or finished, does not need it");
console.log("  ok   one still needed by an unfinished cartoon is known");

// A main character of its own.
const led = checkOwn({ ...given, mainName: "Dara (តារា)", mainLook: "a girl of ten, red dress" });
assert.ok(led.mainName === "Dara (តារា)" && !("mainName" in own), "one saved before there was a choice stays as it was");
assert.throws(() => checkOwn({ ...given, mainName: "មីង" }), /Two people/);
const lead = withMain({ ...ask, own: led, appearance: "a warm old man", cast: "abc" });
assert.deepEqual([lead.character, lead.appearance, lead.cast], ["Dara (តារា)", "a girl of ten, red dress", undefined], "not whoever the page has chosen");
assert.deepEqual(withMain(lead), lead);
const picked: CartoonRequest = withMain<CartoonRequest>({ ...ask, own: led, appearance: "x", voices: { main: { key: "m", cast: "d1" } } });
assert.deepEqual([picked.cast, picked.appearance], ["d1", undefined], "a drawing picked for them brings its own words");
assert.ok(withMain<CartoonRequest>({ ...ask, own: checkOwn({ ...given, mainName: "Dara" }) }).appearance, "never the usual man for want of words");
assert.equal(withMain(ask), ask);
assert.equal(withMain({ ...ask, own: led, formula: "character" as const }).character, ask.character, "nor in another formula");
const theirs = scriptPrompt(lead, lead.appearance ?? "");
assert.ok(theirs.includes("[តារា] the main character") && !/ពូម៉ៅ|Pu Mao/.test(theirs));
console.log("  ok   and it can have a main character of its own");

const asks = suggestPrompt({ idea: "រឿងកំប្លែង", moods: ["Funny", "Sad"], character: "Tola (តុលា)" }, [{ key: "a", describe: "an old man" }, { key: "mine", describe: "" }]);
assert.ok(asks.includes("រឿងកំប្លែង") && asks.includes("Funny, Sad") && asks.includes("a: an old man") && asks.includes("Tola") && !asks.includes("mine:"));
assert.ok(suggestPrompt({ idea: `${"ក".repeat(60_000)}END` }, []).includes("កEND"), "however long the idea is");
const fresh = suggestPrompt({ idea: "a girl who paints" }, []);
assert.ok(fresh.includes("made for this idea") && !/Pu Mao|ម៉ៅ/.test(fresh), "nobody chosen means somebody new, not the usual man");
const good = { name: "N", steps: ["one: a", "two: b", "three: c"], main: "", mainSex: "man", mainVoice: "a", people: [{ name: "មីង", about: "", sex: "woman", voice: "a" }] };
assert.ok(suggestSchema.safeParse(good).success);
assert.ok(!suggestSchema.safeParse({ ...good, people: [good.people[0], good.people[0]] }).success, "what could not be saved is asked for again");
const pair = [{ key: "him", group: "Male" }, { key: "her", group: "Female" }, { key: "mine", group: "My voices" }];
assert.deepEqual([voiceFor("him", "woman", pair), voiceFor("her", "woman", pair), voiceFor("gone", "man", pair), voiceFor("mine", "woman", pair), voiceFor("x", "man", [])], ["her", "her", "him", "mine", ""]);
console.log("  ok   one can be written from an idea, and nobody gets a voice of the other sex");

const seeing = { idea: "", pictures: ["data:image/png;base64,AAAA"] };
assert.deepEqual(picturesIn(seeing), [{ type: "image/png", data: "AAAA" }]);
for (const bad of ["https://x.test/a.png", "data:image/svg+xml;base64,AAAA", "data:image/png;base64,A\nB"])
  assert.throws(() => picturesIn({ idea: "", pictures: [bad] }), /cannot be read/);
assert.throws(() => picturesIn({ idea: "", pictures: Array(5).fill(seeing.pictures[0]) }), /At most 4/);
assert.ok(suggestPrompt(seeing, []).includes('"mainSound"') && !suggestPrompt({ idea: "x" }, []).includes("ound"), "a voice is only made for a face that was seen");
assert.ok(/person in the picture/.test(suggestPrompt(seeing, [])) && /first picture/.test(suggestPrompt({ idea: "x", pictures: ["a", "b"] }, [])), "and they are who the story is about");
assert.ok(!/first picture/.test(suggestPrompt({ idea: "x", pictures: ["a", "b"], character: "Tola" }, [])), "unless somebody was named");
console.log("  ok   a picture can say who is in it");

const told = { ...ask, own: checkOwn({ ...given, narrated: true }) };
assert.ok(told.own.narrated && !("narrated" in own), "kept when chosen, and absent when not");
const story = scriptPrompt(told, "", players);
assert.ok(story.includes(own.story) && story.includes("no brackets") && story.includes("ថា") && !story.includes("own voice is"));
assert.ok(wrote.includes("no brackets") && wrote.includes("begins with their name") && !story.includes("begins with their name"));
assert.equal(
  toldPlainly("មីងសួរថា៖ «ម៉េច?» ហ៎!\n[x]\nសុខ… ទៅ — ហើយ!។", true).replace("[x]\n\n", ""),
  "មីងសួរថា ម៉េច។ ហ៎។\n\nសុខ ទៅ ហើយ។",
);
const heard = saidLines("មីងសួរថា ម៉េចក៏ថ្លៃម្ល៉េះ។\n\nសុខឆ្លើយថា អត់ដឹងទេ។", ask.character, people);
assert.ok(heard.length === 2 && castOf(heard, ask.voice, ask.voices).every((one) => one.voice.key === "n"), "one voice reads it all");
const acted = brief(told, "T", "S", 30, 900, "x.mp4", false, players);
assert.ok(acted.includes("## Who is in it") && acted.includes("[មីង] is `PU_MAO`") && !acted.includes("## Who is speaking"));
assert.ok(brief(told, "T", "[សុខ] បាទ។", 30, 900, "x.mp4", false, players).includes("## Who is speaking"));
console.log("  ok   or one storyteller tells all of it, with nothing in brackets");

const who = (script: string, character = ask.character, all = people) =>
  linesHeard(script, character, all).map((one) => [one.who ?? "-", one.text]);
const plain = "ព្រឹកមួយ នៅផ្សារ មនុស្សអ៊ូអរណាស់។\n\nមីងសើចក្អាកក្អាយ ហើយសួរថា ម៉េចក៏ថ្លៃម្ល៉េះ។ ឮអត់។\n\nសុខដឹងថា មីងកុហក។\n\nមីងដើរមកដល់ សុខក៏ស្រែកថា អូយ ខ្ញុំអត់ទិញទេ។";
assert.deepEqual(who(plain), [
  ["-", "ព្រឹកមួយ នៅផ្សារ មនុស្សអ៊ូអរណាស់។"],
  ["-", "មីងសើចក្អាកក្អាយ ហើយសួរថា"], ["p2", "ម៉េចក៏ថ្លៃម្ល៉េះ។ ឮអត់។"],
  ["-", "សុខដឹងថា មីងកុហក។"],
  ["-", "មីងដើរមកដល់ សុខក៏ស្រែកថា"], ["p1", "អូយ ខ្ញុំអត់ទិញទេ។"],
], "the storyteller to ថា, and then whoever it is about");
assert.deepEqual(linesHeard(plain, ask.character, people).map((one) => one.mood).filter(Boolean), ["teasing", "surprised"]);
assert.deepEqual(castOf(linesHeard(plain, ask.character, people), ask.voice, ask.voices).map((one) => one.voice.key), ["n", "n", "a", "n", "n", "s"]);
assert.equal(plainOf(linesHeard(plain, ask.character, people)).replace(/\s+/g, " "), plain.replace(/\s+/g, " "), "not a word lost");
assert.deepEqual(who(plain.replace(/\n+/g, " ")).map(([one]) => one), ["-", "-", "p2", "-", "p1"], "and near enough in one paragraph");
assert.deepEqual(heardLines("គាត់ឆ្លើយថា អត់ទេ។", ask.character, people), { lines: [{ text: "គាត់ឆ្លើយថា អត់ទេ។" }], nobody: ["គាត់ឆ្លើយថា អត់ទេ។"] }, "nobody is guessed at");
assert.deepEqual(who('Auntie laughed and said, "Buy it now!" Then សុខ whispered, "No."'), [["-", "Auntie laughed and said"], ["p2", "Buy it now!"], ["-", "Then សុខ whispered"], ["p1", "No."]]);
assert.deepEqual(who("[សុខ] បាទ អរគុណណាស់។"), [["p1", "បាទ អរគុណណាស់។"]], "a name in brackets still works");
const laughs = linesHeard("មីងឆ្លើយស្ងប់ៗថា ហាហាហា ឯងនេះកំប្លែងណាស់។", ask.character, people)[1];
assert.ok(laughs.who === "p2" && laughs.mood === "teasing" && laughs.text.startsWith("ហាហាហា"), "a laugh is hers, and sounds like one");
assert.ok(wrote.includes("ហាហាហា"), "and the writer is asked for them");
const voicedBrief = brief(ask, "T", plain, 30, 900, "x.mp4", false, players);
assert.ok(voicedBrief.includes("does not mark whose words") || voicedBrief.includes("not mark whose words"));
console.log("  ok   and people have their own voices in a script that names nobody in brackets");
