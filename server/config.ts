/**
 * What this machine can actually do, read once at startup.
 *
 * Everything here is a capability the render pipeline depends on, and every
 * one of them can be missing on a working computer: ffmpeg not installed, the
 * voice engine not running, no image key. The app's job is to say which, in
 * one plain sentence, rather than to fail halfway through a render.
 */

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import path from "node:path";
import { ffmpegInfo } from "./ffmpeg.ts";
import { POLLEN_PER_IMAGE, pollenBalance } from "./images.ts";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const VIDEO_DIR = path.join(ROOT, "data", "videos");
export const WORK_DIR = path.join(ROOT, "data", "work");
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
  if (!env.pollinationsKey) {
    return {
      ok: true,
      detail:
        "Free endpoint — scenes come back at 576×1024, upscaled, with a " +
        "pollinations.ai watermark. A key removes both.",
    };
  }
  const balance = await pollenBalance();
  if (balance === null) {
    return { ok: true, detail: `Pollinations, full size, model ${env.pollinationsModel}` };
  }
  const images = Math.floor(balance / POLLEN_PER_IMAGE);
  if (images < 1) {
    return {
      ok: false,
      detail:
        `Pollen balance is ${balance.toFixed(4)} — not enough for one image ` +
        `(each costs about ${POLLEN_PER_IMAGE} at 1088×1920). Scenes still get real pictures, but ` +
        `from the free endpoint: 576×1024, upscaled, with a pollinations.ai ` +
        `watermark. Top up at https://enter.pollinations.ai/top-up`,
    };
  }
  return {
    ok: true,
    detail:
      `Pollinations full size, ${env.pollinationsModel} — ` +
      `${balance.toFixed(2)} pollen left, about ${images} images`,
  };
}
