/**
 * When a stopped cartoon is picked up again by itself.
 *
 * This is the one place in the app that spends an hour of somebody's
 * allowance without being asked, so what it will and will not do is worth
 * pinning down exactly. Three things could go wrong and all three are
 * expensive: picking up a film that is broken rather than waiting (and
 * breaking again, on a timer, for ever), picking one up before the window has
 * actually reopened (which spends the first minute of the new window on a
 * refusal), and picking the same one up twice over.
 */
import assert from "node:assert/strict";
import { GRACE, MIN_GAP, MOST_TRIES, due, dueAt, waiting, type Pending } from "./cartoonWatch.ts";

let failed = 0;
async function check(what: string, run: () => void | Promise<void>) {
  try {
    await run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}

const now = 1_800_000_000_000;
const minute = 60_000;
const hour = 60 * minute;

const film = (over: Partial<Pending> = {}): Pending => ({
  id: "zzWatch",
  title: "The Frog That Knew",
  stopped: { why: "limit", at: now - hour, resets: now + hour, said: "usage limit reached" },
  ...over,
});

await check("a film stopped by the limit is picked up once the window is back", () => {
  const item = film({ stopped: { why: "limit", at: now - 5 * hour, resets: now - minute, said: "x" } });
  assert.equal(dueAt(item), now - minute + GRACE);
  assert.deepEqual(due([item], now + GRACE), [item]);
});

await check("not a second before the window, and not on the second either", () => {
  const item = film();
  assert.deepEqual(due([item], now), [], "an hour early");
  assert.deepEqual(due([item], now + hour), [], "exactly on the stated time");
  assert.deepEqual(due([item], now + hour + GRACE), [item], "a grace period later");
});

await check("a film you paused is never started again behind your back", () => {
  /*
   * The one promise a pause button makes. A paused film looks exactly like a
   * limited one to everything else — same note, same frames, same Resume —
   * and the only thing keeping the allowance clock's hands off it is this.
   */
  const item = film({
    stopped: { why: "paused", at: now - 9 * hour, resets: now - 8 * hour, said: "you paused it" },
  });
  assert.equal(dueAt(item), 0, "even with a reset time on it, and long past");
  assert.deepEqual(due([item], now + 99 * hour), [], "and still never, a week later");
  assert.deepEqual(waiting([item], now), [], "nor is it reported as waiting for anything");
});

await check("a film that broke for some other reason is left alone", () => {
  const item = film({ stopped: { why: "other", at: now - hour, said: "ffmpeg fell over" } });
  assert.equal(dueAt(item), 0, "trying it again on a timer only breaks it again on a timer");
  assert.deepEqual(due([item], now + 99 * hour), []);
});

await check("a film that was never stopped is not something to pick up", () => {
  assert.equal(dueAt(film({ stopped: undefined })), 0);
});

await check("a refusal that named no time is tried again after a wait, not at once", () => {
  const item = film({ stopped: { why: "limit", at: now, said: "you've hit your limit" } });
  const at = dueAt(item);
  assert.ok(at > now + 10 * minute, `waits a while, not ${(at - now) / minute} minutes`);
  assert.ok(at <= now + hour, "but not so long that half a window is wasted");
});

await check("each attempt that went wrong waits longer than the last", () => {
  const said = { why: "limit" as const, at: now, said: "limit" };
  const gaps = [0, 1, 2, 3].map((tries) => dueAt(film({ stopped: said, auto: { tries } })) - now);
  for (const [i, gap] of gaps.entries()) {
    if (i) assert.ok(gap >= gaps[i - 1], `attempt ${i} waits at least as long as ${i - 1}`);
  }
  assert.ok(gaps[3] > gaps[0], "and the last waits longer than the first");
});

await check("enough failed attempts and it stops offering", () => {
  assert.ok(dueAt(film({ auto: { tries: MOST_TRIES - 1 } })) > 0, "still trying just below the cap");
  assert.equal(dueAt(film({ auto: { tries: MOST_TRIES } })), 0, "and never again at it");
});

await check("one that was told no is never picked up", () => {
  assert.equal(dueAt(film({ auto: { tries: 0, off: true } })), 0);
});

await check("a stale reset time cannot mean now, and now, and now", () => {
  /*
   * The case: the window reopened at two, the machine was asleep until nine,
   * and the attempt at nine failed without writing anything down. Read
   * literally the note says "due seven hours ago", which would start a new
   * attempt every minute for the rest of the day.
   */
  const item = film({
    stopped: { why: "limit", at: now - 9 * hour, resets: now - 7 * hour, said: "x" },
    auto: { tries: 1, at: now - minute },
  });
  assert.equal(dueAt(item), now - minute + MIN_GAP);
  assert.deepEqual(due([item], now), [], "a minute after the last go is too soon");
  assert.deepEqual(due([item], now + MIN_GAP), [item], "ten minutes later is not");
});

await check("the one whose turn came first goes first", () => {
  const soon = film({ id: "a", stopped: { why: "limit", at: 0, resets: now - 3 * hour, said: "x" } });
  const sooner = film({ id: "b", stopped: { why: "limit", at: 0, resets: now - 4 * hour, said: "x" } });
  assert.deepEqual(
    due([soon, sooner], now).map((one) => one.id),
    ["b", "a"],
  );
});

await check("what is still waiting is reported with the time it is waiting for", () => {
  const item = film();
  const [first] = waiting([item, film({ id: "other", stopped: { why: "other", at: now, said: "x" } })], now);
  assert.equal(waiting([item], now).length, 1, "one of the two is waiting on the allowance");
  assert.equal(first.at, now + hour + GRACE);
  assert.deepEqual(waiting([item], now + 2 * hour), [], "and nothing is waiting once its turn has come");
});

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
