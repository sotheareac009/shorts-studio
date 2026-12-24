/**
 * The shape of a cartoon's picture: 9:16 for a phone, 16:9 for a screen.
 *
 * Both hold the same number of pixels and the same height of world, so a film
 * drawn tall opens out sideways when it is drawn wide: nothing in the tall
 * picture is lost, and the set goes on where the edges used to be.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type Shape = "tall" | "wide";

export const SIZE: Record<Shape, { w: number; h: number; ratio: string }> = {
  tall: { w: 1080, h: 1920, ratio: "9:16" },
  wide: { w: 1920, h: 1080, ratio: "16:9" },
};

/** The shapes asked for, tall first and tall when nothing was said. */
export function shapesOf(asked: unknown): Shape[] {
  const list = Array.isArray(asked) ? asked : [];
  const got = (["tall", "wide"] as const).filter((one) => list.includes(one));
  return got.length ? got : ["tall"];
}

/** The one the film is composed and drawn in; the other is drawn after it. */
export const firstShape = (asked: unknown): Shape => shapesOf(asked)[0];

const TALL_LINE = "const WIDE = 1080, TALL = 1920;";
const WIDE_LINE = "const WIDE = 1920, TALL = 1080;";

/** Whether this page's size is where it is expected, so it can be changed. */
export const canTurn = (main: string) => main.includes(TALL_LINE) || main.includes(WIDE_LINE);

/** Turn a page wide. Doing it twice is the same as doing it once. */
export async function turnWide(web: string): Promise<void> {
  const file = path.join(web, "main.ts");
  const main = await readFile(file, "utf8");
  if (!canTurn(main)) throw new Error("This film's page does not say its size where it is expected, so it cannot be drawn wide.");
  if (main.includes(TALL_LINE)) await writeFile(file, main.replace(TALL_LINE, WIDE_LINE));
}
