/**
 * A list of ideas in, a cartoon for each one out.
 *
 * The same thought as batch.ts, against a pipeline that costs about sixty
 * times as much. A short is minutes; a cartoon is an hour of drawing, so ten
 * of them is a night and most of a day. That changes what the feature has to
 * be: for shorts, a list is a convenience, and for cartoons it is the only
 * way the format is usable at all — nobody sits at a desk starting a film,
 * waiting an hour, and starting the next one, nine more times.
 *
 * Two things follow from the hour, and they are the whole design:
 *
 *  1. **One idea's failure is its own.** A script the model will not write, a
 *     render that falls over — that costs its own film and not the nine
 *     either side of it, exactly as in batch.ts.
 *  2. **The allowance is not a failure.** It is the one thing that will stop
 *     a list of ten, it will stop it every time, and carrying on is a matter
 *     of waiting rather than of fixing anything. So when the limit is what
 *     stopped it, the list is written down where it stood and the rest is
 *     left for the allowance to come back — by hand, or by cartoonWatch.ts
 *     while nobody is watching. Films already finished stay finished, the one
 *     that was drawing keeps its own note and its own frames, and the ideas
 *     not yet started are still a list of ideas.
 *
 * That is why this file keeps a note of its own next to the films'. A film
 * remembers how far it was drawn; only the list remembers that there were
 * seven more after it.
 */

import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { CARTOON_DIR, WORK_DIR } from "./config.ts";
import { readJson, writeJson } from "./dub.ts";
import {
  discard,
  readNote,
  type Attempts,
  type Stopped,
} from "./cartoonResume.ts";
import {
  bothShapes,
  resumeCartoon,
  runCartoon,
  type CartoonRequest,
  type CartoonResult,
} from "./cartoon.ts";
import { formulaOf, type Formula } from "./cartoonCast.ts";
import { checkOwn, type OwnFormula } from "./cartoonOwn.ts";
import { readPromo, type Promo } from "./cartoonPromo.ts";
import type { RoleVoices } from "./cartoonRoles.ts";
import { fromTheLimit, LimitReached, type Log } from "./skill.ts";
import { wasPaused } from "./jobs.ts";

/**
 * Above this it stops being a list and becomes a fortnight.
 *
 * Ten ninety-second films is about twenty hours of drawing and several
 * allowance windows. A short's list goes to twenty because twenty shorts is
 * an afternoon; this is the same thought arriving at a different number.
 */
export const MOST_CARTOONS = 10;

/** Everything the films in a list share. The idea is the only thing that differs. */
export type CartoonSettings = Omit<CartoonRequest, "idea" | "script" | "title">;

/**
 * One film's worth of input.
 *
 * The script is optional and that is the whole point of it being here: a list
 * can be started from bare ideas and let each script be written as its turn
 * comes, or the scripts can be written and read and edited first and handed
 * over finished. The second is worth having because the script *is* the
 * timing — every frame is cut to the spoken length of it — so it is the last
 * cheap moment to change anything about a film, and a list of ten was the one
 * place that moment did not exist.
 */
export interface CartoonIdea {
  idea: string;
  /** Written ahead and possibly edited; otherwise written when its turn comes. */
  script?: string;
  /** The title that came with that script. */
  title?: string;
  /** How that script was told, when it is not how the rest of the list is. */
  formula?: Formula;
  /** That formula itself, when somebody wrote it, and the voices of its people. */
  own?: OwnFormula;
  voices?: RoleVoices;
  /** What that script calls the main character, when the rest of the list says another name. */
  character?: string;
  /** What is promoted in it, when the rest of the list is told a way that has no room for it. */
  promo?: Promo;
}

export interface CartoonBatchRequest extends CartoonSettings {
  /** One idea per film, in the order they will be made. */
  ideas: (string | CartoonIdea)[];
}

/**
 * The ideas worth making films from, out of whatever the page sent.
 *
 * Takes bare strings or ideas with their scripts attached, because both are
 * real: a page that has not written the scripts yet sends the first, and one
 * that has sends the second. A pasted list keeps its bullets and numbers and
 * "1. " is nobody's idea of a cartoon, so they come off here rather than
 * ending up in a prompt.
 */
