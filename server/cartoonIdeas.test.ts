import assert from "node:assert/strict";
import { ideasPrompt, momentsIn, onlyNew, sameIdea, withoutLoops, type IdeasAsk } from "./cartoonIdeas.ts";
import { checkOwn } from "./cartoonOwn.ts";

const own = checkOwn({ name: "Market fight", story: "1. She sells.\n2. He bargains.", main: "Loud", people: [{ key: "p1", name: "Auntie (មីង)", about: "Sells fish." }] });
const ask: IdeasAsk = { formula: "own", own, language: "Khmer", seconds: 30, voice: { key: "n" } as IdeasAsk["voice"] };

const plain = ideasPrompt({ ...ask, wanted: "រឿងត្រី", moods: ["Funny", "Sad"], not: ["The Last Fish"] });
assert.ok(plain.includes("He bargains.") && plain.includes("មីង"), "the chosen formula and its people");
assert.ok(plain.includes("រឿងត្រី") && plain.includes("Funny, Sad") && plain.includes("- The Last Fish"));
assert.ok(!plain.includes("<said>") && plain.includes("the language the film-maker used"));
console.log("  ok   ideas are asked for within the chosen formula");

const empty = ideasPrompt(ask);
assert.ok(empty.includes("Surprise them") && empty.includes("Write them in Khmer") && !empty.includes("How it should feel"));
const seen = ideasPrompt(ask, "", { seconds: 42.4, said: "hello there", frames: 10 });
assert.ok(seen.includes("42 seconds") && seen.includes("hello there") && seen.includes("only the video"));
assert.ok(ideasPrompt(ask, "", { seconds: 5, said: "", frames: 5 }).includes("go by the pictures"));
assert.ok(!ideasPrompt({ ...ask, formula: "character", own: undefined }).includes("He bargains."));
console.log("  ok   from nothing, and from a video with or without speech");

const frogs = "The frogs in the pond go quiet and Pu Mao covers his rice. The neighbours laugh until the rain comes.";
const again = "The frogs in the pond go quiet, so Pu Mao covers all his rice. Neighbours laugh, until the rain comes!";
const pepper = "Pu Mao cooks his rice with turmeric and black pepper. A cousin calls it a waste until his cough is gone.";
assert.ok(sameIdea(frogs, again) && !sameIdea(frogs, pepper) && !sameIdea("a", "a"));
assert.deepEqual(
  onlyNew([{ title: "1", idea: again }, { title: "2", idea: pepper }, { title: "3", idea: pepper }], [frogs]).map((one) => one.title),
  ["2"], "not one they had, and not one twice",
);
const lots = ideasPrompt({ ...ask, not: Array.from({ length: 400 }, (_, n) => `idea ${n} ${"x".repeat(300)}`) });
assert.ok(lots.includes("- idea 399 ") && lots.includes("- idea 100 ") && !lots.includes("- idea 99 "), "the newest, when there are too many");
console.log("  ok   the same idea is not given twice");

assert.ok(/Thai letters/.test(ideasPrompt(ask, "", { seconds: 5, said: "ต่อเนี่ย", frames: 5 })) && !/Thai/.test(seen), "Khmer is often heard as Thai");
assert.equal(withoutLoops("วิ่ง กลับกลับกลับกลับกลับกลับ and so on"), "วิ่ง กลับ and so on");
assert.equal(withoutLoops("no no no, it was good"), "no no no, it was good");
assert.deepEqual(momentsIn(10, 2), [2.5, 7.5]);
assert.equal(momentsIn(600).length, 10);
assert.deepEqual(momentsIn(0.4), [0.2], "a very short one is looked at once");
console.log("  ok   a video is looked at evenly");
