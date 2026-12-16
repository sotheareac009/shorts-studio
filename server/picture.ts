/**
 * One picture, drawn on this Mac, from a line of typed text.
 *
 * The render pipeline draws images too, but it draws them to fit a script it
 * wrote itself. This is the other thing: a person types what they want and
 * gets it, the way they would from a website — except the model is on this
 * machine, so nothing is uploaded, nothing is metered, and there is no
 * watermark.
 *
 * Everything here goes through `onGpu`, the engine-wide lock, because the
 * 9 GB voice model and whatever render is running share this Mac's 24 GB.
 *
 * The folder is the database, as it is for videos: every picture leaves a .png
 * and a .json beside it, so the gallery is a directory listing and a picture
 * outlives this app.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { env, FONT_DIR, PICTURE_DIR } from "./config.ts";
import { askJson } from "./llm.ts";
import { ffmpeg } from "./ffmpeg.ts";
import { compose, drawSize, exactSize, type PosterRequest } from "./poster.ts";
import { localReady, localRunner } from "./images.ts";
import { onGpu } from "./images.ts";

/**
 * The shapes on offer.
 *
 * Every side is a multiple of 16 because the model works in 16-pixel blocks
 * and rounds silently otherwise, which would hand back a picture that is not
 * the shape it was asked for. Vertical is first because it is what the shorts
 * are.
 */
export const SIZES = {
  vertical: { w: 1088, h: 1920, label: "Vertical 9:16" },
  portrait: { w: 1024, h: 1280, label: "Portrait 4:5" },
  square: { w: 1024, h: 1024, label: "Square 1:1" },
  landscape: { w: 1920, h: 1088, label: "Landscape 16:9" },
} as const;

export type SizeName = keyof typeof SIZES;

export interface Picture {
  id: string;
  file: string;
  prompt: string;
  /**
   * What was actually handed to the model, when it differs from what was
   * typed. Kept so a picture can be explained: "cafe" became "iced coffee"
   * and that is why the man is holding a glass.
   */
  drawn?: string;
  /** Words set on the picture afterwards, in a real font. */
  text?: string;
  size: SizeName;
  width: number;
  height: number;
  seed: number;
  steps: number;
  model: string;
  /** How long the whole thing took, loading the model included. */
  seconds: number;
  bytes: number;
  created: number;
}

export interface PictureRequest {
  prompt: string;
  /**
   * Let Claude put the description into the English the model understands
   * before drawing. On unless it is turned off.
   */
  improve?: boolean;
  /**
   * Put the picture in Cambodia: Khmer people, Khmer places, Khmer things,
   * and any writing in Khmer script rather than Thai or Lao.
   */
  khmer?: boolean;
  /**
   * Words to put on the finished picture, in any script. Drawn with a real
   * font after the model is done, so Khmer is Khmer and spelled as typed.
   */
  text?: string;
  textPlace?: "top" | "middle" | "bottom";
  size?: SizeName;
  /** Left out means a fresh one, which is what makes two tries differ. */
  seed?: number;
  steps?: number;
}


/**
 * What makes a picture Cambodian rather than generally South-East Asian.
 *
 * Image models were trained on far more Thai and Vietnamese photographs than
 * Khmer ones, so "a market in Cambodia" drifts toward Bangkok by default: the
 * roofs come out Thai, the hats come out Vietnamese, and any writing comes out
 * in a script that is not Khmer. Naming what belongs *and* what does not is
 * what holds it in Cambodia — a model follows a named exclusion far better
 * than it follows a country.
 */
const KHMER_LOOK = [
  `This picture is in Cambodia and everything in it is Khmer.`,
  `- The people are Khmer (Cambodian), unless the person said otherwise.`,
  `- Khmer surroundings: Phnom Penh or provincial Cambodia, tiled roofs with`,
  `  naga finials, French-colonial shophouses with shutters, Angkorian stone`,
  `  where a temple appears, corrugated-roof market stalls, remork tuk-tuks`,
  `  towed behind a motorbike, krama checked scarves, sampot skirts.`,
  `- Not Thailand, not Laos, not Vietnam: no pointed Thai chedi roofs, no`,
  `  Thai three-wheeled tuk-tuk, no Vietnamese conical hat, no Chinese`,
  `  lanterns unless asked for.`,
  `- Ask for NO writing anywhere: plain unlettered signboards, blank awnings,`,
  `  no shop names, no posters, no packaging text. This model cannot form`,
  `  Khmer letters — asked for Khmer signage it draws Lao-looking marks, which`,
  `  is the one thing worse than no sign at all. Real Khmer words are put on`,
  `  afterwards, in a real font.`,
].join("\n");

const Improved = z.object({
  prompt: z.string().min(8),
});

