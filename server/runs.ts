/**
 * Shorts and batches that can be put down and taken up again.
 *
 * Nearly all of a short survives being stopped already: its pictures and its
 * spoken lines are files, kept by name in data/scenes. What was lost was
 * everything that says what they were for: the script, the settings, which
 * language it had got to, which ideas were still to come. So that is what is
 * written down here, as it is learned, and carrying on is the same render
 * asked for again with what it already has.
 *
 * The note is written while the work goes on and not only when it is paused,
 * so an engine that was restarted under a render leaves a way back too.
 */

import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { renderBatch, type BatchRequest, type Prepared } from "./batch.ts";
import { WORK_DIR } from "./config.ts";
import { readJson, writeJson } from "./dub.ts";
import * as queue from "./jobs.ts";
import { pickLanguages, renderLanguages, type Kept, type SaidAlready } from "./languages.ts";
import type { RenderRequest } from "./render.ts";
import { keptTakes } from "./scenes.ts";

export type ShortRequest = Omit<RenderRequest, "images"> & { languages?: string[]; scripts?: SaidAlready[] };

/** One short: the only one there is, or one idea of a batch. */
export interface Item extends Kept {
  idea?: string;
  /** What its script is written in, when that is not what the batch writes in. */
  spokenIn?: string;
  state: "waiting" | "done" | "failed";
  why?: string;
}

interface Common {
  /** The id its videos are named after: the first job's. A resumed one is a new job. */
  id: string;
  title: string;
  items: Item[];
  stopped?: { why: "paused" | "failed"; at: number; said: string };
  created: number;
  updated: number;
}
export type Run = Common & ({ kind: "short"; request: ShortRequest } | { kind: "batch"; request: BatchRequest });

const RUNS = path.join(WORK_DIR, "runs");
const isId = (id: string) => /^[0-9a-f]{16}$/.test(id);
const noteFile = (id: string) => path.join(RUNS, `${id}.json`);

/** What is queued or being made now, which is not unfinished but going on. */
const active = new Set<string>();

const fresh = (over: Partial<Item> = {}): Item => ({
  state: "waiting",
  scripts: {},
  projects: {},
  shots: [],
  made: {},
  ...over,
});

/** A short as the page asked for it. `shots` are the pictures it already had. */
export function shortRun(request: ShortRequest, shots: (string | undefined)[] = []): Run {
  const now = Date.now();
  return {
    id: "",
    kind: "short",
    title: request.script.title,
    // A line asked to be spoken again is spoken again once, not once more
    // after every pause.
    request: { ...request, respeakSince: now },
    items: [fresh({ shots })],
    created: now,
    updated: now,
  };
}

/** `ready` is what the page had already written and drawn, an entry for each idea. */
export function batchRun(request: BatchRequest, title: string, ready: (Prepared | null)[] = []): Run {
  const now = Date.now();
  return {
    id: "",
    kind: "batch",
    title,
    request,
    items: request.ideas.map((idea, n) => {
      const had = ready[n];
      return fresh({ idea, ...(had && { ...had, script: had.scripts[had.spokenIn] }) });
    }),
    created: now,
    updated: now,
  };
}

/** One write at a time, each of the note as it stood when it was asked for. */
let writing: Promise<unknown> = Promise.resolve();
function save(run: Run): Promise<void> {
  const note = JSON.parse(JSON.stringify({ ...run, updated: Date.now() })) as Run;
  const mine = writing.then(async () => {
    await mkdir(RUNS, { recursive: true });
    await writeJson(noteFile(note.id), note);
  });
  writing = mine.catch(() => undefined);
  return mine;
}

/** Forget it. Everything it finished is in the library and stays there. */
function drop(id: string): Promise<void> {
  const mine = writing.then(() => rm(noteFile(id), { force: true }));
  writing = mine.catch(() => undefined);
  return mine;
}

export async function read(id: string): Promise<Run | null> {
  if (!isId(id)) return null;
  const note = await readJson<Run>(noteFile(id));
  return note?.id === id && Array.isArray(note.items) && note.request ? note : null;
}

export const isActive = (id: string) => active.has(id);

