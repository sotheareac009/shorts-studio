/**
 * What a short cost in Claude tokens, and what they went on.
 *
 * A short asks Claude for words and nothing else: a script, sometimes an
 * outline first, sometimes the same script again in another language. Those
 * calls are made before there is a video to charge them to, from the page or
 * from a batch, and the script may be edited in between.
 *
 * So the cost is found from the other end. The CLI keeps every conversation,
 * and the one that wrote this video has this video's lines in its answer.
 * That needs nothing carried through the page, and it works for shorts made
 * before any of this existed.
 */

import { readdir, readFile, stat, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import type { Spent, Step, StepKey } from "./allowance.ts";
import { tally, transcriptFolder } from "./cartoonCost.ts";
import { ROOT } from "./config.ts";

/** One question put to Claude about a short. */
export interface Call {
  kind: "outline" | "script" | "retell";
  at: number;
  prompt: string;
  /** Its answer, letters only, for finding a video's lines in. */
  answer: string;
  spent: { inTokens: number; outTokens: number; turns: number; reread: number };
}

/** A video, as far as this needs to know it. */
export interface Written {
  lines: string[];
  created: number;
}

/** Letters, marks and digits only: tidying moves spaces and punctuation. */
const bare = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

/** askJson's second try is the first question with this after it. */
const RETRY = "\n\nYour previous answer was rejected:";
const asked = (call: Call) => call.prompt.split(RETRY)[0];
/** Names the whole script a part belongs to. See inParts in script.ts. */
const wholeOf = (call: Call) => /^The whole video: .*$/m.exec(call.prompt)?.[0];

function kindOf(prompt: string): Call["kind"] | null {
  if (/^Plan a \d+-second vertical video/.test(prompt)) return "outline";
  if (/^Write the script for a \d+-second vertical faceless short/.test(prompt)) return "script";
  if (/^Write part \d+ of \d+ of a .* video script/.test(prompt)) return "script";
  if (/^You are writing the .* narration for a short video that already exists/.test(prompt)) return "retell";
  return null;
}

/** A conversation as a call about a short, or null when it is about something else. */
export function readCall(text: string, at: number): Call | null {
  let prompt = "";
  let answer = "";
  for (const line of text.split("\n")) {
    if (!line.includes('"user"') && !line.includes('"assistant"')) continue;
    let event: { type?: string; isMeta?: boolean; message?: { content?: unknown } };
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const content = event.message?.content;
    const words =
      typeof content === "string"
        ? content
        : (Array.isArray(content) ? content : []).map((p) => (p?.type === "text" ? p.text : "")).join("");
    if (event.type === "user" && !event.isMeta && !prompt && words) {
      prompt = words;
      if (!kindOf(prompt)) return null;
    }
    if (event.type === "assistant") answer += words;
  }
  const kind = kindOf(prompt);
  const got = kind && tally([text]);
  if (!kind || !got) return null;
  const { inTokens, outTokens, turns, reread } = got;
  return { kind, at, prompt, answer: bare(answer), spent: { inTokens, outTokens, turns, reread } };
}

/**
 * The calls that made this video.
 *
 * Taken by how many of its lines each answer holds, most first, and only
 * while they add lines nothing before them had: a script asked for twice
 * shares some lines with its other draft, and the draft that was not used is
 * not this video's cost. Two lines at least, because "follow for more" is in
 * everybody's script.
 */
export function callsFor(video: Written, calls: Call[]): Call[] {
  const before = calls.filter((call) => call.at <= video.created);
  const lines = [...new Set(video.lines.map(bare).filter(Boolean))];
  const holding = before
    .map((call) => ({ call, has: lines.filter((line) => call.answer.includes(line)) }))
    .filter(({ has }) => has.length >= Math.min(2, lines.length))
    .sort((a, b) => b.has.length - a.has.length || b.call.at - a.call.at);

  const found = new Set<Call>();
  const covered = new Set<string>();
  for (const { call, has } of holding) {
    if (has.filter((line) => !covered.has(line)).length < Math.min(2, lines.length)) continue;
    has.forEach((line) => covered.add(line));
    found.add(call);
  }

  for (const call of [...found]) {
    // The other parts of the same script, and the outline they came from.
    const whole = wholeOf(call);
    if (whole) {
      for (const one of before) if (wholeOf(one) === whole) found.add(one);
      const title = bare(whole.replace(/^The whole video: /, "").split(" — ")[0]);
      const first = Math.min(...[...found].filter((one) => wholeOf(one) === whole).map((one) => one.at));
      const outline = before
        .filter((one) => one.kind === "outline" && one.at <= first)
        .sort((a, b) => b.at - a.at)
        .find((one) => title && one.answer.includes(title));
      if (outline) found.add(outline);
    }
  }
  // An answer that was turned down was still paid for.
  for (const call of [...found]) {
    if (!call.prompt.includes(RETRY)) continue;
    const first = before
      .filter((one) => one.at <= call.at && !one.prompt.includes(RETRY) && one.prompt === asked(call))
      .sort((a, b) => b.at - a.at)[0];
    if (first) found.add(first);
  }
  return [...found];
}

const ORDER: StepKey[] = ["outline", "script", "retell"];

export function spentOn(calls: Call[]): Spent | null {
  if (!calls.length) return null;
  const steps = ORDER.flatMap((key): Step[] => {
    const mine = calls.filter((call) => call.kind === key);
    if (!mine.length) return [];
    const add = (what: "inTokens" | "outTokens" | "turns") => mine.reduce((n, c) => n + c.spent[what], 0);
    return [{ key, inTokens: add("inTokens"), outTokens: add("outTokens"), turns: add("turns") }];
  });
  const sum = (what: "inTokens" | "outTokens" | "turns") => steps.reduce((n, s) => n + s[what], 0);
  return {
    inTokens: sum("inTokens"),
    outTokens: sum("outTokens"),
    turns: sum("turns"),
    steps,
    reread: calls.reduce((n, c) => n + c.spent.reread, 0),
  };
}

/** Conversations already read. They do not change once the CLI has exited. */
const known = new Map<string, Call | null>();

async function allCalls(): Promise<Call[]> {
  // askJson runs the CLI from wherever the engine was started.
  const folders = [...new Set([ROOT, process.cwd()])].map(transcriptFolder);
  const calls: Call[] = [];
  for (const folder of folders) {
    const names = await readdir(folder).catch(() => [] as string[]);
    for (const name of names) {
      if (!name.endsWith(".jsonl")) continue;
      const file = path.join(folder, name);
      let call = known.get(file);
      if (call === undefined) {
        try {
          const { mtimeMs } = await stat(file);
          call = readCall(await readFile(file, "utf8"), mtimeMs);
          // One still being written is read again next time.
          if (Date.now() - mtimeMs > 60_000) known.set(file, call);
        } catch {
          continue;
        }
      }
      if (call) calls.push(call);
    }
  }
  return calls;
}

/** What this video cost, or nothing when no record of it is left. */
export async function shortCost(video: Written): Promise<Spent | undefined> {
  return spentOn(callsFor(video, await allCalls())) ?? undefined;
}

interface Item {
  file: string;
  created: number;
  spent?: Spent;
  request?: { script?: { scenes: { text: string }[] } };
}

let filling: Promise<void> | null = null;

/**
 * Put the cost on videos made before it was recorded, and keep it.
 *
 * Kept because the CLI clears old conversations away. One at a time, so two
 * pages asking at once do not write the same file.
 */
export function fillInCosts(folder: string, items: Item[]): Promise<void> {
  return (filling ??= fill(folder, items).finally(() => (filling = null)));
}

async function fill(folder: string, items: Item[]): Promise<void> {
  const missing = items.filter((item) => !item.spent && item.request?.script?.scenes?.length);
  if (!missing.length) return;
  const calls = await allCalls();
  for (const item of missing) {
    const lines = item.request!.script!.scenes.map((scene) => scene.text);
    const spent = spentOn(callsFor({ lines, created: item.created }, calls));
    if (!spent) continue;
    item.spent = spent;
    const file = path.join(folder, item.file.replace(/\.mp4$/, ".json"));
    try {
      const meta = JSON.parse(await readFile(file, "utf8")) as object;
      await writeFile(`${file}.part`, JSON.stringify({ ...meta, spent }, null, 2));
      await rename(`${file}.part`, file);
    } catch {
      /* shown this time, worked out again the next */
    }
  }
}
