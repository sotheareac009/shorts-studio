/**
 * Where a narration line goes when it does not fit its beat.
 *
 * A short is cut to its voice — the scene lasts as long as the take — so a
 * line can never run into the next one. An explainer is the other way round:
 * the film is already rendered and the voice has to fit the picture. That
 * difference is invisible at thirty seconds and shows up at three minutes,
 * where there are fifty beats for a long take to collide with.
 *
 * Measured by probing the take wavs of the two narrations on disk that still
 * have them — 32 lines; the three older ones saved no take lengths at all —
 * one line was mixed in 0.45s over its neighbour with nothing anywhere
 * saying so, and two more were sped up when there was silence sitting unused
 * in front of them.
 *
 * These checks pin down the order of the fix: take the silence in front of
 * the line, then tighten, and if it still does not fit, say so. The numbers
 * in the last two checks are those real lines.
 */
import assert from "node:assert/strict";
import { placeWithSlack, placement } from "./voice.ts";

/** The cap in voice.ts, written out here so a change to it fails loudly. */
const TIGHTEST_SEEN = 1.2;

let failed = 0;
function check(what: string, run: () => void) {
  try {
    run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}

console.log("fitting a narration line to the picture it was written for");

check("a line that fits is left exactly where it was written", () => {
  const p = placement(10, 3, 20, 8);
  assert.equal(p.at, 10, "it was moved");
  assert.equal(p.tempo, 1, "it was sped up for no reason");
  assert.equal(p.over, 0);
});

check("a line a little too long starts a little early, at its own speed", () => {
  // Beat at 10s, the next at 14s: 3.85s of room for a 4.2s take.
  const p = placement(10, 4.2, 14, 6);
  assert.ok(p.at < 10 && p.at > 9.2, `moved to ${p.at}`);
  assert.equal(p.tempo, 1, "tightened when there was silence to use instead");
  assert.equal(p.over, 0);
});

check("it is never pulled further back than it needs", () => {
  const p = placement(10, 4.2, 14, 0);
  // 0.35s over, so 0.35s back — not the whole 0.75s it was allowed.
  assert.ok(Math.abs(p.at - 9.65) < 0.01, `moved to ${p.at}`);
});

check("it never starts before the line before it has stopped speaking", () => {
  // The line before ends at 9.9s, so there is no silence to take.
  const p = placement(10, 6, 14, 9.9);
  assert.ok(p.at >= 10, `started at ${p.at}, over the previous line`);
  assert.ok(p.tempo > 1, "it had to tighten and did not");
});

check("it is never pulled more than three quarters of a second off its beat", () => {
  const p = placement(10, 30, 14, 0);
  assert.ok(p.at >= 9.25 - 0.001, `moved to ${p.at}`);
});

check("the first line is never pulled before the film starts", () => {
  const p = placement(0.3, 9, 4, 0);
  assert.ok(p.at >= 0, `started at ${p.at}`);
});

check("silence first, then tightening, and only as much as is left", () => {
  // 5.5s take, beat at 10, next at 14 (3.85s of room), 0.75s to borrow.
  const p = placement(10, 5.5, 14, 0);
  assert.ok(Math.abs(p.at - 9.25) < 0.01, `moved to ${p.at}`);
  // 4.6s of room once moved, so 5.5/4.6 — well under the cap.
  assert.ok(p.tempo > 1.19 && p.tempo <= 1.2, `tempo ${p.tempo}`);
  assert.ok(Math.abs(p.room - 4.6) < 0.01, `room ${p.room}`);
});

check("tightening stops at a fifth faster, however long the take is", () => {
  const p = placement(10, 20, 14, 0);
  assert.equal(p.tempo, 1.2, `tempo ${p.tempo}`);
});

check("a line that still does not fit says by how much", () => {
  const p = placement(10, 20, 14, 0);
  // 20s at 1.2x is 16.7s in 4.6s of room.
  assert.ok(p.over > 11, `over by ${p.over}`);
});

check("a beat with nothing after it still gets room to breathe", () => {
  // The next beat is immediately behind this one.
  const p = placement(10, 0.7, 10.2, 0);
  assert.equal(p.tempo, 1, "squeezed a line into nothing");
  assert.equal(p.over, 0);
});

check("a real line with silence in front of it is no longer sped up at all", () => {
  // Line 3 of the 90-second film: a 4.18s take in a 3.85s window, which used
  // to be played 9% fast with a third of a second of silence going spare.
  const p = placement(8.5, 4.18, 12.5, 7.5);
  assert.equal(p.tempo, 1, `still tightened to ${p.tempo.toFixed(2)}`);
  assert.ok(Math.abs(p.at - 8.17) < 0.02, `starts at ${p.at.toFixed(2)}`);
  assert.equal(p.over, 0);
});

check("a real line in a dense passage still cannot fit, and says so", () => {
  // Line 12 of the same film: a 4.08s take in a 2.95s window, with line 11
  // speaking right up to its beat, so there is no silence to borrow. It is
  // too many words for the beat — only a shorter line fixes it — and the
  // point of this check is that the arithmetic admits it instead of mixing
  // the line in over its neighbour.
  const p = placement(41.2, 4.08, 44.3, 41.1);
  assert.equal(p.at, 41.2, "it moved into the line before it");
  assert.equal(p.tempo, TIGHTEST_SEEN, `tempo ${p.tempo}`);
  assert.ok(Math.abs(p.over - 0.45) < 0.02, `over by ${p.over.toFixed(2)}s`);
});

check("a three-minute narration of fifty lines places every one of them", () => {
  // Beats every 3.5s, takes a touch longer than their beats throughout —
  // the shape that made the one real overlap, repeated fifty times.
  let end = 0;
  let over = 0;
  for (let i = 0; i < 50; i++) {
    const at = 3 + i * 3.5;
    const p = placement(at, 3.6, at + 3.5, end);
    assert.ok(p.at >= end - 0.001, `line ${i + 1} starts before line ${i} ends`);
    over += p.over;
    end = p.at + Math.min(3.6, p.room);
  }
  assert.equal(over, 0, `${over.toFixed(1)}s of overlap across the narration`);
  assert.ok(end < 180, `the narration ran to ${end.toFixed(1)}s`);
});

/*
 * The sign-off, which is the one line the viewer is asked to act on.
 *
 * A real three-minute lesson wrote it at 176.3s of 180 — 3.7 seconds of film
 * for a take that came back at 4.73. The ordinary pull limit is 0.75s, which
 * left it 0.43s short, so the fit came out of tempo: the closing ask played
 * 10% fast. The room was there — the line before it finished at 174.78 — and
 * the end card it plays over holds still, so there is no beat to protect.
 */
check("the last line moves back rather than being sped up", () => {
  const p = placement(176.3, 4.727, 180, 174.78, 3);
  assert.equal(p.tempo, 1, "the sign-off was still tightened");
  assert.ok(Math.abs(p.at - 175.123) < 0.01, `started at ${p.at}`);
  assert.equal(p.over, 0, "it does not run past the film");
  assert.ok(p.at + 4.727 <= 180, "it ends inside the video");
});

check("the ordinary limit would have sped that line up", () => {
  // Why the extra room is a parameter and not a new constant for every line:
  // with the default, this is the behaviour that shipped.
  const p = placement(176.3, 4.727, 180, 174.78);
  assert.ok(p.tempo > 1.09 && p.tempo < 1.11, `tempo ${p.tempo}`);
});

check("a late sign-off is absorbed, up to the end card's own length", () => {
  // Three seconds of pull is the end card: beyond that the ask would begin
  // before the card it belongs to, over the lesson's last step, which is
  // worse than a touch of tempo. For a 4.73s take the limit works out at
  // 178.1s — comfortably past the 170s the writer is now told to aim for.
  for (const at of [176.3, 177.5, 178]) {
    const p = placement(at, 4.73, 180, 174.78, 3);
    assert.equal(p.tempo, 1, `written at ${at}s, tempo ${p.tempo}`);
    assert.ok(p.at + 4.73 <= 180.01, `written at ${at}s, ends ${p.at + 4.73}`);
  }
  // Later than that and it tightens rather than jumping the card, and it is
  // still inside the film either way.
  const late = placement(179, 4.73, 180, 174.78, 3);
  assert.ok(late.tempo > 1, "a line written past the card should tighten");
  assert.ok(late.tempo <= 1.2, `tempo ${late.tempo} is past the cap`);
  assert.ok(late.at >= 176 - 1e-9, "it should not start before the end card");
});

check("the extra room never lets it speak over the line before it", () => {
  // Three seconds of pull with a line that ended 0.4s ago must still wait.
  const p = placement(176.3, 4.727, 180, 175.9);
  const q = placement(176.3, 4.727, 180, 175.9, 3);
  for (const [name, r] of [["default", p], ["last line", q]] as const) {
    assert.ok(r.at >= 175.9 + 0.1 - 1e-9, `${name} started at ${r.at}, over the previous line`);
  }
  // No room left, so it says so rather than pretending it fitted.
  assert.ok(q.tempo > 1, "a genuinely impossible line should still tighten");
});

check("a bigger pull changes nothing for a line that already fits", () => {
  const fits = placement(8.5, 4.18, 14.5, 7.5);
  const same = placement(8.5, 4.18, 14.5, 7.5, 3);
  assert.deepEqual(same, fits, "the extra room moved a line that did not need it");
});

check("the film's spare seconds are spent before the voice is sped up", () => {
  // The two real lines from the three-minute lesson that were played 13.6%
  // fast. Line 8: written for 42.7s, the take came out 10.27s, the next line
  // was written for 51.9s, and the line before it had finished at 42.61 — so
  // there was nothing to pull back into and tempo was the only way out.
  const squeezed = placement(42.7, 10.27, 51.9, 42.61);
  assert.ok(squeezed.tempo > 1.1, `it used to tighten, got ${squeezed.tempo}`);

  // With the film's own unused seconds available it keeps its speed instead,
  // and says how many it took.
  const given = placeWithSlack(42.7, 10.27, 51.9, 42.61, 0.75, 6);
  assert.equal(given.tempo, 1, `still tightened, at ${given.tempo}`);
  assert.ok(given.granted > 1.1 && given.granted < 1.6, `took ${given.granted}s`);
  // It keeps its own written beat, which is 0.09s after the line before it
  // finished. The 0.1s gap is the floor for a line *pulled* earlier than it
  // was written, not for one sitting where the writer put it.
  assert.equal(given.at, 42.7, `moved to ${given.at} when it did not need to`);
  assert.ok(given.at >= 42.61, "it started over the line before it");

  // The other one: line 26, written for 151.1s, an 11.21s take, next at
  // 161.1s, previous finished 150.97.
  const two = placeWithSlack(151.1, 11.21, 161.1, 150.97, 0.75, 6);
  assert.equal(two.tempo, 1, "the second squeezed line still tightens");
  assert.ok(two.granted > 1.2 && two.granted < 1.7, `took ${two.granted}s`);
});

check("a line that fits takes none of the slack", () => {
  // Every line of that lesson but two. Nothing may be spent on them, or the
  // narration would walk away from the picture for no reason at all.
  const fits = placeWithSlack(8.5, 4.18, 14.5, 7.5, 0.75, 6);
  assert.equal(fits.granted, 0, "slack spent on a line that did not need it");
  assert.deepEqual({ ...fits, granted: undefined }, { ...placement(8.5, 4.18, 14.5, 7.5), granted: undefined });
});

check("with no slack left it behaves exactly as it did before", () => {
  // The budget runs out, and the fallback has to be the old behaviour rather
  // than a line mixed in over its neighbour.
  for (const budget of [0, 0.04]) {
    const dry = placeWithSlack(42.7, 10.27, 51.9, 42.61, 0.75, budget);
    assert.equal(dry.granted, 0, `granted ${dry.granted} from a budget of ${budget}`);
    assert.equal(dry.tempo, placement(42.7, 10.27, 51.9, 42.61).tempo, "it stopped tightening");
  }
});

check("slack cannot buy room a line is short of at its start", () => {
  // A line crowded by the one before it is short of room *before* it, and no
  // number of seconds after it can help: 1.5s of film for a 5s take, with the
  // previous line ending only a moment ago. It must not quietly take the
  // budget and tighten anyway.
  const crowded = placeWithSlack(100, 5, 101.5, 99.9, 0.75, 6);
  assert.ok(crowded.granted > 0 || crowded.tempo > 1, "it neither took room nor tightened");
  if (crowded.granted > 0) assert.equal(crowded.tempo, 1, "it took the room and tightened anyway");
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
