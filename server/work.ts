/**
 * Slow calls, held on this side instead of on an open connection.
 *
 * A script written by opus takes about fifty seconds, and live web research
 * can take several minutes. A browser will not wait that long: WebKit gives a
 * request sixty seconds and then aborts it, which arrives in the interface as
 * a bare "Failed to fetch" — while the work carries on here and finishes
 * perfectly, with nobody listening.
 *
 * So the request returns an id at once, the answer is kept here when it
 * arrives, and the page asks for it every couple of seconds. No connection is
 * open for longer than a moment, and the model can take as long as it likes.
 *
 * It can also be put down and taken up again. A pause stops Claude there and
 * then, so nothing more is spent; what Claude had already answered is kept,
 * and taking it up again asks only for the rest. See `asking` in llm.ts.
 */

import { randomUUID } from "node:crypto";
import { asking, type Answered } from "./llm.ts";

interface Work {
  status: "running" | "paused" | "done" | "error";
  result?: unknown;
  error?: string;
  /** When it ended or was put down. */
  finished: number;
  make: () => Promise<unknown>;
  controller: AbortController;
  /** What Claude has said for it so far. */
  answers: Answered[];
}

const jobs = new Map<string, Work>();
/** Long enough for any answer to be collected, short enough not to pile up. */
const KEEP_MS = 30 * 60_000;
/** A paused one waits for a person, who may have gone to bed. */
const KEEP_PAUSED_MS = 24 * 60 * 60_000;

export function start(make: () => Promise<unknown>): string {
  const id = randomUUID().replace(/-/g, "").slice(0, 16);
  const work: Work = { status: "running", finished: 0, make, controller: new AbortController(), answers: [] };
  jobs.set(id, work);
  run(work);
  sweep();
  return id;
}

function run(work: Work): void {
  const controller = new AbortController();
  Object.assign(work, { status: "running", finished: 0, controller });
  const end = (over: Partial<Work>) => {
    // Put down since: whatever it still came to is not the answer.
    if (work.controller !== controller || controller.signal.aborted) return;
    Object.assign(work, over, { finished: Date.now(), answers: [] });
  };
  asking.run({ signal: controller.signal, before: [...work.answers], answers: work.answers }, work.make).then(
    (result) => end({ status: "done", result }),
    (e: Error) => end({ status: "error", error: e.message }),
  );
}

export function get(id: string): Work | undefined {
  return jobs.get(id);
}

/** Put it down for now. One that has ended meanwhile stays ended. */
export function pause(id: string): Work | undefined {
  const work = jobs.get(id);
  if (work?.status !== "running") return work;
  Object.assign(work, { status: "paused", finished: Date.now() });
  work.controller.abort();
  return work;
}

export function resume(id: string): Work | undefined {
  const work = jobs.get(id);
  if (work?.status === "paused") run(work);
  return work;
}

/** Stop it for good. */
export function drop(id: string): void {
  jobs.get(id)?.controller.abort();
  jobs.delete(id);
}

function sweep(): void {
  const now = Date.now();
  for (const [id, work] of jobs) {
    if (work.finished && now - work.finished > (work.status === "paused" ? KEEP_PAUSED_MS : KEEP_MS)) jobs.delete(id);
  }
}
