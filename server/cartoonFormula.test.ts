/**
 * The two ways a story can be told.
 *
 * Choosing the skill's own must leave no trace of the standing character in
 * anything a model is shown, and choosing nothing must change nothing.
 */
import assert from "node:assert/strict";
import { brief, plainIn, scriptPrompt, type CartoonRequest } from "./cartoon.ts";
import { pickCartoonIdeas } from "./cartoonBatch.ts";
import { formulaOf } from "./cartoonCast.ts";
import { translatePrompt } from "./cartoonLanguages.ts";
import { hurryFor, offTalking } from "./cartoonVoice.ts";
import { linesHeard } from "./cartoonHeard.ts";
import { narratorOf, peopleOf, pickedIn, talksIn } from "./cartoonOwn.ts";
import { castOf, longestExchange, MOODS, playersFor, saidLines, scriptOf, tellerOf, voiceOf } from "./cartoonRoles.ts";

const ask: CartoonRequest = {
  idea: "a well that sings", seconds: 25, language: "Khmer", voice: { key: "v" },
  character: "Dara (តារា)", appearance: "a boy in a green shirt",
};
const briefOf = (request: CartoonRequest) => brief(request, "T", "S", 25, 750, "x.mp4", false);

const skill = scriptPrompt({ ...ask, formula: "skill" }, "");
for (const word of ["តារា", "Dara", "ពូម៉ៅ", "Pu Mao", "main character", "proves", "calm"])
  assert.ok(!skill.includes(word), `the skill's script prompt says "${word}"`);
for (const step of ["1. Hook", "2. Setting", "3. Escalation", "4. The pivot", "5. The twist", "Write it in Khmer"])
  assert.ok(skill.includes(step), step);
console.log("  ok   the skill's own script knows nothing of the standing character");

const drawn = briefOf({ ...ask, formula: "skill" });
for (const word of ["Dara", "Pu Mao", "standing character", "recurring", "green shirt", "import { PU_MAO }"])
  assert.ok(!drawn.includes(word), `the skill's brief says "${word}"`);
assert.ok(drawn.includes("## The cast"));
console.log("  ok   and neither does the animator");

assert.ok(scriptPrompt(ask, "").includes("តារា is the main character"));
assert.ok(briefOf({ ...ask, appearance: "" }).includes("import { PU_MAO }"));
assert.equal(scriptPrompt(ask, ""), scriptPrompt({ ...ask, formula: "character" }, ""));
assert.equal(formulaOf({ formula: "nonsense" }), "character");
console.log("  ok   with nothing chosen the channel's own way is unchanged");

const trial = { ...ask, formula: "test" as const };
assert.equal(formulaOf(trial), "test");
assert.ok(scriptPrompt(trial, "").includes("តារា"), "the test formula is about the chosen character");
console.log("  ok   the test formula keeps the character");

const talk = "តារាដាំស្រូវ។\n[ក្មួយ] ពូ! ងាប់ហើយ!\n[តារា] ចាំមើល។\n[Nobody] ហេតុអ្វី? [មេភូមិ]៖ ឈប់ទៅ។\n[អ្នកភូមិ] ហាហា។\nស្រូវដុះ។";
const lines = saidLines(talk, ask.character!);
assert.deepEqual(lines.map((l) => l.who ?? "-"), ["-", "nephew", "main", "-", "chief", "villager", "-"]);
assert.equal(lines[1].text, "ពូ! ងាប់ហើយ!", "a call is one breath with what follows it");
assert.ok(lines.every((l) => !/[\[\]៖]/.test(l.text)), "no name is ever read out");
assert.deepEqual(saidLines(scriptOf(lines, ask.character!, "English"), ask.character!), lines, "and there and back");
console.log("  ok   each line goes to the person named on it, the rest to the narrator");

