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

import { writeFile } from "node:fs/promises";
import { env } from "./config.ts";
import { ffmpeg } from "./ffmpeg.ts";

/** What is asked for; the 8 extra pixels of width are cropped at render time. */
export const ASK_W = 1088;
export const ASK_H = 1920;
export const FRAME_W = 1080;
export const FRAME_H = 1920;

/**
 * What one 1088×1920 image really costs, in Pollen.
 *
 * Measured, not quoted: the gateway's own 402 message estimates ~0.0151 for
 * the request, but a balance watched across a real generation went 0.2500 to
 * 0.2209 — 0.029. The quote appears to be a floor, with the charge scaling
 * with the image tokens the model actually produces, so the measured figure is
 * the one used here. Being wrong in this direction matters: it decides whether
 * someone is told they can afford a video they cannot.
 */
export const POLLEN_PER_IMAGE = 0.029;

export type ImageSource = "pollinations" | "free" | "gradient";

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
): Promise<ImageResult> {
  let reason = "";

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

  // Both refused. Deterministic per scene, so a re-render looks the same.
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
  log(`  no picture for this scene (${reason}) — using a plain gradient`);
  return { file, source: "gradient", bytes: 0, reason };
}
