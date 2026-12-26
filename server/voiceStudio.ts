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

import { createHash } from "node:crypto";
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
  /**
   * Which video this line belongs to — the project id, the same for every
   * scene of it.
   *
   * The engine speaks one line per request and used to see each one alone, so
   * every scene was levelled, paced and pitched against itself: fifteen
   * internally consistent reads, no two of them matching. Named a film, it
   * keeps what the first scene settled on — the voice, the loudness and the
   * pace — and holds every scene after it to that, the same way it holds the
   * scenes of a screenplay. It also means a scene re-spoken a day later still
   * matches the fourteen beside it.
   */
  film?: string;
}

/**
 * What the engine made of a take, measured rather than guessed.
 *
 * It knows things this side cannot: how many syllables the line has, how much
 * of the audio is speech, what the film's own pace is, and whether the voice
 * is the one the film settled on. It also acts on them — a line it finds
 * raced or missing words is generated again before it ever gets here. What
 * arrives is what survived that.
 *
 * `undefined` from an engine too old to check, in which case this module's
 * own character-rate guess is all there is.
 */
export interface Check {
  ok: boolean;
  /** Plain words for what is still wrong, if anything. */
  note: string;
  /** Seconds of speech per syllable — this take, and the film it is held to. */
  rate: number | null;
  filmRate: number | null;
  /** How far off the film's pace this scene reads, as a fraction. */
  offPace: number;
  /** Sentences the model got wrong, after it was asked again. */
  misread: number;
  /** Sentences still off the film's voice, and ones generated again for it. */
  drifted: number;
  redone: number;
}

export class VoiceError extends Error {}
/** It tried to speak the line and something broke, which another try can get past: no two takes are the same. */
class TakeFailed extends VoiceError {}
const TAKES = 3;

/**
 * What to call the film a line belongs to.
 *
 * The project id alone is not enough. The engine holds a film to the voice
 * its first line settled on, so re-speaking a project with a *different*
 * voice would hold every new line to the old voice's pitch: each one flagged
 * as drifted and rolled again, for a difference that is the entire point of
 * having changed the voice. The settings go into the name, so picking a new
 * voice quietly starts a new film and the old one ages out of the register.
 */
export function filmId(project: string, options: SpeakOptions): string {
  const voice = createHash("sha1")
    .update(
      [
        options.voice,
        options.style ?? "",
        String(options.energy ?? ""),
        options.pace ?? "",
        options.mastering ?? "",
      ].join("\u0000"),
    )
    .digest("hex")
    .slice(0, 8);
  // The engine keeps the first 120 characters, and the hash has to survive.
  return `${project.slice(0, 100)}-${voice}`;
}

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
  /** The engine's own verdict on this take; absent from an older engine. */
  check?: Check;
}

const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * How long to keep trying when the engine is not answering.
 *
 * A dub is twenty minutes of work spread over dozens of requests, and the
 * voice engine is a separate process a person can quit, restart or let the
 * system page out. Losing the whole job to one failed fetch has happened
 * three times; waiting a little for the engine to come back costs nothing
 * when it does not.
 */
const ATTEMPTS = 6;
const WAIT_MS = 10_000;

/**
 * And how long to wait for a model that is merely still loading.
 *
 * These are two different things and they were sharing one budget. Sixty
 * seconds is right for "the engine is not there" — a crash, a restart, a
 * process paged out — because past a minute of that something is actually
 * wrong. A model that is *loading* is not wrong: it is a condition that ends
 * by itself, and VoxCPM takes several minutes to come up on a CPU.
 *
 * Sharing the budget cost a whole job. A lesson rendered for five minutes,
 * its narration was written for two more, and then the first line hit a
 * Voice Studio that had been restarted thirty seconds earlier: six attempts,
 * sixty seconds, and the lot was thrown away for a wait that would have
 * ended on its own. Loading now gets ten minutes of its own.
 */
const LOADING_MS = 10 * 60_000;

/** Whether an error is the engine saying "not yet" rather than "no". */
const isLoading = (error: Error) =>
  error instanceof VoiceError && /still loading|503/.test(error.message);

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Wait until the engine has its model, or give up saying so.
 *
 * Called before a job starts speaking, so that the log says what is being
 * waited for. Without it the first line simply sits there for minutes and a
 * person watching cannot tell a loading model from a hang.
 */
