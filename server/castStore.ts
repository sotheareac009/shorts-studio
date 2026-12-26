/**
 * The characters that have been drawn, kept to be chosen from.
 *
 * Each is three files side by side in data/cast: the drawing itself as code
 * (`.ts`, which is the character), what was asked for (`.json`) and one frame
 * (`.png`). Only the first is needed. The other two are what makes a list
 * somebody can read, and both can be made again from what is left.
 *
 * Two drawings of the same words are two characters here. Asking for a
 * different one used to replace the first, which is no good to somebody who
 * liked the first one better.
 */

import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { CAST_DIR, CUTOUT_CAST_DIR, ROUND_CAST_DIR } from "./config.ts";
import { LookSchema, type Look, type Style } from "./cutoutLook.ts";

export interface CastEntry {
  id: string;
  /** What to call them, as typed when they were drawn. May be empty. */
  name: string;
  /** The words they were drawn from. Empty only for one drawn before this was kept. */
  appearance: string;
  created: number;
}

const goodId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,64}$/.test(id);
/**
 * Somebody drawn for 2D animations, or for 3D cartoons. They have folders of
 * their own, and a list of choices where the others have code; the rest is
 * the same.
 */
const OWN = { cutout: { dir: CUTOUT_CAST_DIR, start: "flat-" }, toon3d: { dir: ROUND_CAST_DIR, start: "round-" } } as const;
const ownOf = (style: Style) => (style === "cutout" || style === "toon3d" ? OWN[style] : undefined);
const homeOf = (id: unknown) => (typeof id === "string" ? Object.values(OWN).find((one) => id.startsWith(one.start)) : undefined);
export const isRound = (id: unknown): boolean => homeOf(id) === OWN.toon3d;
const fileOf = (id: string, kind: "ts" | "json" | "png") => {
  const own = homeOf(id);
  return own ? path.join(own.dir, `${id}.${kind === "ts" ? "look.json" : kind}`) : path.join(CAST_DIR, `${id}.${kind}`);
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The name a drawing had when there was one to a description. */
const oldId = (look: string) => createHash("sha256").update(look.toLowerCase()).digest("hex").slice(0, 16);

/** Written beside itself and moved into place, so nobody reads half a file. */
async function put(file: string, data: string | Buffer): Promise<void> {
  const fresh = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  await writeFile(fresh, data);
  await rename(fresh, file);
}

export async function readEntry(id: unknown): Promise<CastEntry | null> {
  if (!goodId(id) || !existsSync(fileOf(id, "ts"))) return null;
  let kept: Partial<CastEntry> = {};
  try {
    kept = JSON.parse(await readFile(fileOf(id, "json"), "utf8")) as Partial<CastEntry>;
  } catch {
    /* drawn before the words were kept, or the note is damaged: the drawing still counts */
  }
  return {
    id,
    name: typeof kept.name === "string" ? kept.name : "",
    appearance: typeof kept.appearance === "string" ? kept.appearance : "",
    created: Number(kept.created) || (await stat(fileOf(id, "ts"))).mtimeMs,
  };
}

/** Everybody, newest first. */
export async function castList(style: Style = "toon"): Promise<CastEntry[]> {
  const own = ownOf(style), [dir, end] = own ? [own.dir, ".look.json"] : [CAST_DIR, ".ts"];
  const files = await readdir(dir).catch(() => [] as string[]);
  const all = await Promise.all(
    files.filter((name) => name.endsWith(end)).map((name) => readEntry(name.slice(0, -end.length)).catch(() => null)),
  );
  return all.filter((one): one is CastEntry => !!one).sort((a, b) => b.created - a.created);
}

/**
 * Whether a character is what somebody is looking for: every word typed is
 * somewhere in the name or the description.
 *
 * An English word is matched from its start, so "king" is not in "looking" nor
 * "male" in "female". Khmer has no spaces between words and pasted Khmer often has invisible
 * ones, so those are taken out of both sides before they are compared.
 */
export function castMatches(one: { name?: string; appearance?: string }, text: string): boolean {
  const plain = (words: string) => words.normalize("NFC").toLowerCase().replace(/[\u200b-\u200d\ufeff]/g, "");
  const about = plain(`${one.name ?? ""} ${one.appearance ?? ""}`);
  return plain(text).split(/\s+/).filter(Boolean).every((word) => {
    for (let at = about.indexOf(word); at >= 0; at = about.indexOf(word, at + 1))
      if (!/^[a-z0-9]/.test(word) || !/[a-z0-9]/.test(about[at - 1] ?? "")) return true;
    return false;
  });
}

/** Everybody who matches, the ones found by name ahead of those found by description. */
export function searchCast<T extends { name?: string; appearance?: string }>(all: T[], text: string): T[] {
  const named = (one: T) => castMatches({ name: one.name }, text);
  const found = all.filter((one) => castMatches(one, text));
  return [...found.filter(named), ...found.filter((one) => !named(one))];
}

/**
 * Who a film means: the one that was picked, or the latest drawn from the
 * same words. A pick that has since been deleted falls back to the words.
 */
export async function findCast(look: string, id?: string, style: Style = "toon"): Promise<CastEntry | null> {
  const picked = await readEntry(id);
  if (picked) return picked;
  if (!look) return null;
  const match = (await castList(style)).find((one) => same(one.appearance, look));
  if (match || ownOf(style)) return match ?? null;
  const old = await readEntry(oldId(look));
  if (!old || old.appearance) return null;
  // Drawn before the words were kept, and here are the words.
  return noteCast({ ...old, appearance: look });
}

export async function noteCast(entry: CastEntry): Promise<CastEntry> {
  await put(fileOf(entry.id, "json"), JSON.stringify(entry, null, 2));
  return entry;
}

export const heroOf = (id: string): string => fileOf(id, "ts");
export const readHero = (id: string): Promise<string> => readFile(fileOf(id, "ts"), "utf8");

/** The choices somebody in a 2D animation or a 3D cartoon is drawn from, or nothing for anybody else. */
export async function readLook(id: unknown): Promise<Look | null> {
  if (!homeOf(id) || !(await readEntry(id))) return null;
  return LookSchema.parse(JSON.parse(await readFile(fileOf(id as string, "ts"), "utf8")));
}

export async function addLook(look: Look, about: { name?: string; appearance: string }, image: string, style: Style = "cutout"): Promise<CastEntry> {
  return addCast(`${JSON.stringify(look, null, 1)}\n`, about, image, style);
}

export async function addCast(
  hero: string,
  about: { name?: string; appearance: string },
  image?: string,
  style: Style = "toon",
): Promise<CastEntry> {
  const own = ownOf(style);
  await mkdir(own?.dir ?? CAST_DIR, { recursive: true });
  const id = `${own?.start ?? ""}${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  if (image) await saveFrame(id, image);
  const entry = await noteCast({ id, name: (about.name ?? "").trim().slice(0, 80), appearance: about.appearance, created: Date.now() });
  // The drawing last: it is what makes the entry exist.
  await put(fileOf(id, "ts"), hero);
  return entry;
}

/** The frame, from the data URL it was drawn as. */
export const saveFrame = (id: string, image: string): Promise<void> =>
  put(fileOf(id, "png"), Buffer.from(image.slice(image.indexOf(",") + 1), "base64"));

export async function readFrame(id: string): Promise<Buffer | null> {
  return goodId(id) ? readFile(fileOf(id, "png")).catch(() => null) : null;
}

export async function renameCast(id: string, name: unknown): Promise<CastEntry> {
  const entry = await readEntry(id);
  if (!entry) throw new Error("There is no such character.");
  const called = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  if (!called) throw new Error("Type a name first.");
  return noteCast({ ...entry, name: called });
}

/** Films already made or being drawn have a copy of their own and keep it. */
export async function removeCast(id: string): Promise<void> {
  if (!(await readEntry(id))) throw new Error("There is no such character.");
  for (const kind of ["ts", "json", "png"] as const) await rm(fileOf(id, kind), { force: true });
}
