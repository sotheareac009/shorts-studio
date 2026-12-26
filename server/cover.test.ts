/** The parts of a cover that can be checked without a browser. Run: npx tsx server/cover.test.ts */
import assert from "node:assert/strict";
import { CUT, coverFiles, coverPage, coverRules, spread, titleLines, WORDS_AT } from "./cover.ts";

// The words have to be inside the piece TikTok's file is, and its piece inside the picture.
assert.ok(WORDS_AT.tall.top >= CUT.top && WORDS_AT.tall.bottom <= CUT.top + CUT.height);
assert.ok(CUT.top + CUT.height <= 1920);
assert.equal(1080 / CUT.height, 3 / 4);
console.log("  ok   TikTok's piece is 3:4 and has the words in it");

assert.deepEqual(spread(3), [0, 1, 2]);
assert.deepEqual(spread(0), []);
const some = spread(3091);
assert.equal(some.length, 24);
assert.ok(some.every((n, i) => n >= 0 && n < 3091 && (!i || n > some[i - 1])));
console.log("  ok   stills are spread over the film and never outside it");

for (const title of ["ព្រិលធ្លាក់នៅភ្នំពេញ ពីលើដំបូលផ្ទះពូម៉ៅ", "Snow Falls in Phnom Penh From Uncle Mao's Roof", "Hi", ""]) {
  const lines = titleLines(title);
  assert.ok(lines.length <= 3);
  assert.equal(lines.join("").replace(/\s/g, ""), title.replace(/\s/g, ""), "a title loses nothing when it is broken up");
}
console.log("  ok   a title stands in for the words, whole and in at most three lines");

const page = coverPage("/a b/f0001.jpg", { lines: ["<b>", "x & y"], badge: "34°C" }, "tall");
assert.ok(page.includes("&lt;b&gt;") && page.includes("x &amp; y") && page.includes("34°C") && page.includes("/a%20b/"));
assert.ok(!coverPage("/a.jpg", { lines: ["x"] }, "wide").includes('class="badge"'));
console.log("  ok   words are words and not markup, and no badge means none");

for (const shape of ["tall", "wide"] as const) assert.ok(coverRules(shape).join("\n").includes("tools/cover.sh"));
assert.equal(new Set(coverFiles("x")).size, 3);
console.log("cover ok");
