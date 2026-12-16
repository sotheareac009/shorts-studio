/**
 * Scene pictures, from Pollinations.
 *
 * Two endpoints, and knowing when to move between them is the whole job here:
 *
 * * **`gen.pollinations.ai` with a Bearer key** gives the full frame. Measured
 *   on this account: `microsoft/mai-image-2.6-flash` asked for 1088×1920
 *   returns exactly that, and it is the cheapest model on the list. Width and
 *   height must be multiples of 16 — 1080 is not one, which is why 1088 is
 *   requested and the extra 8 px are cropped off later. Each image spends
 *   about 0.015 Pollen from the account's wallet.
 * * **`image.pollinations.ai` free** caps an image at 768×768 of *area*, so a
 *   9:16 frame comes back 576×1024 and has to be upscaled. It costs nothing,
 *   and it ignores `nologo`: free images carry a pollinations.ai watermark in
 *   the corner, which is left alone — it is the price of the free tier, and
 *   cropping it away would be helping the user break someone else's terms.
 *
 * The fallback order used to be paid → gradient, and that was wrong in a way
 * that cost a whole render: when the wallet ran dry every request came back
 * 402, was retried three times, and quietly became a purple gradient — after
 * the voice had already been generated. A flat colour is not a picture. So an
 * empty wallet or a rejected key now drops straight to the free endpoint,
 * which still returns a real photograph, and the gradient is kept for the only
 * case that deserves it: both endpoints refusing.
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { env, ROOT } from "./config.ts";
import { ffmpeg } from "./ffmpeg.ts";

const run = promisify(execFile);

/** What is asked for; the 8 extra pixels of width are cropped at render time. */
export const ASK_W = 1088;
export const ASK_H = 1920;
export const FRAME_W = 1080;
export const FRAME_H = 1920;

/**
 * What one image costs, in Pollen — which depends on the model.
 *
 * The catalogue at `/image/models` gives each model a price and a `flat_rate`
 * flag, and the two together decide how to read it. Both halves are measured,
 * not assumed:
 *
 *     tongyi-mai/z-image-turbo       flat_rate true   0.004   → spent 0.0040
 *     microsoft/mai-image-2.6-flash  flat_rate false  1.4e-5  → spent 0.0291
 *
 * So a flat-rate model's listed price is per image and can be used directly,
 * while a token-priced one cannot be turned into a per-image figure from the
 * catalogue at all — its charge depends on how many image tokens the model
 * happens to produce. For those, the measured figure below stands in.
 *
 * Getting this wrong is not cosmetic: it is what tells someone whether their
 * balance covers the video they are about to spend minutes rendering.
 */
export const TOKEN_PRICED_IMAGE = 0.029;

let cachedPrice: { model: string; pollen: number } | null = null;

