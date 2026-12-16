/**
 * The same film, faster or slower, without writing it again.
 *
 * Pace is decided while the skill composes, so it cannot be changed on a
 * finished render — but the render is not the only thing that survives. The
 * page is kept too, and the skill's whole contract is that `window.seek(t)`
 * is a pure function of time: ask it for second 12 and you get second 12,
 * whenever and in whatever order you ask.
 *
 * So a faster cut of an existing film is not a re-write and not a guess. It
 * is the same animation, sampled on a different clock: frame `i` is drawn at
 * `i / fps × speed` instead of `i / fps`. Every frame is drawn properly at
 * its new moment, so camera moves stay smooth — unlike dropping frames out
 * of the finished MP4, which judders exactly where this style is at its best.
 *
 * The sound that came with it is stretched to match with `atempo`, which
 * changes tempo without touching pitch, so the music still sounds like
 * itself and the effects stay on their moments.
 *
 * It costs a render and no model: minutes, and nothing of the plan.
 */

import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { EXPLAINER_DIR, WORK_DIR } from "../config.ts";
import { duration, ffmpeg, ffmpegInfo } from "../ffmpeg.ts";
import { Shutter } from "../motion/chrome.ts";
import { list, type ExplainerResult } from "./run.ts";

/** What the page says about itself. */
interface Film {
  w: number;
  h: number;
  duration: number;
}

export interface RetimeRequest {
  id: string;
  /** 1.25 is a quarter faster; 0.85 is slower. Held to something sane. */
  speed: number;
  fps?: number;
}

const label = (speed: number) => `${speed.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}x`;

