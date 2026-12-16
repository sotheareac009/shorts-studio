/**
 * A motion film's frames.
 *
 * The page is written here and the clock is turned by `capture`, which is the
 * same loop the lesson renderer uses: browser to ffmpeg with nothing on disk
 * in between. What is left in this file is the part that is actually about
 * motion films — how big one is, how long it is, and which fonts its page
 * needs.
 */

import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { FONT_DIR, WORK_DIR } from "../config.ts";
import { capture } from "./capture.ts";
import { pageFor } from "./page.ts";
import { filmSeconds, type MotionFilm } from "./scene.ts";

export interface FilmResult {
  file: string;
  seconds: number;
  frames: number;
  /** How long the render took, in seconds — frames per second comes from this. */
  took: number;
}

export async function renderFilm(
  film: MotionFilm,
  out: string,
  log: (line: string) => void = () => {},
  signal?: AbortSignal,
): Promise<FilmResult> {
  const width = film.width ?? 1080;
  const height = film.height ?? 1920;
  const fps = film.fps ?? 30;
  const seconds = filmSeconds(film);

  const work = path.join(WORK_DIR, "motion");
  await mkdir(work, { recursive: true });
  const pageFile = path.join(work, `film-${Date.now()}.html`);
  await writeFile(
    pageFile,
    pageFor(film, {
      khmer: path.join(FONT_DIR, "KantumruyPro-Variable.ttf"),
      khmerBold: path.join(FONT_DIR, "KantumruyPro-Bold.ttf"),
      khmerBlack: path.join(FONT_DIR, "NotoSansKhmer-Black.ttf"),
    }),
  );

  const { frames, took } = await capture({
    page: pageFile,
    out,
    width,
    height,
    fps,
    seconds,
    log,
    signal,
  });
  return { file: out, seconds, frames, took };
}
