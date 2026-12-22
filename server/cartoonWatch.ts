/**
 * Picking an unfinished cartoon back up, by itself, when the allowance is back.
 *
 * Resuming by hand already worked: the note says where the film got to, and
 * pressing Resume pays only for what is left. The trouble is *when*. A film
 * stops forty minutes into an hour of drawing because the five-hour window
 * ran out, and the window comes back at twenty to three in the morning. Being
 * able to carry on is no use to somebody who is asleep; by the time they open
 * the app at nine, six hours of allowance have gone by unused.
 *
 * So the engine waits for the allowance instead of the person. The CLI says
 * when the window reopens — `Claude AI usage limit reached|1766142000` — and
 * that stamp is already on the note. This file is the clock that reads it.
 *
 * ── What it may and may not do ───────────────────────────────────────────
 *
 * Starting an hour of someone's allowance without being asked is not a small
 * thing, so it is fenced:
 *
 *  - only a film that stopped *on the limit*. A film that stopped because
 *    something was actually wrong is left alone, because trying it again on a
 *    timer would simply break again on a timer;
 *  - never while something is still drawing that folder (`stillBusy`), which
 *    is the one way two renderers end up fighting over the same frames;
 *  - never the same film twice inside MIN_GAP, whatever its note claims, so a
 *    run that dies without writing anything down cannot become a loop;
 *  - MOST_TRIES failures for a reason other than the limit and it stops
 *    offering. Hitting the limit again is not one of those — it is the thing
 *    being waited for;
 *  - the whole thing can be turned off, and the setting is on disk rather
 *    than in the window, because the point of it is to work while the window
 *    is shut.
 *
 * Nothing here runs anything. It decides *which* and *when*; the caller knows
 * how to put a job on the queue. That split is also what makes the deciding
 * testable without a renderer.
 */

import path from "node:path";
import { WORK_DIR } from "./config.ts";
import { readJson, writeJson } from "./dub.ts";
import { note, unfinished, workFolder, type Unfinished } from "./cartoonResume.ts";
import { stillBusy } from "./cartoon.ts";
import { openBatches, batchNote, type CartoonBatch } from "./cartoonBatch.ts";

/**
 * A grace period on top of the stated reset time.
 *
 * The clock that says when the window reopens is not this machine's, and
 * asking one second early buys a failure that looks exactly like the first
 * one. A minute and a half is nothing against a five-hour window.
 */
export const GRACE = 90_000;

/**
 * How long to wait when nothing said when the allowance comes back.
 *
 * Not every refusal carries the stamp. Rather than guess at the window, the
 * film is simply tried again later — a resumed film that meets the limit
 * costs a few tokens and comes back with the real reset time on it, so one
 * cheap attempt buys the answer that the message did not give.
 */
const BACKOFF = [15, 30, 60, 60, 60, 60].map((m) => m * 60_000);

/** Never pick the same thing up twice inside this, whatever its note says. */
export const MIN_GAP = 10 * 60_000;

/** Automatic attempts that may fail for a reason other than the limit. */
export const MOST_TRIES = 6;

/** Anything the watcher can pick up: a film, or a list of ideas part way through. */
export type Pending = Pick<Unfinished, "id" | "title" | "stopped" | "auto">;

/**
 * When this should next be picked up, or 0 for never by itself.
 *
 * The whole policy, in one pure function, so it can be checked without a
 * clock or a renderer.
 */
export function dueAt(item: Pending): number {
  const { stopped, auto } = item;
  // Only the allowance. Something that broke will break again on a timer.
  if (!stopped || stopped.why !== "limit") return 0;
  if (auto?.off) return 0;
  if ((auto?.tries ?? 0) >= MOST_TRIES) return 0;

  const tries = Math.min(auto?.tries ?? 0, BACKOFF.length - 1);
  const stated = stopped.resets
    ? stopped.resets + GRACE
    : (auto?.at ?? stopped.at) + BACKOFF[tries];
  // A stated time that has already gone by — a stale note, a machine that
  // slept through the reset — must not mean "now, and now, and now".
  return Math.max(stated, (auto?.at ?? 0) + MIN_GAP);
}

/** Those whose time has come, soonest first. */
export function due<T extends Pending>(items: T[], now: number): T[] {
  return items
    .map((item) => ({ item, at: dueAt(item) }))
    .filter(({ at }) => at > 0 && at <= now)
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item);
}

