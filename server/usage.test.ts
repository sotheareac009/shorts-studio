/**
 * Reading Claude Code's own account of the limits.
 *
 * Run it with:  tsx server/usage.test.ts
 */
import assert from "node:assert/strict";
import { accountIn, limitsIn, resetIn } from "./usage.ts";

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
const now = new Date(2026, 11, 22, 9, 0).getTime();
const at = (...when: [number, number, number, number, number]) => new Date(...when).getTime();

check("the session and the week are read off the report", () => {
  const said =
    "You are currently using your subscription\n\nCurrent session: 81% used · resets Dec 22 at 11:50am (Asia/Phnom_Penh)\n" +
    "Current week (all models): 20% used · resets Dec 28 at 3am (Asia/Phnom_Penh)\n\nLast 24h\n  84%  Start fresh";
  assert.deepEqual(limitsIn(said, now), {
    session: { percent: 81, resets: at(2026, 11, 22, 11, 50) },
    week: { percent: 20, resets: at(2026, 11, 28, 3, 0) },
  });
});
check("a time with no date is the next one to come", () => {
  assert.equal(resetIn("11:50am", now), at(2026, 11, 22, 11, 50));
  assert.equal(resetIn("2am", now), at(2026, 11, 23, 2, 0));
  assert.equal(resetIn("12am", now), at(2026, 11, 23, 0, 0));
  assert.equal(resetIn("12:30pm", now), at(2026, 11, 22, 12, 30));
});
check("a reset in January is next year's", () => {
  assert.equal(resetIn("Jan 2 at 3am", at(2026, 11, 30, 9, 0)), at(2027, 0, 2, 3, 0));
});
check("a session with no reset yet is still a reading", () => {
  assert.deepEqual(limitsIn("Current session: 0% used", now).session, { percent: 0, resets: null });
});
check("a report with no limits in it is not taken for nought", () => {
  assert.deepEqual(limitsIn("Total cost: $0.12", now), { session: null, week: null });
});

check("the account goes by its own name, but only its own", () => {
  const status = JSON.stringify({ loggedIn: true, email: "a@example.com", subscriptionType: "pro" });
  const settings = (emailAddress: string) => JSON.stringify({ oauthAccount: { emailAddress, displayName: "Ann" } });
  assert.deepEqual(accountIn(status, settings("A@example.com")), { name: "Ann", email: "a@example.com", plan: "pro" });
  assert.equal(accountIn(status, settings("b@example.com"))?.name, "a@example.com", "somebody else signed in before");
  assert.equal(accountIn(status, "")?.name, "a@example.com");
  assert.equal(accountIn(JSON.stringify({ loggedIn: false }), settings("a@example.com")), null);
  assert.equal(accountIn("not json", ""), null);
});

process.exit(failed ? 1 : 0);
