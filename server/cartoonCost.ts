/**
 * Where a film's tokens went, step by step.
 *
 * The CLI's own total says what a film cost and nothing about why. The
 * conversation it leaves on disk does: every reply is there with its usage
 * and with the tool calls it made, so each reply can be put under the step it
 * was working on and the steps add up to the whole.
 *
 * Read from the transcript rather than counted live, for two reasons. Films
 * made before this existed get a breakdown too, and a film drawn over three
 * attempts is one conversation, already joined up.
 *
 * What it cannot give is each step's share of the five-hour window: that is
 * measured across a whole run and is not a token count. See allowance.ts.
 */

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Spent, Step, StepKey } from "./allowance.ts";
import { drawnFrames } from "./cartoonResume.ts";
import { WORK_DIR } from "./config.ts";

/** The order the page lists them in, which is the order the work happens. */
const ORDER: StepKey[] = ["plan", "build", "check", "frames", "sound", "finish", "other"];

/** Where the CLI keeps conversations held in a folder: its path, dashed. */
export function transcriptFolder(work: string): string {
  return path.join(process.env.HOME ?? "", ".claude", "projects", work.replace(/[/.]/g, "-"));
}

interface Call {
  name: string;
  what: string;
}

/**
 * The step a tool call belongs to, or nothing when it does not say.
 *
 * Reading a file says nothing by itself (the same `cat web/story.ts` is
 * planning at the start and fixing later on), so it stays with the step it
 * interrupts. Changing the drawing is asked before looking at it because one
 * command often does both, and the tokens went on writing the change.
 */