const voices = { nephew: { key: "young", sex: "man" as const }, villager: { key: "her", sex: "woman" as const } };
const narrator = { key: "n", style: "narrative" };
assert.deepEqual(voiceOf(narrator, voices, "nephew", "surprised"), { key: "young", ...MOODS.surprised });
assert.notEqual(voiceOf(narrator, voices, "nephew").style, "narrative", "somebody talking is not somebody telling a story");
assert.deepEqual(tellerOf(narrator, { ...voices, narrator: { key: "own" } }), { ...narrator, key: "own" }, "the formula's own narrator, read the same way");
assert.equal(tellerOf(narrator, voices), narrator, "or the app's");
assert.deepEqual(voiceOf(narrator, voices), narrator, "the narrator is left as chosen");
assert.equal(voiceOf(narrator, voices).key, "n");
assert.equal(voiceOf(narrator, voices, "chief").key, "n", "nobody is left without a voice");
assert.ok(scriptPrompt({ ...trial, voices }, "").includes("this is a woman"));
console.log("  ok   and is spoken in that person's voice");

assert.ok(briefOf(trial).includes("## Who is speaking"));
assert.ok(!briefOf(ask).includes("Who is speaking") && !briefOf({ ...ask, formula: "skill" }).includes("Who is speaking"));
const asked = translatePrompt([{ text: "a", seconds: 2 }, { text: "b", seconds: 2, who: "nephew" }], "Khmer", "English");
assert.ok(asked.includes("said by the nephew] b") && !translatePrompt([{ text: "a", seconds: 2 }], "Khmer", "English").includes("said by"));
console.log("  ok   only that formula's animator and translator hear about it");

const comma = "Dara, the dreamer";
const moods = saidLines("Hook.\n[ក្មួយ, surprised] ពូ! ម៉េចអញ្ចឹង?\n[Dara, the dreamer, calm] ចាំមើល។\n[Dara, the dreamer] ចាំ។\n[ក្មួយ, dancing] ចាស។", comma);
assert.deepEqual(moods.map((l) => [l.who, l.mood]), [[undefined, undefined], ["nephew", "surprised"], ["main", "calm"], ["main", undefined], ["nephew", undefined]]);
assert.deepEqual(saidLines(scriptOf(moods, comma, "Khmer"), comma), moods, "a mood survives there and back");
const pauses = castOf(moods, narrator, voices).map((one) => one.pause);
assert.ok(pauses[1]! > pauses[2]!, "a dry answer is worth waiting for");
assert.ok(castOf([{ text: "a" }, { text: "b" }], narrator, voices).every((one) => one.pause === undefined), "a narrator alone keeps the usual breath");
for (const formula of ["character", "skill"] as const)
  assert.ok(!/surprised|conversation/.test(scriptPrompt({ ...ask, formula }, "") + briefOf({ ...ask, formula })), `${formula} is untouched`);
assert.equal(offTalking("ពូម៉ៅ! ទាឯណាគេពាក់ស្បែកជើងពូ?", 2), 0);
assert.ok(offTalking("ពូម៉ៅ! ទាឯណាគេពាក់ស្បែកជើងពូ?", 4.5) > 0, "a take that stalled is said again");
assert.equal(offTalking("ដើរលឿនៗទៅ។", 1.3), 0, "a short flat answer may take its time");
assert.equal(offTalking("叔叔你为什么要给鸭子穿鞋子呢", 4), 0, "and a script it cannot judge is left alone");
const duel = saidLines("Hook.\n[ក្មួយ, annoyed] ពូកុំធ្វើ —\n[ពូម៉ៅ, calm] ម៉េច?\n[ក្មួយ] គេសើច!\n[ពូម៉ៅ, calm] … ចុះឯង?\n[មេភូមិ] ឈប់ទៅ។\n[ក្មួយ] អត់ទេ។", "Pu Mao (ពូម៉ៅ)");
assert.deepEqual([duel[1].text, duel[1].cut, duel[4].text, duel[4].beat], ["ពូកុំធ្វើ", true, "ចុះឯង?", true], "the marks are timing, not words");
assert.deepEqual(saidLines(scriptOf(duel, "Pu Mao (ពូម៉ៅ)", "Khmer"), "Pu Mao (ពូម៉ៅ)"), duel);
assert.equal(longestExchange(duel), 4);
const waits = castOf(duel, narrator, voices).map((one) => one.pause);
assert.ok(waits[1] === 0 && waits[3]! > 0.5, "cut in at once, and stare before the best answer");
assert.equal(hurryFor("ពូម៉ៅ! ទាឯណាគេពាក់ស្បែកជើងពូ?", 1.8), 1);
assert.ok(hurryFor("ពូម៉ៅ! ទាឯណាគេពាក់ស្បែកជើងពូ?", 2.4) > 1.05);
console.log("  ok   people talk in a mood, and answer each other in time");