export function pickCartoonIdeas(list: unknown): CartoonIdea[] {
  return (Array.isArray(list) ? list : [])
    .map((one): CartoonIdea => {
      const given = (typeof one === "string" ? { idea: one } : (one ?? {})) as CartoonIdea;
      return {
        idea: String(given.idea ?? "").replace(/^\s*(?:[-*\u2022\u2013]|\d+[.)])\s+/, "").trim(),
        script: given.script?.trim() || undefined,
        title: given.title?.trim() || undefined,
        ...(typeof given.character === "string" && given.character.trim() ? { character: given.character.trim() } : {}),
        ...(given.formula ? { formula: formulaOf(given) } : {}),
        ...(given.formula && given.voices ? { voices: given.voices } : {}),
        ...(given.formula && readPromo(given.promo) ? { promo: readPromo(given.promo) } : {}),
        // An own formula that did not arrive whole is an error, not another formula.
        ...(given.formula === "own" ? { formula: "own" as const, own: checkOwn(given.own) } : {}),
      };
    })
    .filter((one) => one.idea)
    .slice(0, MOST_CARTOONS);
}

/** How one idea in the list is getting on. */
export interface BatchIdea {
  idea: string;
  /** The film it became: its own id, its own work folder, its own note. */
  film?: string;
  state: "waiting" | "done" | "failed";
  /**
   * The script handed over with the idea, if one was.
   *
   * Kept on the note rather than only passed along, because a list that is
   * stopped three films in and carried on tomorrow must make the remaining
   * seven from the scripts that were read and approved — not from scripts
   * written fresh, which would be different films.
   */
  script?: string;
  /** What the film is called: given with the script, or what it came out as. */
  title?: string;
  /** How that script was told, when it is not how the rest of the list is. */
  formula?: Formula;
  /** That formula itself, when somebody wrote it, and the voices of its people. */
  own?: OwnFormula;
  voices?: RoleVoices;
  /** What that script calls the main character. */
  character?: string;
  promo?: Promo;
  /** Why it did not come out, for the one case where that is final. */
  why?: string;
}

/**
 * A list of ideas, as it stands.
 *
 * Deliberately not a copy of the work: the films are on disk and each keeps
 * its own note. This holds the few things that are nowhere else — which ideas
 * there were, which film each became, and what stopped the list.
 */
export interface CartoonBatch {
  id: string;
  /** What to call it in a list of things waiting. */
  title: string;
  ideas: BatchIdea[];
  settings: CartoonSettings;
  stopped?: Stopped;
  auto?: Attempts;
  created: number;
  updated: number;
}

export interface CartoonBatchResult {
  films: CartoonResult[];
  /** The ideas that did not become films, and why — never silently dropped. */
  failed: { idea: string; why: string }[];
}

/** What the page is told as each idea moves through, so it can show a list. */
export interface CartoonBatchStep {
  batch: {
    index: number;
    total: number;
    idea: string;
    state: "waiting" | "making" | "resuming" | "done" | "failed";
    title?: string;
    why?: string;
  };
  film?: CartoonResult;
}

/* ── The note ─────────────────────────────────────────────────────────────
 *
 * Beside the films' own notes, under a name no film id can collide with: a
 * film id is hex, and `batch-` with a dot in the name is skipped by the
 * film-note reader for exactly this reason.
 */

const noteFile = (id: string) => path.join(WORK_DIR, "cartoon", `batch-${id}.json`);

const isId = (id: string) => /^[A-Za-z0-9_-]+$/.test(id);

export async function batchNote(state: CartoonBatch): Promise<void> {
  await writeJson(noteFile(state.id), { ...state, updated: Date.now() });
}

export async function readBatch(id: string): Promise<CartoonBatch | null> {
  if (!isId(id)) return null;
  const saved = await readJson<CartoonBatch>(noteFile(id));
  if (!saved?.id || !Array.isArray(saved.ideas) || !saved.settings) return null;
  return saved;
}

/** Forget the list. The films it made are films and stay where they are. */
export async function dropBatch(id: string): Promise<void> {
  if (!isId(id)) throw new Error("That is not a list id.");
  await rm(noteFile(id), { force: true });
}

/**
 * Throw the list away, and with it the drawing of any film that is part way
 * through — but never a film that finished.
 *
 * The distinction matters: a list of ten stopped at six has six finished
 * films in the library, which are nobody's idea of rubbish, and one folder of
 * half-drawn frames, which is.
 */
export async function discardBatch(id: string): Promise<void> {
  const list = await readBatch(id);
  if (list) {
    for (const entry of list.ideas) {
      if (!entry.film || entry.state === "done") continue;
      await discard(entry.film).catch(() => {});
    }
  }
  await dropBatch(id);
}