export async function retime(
  request: RetimeRequest,
  jobId: string,
  log: (line: string) => void = () => {},
  signal?: AbortSignal,
): Promise<ExplainerResult> {
  const stop = () => {
    if (signal?.aborted) throw new Error("Cancelled.");
  };

  const all = await list();
  const asked = all.find((item) => item.id === request.id);
  if (!asked) throw new Error("No such explainer.");
  // A voiced copy has no page of its own; the film underneath it does.
  const byName = /^(.+)-[a-z]{2}$/.exec(asked.id)?.[1];
  const made =
    (asked.source ? all.find((i) => i.id === asked.source) : undefined) ??
    (byName ? all.find((i) => i.id === byName) : undefined) ??
    asked;

  const page = made.page ? path.join(EXPLAINER_DIR, made.page) : "";
  if (!page || !existsSync(page)) {
    throw new Error(
      "That film's page was not kept, so it cannot be re-timed — only re-made from its brief.",
    );
  }
  const source = path.join(EXPLAINER_DIR, made.file);

  const speed = Math.max(0.6, Math.min(2, Number(request.speed) || 1));
  if (Math.abs(speed - 1) < 0.02) throw new Error("That is the speed it already is.");
  const fps = request.fps ?? 30;

  const work = path.join(WORK_DIR, "explainer", `${jobId}-retime`);
  await mkdir(work, { recursive: true });

  // ── 1. What the page thinks it is ──────────────────────────────────────
  stop();
  const shutter = new Shutter();
  const silent = path.join(work, "silent.mp4");
  let film: Film;
  try {
    // Opened at a nominal size first, because the page is asked for its own.
    await shutter.open(`file://${page}?render`, 1080, 1920);
    film = JSON.parse(
      await shutter.read("JSON.stringify(window.VIDEO || {w:1080,h:1920,duration:0})"),
    ) as Film;
    if (!film?.duration) throw new Error("that page does not say how long it is");
    await shutter.close();

    const frames = Math.max(1, Math.round((film.duration / speed) * fps));
    log(
      `Re-timing ${film.duration.toFixed(1)}s at ${label(speed)} — ` +
        `${(film.duration / speed).toFixed(1)}s, ${frames} frames at ${film.w}×${film.h}`,
    );

    // ── 2. Draw every frame at its new moment ────────────────────────────
    const again = new Shutter();
    const { bin } = await ffmpegInfo();
    const encoder = spawn(bin, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "image2pipe", "-framerate", String(fps), "-i", "-",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-pix_fmt", "yuv420p", "-r", String(fps),
      silent,
    ]);
    let trouble = "";
    encoder.stderr.on("data", (d) => (trouble += d));

    try {
      await again.open(`file://${page}?render`, film.w, film.h);
      const began = Date.now();
      let said = 0;
      for (let i = 0; i < frames; i++) {
        if (signal?.aborted) throw new Error("Cancelled.");
        await again.eval(`window.seek(${((i / fps) * speed).toFixed(4)})`);
        const frame = await again.shoot("jpeg", 96);
        if (!encoder.stdin.write(frame)) {
          await new Promise<void>((resolve) => encoder.stdin.once("drain", resolve));
        }
        const done = Math.floor(((i + 1) / frames) * 10);
        if (done > said) {
          said = done;
          const rate = (i + 1) / ((Date.now() - began) / 1000);
          log(`  ${done * 10}% — ${i + 1}/${frames}, ${rate.toFixed(1)} frames a second`);
        }
      }
      encoder.stdin.end();
      await new Promise<void>((resolve, reject) => {
        encoder.on("close", (code) =>
          code === 0 ? resolve() : reject(new Error(`encoding failed: ${trouble.slice(-200)}`)),
        );
        encoder.on("error", reject);
      });
    } finally {
      await again.close();
      if (encoder.exitCode === null) encoder.kill();
    }
  } finally {
    await shutter.close();
  }

  // ── 3. The sound, stretched to match ───────────────────────────────────
  stop();
  const outName = `${made.id}-${label(speed).replace(".", "")}.mp4`;
  const outFile = path.join(EXPLAINER_DIR, outName);
  const hasSound = await hasAudio(source);
  log(hasSound ? `Stretching its sound to ${label(speed)}, pitch untouched` : "It has no sound to stretch");
  await ffmpeg(
    hasSound
      ? [
          "-i", silent,
          "-i", source,
          "-filter_complex", `[1:a]atempo=${speed.toFixed(4)},aresample=48000[a]`,
          "-map", "0:v", "-map", "[a]",
          "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
          "-movflags", "+faststart", "-shortest",
          outFile,
        ]
      : ["-i", silent, "-c", "copy", "-movflags", "+faststart", outFile],
    "re-timed mix",
    signal,
    20 * 60_000,
  );

  // ── 4. Keep it, with its words moved to their new seconds ──────────────
  const { size } = await stat(outFile);
  const result: ExplainerResult = {
    ...made,
    id: `${made.id}-${label(speed).replace(".", "")}`,
    title: `${made.title} — ${label(speed)}`,
    source: made.id,
    file: outName,
    page: made.page,
    seconds: await duration(outFile),
    bytes: size,
    created: Date.now(),
  };

  // A narration written for the old clock belongs on the new one, moved.
  let narration: { at: number; say: string }[] = [];
  const voiced = all.find((i) => i.source === made.id || i.id.startsWith(`${made.id}-`));
  const fromJson = voiced ? path.join(EXPLAINER_DIR, `${voiced.id}.json`) : "";
  if (fromJson && existsSync(fromJson)) {
    try {
      const was = JSON.parse(await readFile(fromJson, "utf8")) as {
        narration?: { at: number; say: string }[];
      };
      narration = (was.narration ?? []).map((line) => ({
        ...line,
        at: Number((line.at / speed).toFixed(2)),
      }));
      if (narration.length) log(`  moved ${narration.length} narration lines onto the new clock`);
    } catch {
      /* no narration to carry over */
    }
  }

  await writeFile(
    path.join(EXPLAINER_DIR, `${result.id}.json`),
    JSON.stringify(
      { ...result, request: made.request, speed, ...(narration.length ? { narration } : {}) },
      null,
      2,
    ),
  );
  log(`Done: ${outName}`);
  return result;
}

/** Does this file carry sound at all? */
async function hasAudio(file: string): Promise<boolean> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { probe } = await ffmpegInfo();
  try {
    const { stdout } = await promisify(execFile)(probe, [
      "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
      "-of", "csv=p=0", file,
    ]);
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}