export async function pollenPerImage(): Promise<number> {
  if (!env.pollinationsKey) return 0;
  if (cachedPrice?.model === env.pollinationsModel) return cachedPrice.pollen;
  try {
    const res = await fetch("https://gen.pollinations.ai/image/models", {
      headers: { authorization: `Bearer ${env.pollinationsKey}` },
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const models = (await res.json()) as {
        name: string;
        flat_rate?: boolean;
        pricing?: { completionImageTokens?: string | number };
      }[];
      const model = models.find((m) => m.name === env.pollinationsModel);
      const price = Number(model?.pricing?.completionImageTokens);
      if (model?.flat_rate && Number.isFinite(price) && price > 0) {
        cachedPrice = { model: env.pollinationsModel, pollen: price };
        return price;
      }
    }
  } catch {
    /* fall through to the measured figure */
  }
  return TOKEN_PRICED_IMAGE;
}

export type ImageSource = "local" | "pollinations" | "free" | "gradient";

/** Where mflux lives — its own environment, so it cannot disturb anything. */
/**
 * Worked out when it is asked for, never while this module is being loaded.
 * config.ts imports this file (for the Pollen balance) and this file imports
 * config.ts, so whichever of the two loads second has not set its exports yet;
 * reading ROOT at the top level here crashed the server depending only on
 * which module an entry point happened to touch first.
 */
export function localRunner(): string {
  return path.join(ROOT, ".venv-image", "bin", "mflux-generate-flux2");
}

export function localReady(): boolean {
  return existsSync(localRunner());
}

/**
 * Draw a scene on this machine with FLUX.2 Klein, through MLX.
 *
 * One at a time, deliberately. The pictures for a video are fetched four at a
 * time when a server is drawing them, because the waiting is all network; here
 * the waiting is this Mac's own GPU, and asking it for four at once makes each
 * one slower and risks running the machine out of memory while the voice model
 * is also resident.
 */
let drawing: Promise<unknown> = Promise.resolve();
let drawnOnce = false;

/**
 * Runs GPU work one piece at a time, across everything in this engine.
 *
 * A render drawing its scenes and someone drawing a single picture in the app
 * are different code paths, but they are the same GPU and the same 24 GB that
 * the 9 GB voice model already lives in. Two image models at once is how a Mac
 * ends up in swap with both of them crawling, so everything queues here.
 */
export function onGpu<T>(work: () => Promise<T>): Promise<T> {
  const job = drawing.then(work);
  drawing = job.catch(() => undefined);
  return job;
}

async function drawLocally(
  prompt: string,
  seed: number,
  file: string,
  signal?: AbortSignal,
): Promise<void> {
  return onGpu(async () => {
    await run(
      localRunner(),
      [
        "--model", env.imageModel,
        "--prompt", prompt.slice(0, 1800),
        "--steps", String(env.imageSteps),
        "--seed", String(seed),
        "--height", String(ASK_H),
        "--width", String(ASK_W),
        "--output", file,
        // This Mac has 24 GB shared between the GPU, the 9 GB voice model and
        // everything else, and the VAE decode of a 1088x1920 frame is the peak.
        // Tiling that decode and capping MLX's cache keeps us out of swap, and
        // the cap also means the cache is not still held when voice runs next.
        "--vae-tiling",
        "--mlx-cache-limit-gb", String(env.imageCacheGb),
      ],
      // The first call may download 9 GB of weights, so it gets an hour. Once
      // we have seen one image come out, a call that takes more than ten
      // minutes is stuck, and a render must not wait an hour to find that out.
      // The signal kills the model's process, so Cancel stops the drawing
      // that is happening rather than the one after it — forty seconds of
      // waiting for a button that says stop is not a button that stops.
      { timeout: (drawnOnce ? 10 : 60) * 60_000, maxBuffer: 16 << 20, signal },
    );
    if (!existsSync(file) || (await stat(file)).size < 5_000) {
      throw new Error("the local model produced no image");
    }
    drawnOnce = true;
  });
}

export interface ImageResult {
  file: string;
  source: ImageSource;
  bytes: number;
  /** Why it is not the full-size one, when it is not. */
  reason?: string;
}

/** A refusal the paid gateway will give again however many times we ask. */
class Refused extends Error {
  constructor(message: string, readonly permanent: boolean) {
    super(message);
  }
}

function paidUrl(prompt: string, seed: number): string {
  const q = new URLSearchParams({
    model: env.pollinationsModel,
    width: String(ASK_W),
    height: String(ASK_H),
    seed: String(seed),
    nologo: "true",
  });
  return `https://gen.pollinations.ai/image/${encodeURIComponent(prompt.slice(0, 1800))}?${q}`;
}

function freeUrl(prompt: string, seed: number): string {
  // The largest 9:16 that fits inside the free endpoint's area cap.
  const q = new URLSearchParams({
    width: "576",
    height: "1024",
    seed: String(seed),
    nologo: "true",
    model: "flux",
  });
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 1800))}?${q}`;
}

async function download(url: string, key?: string): Promise<Buffer> {
  const res = await fetch(url, {
    headers: key ? { authorization: `Bearer ${key}` } : undefined,
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    let message = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      if (body) message = `HTTP ${res.status} ${body.slice(0, 160)}`;
    }
    // 402 no balance, 401/403 bad key or scope: asking again changes nothing.
    throw new Refused(message, [401, 402, 403].includes(res.status));
  }

  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) throw new Refused(`got ${type || "no content type"}`, false);
  const bytes = Buffer.from(await res.arrayBuffer());
  // A truncated or error-page response can still claim to be an image.
  if (bytes.length < 5_000) throw new Refused(`only ${bytes.length} bytes`, false);
  return bytes;
}

/** The account's remaining Pollen, or null when there is no key to ask with. */
export async function pollenBalance(): Promise<number | null> {
  if (!env.pollinationsKey) return null;
  try {
    const res = await fetch("https://gen.pollinations.ai/account/balance", {
      headers: { authorization: `Bearer ${env.pollinationsKey}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { balance?: number };
    return typeof data.balance === "number" ? data.balance : null;
  } catch {
    return null;
  }
}

