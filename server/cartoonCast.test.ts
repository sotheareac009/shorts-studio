/**
 * What the standing character is guaranteed.
 *
 * Every film on this channel is an episode of the same show, drawn by a model
 * that has never seen the last one. Two things have to survive that: the man
 * has to be built from the kit's own `PU_MAO` rather than from a paragraph, and
 * his name has to be the same name in every language the film is spoken in.
 * These check both, and that naming him does not quietly turn every other
 * character in the film into him.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CARTOON_KIT } from "./config.ts";
import {
  bothNames, bringHero, DEFAULT_CHARACTER, keepHero, lookFor, lookIn, lookRules, nameIn, storyRules,
} from "./cartoonCast.ts";
import { addCast, castMatches, castList, findCast, readEntry, removeCast, renameCast, searchCast } from "./castStore.ts";

let failed = 0;
const ok = (what: string) => console.log(`  ok   ${what}`);
const check = (what: string, run: () => void) => {
  try {
    run();
    ok(what);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
};

console.log("the channel's standing character");

check("a name given in two spellings is spoken in the right one", () => {
  assert.equal(nameIn("Pu Mao (ពូម៉ៅ)", "Khmer"), "ពូម៉ៅ");
  assert.equal(nameIn("Pu Mao (ពូម៉ៅ)", "English"), "Pu Mao");
  assert.equal(nameIn("Pu Mao (ពូម៉ៅ)", "Thai"), "Pu Mao", "a third language takes the Latin one");
});

check("the brackets may be the other way round", () => {
  assert.equal(nameIn("ពូម៉ៅ (Pu Mao)", "Khmer"), "ពូម៉ៅ");
  assert.equal(nameIn("ពូម៉ៅ (Pu Mao)", "English"), "Pu Mao");
});

check("one spelling is used as it is, in every language", () => {
  assert.equal(nameIn("Grandpa Sok", "Khmer"), "Grandpa Sok");
  assert.equal(nameIn("ពូម៉ៅ", "English"), "ពូម៉ៅ");
});

check("an empty name is the channel's own, not a blank", () => {
  assert.equal(nameIn("", "Khmer"), "ពូម៉ៅ");
  assert.equal(nameIn("   ", "English"), "Pu Mao");
  assert.equal(bothNames(""), DEFAULT_CHARACTER);
});

check("the script is told to name him, not to call him 'he'", () => {
  const rules = storyRules(DEFAULT_CHARACTER, "Khmer").join("\n");
  assert.ok(rules.includes("ពូម៉ៅ"), "in Khmer he has his Khmer name");
  assert.ok(!rules.includes("Pu Mao"), "and not both at once");
  assert.ok(/first sentence/.test(rules));
  assert.ok(/never argues/.test(rules), "the escalation has to work around that");
});

check("a renamed character keeps the same character", () => {
  const rules = storyRules("Ta Sok", "English").join("\n");
  assert.ok(rules.includes("Ta Sok"));
  assert.ok(!rules.includes("Pu Mao"), "the default does not leak in beside the chosen name");
  assert.ok(/fifties or sixties/.test(rules), "the man is the channel's; only the name was chosen");
});

check("the look is an import from the kit, not a wardrobe to copy out", () => {
  const look = lookRules(DEFAULT_CHARACTER).join("\n");
  assert.ok(look.includes("PU_MAO"), "the man is one constant the kit exports");
  assert.ok(/import \{ PU_MAO \} from "\.\/toon"/.test(look), "and the brief shows how to get him");
  assert.ok(/Re-typing it is how he drifts/.test(look), "the reason is said, not just the rule");
});

check("the kit really has the man the brief promises", () => {
  // The brief tells the animator `PU_MAO` is there and what it draws. If any
  // of that stops being true, the failure is an hour into a render and looks
  // like a bad model rather than a missing export.
  const toon = readFileSync(path.join(CARTOON_KIT, "web", "toon.ts"), "utf8");
  assert.ok(/export const PU_MAO: Outfit = \{/.test(toon), "toon.ts exports him");
  assert.ok(/o\.hat === "straw"/.test(toon), "and draws the field hat he wears");
  assert.ok(/hatFlag: true,/.test(toon), "and the flag on it");
  assert.ok(/const kramaScarf = \(/.test(toon), "and the krama at his neck");
  assert.ok(/straw\?: string;/.test(toon) && /scarf\?: boolean;/.test(toon), "both are part of an Outfit");
  // The brief describes what PU_MAO draws; a value changed in one place and
  // not the other is exactly the drift these checks exist to catch.
  const look = lookRules(DEFAULT_CHARACTER).join("\n");
  for (const hex of look.match(/#[0-9a-f]{6}/g) ?? [])
    assert.ok(toon.includes(hex), `${hex} is in the brief but not in the kit`);
});

check("only he is the recurring one", () => {
  const look = lookRules(DEFAULT_CHARACTER).join("\n");
  assert.ok(/no second\s*\n?\s*straw hat, no second krama/.test(look), "a film of identical men is the other failure");
});

check("no appearance is the channel's own man, to the letter", () => {
  for (const blank of [undefined, "", "  \n "]) {
    assert.deepEqual(lookRules("Ta Sok", blank), lookRules("Ta Sok"));
    assert.deepEqual(storyRules("Ta Sok", "Khmer", blank), storyRules("Ta Sok", "Khmer"));
  }
});

const GIRL = "A girl of ten, two black plaits, yellow dress";

check("a described character replaces him, rather than joining him", () => {
  const story = storyRules("Srey Mom", "English", GIRL).join("\n");
  assert.ok(story.includes(GIRL));
  assert.ok(!/fifties|\bhe\b|\bhim\b|\bhis\b/i.test(story), "the old man does not leak into the story");
  const look = lookRules("Srey Mom", GIRL).join("\n");
  assert.ok(look.includes(GIRL) && look.includes("web/hero.ts"));
  assert.ok(!/straw|krama|moustache|import \{ PU_MAO/.test(look), "nor into the picture");
});

check("the first film designs the character, and later ones are told not to", () => {
  assert.ok(/design Srey Mom from those words/.test(lookRules("Srey Mom", GIRL, false).join("\n")));
  const again = lookRules("Srey Mom", GIRL, true).join("\n");
  assert.ok(/Do not redesign/.test(again) && !/design Srey Mom from/.test(again));
});

check("a description is one tidy line, of a sane length", () => {
  assert.equal(lookIn(" red\n\n ```shirt``` "), "red shirt");
  assert.ok(lookIn("long ".repeat(500)).length > 2400, "a pasted paragraph is read to its end");
  assert.ok(lookIn("long ".repeat(5000)).length <= 4000);
});

check("the kit has the two places the brief says extras are drawn", () => {
  const toon = readFileSync(path.join(CARTOON_KIT, "web", "toon.ts"), "utf8");
  assert.equal(toon.match(/o\.behind\?\.\(p, at\)/g)?.length, 2, "front view and side view");
  assert.equal(toon.match(/o\.front\?\.\(p, at\)/g)?.length, 2);
  assert.ok(/export type HeadAt/.test(toon));
});

{
  // The promise itself: the same words, two films, one drawing.
  const words = `a test character ${process.pid} ${Date.now()}`;
  const dir = mkdtempSync(path.join(tmpdir(), "cast-"));
  const [one, two] = ["one", "two"].map((name) => path.join(dir, name));
  for (const film of [one, two]) mkdirSync(path.join(film, "web"), { recursive: true });
  const first = await bringHero(one, words);
  writeFileSync(path.join(one, "web", "hero.ts"), "export const HERO = { jacket: '#123456' };");
  const kept = await keepHero(one, words);
  const second = await bringHero(two, `  ${words.toUpperCase()} `);
  const same = existsSync(path.join(two, "web", "hero.ts")) &&
    readFileSync(path.join(two, "web", "hero.ts"), "utf8").includes("#123456");
  const none = await bringHero(two, "");
  // A second drawing of the same words is a second character, not a new first.
  const later = await addCast("export const HERO = { jacket: '#654321' };", { name: "Two", appearance: lookIn(words) });
  const both = (await castList()).filter((entry) => entry.appearance === lookIn(words));
  const older = both.find((entry) => entry.id !== later.id)!;
  const latest = await findCast(lookIn(words));
  const picked = await findCast(lookIn(words), older.id);
  const wordless = await lookFor("", later.id);
  await renameCast(later.id, "  Tola\n (តុលា) ");
  const renamed = await readEntry(later.id);
  const unnamed = await renameCast(later.id, "  ").then(() => "", (e: Error) => e.message);
  check("a character can be named afterwards, and keeps everything else", () => {
    assert.equal(renamed?.name, "Tola (តុលា)");
    assert.deepEqual({ ...renamed, name: "" }, { ...later, name: "" });
    assert.match(unnamed, /name/i);
  });
  await removeCast(later.id);
  const after = await findCast(lookIn(words), later.id);
  const again = await keepHero(one, `${words} x`, "", later.id);
  await removeCast(older.id);
  const gone = await findCast(lookIn(words));
  const escape = await readEntry("../cartoons/x");
  check("every drawing is kept; the picked one wins, then the latest", () => {
    assert.equal(both.length, 2);
    assert.equal(latest?.id, later.id);
    assert.equal(picked?.id, older.id);
    assert.equal(wordless, lookIn(words), "a picked one brings its own words");
  });
  check("a deleted one is gone, and a film still finds the other", () => {
    assert.equal(after?.id, older.id);
    assert.equal(again, false, "a finishing film does not bring a deleted character back");
    assert.equal(gone, null);
    assert.equal(escape, null, "an id is a name, not a path");
  });
  rmSync(dir, { recursive: true, force: true });
  check("the same words give the next film the same drawing", () => {
    assert.equal(first, false, "nobody has drawn them yet");
    assert.ok(kept && second && same);
    assert.equal(none, false, "and no words means no hero file");
  });
}

check("somebody is found by any part of the name or the words, Khmer included", () => {
  const him = { name: "ធនញ្ជ័យ King", appearance: "A thin boy, red Krama" };
  for (const text of ["ធនញ្ជ", "king", "KRAMA red", " boy  thin ", "ធន\u200bញ្ជ័យ"]) assert.ok(castMatches(him, text), text);
  for (const text of ["ពូម៉ៅ", "king blue", "rama", "hin"]) assert.ok(!castMatches(him, text), text);
  const sleepy = { name: "Sleepy", appearance: "looking like a king" };
  assert.deepEqual(searchCast([sleepy, him], "king"), [him, sleepy], "a name comes before a description");
  assert.ok(!castMatches({}, "x"), "nor does nobody match something");
});

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
