/**
 * One page of a library, cut here rather than in the window.
 *
 * Asked for with `?page=0&size=10`. Without `page` every route answers as it
 * always did, with the whole list, because the engine's own page and copies
 * of the app installed before this existed still ask that way.
 */

/** More than any page shows; a guard against `?size=1e9`, not a setting. */
const MOST = 100;

export interface Page<T> {
  items: T[];
  /** The page actually given, from nought: the last one when asked past it. */
  page: number;
  pages: number;
  total: number;
}

const whole = (value: unknown, otherwise: number) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 0 ? n : otherwise;
};

/** The page a request asks for, or null when it does not ask for one. */
export function pageOf<T>(all: T[], query: unknown): Page<T> | null {
  const asked = (query ?? {}) as { page?: unknown; size?: unknown };
  if (asked.page === undefined) return null;
  const size = Math.min(MOST, whole(asked.size, 10) || 10);
  const pages = Math.max(1, Math.ceil(all.length / size));
  // Deleting the last thing on the last page takes the page with it.
  const page = Math.min(whole(asked.page, 0), pages - 1);
  return { items: all.slice(page * size, (page + 1) * size), page, pages, total: all.length };
}

interface Sister {
  id: string;
  set?: string;
  language?: string;
}

/**
 * Every language of one short, itself included.
 *
 * The same rule as `sameShort` in the app's shortsApi.ts, and here because a
 * short's other languages may be on a different page: the window only has the
 * page it is showing, so the engine has to find them.
 */
export function sameShort<T extends Sister>(item: T, all: T[]): T[] {
  if (item.set) return all.filter((one) => one.set === item.set);
  const stem = item.id.replace(/-\d+$/, "");
  if (!item.language || stem === item.id) return [item];
  const maybe = all.filter((one) => one.id.replace(/-\d+$/, "") === stem && !one.set);
  const languages = maybe.map((one) => one.language);
  // A batch numbers its ideas the same way, and those share a language.
  if (languages.some((one) => !one) || new Set(languages).size !== languages.length) return [item];
  return maybe;
}

/** Every film from the same list of ideas as this one, itself included. */
export function sameList<T extends { id: string }>(id: string, all: T[]): T[] {
  const list = /^([0-9a-f]{16})-\d+$/.exec(id)?.[1];
  return all.filter((one) => (list ? one.id.startsWith(`${list}-`) : one.id === id));
}

/** A batch that made something, newest video first in `created`, its videos in the order of its ideas. */
export interface Batch<T> {
  id: string;
  created: number;
  videos: T[];
}

/**
 * The shorts library, put back into the batches it was made in.
 *
 * Nothing else remembers a finished batch, and nothing has to: a batch numbers
 * its videos `<run>-<idea>`, or `<run>-<idea>-<language>` in several. One short
 * in several languages is `<run>-<language>`, which looks like the first of
 * those and is told apart by its `set`, or by `sameShort` before there was one.
 */
export function batchesIn<T extends Sister & { created: number }>(all: T[]): Batch<T>[] {
  const found = new Map<string, { video: T; idea: number; language: number }[]>();
  for (const video of all) {
    const [, run, idea, language] = /^([0-9a-f]{16})-(\d+)(?:-(\d+))?$/.exec(video.id) ?? [];
    if (!run) continue;
    if (!language && (video.set || sameShort(video, all).length > 1)) continue;
    found.set(run, [...(found.get(run) ?? []), { video, idea: Number(idea), language: Number(language ?? 0) }]);
  }
  return [...found]
    .map(([id, those]) => ({
      id,
      created: Math.max(...those.map((one) => one.video.created)),
      videos: those.sort((a, b) => a.idea - b.idea || a.language - b.language).map((one) => one.video),
    }))
    .sort((a, b) => b.created - a.created);
}
