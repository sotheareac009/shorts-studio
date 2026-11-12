/**
 * Script in, finished MP4 out, entirely on this machine.
 *
 * The order of the stages is not arbitrary. Voice comes first and alone,
 * because it is the expensive half and because it decides how long everything
 * else must be: a scene's picture, its caption and its share of the music all
 * take their timing from how long the line actually took to say. Images are
 * fetched while the voice is being generated, since they wait on a server
 * rather than on this computer's GPU.
 */

import { mkdir, writeFile, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { FONT_DIR, VIDEO_DIR, WORK_DIR } from "./config.ts";
import { duration, ffmpeg } from "./ffmpeg.ts";
import { generate as generateImage, FRAME_H, FRAME_W, type ImageSource } from "./images.ts";
import { chunksFor, timeChunks, toAss, toSrt, type CaptionPosition, type CaptionStyle, type Cue } from "./captions.ts";
import { generateMusic } from "./music.ts";
import type { Script } from "./prompts.ts";
import { speak } from "./voiceStudio.ts";

const FPS = 30;
/** Breath after each line, so scenes do not cut on the final consonant. */
const SCENE_PAD = 0.15;

export interface RenderRequest {
  script: Script;
  voice: {
    key: string;
    style: string;
    energy: number;
    pace: string;
    mastering: string;
    /** 0.75–1.5. Applied with atempo after the engine has spoken. */
    speed: number;
  };
  visuals: { style: string };
  captions: { on: boolean; style: CaptionStyle; position: CaptionPosition; uppercase: boolean };
  music: { on: boolean; volume: number };
}

export interface RenderResult {
  id: string;
  file: string;
  srt: string;
  title: string;
  seconds: number;
  bytes: number;
  created: number;
}

type Log = (line: string) => void;

/** A filename-safe version of a title, Khmer included. */
function slug(title: string): string {
  const latin = title.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
  return (latin || "short").slice(0, 48).toLowerCase();
}

/** ffmpeg filter arguments treat ':' and '\' as syntax, even inside a path. */
function filterPath(file: string): string {
  return file.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * One scene's picture, moving.
 *
 * The image is upscaled to twice the frame before `zoompan` touches it.
 * zoompan samples its *input*, so zooming a 1080-wide picture crawls pixel by
 * pixel and the motion visibly steps; from 2160 wide the same move lands
 * between pixels and reads as a slow glide.
 */
function kenBurns(index: number, frames: number): string {
  const move = index % 3;
  const zoom =
    move === 0
      ? `'min(1+0.0009*on,1.14)'` // in
      : move === 1
        ? `'max(1.14-0.0009*on,1)'` // out
        : `'1.06'`; // steady, panning
  const x = move === 2 ? `'(iw-iw/zoom)*(on/${frames})'` : `'(iw-iw/zoom)/2'`;
  const y = move === 2 ? `'(ih-ih/zoom)/2'` : `'(ih-ih/zoom)/2'`;
  return (
    `scale=${FRAME_W * 2}:${FRAME_H * 2}:force_original_aspect_ratio=increase,` +
    `crop=${FRAME_W * 2}:${FRAME_H * 2},` +
    `zoompan=z=${zoom}:x=${x}:y=${y}:d=${frames}:s=${FRAME_W}x${FRAME_H}:fps=${FPS},` +
    `setsar=1`
  );
}

export async function render(
  request: RenderRequest,
  id: string,
  log: Log,
  signal?: AbortSignal,
): Promise<RenderResult> {
  const started = Date.now();
  const work = path.join(WORK_DIR, id);
  await mkdir(work, { recursive: true });
  await mkdir(VIDEO_DIR, { recursive: true });

  const scenes = request.script.scenes;
  const stop = () => {
    if (signal?.aborted) throw new Error("Cancelled.");
  };

  // ── 1. Pictures first, several at a time ────────────────────────────────
  //
  // Before the voice, deliberately. The voice is minutes of work on this
  // machine's GPU and the pictures are seconds of waiting on a server, so
  // finding out here that no picture can be made costs a few seconds instead
  // of a finished soundtrack with nothing to show over it.
  const style = request.visuals.style ? `, ${request.visuals.style}` : "";
  log(`Generating ${scenes.length} images…`);
  const images: string[] = new Array(scenes.length);
  const queue = scenes.map((scene, i) => ({ scene, i }));
  const sources: ImageSource[] = new Array(scenes.length);
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (;;) {
        const next = queue.shift();
        if (!next) return;
        stop();
        const file = path.join(work, `image-${next.i}.jpg`);
        const result = await generateImage(
          `${next.scene.imagePrompt}${style}, vertical 9:16 composition, no text, no letters, no watermark`,
          1000 + next.i * 7,
          file,
          log,
        );
        images[next.i] = result.file;
        sources[next.i] = result.source;
        log(`  image ${next.i + 1}/${scenes.length} (${result.source})`);
      }
    }),
  );


  const real = sources.filter((s) => s !== "gradient").length;
  const fullSize = sources.filter((s) => s === "pollinations").length;
  if (real === 0) {
    // Nothing but flat colour. Carrying on would spend minutes of voice on a
    // video that cannot be posted, so this stops here and says why.
    throw new Error(
      "No scene picture could be generated, so the render stopped before " +
        "spending any time on the voice. Check the Images line at the top of " +
        "this page — a Pollen balance of zero is the usual cause.",
    );
  }
  if (fullSize < scenes.length) {
    log(
      `  note: ${fullSize}/${scenes.length} at full size, ` +
        `${sources.filter((s) => s === "free").length} from the free endpoint, ` +
        `${sources.filter((s) => s === "gradient").length} plain`,
    );
  }

  // ── 2. Voice, one line at a time ────────────────────────────────────────
  log(`Speaking ${scenes.length} scenes with ${request.voice.key}…`);
  const audio: { file: string; seconds: number }[] = [];
  for (const [i, scene] of scenes.entries()) {
    stop();
    const raw = path.join(work, `voice-${i}.wav`);
    const spoken = await speak(scene.text, raw, {
      voice: request.voice.key,
      style: request.voice.style,
      energy: request.voice.energy,
      pace: request.voice.pace,
      mastering: request.voice.mastering,
    });

    let file = raw;
    let seconds = spoken.seconds;
    if (Math.abs(request.voice.speed - 1) > 0.01) {
      file = path.join(work, `voice-${i}-speed.wav`);
      await ffmpeg(
        ["-i", raw, "-filter:a", `atempo=${request.voice.speed.toFixed(3)}`, "-ar", "48000", file],
        `speed scene ${i + 1}`,
      );
      seconds = await duration(file);
    }
    audio.push({ file, seconds });
    log(
      `  scene ${i + 1}/${scenes.length}: ${seconds.toFixed(1)}s of speech ` +
        `(${spoken.renderSeconds.toFixed(1)}s on ${spoken.device.toUpperCase()})`,
    );
  }

  // ── 3. Caption timing ───────────────────────────────────────────────────
  const cues: Cue[] = [];
  let at = 0;
  scenes.forEach((scene, i) => {
    const length = audio[i].seconds + SCENE_PAD;
    cues.push(...timeChunks(chunksFor(scene.text, scene.chunks), at, audio[i].seconds));
    at += length;
  });
  const totalSeconds = at;
  const srtFile = path.join(work, "captions.srt");
  const assFile = path.join(work, "captions.ass");
  await writeFile(srtFile, toSrt(cues));
  await writeFile(assFile, toAss(cues, request.captions));
  log(`Timed ${cues.length} captions across ${totalSeconds.toFixed(1)}s`);

  // ── 4. A clip per scene, picture and voice together ─────────────────────
  log("Animating scenes…");
  const clips: string[] = [];
  for (const [i, scene] of scenes.entries()) {
    stop();
    void scene;
    const seconds = audio[i].seconds + SCENE_PAD;
    const clip = path.join(work, `clip-${i}.mp4`);
    await ffmpeg(
      [
        "-loop", "1", "-i", images[i],
        "-i", audio[i].file,
        "-filter_complex", `[0:v]${kenBurns(i, Math.ceil(seconds * FPS))}[v];[1:a]apad[a]`,
        "-map", "[v]", "-map", "[a]",
        "-t", seconds.toFixed(3),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        clip,
      ],
      `scene ${i + 1}`,
    );
    clips.push(clip);
  }

  // ── 5. Stitch ───────────────────────────────────────────────────────────
  const listFile = path.join(work, "clips.txt");
  await writeFile(listFile, clips.map((c) => `file '${c.replace(/'/g, "'\\''")}'`).join("\n"));
  const body = path.join(work, "body.mp4");
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", body], "stitch");
  const bodySeconds = await duration(body);
  log(`Stitched ${clips.length} scenes into ${bodySeconds.toFixed(1)}s`);

  // ── 6. Music ────────────────────────────────────────────────────────────
  let musicFile = "";
  if (request.music.on) {
    musicFile = path.join(work, "music.m4a");
    await generateMusic(request.script.musicMood, bodySeconds, musicFile);
    log(`Made a ${request.script.musicMood} bed, ${Math.round(request.music.volume * 100)}%`);
  }

  // ── 7. Burn captions, duck the music, encode ────────────────────────────
  stop();
  log("Final render…");
  const outFile = path.join(VIDEO_DIR, `${slug(request.script.title)}_${id}.mp4`);
  const args = ["-i", body];
  if (musicFile) args.push("-i", musicFile);

  const videoChain = request.captions.on
    ? `[0:v]ass=filename=${filterPath(assFile)}:fontsdir=${filterPath(FONT_DIR)}[vout]`
    : `[0:v]null[vout]`;

  // The voice is the sidechain key: whenever it is speaking, the music is
  // pushed down, and it comes back up in the gaps on its own.
  const audioChain = musicFile
    ? `[0:a]asplit=2[voice][key];` +
      `[1:a]volume=${request.music.volume.toFixed(3)}[bed];` +
      `[bed][key]sidechaincompress=threshold=0.015:ratio=12:attack=8:release=360[ducked];` +
      `[voice][ducked]amix=inputs=2:normalize=0:duration=first[aout]`
    : `[0:a]anull[aout]`;

  args.push(
    "-filter_complex", `${videoChain};${audioChain}`,
    "-map", "[vout]", "-map", "[aout]",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart",
    "-c:a", "aac", "-b:a", "192k",
    "-r", String(FPS),
    outFile,
  );
  await ffmpeg(args, "final render");

  const finalSrt = outFile.replace(/\.mp4$/, ".srt");
  await writeFile(finalSrt, await readFile(srtFile, "utf8"));
  const { size } = await stat(outFile);
  const seconds = await duration(outFile);

  const result: RenderResult = {
    id,
    file: path.basename(outFile),
    srt: path.basename(finalSrt),
    title: request.script.title,
    seconds,
    bytes: size,
    created: Date.now(),
  };
  await writeFile(
    outFile.replace(/\.mp4$/, ".json"),
    JSON.stringify({ ...result, request }, null, 2),
  );

  await rm(work, { recursive: true, force: true });
  log(`Done in ${((Date.now() - started) / 1000).toFixed(0)}s: ${result.file}`);
  return result;
}