/** Every list still part way through, newest first. */
export async function openBatches(): Promise<CartoonBatch[]> {
  let names: string[];
  try {
    names = await readdir(path.join(WORK_DIR, "cartoon"));
  } catch {
    return [];
  }
  const open: CartoonBatch[] = [];
  for (const name of names) {
    const found = /^batch-(.+)\.json$/.exec(name);
    if (!found) continue;
    const list = await readBatch(found[1]);
    if (!list) continue;
    // A list with nothing left to do is finished, whatever the note says.
    if (!left(list).length) {
      await dropBatch(list.id).catch(() => {});
      continue;
    }
    open.push(list);
  }
  return open.sort((a, b) => b.updated - a.updated);
}

/** The ideas still to make: not done, and not finally failed. */
export const left = (list: CartoonBatch): BatchIdea[] =>
  list.ideas.filter((entry) => entry.state === "waiting");

/* ── Making them ─────────────────────────────────────────────────────────── */

export async function runCartoonBatch(
  request: CartoonBatchRequest,
  id: string,
  log: Log = () => {},
  signal?: AbortSignal,
  step: (data: unknown) => void = () => {},
  part: (index: number, total: number) => void = () => {},
): Promise<CartoonBatchResult> {
  const { ideas: given, ...settings } = request;
  const ideas = pickCartoonIdeas(given);
  if (!ideas.length) throw new Error("There are no ideas in that list.");
  const list: CartoonBatch = {
    id,
    title: `${ideas.length} cartoons`,
    ideas: ideas.map((one) => ({ ...one, state: "waiting" as const })),
    settings,
    created: Date.now(),
    updated: Date.now(),
  };
  // Written before the first film, not after it: a list that is interrupted
  // during its first hour is still a list of ten ideas worth keeping.
  await batchNote(list);
  return carryOn(list, log, signal, step, part);
}

/**
 * Carry a list on from where it stopped.
 *
 * Takes an id and nothing else, for the same reason resuming one film does:
 * everything the list was asked for is in the note, so nothing can be filled
 * in differently on the way back.
 */
export async function resumeCartoonBatch(
  id: string,
  log: Log = () => {},
  signal?: AbortSignal,
  step: (data: unknown) => void = () => {},
  part: (index: number, total: number) => void = () => {},
): Promise<CartoonBatchResult> {
  const list = await readBatch(id);
  if (!list) throw new Error("There is no such list of cartoons to carry on.");
  const rest = left(list);
  log(`Carrying on a list of ${list.ideas.length} cartoons: ${rest.length} still to make.`);
  if (list.stopped?.why === "limit") {
    log(`  it stopped on the usage limit, not on anything wrong with the films`);
  }
  return carryOn({ ...list, stopped: undefined }, log, signal, step, part);
}

/** How a list records being stopped, deliberately or otherwise. */
const stoppedNow = (signal: AbortSignal | undefined): Stopped => ({
  why: wasPaused(signal) ? "paused" : "other",
  at: Date.now(),
  said: wasPaused(signal) ? "you paused it" : "it was stopped",
});

/** What to tell somebody who just stopped a list part way through it. */
function putDownSaid(signal: AbortSignal | undefined, made: number, left: number): string {
  if (!wasPaused(signal)) return "Cancelled.";
  return (
    `Paused. ${made} film${made === 1 ? " is" : "s are"} finished and saved, and ${left} ` +
    `${left === 1 ? "is" : "are"} still on the list — press Resume whenever you want the rest.`
  );
}

