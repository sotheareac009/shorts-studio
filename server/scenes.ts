/**
 * The pictures for a script, made and kept before anything is rendered.
 *
 * A video used to be one button: script in, finished file out, forty minutes
 * later. That is the wrong shape when the pictures are the part most likely
 * to disappoint — one bad frame in a five-minute video meant rendering the
 * whole thing again, voice and all, to change it.
 *
 * So the pictures are now made on their own and kept on disk where they can
 * be looked at, thrown away and redrawn one at a time. The render is handed
 * the ones that were kept. Nothing about how a picture is drawn changed:
 * this calls the same `generate` the render always called.
 */

import { existsSync } from "node:fs";
import { mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { ROOT } from "./config.ts";
import { generate as generateImage, type ImageSource } from "./images.ts";
import type { Script } from "./prompts.ts";
import { type Check, filmId, speak } from "./voiceStudio.ts";
import { duration, ffmpeg } from "./ffmpeg.ts";

export const SCENE_DIR = path.join(ROOT, "data", "scenes");

export interface SceneShot {
  index: number;
  /** Where it is on disk — what the render is handed. */
  file: string;
  /** What it is served as, for the page to show. */
  name: string;
  source: ImageSource;
  prompt: string;
  seed: number;
}

/** What the model is asked for, from what the script asked for. */
export function shotPrompt(prompt: string, style: string): string {
  const look = style ? `, ${style}` : "";
  return `${prompt}${look}, vertical 9:16 composition, no text, no letters, no watermark`;
}

/** The seed a scene gets the first time, so a set is reproducible. */
const firstSeed = (index: number) => 1000 + index * 7;

export function newProject(): string {
  return randomUUID().replace(/-/g, "").slice(0, 16);
}

/**
 * Draw every scene's picture.
 *
 * Four at a time, as the render always did. With the model on this machine
 * they queue on the GPU lock anyway, so this costs nothing and still helps if
 * the provider is ever a remote one again.
 */
export async function drawAll(
  project: string,
  script: Script,
  style: string,
  log: (line: string) => void,
  signal?: AbortSignal,
  /** Called with each picture the moment it exists. */
  onShot: (shot: SceneShot) => void = () => {},
): Promise<SceneShot[]> {
  await mkdir(SCENE_DIR, { recursive: true });
  const scenes = script.scenes;
  const shots: SceneShot[] = new Array(scenes.length);
  const queue = scenes.map((scene, i) => ({ scene, i }));

  log(`Generating ${scenes.length} images…`);
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (;;) {
        const next = queue.shift();
        if (!next) return;
        if (signal?.aborted) throw new Error("Cancelled.");
        shots[next.i] = await drawOne(
          project,
          next.i,
          next.scene.imagePrompt,
          style,
          firstSeed(next.i),
          log,
          signal,
        );
        log(`  image ${next.i + 1}/${scenes.length} (${shots[next.i].source})`);
        onShot(shots[next.i]);
      }
    }),
  );

  if (shots.every((s) => s.source === "gradient")) {
    throw new Error(
      "No scene picture could be drawn, so nothing was kept. Check the Images " +
        "line at the top of this page — the usual cause is the local model not " +
        "being installed.",
    );
  }
  return shots;
}

/**
 * Draw one scene's picture, replacing whatever was there.
 *
 * A redraw gets a fresh seed unless one is given: asking again for the same
 * picture and getting the same picture back is not what "regenerate" means.
 */
export async function drawOne(
  project: string,
  index: number,
  prompt: string,
  style: string,
  seed: number | undefined,
  log: (line: string) => void,
  signal?: AbortSignal,
): Promise<SceneShot> {
  await mkdir(SCENE_DIR, { recursive: true });
  const chosen = Number.isFinite(seed) ? Number(seed) : Math.floor(Math.random() * 1e9);
  // A new name every time, so a page showing the old one is never served the
  // new bytes under the old URL by a cache that has no reason to doubt it.
  const name = `${project}-${index}-${chosen}.jpg`;
  const file = path.join(SCENE_DIR, name);
  const result = await generateImage(shotPrompt(prompt, style), chosen, file, log, signal);
  // The one it replaces is of no further use, and a scene redrawn a dozen
  // times would otherwise leave a dozen pictures behind for every one kept.
  await supersede(project, index, name);
  return { index, file: result.file, name, source: result.source, prompt, seed: chosen };
}

