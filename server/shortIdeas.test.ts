import assert from "node:assert/strict";
import { checkShortIdeas, shortIdeasPrompt } from "./shortIdeas.ts";

const ask = checkShortIdeas({ seconds: 60, tone: "Funny and light", language: "Khmer" });
const plain = shortIdeasPrompt({ ...ask, wanted: "កាហ្វេ", moods: ["Funny"], not: ["Why ants walk in lines: they follow a smell."] });
assert.ok(plain.includes("60-second") && plain.includes("Tone: Funny and light") && plain.includes("កាហ្វេ"));
assert.ok(plain.includes("- Why ants walk in lines") && plain.includes("many are videos") && plain.includes("the language they used"));
assert.ok(!/formula|cartoon/i.test(plain), "nothing about cartoons in it");
console.log("  ok   ideas for a short follow its length and tone");

const empty = shortIdeasPrompt(ask);
assert.ok(empty.includes("Surprise them") && empty.includes("Write them in Khmer") && !empty.includes("<had>") && !empty.includes("How it should feel"));
const seen = shortIdeasPrompt(ask, { seconds: 12, said: "hello", frames: 10 });
assert.ok(seen.includes("12 seconds") && seen.includes("<said>\nhello") && seen.includes("only the video"));
console.log("  ok   from nothing, and from a video");

assert.deepEqual(checkShortIdeas({ seconds: 9000 }), { seconds: 300, tone: "Clear and confident", language: "Khmer" });
assert.throws(() => checkShortIdeas({ moods: "Funny" }), /could not be read/);
console.log("  ok   what is sent is kept within bounds");
