/**
 * What a finished film's narration actually sounds like, in numbers.
 *
 * "The voice sounds inconsistent" is not something anyone can act on, and
 * three attempts at fixing the explainer's narration were each argued from
 * one person's ear. This measures the two things that turn out to matter and
 * compares them against a real voiceover that sounds right.
 *
 *   tsx server/explainer/measure.ts data/explainers/<id>.mp4
 *
 * The reference numbers below came from a three-minute Khmer voiceover the
 * app's owner picked out as the thing to sound like. The surprise in them,
 * and the reason this file exists, is which number mattered:
 *
 *                       reference     a film of ours
 *   pause, median         0.40s           0.47s      ← near enough
 *   pause, spread (sd)    0.11s           0.55s      ← the whole difference
 *   longest pause         0.76s           1.89s
 *   pauses over 0.7s      1 in 67        13 in 29
 *   talking               86% of it       70% of it
 *   loudness range        2.4 LU          3.4 LU
 *
 * The median was fine. Every pause being a *different* length is what a
 * listener hears as unsteady — so the rule the narration is written to now
 * asks for one gap length and the same one every time, and this is how to
 * tell whether it got one.
 *
 * One thing the reference does **not** set a target for: speed. Transcribed,
 * it turns out to be English, read at 19.4 characters a second where this
 * app's own English voice reads at about 14 and its Khmer at about 15. Those
 * numbers are not comparable — they are different voices and, for Khmer, a
 * different script with a different number of characters per sound. Writing
 * lines to someone else's rate would only force takes to be played fast to
 * fit, which is the one thing a listener catches immediately.
 *
 * What the reference does say about speed is how *steady* it is: 2.1
 * characters a second of variation across 43 phrases. A film of ours was
 * once measured running 10.0 to 17.9. That gap is worth closing, and it is
 * closed in the voice, by rolling a take again when it comes back off the
 * pace — not by writing to a stranger's rate. See ROLLS in voice.ts.
 */

import { spawn } from "node:child_process";
import path from "node:path";
import { ffmpegInfo } from "../ffmpeg.ts";

/** How the reference reads. A film of ours should land inside these. */
export const SOUNDS_RIGHT = {
  /** Seconds. Not the number that matters, but it should not drift far. */
  pauseMedian: { least: 0.3, most: 0.6 },
  /** Seconds of standard deviation. This is the one. */
  pauseSpread: { least: 0, most: 0.22 },
  /** Seconds. One long pause is a question gap; a dozen is dead air. */
  longest: { least: 0, most: 1.1 },
  /** Share of the film with a voice on it. */
  talking: { least: 0.78, most: 0.95 },
} as const;

export interface Reading {
  length: number;
  talking: number;
  runs: number[];
  pauses: number[];
}

/** Where the quiet is, from ffmpeg's own ears. */
export async function listen(file: string, quiet = -32, hold = 0.18): Promise<Reading> {
  const { bin } = await ffmpegInfo();
  const said = await new Promise<string>((done, fail) => {
    const run = spawn(bin, [
      "-nostats", "-v", "info", "-i", file,
      "-af", `silencedetect=noise=${quiet}dB:d=${hold}`,
      "-f", "null", "-",
    ]);
    let heard = "";
    run.stderr.on("data", (chunk) => (heard += String(chunk)));
    run.on("error", fail);
    run.on("close", () => done(heard));
  });

  const length = Number(/Duration: (\d+):(\d+):([\d.]+)/.exec(said)?.slice(1).reduce(
    (total, part, i) => total + Number(part) * [3600, 60, 1][i], 0) ?? 0);

  const gaps: [number, number][] = [];
  let opened: number | undefined;
  for (const line of said.split("\n")) {
    const from = /silence_start: (-?[\d.]+)/.exec(line);
    const to = /silence_end: ([\d.]+)/.exec(line);
    if (from) opened = Math.max(0, Number(from[1]));
    else if (to && opened !== undefined) {
      gaps.push([opened, Number(to[1])]);
      opened = undefined;
    }
  }

  const runs: number[] = [];
  let at = 0;
  for (const [from, to] of gaps) {
    if (from > at) runs.push(from - at);
    at = to;
  }
  if (length > at) runs.push(length - at);

  return {
    length,
    talking: runs.reduce((all, one) => all + one, 0),
    runs,
    pauses: gaps.map(([from, to]) => to - from),
  };
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

const spread = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const mean = xs.reduce((all, one) => all + one, 0) / xs.length;
  return Math.sqrt(xs.reduce((all, one) => all + (one - mean) ** 2, 0) / xs.length);
};

export interface Verdict {
  what: string;
  got: number;
  least: number;
  most: number;
  ok: boolean;
  shown: string;
}

/** Each number against the band it should be in. */
export function judge(heard: Reading): Verdict[] {
  const { pauses, talking, length } = heard;
  const longest = pauses.length ? Math.max(...pauses) : 0;
  const rows: [string, number, { least: number; most: number }, string][] = [
    ["pause, median", median(pauses), SOUNDS_RIGHT.pauseMedian, "s"],
    ["pause, spread", spread(pauses), SOUNDS_RIGHT.pauseSpread, "s"],
    ["longest pause", longest, SOUNDS_RIGHT.longest, "s"],
    ["talking", length ? talking / length : 0, SOUNDS_RIGHT.talking, "×"],
  ];
  return rows.map(([what, got, band, unit]) => ({
    what,
    got,
    least: band.least,
    most: band.most,
    ok: got >= band.least && got <= band.most,
    shown: unit === "×" ? `${(got * 100).toFixed(0)}%` : `${got.toFixed(2)}s`,
  }));
}

async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: tsx server/explainer/measure.ts <film.mp4>");
    process.exit(2);
  }
  const heard = await listen(file);
  const long = heard.pauses.filter((one) => one > 0.7).length;
  console.log(`\n${path.basename(file)}  —  ${heard.length.toFixed(1)}s`);
  console.log(
    `${heard.runs.length} runs of speech, ${heard.pauses.length} pauses, ` +
      `${long} of them over 0.7s\n`,
  );
  let wrong = 0;
  for (const row of judge(heard)) {
    const band =
      row.what === "talking"
        ? `${(row.least * 100).toFixed(0)}–${(row.most * 100).toFixed(0)}%`
        : `${row.least.toFixed(2)}–${row.most.toFixed(2)}s`;
    console.log(`  ${row.ok ? "ok  " : "OFF "} ${row.what.padEnd(14)} ${row.shown.padStart(7)}   (${band})`);
    if (!row.ok) wrong += 1;
  }
  console.log(
    wrong
      ? `\n${wrong} of 4 outside the band the reference sets.\n`
      : `\nIt reads like the reference.\n`,
  );
  process.exit(wrong ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
