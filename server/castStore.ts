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
import { CAST_DIR } from "./config.ts";

export interface CastEntry {
  id: string;
  /** What to call them, as typed when they were drawn. May be empty. */
  name: string;
  /** The words they were drawn from. Empty only for one drawn before this was kept. */
  appearance: string;
  created: number;
}

const goodId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,64}$/.test(id);
const fileOf = (id: string, kind: "ts" | "json" | "png") => path.join(CAST_DIR, `${id}.${kind}`);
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
export async function castList(): Promise<CastEntry[]> {
  const files = await readdir(CAST_DIR).catch(() => [] as string[]);
  const all = await Promise.all(
    files.filter((name) => name.endsWith(".ts")).map((name) => readEntry(name.slice(0, -3)).catch(() => null)),
  );
  return all.filter((one): one is CastEntry => !!one).sort((a, b) => b.created - a.created);
}

/**
 * Who a film means: the one that was picked, or the latest drawn from the
 * same words. A pick that has since been deleted falls back to the words.
 */
export async function findCast(look: string, id?: string): Promise<CastEntry | null> {
  const picked = await readEntry(id);
  if (picked) return picked;
  if (!look) return null;
  const match = (await castList()).find((one) => same(one.appearance, look));
  if (match) return match;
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

export async function addCast(
  hero: string,
  about: { name?: string; appearance: string },
  image?: string,
): Promise<CastEntry> {
  await mkdir(CAST_DIR, { recursive: true });
  const id = randomUUID().replace(/-/g, "").slice(0, 16);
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
