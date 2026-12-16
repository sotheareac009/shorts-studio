/**
 * A page, one frame at a time, straight into ffmpeg.
 *
 * Nothing is written to disk in between. A minute and a half of 1080×1920 is
 * nearly three thousand frames and over a gigabyte of them; piping each one
 * into the encoder as it is taken means the whole film costs one file, the
 * one at the end.
 *
 * They go down the pipe as JPEG, not PNG, because that is the entire speed of
 * a render: Chrome spends 273 milliseconds making a PNG of a 1080×1920 frame
 * and 70 making a JPEG of it, which is the difference between three and a half
 * frames a second and fourteen — nine minutes against two for a ninety-second
 * film. They are on their way into an H.264 encoder that will quantise them
 * again regardless, so at quality 96 the difference does not survive to the
 * finished file.
 *
 * This is the loop on its own, with no opinion about what the page draws. The
 * motion pipeline next door built it for its own scenes; the lesson renderer
 * needs exactly the same thing for a page of a completely different shape, and
 * two copies of a frame loop would drift apart the first time one of them was
 * fixed.
 */

import { spawn } from "node:child_process";
import { ffmpegInfo } from "../ffmpeg.ts";
import { Shutter } from "./chrome.ts";

export interface CaptureRequest {
  /** The page, as an absolute path on this machine. */
  page: string;
  out: string;
  width: number;
  height: number;
  fps: number;
  seconds: number;
  /**
   * What to call to put the page at a given second.
   *
   * The motion pages answer to `renderAt`; a page written to the skill's
   * contract answers to `seek`. Both are the same idea — the frame is a pure
   * function of time — so the name is a parameter rather than a reason for a
   * second renderer.
   */
  clock?: (t: number) => string;
  /** How often to say something, as a share of the whole. Twenty is every 5%. */
  steps?: number;
  log?: (line: string) => void;
  signal?: AbortSignal;
}

export interface CaptureResult {
  frames: number;
  /** How long the render took, in seconds — frames per second comes from this. */
  took: number;
}

export async function capture(request: CaptureRequest): Promise<CaptureResult> {
  const { page, out, width, height, fps, seconds, signal } = request;
  const log = request.log ?? (() => {});
  const clock = request.clock ?? ((t: number) => `renderAt(${t.toFixed(4)})`);
  const steps = request.steps ?? 20;
  const frames = Math.max(1, Math.round(seconds * fps));

  const { bin } = await ffmpegInfo();
  const encoder = spawn(bin, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "image2pipe", "-framerate", String(fps), "-i", "-",
    "-c:v", "libx264", "-preset", "medium", "-crf", "17",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "-r", String(fps),
    out,
  ]);
  let trouble = "";
  encoder.stderr.on("data", (d) => (trouble += d));

  const shutter = new Shutter();
  const began = Date.now();
  try {
    await shutter.open(`file://${page}`, width, height);
    log(`Drawing ${frames} frames at ${width}×${height}…`);

    let said = 0;
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new Error("Cancelled.");
      await shutter.eval(clock(i / fps));
      const frame = await shutter.shoot("jpeg", 96);
      if (!encoder.stdin.write(frame)) {
        await new Promise<void>((resolve) => encoder.stdin.once("drain", resolve));
      }
      // A progress line every few percent, so a long film is not a blank wait.
      const done = Math.floor(((i + 1) / frames) * steps);
      if (done > said) {
        said = done;
        const rate = (i + 1) / ((Date.now() - began) / 1000);
        log(
          `  ${Math.round((done / steps) * 100)}% — ${i + 1}/${frames} frames, ` +
            `${rate.toFixed(1)} a second`,
        );
      }
    }
    encoder.stdin.end();
    await new Promise<void>((resolve, reject) => {
      encoder.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(`encoding failed: ${trouble.trim().slice(-300)}`)),
      );
      encoder.on("error", (e) => reject(e));
    });
  } finally {
    await shutter.close();
    if (!encoder.killed && encoder.exitCode === null) encoder.kill();
  }

  const took = (Date.now() - began) / 1000;
  log(`Drew ${frames} frames in ${took.toFixed(0)}s (${(frames / took).toFixed(1)} a second)`);
  return { frames, took };
}
