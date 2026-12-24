/**
 * Which cartoons still need a formula somebody wrote.
 *
 * Each carries its own copy, so none of them would break without it. But one
 * that is being made or waiting to be carried on is work in hand, and its
 * formula should not vanish from the list under it. A finished film does not
 * count, or a formula could never be deleted once it had been used.
 */

import { left, openBatches, type CartoonBatch } from "./cartoonBatch.ts";
import { formulaOf } from "./cartoonCast.ts";
import { unfinished, type Unfinished } from "./cartoonResume.ts";

type Told = { formula?: unknown; own?: { id: string } };
const with_ = (id: string, one: Told) => formulaOf(one) === "own" && one.own?.id === id;

/** The titles of the ones that do, each once. */
export function usesOf(
  id: string,
  films: Pick<Unfinished, "title" | "request">[],
  lists: Pick<CartoonBatch, "title" | "ideas" | "settings">[],
): string[] {
  return [
    ...new Set([
      ...films.filter((one) => with_(id, one.request)).map((one) => one.title),
      // An idea with no formula of its own is told the way the list is.
      ...lists
        .filter((list) => left(list as CartoonBatch).some((one) => with_(id, one.formula ? one : list.settings)))
        .map((list) => list.title),
    ]),
  ];
}

export const formulaUses = async (id: string): Promise<string[]> => usesOf(id, await unfinished(), await openBatches());
