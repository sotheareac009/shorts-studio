/**
 * One posting run, watched from the page.
 *
 * Not the render queue. That queue exists because every job in it wants the
 * same GPU and they must not overlap; a browser posting a finished file wants
 * nothing the renderer has, and queueing it behind a twenty-minute render
 * would be absurd. So this keeps its own, much simpler state: one run at a
 * time — there is one browser profile per platform and two windows cannot
 * share it — asked about by the page every second or so.
 */

import { randomUUID } from "node:crypto";
import type { Platform } from "./plan.ts";

/**
 * `unsure` is not a half-measure: it is the difference between "this knows it
 * posted" and "this pressed the button". A run that says done over a question
 * still on screen is worse than one that says look.
 */
export type TargetState = "waiting" | "going" | "done" | "unsure" | "failed" | "stopped";

/** One video on its way to one platform. */
export interface Target {
  file: string;
  platform: Platform;
  caption: string;
  /** When it is set to go public, or absent if it goes now. */
  at?: number;
  state: TargetState;
  /** Where it got to, in a few words. */
  step: string;
  /** Why it failed, when it did. */
  why?: string;
  /** The picture of the page at the moment it failed. */
  shot?: string;
  /** Everything tried for the thing that was not found, for fixing it. */
  tried?: string[];
}

export interface Run {
  id: string;
  started: number;
  status: "running" | "done" | "stopped";
  /** What happened, in order, for the person watching. */
  lines: string[];
  targets: Target[];
}

interface Live extends Run {
  stop: AbortController;
}

let run: Live | undefined;

/** The run on now, or the last one, as the page is allowed to see it. */
export function current(): Run | undefined {
  if (!run) return undefined;
  const { stop: _stop, ...seen } = run;
  return structuredClone(seen);
}

/** Whether something is going on right now. */
export const busy = () => run?.status === "running";

export function begin(targets: Omit<Target, "state" | "step">[]): Live {
  run = {
    id: randomUUID().replace(/-/g, "").slice(0, 16),
    started: Date.now(),
    status: "running",
    lines: [],
    targets: targets.map((one) => ({ ...one, state: "waiting", step: "" })),
    stop: new AbortController(),
  };
  return run;
}

/** A line for the person watching. Timestamps are added by the page, not here. */
export function say(line: string): void {
  if (!run) return;
  run.lines.push(line);
  // A run that somehow goes on forever must not grow without bound.
  if (run.lines.length > 400) run.lines.splice(0, run.lines.length - 400);
}

/** Change one target, found by where it is going and which file it is. */
export function mark(file: string, platform: Platform, patch: Partial<Target>): void {
  const target = run?.targets.find((one) => one.file === file && one.platform === platform);
  if (target) Object.assign(target, patch);
}

/** Ask the run to stop at the next moment it can. */
export function askStop(): boolean {
  if (!run || run.status !== "running") return false;
  run.stop.abort();
  say("Stopping…");
  return true;
}

/** Whether a stop has been asked for. */
export const stopping = () => run?.stop.signal.aborted ?? false;

export function finish(): void {
  if (!run) return;
  run.status = stopping() ? "stopped" : "done";
  for (const target of run.targets) {
    if (target.state === "waiting" || target.state === "going") target.state = "stopped";
  }
}