/** Remove this scene's earlier pictures, now that a newer one exists. */
async function supersede(project: string, index: number, keep: string): Promise<void> {
  let names: string[];
  try {
    names = await readdir(SCENE_DIR);
  } catch {
    return;
  }
  const mine = `${project}-${index}-`;
  await Promise.all(
    names
      .filter((n) => n.startsWith(mine) && n !== keep)
      .map((n) => unlink(path.join(SCENE_DIR, n)).catch(() => undefined)),
  );
}

/** Throw away a project's pictures once its video exists. */
export async function forget(project: string): Promise<void> {
  if (!/^[0-9a-f]{16}$/.test(project)) return;
  let names: string[];
  try {
    names = await readdir(SCENE_DIR);
  } catch {
    return;
  }
  await Promise.all(
    names
      .filter((n) => n.startsWith(`${project}-`))
      .map((n) => unlink(path.join(SCENE_DIR, n)).catch(() => undefined)),
  );
}

/**
 * The pictures a render was handed, checked.
 *
 * The page sends back names, not paths, and a name is turned into a path
 * here — never joined blindly — so nothing outside the scenes folder can be
 * reached by asking for it.
 */
export async function resolve(names: (string | undefined)[]): Promise<(string | undefined)[]> {
  const files: (string | undefined)[] = [];
  for (const name of names) {
    // An empty slot is a scene nobody has drawn yet. The render draws those
    // and keeps the rest, so pressing Render halfway through does not throw
    // away the pictures that already exist.
    if (!name) {
      files.push(undefined);
      continue;
    }
    if (!/^[0-9a-f]{16}-\d+-\d+\.jpg$/.test(name)) {
      throw new Error(`That is not a scene picture: ${name.slice(0, 40)}`);
    }
    const file = path.join(SCENE_DIR, name);
    if (!existsSync(file) || (await stat(file)).size < 1_000) {
      throw new Error("One of the pictures is no longer on disk — draw the images again.");
    }
    files.push(file);
  }
  return files;
}

/* ── Voice, one scene at a time ───────────────────────────────────────── */

/**
 * A line already spoken and kept.
 *
 * Voice is the slow part of a render and the part most worth hearing before
 * committing to it: a name said wrong, or a read that is too flat, is cheaper
 * to find now than in a finished video. A take is kept per scene so the
 * render can skip it.
 */
export interface SceneTake {
  index: number;
  name: string;
  seconds: number;
}

export interface VoiceSettings {
  key: string;
  style: string;
  energy: number;
  pace: string;
  mastering: string;
  speed: number;
}

/**
 * What a take was made from.
 *
 * It goes in the filename, so a take whose line was rewritten — or whose
 * voice, read or speed was changed afterwards — simply does not match any
 * more, and the render speaks that scene again instead of using audio that
 * says something else. Nothing has to remember to invalidate anything.
 */
function fingerprint(text: string, v: VoiceSettings): string {
  return createHash("sha1")
    .update([text.trim(), v.key, v.style, v.energy, v.pace, v.mastering, v.speed.toFixed(3)].join("|"))
    .digest("hex")
    .slice(0, 12);
}

/**
 * The name a take is kept under.
 *
 * The fingerprint says what it was made from; the number on the end just
 * makes it a different file from the take before it. Without that, speaking
 * a line again produced the same filename and the page went on playing the
 * old recording out of its cache — "Speak again" appeared to do nothing.
 */
const takeName = (project: string, index: number, text: string, v: VoiceSettings) =>
  `${project}-v${index}-${fingerprint(text, v)}-${Date.now().toString(36)}.wav`;

/** When a take was spoken, which is the number on the end of its name. */
export const spokenAt = (file: string) => parseInt(/-([0-9a-z]+)\.wav$/.exec(file)?.[1] ?? "0", 36);

/** Any take of this scene made from exactly these words and settings. */
const takePrefix = (project: string, index: number, text: string, v: VoiceSettings) =>
  `${project}-v${index}-${fingerprint(text, v)}-`;

