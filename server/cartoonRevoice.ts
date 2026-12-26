/**
 * A finished cartoon with another voice, and nothing drawn again.
 *
 * The pictures of a film stay in its work folder, so the same words are spoken
 * by somebody else and the pictures are cut to that, the way another language
 * is (cartoonLanguages.ts). Claude is not asked for anything.
 *
 * It is made in a folder of its own beside the film. What is in the library is
 * only replaced by one that came out whole, and the one it replaces is kept in
 * the work folder.
 */
import { constants, existsSync } from "node:fs";
import { copyFile, cp, mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { cartoonSetting, plainIn, whileMaking, type CartoonRequest, type CartoonResult } from "./cartoon.ts";
import { DEFAULT_CHARACTER, formulaOf } from "./cartoonCast.ts";
import { cutOf, makeInLanguage } from "./cartoonLanguages.ts";
import { narratorOf, peopleOf } from "./cartoonOwn.ts";
import { tagFor, tellerOf, type RoleVoices } from "./cartoonRoles.ts";
import { workFolder } from "./cartoonResume.ts";
import type { CartoonVoice, Timed } from "./cartoonVoice.ts";
import { makeWide, wideId } from "./cartoonWide.ts";
import { CARTOON_DIR } from "./config.ts";
import { canRedraw } from "./cutout.ts";
import { styleOf } from "./cutoutLook.ts";
import { handOver } from "./cover.ts";
import { deliver } from "./deliver.ts";
import { readJson, writeJson } from "./dub.ts";
import type { Log } from "./skill.ts";

type Film = CartoonResult & { request?: CartoonRequest };
type Timing = { duration: number; frames: number; phrases: Timed[] };

const metaFile = (id: string) => path.join(CARTOON_DIR, `${id}.json`);
const timingIn = (dir: string) => path.join(dir, "work", "phrases.json");
const isId = (id: string) => /^[A-Za-z0-9_-]+$/.test(id);

/** Whether the pictures of this version, and the times of its lines, are still here. */
export function canRevoice(film: Pick<CartoonResult, "id" | "set" | "style" | "shape">): boolean {
  const set = film.set ?? film.id;
  if (!isId(film.id) || !isId(set) || film.id.endsWith("-wide")) return false;
  const work = workFolder(set);
  if (!existsSync(timingIn(work)) || !existsSync(timingIn(cutOf(work, set, film.id)))) return false;
  return styleOf(film) === "cutout"
    ? canRedraw(work)
    : existsSync(path.join(work, "frames", "f0000.jpg")) && existsSync(path.join(work, "audio", "audio.py"));
}

/** One film's versions that have a voice of their own, the drawn one first. The 16:9 ones follow these. */
async function versionsOf(id: string): Promise<Film[]> {
  if (!isId(id)) throw new Error("That is not a cartoon id.");
  const first = await readJson<Film>(metaFile(id));
  if (!first?.file) throw new Error("There is no such cartoon in the library.");
  const rest: Film[] = [];
  for (const name of (await readdir(CARTOON_DIR)).filter((n) => n.startsWith(`${id}-`) && n.endsWith(".json")).sort()) {
    const one = await readJson<Film>(path.join(CARTOON_DIR, name));
    if (one?.file && one.set === id && one.id !== id && !one.id.endsWith("-wide")) rest.push(one);
  }
  return [first, ...rest];
}

export interface VoicesNow {
  /** Every version whose voice can be changed. */
  versions: { id: string; language?: string; voice: string }[];
  /** Everybody else who talks in it, and the voice each has. */
  people: { key: string; name: string; voice: string }[];
}

/** Who speaks in a film now, to choose from. */
export async function voicesNow(id: string): Promise<VoicesNow> {
  const all = (await versionsOf(id)).filter(canRevoice);
  if (!all.length) throw new Error("The pictures of this film are not on this computer any more, so its voice cannot be changed.");
  const [film] = all;
  const asked = film.request;
  const timing = await readJson<Timing>(timingIn(workFolder(id)));
  const who = [...new Set((timing?.phrases ?? []).flatMap((one) => one.who ?? []))];
  const narrator = (one: Film) => (one.request ? tellerOf(one.request.voice, one.request.voices).key : "");
  return {
    versions: all.map((one) => ({ id: one.id, ...(one.language ? { language: one.language } : {}), voice: narrator(one) })),
    people: who.map((key) => ({
      key,
      name: tagFor(key, asked?.character ?? DEFAULT_CHARACTER, film.language ?? "Khmer", asked ? peopleOf(asked) : undefined),
      voice: asked?.voices?.[key]?.key || narrator(film),
    })),
  };
}

export interface RevoiceAsk {
  /** The narrator, or the only voice there is. */
  voice: CartoonVoice;
  /** Voices for the people who talk, by who they are. One left out keeps theirs. */
  voices?: Record<string, string>;
  /** Which versions, by id. All of them when unsaid. */
  versions?: string[];
}

/** What the request says after the change: how it is read stays, unless that was sent as well. The film's own narrator is where the new one goes, if it had one. */
export function withVoices(request: CartoonRequest, ask: RevoiceAsk): CartoonRequest {
  const voices: RoleVoices = { ...request.voices };
  for (const [who, key] of Object.entries(ask.voices ?? {})) if (key) voices[who] = { ...voices[who], key };
  if (voices.narrator) voices.narrator = { key: ask.voice.key };
  return { ...request, voice: { ...request.voice, ...ask.voice }, ...(request.voices || ask.voices ? { voices } : {}) };
}

export const revoice = (id: string, ask: RevoiceAsk, log: Log = () => {}, signal?: AbortSignal): Promise<CartoonResult> =>
  whileMaking(id, () => speakAgain(id, ask, log, signal));

async function speakAgain(id: string, ask: RevoiceAsk, log: Log, signal?: AbortSignal): Promise<CartoonResult> {
  const all = await versionsOf(id);
  const todo = all.filter((one) => canRevoice(one) && (!ask.versions?.length || ask.versions.includes(one.id)));
  if (!todo.length) throw new Error("The pictures of this film are not on this computer any more, so its voice cannot be changed.");
  const hadWide = todo.some((one) => existsSync(metaFile(wideId(one.id))));
  const now = new Map(all.map((one) => [one.id, one]));

  let wrong: Error | undefined;
  let made = 0;
  for (const one of todo) {
    log("");
    log(`── ${one.title}: the same film with another voice${todo.length > 1 ? ` (${one.language ?? "one"}, ${made + 1} of ${todo.length})` : ""}`);
    try {
      now.set(one.id, await again(one, all[0], ask, log, signal));
      made++;
    } catch (e) {
      if (signal?.aborted) throw made ? new Error(`Stopped. ${made} of ${todo.length} versions have the new voice; the rest are as they were.`) : e;
      wrong = e as Error;
      log(`  the ${one.language ?? "other"} one keeps its old voice: ${wrong.message}`);
    }
  }
  if (!made) throw wrong!;

  const versions = all.map((one) => now.get(one.id)!);
  const plain = { ...versions[0], also: versions.slice(1) };
  if (!hadWide) return plain;
  // One with the old voice is older than the film it belongs to, so it is made again.
  try {
    return await makeWide(id, log, signal);
  } catch (e) {
    log(`  the 16:9 version still has the old voice: ${(e as Error).message}`);
    return plain;
  }
}

async function again(film: Film, drawn: Film, ask: RevoiceAsk, log: Log, signal?: AbortSignal): Promise<Film> {
  const work = workFolder(drawn.id);
  const from = cutOf(work, drawn.id, film.id);
  const was = await readJson<Timing>(timingIn(work));
  const mine = await readJson<Timing>(timingIn(from));
  if (!was?.phrases?.length || !mine?.phrases?.length) throw new Error("the times of its lines are not saved any more");
  if (!film.request) throw new Error("how it was made is not saved any more");
  const request = withVoices(film.request, ask);
  const flat = styleOf(film) === "cutout";
  const language = film.language ?? "Khmer";

  // Beside the one it takes the place of, which is still what the film was made from.
  const into = path.join(work, "lang", `${film.id}.new`);
  for (const old of ["frames", "out"]) await rm(path.join(into, old), { recursive: true, force: true });
  await mkdir(path.join(into, "work"), { recursive: true });
  const signs = path.join(from, "work", "words.json");
  if (existsSync(signs)) await cp(signs, path.join(into, "work", "words.json"));

  // On this disk a copy takes no room until one of the two changes.
  const before = path.join(work, "before-voice");
  await mkdir(before, { recursive: true });
  for (const name of [film.file, film.voice]) {
    if (name && existsSync(path.join(CARTOON_DIR, name)))
      await copyFile(path.join(CARTOON_DIR, name), path.join(before, name), constants.COPYFILE_FICLONE);
  }

  const got = await makeInLanguage(
    {
      work,
      was: was.phrases.map((one) => ({ ...one, spoken: one.spoken ?? one.end - one.start })),
      sourceFrames: was.frames,
      spokenIn: drawn.language ?? language,
      language,
      title: film.title,
      voice: narratorOf(request),
      voices: request.voices,
      people: peopleOf(request),
      plain: plainIn(request, film.script),
      id: film.id,
      character: formulaOf(request) === "skill" ? undefined : request.character ?? DEFAULT_CHARACTER,
      // One from before there were captions does not get them now.
      captions: request.captions !== false && existsSync(path.join(from, "work", "captions.ass")),
      captionsAt: request.captionsAt ?? "bottom",
      shape: film.shape ?? "tall",
      setting: cartoonSetting(request),
      redraw: flat,
      lesson: styleOf(film) === "explain3d",
      lips: styleOf(film) === "toon3d",
      again: { lines: mine.phrases.map((one) => one.text), into, signs: existsSync(signs) },
    },
    log,
    signal,
  );

  // It is in the library from here. The next change starts from this one's folder.
  const home = path.join(work, "lang", film.id);
  const old = `${home}.old`;
  await rm(old, { recursive: true, force: true });
  if (existsSync(home)) await rename(home, old);
  await rename(into, home);
  await rm(old, { recursive: true, force: true });

  const result: Film = {
    ...film, file: got.file, voice: got.voice, seconds: got.seconds, bytes: got.bytes, created: Date.now(), request,
  };
  if (request.saveTo?.trim()) result.saved = await deliver(request.saveTo, CARTOON_DIR, { title: film.title, file: got.file }, log);
  if (film.covers) await handOver(film.covers, CARTOON_DIR, result.saved).catch(() => {});
  await writeJson(metaFile(film.id), result);
  return result;
}
