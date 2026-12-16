/**
 * Saved styles.
 *
 * A film that came out right is worth keeping as a style, not as a memory of
 * which dropdowns were set. This stores the dress of a film under a name —
 * its look and its five composition dials — so the next film can be made in
 * the same house style instead of being composed from its own title.
 *
 * One small JSON file, like everything else here. The folder is the database.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { MOTION_DIR } from "../config.ts";
import type { Design, Look } from "./scene.ts";

export interface SavedStyle {
  name: string;
  look: Look;
  design: Design;
  /** The film it was taken from, so it can be traced back. */
  from?: string;
  created: number;
}

const FILE = path.join(MOTION_DIR, "styles.json");

export async function list(): Promise<SavedStyle[]> {
  try {
    const saved = JSON.parse(await readFile(FILE, "utf8")) as SavedStyle[];
    return Array.isArray(saved) ? saved.sort((a, b) => b.created - a.created) : [];
  } catch {
    return [];
  }
}

/** Keep one, replacing any style of the same name. */
export async function save(style: Omit<SavedStyle, "created">): Promise<SavedStyle[]> {
  const name = style.name.trim().slice(0, 40);
  if (!name) throw new Error("A style needs a name.");
  const all = (await list()).filter((s) => s.name.toLowerCase() !== name.toLowerCase());
  all.push({ ...style, name, created: Date.now() });
  await mkdir(MOTION_DIR, { recursive: true });
  await writeFile(FILE, JSON.stringify(all.slice(-50), null, 2));
  return list();
}

export async function remove(name: string): Promise<SavedStyle[]> {
  const all = (await list()).filter((s) => s.name.toLowerCase() !== name.toLowerCase());
  await writeFile(FILE, JSON.stringify(all, null, 2));
  return list();
}

export async function get(name: string): Promise<SavedStyle | null> {
  return (await list()).find((s) => s.name.toLowerCase() === name.toLowerCase()) ?? null;
}