/** Those still waiting, and when their turn is — for the page to say so. */
export function waiting<T extends Pending>(items: T[], now: number): { item: T; at: number }[] {
  return items
    .map((item) => ({ item, at: dueAt(item) }))
    .filter(({ at }) => at > now)
    .sort((a, b) => a.at - b.at);
}

/* ── The setting ──────────────────────────────────────────────────────────
 *
 * On disk, not in the browser, and not in memory. What it governs happens
 * while nobody is looking at the app — that is the point of it — so it has to
 * survive the app being closed and the engine being restarted.
 */

const settingFile = path.join(WORK_DIR, "cartoon", "auto.json");

/** On unless it was turned off: this is what somebody who read the box wants. */
export async function autoOn(): Promise<boolean> {
  const saved = await readJson<{ on?: boolean }>(settingFile);
  return saved?.on !== false;
}

export async function setAuto(on: boolean): Promise<void> {
  await writeJson(settingFile, { on });
}

/* ── The clock ───────────────────────────────────────────────────────────── */

/** What to do with something whose turn has come. */
export type Start = (item: Pending, kind: "film" | "batch") => void;

/**
 * What is on the queue because of this file.
 *
 * The note is written before the job starts, so a sweep a minute later would
 * not pick the same film again — but only if the note's `at` is read, and a
 * film still waiting its turn in the queue has not written anything new. This
 * is the shorter answer: in flight, leave it alone.
 */
const inFlight = new Set<string>();

export const started = (id: string): boolean => inFlight.has(id);
/** Called when the job this started has ended, however it ended. */
export const ended = (id: string): boolean => inFlight.delete(id);

/**
 * Look once: pick up everything whose time has come, and say what it picked.
 *
 * Returns rather than logs, so a test can see the decision and the caller can
 * tell the person what happened without this file knowing about either.
 */
export async function sweep(start: Start, now = Date.now()): Promise<Pending[]> {
  if (!(await autoOn())) return [];

  const picked: Pending[] = [];
  const films = await unfinished().catch(() => [] as Unfinished[]);
  const lists = await openBatches().catch(() => [] as CartoonBatch[]);

  for (const item of due<Pending>([...films, ...lists.map(asPending)], now)) {
    if (inFlight.has(item.id)) continue;
    const kind: "film" | "batch" = lists.some((list) => list.id === item.id) ? "batch" : "film";
    // Something is still drawing it: an orphaned renderer outliving the engine
    // that started it. Leave it; it will be due again on the next look, and
    // by then there may be a finished film to simply collect.
    if (kind === "film" && (await stillBusy(workFolder(item.id)))) continue;

    /*
     * Written down *before* it starts, not after it fails.
     *
     * The failures worth surviving are the ones that take the process with
     * them. If this is recorded afterwards, a film that kills the engine on
     * startup is picked up again sixty seconds later, for ever.
     */
    const attempts = { tries: (item.auto?.tries ?? 0) + 1, at: now, off: item.auto?.off };
    if (kind === "batch") {
      const list = lists.find((one) => one.id === item.id)!;
      await batchNote({ ...list, auto: attempts });
    } else {
      await note({ ...(films.find((one) => one.id === item.id) as Unfinished), auto: attempts });
    }

    inFlight.add(item.id);
    picked.push(item);
    start(item, kind);
  }
  return picked;
}

/** A list of ideas, seen as the same kind of thing as a half-drawn film. */
const asPending = (list: CartoonBatch): Pending => ({
  id: list.id,
  title: list.title,
  stopped: list.stopped,
  auto: list.auto,
});

let clock: ReturnType<typeof setInterval> | null = null;

/**
 * Start looking, and keep looking.
 *
 * Every minute rather than at the stated time exactly, because the thing this
 * is for is a machine that was asleep: a timer set for 02:40 does not fire on
 * a laptop with its lid shut, and one that fires on waking and compares wall
 * clocks does the right thing whenever it happens to wake. A minute is also
 * nothing — two directory listings.
 */
export function watch(start: Start, every = 60_000): void {
  if (clock) return;
  const look = () => {
    void sweep(start).catch(() => {});
  };
  clock = setInterval(look, every);
  // Don't hold the process open for the sake of a clock.
  clock.unref?.();
  // And once now: the commonest case of all is an engine started by somebody
  // coming back to a film that stopped overnight.
  setTimeout(look, 5_000).unref?.();
}

export function stopWatching(): void {
  if (clock) clearInterval(clock);
  clock = null;
}