/** Queue it, for the first time or again. */
export function launch(run: Run): queue.Job {
  let started = false;
  const job = queue.create(run.title, async (_job, log, signal, step, part) => {
    started = true;
    const keep = () => save(run);
    try {
      const got =
        run.kind === "short"
          ? await renderLanguages(run.request, run.id, log, signal, step, part, { ...bind(run.items[0]), save: keep })
          : await renderBatch(run.request, run.id, log, signal, step, part, { items: run.items, save: keep });
      await drop(run.id);
      return got;
    } catch (e) {
      const paused = queue.wasPaused(signal);
      // Stopped for good, by hand: that is an answer, not something to offer back.
      if (signal.aborted && !paused) {
        await drop(run.id);
        throw e;
      }
      const why = (e as Error).message || "something went wrong";
      run.stopped = { why: paused ? "paused" : "failed", at: Date.now(), said: paused ? "you paused it" : why };
      // Only reached when not one came out, so all of them are worth another go.
      if (!paused) for (const item of run.items) if (item.state === "failed") item.state = "waiting";
      await save(run);
      throw paused ? new Error("Paused. Everything made so far is kept. Press Resume to carry on from here.") : e;
    }
  });
  // The queue starts nothing before this function returns.
  run.id ||= job.id;
  run.stopped = undefined;
  active.add(run.id);
  void save(run);
  const off = queue.subscribe(job.id, (event) => {
    if (event !== "done" && event !== "error" && event !== "paused") return;
    off();
    active.delete(run.id);
    if (started) return;
    // Taken out of the queue before its turn came.
    if (event === "error") return void drop(run.id);
    run.stopped = { why: "paused", at: Date.now(), said: "you paused it" };
    void save(run);
  });
  return job;
}

/** The item itself, not a copy: what the render learns is written back to it. */
const bind = (item: Item): Kept => ({
  scripts: item.scripts,
  projects: item.projects,
  shots: item.shots,
  made: item.made,
});

/** What the page shows for one, and what it needs to put it back on screen. */
export interface Waiting {
  id: string;
  kind: Run["kind"];
  title: string;
  /** A batch's list, so the page knows whether it is the one it holds. */
  ideas?: string[];
  stopped?: Run["stopped"];
  updated: number;
  /** Videos made, and how many there are to make. */
  made: number;
  total: number;
  /** Of the one it was on. Absent before it has a script. */
  now?: { title: string; pictures: number; lines: number; scenes: number };
}

async function describe(run: Run): Promise<Waiting> {
  const languages = pickLanguages(run.request.languages, run.request.language ?? "");
  const on = run.items.find((item) => item.state === "waiting" && (run.kind === "short" || item.script));
  const next = on && languages.find((name) => !on.made[name]);
  const first = run.kind === "short" ? run.request.script : on?.script;
  const script = (next && (on?.scripts[next] ?? first)) || first;
  let now: Waiting["now"];
  if (on && script) {
    const { key, style, energy, pace, mastering, speed } = run.request.voice;
    const takes = await keptTakes(
      (next && on.projects[next]) ?? "",
      script.scenes.map((s) => s.text),
      { key, style, energy, pace, mastering, speed },
    );
    now = {
      title: script.title,
      pictures: on.shots.filter(Boolean).length,
      lines: takes.filter(Boolean).length,
      scenes: script.scenes.length,
    };
  }
  return {
    id: run.id,
    kind: run.kind,
    title: run.title,
    ideas: run.kind === "batch" ? run.request.ideas : undefined,
    stopped: run.stopped,
    updated: run.updated,
    made: run.items.reduce((n, item) => n + Object.keys(item.made).length, 0),
    total: run.items.filter((item) => item.state !== "failed").length * languages.length,
    now,
  };
}

/** Everything that was put down or cut off, newest first. */
export async function waiting(kind?: string): Promise<Waiting[]> {
  // One that was put down this moment is still being written.
  await writing;
  const names = await readdir(RUNS).catch(() => [] as string[]);
  const all = await Promise.all(
    names.filter((n) => n.endsWith(".json")).map((n) => read(n.slice(0, -5))),
  );
  const open = all.filter((run): run is Run => !!run && !active.has(run.id) && (!kind || run.kind === kind));
  return Promise.all(open.sort((a, b) => b.updated - a.updated).map(describe));
}

/**
 * Throw the rest away. Never a video that was finished, and not the pictures
 * and lines either: they may be on the page, or in a video already made.
 */
export async function discard(id: string): Promise<void> {
  if (!isId(id)) throw new Error("That is not something that was put down.");
  if (active.has(id)) throw new Error("It is being made now. Stop it first.");
  await drop(id);
  for (const name of await readdir(WORK_DIR).catch(() => [] as string[]))
    if (name === id || name.startsWith(`${id}-`)) await rm(path.join(WORK_DIR, name), { recursive: true, force: true });
}