/**
 * The description, in the English the image model actually reads.
 *
 * The model is given English by a text encoder trained on English captions.
 * It does not know that "cafe" means coffee to a Khmer or French speaker, and
 * it does not read Khmer at all — so a description typed the way a person
 * speaks comes back as the wrong picture, forty seconds later, with nothing
 * to say what went wrong. Claude reads it first and says the same thing in
 * words the model understands. It is the same Claude that writes the scripts,
 * so it costs nothing beyond the subscription already in use.
 *
 * What it must not do is take over: the picture belongs to whoever typed the
 * description, so nothing is added that was not asked for.
 */
export async function improve(typed: string, khmer = false): Promise<string> {
  const { prompt } = await askJson(
    [
      `Rewrite this description so an image model draws what the person meant.`,
      ``,
      `Description: ${typed}`,
      ``,
      `Rules:`,
      `- Keep every element they named. Add no subject, object, person or`,
      `  setting they did not ask for, and no mood or message of your own.`,
      `- Fix words that mean something else in English. "Cafe" means the shop;`,
      `  if they are holding it they mean coffee. "Break" is bread. Work out`,
      `  what was meant, the way a Khmer or French speaker would mean it.`,
      `- If it is written in Khmer or any other language, say it in English.`,
      `- Keep nationality, place and dress exactly as given.`,
      `- Make vague things concrete and visible: what the light is doing, how`,
      `  close the camera is, what is behind the subject. Short phrases, not`,
      `  sentences.`,
      ...(khmer
        ? []
        : [
            `- Do not ask for words, signs, logos or captions in the picture unless`,
            `  the person asked for them: this model spells them wrong.`,
          ]),
      `- At most 60 words.`,
      ...(khmer ? [``, KHMER_LOOK] : []),
      ``,
      `Answer with JSON only: {"prompt":"..."}`,
    ].join("\n"),
    Improved,
    { timeoutMs: 90_000 },
  );
  return prompt.trim().slice(0, 1800);
}

const NOT_INSTALLED =
  "The local image model is not installed. In shorts-studio run: " +
  "python3 -m venv .venv-image && .venv-image/bin/pip install mflux";

/** The message a person can act on, rather than a stack trace. */
export class NotSetUp extends Error {}

/**
 * Draw one picture.
 *
 * `log` is handed every step as it happens: a step is around eight seconds and
 * there are four of them, so a silent bar for forty seconds would look like a
 * hang. The caller turns these lines into the progress bar.
 */
export async function draw(
  request: PictureRequest,
  log: (line: string) => void,
  signal: AbortSignal,
): Promise<Picture> {
  const prompt = (request.prompt ?? "").trim();
  if (!prompt) throw new Error("Nothing was typed to draw.");
  if (!localReady()) {
    throw new NotSetUp(NOT_INSTALLED);
  }

  // What the model will actually be given. Loose or non-English wording is a
  // real cost here: one picture is forty seconds, and a word the model reads
  // differently than it was meant — English "cafe" is the shop, not the
  // drink — comes back as the wrong picture with nothing to say why.
  let drawing = prompt;
  if (request.improve !== false) {
    log("Reading the description…");
    try {
      drawing = await improve(prompt, request.khmer === true);
      if (drawing !== prompt) log(`  drawing: ${drawing}`);
    } catch {
      // Claude being unavailable must never stop a picture being drawn.
      log("  (could not reach Claude to tidy the description — drawing it as typed)");
      drawing = prompt;
    }
  }

  // Khmer mode still has to mean something with the rewrite switched off, so
  // the anchors are appended directly in that case.
  if (request.khmer === true && drawing === prompt) {
    drawing = `${prompt}, in Cambodia, Khmer people and Khmer surroundings, plain unlettered signs with no writing, not Thai or Lao`;
  }

  const size = SIZES[request.size ?? "vertical"] ?? SIZES.vertical;
  const steps = clamp(request.steps ?? env.imageSteps, 1, 20);
  // A seed is what makes "draw it again" give something different rather than
  // the same picture twice, so one is chosen here when none was given — and
  // kept, so a picture that came out well can be drawn again on purpose.
  const seed = Number.isFinite(request.seed) ? Number(request.seed) : Math.floor(Math.random() * 1e9);

  await mkdir(PICTURE_DIR, { recursive: true });
  const id = randomUUID().replace(/-/g, "").slice(0, 16);
  const file = `${id}.png`;
  const full = path.join(PICTURE_DIR, file);

  log(`Drawing ${size.label.toLowerCase()} at ${steps} steps, seed ${seed}`);
  const began = Date.now();

  await onGpu(() => runModel(drawing, seed, steps, size, full, log, signal));

  if (!existsSync(full) || (await stat(full)).size < 5_000) {
    throw new Error("The model finished without producing a picture.");
  }

  const words = (request.text ?? "").trim();
  if (words) {
    log(`  setting the words in Kantumruy Pro`);
    await setText(full, words, request.textPlace ?? "bottom", size.w, size.h);
  }
  const { size: bytes } = await stat(full);
  const seconds = (Date.now() - began) / 1000;

  const picture: Picture = {
    id,
    file,
    prompt,
    drawn: drawing === prompt ? undefined : drawing,
    text: words || undefined,
    size: (request.size ?? "vertical") as SizeName,
    width: size.w,
    height: size.h,
    seed,
    steps,
    model: env.imageModel,
    seconds,
    bytes,
    created: Date.now(),
  };
  // Aside and moved into place: a half-written one would be read by the
  // gallery and skipped, and the picture would look like it had vanished.
  await writeFile(path.join(PICTURE_DIR, `${id}.json.part`), JSON.stringify(picture, null, 2));
  await rename(path.join(PICTURE_DIR, `${id}.json.part`), path.join(PICTURE_DIR, `${id}.json`));

  log(`Drawn in ${seconds.toFixed(1)}s`);
  return picture;
}

