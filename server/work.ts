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
 */

import { randomUUID } from "node:crypto";

interface Work {
  status: "running" | "done" | "error";
  result?: unknown;
  error?: string;
  finished: number;
}

const jobs = new Map<string, Work>();
/** Long enough for any answer to be collected, short enough not to pile up. */
const KEEP_MS = 30 * 60_000;

export function start(job: Promise<unknown>): string {
  const id = randomUUID().replace(/-/g, "").slice(0, 16);
  jobs.set(id, { status: "running", finished: 0 });
  job.then(
    (result) => jobs.set(id, { status: "done", result, finished: Date.now() }),
    (e: Error) => jobs.set(id, { status: "error", error: e.message, finished: Date.now() }),
  );
  sweep();
  return id;
}

export function get(id: string): Work | undefined {
  return jobs.get(id);
}

function sweep(): void {
  const now = Date.now();
  for (const [id, work] of jobs) {
    if (work.finished && now - work.finished > KEEP_MS) jobs.delete(id);
  }
}
