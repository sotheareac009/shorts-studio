/**
 * What this machine can actually do, read once at startup.
 *
 * Everything here is a capability the render pipeline depends on, and every
 * one of them can be missing on a working computer: ffmpeg not installed, the
 * voice engine not running, no image key. The app's job is to say which, in
 * one plain sentence, rather than to fail halfway through a render.
 */

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import path from "node:path";
import { ffmpegInfo } from "./ffmpeg.ts";
import { pollenBalance, pollenPerImage } from "./images.ts";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);

/**
 * The project folder, found rather than assumed.
 *
 * `../` from this file is right when it runs from source and wrong when it
 * runs from `dist/server`, where it lands on `dist` — and everything hangs
 * off this: the .env, the fonts the captions are burned with, the folder of
 * finished videos. Built and started with `npm start`, the engine quietly
 * read a .env that was not there, drew captions without Kantumruy Pro, and
 * presented an empty library. So the root is located by walking up until a
 * package.json appears, which is true however it was started.
 */
function findRoot(from: string): string {
  let here = from;
  for (let up = 0; up < 6; up++) {
    if (existsSync(path.join(here, "package.json"))) return here;
    const above = path.dirname(here);
    if (above === here) break;
    here = above;
  }
  return path.resolve(from, "..");
}

export const ROOT = findRoot(path.dirname(fileURLToPath(import.meta.url)));

/** The Python helpers, which are not compiled and so stay in the source tree. */
export const PYTHON_DIR = path.join(ROOT, "server", "python");
export const VIDEO_DIR = path.join(ROOT, "data", "videos");
/**
 * Motion films live apart from the picture videos.
 *
 * The folder is the library, and the two kinds are not the same thing: a
 * motion film has no pictures and no caption file, and its script is a
 * different shape. Keeping them in one folder would put a film in the Shorts
 * library, where opening it would try to restore a workbench it was never
 * made in.
 */
export const MOTION_DIR = path.join(ROOT, "data", "motion");
/**
 * Explainers made by the motion-graphics skills, in a folder of their own.
 *
 * They are not made the way anything else here is — the model writes the
 * animation and renders it — so they do not share a library with the films
 * this engine draws itself.
 */
export const EXPLAINER_DIR = path.join(ROOT, "data", "explainers");
export const WORK_DIR = path.join(ROOT, "data", "work");
/**
 * Cartoon shorts: flat characters in a 3D toon world, animated to a voiceover.
 *
 * Like explainers, these are made by a skill rather than drawn here, so they
 * get their own folder rather than sharing one with the engine's own films.
 */
export const CARTOON_DIR = path.join(ROOT, "data", "cartoons");
/**
 * The render engine the cartoon skill works in.
 *
 * The `cartoon-audio-short` plugin documents a `kit/` folder that ships
 * inside the skill, and the copy installed on this machine does not have one
 * — only SKILL.md. This is that kit, rebuilt from the MIT source the skill
 * names as its upstream. See kit/cartoon/README.md.
 */
export const CARTOON_KIT = path.join(ROOT, "kit", "cartoon");
/** What draws a 2D animation: flat cut-out people, from a plan. See cutout.ts. */
export const CUTOUT_KIT = path.join(ROOT, "kit", "cutout");
/** What a 3D explainer is built from. See explain3d.ts. */
export const KIT_3D = path.join(ROOT, "kit", "explainer");
/**
 * Signed-in browser profiles for Facebook and TikTok.
 *
 * Apart from `data/work` on purpose. Work is scratch — every render makes a
 * folder there and deletes it on the way out, and anyone tidying up would
 * reasonably empty the whole thing. These are sessions somebody signed in to
 * by hand and expects to sign in to once, so they live somewhere that reads
 * as permanent. Inside `data/`, which .gitignore covers, because a session
 * cookie is a credential.
 */
