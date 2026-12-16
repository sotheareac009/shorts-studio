/**
 * A motion video, end to end.
 *
 * The same shape as the picture pipeline next door and none of its weight:
 * there is no image model here, so a scene costs a line of narration and a
 * few hundred milliseconds of browser. The voice still decides the timing —
 * a scene is on screen for exactly as long as its line takes to say, plus a
 * beat — because a headline that leaves before the sentence ends is worse
 * than no headline.
 */

import { mkdir, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { MOTION_DIR, WORK_DIR } from "../config.ts";
import { duration, ffmpeg } from "../ffmpeg.ts";
import { fitMusic, generateMusic, loudnessOf } from "../music.ts";
import { keptTakes, newProject, SCENE_DIR, speakOne, type SceneTake } from "../scenes.ts";
import { speak } from "../voiceStudio.ts";
import { renderFilm } from "./film.ts";
import { designFrom, type Design, type Look, type MotionFilm } from "./scene.ts";
import * as styles from "./styles.ts";
import { sceneOf, writeMotion, type WrittenFilm } from "./write.ts";

/** The beat after a line, before the scene changes. */
const BEAT = 0.5;

/**
 * The ducking, measured rather than guessed — see the picture pipeline, where
 * the same numbers were taken against a real reading: 3:1 from a threshold
 * the voice actually crosses costs the bed about 9 dB, and the long release
 * stops it breathing between words.
 */
const DUCK = { threshold: 0.05, ratio: 3, attack: 25, release: 800 } as const;
const KEY_ABOVE = 4;
const duckDepth = (voice: number) =>
  Math.max(0, (voice + KEY_ABOVE - 20 * Math.log10(DUCK.threshold)) * (1 - 1 / DUCK.ratio));

/**
 * Split a line in two, at the best place near its middle.
 *
 * Sentence ends first — Khmer's ។ as well as the Latin marks — then any
 * space. A line with neither cannot be split, and is better left alone than
 * cut mid-word.
 */
function halve(text: string): [string, string] | null {
  const mid = text.length / 2;
  const nearest = (places: number[]) =>
    places
      .filter((at) => at > 10 && at < text.length - 10)
      .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];

  const ends = [...text.matchAll(/[។?!.]\s*/g)].map((m) => (m.index ?? 0) + m[0].length);
  const spaces = [...text.matchAll(/\s+/g)].map((m) => (m.index ?? 0) + m[0].length);
  const at = nearest(ends) ?? nearest(spaces);
  if (!at) return null;
  return [text.slice(0, at).trim(), text.slice(at).trim()];
}

export interface MotionRenderRequest {
  /** Written already, or written here from the idea. */
  script?: WrittenFilm;
  idea?: string;
  language: string;
  tone: string;
  seconds: number;
  voice: {
    key: string;
    style: string;
    energy: number;
    pace: string;
    mastering: string;
    speed: number;
  };
  music: { on: boolean; volume: number; file?: string };
  /** The dress. Left out or "auto", the script picks one to suit the subject. */
  look?: Look | "auto";
  /** A saved style by name. It wins over anything the script decides. */
  style?: string;
  /** Lines already spoken for this film, so a second render only speaks changes. */
  project?: string;
  respeak?: boolean;
  mark?: string;
}

export interface MotionResult {
  id: string;
  /** What it was actually dressed in — enough to save as a style. */
  look?: Look;
  design?: Design;
  project: string;
  takes: SceneTake[];
  script: WrittenFilm;
  file: string;
  title: string;
  seconds: number;
  bytes: number;
  created: number;
}

type Log = (line: string) => void;

function slug(title: string): string {
  const latin = title.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
  return (latin || "motion").slice(0, 48).toLowerCase();
}