/** Speak one scene and keep it. */
/**
 * How long a line of this text ought to take to say.
 *
 * Khmer is counted in characters because it has no word spaces; this engine
 * speaks it at about fourteen and a half a second, measured over 118 lines.
 * Everything else is counted in words at two and a half a second.
 */
function expectedSeconds(text: string): number {
  const bare = text.replace(/\s/g, "");
  if (/[\u1780-\u17FF]/.test(text)) return [...bare].length / 14.5;
  return text.split(/\s+/).filter(Boolean).length / 2.5;
}

/**
 * A take far shorter than its words is a take that did not say them.
 *
 * The model sometimes races a line or stops partway through it, and the first
 * video made with the playful read showed what that costs: a 59-character
 * Khmer sentence spoken in 2.9 seconds — twenty characters a second, where
 * this voice reads fourteen or fifteen. Nothing downstream can repair it, and
 * it is only noticed when the finished video is watched. So it is caught here,
 * where re-speaking one line costs ten seconds.
 *
 * Where the line is drawn comes from that video's own eight takes, whose
 * speaking rates fell into two clear groups with nothing in between:
 *
 *   12.2  12.4  13.6        read properly
 *   17.0  17.7  19.1  19.7  20.5    raced
 *
 * 0.88 of the expected duration is 16.5 characters a second — the empty space
 * between those groups. A genuinely brisk read still passes; a line going
 * half again as fast as this voice can articulate does not.
 */
const TOO_SHORT = 0.88;

/**
 * How many more times a rushed line may be spoken before the best is kept.
 *
 * One, not two. Measured on a real video: the retakes came back just as fast
 * as the first attempt — the model rushes a given line consistently rather
 * than randomly — so the third attempt cost thirty seconds and bought
 * nothing. What actually fixes the pace is the stretch below.
 */
const MAX_RETAKES = 1;

/**
 * A rushed line, slowed to the speed this voice actually articulates at.
 *
 * Re-speaking does not fix it, because the model is not rolling a dice: asked
 * for the same sentence it races it again. Stretching does, and it is exact —
 * `atempo` changes the length without touching the pitch, so the voice is the
 * same person simply taking the time the words need. Measured on a finished
 * video: five of eight lines ran at 17 to 18.8 characters a second where this
 * voice reads about 14.5, which is the difference between following it and
 * not.
 *
 * Never stretched more than twelve percent. A third was the first attempt and
 * it was audible — a line that has been pulled about, next to one that has
 * not. Light correction everywhere beats heavy correction somewhere.
 */
const SLOWEST_STRETCH = 0.88;

