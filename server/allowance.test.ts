/**
 * What a film is allowed to claim it cost.
 *
 * The number this produces is the one somebody decides their day by — can I
 * start a ninety-second film before lunch, or is that the afternoon gone — so
 * it has to be either right or absent. The failure worth guarding against is
 * not an inaccurate percentage; it is a confident one, built out of two
 * readings that were never comparable.
 */
import assert from "node:assert/strict";
import {
  inTokens,
  plus,
  rejectedIn,
  said,
  shareOf,
  windowIn,
  type Spent,
  type Window,
} from "./allowance.ts";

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

const at = (used: number, resetsSeconds: number): Window => ({ used, resets: resetsSeconds * 1000 });

console.log("reading the window off the CLI");

check("the five-hour window is pulled out of a rate_limit_event", () => {
  // The real shape, copied from a run of `claude -p --output-format stream-json`.
  const event = {
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed_warning",
      rateLimitType: "seven_day",
      utilization: 0.75,
      unifiedWindows: {
        five_hour: { utilization: 0.68, resetsAt: 1797940800 },
        seven_day: { utilization: 0.75, resetsAt: 1798200000 },
      },
    },
  };
  const window = windowIn(event);
  assert.equal(window?.used, 0.68, "the five-hour window, not the seven-day one beside it");
  assert.equal(window?.resets, 1797940800_000, "epoch seconds become ms like everything else here");
});

check("an event with no window in it reads as no window, not as nought", () => {
  assert.equal(windowIn({ type: "rate_limit_event", rate_limit_info: {} }), null);
  assert.equal(windowIn({ type: "result" }), null);
  assert.equal(windowIn(null), null);
  assert.equal(
    windowIn({ rate_limit_info: { unifiedWindows: { five_hour: { utilization: "soon" } } } }),
    null,
    "a figure that is not a figure is not a reading",
  );
});

console.log("\nwhat two readings may be said to mean");

check("a window that did not reset is simply subtracted", () => {
  const got = shareOf(at(0.12, 1000), at(0.53, 1000));
  assert.ok(Math.abs((got.percent ?? 0) - 41) < 0.001, "0.12 to 0.53 is 41% of the window");
  assert.equal(got.spannedReset, undefined);
});

check("a window that reset in between cannot be subtracted at all", () => {
  /*
   * The case: a film drawn from half past one to half past three crosses the
   * reset. The end reading belongs to a different window from the start one,
   * and 0.53 − 0.88 is not a negative cost, it is a meaningless sum.
   */
  const got = shareOf(at(0.88, 1000), at(0.53, 19000));
  assert.equal(got.percent, undefined, "no percentage is better than a wrong one");
  assert.equal(got.spannedReset, true, "and the page is told why there is none");
});

check("one reading, or none, is not a measurement", () => {
  assert.deepEqual(shareOf(null, at(0.4, 1000)), {});
  assert.deepEqual(shareOf(at(0.4, 1000), null), {});
  assert.deepEqual(shareOf(null, null), {});
});

check("an allowance that fell while it ran does not read as a negative cost", () => {
  // A rolling window sheds old minutes, so the figure can drop during a job
  // that used almost nothing.
  assert.equal(shareOf(at(0.4, 1000), at(0.38, 1000)).percent, 0);
});

check("a job too short to move the window says nothing rather than 0%", () => {
  /*
   * Measured on a real four-second run: the CLI emits one rate_limit_event
   * and no more, so the first and last readings are the same reading. "It
   * cost 0% of a window" is a claim about a thing nobody watched.
   */
  assert.deepEqual(shareOf(at(0.76, 1000), at(0.76, 1000)), {});
  assert.equal(said({ inTokens: 40_631, outTokens: 8, turns: 1 }), "41k tokens");
});

console.log("\nadding up a film drawn over several attempts");

const once: Spent = { inTokens: 1_000_000, outTokens: 40_000, turns: 90, percent: 30, used: 0.3, resets: 1000 };

check("a film resumed twice cost all three attempts", () => {
  const total = plus(plus(undefined, once), { ...once, percent: 12, used: 0.42 });
  assert.equal(total.inTokens, 2_000_000);
  assert.equal(total.outTokens, 80_000);
  assert.equal(total.turns, 180);
  assert.equal(total.percent, 42, "30% of one window plus 12% of the next");
  assert.equal(total.used, 0.42, "and the allowance now is the latest reading, not the sum");
});

