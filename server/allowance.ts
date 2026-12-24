/**
 * What a job costs against a five-hour window.
 *
 * "How many tokens is a cartoon?" has an easy answer the CLI already prints.
 * "How much of my allowance is that?" has no answer at all from tokens,
 * because nobody publishes the denominator — a window is not a token budget,
 * it is weighted by model, by cache, by time of day, and the number that
 * matters is never the number you counted.
 *
 * So this does not estimate. The CLI emits a `rate_limit_event` carrying the
 * live window — `unifiedWindows.five_hour.utilization`, 0 to 1 — and a job
 * that reads it at the start and at the end has *measured* its own share. An
 * hour of drawing that takes the window from 0.12 to 0.53 cost 41% of a
 * window, and that is a fact rather than a conversion.
 *
 * Two honesty rules the rest of the app depends on:
 *
 *  1. **The window is shared.** Anything else run on this machine while the
 *     film was drawing is inside that 41% too. The wording everywhere says
 *     "while it was drawing", never "this film used exactly".
 *  2. **A window that turned over cannot be subtracted.** A film drawing from
 *     half past one to half past three crosses a reset: the end reading is of
 *     a different window from the start reading, and 0.53 − 0.88 is not a
 *     negative cost, it is a meaningless sum. That case reports no percentage
 *     rather than a wrong one.
 */

import path from "node:path";
import { WORK_DIR } from "./config.ts";
import { readJson, writeJson } from "./dub.ts";

/** A reading of one allowance window, at one moment. */
export interface Window {
  /** How much of it was gone, 0 to 1. */
  used: number;
  /** When it resets, in ms. */
  resets: number;
}

/** The parts of making a film that tokens are spent on, then a short's own. */
export type StepKey =
  | "plan" | "build" | "check" | "frames" | "sound" | "finish" | "other"
  | "outline" | "script" | "retell";

/** What one of them took. See cartoonCost.ts and shortCost.ts. */
export interface Step {
  key: StepKey;
  inTokens: number;
  outTokens: number;
  turns: number;
}

/** What a job did to the allowance, between two readings of it. */
export interface Spent {
  /** Tokens in and out, as the CLI counted them. */
  inTokens: number;
  outTokens: number;
  turns: number;
  /**
   * Share of one five-hour window, 0 to 100 — measured, never converted.
   * Absent when there were not two comparable readings to subtract.
   */
  percent?: number;
  /** The window reset while the job ran, so no single share describes it. */
  spannedReset?: boolean;
  /** What the window read when the job finished, for "how much is left". */
  used?: number;
  resets?: number;
  /** Where the tokens went, adding up to the total. */
  steps?: Step[];
  /** How many of `inTokens` were the conversation so far, read again. */
  reread?: number;
}

/** Pull the five-hour window out of a `rate_limit_event`, if it is in there. */
export function windowIn(event: unknown): Window | null {
  const info = (event as { rate_limit_info?: Record<string, unknown> })?.rate_limit_info;
  const windows = info?.unifiedWindows as Record<string, unknown> | undefined;
  const five = windows?.five_hour as { utilization?: unknown; resetsAt?: unknown } | undefined;
  const used = Number(five?.utilization);
  const resets = Number(five?.resetsAt);
  if (!Number.isFinite(used) || !Number.isFinite(resets)) return null;
  // resetsAt is epoch seconds; everything else in this app is ms.
  return { used, resets: resets < 1e11 ? resets * 1000 : resets };
}

/**
 * Did this event say the allowance is *spent*, rather than just reporting it?
 *
 * The CLI sets `status` to "rejected" on the event the moment a window is
 * exhausted, and the window that did it carries the exact `resetsAt`. That is
 * the signal worth triggering on: it is structured, it names the time, and it
 * does not change when somebody rewords an error message. Matching prose —
 * "usage limit reached" and friends — still happens as a fallback in
 * skill.ts, because a CLI that dies before it can emit an event says so only
 * in words, but this comes first because it is the one that cannot be
 * misread.
 */
