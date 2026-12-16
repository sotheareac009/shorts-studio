/**
 * Finding an ffmpeg that can do the job, and running it.
 *
 * "ffmpeg is installed" is not the test. Homebrew's current ffmpeg formula
 * (9.x and 8.x) is built **without libass**, so `ass` and `subtitles` are not
 * filters it has — on a machine with that build, every render would get all
 * the way to the last step and then fail with "No such filter: 'ass'". The
 * check below is therefore for the filter, not for the binary, and the keg-only
 * `ffmpeg@7` (which still ships libass) is preferred when it is present.
 */

import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export class FfmpegError extends Error {}

const CANDIDATES = [
  process.env.FFMPEG_BIN,
  "/opt/homebrew/opt/ffmpeg@7/bin/ffmpeg",
  "/usr/local/opt/ffmpeg@7/bin/ffmpeg",
  "ffmpeg",
].filter(Boolean) as string[];

export interface FfmpegInfo {
  bin: string;
  probe: string;
  version: string;
  /** Can it burn subtitles? Without this, captions are impossible. */
  ass: boolean;
}

let cached: FfmpegInfo | null = null;

async function inspect(bin: string): Promise<FfmpegInfo | null> {
  try {
    const { stdout: filters } = await execFileAsync(bin, ["-hide_banner", "-filters"], {
      timeout: 15_000,
      maxBuffer: 8 << 20,
    });
    const { stdout: version } = await execFileAsync(bin, ["-version"], { timeout: 15_000 });
    // ffprobe sits beside ffmpeg in every build we care about.
    const probe = bin.endsWith("ffmpeg") ? `${bin.slice(0, -6)}ffprobe` : "ffprobe";
    return {
      bin,
      probe: bin === "ffmpeg" ? "ffprobe" : existsSync(probe) ? probe : "ffprobe",
      version: version.split("\n")[0].replace(/ Copyright.*/, "").trim(),
      ass: /^\s*\S+\s+ass\s/m.test(filters),
    };
  } catch {
    return null;
  }
}

/** The best ffmpeg on this machine: one with libass if there is one. */
export async function ffmpegInfo(): Promise<FfmpegInfo> {
  if (cached) return cached;
  const found: FfmpegInfo[] = [];
  for (const candidate of CANDIDATES) {
    if (candidate.includes("/") && !existsSync(candidate)) continue;
    const info = await inspect(candidate);
    if (info) found.push(info);
    if (info?.ass) break; // good enough; stop looking
  }
  if (found.length === 0) {
    throw new FfmpegError(
      "ffmpeg is not installed. Install it with: brew install ffmpeg@7",
    );
  }
  cached = found.find((f) => f.ass) ?? found[0];
  return cached;
}

/**
 * Run ffmpeg. Its whole output is kept, because the one line that explains a
 * failure is usually a hundred lines above the end.
 *
 * The signal is what makes Stop mean stop. A render is a handful of long
 * ffmpeg calls with a few milliseconds of JavaScript between them, so a
 * cancel that is only checked between the calls does nothing for the minute
 * that matters — and if a call ever hangs, nothing at all.
 */
export async function ffmpeg(
  args: string[],
  label = "ffmpeg",
  signal?: AbortSignal,
  timeoutMs = 45 * 60_000,
): Promise<void> {
  const { bin } = await ffmpegInfo();
  if (signal?.aborted) throw new Error("Cancelled.");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(bin, ["-hide_banner", "-loglevel", "error", "-y", ...args], { signal });
    let err = "";
    /*
     * Nothing may run forever.
     *
     * One mix sat at 98% of a processor for thirty minutes with its output
     * file already complete — the same command, run again by hand on the same
     * files, finished in three tenths of a second, so the cause is still
     * unknown. An unexplained hang is exactly the thing that must not be able
     * to cost half an hour, so every call now has an end.
     */
    const limit = setTimeout(() => {
      err += `\n${label} was still running after ${Math.round(timeoutMs / 1000)}s and was stopped.`;
      child.kill("SIGKILL");
    }, timeoutMs);
    // Drained, not ignored: an unread pipe that fills will block ffmpeg
    // itself, which looks exactly like a hang.
    child.stdout?.on("data", () => {});
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) =>
      reject(signal?.aborted ? new Error("Cancelled.") : new FfmpegError(`${label}: ${e.message}`)),
    );
    child.on("close", (code) => {
      clearTimeout(limit);
      return code === 0
        ? resolve()
        : reject(
            signal?.aborted
              ? new Error("Cancelled.")
              : new FfmpegError(`${label} failed: ${err.trim().split("\n").slice(-3).join(" ")}`),
          );
    });
  });
}

/** Length of a media file in seconds. */
export async function duration(file: string): Promise<number> {
  const { probe } = await ffmpegInfo();
  const { stdout } = await execFileAsync(probe, [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=nw=1:nk=1",
    file,
  ]);
  const seconds = Number(stdout.trim());
  if (!Number.isFinite(seconds)) throw new FfmpegError(`Could not read the length of ${file}`);
  return seconds;
}

/**
 * Run ffmpeg for what it prints, not for what it writes.
 *
 * The filters that measure something (`astats`, `ebur128`, `silencedetect`)
 * report through metadata or the log rather than through an output file, so
 * reading them back means keeping stdout — which `ffmpeg()` above throws away.
 */
export async function ffmpegText(args: string[], label = "ffmpeg"): Promise<string> {
  const { bin } = await ffmpegInfo();
  try {
    const { stdout } = await execFileAsync(bin, ["-hide_banner", "-loglevel", "error", ...args], {
      timeout: 120_000,
      maxBuffer: 32 << 20,
    });
    return stdout;
  } catch (e) {
    throw new FfmpegError(`${label}: ${(e as Error).message.split("\n")[0]}`);
  }
}
