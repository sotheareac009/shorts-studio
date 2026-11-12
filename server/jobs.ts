/**
 * The render queue: one job at a time, with its log fanned out over SSE.
 *
 * One at a time is not a limitation to lift later. A render is bound by the
 * voice engine, which is a single model on one GPU and refuses to be used
 * twice at once; running two renders would not halve the wall clock, it would
 * interleave two queues behind the same model and make both slower.
 *
 * Every job keeps its whole log, so a browser that connects late — or
 * reconnects — is sent everything from the beginning rather than joining
 * halfway through with no idea what happened.
 */

import { randomUUID } from "node:crypto";
import { render, type RenderRequest, type RenderResult } from "./render.ts";

export type JobStatus = "queued" | "running" | "done" | "error";

export interface Job {
  id: string;
  title: string;
  status: JobStatus;
  lines: string[];
  /** 0–1, from the stage headings the pipeline logs. */
  progress: number;
  result?: RenderResult;
  error?: string;
  created: number;
  controller: AbortController;
}

type Listener = (event: string, data: unknown) => void;

const jobs = new Map<string, Job>();
const listeners = new Map<string, Set<Listener>>();
let running: Promise<void> = Promise.resolve();

/** Rough progress from the stage a log line announces. */
function progressOf(line: string): number | null {
  if (line.startsWith("Generating")) return 0.03;
  if (/^ {2}image \d+\/\d+/.test(line)) {
    const [, done, total] = line.match(/image (\d+)\/(\d+)/)!;
    return 0.03 + 0.22 * (Number(done) / Number(total));
  }
  if (line.startsWith("Speaking")) return 0.26;
  if (/^ {2}scene \d+\/\d+:/.test(line)) {
    const [, done, total] = line.match(/scene (\d+)\/(\d+)/)!;
    return 0.26 + 0.46 * (Number(done) / Number(total));
  }
  if (line.startsWith("Timed")) return 0.74;
  if (line.startsWith("Animating")) return 0.77;
  if (line.startsWith("Stitched")) return 0.87;
  if (line.startsWith("Made a")) return 0.91;
  if (line.startsWith("Final render")) return 0.94;
  if (line.startsWith("Done in")) return 1;
  return null;
}

function emit(job: Job, event: string, data: unknown): void {
  for (const listener of listeners.get(job.id) ?? []) listener(event, data);
}

export function create(request: RenderRequest): Job {
  const job: Job = {
    id: randomUUID().replace(/-/g, "").slice(0, 16),
    title: request.script.title,
    status: "queued",
    lines: [],
    progress: 0,
    created: Date.now(),
    controller: new AbortController(),
  };
  jobs.set(job.id, job);

  const log = (line: string) => {
    const stamped = `[${new Date().toLocaleTimeString([], { hour12: false })}] ${line}`;
    job.lines.push(stamped);
    const progress = progressOf(line);
    if (progress !== null) job.progress = progress;
    emit(job, "log", { line: stamped, progress: job.progress });
  };

  // Queued behind whatever is already rendering.
  running = running.then(async () => {
    if (job.controller.signal.aborted) {
      job.status = "error";
      job.error = "Cancelled before it started.";
      emit(job, "error", { error: job.error });
      return;
    }
    job.status = "running";
    emit(job, "status", { status: job.status });
    try {
      job.result = await render(request, job.id, log, job.controller.signal);
      job.status = "done";
      job.progress = 1;
      emit(job, "done", job.result);
    } catch (e) {
      job.status = "error";
      job.error = (e as Error).message;
      log(`Failed: ${job.error}`);
      emit(job, "error", { error: job.error });
    }
  });

  return job;
}

export function get(id: string): Job | undefined {
  return jobs.get(id);
}

export function cancel(id: string): boolean {
  const job = jobs.get(id);
  if (!job || job.status === "done") return false;
  job.controller.abort();
  return true;
}

export function subscribe(id: string, listener: Listener): () => void {
  const set = listeners.get(id) ?? new Set();
  set.add(listener);
  listeners.set(id, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(id);
  };
}