export async function renderMotion(
  request: MotionRenderRequest,
  id: string,
  log: Log = () => {},
  signal?: AbortSignal,
): Promise<MotionResult> {
  const stop = () => {
    if (signal?.aborted) throw new Error("Cancelled.");
  };
  const work = path.join(WORK_DIR, id);
  await mkdir(work, { recursive: true });
  await mkdir(MOTION_DIR, { recursive: true });

  // ── 1. The script ───────────────────────────────────────────────────────
  stop();
  const script =
    request.script ??
    (await writeMotion(
      {
        idea: request.idea ?? "",
        language: request.language,
        tone: request.tone,
        seconds: request.seconds,
      },
      log,
    ));
  log(`"${script.title}" — ${script.scenes.length} scenes`);

  // ── 2. The voice, which sets every scene's length ───────────────────────
  stop();
  const project = request.project || newProject();
  const settings = { ...request.voice };
  const lines = script.scenes.map((s) => s.say);
  const kept = request.respeak ? lines.map(() => null) : await keptTakes(project, lines, settings);
  const already = kept.filter(Boolean).length;
  log(
    already
      ? `Speaking ${lines.length - already} of ${lines.length} scenes (${already} already done)…`
      : `Speaking ${lines.length} scenes with ${request.voice.key}…`,
  );

  const takes: SceneTake[] = [];
  const audio: { file: string; seconds: number }[] = [];
  for (const [i, say] of lines.entries()) {
    stop();
    const ready = kept[i];
    if (ready) {
      const seconds = await duration(ready);
      audio.push({ file: ready, seconds });
      takes.push({ index: i, name: path.basename(ready), seconds });
      log(`  scene ${i + 1}/${lines.length}: ${seconds.toFixed(1)}s, kept from earlier`);
      continue;
    }
    // The voice model refuses a line now and then — a real one came back
    // "the expanded size of the tensor (301) must match the existing size
    // (273)", every attempt, for one sentence out of six. Losing four minutes
    // of finished work to that is not acceptable, and the line is usually
    // fine in two halves, so it is spoken in two halves and joined.
    let take: SceneTake | null = null;
    try {
      take = await speakOne(project, i, say, settings, () => {});
    } catch (e) {
      const pair = halve(say);
      if (!pair) throw e;
      log(`  scene ${i + 1}: the voice refused that line — saying it in two halves`);
      const parts: string[] = [];
      for (const [half, text] of pair.entries()) {
        const out = path.join(work, `say-${i}-${half}.wav`);
        await speak(text, out, {
          voice: settings.key,
          style: settings.style,
          energy: settings.energy,
          pace: settings.pace,
          mastering: settings.mastering,
        });
        parts.push(out);
      }
      const joinList = path.join(work, `say-${i}.txt`);
      await writeFile(joinList, parts.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"));
      const joined = path.join(work, `say-${i}-whole.wav`);
      await ffmpeg(
        ["-f", "concat", "-safe", "0", "-i", joinList, "-ar", "48000", "-ac", "1", joined],
        `scene ${i + 1} halves`,
        signal,
      );
      const seconds = await duration(joined);
      audio.push({ file: joined, seconds });
      takes.push({ index: i, name: path.basename(joined), seconds });
      log(`  scene ${i + 1}/${lines.length}: ${seconds.toFixed(1)}s of speech, in two halves`);
      continue;
    }
    audio.push({ file: path.join(SCENE_DIR, take.name), seconds: take.seconds });
    takes.push(take);
    log(`  scene ${i + 1}/${lines.length}: ${take.seconds.toFixed(1)}s of speech`);
  }

  // ── 3. The film ─────────────────────────────────────────────────────────
  stop();
  // A saved style is a decision already taken, so it beats both the picker
  // and the script; without one the picker wins, and the script decides what
  // neither of them did.
  const saved = request.style ? await styles.get(request.style) : null;
  const chosen: Look =
    saved?.look ??
    (request.look && request.look !== "auto" ? request.look : ((script.look as Look) ?? "glow"));
  const design: Design = saved?.design ?? designFrom(script.title, script.design);
  if (saved) log(`In your "${saved.name}" style`);
  const film: MotionFilm = {
    look: chosen,
    design,
    system: script.system,
    // The title is what a design is derived from when the script does not
    // state one, so two films differ even if the model answers the same way
    // twice.
    title: script.title,
    mark: request.mark,
    // The scene lasts a beat longer than the line, but the words are timed
    // against the line itself — padding is silence, and nothing is said in it.
    scenes: script.scenes.map((s, i) => sceneOf(s, audio[i].seconds + BEAT, audio[i].seconds)),
  };
  const silent = path.join(work, "film.mp4");
  log(`Drawing it in the ${chosen} look…`);
  await renderFilm(film, silent, log, signal);

  // ── 4. The voice, laid end to end on the same clock ─────────────────────
  stop();
  const padded: string[] = [];
  for (const [i, take] of audio.entries()) {
    const out = path.join(work, `say-${i}.wav`);
    await ffmpeg(
      [
        "-i", take.file,
        "-af", `apad=pad_dur=${BEAT.toFixed(2)}`,
        "-t", (take.seconds + BEAT).toFixed(3),
        "-ar", "48000", "-ac", "2", out,
      ],
      `scene ${i + 1} voice`,
      signal,
    );
    padded.push(out);
  }
  const listFile = path.join(work, "say.txt");
  await writeFile(listFile, padded.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"));
  const voiceFile = path.join(work, "voice.wav");
  await ffmpeg(
    ["-f", "concat", "-safe", "0", "-i", listFile, "-ar", "48000", "-ac", "2", voiceFile],
    "voice",
    signal,
  );
  const seconds = await duration(silent);

  // ── 5. Music, measured against the voice ────────────────────────────────
  stop();
  let musicFile = "";
  let bedGain = 0;
  if (request.music.on) {
    musicFile = path.join(work, "music.m4a");
    const voice = await loudnessOf(voiceFile);
    const under = -20 * Math.log10(Math.max(0.001, request.music.volume));
    bedGain = Math.min(6, duckDepth(voice) - under);
    const own = request.music.file;
    if (own && existsSync(own)) {
      const from = await fitMusic(own, seconds, musicFile, { voice, signal });
      log(`Music from ${Math.floor(from / 60)}:${String(Math.round(from % 60)).padStart(2, "0")}, ${under.toFixed(0)} dB under the voice`);
    } else {
      await generateMusic(script.musicMood, seconds, musicFile, { voice, signal });
      log(`A ${script.musicMood} bed, ${under.toFixed(0)} dB under the voice`);
    }
  }

  // ── 6. Mix ──────────────────────────────────────────────────────────────
  stop();
  log("Mixing…");
  const outFile = path.join(MOTION_DIR, `${slug(script.title)}_${id}.mp4`);
  const args = ["-i", silent, "-i", voiceFile];
  if (musicFile) args.push("-i", musicFile);
  const audioChain = musicFile
    ? `[1:a]asplit=2[voice][key];` +
      `[2:a]volume=${bedGain.toFixed(2)}dB[bed];` +
      `[bed][key]sidechaincompress=` +
      `threshold=${DUCK.threshold}:ratio=${DUCK.ratio}:attack=${DUCK.attack}:release=${DUCK.release}[ducked];` +
      `[voice][ducked]amix=inputs=2:normalize=0:duration=first[aout]`
    : `[1:a]anull[aout]`;
  args.push(
    "-filter_complex", audioChain,
    "-map", "0:v", "-map", "[aout]",
    "-c:v", "copy",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    "-movflags", "+faststart",
    "-shortest",
    outFile,
  );
  await ffmpeg(args, "mix", signal);

  const { size } = await stat(outFile);
  const result: MotionResult = {
    id,
    look: chosen,
    design,
    project,
    takes,
    script,
    file: path.basename(outFile),
    title: script.title,
    seconds: await duration(outFile),
    bytes: size,
    created: Date.now(),
  };
  // The folder is the library: the film and everything it was made from sit
  // beside each other, so opening it again is the same as having just made it.
  await writeFile(
    outFile.replace(/\.mp4$/, ".json"),
    JSON.stringify({ ...result, request: { ...request, script } }, null, 2),
  );
  log(`Done: ${result.file}`);
  return result;
}