const [plain, own] = pickCartoonIdeas(["a", { idea: "b", script: "s", formula: "skill" }]);
assert.equal(plain.formula, undefined);
assert.equal(own.formula, "skill");
console.log("  ok   a script on a list keeps the way it was told");

const people = {
  chief: { name: "Sok (\u179f\u17bb\u1781)", look: "a tall man in a green hat", code: { constant: "CHIEF", line: `import { HERO as CHIEF } from "./cast_chief";` } },
};
const mixed = { ...voices, chief: { key: "c", sex: "woman" as const, cast: "x" } };
const wrote = scriptPrompt({ ...trial, voices: mixed }, "", people);
assert.ok(wrote.includes("Played by \u179f\u17bb\u1781") && wrote.includes("green hat"), "the writer knows who plays them");
assert.ok(wrote.includes("[\u1798\u17c1\u1797\u17bc\u1798\u17b7] the village chief"), "and the name in brackets stays");
assert.equal(wrote.match(/this is a woman/g)?.length, 1, "a drawing is not overruled by its voice");
const cast = brief({ ...trial, voices: mixed }, "T", "S", 25, 750, "x.mp4", true, people);
assert.ok(cast.includes(`import { HERO as CHIEF } from "./cast_chief";`) && cast.includes("Everyone else but `CHIEF`"));
const usual = await playersFor({ nephew: { key: "n", cast: "usual" }, chief: { key: "c", cast: "gone-long-ago" }, villager: { key: "v" } });
assert.deepEqual(Object.keys(usual), ["nephew"], "a deleted one is designed for the story");
const his = brief(trial, "T", "S", 25, 750, "x.mp4", true, usual);
assert.ok(his.includes("is `PU_MAO`, in every shot") && !his.includes("is not in this film"));
assert.ok(briefOf(trial).includes("is not in this film") && !briefOf(trial).includes("already been drawn. Use the drawings"));
console.log("  ok   the others can be played by somebody already drawn");

const old = { ...ask, formula: "character" as const, voices };
assert.ok(!talksIn(old), "a film from before a voice could be picked is still told by one");
const voiced = { ...ask, formula: "voiced" as const, voices: { nephew: { key: "young" }, narrator: { key: "own" } } };
assert.deepEqual([formulaOf(voiced), talksIn(voiced), pickedIn(voiced)], ["voiced", true, ["nephew"]]);
assert.equal(narratorOf({ ...voiced, voice: narrator }).key, "own");
assert.equal(narratorOf({ ...old, voice: narrator, voices: { narrator: { key: "own" } } }).key, "n");
const wide = scriptPrompt({ ...voiced, language: "Khmer" }, "");
assert.ok(wide.includes("Escalation") && wide.includes("voices of their own: ក្មួយ.") && wide.includes("ក្មួយ speaks at least once"));
const alone = { ...voiced, voices: { narrator: { key: "own" } } };
assert.ok(!talksIn(alone));
assert.equal(scriptPrompt(alone, ""), scriptPrompt(ask, ""), "another narrator tells the same story");
const toldSo = "តារាដាំស្រូវ។\n\nក្មួយសើច ហើយសួរថា ពូធ្វើអីហ្នឹង។\n\nមេភូមិងក់ក្បាល ហើយនិយាយថា ចាំមើលទៅ។";
assert.ok(plainIn(voiced as never, toldSo) && !plainIn(old as never, toldSo));
const spoken = castOf(linesHeard(toldSo, ask.character!, peopleOf(voiced)), narrator, voiced.voices);
assert.deepEqual(spoken.filter((one) => one.who).map((one) => [one.who, one.voice.key]), [["nephew", "young"], ["chief", "n"]]);
console.log("  ok   in the main character's formula only a picked voice makes somebody speak");
