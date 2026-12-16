/**
 * What goes out, where, and when — the half of Facebook and TikTok posting
 * that does not need a browser.
 *
 * The browser half cannot be tested without somebody's real account, so the
 * line between the two is drawn deliberately: everything that decides what
 * will be typed lives in `plan.ts` and is checked here, and `facebook.ts` and
 * `tiktok.ts` only type it. A caption that silently lost its hashtags, or a
 * schedule rounded to a minute a picker does not offer, would look perfectly
 * fine in a log and wrong on the account.
 */
import assert from "node:assert/strict";
import {
  captionFrom,
  checkRun,
  clockParts,
  fitCaption,
  roundMinute,
  timesFor,
  WHERE,
  whyNot,
  wouldDismiss,
  wouldPress,
} from "./plan.ts";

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

console.log("posting to Facebook and TikTok");

/* ── the caption ──────────────────────────────────────────────────────── */

check("the title becomes the first line, because neither has a title box", () => {
  const caption = captionFrom("What Is DHCP?", "Ever wonder who gives your phone its address?", 2200);
  assert.equal(caption, "What Is DHCP?\n\nEver wonder who gives your phone its address?");
});

check("a missing half does not leave a blank line behind", () => {
  assert.equal(captionFrom("Just a title", "", 2200), "Just a title");
  assert.equal(captionFrom("", "Just a body", 2200), "Just a body");
  assert.equal(captionFrom("  ", "  ", 2200), "");
});

check("a caption that fits is left exactly alone", () => {
  const whole = "A short line.\n\n#one #two";
  assert.equal(fitCaption(whole, 2200), whole);
});

check("when it will not fit, the hashtags survive and the middle goes", () => {
  const tags = "#khmer #shorts #learn";
  const caption = fitCaption(`${"word ".repeat(200).trim()}\n\n${tags}`, 120);
  assert.ok(caption.length <= 120, `was ${caption.length}`);
  assert.ok(caption.endsWith(tags), caption);
  assert.ok(caption.includes("…"), "the cut should be visible");
  // And it cut between words, not through one.
  const body = caption.slice(0, caption.indexOf("\n"));
  assert.ok(!/\bwor…/.test(body), body);
});

check("hashtags too long to keep do not push the words out entirely", () => {
  const tags = `#${"tag ".repeat(40).trim().replace(/ /g, " #")}`;
  const caption = fitCaption(`Something worth reading.\n\n${tags}`, 60);
  assert.ok(caption.length <= 60, `was ${caption.length}`);
  assert.ok(caption.startsWith("Something"), caption);
});

check("Khmer, which has no spaces between words, is still cut to length", () => {
  // `lastIndexOf(" ")` finds nothing in a line of Khmer, and the cut has to
  // happen anyway rather than returning the whole thing.
  const khmer = "អ្នកកំពុងហោះលឿនបំផុតទោះអង្គុយនៅស្ងៀមក៏ដោយ".repeat(20);
  const caption = fitCaption(khmer, 100);
  assert.ok(caption.length <= 100, `was ${caption.length}`);
  assert.ok(caption.endsWith("…"));
});

check("a caption is never longer than the platform keeps", () => {
  const long = "x".repeat(10_000);
  for (const where of Object.values(WHERE)) {
    assert.ok(fitCaption(long, where.captionMax).length <= where.captionMax, where.label);
  }
});

/* ── when ─────────────────────────────────────────────────────────────── */

check("a run is spread by the gap it was given", () => {
  const start = Date.parse("2026-12-16T09:00:00");
  const times = timesFor(3, start, 24);
  assert.equal(times.length, 3);
  assert.equal(times[0], start);
  assert.equal(times[1] - times[0], 24 * 3_600_000);
  assert.equal(times[2] - times[1], 24 * 3_600_000);
  // All at once is a gap of nothing, not a special case.
  assert.deepEqual(timesFor(3, start, 0), [start, start, start]);
  assert.deepEqual(timesFor(0, start, 24), []);
});

check("a time that has gone is refused before a browser is opened", () => {
  const now = Date.parse("2026-12-16T09:00:00");
  assert.match(whyNot(now - 1, now, WHERE.tiktok), /already passed/);
  assert.match(whyNot(Number.NaN, now, WHERE.tiktok), /Pick a date/);
});

check("each platform's own window is what it is measured against", () => {
  const now = Date.parse("2026-12-16T09:00:00");
  // Five minutes out: under both floors.
  assert.match(whyNot(now + 5 * 60_000, now, WHERE.tiktok), /15 minutes/);
  assert.match(whyNot(now + 5 * 60_000, now, WHERE.facebook), /20 minutes/);
  // A fortnight out: past TikTok's ten days, inside Facebook's month.
  assert.match(whyNot(now + 14 * 86_400_000, now, WHERE.tiktok), /10 days/);
  assert.equal(whyNot(now + 14 * 86_400_000, now, WHERE.facebook), "");
  // An hour out suits both.
  for (const where of Object.values(WHERE)) {
    assert.equal(whyNot(now + 3_600_000, now, where), "", where.label);
  }
});

