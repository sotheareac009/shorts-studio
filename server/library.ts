/**
 * Finished videos on disk.
 *
 * The folder is the database: every render leaves an .mp4, a .srt and a .json
 * beside each other, and this reads the .json files back. Nothing to migrate,
 * nothing to corrupt, and a video stays playable even if this app is deleted.
 */

import { coverFiles } from "./cover.ts";
import { readdir, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { VIDEO_DIR } from "./config.ts";
import type { RenderResult } from "./render.ts";
import type { RenderRequest } from "./render.ts";

export interface LibraryItem extends RenderResult {
  request?: RenderRequest;
}

/** Newest first, capped at the most recent 300. */
export async function list(): Promise<LibraryItem[]> {
  let names: string[];
  try {
    names = await readdir(VIDEO_DIR);
  } catch {
    return [];
  }
  const items: LibraryItem[] = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    try {
      const item = JSON.parse(await readFile(path.join(VIDEO_DIR, name), "utf8")) as LibraryItem;
      if (item?.file) items.push(item);
    } catch {
      /* a half-written meta file is skipped, not fatal */
    }
  }
  return items.sort((a, b) => b.created - a.created).slice(0, 300);
}

export async function remove(id: string): Promise<boolean> {
  const items = await list();
  const item = items.find((i) => i.id === id);
  if (!item) return false;
  const files = [item.file, item.srt, item.file.replace(/\.mp4$/, ".json")];
  if (item.thumb) files.push(item.thumb);
  files.push(...coverFiles(item.file.replace(/\.mp4$/, "")));
  for (const file of files) {
    await unlink(path.join(VIDEO_DIR, file)).catch(() => undefined);
  }
  return true;
}
