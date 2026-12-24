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
import { jobLog } from "./llm.ts";

export type JobStatus = "queued" | "running" | "done" | "error" | "paused";

/**
 * Why a job was aborted: because the person wants it back later.
 *
 * Carried as the abort *reason* rather than looked up in a table, because the
 * reason is what the pipeline already has in its hand. Everything downstream
 * takes a signal; nothing downstream knows a job id, and a cartoon resumed
 * from the library is running under a job id that is not its own.
 */
export const PAUSED = { paused: true } as const;

/** Was this signal stopped for a pause rather than thrown away? */
export const wasPaused = (signal?: AbortSignal) => signal?.reason === PAUSED;

export interface Job {
  id: string;
  title: string;
  status: JobStatus;
  lines: string[];
  /** 0–1, from the stage headings the pipeline logs. */
  progress: number;
  result?: unknown;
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
  const wide = line.match(/rendering frames: (\d+) of (\d+) done, .*\(16:9\)$/);
  if (wide) return 0.05 + 0.85 * (Number(wide[1]) / Number(wide[2]));
  if (line.startsWith("Encoding the 16:9")) return 0.92;
  if (line.startsWith("Stitched")) return 0.87;
  if (line.startsWith("Made a")) return 0.91;
  if (line.startsWith("Final render")) return 0.94;
  if (line.startsWith("Done in")) return 1;

  // ── dubbing ──
  if (line.startsWith("Listening to")) return 0.02;
  if (/^ {2}(loading|transcribing)/.test(line)) return 0.05;
  if (line.startsWith("Heard ")) return 0.12;
  if (line.startsWith("Translating")) return 0.15;
  if (/^ {2}\d+ lines translated/.test(line)) return 0.25;
  if (line.startsWith("Speaking with")) return 0.27;
  if (/^ {2}line \d+\/\d+:/.test(line)) {
    const [, done, total] = line.match(/line (\d+)\/(\d+)/)!;
    return 0.27 + 0.5 * (Number(done) / Number(total));
  }
  if (line.startsWith("Separating")) return 0.8;

  // ── one picture ──
  if (line.startsWith("Reading the description")) return 0.02;
  if (line.startsWith("  drawing:")) return 0.08;
  if (line.startsWith("Drawing ")) return 0.1;
  if (line.startsWith("Reading the background")) return 0.03;
  if (line.startsWith("Drawing the background")) return 0.1;
  if (line.startsWith("Setting the type")) return 0.9;
  if (line.startsWith("Fitting the heading")) return 0.93;
  if (/^ {2}step \d+\/\d+$/.test(line)) {
    const [, done, total] = line.match(/step (\d+)\/(\d+)/)!;
    // The model is loaded before the first step and the picture is written
    // after the last, so the steps fill the middle rather than the whole bar.
    return 0.12 + 0.8 * (Number(done) / Number(total));
  }
  if (line.startsWith("  setting the words")) return 0.95;
  if (line.startsWith("Drawn in")) return 1;
  if (line.startsWith("Laying")) return 0.9;
  return null;
}

function emit(job: Job, event: string, data: unknown): void {
  for (const listener of listeners.get(job.id) ?? []) listener(event, data);
}

/**
 * Queue a job of any kind.
 *
 * Rendering a short and dubbing a video are different pipelines but they
 * compete for the same thing — one voice model on one GPU — so they share one
 * queue rather than each having their own and fighting.
 */
export function create<T>(
  title: string,
  work: (
    id: string,
    log: (line: string) => void,
    signal: AbortSignal,
    /**
     * Something finished that the page can show now rather than at the end.
     * A set of ten pictures is seven minutes; showing each one as it lands
     * is the difference between watching it work and watching a bar.
     */
    step: (data: unknown) => void,
    /**
     * This job is part `index` of `total` — for a job that makes several
     * videos from a list of ideas.
     *
     * Progress is read off the log lines a pipeline announces, and the same
     * pipeline run five times would send the bar back to the start four
     * times. Told which part it is on, the bar covers the whole list and only
     * ever moves forwards. A job that never calls this is one part of one.
     */
    part: (index: number, total: number) => void,
  ) => Promise<T>,
): Job {
  const job: Job = {
    id: randomUUID().replace(/-/g, "").slice(0, 16),
    title,
    status: "queued",
    lines: [],
    progress: 0,
    created: Date.now(),
    controller: new AbortController(),
  };
  jobs.set(job.id, job);

  // Which of the job's parts is running, and how many there are. One of one
  // unless the work says otherwise, which is every job but a batch.
  let done = 0;
  let parts = 1;
  const part = (index: number, total: number) => {
    parts = Math.max(1, total);
    done = Math.min(Math.max(0, index), parts);
    job.progress = done / parts;
  };

  const log = (line: string) => {
    const stamped = `[${new Date().toLocaleTimeString([], { hour12: false })}] ${line}`;
    job.lines.push(stamped);
    const progress = progressOf(line);
    // A part's own 0–1 scaled into the slice of the whole that it occupies.
    if (progress !== null) job.progress = (done + progress) / parts;
    emit(job, "log", { line: stamped, progress: job.progress });
  };

  // Queued behind whatever is already rendering.
  running = running.then(async () => {
    // Taken out of the queue while it waited; `cancel` has said so already.
    if (job.controller.signal.aborted) return;
    job.status = "running";
    emit(job, "status", { status: job.status });
    try {
      job.result = await jobLog.run(log, () =>
        work(job.id, log, job.controller.signal, (data) => emit(job, "step", data), part),
      );
      job.status = "done";
      job.progress = 1;
      emit(job, "done", job.result);
    } catch (e) {
      /*
       * A pause is not a failure.
       *
       * It ends up here because stopping the work means throwing out of it,
       * which is the same mechanism — but "Failed:" in red over an hour of
       * drawing that is safely on disk is a lie about what just happened, and
       * the sort of lie that makes somebody start again from scratch.
       */
      if (wasPaused(job.controller.signal)) {
        job.status = "paused";
        job.error = (e as Error).message;
        log(job.error);
        emit(job, "paused", { error: job.error });
        return;
      }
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

/**
 * Stop a job, either for good or for now.
 *
 * The difference is not in what gets stopped — the work is killed the same
 * way, and everything already on disk survives either way — but in what the
 * work does on its way out: a pause writes down where it got to and says so,
 * and the job ends amber rather than red. See `PAUSED`.
 */
export function cancel(id: string, how: "cancel" | "pause" = "cancel"): boolean {
  const job = jobs.get(id);
  if (!job || job.status === "done") return false;
  job.controller.abort(how === "pause" ? PAUSED : undefined);
  // Nothing has begun, so there is nothing to wait for. Its turn may be an
  // hour away, and the page would say "Pausing…" for all of it.
  if (job.status === "queued") {
    const paused = wasPaused(job.controller.signal);
    job.status = paused ? "paused" : "error";
    job.error = paused ? "Paused before it started." : "Cancelled before it started.";
    emit(job, paused ? "paused" : "error", { error: job.error });
  }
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
