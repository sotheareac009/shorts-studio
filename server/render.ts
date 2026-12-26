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
import { existsSync } from "node:fs";
import path from "node:path";
import type { Spent } from "./allowance.ts";
import { shortCost } from "./shortCost.ts";
import { FONT_DIR, VIDEO_DIR, WORK_DIR, PYTHON_DIR } from "./config.ts";
import { deliver } from "./deliver.ts";
import { duration, ffmpeg } from "./ffmpeg.ts";
import { FRAME_H, FRAME_W, type ImageSource } from "./images.ts";
import {
  drawOne as drawScene,
  keptTakes,
  spokenAt,
  newProject,
  SCENE_DIR,
  speakOne,
  type SceneTake,
} from "./scenes.ts";
import { coverShort, handOver, type Covers } from "./cover.ts";
import { drawCover } from "./thumbnail.ts";
import { piecesFor, timeChunks, toAss, toSrt, type CaptionColours, type CaptionPosition, type CaptionStyle, type Cue } from "./captions.ts";
import { fitMusic, generateMusic, loudnessOf } from "./music.ts";
import { readTransition, stitchWith, type TransitionRequest } from "./transitions.ts";
import { voicePython } from "./dub.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Script } from "./prompts.ts";

const FPS = 30;

/**
 * How the music steps aside for the voice.
 *
 * The first version took a threshold of 0.015 at 12:1, which is not ducking,
 * it is removal: measured against a real reading it pulled the bed 18.7 dB
 * down, so at the top of the volume slider the music still sat 23 dB under
 * the voice — in the file, inaudible in the room — and pumped by 12 dB on
 * every word. From a threshold the voice actually crosses, at 3:1, it comes
 * down about 7 dB instead: a bed getting out of the way rather than leaving.
 * The long release stops it breathing between words.
 */
const DUCK = { threshold: 0.05, ratio: 3, attack: 25, release: 800 } as const;

/**
 * How many decibels that costs the music, for a voice of this loudness.
 *
 * A compressor above its threshold gives back (1 - 1/ratio) of everything
 * over it, which is arithmetic, not a guess. The four decibels are the
 * difference between what the meter says and what the compressor hears: a
 * file's loudness is averaged over its silences too, while the detector only
 * ever sees the speech. Calibrated against a real reading — predicted 6.7 dB
 * without it, measured 9.5.
 */
const KEY_ABOVE = 4;

function DUCK_DEPTH(voiceLufs: number): number {
  return Math.max(
    0,
    (voiceLufs + KEY_ABOVE - 20 * Math.log10(DUCK.threshold)) * (1 - 1 / DUCK.ratio),
  );
}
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
  captions: {
    on: boolean;
    style: CaptionStyle;
    position: CaptionPosition;
    uppercase: boolean;
    colours?: CaptionColours;
  };
  music: {
    on: boolean;
    volume: number;
    /** A track of your own. Without one, a bed is generated from the mood. */
    file?: string;
  };
  /**
   * What happens between one scene and the next. Left out, scenes cut, which
   * is what every video made before this setting existed does.
   */
  transition?: TransitionRequest;
  /**
   * Pictures already drawn and approved, in scene order.
   *
   * When they are here the render does not draw anything: the pictures were
   * looked at, redrawn where they disappointed, and kept. Without them it
   * draws its own, which is what the one-button render always did.
   */
  images?: (string | undefined)[];
  /**
   * The project the pictures and takes belong to. Given, the render looks for
   * lines already spoken and uses the ones that still match this script and
   * these voice settings.
   */
  project?: string;
  /**
   * Speak every scene again, even where a take already matches.
   *
   * A take is one roll of the model, and the words being unchanged is exactly
   * why a bad one would otherwise be kept for good. This is how to ask for a
   * fresh reading without editing the script to force it.
   */
  respeak?: boolean;
  /**
   * Takes from this moment on are not spoken again even so. A render that was
   * put down half way through speaking has already done those.
   */
  respeakSince?: number;
  /**
   * A folder of the person's own to put a copy in, one folder per video,
   * named after the video. Left out, nothing is copied anywhere and the
   * library is the only place it lands. See deliver.ts.
   */
  saveTo?: string;
  /**
   * The run that made this video and its sisters, when a short was made in
   * more than one language at once.
   *
   * The same string on every language of one short, and absent when there is
   * only one. Grouping by the id would not do: a batch numbers its videos
   * `<job>-1`, `<job>-2` by idea, so trimming the number off an id finds the
   * other *ideas*, not the other languages. This is the only thing on disk
   * that says which files are the same short.
   */
  set?: string;
  /**
   * What this script is spoken in, as a person would write it: "Khmer".
   *
   * The render does not act on it — the voice reads whatever it is given.
   * It is here so the finished video remembers, which is what lets a library
   * of the same short in three languages be told apart, and what fills in
   * the right title and hashtags when it is posted. See retell.ts.
   */
  language?: string;
  /** What it was asked for with, so the page can say an idea is a video already. See shortIdeas.ts. */
  idea?: string;
}