export function rejectedIn(event: unknown): { resets?: number; said: string } | null {
  const info = (event as { rate_limit_info?: Record<string, unknown> })?.rate_limit_info;
  if (!info) return null;
  const windows = (info.unifiedWindows ?? {}) as Record<string, { status?: unknown; resetsAt?: unknown }>;
  const named = String(info.rateLimitType ?? "");
  const shut = Object.entries(windows).filter(([, w]) => w?.status === "rejected");
  if (info.status !== "rejected" && !shut.length) return null;

  /*
   * Whose reset time to believe.
   *
   * The window that actually shut, preferring the one the event names — an
   * account can be inside its five-hour window and out of its weekly one, and
   * waiting for the wrong clock means coming back to the same refusal.
   */
  const pick =
    shut.find(([name]) => name === named)?.[1] ??
    shut[0]?.[1] ??
    (windows[named] as { resetsAt?: unknown } | undefined);
  const raw = Number(pick?.resetsAt ?? info.resetsAt);
  const resets = Number.isFinite(raw) ? (raw < 1e11 ? raw * 1000 : raw) : undefined;
  const which =
    shut.find(([name]) => name === named)?.[0] ?? shut[0]?.[0] ?? (named || "allowance");
  return { resets, said: `the ${which.replace(/_/g, "-")} limit is used up` };
}

/**
 * The share of a window between two readings.
 *
 * Returns nothing rather than a guess whenever the subtraction would not mean
 * what it looks like: one reading, no readings, or a window that reset in
 * between.
 */
export function shareOf(from: Window | null, to: Window | null): Pick<Spent, "percent" | "spannedReset"> {
  if (!from || !to) return {};
  if (from.resets !== to.resets) return { spannedReset: true };
  /*
   * Two readings that are the same reading.
   *
   * A job short enough that the window never moved emits one of these events
   * and no more, so `from` and `to` are the same object's worth of data and
   * subtracting them yields a confident nought. "It cost 0% of a window" is a
   * claim; "we did not measure it" is the truth, and they are not the same
   * sentence to somebody deciding what to start next.
   */
  if (from.used === to.used) return {};
  // Clamped at nought: the allowance can fall as old minutes age out of a
  // rolling window, and "this film cost −3%" helps nobody.
  return { percent: Math.max(0, (to.used - from.used) * 100) };
}

/** Add up what two runs of the same film cost. */
export function plus(earlier: Spent | undefined, later: Spent): Spent {
  if (!earlier) return later;
  const percent =
    earlier.percent !== undefined || later.percent !== undefined
      ? (earlier.percent ?? 0) + (later.percent ?? 0)
      : undefined;
  return {
    inTokens: earlier.inTokens + later.inTokens,
    outTokens: earlier.outTokens + later.outTokens,
    turns: earlier.turns + later.turns,
    percent,
    // Either run crossing a reset makes the total a floor rather than a figure.
    spannedReset: earlier.spannedReset || later.spannedReset || undefined,
    used: later.used ?? earlier.used,
    resets: later.resets ?? earlier.resets,
  };
}

/** Tokens as somebody would say them: 3.4M, 812k, 420. */
export function inTokens(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}

/**
 * What a job cost, in one line, or "" when nothing could be measured.
 *
 * One wording, used by the log, the page and the library, so the three cannot
 * drift into describing the same number three ways.
 */
export function said(spent: Spent | undefined): string {
  if (!spent) return "";
  const tokens = `${inTokens(spent.inTokens + spent.outTokens)} tokens`;
  if (spent.spannedReset) {
    return `${tokens} — it ran across an allowance reset, so no single window holds all of it`;
  }
  if (spent.percent === undefined) return tokens;
  const share = spent.percent >= 10 ? Math.round(spent.percent) : Number(spent.percent.toFixed(1));
  const howMany = spent.percent > 0 ? Math.floor(100 / spent.percent) : 0;
  return (
    `${tokens} — about ${share}% of a five-hour window` +
    (howMany >= 2 ? `, so roughly ${howMany} of these in one` : "")
  );
}


/* ── Remembering the last reading ────────────────────────────────────────
 *
 * The figure only ever arrives inside a run, so an engine that has just
 * started knows nothing and cannot ask — asking costs allowance, which is a
 * silly way to find out how much allowance is left. But a five-hour window
 * outlives an engine restart many times over, so the last reading is worth
 * keeping on disk: it is stale by minutes, not by windows.
 */

const file = path.join(WORK_DIR, "allowance.json");
let held: (Window & { at: number }) | null = null;

/** Write down what the allowance just read. */
export async function remember(window: Window): Promise<void> {
  held = { ...window, at: Date.now() };
  await writeJson(file, held).catch(() => {});
}

/**
 * The last reading, or nothing.
 *
 * Nothing once its window has reset: that window is over, and what is known
 * about the one that replaced it is exactly nothing. Reporting the old
 * figure would be worse than silence, because somebody would plan an
 * afternoon around a window that no longer exists.
 */
export async function lastKnown(): Promise<(Window & { at: number }) | null> {
  const saved = held ?? (await readJson<Window & { at: number }>(file));
  if (!saved || !Number.isFinite(saved.used) || !Number.isFinite(saved.resets)) return null;
  held = saved;
  return saved.resets > Date.now() ? saved : null;
}
