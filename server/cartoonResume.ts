/**
 * What an unfinished cartoon leaves behind, so it can be picked up again.
 *
 * A cartoon is the most expensive thing this app makes: a few minutes of
 * speaking, then an hour or more of a model planning shots, building a world
 * and rendering frames one at a time. All of that is spent against an
 * allowance that runs out — and when it ran out there was nothing to come
 * back to. The job went red, the work folder sat there full of finished
 * frames nobody could reach, and the only way forward was to pay for the
 * whole hour again.
 *
 * So the pipeline writes down where it is. Not a copy of the work — the work
 * is already on disk, that is the point — but the few facts that cannot be
 * read back off it: which request this was, what was spoken, which
 * conversation drew it, and which languages are already done.
 *
 * The rule this file is arranged around: *nothing here may be trusted
 * blindly*. A note that says a film was drawn is checked against the film
 * being there. A half-written note reads as no note at all. Resuming from a
 * lie is worse than not resuming, because it fails at the end rather than at
 * the start.
 */

import { wasMade } from "./deliver.ts";
import { readdir, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { CARTOON_DIR, WORK_DIR } from "./config.ts";
import { readJson, writeJson } from "./dub.ts";
import type { CartoonRequest } from "./cartoon.ts";
import type { Spent } from "./allowance.ts";

/** Where a cartoon works, and where its note lives. */
export const workFolder = (id: string) => path.join(WORK_DIR, "cartoon", id);
const noteFile = (id: string) => path.join(workFolder(id), "RESUME.json");

/** How far a cartoon got. */
export type Stage =
  /** Spoken and timed; the picture is not drawn yet. This is the dear one. */
  | "animation"
  /** Drawn, saved, and part way through the other languages. */
  | "languages";

/** Why it stopped. */
export interface Stopped {
  /**
   * The allowance ran out, the person asked for it back later, or something
   * else went wrong.
   *
   * Three cases and three different right answers: wait for the window and
   * carry on by itself; wait for the person and do nothing at all; leave it
   * for somebody to look at. Only "limit" is ever picked up automatically —
   * see cartoonWatch.ts, and note that a paused film deliberately is not,
   * because starting it again behind somebody's back is the one thing a
   * pause button promises will not happen.
   */
  why: "limit" | "paused" | "other";
  at: number;
  /** When the allowance comes back, in ms, if the CLI said so. */
  resets?: number;
  said: string;
}

/**
 * What was tried automatically, so the next attempt is neither too soon nor
 * for ever.
 *
 * Kept on the note rather than in memory because the thing it guards against
 * is the engine not being there: a machine that slept for nine hours, an app
 * that was quit and reopened. A counter that resets every time the engine
 * starts would turn one unlucky film into an endless retry.
 */
export interface Attempts {
  /**
   * Automatic attempts that failed for a reason that was not the allowance.
   *
   * Hitting the limit again is not a failed attempt — it is the thing being
   * waited for — so that case puts this back to nought. Anything else counts,
   * and enough of them stop the film being picked up at all.
   */
  tries: number;
  /** When it was last picked up, so no failure can cause a tight loop. */
  at?: number;
  /** Never pick this one up by itself: it has had its chances, or was told no. */
  off?: boolean;
}

export interface Unfinished {
  id: string;
  title: string;
  stage: Stage;
  /** Not all spoken yet: its length and frames are not known. Only a 2D film is noted this early. */
  voiced?: false;
  /** Everything it was asked for, so resuming needs no form filled in again. */
  request: CartoonRequest;
  script: string;
  /** The voiceover's length, which is also the film's. */
  seconds: number;
  frames: number;
  /** What the film is called inside the work folder's `out`. */
  outName: string;
  /** The conversation that was drawing it, to carry on inside. */
  session?: string;
  /** The language the picture was cut to. */
  language: string;
  /** Every other language wanted, in order. */
  extras: string[];
  /** Those of them that are already made. */
  done: string[];
  stopped?: Stopped;
  /** What picking it up by itself has already tried. See cartoonWatch.ts. */
  auto?: Attempts;
  /**
   * What has been spent on it so far, across every attempt.
   *
   * On the note because a film is the thing that cost something, not a run of
   * it: one drawn over three sessions, stopped twice by the allowance, cost
   * all three — and only the note outlives the runs. See allowance.ts.
   */
  spent?: Spent;
  created: number;
  updated: number;
}

/** Write the note where an interrupted write cannot leave half of one. */
export async function note(state: Unfinished): Promise<void> {
  await writeJson(noteFile(state.id), { ...state, updated: Date.now() });
}

/** The note, or nothing — including when it is damaged. */
export async function readNote(id: string): Promise<Unfinished | null> {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  const saved = await readJson<Unfinished>(noteFile(id));
  if (!saved?.id || !saved.request || !saved.script) return null;
  return saved;
}

/** Forget an unfinished cartoon: the note only, never the work. */
export async function drop(id: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("That is not a cartoon id.");
  await rm(noteFile(id), { force: true });
}

/**
 * Throw away an unfinished cartoon and everything it had drawn.
 *
 * Separate from `drop` because they are different decisions: forgetting the
 * note leaves an hour of frames on the disk to be found later, and this does
 * not. Nothing calls it on a film that finished.
 */
export async function discard(id: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("That is not a cartoon id.");
  await rm(workFolder(id), { recursive: true, force: true });
}

/**
 * What is actually still resumable, newest first.
 *
 * A note is only as good as the folder under it, so each one is checked
 * before it is offered: the work has to still be there, and a film that was
 * drawn and whose languages are all done is finished, whatever the note says.
 */
export async function unfinished(): Promise<Unfinished[]> {
  const root = path.join(WORK_DIR, "cartoon");
  let ids: string[];
  try {
    ids = await readdir(root);
  } catch {
    return [];
  }

  const open: Unfinished[] = [];
  for (const id of ids) {
    const saved = await readNote(id);
    if (!saved) continue;
    // The note outlived its folder: somebody cleared the work away. The
    // voiceover is the one thing that cannot be made again — every frame was
    // cut to it — so it is what "is this still resumable" means. It moves
    // into the library when the film is collected, which is why both places
    // are looked at: a film whose extra languages failed has a note, a drawn
    // film, and nothing at all in `work/voice.wav`.
    if (saved.voiced !== false && !spokenStill(id)) continue;
    const drawn = wasMade(path.join(CARTOON_DIR, `${id}.mp4`));
    const left = saved.extras.filter((name) => !saved.done.includes(name));
    if (drawn && left.length === 0) {
      // It finished after all. Clean up rather than offer it.
      await drop(id).catch(() => {});
      continue;
    }
    open.push({ ...saved, stage: drawn ? "languages" : "animation" });
  }
  return open.sort((a, b) => b.updated - a.updated);
}

/**
 * Is the voice this film was drawn to still somewhere?
 *
 * In the work folder while it is being drawn, and in the library afterwards —
 * `collect` moves it there with the film. Either counts; neither means the
 * note is pointing at work that is gone.
 */
const spokenStill = (id: string) =>
  existsSync(path.join(workFolder(id), "voice.wav")) ||
  existsSync(path.join(CARTOON_DIR, `${id}-voice.wav`));

/**
 * How much of the drawing survived, for the page to say.
 *
 * Frames are what the hour went into and they are what makes resuming worth
 * doing, so the count is read off the folder rather than remembered — a
 * number in a note can be stale, and the folder cannot.
 */
export async function drawnFrames(id: string): Promise<number> {
  try {
    const names = await readdir(path.join(workFolder(id), "frames"));
    return names.filter((n) => /^f\d+\.jpe?g$/i.test(n)).length;
  } catch {
    return 0;
  }
}

/** Everything in the work folder, in bytes — what would be thrown away. */
export async function weight(id: string): Promise<number> {
  const root = workFolder(id);
  let total = 0;
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 4) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      // The kit's packages are a symlink to one shared copy; following it
      // would count somebody else's node_modules as this film's.
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else total += await stat(full).then((s) => s.size).catch(() => 0);
    }
  };
  await walk(root, 0);
  return total;
}