export interface RenderResult {
  id: string;
  /**
   * Everything this video was made of, so opening it again is the same as
   * having just made it: the pictures in their scenes, the lines already
   * spoken, and the folder they all live in. Changing one scene and
   * rendering again then costs one scene, not the whole video.
   */
  project?: string;
  shots?: { index: number; name: string; prompt: string; seed: number }[];
  takes?: SceneTake[];
  file: string;
  srt: string;
  /**
   * The cover picture, beside the video and named like it. Missing on a video
   * rendered before covers existed, and on one whose cover could not be drawn
   * — so it is read as "if there is one", never assumed.
   */
  thumb?: string;
  /** The pictures to post it with, words and all. See cover.ts. */
  covers?: Covers;
  title: string;
  /**
   * The folder the person's own copy went into, if one was asked for. Named
   * after the title, so it is also the readable name of this video — the one
   * in the library is `short_<id>`, which no Khmer title survives. See
   * deliver.ts.
   */
  saved?: string;
  /** The other languages of this same short share this. See `set` above. */
  set?: string;
  /** The language this one is spoken in, when the page said. See retell.ts. */
  language?: string;
  seconds: number;
  bytes: number;
  created: number;
  /** The Claude tokens its words took. See shortCost.ts. */
  spent?: Spent;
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
function kenBurns(index: number, frames: number, settle = 0, settleFrames = 0): string {
  const move = index % 3;
  const base =
    move === 0
      ? `min(1+0.0009*on,1.14)` // in
      : move === 1
        ? `max(1.14-0.0009*on,1)` // out
        : `1.06`; // steady, panning
  // The zoom-out transition: the picture arrives a little too big and settles
  // to its size over the length of the transition. xfade has a zoom-in of its
  // own but no zoom-out, and this is a better one anyway — the motion carries
  // on into the scene instead of stopping dead at the cut.
  const zoom =
    settle > 0 && settleFrames > 0
      ? `'(${base})*(1+${settle.toFixed(3)}*max(0,1-on/${settleFrames}))'`
      : `'${base}'`;
  const x = move === 2 ? `'(iw-iw/zoom)*(on/${frames})'` : `'(iw-iw/zoom)/2'`;
  const y = move === 2 ? `'(ih-ih/zoom)/2'` : `'(ih-ih/zoom)/2'`;
  return (
    `scale=${FRAME_W * 2}:${FRAME_H * 2}:force_original_aspect_ratio=increase,` +
    `crop=${FRAME_W * 2}:${FRAME_H * 2},` +
    `zoompan=z=${zoom}:x=${x}:y=${y}:d=${frames}:s=${FRAME_W}x${FRAME_H}:fps=${FPS},` +
    `setsar=1`
  );
}

const run = promisify(execFile);

/**
 * How far under its words a take has to be before this stretches it.
 *
 * See `evenThePace`: the empty space between reading properly and racing, in
 * this project's own measurements. Not a judgement about the right pace, which
 * the engine measures for itself.
 */
const TOO_RACED = 0.88;

/**
 * One pace across the whole video — the net under the engine, not the pace.
 *
 * The voice engine holds a named film to one measured pace now, in syllables,
 * and generates a raced line again rather than stretching silence to fit. So
 * this is no longer where a video's pace comes from. It stays for the takes
 * that engine never saw: one kept from an earlier render, which is used as it
 * is, so a video re-rendered to fix its pace would otherwise come back
 * exactly as rushed as before.
 *
 * Which is why the trigger is 0.88 and not the 0.95 it was. 0.95 of what the
 * characters ask for is 13.8 characters a second, and this engine's own median
 * over 42 real reads is 15.7 — so at 0.95 a perfectly normal read was stretched
 * every time, and every scene of every video came out slowed by about seven
 * percent. Worse, the amount varied with how many characters a scene's
 * syllables happened to take, which put back exactly the unevenness the engine
 * had just removed. 0.88 is 16.5 characters a second, the empty space in this
 * project's own measurements between the takes that read properly (12.2, 12.4,
 * 13.6) and the ones that raced (17.0 to 20.5). It catches those and nothing
 * else.
 *
 * `atempo` lengthens the audio without touching the pitch: the same person,
 * taking the time the words need. Captions are timed after this, from these
 * durations, so they follow it.
 */
async function evenThePace(
  audio: { file: string; seconds: number }[],
  scenes: Script["scenes"],
  work: string,
  log: Log,
): Promise<void> {
  let slowed = 0;
  for (const [i, take] of audio.entries()) {
    const text = scenes[i]?.text ?? "";
    const want = /[\u1780-\u17FF]/.test(text)
      ? [...text.replace(/\s/g, "")].length / 14.5
      : text.split(/\s+/).filter(Boolean).length / 2.5;
    if (!want || take.seconds >= want * TOO_RACED) continue;
    // Twelve percent, not a third.
    //
    // The first version stretched as far as 0.77x and shifted pitch by up to
    // four semitones, and the result was worse than the fault: scene 1 came
    // out barely touched while everything after it was heavily processed, so
    // the voice audibly changed five seconds in. Light correction on every
    // scene is better than heavy correction on some.
    const tempo = Math.max(0.88, take.seconds / want);
    if (tempo >= 0.995) continue;
    const paced = path.join(work, `voice-${i}-paced.wav`);
    await ffmpeg(
      ["-i", take.file, "-filter:a", `atempo=${tempo.toFixed(4)}`, "-ar", "48000", paced],
      `pace scene ${i + 1}`,
    );
    take.file = paced;
    take.seconds = await duration(paced);
    slowed++;
  }
  if (slowed) log(`  evened the pace: ${slowed} of ${audio.length} scenes were too quick for their words`);
}

/**
 * One voice across the whole video.
 *
 * A directed read — any tuner style — turns off the continuation cloning that
 * otherwise holds VoxCPM2 to its reference clip, and the voice then arrives at
 * a different pitch in every scene. Measured over three finished videos:
 *
 *   undirected   100-110 Hz over 7 scenes    worst drift 1.7 semitones
 *   directed     143-246 Hz over 8 scenes    worst drift 6.2 semitones
 *
 * The timbre barely moves — 0.007 against a 0.05 limit — so it is the same
 * person throughout, landing on a different note each time. That is
 * correctable after the fact, and this corrects it: every scene is pulled onto
 * the median pitch of the video, formants preserved so nobody is turned into a
 * chipmunk, and the duration left alone so the captions still land.
 *
 * The median, not the first scene: it halves the largest correction, and the
 * first scene is as likely to be the odd one as any other.
 */
async function holdOneVoice(
  audio: { file: string; seconds: number }[],
  work: string,
  log: Log,
): Promise<void> {
  if (audio.length < 2) return;
  let pitches: Record<string, number>;
  try {
    const { stdout } = await run(voicePython(), [
      path.join(PYTHON_DIR, "pitch.py"),
      ...audio.map((a) => a.file),
    ]);
    pitches = JSON.parse(stdout) as Record<string, number>;
  } catch {
    // Measuring is an improvement, not a requirement: a render must not be
    // lost because a helper could not run.
    return;
  }

  const heard = audio.map((a) => pitches[a.file]).filter((hz) => Number.isFinite(hz) && hz > 0);
  if (heard.length < 2) return;
  const sorted = [...heard].sort((a, b) => a - b);
  const target = sorted[Math.floor(sorted.length / 2)];
  const spread = 12 * Math.log2(sorted[sorted.length - 1] / sorted[0]);
  if (spread < 1.5) return; // already one voice; leave the audio untouched

  let moved = 0;
  for (const [i, take] of audio.entries()) {
    const hz = pitches[take.file];
    if (!Number.isFinite(hz) || hz <= 0) continue;
    const semitones = 12 * Math.log2(target / hz);
    // Under a quarter tone nobody hears it. Past one and a half, the shift
    // itself becomes the thing you hear — a scene that has been processed,
    // sitting next to one that has not. A drift that large is not something
    // to paper over; it is a reason to use an undirected read, which does not
    // drift in the first place.
    if (Math.abs(semitones) < 0.25 || Math.abs(semitones) > 1.5) continue;
    const evened = path.join(work, `voice-${i}-evened.wav`);
    await ffmpeg(
      [
        "-i", take.file,
        "-filter:a", `rubberband=pitch=${(target / hz).toFixed(5)}:formant=preserved`,
        "-ar", "48000",
        evened,
      ],
      `even scene ${i + 1}`,
    );
    take.file = evened;
    moved++;
  }
  if (moved) {
    log(`  held one voice: ${moved} of ${audio.length} scenes pulled onto ${target.toFixed(0)} Hz (spread was ${spread.toFixed(1)} semitones)`);
  }
}

/** A point inside a track, as a person would say it: 1:12. */
function atMinute(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export async function render(
  request: RenderRequest,
  id: string,
  log: Log,
  signal?: AbortSignal,
  /** Each picture as it is drawn, so the page can show it in its scene. */
  step: (data: unknown) => void = () => {},
): Promise<RenderResult> {
  const started = Date.now();
  const work = path.join(WORK_DIR, id);
  await mkdir(work, { recursive: true });
  await mkdir(VIDEO_DIR, { recursive: true });

  const scenes = request.script.scenes;
  // The pictures and takes for this video live under one name. The page
  // usually supplies it; a render started with neither drawn makes one and
  // tells the page, so what it draws turns up in the scenes as it goes.
  const project = request.project ?? newProject();
  const stop = () => {
    if (signal?.aborted) throw new Error("Cancelled.");
  };

  // ── 1. Pictures first, several at a time ────────────────────────────────
  //
  // Before the voice, deliberately. The voice is minutes of work on this
  // machine's GPU and the pictures are seconds of waiting on a server, so
  // finding out here that no picture can be made costs a few seconds instead
  // of a finished soundtrack with nothing to show over it.
  const images: string[] = new Array(scenes.length);
  const sources: ImageSource[] = new Array(scenes.length);

  // Whatever was already drawn and kept is used as it is; the rest are drawn
  // now. So pressing Render with nothing drawn does the whole thing end to
  // end, as it always did, and pressing it halfway through finishes the job
  // rather than starting the drawing over.
  const keptImages = request.images ?? [];
  for (let i = 0; i < scenes.length; i++) {
    if (keptImages[i]) {
      images[i] = keptImages[i]!;
      sources[i] = "local";
    }
  }
  const queue = scenes.map((scene, i) => ({ scene, i })).filter(({ i }) => !images[i]);
  const drawnAlready = scenes.length - queue.length;
  if (queue.length === 0) {
    log(`Using the ${scenes.length} pictures you kept`);
  } else {
  log(
    drawnAlready
      ? `Generating ${queue.length} images (${drawnAlready} already drawn)…`
      : `Generating ${scenes.length} images…`,
  );
  // Drawn into the scenes folder, not into this render's working directory.
  //
  // Two reasons. They are served from there, so each one can appear in its
  // scene on the page as it lands rather than being invisible until the
  // video exists; and they survive the render, so pressing Make the video
  // again does not draw them a second time.
  step({ project });
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (;;) {
        const next = queue.shift();
        if (!next) return;
        stop();
        const shot = await drawScene(
          project,
          next.i,
          next.scene.imagePrompt,
          request.visuals.style ?? "",
          1000 + next.i * 7,
          log,
          signal,
        );
        images[next.i] = shot.file;
        sources[next.i] = shot.source;
        log(`  image ${next.i + 1}/${scenes.length} (${shot.source})`);
        step(shot);
      }
    }),
  );


  }

  const real = sources.filter((s) => s !== "gradient").length;
  if (real === 0) {
    // Nothing but flat colour. Carrying on would spend minutes of voice on a
    // video that cannot be posted, so this stops here and says why.
    throw new Error(
      "No scene picture could be drawn, so the render stopped before spending " +
        "any time on the voice. Check the Images line at the top of this page — " +
        "the usual cause is the local model not being installed.",
    );
  }
  // Said only when something is actually wrong. The old version counted how
  // many came from Pollinations, so once everything was drawn on this machine
  // it reported "0/7 at full size" on a render whose pictures were all fine.
  const plain = sources.filter((s) => s === "gradient").length;
  if (plain > 0) {
    log(`  note: ${plain}/${scenes.length} scenes have a plain field instead of a picture`);
  }

  // ── 2. Voice, one line at a time ────────────────────────────────────────
  //
  // Scenes already spoken and still matching — same words, same voice, same
  // read, same speed — are used as they are. A take whose line was rewritten
  // afterwards does not match and is spoken again, so the audio can never say
  // something the captions do not.
  const settings = {
    key: request.voice.key,
    style: request.voice.style,
    energy: request.voice.energy,
    pace: request.voice.pace,
    mastering: request.voice.mastering,
    speed: request.voice.speed,
  };
  const since = request.respeak ? (request.respeakSince ?? Infinity) : 0;
  const kept = (await keptTakes(project, scenes.map((s) => s.text), settings)).map((file) =>
    file && spokenAt(file) >= since ? file : null,
  );
  if (request.respeak) log("  speaking every scene again, as asked");
  const already = kept.filter(Boolean).length;
  log(
    already
      ? `Speaking ${scenes.length - already} of ${scenes.length} scenes with ${request.voice.key} (${already} already done)…`
      : `Speaking ${scenes.length} scenes with ${request.voice.key}…`,
  );
  const audio: { file: string; seconds: number }[] = [];
  const takes: SceneTake[] = [];
  for (const [i, scene] of scenes.entries()) {
    stop();
    const ready = kept[i];
    if (ready) {
      const seconds = await duration(ready);
      audio.push({ file: ready, seconds });
      takes.push({ index: i, name: path.basename(ready), seconds });
      log(`  scene ${i + 1}/${scenes.length}: ${seconds.toFixed(1)}s, kept from earlier`);
      continue;
    }
    // Kept, like the pictures, rather than left in this render's temporary
    // folder. Voice is the slowest part of a render, and a video is usually
    // made more than once — one scene reworded, one picture redrawn. Keeping
    // the takes means the second render speaks only what actually changed.
    const take = await speakOne(project, i, scene.text, settings, () => {});
    audio.push({ file: path.join(SCENE_DIR, take.name), seconds: take.seconds });
    takes.push(take);
    log(`  scene ${i + 1}/${scenes.length}: ${take.seconds.toFixed(1)}s of speech`);
  }

  // Pace first, then pitch: stretching changes the length, and the pitch
  // measurement should see the audio that actually goes into the video.
  await evenThePace(audio, scenes, work, log);
  await holdOneVoice(audio, work, log);

  // ── 3. Caption timing ───────────────────────────────────────────────────
  const cues: Cue[] = [];
  let at = 0;
  scenes.forEach((scene, i) => {
    const length = audio[i].seconds + SCENE_PAD;
    cues.push(...timeChunks(piecesFor(scene.text, scene.chunks), at, audio[i].seconds));
    at += length;
  });
  const totalSeconds = at;
  const srtFile = path.join(work, "captions.srt");
  const assFile = path.join(work, "captions.ass");
  await writeFile(srtFile, toSrt(cues));
  await writeFile(assFile, toAss(cues, request.captions));
  log(`Timed ${cues.length} captions across ${totalSeconds.toFixed(1)}s`);

  // ── 4. A clip per scene, picture and voice together ─────────────────────
  //
  // The transition is settled here, not at the stitch, because one of them —
  // the zoom-out — is a property of how the picture moves and has to be in
  // the clip itself. Nothing arrives before scene 1, so scene 1 never gets it.
  const lengths = scenes.map((_, i) => audio[i].seconds + SCENE_PAD);
  const look = readTransition(request.transition, lengths);
  const settleFrames = look.settle ? Math.round(look.seconds * FPS) : 0;

  log("Animating scenes…");
  const clips: string[] = [];
  for (const [i, scene] of scenes.entries()) {
    stop();
    void scene;
    const seconds = lengths[i];
    const clip = path.join(work, `clip-${i}.mp4`);
    const settle = i === 0 ? 0 : look.settle;
    await ffmpeg(
      [
        "-loop", "1", "-i", images[i],
        "-i", audio[i].file,
        "-filter_complex",
        `[0:v]${kenBurns(i, Math.ceil(seconds * FPS), settle, settle ? settleFrames : 0)}[v];[1:a]apad[a]`,
        "-map", "[v]", "-map", "[a]",
        "-t", seconds.toFixed(3),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        clip,
      ],
      `scene ${i + 1}`,
      signal,
    );
    clips.push(clip);
  }

  // ── 5. Stitch ───────────────────────────────────────────────────────────
  stop();
  const body = path.join(work, "body.mp4");
  if (look.xfade) {
    // Transitions have to be played, so the scenes are decoded and the body
    // encoded once more. A straight cut needs neither: the clips are already
    // the finished frames, and copying them is the difference between a few
    // seconds and a minute on a long video.
    log(`Stitching ${clips.length} scenes, ${look.label.toLowerCase()} ${look.seconds.toFixed(2)}s…`);
    await ffmpeg(stitchWith(clips, lengths, look, body, FPS), "stitch", signal);
  } else {
    const listFile = path.join(work, "clips.txt");
    await writeFile(listFile, clips.map((c) => `file '${c.replace(/'/g, "'\\''")}'`).join("\n"));
    await ffmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", body], "stitch", signal);
  }
  const bodySeconds = await duration(body);
  log(
    look.xfade
      ? `Stitched ${clips.length} scenes into ${bodySeconds.toFixed(1)}s, ${look.label.toLowerCase()} between them`
      : `Stitched ${clips.length} scenes into ${bodySeconds.toFixed(1)}s`,
  );

  // ── 6. Music ────────────────────────────────────────────────────────────
  //
  // Measured against the voice, not against a fixed number. A track is
  // mastered wherever its maker left it and this voice lands where the
  // reading put it, so the only level that means anything to a listener is
  // the distance between the two: the music is brought to the voice's own
  // loudness and the slider then takes it down by a known number of
  // decibels, which is the same number on every video.
  let musicFile = "";
  let bedGain = 0;
  let under = 0;
  if (request.music.on) {
    musicFile = path.join(work, "music.m4a");
    const voice = await loudnessOf(body);
    under = -20 * Math.log10(Math.max(0.001, request.music.volume));
    // The slider is how far under the voice the music sits *while a line is
    // being spoken*, because that is almost all of the video and it is the
    // only level anyone can hear. The ducking takes its own decibels out on
    // top, so they are put back in here — otherwise "14 dB under" arrives at
    // the ear as 24 and the setting is a fiction.
    // Up to six decibels over the voice before the ducking takes it back, so
    // the top of the slider is still a real setting rather than a ceiling the
    // last third of it leans against.
    bedGain = Math.min(6, DUCK_DEPTH(voice) - under);
    const own = request.music.file;
    if (own && existsSync(own)) {
      const from = await fitMusic(own, bodySeconds, musicFile, { voice, signal });
      log(
        `Laid your music under it from ${atMinute(from)}, ` +
          `${under.toFixed(0)} dB under the voice while it speaks, fading up from silence`,
      );
    } else {
      await generateMusic(request.script.musicMood, bodySeconds, musicFile, { voice, signal });
      log(
        `Made a ${request.script.musicMood} bed, ` +
          `${under.toFixed(0)} dB under the voice while it speaks`,
      );
    }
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
  //
  // How far down is the whole question. The first version took a threshold of
  // 0.015 at 12:1, which is not ducking, it is removal: measured against a
  // real voice it pulled the bed 18.7 dB down, so at the top of the volume
  // slider the music still sat 25 dB under the voice — present in the file,
  // inaudible in the room, and pumping up and down by 12 dB on every word.
  // At 3:1 from a threshold a voice actually crosses it comes down about
  // 7 dB, which is a bed getting out of the way rather than disappearing,
  // and the long release stops it breathing between words.
  const audioChain = musicFile
    ? `[0:a]asplit=2[voice][key];` +
      `[1:a]volume=${bedGain.toFixed(2)}dB[bed];` +
      `[bed][key]sidechaincompress=` +
      `threshold=${DUCK.threshold}:ratio=${DUCK.ratio}:attack=${DUCK.attack}:release=${DUCK.release}[ducked];` +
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
  await ffmpeg(args, "final render", signal);

  const finalSrt = outFile.replace(/\.mp4$/, ".srt");
  await writeFile(finalSrt, await readFile(srtFile, "utf8"));
  const { size } = await stat(outFile);
  const seconds = await duration(outFile);

  // The cover, now the video is safely on disk: the first scene's picture,
  // nothing written on it. It cannot fail the render — see thumbnail.ts.
  const thumb = await drawCover(images[0] || undefined, outFile, log);
  // And the ones to post it with, words and all. See cover.ts.
  const covers = await coverShort({
    pictures: images, title: request.script.title, script: request.script.scenes.map((scene) => scene.text).join("\n"),
    language: request.language?.trim() || "Khmer", dir: VIDEO_DIR, name: path.basename(outFile, ".mp4"),
  }, log, signal);

  const result: RenderResult = {
    id,
    project,
    shots: images.map((file, index) => ({
      index,
      name: path.basename(file),
      prompt: scenes[index].imagePrompt,
      seed: 0,
    })),
    takes: takes.sort((a, b) => a.index - b.index),
    file: path.basename(outFile),
    srt: path.basename(finalSrt),
    thumb,
    covers,
    title: request.script.title,
    set: request.set?.trim() || undefined,
    language: request.language?.trim() || undefined,
    seconds,
    bytes: size,
    created: Date.now(),
  };
  // Looked up now, while the conversation that wrote it is certainly there.
  // Never worth losing a finished video over.
  result.spent = await shortCost({
    lines: request.script.scenes.map((scene) => scene.text),
    created: result.created,
  }).catch(() => undefined);
  // A copy where the person asked for it, in a folder with the video's own
  // title on it. The video, the subtitles and the cover are all on disk by
  // now, and this cannot fail the render whatever is wrong with the
  // destination — see deliver.ts. Before the meta file rather than after, so
  // the library remembers where the copy went.
  if (request.saveTo?.trim()) {
    result.saved = await deliver(request.saveTo, VIDEO_DIR, result, log);
    if (covers) await handOver(covers, VIDEO_DIR, result.saved).catch(() => {});
  }

  await writeFile(
    outFile.replace(/\.mp4$/, ".json"),
    JSON.stringify({ ...result, request }, null, 2),
  );

  await rm(work, { recursive: true, force: true });
  log(`Done in ${((Date.now() - started) / 1000).toFixed(0)}s: ${result.file}`);
  return result;
}