check("one attempt across a reset makes the whole total a floor", () => {
  const total = plus(once, { inTokens: 5, outTokens: 5, turns: 1, spannedReset: true });
  assert.equal(total.spannedReset, true);
});

check("nothing measured in either attempt stays nothing, rather than becoming 0%", () => {
  const bare = { inTokens: 10, outTokens: 2, turns: 1 };
  assert.equal(plus(bare, bare).percent, undefined, "0% would claim a film was free");
});

console.log("\nsaying it in words");

check("tokens are said the way a person says them", () => {
  assert.equal(inTokens(3_400_000), "3.4M");
  assert.equal(inTokens(812_000), "812k");
  assert.equal(inTokens(420), "420");
});

check("the line carries both numbers and how many fit in a window", () => {
  const line = said(once);
  assert.ok(line.includes("1.0M tokens"), line);
  assert.ok(line.includes("30% of a five-hour window"), line);
  assert.ok(/roughly 3 of these in one/.test(line), line);
});

check("a film that crossed a reset says so instead of naming a share", () => {
  const line = said({ inTokens: 2_000_000, outTokens: 50_000, turns: 9, spannedReset: true });
  assert.ok(!line.includes("%"), "no percentage is claimed");
  assert.ok(/across an allowance reset/.test(line), line);
});

check("a tiny share keeps a decimal rather than rounding away to nought", () => {
  assert.ok(said({ inTokens: 1000, outTokens: 1, turns: 1, percent: 0.4 }).includes("0.4%"));
});

check("nothing measured says nothing at all", () => {
  assert.equal(said(undefined), "");
});

console.log("\nknowing the allowance is spent, not just low");

check("an ordinary reading is not a refusal", () => {
  // Straight from a real run: 68% of the five-hour window gone, still working.
  assert.equal(
    rejectedIn({
      rate_limit_info: {
        status: "allowed_warning",
        rateLimitType: "seven_day",
        utilization: 0.75,
        unifiedWindows: { five_hour: { utilization: 0.68, resetsAt: 1797940800, status: "allowed" } },
      },
    }),
    null,
    "a warning is not a wall — resuming on it would just stop again",
  );
});

check("a refusal is recognised, with the time the window reopens", () => {
  const got = rejectedIn({
    rate_limit_info: {
      status: "rejected",
      rateLimitType: "five_hour",
      unifiedWindows: {
        five_hour: { utilization: 1, resetsAt: 1797940800, status: "rejected" },
        seven_day: { utilization: 0.8, resetsAt: 1798200000, status: "allowed" },
      },
    },
  });
  assert.equal(got?.resets, 1797940800_000, "the reset time, in ms, exactly as the CLI gave it");
  assert.ok(/five-hour limit is used up/.test(got?.said ?? ""), got?.said);
});

check("the clock it waits for is the window that actually shut", () => {
  /*
   * An account can be inside its five-hour window and out of its weekly one.
   * Waiting for the five-hour clock then means coming back in four hours to
   * exactly the same refusal, four more hours from now.
   */
  const got = rejectedIn({
    rate_limit_info: {
      status: "rejected",
      rateLimitType: "seven_day",
      unifiedWindows: {
        five_hour: { utilization: 0.3, resetsAt: 1797940800, status: "allowed" },
        seven_day: { utilization: 1, resetsAt: 1798200000, status: "rejected" },
      },
    },
  });
  assert.equal(got?.resets, 1798200000_000, "the weekly clock, not the five-hour one");
  assert.ok(/seven-day/.test(got?.said ?? ""), got?.said);
});

check("a refusal with no window detail still counts as a refusal", () => {
  // Better to carry on later with a guessed wait than to never carry on.
  const got = rejectedIn({ rate_limit_info: { status: "rejected" } });
  assert.ok(got, "it is still a stop worth waiting out");
  assert.equal(got?.resets, undefined, "and it honestly reports no time");
});

check("an event that is not about rate limits is ignored", () => {
  assert.equal(rejectedIn({ type: "result", is_error: true }), null);
  assert.equal(rejectedIn(null), null);
});

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