export async function waitForVoice(
  log: (line: string) => void = () => {},
  signal?: AbortSignal,
  mostMs = LOADING_MS,
): Promise<void> {
  const began = Date.now();
  let said = false;
  for (;;) {
    if (signal?.aborted) throw new Error("Cancelled.");
    let status = "";
    try {
      const health = (await fetch(`${env.voiceUrl}/health`, {
        signal: AbortSignal.timeout(4000),
      }).then((r) => r.json())) as { status?: string };
      status = String(health.status ?? "");
    } catch {
      status = "";
    }
    if (status === "ready") {
      if (said) log(`  Voice Studio is ready — ${Math.round((Date.now() - began) / 1000)}s`);
      return;
    }
    if (Date.now() - began > mostMs) {
      throw new VoiceError(
        status === "loading"
          ? `Voice Studio is still loading its model after ${Math.round(mostMs / 60_000)} minutes.`
          : `Nothing is answering at ${env.voiceUrl}. Open Voice Studio and wait for "Engine ready".`,
      );
    }
    if (!said) {
      said = true;
      log(
        status === "loading"
          ? "  Voice Studio is still loading its model — waiting for it rather than losing the render…"
          : "  Voice Studio is not answering yet — waiting for it…",
      );
    }
    await pause(5000);
  }
}

/** Speak one line and save it to `file`, waiting out a brief engine outage. */
export function speak(text: string, file: string, options: SpeakOptions): Promise<Spoken> {
  return serialize(async () => {
    let outages = 0, takes = 0;
    const began = Date.now();
    for (;;) {
      try {
        return await speakOnce(text, file, options);
      } catch (e) {
        const error = e as Error;
        if (error instanceof TakeFailed && ++takes < TAKES) continue;
        // A refusal is final. The two things worth waiting out are "the
        // engine is not there", which gets a minute, and "the model is still
        // loading", which gets its own much longer budget — see `LOADING_MS`.
        const loading = isLoading(error);
        const transient = loading || !(error instanceof VoiceError);
        const spent = loading ? Date.now() - began > LOADING_MS : ++outages >= ATTEMPTS;
        if (!transient || spent) throw error;
        await pause(WAIT_MS);
      }
    }
  });
}

function speakOnce(text: string, file: string, options: SpeakOptions): Promise<Spoken> {
  return (async () => {
    const form = new URLSearchParams({
      text,
      voice: options.voice,
      style: options.style ?? "",
      pace: options.pace ?? "natural",
      mastering: options.mastering ?? "broadcast",
    });
    if (typeof options.energy === "number") form.set("energy", String(options.energy));
    if (options.film) form.set("film", options.film);

    const res = await fetch(`${env.voiceUrl}/tts`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
      // A long Khmer line on the CPU is minutes, not seconds.
      signal: AbortSignal.timeout(10 * 60_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new (res.status === 500 ? TakeFailed : VoiceError)(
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
      check?: Record<string, unknown>;
    };
    // An older engine sends no check at all, which is not an error and not a
    // pass: it means nothing measured this take, and the caller falls back to
    // its own guess.
    const checked = clip.check;
    const check: Check | undefined = checked
      ? {
          ok: checked.ok !== false,
          note: String(checked.note ?? ""),
          rate: number(checked.rate),
          filmRate: number(checked.film_rate),
          offPace: number(checked.off_pace) ?? 0,
          misread: number(checked.misread) ?? 0,
          drifted: number(checked.drifted) ?? 0,
          redone: number(checked.redone) ?? 0,
        }
      : undefined;

    // Straight away: the engine prunes to its newest 20 clips after each one.
    const audio = await fetch(`${env.voiceUrl}${new URL(clip.url, env.voiceUrl).pathname}`);
    if (!audio.ok) throw new VoiceError(`The clip was gone before it could be saved (${audio.status}).`);
    await writeFile(file, Buffer.from(await audio.arrayBuffer()));

    return {
      file,
      seconds: clip.duration,
      renderSeconds: clip.render_seconds,
      device: clip.device,
      check,
    };
  })();
}
