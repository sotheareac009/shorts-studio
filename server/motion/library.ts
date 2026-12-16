/**
 * Finished motion films on disk.
 *
 * The same idea as the picture library next door, in its own folder: every
 * film leaves an .mp4 and a .json beside it, and this reads the .json files
 * back. Separate from the other one on purpose — the two kinds of video are
 * made of different things, and a list that mixes them would hand a film to a
 * screen that expects pictures and scenes.
 */

import { readdir, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { MOTION_DIR } from "../config.ts";
import type { MotionRenderRequest, MotionResult } from "./render.ts";

export interface MotionItem extends MotionResult {
  request?: MotionRenderRequest;
}

/** Newest first, capped at the most recent 300. */
export async function list(): Promise<MotionItem[]> {
  let names: string[];
  try {
    names = await readdir(MOTION_DIR);
  } catch {
    return [];
  }
  const items: MotionItem[] = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    try {
      const item = JSON.parse(await readFile(path.join(MOTION_DIR, name), "utf8")) as MotionItem;
      if (item?.file) items.push(item);
    } catch {
      /* a half-written meta file is skipped, not fatal */
    }
  }
  return items.sort((a, b) => b.created - a.created).slice(0, 300);
}

export async function remove(id: string): Promise<boolean> {
  const item = (await list()).find((i) => i.id === id);
  if (!item) return false;
  for (const file of [item.file, item.file.replace(/\.mp4$/, ".json")]) {
    await unlink(path.join(MOTION_DIR, file)).catch(() => undefined);
  }
  return true;
}