export const ACCOUNT_DIR = path.join(ROOT, "data", "accounts");
export const PICTURE_DIR = path.join(ROOT, "data", "pictures");
/** Characters somebody described, as they were drawn the first time. */
export const CAST_DIR = path.join(ROOT, "data", "cast");
/** The same for 2D animations, whose people are drawn another way. */
export const CUTOUT_CAST_DIR = path.join(ROOT, "data", "cast-2d");
/** The same for 3D cartoons. */
export const ROUND_CAST_DIR = path.join(ROOT, "data", "cast-3d");
/** Pictures of what a cartoon promotes, for its banner. See cartoonPromo.ts. */
export const PROMO_DIR = path.join(ROOT, "data", "promo");
/** The story formulas somebody wrote. See cartoonOwn.ts. */
export const FORMULAS_DIR = path.join(ROOT, "data", "formulas");
export const FONT_DIR = path.join(ROOT, "assets", "fonts");

/** A .env read by hand: one file, five keys, no dependency worth adding. */
function readEnvFile(): Record<string, string> {
  const found: Record<string, string> = {};
  try {
    for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 1) continue;
      found[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  } catch {
    /* no .env: the defaults below still make a usable app */
  }
  return found;
}

export const env = {
  port: 8787,
  pollinationsKey: "",
  pollinationsModel: "microsoft/mai-image-2.6-flash",
  voiceUrl: "http://127.0.0.1:8008",
  claudeModel: "sonnet",
  /** "local" draws on this Mac with FLUX.2 Klein; "pollinations" buys them. */
  imageProvider: "pollinations",
  imageModel: "mlx-community/flux2-klein-4b-8bit",
  imageSteps: 4,
  imageCacheGb: 6,
};

/**
 * Re-read `.env` into `env`.
 *
 * Called on every `/api/config`, not just at startup, so pasting a new key
 * into `.env` takes effect by reloading the page rather than by restarting the
 * engine. A real environment variable still wins over the file, which is what
 * makes `POLLINATIONS_API_KEY=… npm run dev` behave as anyone would expect.
 */
export function reloadEnv(): void {
  const file = readEnvFile();
  const pick = (key: string, fallback: string) => process.env[key] ?? file[key] ?? fallback;
  env.port = Number(pick("PORT", "8787"));
  env.pollinationsKey = pick("POLLINATIONS_API_KEY", "");
  env.pollinationsModel = pick("POLLINATIONS_MODEL", "microsoft/mai-image-2.6-flash");
  env.voiceUrl = pick("VOICE_STUDIO_URL", "http://127.0.0.1:8008").replace(/\/$/, "");
  env.claudeModel = pick("CLAUDE_MODEL", "sonnet");
  env.imageProvider = pick("IMAGE_PROVIDER", "pollinations");
  env.imageModel = pick("IMAGE_MODEL", "mlx-community/flux2-klein-4b-8bit");
  env.imageSteps = Number(pick("IMAGE_STEPS", "4"));
  env.imageCacheGb = Number(pick("IMAGE_CACHE_GB", "6"));
}
reloadEnv();

export interface Capability {
  ok: boolean;
  detail: string;
}

export interface AppConfig {
  ffmpeg: Capability;
  claude: Capability;
  voice: Capability & { voices: { key: string; label: string; group: string }[] };
  images: Capability;
}

async function version(command: string, args: string[]): Promise<string> {
  const { stdout } = await run(command, args, { timeout: 15_000 });
  return stdout.split("\n")[0].trim();
}

export async function readConfig(): Promise<AppConfig> {
  // Pick up a key pasted into .env since this process started.
  reloadEnv();
  const [ffmpeg, claude, voice] = await Promise.all([
    // Having ffmpeg is not enough: Homebrew's current formula is built without
    // libass, and captions cannot be burned without it.
    ffmpegInfo()
      .then((info) =>
        info.ass
          ? { ok: true, detail: `${info.version} (${info.bin})` }
          : {
              ok: false,
              detail:
                `${info.version} has no libass, so captions cannot be burned. ` +
                `Install one that does: brew install ffmpeg@7`,
            },
      )
      .catch((e: Error) => ({ ok: false, detail: e.message })),
    version("claude", ["--version"])
      .then((v) => ({ ok: true, detail: v }))
      .catch(() => ({
        ok: false,
        detail: "The Claude Code CLI is not on PATH. Install it and run `claude` once to sign in.",
      })),
    voiceStatus(),
  ]);

  return {
    ffmpeg,
    claude,
    voice,
    images: await imageStatus(),
  };
}