/**
 * The model itself, with its progress read as it goes.
 *
 * mflux draws its progress bar on stderr with carriage returns rather than
 * newlines, so the stream is scanned for the "n/total" the bar carries instead
 * of being read line by line.
 */
function runModel(
  prompt: string,
  seed: number,
  steps: number,
  size: { w: number; h: number },
  file: string,
  log: (line: string) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      localRunner(),
      [
        "--model", env.imageModel,
        // Long enough for a detailed description, short of the text encoder's
        // limit, where the tail would be dropped without saying so.
        "--prompt", prompt.slice(0, 1800),
        "--steps", String(steps),
        "--seed", String(seed),
        "--height", String(size.h),
        "--width", String(size.w),
        "--output", file,
        "--vae-tiling",
        "--mlx-cache-limit-gb", String(env.imageCacheGb),
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    let said = 0;
    let trouble = "";
    const watch = (chunk: Buffer) => {
      const text = chunk.toString();
      // Keep the last words of anything that looks like a failure, so the
      // person is told what went wrong rather than "it failed".
      for (const line of text.split(/[\r\n]+/)) {
        if (/error|Error|Traceback|No such|not found|Killed/.test(line)) trouble = line.trim();
      }
      const seen = [...text.matchAll(/(\d+)\/(\d+) \[/g)].pop();
      if (seen) {
        const done = Number(seen[1]);
        if (done > said) {
          said = done;
          log(`  step ${done}/${seen[2]}`);
        }
      }
    };
    child.stderr.on("data", watch);
    child.stdout.on("data", watch);

    const stop = () => child.kill("SIGTERM");
    signal.addEventListener("abort", stop, { once: true });

    child.on("error", (e) => {
      signal.removeEventListener("abort", stop);
      reject(e);
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", stop);
      if (signal.aborted) return reject(new Error("Cancelled."));
      if (code === 0) return resolve();
      reject(new Error(trouble || `The image model stopped with code ${code}.`));
    });
  });
}


/**
 * Real words, on the finished picture.
 *
 * This is the only honest way to get Khmer onto an image here. The model has
 * seen far more Thai and Lao writing than Khmer, so asked for a Khmer sign it
 * draws Lao-looking marks — letters that are not letters, in the wrong script.
 * So the picture is drawn with no writing in it, and the words are set
 * afterwards in Kantumruy Pro through libass, which shapes Khmer properly:
 * subscript consonants under their base, vowels on the right side. What comes
 * out says exactly what was typed.
 */
async function setText(
  file: string,
  text: string,
  place: "top" | "middle" | "bottom",
  width: number,
  height: number,
): Promise<void> {
  // Scaled to the picture rather than fixed, so a square and a 9:16 get type
  // of the same visual weight.
  const size = Math.round(height * 0.062);
  const margin = Math.round(height * 0.06);
  const align = place === "top" ? 8 : place === "middle" ? 5 : 2;
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3);

  const ass = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    // Without this the outline is not scaled with the frame and comes out
    // hairline on a tall picture.
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour," +
      " Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline," +
      " Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // White on a heavy dark outline plus a shadow: readable over a bright sky
    // and over a dark doorway without knowing which it will land on.
    `Style: Khmer,Kantumruy Pro,${size},&H00FFFFFF,&H00FFFFFF,&H00101010,&H70000000,` +
      `1,0,0,0,100,100,0,0,1,${Math.max(3, Math.round(size * 0.09))},` +
      `${Math.max(2, Math.round(size * 0.05))},${align},` +
      `${Math.round(width * 0.07)},${Math.round(width * 0.07)},${margin},0`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    `Dialogue: 0,0:00:00.00,0:00:10.00,Khmer,,0,0,0,,${lines.join("\\N")}`,
  ].join("\n");

  const assFile = `${file}.ass`;
  await writeFile(assFile, ass, "utf8");
  const stamped = `${file}.stamped.png`;
  await ffmpeg(
    [
      "-i", file,
      "-vf", `ass=filename=${filterPath(assFile)}:fontsdir=${filterPath(FONT_DIR)}`,
      "-frames:v", "1",
      stamped,
    ],
    "put the words on the picture",
  );
  await rename(stamped, file);
  await unlink(assFile).catch(() => undefined);
}

