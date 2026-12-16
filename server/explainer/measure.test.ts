/**
 * The numbers a narration is judged by.
 *
 * `listen` needs ffmpeg and a film, so it is not checked here. `judge` is
 * arithmetic, and it is the part that decides whether a film is called
 * right — including the band that three rounds of argument-by-ear produced
 * nothing as useful as.
 */
import assert from "node:assert/strict";
import { judge, SOUNDS_RIGHT, type Reading } from "./measure.ts";

let failed = 0;
function check(what: string, run: () => void) {
  try {
    run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}`);
    console.log(`       ${e instanceof Error ? e.message : String(e)}`);
  }
}

console.log("how a narration is measured");

/** A film built from a list of pauses, all its speech runs the same length. */
const film = (pauses: number[], run = 2.3): Reading => {
  const runs = Array.from({ length: pauses.length + 1 }, () => run);
  const talking = runs.reduce((all, one) => all + one, 0);
  return {
    length: talking + pauses.reduce((all, one) => all + one, 0),
    talking,
    runs,
    pauses,
  };
};

const by = (rows: ReturnType<typeof judge>, what: string) => {
  const row = rows.find((one) => one.what === what);
  assert.ok(row, `nothing measured for ${what}`);
  return row;
};

check("a film with the reference's pauses passes", () => {
  // Its real shape: everything between 0.19 and 0.76, nearly all near 0.4.
  const like = [0.4, 0.38, 0.42, 0.35, 0.5, 0.3, 0.45, 0.4, 0.2, 0.76, 0.4, 0.44];
  const rows = judge(film(like));
  for (const row of rows) assert.ok(row.ok, `${row.what} came out ${row.shown}`);
});

check("the same median with a ragged spread fails, which is the whole point", () => {
  // Median 0.47s either way. One of these sounds steady and one does not,
  // and a check that only looked at the middle would pass both — which is
  // exactly the mistake that sent the narration rules the wrong way.
  const steady = [0.44, 0.46, 0.47, 0.48, 0.5, 0.45];
  const ragged = [0.19, 0.22, 0.47, 0.47, 1.4, 1.89];
  assert.ok(by(judge(film(steady)), "pause, spread").ok, "the steady one was marked wrong");
  const bad = judge(film(ragged));
  assert.equal(by(bad, "pause, median").ok, true, "the medians were meant to match");
  assert.equal(by(bad, "pause, spread").ok, false, "a ragged film passed");
  assert.equal(by(bad, "longest pause").ok, false, "a 1.89s hole passed");
});

check("dead air is caught even when every pause is the same", () => {
  // Evenly spaced two-second holes: steady, and still two thirds silence.
  const rows = judge(film([2, 2, 2, 2, 2, 2]));
  assert.equal(by(rows, "talking").ok, false, "a film that is mostly quiet passed");
});

check("a film with no pauses at all is not called good", () => {
  // Nothing to measure a spread on, so the spread says zero — which must
  // not be allowed to read as "perfectly even".
  const rows = judge({ length: 60, talking: 60, runs: [60], pauses: [] });
  assert.equal(by(rows, "pause, median").ok, false, "a breathless read passed");
});

check("the band still says what it was measured to say", () => {
  // If these drift, the comparison with the reference stops meaning
  // anything — so they are pinned to the film they came from.
  assert.equal(SOUNDS_RIGHT.pauseSpread.most, 0.22, "the spread band moved");
  assert.ok(SOUNDS_RIGHT.pauseMedian.least <= 0.4 && SOUNDS_RIGHT.pauseMedian.most >= 0.4);
  assert.ok(SOUNDS_RIGHT.longest.most >= 0.76, "the reference's own longest pause would fail");
  assert.ok(SOUNDS_RIGHT.talking.least <= 0.86, "the reference's own talking share would fail");
});

console.log(failed ? `\n${failed} failed` : "\nall ok");
process.exit(failed ? 1 : 0);