check("a run is judged by its first and its last, and says which", () => {
  const now = Date.parse("2026-12-16T09:00:00");
  const hour = 3_600_000;
  assert.equal(checkRun([now + hour, now + 2 * hour], now, WHERE.facebook), "");
  // The first is too soon.
  assert.match(checkRun([now + 60_000, now + hour], now, WHERE.tiktok), /^The first one: /);
  // The first is fine but a daily gap walks the last past TikTok's ten days.
  const daily = timesFor(14, now + hour, 24);
  assert.match(checkRun(daily, now, WHERE.tiktok), /^The last one: .*10 days/);
  assert.equal(checkRun([], now, WHERE.tiktok), "");
  // One post gets a plain sentence rather than "the first one".
  assert.match(checkRun([now + 60_000], now, WHERE.tiktok), /^TikTok will not/);
});

/* ── typing it into somebody else's boxes ─────────────────────────────── */

check("a moment breaks into the parts a date box wants, in local time", () => {
  const at = new Date(2026, 11, 16, 9, 5).getTime();
  const parts = clockParts(at);
  assert.deepEqual(
    { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute },
    { year: 2026, month: 12, day: 16, hour: 9, minute: 5 },
  );
  assert.equal(parts.date, "2026-12-16");
  assert.equal(parts.time, "09:05");
});

check("half past eleven at night does not become the next day", () => {
  // The trap a UTC conversion would fall into, depending on the time zone.
  const parts = clockParts(new Date(2026, 11, 16, 23, 30).getTime());
  assert.equal(parts.date, "2026-12-16");
  assert.equal(parts.time, "23:30");
});

check("minutes are rounded down to one the picker actually offers", () => {
  const at = new Date(2026, 11, 16, 9, 7).getTime();
  const rounded = new Date(roundMinute(at, 5));
  assert.equal(rounded.getMinutes(), 5, "9:07 becomes 9:05");
  assert.equal(rounded.getHours(), 9);
  assert.equal(rounded.getSeconds(), 0);
  // Down, never up: a post may be a moment early, never late past its slot.
  assert.ok(roundMinute(at, 5) <= at);
  // Already on a step, and a step of one, both leave the minute alone.
  assert.equal(new Date(roundMinute(new Date(2026, 11, 16, 9, 10).getTime(), 5)).getMinutes(), 10);
  assert.equal(new Date(roundMinute(at, 1)).getMinutes(), 7);
});

check("rounding keeps a spread run evenly spread", () => {
  const start = new Date(2026, 11, 16, 9, 2).getTime();
  const rounded = timesFor(4, start, 1).map((at) => roundMinute(at, 5));
  for (let i = 1; i < rounded.length; i += 1) {
    assert.equal(rounded[i] - rounded[i - 1], 3_600_000, `gap ${i}`);
  }
});

check("the question that stands in front of a post gets a yes", () => {
  // The one that started this: TikTok's content check is still running, and
  // Post puts up "Continue to post?" with Cancel and Post now. Unanswered,
  // nothing is posted and the panel has no way to know.
  assert.ok(wouldPress("Post now"));
  assert.ok(wouldPress("Post anyway"));
  assert.ok(wouldPress("Publish anyway"));
  assert.ok(wouldPress("Continue"));
  assert.ok(wouldPress("Continue posting"));
  assert.ok(wouldPress("Schedule now"));
  assert.ok(wouldPress("Confirm"));
  assert.ok(wouldPress("Yes, post now"));
  // As they come off a page: ragged whitespace, any case.
  assert.ok(wouldPress("  post   NOW \n"));
});

check("nothing that loses the work is ever pressed", () => {
  // Every one of these sits in a box the same shape as the one above, next
  // to the button that is wanted. Being wrong here costs a video, not a
  // retry — so the list is a list, not a guess at what sounds affirmative.
  for (const never of [
    "Cancel",
    "Discard",
    "Discard post",
    "Delete",
    "Delete draft",
    "Save draft",
    "Not now",
    "Leave page",
    "Go back",
    "Edit post",
    "Yes, discard",
    "Yes, delete it",
    "Continue editing",
    "Report",
    "Learn more",
  ]) {
    assert.equal(wouldPress(never), false, never);
  }
});

check("a notice that only needs closing gets closed", () => {
  // Facebook ends a good upload with "Reel processing", whose Done button
  // does nothing but shut the box. Left open it sits over the composer and
  // the next video in the run opens behind it.
  for (const word of ["Done", "OK", "Okay", "Got it", "Close", "Dismiss"]) {
    assert.ok(wouldDismiss(word), word);
  }
  // Nothing that throws the work away, here either.
  for (const never of ["Cancel", "Discard", "Delete", "Save draft", "Back", "Undo"]) {
    assert.equal(wouldDismiss(never), false, never);
  }
  // And the two lists stay apart: closing a notice agrees to nothing, so
  // "Done" must never stand in for a confirmation.
  assert.equal(wouldPress("Done"), false);
  assert.equal(wouldDismiss("Post now"), false);
});

console.log(failed ? `\n${failed} failed` : "\nall ok");
process.exit(failed ? 1 : 0);