async function carryOn(
  list: CartoonBatch,
  log: Log,
  signal: AbortSignal | undefined,
  step: (data: unknown) => void,
  part: (index: number, total: number) => void,
): Promise<CartoonBatchResult> {
  const films: CartoonResult[] = [];
  const failed: CartoonBatchResult["failed"] = [];
  const total = list.ideas.length;
  const started = Date.now();
  const ideas = [...list.ideas];
  const save = async (stopped?: Stopped) => {
    list = { ...list, ideas, stopped, updated: Date.now() };
    await batchNote(list);
  };

  log(
    `${total} cartoons, one idea each, in order. Nothing to approve on the way — ` +
      `and if the allowance runs out part way, the rest of the list waits for it.`,
  );

  for (const [index, entry] of ideas.entries()) {
    if (signal?.aborted) {
      // Between two films: the list is already written down after every one,
      // so there is nothing to save, only something to say.
      await save(stoppedNow(signal));
      throw new Error(putDownSaid(signal, films.length, total - index));
    }
    part(index, total);
    const nth = `${index + 1} of ${total}`;
    const tell = (over: Partial<CartoonBatchStep["batch"]>, film?: CartoonResult) =>
      step({ batch: { index, total, idea: entry.idea, state: "waiting", ...over }, film });

    // Already made on an earlier pass: read it back rather than make it again.
    if (entry.state === "done" && entry.film) {
      const was = await readJson<CartoonResult>(path.join(CARTOON_DIR, `${entry.film}.json`));
      if (was?.file) {
        films.push(was);
        tell({ state: "done", title: was.title }, was);
        log(`── ${nth}: "${was.title}" was made already.`);
        continue;
      }
      // The film is gone from the library, so the note was wrong about it.
      // Make it again rather than report a film nobody can play.
      entry.state = "waiting";
    }
    if (entry.state === "failed") {
      failed.push({ idea: entry.idea, why: entry.why ?? "it did not come out" });
      tell({ state: "failed", why: entry.why });
      continue;
    }

    const filmId = entry.film ?? `${list.id}-${index + 1}`;
    entry.film = filmId;
    log("");
    log(`── ${nth}: ${entry.idea}`);

    try {
      /*
       * A film of its own, with its own work folder and its own note — which
       * is what lets a list be interrupted in the middle of a film rather
       * than only between two of them. If that film got part way before, it
       * is carried on from its frames; otherwise it starts from the script.
       */
      const already = await readNote(filmId);
      // Finished, and cut off while its other shape was being drawn.
      const drawn = already ? null : await readJson<CartoonResult>(path.join(CARTOON_DIR, `${filmId}.json`));
      if (already) log(`  this one was part way through — carrying it on rather than redrawing it`);
      else if (entry.script) log(`  "${entry.title ?? entry.idea}" — using the script you read, not a new one`);
      tell({ state: already ? "resuming" : "making" });
      await save();

      const film = already
        ? await resumeCartoon(filmId, log, signal)
        : drawn?.file
        ? await bothShapes(drawn, list.settings, log, signal)
        : await runCartoon(
            // A script that was written and read before the list started is
            // the one that gets made; without one, the film writes its own.
            {
              ...list.settings,
              idea: entry.idea,
              script: entry.script,
              title: entry.title,
              formula: entry.formula ?? list.settings.formula,
              own: entry.formula ? entry.own : list.settings.own,
              voices: (entry.formula && entry.voices) || list.settings.voices,
              character: entry.character ?? list.settings.character,
              promo: entry.promo ?? list.settings.promo,
            },
            filmId,
            log,
            signal,
          );

      films.push(film);
      entry.state = "done";
      entry.title = film.title;
      await save();
      tell({ state: "done", title: film.title }, film);
    } catch (e) {
      if (signal?.aborted) {
        // Stopped in the middle of a film. That film keeps its own note and
        // its own frames; this one records where the list stood.
        await save(stoppedNow(signal));
        throw new Error(putDownSaid(signal, films.length, total - index));
      }

      /*
       * The allowance, which is not this idea failing.
       *
       * Everything below this idea in the list would fail the same way, and
       * within seconds — so a list that carried on would turn one wait into
       * seven false failures and lose the ideas with them. It stops instead,
       * with the list written down, and comes back when the window does.
       */
      const limit = fromTheLimit(e);
      if (limit) {
        await save({ why: "limit", at: Date.now(), resets: limit.resets, said: limit.said });
        const madeSoFar = films.length;
        const rest = total - index;
        log("");
        log(`The usage limit stopped the list at ${nth}.`);
        log(`  ${madeSoFar} film${madeSoFar === 1 ? "" : "s"} finished and saved; ${rest} still to make`);
        log(`  the list is saved — it carries on by itself when the allowance is back`);
        throw new LimitReached(
          `The usage limit stopped the list at ${nth}. ` +
            `${madeSoFar} film${madeSoFar === 1 ? " is" : "s are"} finished and saved, and the other ` +
            `${rest} ${rest === 1 ? "is" : "are"} waiting — nothing has to be typed in again.`,
          limit.resets,
        );
      }

      const why = (e as Error).message || "something went wrong";
      entry.state = "failed";
      entry.why = why.slice(0, 300);
      await save();
      failed.push({ idea: entry.idea, why });
      log(`  ${nth} did not come out: ${why}`);
      log(`  carrying on with the rest — this one can be tried again on its own`);
      tell({ state: "failed", why });
    }
  }

  part(total, total);
  // Only a list with nothing left in it is finished.
  if (!left(list).length) await dropBatch(list.id);

  const mins = ((Date.now() - started) / 60_000).toFixed(0);
  if (!films.length) {
    throw new Error(
      failed.length === 1
        ? failed[0].why
        : `None of the ${total} ideas came out. The first said: ${failed[0]?.why ?? "?"}`,
    );
  }
  log("");
  log(
    `Done in ${mins} min: ${films.length} cartoon${films.length > 1 ? "s" : ""}` +
      (failed.length ? `, ${failed.length} that did not come out` : ""),
  );
  return { films, failed };
}