/** ffmpeg reads a filter graph, where these three characters are syntax. */
function filterPath(file: string): string {
  return file.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}


/**
 * Make a poster.
 *
 * The model is asked only for a background, with no writing in it, and only
 * when one was asked for. Everything readable is set afterwards in a real
 * font, which is the whole point: the model cannot spell Khmer, and a poster
 * whose words are wrong is worth nothing however good the picture is.
 */
export async function drawPoster(
  request: PosterRequest & { steps?: number; seed?: number; improve?: boolean },
  log: (line: string) => void,
  signal: AbortSignal,
): Promise<Picture> {
  const { width, height } = exactSize(request);
  const scene = (request.background ?? "").trim();
  let behind: string | undefined;
  const began = Date.now();

  if (scene) {
    if (!localReady()) throw new NotSetUp(NOT_INSTALLED);
    const { w, h } = drawSize(width, height);
    let drawing = scene;
    if (request.improve !== false) {
      log("Reading the background…");
      try {
        drawing = await improve(scene, true);
      } catch {
        log("  (could not reach Claude — using the background as typed)");
      }
    }
    // Whatever else it draws, it must not draw words: they would be the wrong
    // script, under the real ones.
    drawing = `${drawing}, no text, no writing, no letters, no signage, plain surfaces`;
    log(`  background: ${drawing}`);
    const steps = clamp(request.steps ?? env.imageSteps, 1, 20);
    const seed = Number.isFinite(request.seed) ? Number(request.seed) : Math.floor(Math.random() * 1e9);
    await mkdir(PICTURE_DIR, { recursive: true });
    behind = path.join(PICTURE_DIR, `.bg-${randomUUID().replace(/-/g, "").slice(0, 12)}.png`);
    log(`Drawing the background at ${w}x${h}`);
    await onGpu(() => runModel(drawing, seed, steps, { w, h }, behind!, log, signal));
  }

  log(`Setting the type at ${width}x${height}`);
  const file = await compose(request, behind, log);
  if (behind) await unlink(behind).catch(() => undefined);

  const id = path.basename(file, ".png");
  const { size: bytes } = await stat(file);
  const picture: Picture = {
    id,
    file: path.basename(file),
    prompt: request.heading,
    text: [request.heading, request.sub].filter(Boolean).join(" / "),
    size: "poster" as SizeName,
    width,
    height,
    seed: 0,
    steps: clamp(request.steps ?? env.imageSteps, 1, 20),
    model: scene ? env.imageModel : "type only",
    seconds: (Date.now() - began) / 1000,
    bytes,
    created: Date.now(),
  };
  await writeFile(path.join(PICTURE_DIR, `${id}.json.part`), JSON.stringify(picture, null, 2));
  await rename(path.join(PICTURE_DIR, `${id}.json.part`), path.join(PICTURE_DIR, `${id}.json`));
  log(`Drawn in ${picture.seconds.toFixed(1)}s`);
  return picture;
}

/** Everything drawn here, newest first. */
export async function list(): Promise<Picture[]> {
  let names: string[];
  try {
    names = await readdir(PICTURE_DIR);
  } catch {
    return [];
  }
  const pictures: Picture[] = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    try {
      const picture = JSON.parse(await readFile(path.join(PICTURE_DIR, name), "utf8")) as Picture;
      if (picture?.file && existsSync(path.join(PICTURE_DIR, picture.file))) pictures.push(picture);
    } catch {
      /* a half-written meta file is skipped, not fatal */
    }
  }
  return pictures.sort((a, b) => b.created - a.created).slice(0, 300);
}

export async function remove(id: string): Promise<boolean> {
  if (!/^[0-9a-f]{16}$/.test(id)) return false;
  const png = path.join(PICTURE_DIR, `${id}.png`);
  if (!existsSync(png)) return false;
  await unlink(png).catch(() => undefined);
  await unlink(path.join(PICTURE_DIR, `${id}.json`)).catch(() => undefined);
  return true;
}

function clamp(n: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, Math.round(Number(n) || low)));
}