/**
 * Is the voice engine up, and which voices does it have?
 *
 * The list is read live rather than hard-coded: voices cloned in Voice Studio
 * appear in its catalogue, and they are exactly what "sound like me" means
 * here — there is no separate cloning step in this app.
 */
async function voiceStatus(): Promise<AppConfig["voice"]> {
  try {
    const health = await fetch(`${env.voiceUrl}/health`, {
      signal: AbortSignal.timeout(4000),
    }).then((r) => r.json() as Promise<{ status: string; device: string; detail: string }>);

    if (health.status !== "ready") {
      return {
        ok: false,
        detail:
          health.status === "loading"
            ? "Voice Studio is still loading its model — give it a minute."
            : `Voice Studio reports an error: ${health.detail}`,
        voices: [],
      };
    }

    const tuner = (await fetch(`${env.voiceUrl}/tuner`, {
      signal: AbortSignal.timeout(4000),
    }).then((r) => r.json())) as {
      voices: { key: string; label: string; group: string }[];
    };

    return {
      ok: true,
      detail: `Voice Studio ready on ${health.device.toUpperCase()} — ${tuner.voices.length} voices`,
      voices: tuner.voices.map((v) => ({ key: v.key, label: v.label, group: v.group })),
    };
  } catch {
    return {
      ok: false,
      detail: `Nothing is answering at ${env.voiceUrl}. Open Voice Studio and wait for "Engine ready".`,
      voices: [],
    };
  }
}

/**
 * Whether full-size images can actually be made right now.
 *
 * The balance is read live, because a key that worked yesterday buys nothing
 * today: Pollen is spent per image. This is reported *before* a render starts
 * precisely so an empty wallet is seen then, rather than discovered as a
 * screen full of flat colour after several minutes of work.
 */
async function imageStatus(): Promise<Capability> {
  if (env.imageProvider === "local") {
    const { localReady } = await import("./images.ts");
    return localReady()
      ? {
          ok: true,
          detail:
            `Drawn on this Mac with ${env.imageModel} at ${env.imageSteps} steps — ` +
            `no cost per image, nothing leaves the machine.`,
        }
      : {
          ok: false,
          detail:
            `IMAGE_PROVIDER is "local" but mflux is not installed in .venv-image. ` +
            `Scenes will get a plain coloured field instead of a picture — nothing ` +
            `is bought. Install it with: python3 -m venv .venv-image && ` +
            `.venv-image/bin/pip install mflux`,
        };
  }
  if (!env.pollinationsKey) {
    return {
      ok: true,
      detail:
        "Free endpoint — scenes come back at 576×1024, upscaled, with a " +
        "pollinations.ai watermark. A key removes both.",
    };
  }
  const [balance, perImage] = await Promise.all([pollenBalance(), pollenPerImage()]);
  if (balance === null) {
    return { ok: true, detail: `Pollinations, full size, model ${env.pollinationsModel}` };
  }
  const images = Math.floor(balance / perImage);
  if (images < 1) {
    return {
      ok: false,
      detail:
        `Pollen balance is ${balance.toFixed(4)} — not enough for one image ` +
        `(each costs about ${perImage} at 1088×1920). Scenes still get real pictures, but ` +
        `from the free endpoint: 576×1024, upscaled, with a pollinations.ai ` +
        `watermark. Top up at https://enter.pollinations.ai/top-up`,
    };
  }
  return {
    ok: true,
    detail:
      `Pollinations full size, ${env.pollinationsModel} — ` +
      `${balance.toFixed(3)} pollen left, about ${images} images at ${perImage} each`,
  };
}
