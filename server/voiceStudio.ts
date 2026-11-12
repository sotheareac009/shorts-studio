/**
 * The narrator: your own Voice Studio engine.
 *
 * It is text-to-speech only — there is no speech-to-speech endpoint — so this
 * app never generates audio anywhere else and converts it. Voice Studio speaks
 * every line itself, which is also why the Khmer comes out right: VoxCPM2 is
 * the model that can read it.
 *
 * Two rules this module exists to enforce:
 *
 * * **One request at a time.** The engine is a single 2B model on one GPU and
 *   `/tts` is a synchronous handler, so two overlapping requests put two
 *   threads into the same model and compete for about 9 GB of memory. Calls
 *   are queued here rather than left to chance.
 * * **Download immediately.** The engine keeps only the newest 20 clips and
 *   prunes after every generation, so a 14-scene script would start deleting
 *   its own early scenes if the files were fetched at the end.
 */

import { writeFile } from "node:fs/promises";
import { env } from "./config.ts";

export interface Voice {
  key: string;
  label: string;
  group: string;
  blurb?: string;
}

export interface SpeakOptions {
  voice: string;
  /** A tuner style key, or "" for an undirected read. */
  style?: string;
  energy?: number;
  pace?: string;
  mastering?: string;
}

export class VoiceError extends Error {}

export async function listVoices(): Promise<Voice[]> {
  const res = await fetch(`${env.voiceUrl}/tuner`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new VoiceError(`Voice Studio answered ${res.status}`);
  const data = (await res.json()) as { voices: Voice[] };
  return data.voices;
}

/** Everything queued behind the last call, so only one ever runs. */
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job, job);
  // Keep the chain alive whatever this call does, or one failure stops them all.
  queue = result.catch(() => undefined);
  return result;
}

export interface Spoken {
  file: string;
  /** Seconds of speech, as the engine measured it. */
  seconds: number;
  /** Seconds it took to render, and on what — for the log. */
  renderSeconds: number;
  device: string;
}

/** Speak one line and save it to `file`. */
export function speak(text: string, file: string, options: SpeakOptions): Promise<Spoken> {
  return serialize(async () => {
    const form = new URLSearchParams({
      text,
      voice: options.voice,
      style: options.style ?? "",
      pace: options.pace ?? "natural",
      mastering: options.mastering ?? "broadcast",
    });
    if (typeof options.energy === "number") form.set("energy", String(options.energy));

    const res = await fetch(`${env.voiceUrl}/tts`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
      // A long Khmer line on the CPU is minutes, not seconds.
      signal: AbortSignal.timeout(10 * 60_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new VoiceError(
        res.status === 503
          ? "Voice Studio is still loading its model."
          : `Voice Studio refused the line (${res.status}): ${detail.slice(0, 200)}`,
      );
    }
    const clip = (await res.json()) as {
      id: string;
      url: string;
      duration: number;
      render_seconds: number;
      device: string;
    };

    // Straight away: the engine prunes to its newest 20 clips after each one.
    const audio = await fetch(`${env.voiceUrl}${new URL(clip.url, env.voiceUrl).pathname}`);
    if (!audio.ok) throw new VoiceError(`The clip was gone before it could be saved (${audio.status}).`);
    await writeFile(file, Buffer.from(await audio.arrayBuffer()));

    return {
      file,
      seconds: clip.duration,
      renderSeconds: clip.render_seconds,
      device: clip.device,
    };
  });
}
