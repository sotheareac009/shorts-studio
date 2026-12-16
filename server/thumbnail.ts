/**
 * The cover picture, saved when the video is.
 *
 * A short needs a still to post with it, and the obvious way of getting one is
 * wrong: a frame grabbed out of the finished video has the captions burned
 * into it and whatever position the Ken Burns move had reached at that
 * instant. The scene's own picture has neither — it is the same image the
 * video opens on, before anything was written over it or moved across it.
 *
 * So the cover is the first scene's picture, covering the video's frame
 * exactly: scaled up until it fills and cropped from the middle, so it is
 * never letterboxed or squashed whatever shape it arrived in. Written as JPEG
 * because a 1080×1920 PNG is several megabytes and everywhere this gets posted
 * has a limit — YouTube's is 2 MB.
 *
 * No words are put on it. No model is called either: the picture already
 * exists, so this costs nothing and takes about a second.
 *
 * **It is never allowed to fail the render.** The video behind it is minutes
 * of this machine's GPU. A cover that cannot be written is a line in the log
 * and one missing file, not a lost video.
 */

import { stat, unlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { ffmpegInfo } from "./ffmpeg.ts";
import { FRAME_H, FRAME_W } from "./images.ts";

const run = promisify(execFile);

/**
 * Save the cover beside the video and return its filename.
 *
 * `picture` is the first scene's still. Without one there is no cover and no
 * complaint: a video whose pictures all failed has nothing to be the cover of,
 * and a blank rectangle is not worth writing.
 */
export async function drawCover(
  picture: string | undefined,
  videoFile: string,
  log: (line: string) => void,
): Promise<string | undefined> {
  if (!picture) return undefined;

  const file = videoFile.replace(/\.mp4$/, ".jpg");
  // If the video were ever named something else, that replace would be a
  // no-op and the next lines would write a JPEG over the finished film.
  if (file === videoFile) return undefined;

  try {
    const { bin: ff } = await ffmpegInfo();
    await run(
      ff,
      [
        "-y", "-i", picture,
        "-vf",
        `scale=${FRAME_W}:${FRAME_H}:force_original_aspect_ratio=increase,` +
          `crop=${FRAME_W}:${FRAME_H}`,
        "-frames:v", "1",
        // q=3 is visually clean at about a third of a megabyte.
        "-q:v", "3",
        file,
      ],
      { maxBuffer: 8 << 20 },
    );
    const { size } = await stat(file);
    if (size < 2_000) throw new Error("the cover came out empty");
    log(`Thumbnail: ${path.basename(file)} · ${(size / 1e3).toFixed(0)} kB`);
    return path.basename(file);
  } catch (error) {
    await unlink(file).catch(() => undefined);
    log(`No thumbnail this time: ${(error as Error).message}`);
    return undefined;
  }
}
