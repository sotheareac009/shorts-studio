/** The type of script: every formula takes it, and none chosen changes nothing. */
import assert from "node:assert/strict";
import { scriptPrompt, type CartoonRequest } from "./cartoon.ts";
import { ideasPrompt } from "./cartoonIdeas.ts";
import { readTypes, SCRIPT_TYPES, wantsLaughs } from "./scriptType.ts";

const ask: CartoonRequest = { idea: "a well that sings", seconds: 30, language: "Khmer", voice: { key: "v" } };
const own = { id: "x", name: "Mine", story: "1. Hook\n2. End", people: [] } as unknown as CartoonRequest["own"];
const ways: Partial<CartoonRequest>[] = [
  { formula: "character" }, { formula: "skill" }, { formula: "test" }, { formula: "own", own },
  { style: "cutout" }, { style: "explain3d" },
];

for (const way of ways) {
  const one = { ...ask, ...way };
  const plain = scriptPrompt(one, "");
  for (const none of [undefined, [], ["nonsense"], "funny"])
    assert.equal(scriptPrompt({ ...one, scriptTypes: none as never }, ""), plain);
  for (const type of SCRIPT_TYPES) {
    const got = scriptPrompt({ ...one, scriptTypes: [type] }, "");
    const [head, tail] = plain.split("\n\nAnswer as JSON:");
    assert.ok(got.startsWith(head) && got.endsWith(`\n\nAnswer as JSON:${tail}`), "only added to, before the answer");
    assert.equal(got.match(/chose the type of script/g)?.length, 1);
  }
}
console.log("  ok   every formula takes a type, and without one the prompt is as it was");

assert.deepEqual(readTypes(["science", "easy", "easy", 3]), ["easy", "science"]);
const both = scriptPrompt({ ...ask, scriptTypes: ["science", "funny"] }, "");
assert.ok(both.includes("Funny + Science") && both.includes("all of these at once"));
assert.ok(ideasPrompt({ ...ask, scriptTypes: ["deep"] }).includes("A deep story"), "ideas suit the type too");
assert.equal(new Set(SCRIPT_TYPES.map((one) => scriptPrompt({ ...ask, scriptTypes: [one] }, ""))).size, SCRIPT_TYPES.length);
assert.deepEqual([undefined, ["funny", "deep"], ["deep"]].map(wantsLaughs), [true, true, false]);
console.log("  ok   several go together, ideas follow, and only a funny one is gone over for laughs");