/**
 * A picture for one scene.
 *
 * Never throws: a scene without a picture must not lose a render that may
 * already have minutes of voice in it. What it returns says how the picture
 * was made, and the caller decides whether that is good enough to go on with.
 */
export async function generate(
  prompt: string,
  seed: number,
  file: string,
  log: (line: string) => void,
  signal?: AbortSignal,
): Promise<ImageResult> {
  let reason = "";

  // This machine, and only this machine, when it is what was chosen.
  //
  // It used to fall through to Pollinations when a local draw failed, which
  // meant a transient hiccup — the GPU busy, a model still loading — quietly
  // bought an image instead. Nothing here reaches the network now: a failed
  // draw is tried again locally, and if the model genuinely cannot run, the
  // render goes on with a plain field rather than a purchase.
  if (env.imageProvider === "local") {
    if (!localReady()) {
      log("  the local image model is not installed — using a plain field");
      return gradient(prompt, seed, file, log);
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await drawLocally(prompt, seed, file, signal);
        const { size } = await stat(file);
        return { file, source: "local", bytes: size };
      } catch (e) {
        // A cancelled draw is not a failed one: stop, do not try again and do
        // not quietly hand back a coloured field as if it were a picture.
        if (signal?.aborted) throw new Error("Cancelled.");
        reason = (e as Error).message.split("\n")[0].slice(0, 160);
        log(`  local image attempt ${attempt}/2 failed: ${reason}`);
        if (attempt < 2) await new Promise((r) => setTimeout(r, 4000));
      }
    }
    return gradient(prompt, seed, file, log);
  }

  if (env.pollinationsKey) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const bytes = await download(paidUrl(prompt, seed + attempt - 1), env.pollinationsKey);
        await writeFile(file, bytes);
        return { file, source: "pollinations", bytes: bytes.length };
      } catch (e) {
        const trouble = e as Refused;
        reason = trouble.message;
        if (trouble.permanent) {
          log(`  full-size images unavailable: ${reason}`);
          break; // straight to the free endpoint — retrying cannot help
        }
        log(`  image attempt ${attempt}/3 failed: ${reason}`);
        if (attempt < 3) await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }

  // Free endpoint: smaller, upscaled later, watermarked — but a real
  // photograph, which a flat colour is not.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const bytes = await download(freeUrl(prompt, seed));
      await writeFile(file, bytes);
      return {
        file,
        source: "free",
        bytes: bytes.length,
        reason: reason || "no Pollinations key",
      };
    } catch (e) {
      reason = (e as Error).message;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 2000));
    }
  }

  return gradient(prompt, seed, file, log, reason);
}

/**
 * No picture, but not nothing.
 *
 * A render that already holds minutes of voice must not be lost for want of
 * one scene's picture, so the scene gets a coloured field instead. It is
 * deterministic in the seed, so re-rendering the same video gives the same
 * field rather than a different one each time.
 */
async function gradient(
  prompt: string,
  seed: number,
  file: string,
  log: (line: string) => void,
  reason = "",
): Promise<ImageResult> {
  const hue = (seed * 47) % 360;
  await ffmpeg(
    [
      "-f", "lavfi",
      "-i", `color=c=black:s=${ASK_W}x${ASK_H}`,
      "-vf",
      `geq=r='${(hue % 90) + 20}+Y/12':g='${(hue % 70) + 25}+Y/16':b='${(hue % 120) + 60}+Y/9',` +
        `gblur=sigma=40`,
      "-frames:v", "1",
      file,
    ],
    "gradient fallback",
  );
  log(`  no picture for this scene${reason ? ` (${reason})` : ""} — using a plain field`);
  return { file, source: "gradient", bytes: 0, reason };
}