export function stepOf({ name, what }: Call): StepKey | undefined {
  // The cover is staged on a copy of the page, after the film is finished.
  if (/cover\.sh|\bcover\/(web|cover\.jpg)/.test(what)) return "finish";
  if (name === "Write" || name === "Edit") {
    if (/PLAN\.md$/.test(what)) return "plan";
    if (/\/audio\//.test(what)) return "sound";
    if (/\/web\/|\.ts$|\.html$/.test(what)) return "build";
    return undefined;
  }
  if (/render\.mjs["']?\s+frames\b/.test(what)) return "frames";
  // An explainer's own renderer sits in its folder and takes the page's name.
  if (/\bnode\s+(\.\/)?render\.mjs\b/.test(what)) return /--stills\b/.test(what) ? "check" : "frames";
  if (/finish\.sh\s+["'\w]|\bout\/[\w-]+\.(mp4|jpg)/.test(what)) return "finish";
  if (name === "Bash") {
    const changes = /\bsed -i\b|\.write\(|write_text\(|open\([^)]*["']w["']|cat\s*>\s*\S/.test(what);
    if (changes && /\b(world|story|cast|hero|main|toon|lights|grade|paint|build)\.ts\b/.test(what)) return "build";
  }
  if (/render\.mjs["']?\s+stills\b|sheet\.sh\s+\w|\/(stills|frames)\/\S+\.(jpe?g|png)/.test(what)) return "check";
  if (/\baudio\/(audio|mix|key_sfx|sfx_gen|instruments|dsp)\.py/.test(what)) return "sound";
  // Last, because the sound is made while the frames draw, and a glance at
  // how they are getting on is often on the front of it.
  if (/render\.log/.test(what)) return "frames";
  return undefined;
}

export interface Tally {
  inTokens: number;
  outTokens: number;
  reread: number;
  turns: number;
  steps: Step[];
}

interface Reply {
  fresh: number;
  reread: number;
  out: number;
  calls: Call[];
}

/**
 * Add up conversations, one string of JSON lines each.
 *
 * A reply is written as several lines, one per block, each repeating the same
 * usage, so replies are gathered by id first. Adding the lines up instead
 * counts a reply with three blocks three times.
 */
export function tally(transcripts: string[]): Tally | null {
  const seen = new Set<string>();
  const sums = new Map<StepKey, Step>();
  let reread = 0;

  for (const text of transcripts) {
    const replies = new Map<string, Reply>();
    for (const line of text.split("\n")) {
      if (!line.includes('"assistant"')) continue;
      let event: { type?: string; message?: { id?: string; usage?: Record<string, unknown>; content?: unknown } };
      try {
        event = JSON.parse(line);
      } catch {
        continue; // the line being written when it was cut off
      }
      const message = event.message;
      if (event.type !== "assistant" || !message?.id || !message.usage || seen.has(message.id)) continue;
      const count = (key: string) => Number(message.usage?.[key]) || 0;
      const reply = replies.get(message.id) ?? { fresh: 0, reread: 0, out: 0, calls: [] };
      reply.fresh = Math.max(reply.fresh, count("input_tokens") + count("cache_creation_input_tokens"));
      reply.reread = Math.max(reply.reread, count("cache_read_input_tokens"));
      reply.out = Math.max(reply.out, count("output_tokens"));
      for (const part of Array.isArray(message.content) ? message.content : []) {
        if (part?.type !== "tool_use") continue;
        const input = part.input ?? {};
        reply.calls.push({
          name: String(part.name),
          what: String(input.command ?? input.file_path ?? input.pattern ?? ""),
        });
      }
      replies.set(message.id, reply);
    }

    let step: StepKey = "plan";
    // Until it has made something of its own, any pictures, sound or film it
    // opens are an earlier film's, looked at to plan this one.
    let begun = false;
    for (const [id, reply] of replies) {
      seen.add(id);
      const total = reply.fresh + reply.reread + reply.out;
      if (!total) continue;
      for (const call of reply.calls) {
        const said = stepOf(call);
        begun ||= said === "plan" || said === "build" || said === "frames" || /finish\.sh\s+["'\w]/.test(call.what);
        if (said && begun) {
          step = said;
          break;
        }
      }
      const sum = sums.get(step) ?? { key: step, inTokens: 0, outTokens: 0, turns: 0 };
      sum.inTokens += reply.fresh + reply.reread;
      sum.outTokens += reply.out;
      sum.turns += 1;
      sums.set(step, sum);
      reread += reply.reread;
    }
  }

  const steps = ORDER.flatMap((key) => sums.get(key) ?? []);
  if (!steps.length) return null;
  const add = (key: "inTokens" | "outTokens" | "turns") => steps.reduce((n, s) => n + s[key], 0);
  return { inTokens: add("inTokens"), outTokens: add("outTokens"), turns: add("turns"), reread, steps };
}

/**
 * A film's cost with its steps on it, always adding up.
 *
 * Normally the transcript's total wins: it holds every reply, and films made
 * before skill.ts added up every part of a run recorded only the last part.
 * When it holds *less* than was recorded, an earlier attempt's conversation
 * is gone, and the difference is shown as its own line rather than hidden.
 */
export function withSteps(spent: Spent, got: Tally): Spent {
  const missingIn = Math.max(0, spent.inTokens - got.inTokens);
  const missingOut = Math.max(0, spent.outTokens - got.outTokens);
  const missingTurns = Math.max(0, spent.turns - got.turns);
  const lost = missingIn + missingOut > 0;
  return {
    ...spent,
    inTokens: got.inTokens + missingIn,
    outTokens: got.outTokens + missingOut,
    turns: got.turns + (lost ? missingTurns : 0),
    reread: got.reread,
    steps: lost
      ? [...got.steps, { key: "other", inTokens: missingIn, outTokens: missingOut, turns: missingTurns }]
      : got.steps,
  };
}

/**
 * A film's work folder, from the name its own log gives it.
 *
 * Anything that is not one is nothing, because the name came off the wire.
 */
function filmFolder(work: string): string | null {
  const [data, inside, kind, name, ...rest] = work.split("/");
  if (data !== "data" || inside !== "work" || rest.length) return null;
  if (!/^(cartoon|explainer)$/.test(kind ?? "") || !/^[\w-]+$/.test(name ?? "")) return null;
  return path.join(WORK_DIR, kind, name);
}

/** What a film being made has taken so far. */
export async function spentSoFar(work: string): Promise<Tally | null> {
  const folder = filmFolder(work);
  return folder ? costFrom(folder) : null;
}

/** How many of its frames are drawn. An explainer keeps none to count. */
export async function framesSoFar(work: string): Promise<number> {
  return filmFolder(work) && work.includes("/cartoon/") ? drawnFrames(path.basename(work)) : 0;
}

/** The same count as the log says it, or nothing before the first and after the last. */
export const framesSaid = (drawn: number, all: number): string | undefined =>
  drawn > 0 && drawn < all
    ? `rendering frames: ${drawn} of ${all} done, ${all - drawn} left`
    : undefined;

/** Every conversation held in a film's work folder, helpers' included. */
export async function costFrom(work: string): Promise<Tally | null> {
  const folder = transcriptFolder(work);
  if (!existsSync(folder)) return null;
  const names = (await readdir(folder, { recursive: true })).filter((n) => n.endsWith(".jsonl")).sort();
  return tally(await Promise.all(names.map((n) => readFile(path.join(folder, n), "utf8"))));
}
