/**
 * Choosing between two takes that both came back wrong.
 *
 * The engine answers `ok` or not-`ok`, and for a while that was the whole of
 * the decision: a reroll replaced a failed take only if it was perfect. The
 * film this was measured on shows why that is not enough — a line came back
 * as 20.5 seconds of audio for fifteen syllables, both rerolls were
 * imperfect in some small way, both were deleted, and the ruin shipped.
 */

import assert from "node:assert/strict";
import type { Check } from "../voiceStudio.ts";
import { worseOf, wrongness } from "./voice.ts";

let failed = 0;
function check(what: string, run: () => void) {
  try {
    run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed += 1;
    console.log(`  FAIL ${what}`);
    console.log(`       ${e instanceof Error ? e.message : String(e)}`);
  }
}

const take = (over: Partial<Check>): Check => ({
  ok: false,
  note: "",
  rate: 0.2,
  filmRate: 0.2,
  offPace: 0,
  misread: 0,
  drifted: 0,
  redone: 0,
  ...over,
});

console.log("\nwhich take to keep\n");

check("a take that passed is never called the worse one", () => {
  const good = take({ ok: true });
  const bad = take({ offPace: 3.71 });
  assert.equal(worseOf(bad, good), bad);
  assert.equal(worseOf(good, bad), bad);
  assert.equal(wrongness(good), 0, "a passing take carries wrongness");
});

check("the ruined line loses to a merely imperfect one", () => {
  // The real pair. 371% off pace against 1.5 dB of loudness, which is not
  // even measured here because the mix fixes it.
  const ruin = take({ offPace: 3.71, note: "the scene reads 371% off the film's pace" });
  const nearly = take({ drifted: 1, note: "1 sentence still off the voice" });
  assert.equal(worseOf(ruin, nearly), ruin, "the 20.5-second take would have been kept again");
});

check("pace outweighs a misread, and a misread outweighs drift", () => {
  assert.ok(wrongness(take({ offPace: 1 })) > wrongness(take({ misread: 1 })));
  assert.ok(wrongness(take({ misread: 1 })) > wrongness(take({ drifted: 1 })));
  // Three misread sentences are worse than a tenth off the pace, though —
  // the ranking is a weighting, not a strict order of kinds.
  assert.ok(wrongness(take({ misread: 3 })) > wrongness(take({ offPace: 0.1 })));
});

check("a catastrophe does not swamp the comparison", () => {
  // Capped, so that two hopeless takes are still told apart by their other
  // faults instead of both scoring infinity.
  const a = take({ offPace: 40, misread: 0 });
  const b = take({ offPace: 40, misread: 3 });
  assert.equal(worseOf(a, b), b, "two ruined takes were called equal");
});

check("a missing verdict is not preferred over a real one", () => {
  // An engine too old to check returns nothing. That is not evidence the
  // take is good, so it must not beat a take that was measured and passed.
  const unknown = undefined;
  const bad = take({ offPace: 2 });
  assert.equal(worseOf(bad, unknown), bad, "an unmeasured take lost to a bad one");
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