export async function speakOne(
  project: string,
  index: number,
  text: string,
  v: VoiceSettings,
  log: (line: string) => void,
): Promise<SceneTake> {
  await mkdir(SCENE_DIR, { recursive: true });
  const name = takeName(project, index, text, v);
  const file = path.join(SCENE_DIR, name);
  const want = expectedSeconds(text);

  let best: { file: string; seconds: number } | null = null;
  // The engine's own verdict on the take, when the engine is new enough to
  // give one. Everything below it in this function is the guess that was all
  // there used to be, and it stands down when there is a measurement.
  let verdict: Check | undefined;
  for (let attempt = 0; attempt <= MAX_RETAKES; attempt++) {
    const raw = path.join(SCENE_DIR, `.raw-${attempt}-${name}`);
    const settings = {
      voice: v.key,
      style: v.style,
      energy: v.energy,
      pace: v.pace,
      mastering: v.mastering,
    };
    const spoken = await speak(text, raw, {
      ...settings,
      // Every scene of this video names the same film, so the engine holds
      // them to one voice, one level and one pace instead of to themselves.
      // The voice goes into the name as well — see filmId.
      film: filmId(project, settings),
    });
    verdict = spoken.check;
    let got = raw;
    let seconds = spoken.seconds;
    if (Math.abs(v.speed - 1) > 0.01) {
      const sped = `${raw}.sped.wav`;
      await ffmpeg(["-i", raw, "-filter:a", `atempo=${v.speed.toFixed(3)}`, "-ar", "48000", sped], "speed");
      await unlink(raw).catch(() => undefined);
      got = sped;
      seconds = await duration(sped);
    }

    // The longest take wins, because the fault being caught is a line cut
    // short — not a line that drags.
    if (!best || seconds > best.seconds) {
      if (best) await unlink(best.file).catch(() => undefined);
      best = { file: got, seconds };
    } else {
      await unlink(got).catch(() => undefined);
    }

    // The engine checked this take itself — in syllables, against the film's
    // measured pace, and against the voice the film settled on — and
    // generated it again if it was wrong. A retake here would be a second,
    // worse opinion costing another ten seconds: the character-rate guess
    // below cannot see syllables, cannot see the film, and was what asked for
    // retakes that came back just as fast.
    if (verdict) break;
    if (seconds >= want * TOO_SHORT) break;
    if (attempt < MAX_RETAKES) {
      log(
        `  scene ${index + 1}: ${seconds.toFixed(1)}s for ${want.toFixed(1)}s of words — ` +
          `rushed, saying it again`,
      );
    }
  }

  let seconds = best!.seconds;
  // The engine owns the pace when it measured one. Stretching on top of that
  // would undo it: it holds every scene to one syllable rate, and this stretch
  // is computed per scene from characters, so scenes with more characters to
  // the syllable would be pulled further than scenes with fewer — scatter put
  // back into a video that had just had it taken out.
  // Anything still wrong is in the note, in plain words, worst thing first —
  // a sentence the model never said, a scene off the video's voice, a pace it
  // could not bring all the way in.
  if (verdict && !verdict.ok) log(`  scene ${index + 1}: ${verdict.note}`);
  // Within 5% of what the words need is a normal read; past that it is being
  // raced, and the listener is the one who pays.
  const tempo = Math.max(SLOWEST_STRETCH, seconds / want);
  if (!verdict && seconds < want * 0.95 && tempo < 0.995) {
    const paced = `${best!.file}.paced.wav`;
    await ffmpeg(
      ["-i", best!.file, "-filter:a", `atempo=${tempo.toFixed(4)}`, "-ar", "48000", paced],
      `pace scene ${index + 1}`,
    );
    await unlink(best!.file).catch(() => undefined);
    best!.file = paced;
    const was = seconds;
    seconds = await duration(paced);
    log(
      `  scene ${index + 1}: ${was.toFixed(1)}s was too quick for ${want.toFixed(1)}s of words — ` +
        `slowed to ${seconds.toFixed(1)}s`,
    );
  }

  await rename(best!.file, file);
  log(`  scene ${index + 1}: ${seconds.toFixed(1)}s of speech`);
  await supersedeTake(project, index, name);
  return { index, name, seconds };
}

/** Earlier takes of the same scene are of no further use. */
async function supersedeTake(project: string, index: number, keep: string): Promise<void> {
  let names: string[];
  try {
    names = await readdir(SCENE_DIR);
  } catch {
    return;
  }
  const mine = `${project}-v${index}-`;
  await Promise.all(
    names
      .filter((n) => n.startsWith(mine) && n !== keep)
      .map((n) => unlink(path.join(SCENE_DIR, n)).catch(() => undefined)),
  );
}

/**
 * Which scenes already have a take the render can use.
 *
 * The name is recomputed from the line and the settings in this very request
 * rather than trusted from the page, so a take can only be used when it says
 * exactly what this render is going to show.
 */
export async function keptTakes(
  project: string,
  texts: string[],
  v: VoiceSettings,
): Promise<(string | null)[]> {
  if (!/^[0-9a-f]{16}$/.test(project)) return texts.map(() => null);
  let names: string[];
  try {
    names = await readdir(SCENE_DIR);
  } catch {
    return texts.map(() => null);
  }
  return Promise.all(
    texts.map(async (text, i) => {
      // The newest take whose fingerprint matches these words and settings.
      const prefix = takePrefix(project, i, text, v);
      const found = names.filter((n) => n.startsWith(prefix)).sort().pop();
      if (!found) return null;
      const file = path.join(SCENE_DIR, found);
      return (await stat(file)).size > 2_000 ? file : null;
    }),
  );
}
