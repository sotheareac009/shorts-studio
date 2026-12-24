/**
 * Handing a job to Claude Code and watching it work.
 *
 * Two things in this app are made by a skill rather than drawn by the engine:
 * an explainer and a cartoon. Both need the same machinery — a folder of its
 * own, a scrubbed environment, a working ffmpeg, a streamed log and a title
 * read out of the model's own words — and that machinery was learnt the hard
 * way, one failed run at a time. It lives here so there is one copy of it.
 *
 * ── What this is allowed to do ──────────────────────────────────────────
 *
 * This is the only place in the app where the model is given a shell and a
 * place to write. That is a real difference and it is deliberately fenced:
 *
 *  - a fresh folder per job, and that folder is the only one added to the
 *    session;
 *  - the CLI runs with its working directory set to it;
 *  - the API key is stripped from the environment, like everywhere else, so
 *    this is drawn from the subscription and never billed to a card;
 *  - nothing from the page ever reaches a shell: a brief is written to a file
 *    and the model is pointed at it, so a brief cannot be a command.
 */

import { spawn } from "node:child_process";
import path from "node:path";
import { env } from "./config.ts";
import { ffmpegInfo } from "./ffmpeg.ts";
import {
  lastKnown,
  rejectedIn,
  remember,
  shareOf,
  windowIn,
  type Spent,
  type Window,
} from "./allowance.ts";

export type Log = (line: string) => void;

/** What the turn used. Not a bill on a plan, but the tokens are the tokens. */
export interface Used {
  inTokens: number;
  outTokens: number;
  costUsd: number;
  turns: number;
}

export interface SkillRun {
  /** The folder it works in. Created by the caller; the only one it is given. */
  work: string;
  /** What to ask it. Goes in on stdin, never through a shell. */
  prompt: string;
  log?: Log;
  signal?: AbortSignal;
  /**
   * What a tool call means for this kind of job, in three or four words.
   *
   * The heartbeat repeats this while the model is quiet, and the longest
   * quiet stretch is always the one with no tool calls in it — writing the
   * page, writing the world — so the useful thing to name is what comes
   * *after* the last call. Return undefined to leave the label alone.
   */
  doing?: (tool: string, what: string) => string | undefined;
  /**
   * How far something running in the background has got, for the heartbeat.
   *
   * Said instead of the label above: frames are drawn for an hour with
   * nothing said by the model, and "still working" for an hour is no news.
   */
  sofar?: () => Promise<string | undefined>;
  /**
   * Extra environment for the run.
   *
   * For settings the tools in the work folder read for themselves, so a
   * choice made in the window reaches them without the model having to be
   * asked to honour it. A number in the environment cannot be misread, and a
   * model told "mix the music at -16 dB" sometimes helpfully uses its own.
   */
  setting?: Record<string, string>;
  /**
   * The conversation this run belongs to, as a uuid of our choosing.
   *
   * Given rather than read back on purpose. A job that is cut off halfway —
   * by a usage limit, by the machine going to sleep — leaves the whole
   * conversation on disk under this id, and a later run handed the same id
   * with `resume` carries on inside it instead of meeting the folder cold.
   * The alternative is scraping the id out of the stream, which only works
   * if the run lived long enough to print it.
   */
  session?: string;
  /** Carry on `session` rather than start it. The prompt is the next turn. */
  resume?: boolean;
}

/**
 * The run stopped because the account ran out of allowance, not because
 * anything was wrong with the work.
 *
 * Worth telling apart from every other failure: it is the one failure where
 * the right thing to do is wait and carry on, and the only one where
 * everything already drawn is still good.
 */
export interface Limited {
  /** When the allowance comes back, in ms, if the CLI said. */
  resets?: number;
  /** What it actually said, for the log. */
  said: string;
}

/**
 * Did this fall over on the allowance?
 *
 * Only ever asked of a run that failed — the model's own prose is full of
 * words like "limit", and the final message of a *successful* run is in the
 * same field as the error of a failed one.
 */
export function limitedBy(text: string): Limited | null {
  if (!text.trim()) return null;
  const patterns = [
    /usage limit reached/i,
    /you'?ve hit your [^.\n]{0,40}limit/i,
    /(?:5-hour|five-hour|weekly|monthly|session) limit (?:reached|exceeded|hit)/i,
    /(?:rate[ _-]?limit(?:ed)?|quota) (?:exceeded|exhausted|reached)/i,
    /(?:status|code|HTTP)\D{0,12}429\b/i,
    /upgrade to (?:a )?(?:higher|larger) (?:plan|limit)/i,
  ];
  if (!patterns.some((re) => re.test(text))) return null;
  // `Claude AI usage limit reached|1766142000` — seconds, occasionally ms.
  const stamp = /usage limit reached\|(\d{9,13})/i.exec(text);
  const n = stamp ? Number(stamp[1]) : NaN;
  const resets = Number.isFinite(n) ? (String(stamp![1]).length <= 10 ? n * 1000 : n) : undefined;
  const line =
    text
      .split(/[\n\r]+/)
      .map((l) => l.trim())
      .filter(Boolean)
      .find((l) => patterns.some((re) => re.test(l))) ?? text.trim();
  return { resets, said: line.slice(0, 200) };
}

/**
 * A job that stopped because the allowance ran out, as something a caller can
 * catch rather than a string it has to recognise.
 *
 * It exists because of what the callers do with it. A list of cartoons that
 * meets the limit on its third film must stop the list rather than report
 * seven failures; the watcher that picks films back up has to know whether to
 * wait for the allowance or to leave the film alone. Both of those decisions
 * were being made by matching words in an error message, which is a decision
 * made on prose that the next release of the CLI is free to reword.
 */
export class LimitReached extends Error {
  /** When the allowance comes back, in ms, if anything said. */
  readonly resets?: number;
  constructor(message: string, resets?: number) {
    super(message);
    this.name = "LimitReached";
    this.resets = resets;
  }
}

/**
 * Was this failure the allowance, whoever threw it?
 *
 * Our own stages throw `LimitReached` and say so plainly. Everything else —
 * the script writer, a tool deeper down — throws whatever it throws, so the
 * message is still read as a fallback. Returning the `Limited` rather than a
 * boolean keeps the reset time, which is the whole reason for waiting.
 */
export function fromTheLimit(e: unknown): Limited | null {
  if (e instanceof LimitReached) return { resets: e.resets, said: e.message.slice(0, 200) };
  return limitedBy(String((e as { message?: unknown })?.message ?? ""));
}

/**
 * The last reading of the allowance anything on this engine saw.
 *
 * This file is the only place that ever learns it: the figure arrives inside
 * a run, so the engine cannot ask "how much is left" without spending some. A
 * reading from the end of the last job is far better than nothing when
 * deciding whether to start two hours of drawing, and allowance.ts keeps it
 * on disk so an engine restart does not lose it.
 */
export const allowanceNow = lastKnown;

export interface SkillDone {
  /** The CLI's exit status. */
  code: number;
  /** Whatever followed `DONE` in its last message, trimmed; "" if it never said it. */
  announced: string;
  /** Everything it printed, for diagnosing a run that made no file. */
  said: string;
  /** Everything on stderr. */
  trouble: string;
  used: Used | null;
  /**
   * What the run cost against the five-hour allowance, measured.
   *
   * The tokens were always available; the share of a window was not, and the
   * share is the number anybody actually wants. See allowance.ts for why it
   * is read off the CLI rather than converted from the tokens.
   */
  spent: Spent | null;
  /** How long it took, as "12m 04s". */
  since: string;
  /** Set when it stopped on the allowance rather than on the work. */
  limited: Limited | null;
}

export async function runSkill({ work, prompt, log = () => {}, signal, doing: label, sofar, setting, session, resume }: SkillRun): Promise<SkillDone> {
  // The subscription, never a card — the same rule as the script writer.
  const environment = { ...process.env, ...(setting ?? {}) };
  delete environment.ANTHROPIC_API_KEY;
  delete environment.ANTHROPIC_AUTH_TOKEN;

  // A working ffmpeg, first on the path.
  //
  // A skill's renderer calls plain `ffmpeg`, and on this machine that is
  // Homebrew's 9.0.1, which will not start at all: it is linked against
  // libx265.216.dylib and the installed x265 is 4.3, which does not have it.
  // A real run was spent on the model noticing that and finding a workaround
  // by itself, which is luck rather than engineering — so the one this engine
  // already uses for everything else is put in front of it.
  const { bin } = await ffmpegInfo();
  const ffmpegDir = path.dirname(bin);
  if (ffmpegDir && ffmpegDir !== ".") {
    environment.PATH = `${ffmpegDir}:${environment.PATH ?? ""}`;
  }

  /*
   * The conversation to run in.
   *
   * `--session-id` on a fresh run and `--resume` on a continued one, so an
   * hour of drawing that was cut off by a usage limit is picked up inside
   * the conversation that did the drawing rather than from a cold folder.
   * Without an id the CLI invents one and a continuation would have nothing
   * to point at.
   */
  const conversation = session ? [resume ? "--resume" : "--session-id", session] : [];

  const child = spawn(
    "claude",
    [
      "-p",
      ...conversation,
      // Streamed, not buffered.
      //
      // The default prints one block when the turn ends, which for a job that
      // runs for forty minutes means a blank log for forty minutes — and a
      // blank log is indistinguishable from a hang. Each event is turned into
      // one line below, so the page can show what it is doing now.
      "--output-format",
      "stream-json",
      "--verbose",
      "--model",
      env.claudeModel,
      // It has to write a page and run a renderer, which nothing else in this
      // app is allowed to do. The folder below is the only one it is given.
      "--add-dir",
      work,
      "--permission-mode",
      "acceptEdits",
      "--allowedTools",
      "Read,Write,Edit,Glob,Grep,Bash,WebFetch,Skill",
    ],
    { cwd: work, env: environment, stdio: ["pipe", "pipe", "pipe"] },
  );

  let said = "";
  let trouble = "";
  /*
   * The title, taken from the model's words rather than from the raw stream.
   *
   * It used to be found by running /DONE[:\s-]*(.+)/i over everything the CLI
   * had printed — which is a sequence of JSON events, not prose. The first
   * "done" in that blob won, and on one run that was the word inside the
   * skill's own text ("the working done on them is real"), so the library
   * showed a video called "on them is real. If you are unsure of a step…".
   * Reading it from the text blocks, and keeping the last one, gets the line
   * the model actually meant as its answer.
   */
  let announced = "";
  /*
   * A box rather than a variable.
   *
   * Every assignment to this happens inside the stream handler, and the
   * compiler does not follow assignments made in a callback: it decides the
   * variable is still null at the end of the function and narrows the check
   * below to nothing at all. A property on an object is not narrowed that way.
   */
  const spent: { used: Used | null } = { used: null };
  /*
   * The allowance at the first reading of this run, and at the last.
   *
   * The first one arrives after the first API response rather than before it,
   * so this is the window across the run and not quite from a standing start.
   * On an hour of drawing the difference is one small turn; on anything
   * shorter the number is not worth much anyway.
   */
  const seen: { first: Window | null; last: Window | null } = { first: null, last: null };
  /**
   * The event that said the allowance is spent, if one did.
   *
   * Structured and exact, so it is believed over any sentence in the output.
   */
  let refused: Limited | null = null;
  /*
   * How the turn ended, in the CLI's own words — kept only when it ended
   * badly.
   *
   * The same field carries the model's closing message on a run that worked
   * and the reason on a run that did not, so reading it either way would
   * hand a film called "the rate limit of the river" to the limit detector.
   */
  const ending: { failed: boolean; text: string } = { failed: false, text: "" };
  const stop = () => child.kill("SIGKILL");
  signal?.addEventListener("abort", stop, { once: true });

  /*
   * A line every half minute, even when nothing is happening.
   *
   * The longest step by far is the one that produces no tool calls: writing
   * the page. On a real run the log went quiet from 15:27 to 15:34 — seven
   * minutes of silence in the middle of a job that was working perfectly —
   * and silence is indistinguishable from a hang. So the log says what it is
   * waiting for and how long it has been waiting.
   */
  const startedAt = Date.now();
  let lastAt = Date.now();
  let doing = "starting up";
  const since = () => {
    const s = Math.round((Date.now() - startedAt) / 1000);
    return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  };
  const heartbeat = setInterval(() => {
    if (Date.now() - lastAt < 28_000) return;
    lastAt = Date.now();
    void (async () => {
      const got = await sofar?.().catch(() => undefined);
      log(`  …still ${got ?? doing} — ${since()}`);
    })();
  }, 10_000);

  let buffer = "";
  const heard = (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      said += line + "\n";
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      // The CLI's last event carries what the turn used. It is the only
      // honest number available here, so it goes in the log: on a plan you
      // are not billed this, you spend quota — but the tokens are the tokens,
      // and a person deciding whether to make a second draft deserves to know
      // what the first one took.
      /*
       * The allowance, straight from the CLI.
       *
       * It emits one of these whenever the window moves, so reading the first
       * and the last is a measurement of this job's share rather than a
       * conversion from tokens — which cannot be done, because the
       * denominator is not published and is not a token count.
       */
      if (event.type === "rate_limit_event") {
        const window = windowIn(event);
        if (window) {
          seen.first ??= window;
          seen.last = window;
          void remember(window);
        }
        // The one that matters: not "here is the window" but "the window is
        // shut". It names the time it reopens, which is what the engine waits
        // for; see cartoonWatch.ts.
        refused ??= rejectedIn(event);
      }

      if (event.type === "result") {
        const subtype = String(event.subtype ?? "");
        ending.failed = event.is_error === true || (subtype !== "" && subtype !== "success");
        const why = event.result ?? event.error;
        ending.text = typeof why === "string" ? why : JSON.stringify(why ?? "");
        const used = event.usage as Record<string, number> | undefined;
        const cost = event.total_cost_usd as number | undefined;
        const turns = event.num_turns as number | undefined;
        if (used || cost !== undefined) {
          /*
           * Added to, not replaced.
           *
           * A run that leaves something going in the background and is woken
           * by it prints one of these each time it stops, and `usage` covers
           * only the stretch since the last. Keeping the last one recorded a
           * film of 14.8M tokens as 933k. The cost is a running total, so
           * that one is replaced.
           */
          const before = spent.used;
          spent.used = {
            inTokens:
              (before?.inTokens ?? 0) +
              (used?.input_tokens ?? 0) +
              (used?.cache_creation_input_tokens ?? 0) +
              (used?.cache_read_input_tokens ?? 0),
            outTokens: (before?.outTokens ?? 0) + (used?.output_tokens ?? 0),
            costUsd: cost ?? before?.costUsd ?? 0,
            turns: (before?.turns ?? 0) + (turns ?? 0),
          };
        }
      }

      const message = event.message as { content?: unknown[] } | undefined;
      for (const part of message?.content ?? []) {
        const piece = part as { type?: string; text?: string; name?: string; input?: Record<string, unknown> };
        if (piece.type === "text" && piece.text?.trim()) {
          // An em dash is what it actually writes, and the title comes back
          // wrapped in markdown bold more often than not.
          const done = /^\s*DONE\b[:\s\u2014\u2013-]*(.+?)\s*$/m.exec(piece.text);
          if (done) {
            const clean = done[1].replace(/\*\*/g, "").replace(/["`]/g, "").trim();
            if (clean) announced = clean.slice(0, 80);
          }
          const first = piece.text.trim().split("\n").find((l) => l.trim());
          if (first) {
            lastAt = Date.now();
            log(`  ${first.slice(0, 150)}`);
          }
        }
        if (piece.type === "tool_use") {
          const input = piece.input ?? {};
          const what =
            (input.command as string) ??
            (input.file_path as string) ??
            (input.pattern as string) ??
            "";
          lastAt = Date.now();
          const name = String(piece.name);
          doing = label?.(name, String(what)) ?? "working";
          log(`  ${name}${what ? `: ${String(what).replace(/\s+/g, " ").slice(0, 120)}` : ""}`);
        }
      }
    }
  };

  child.stdout.on("data", (d) => heard(String(d)));
  child.stderr.on("data", (d) => (trouble += d));
  child.stdin.end(prompt);

  const code = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve(status ?? 0));
  }).finally(() => {
    clearInterval(heartbeat);
    signal?.removeEventListener("abort", stop);
  });

  log(`The skill finished after ${since()}`);
  const used = spent.used;

  /*
   * What it cost, in the two currencies that matter.
   *
   * Tokens, which the CLI counts, and the share of the five-hour window,
   * which it reports directly — see allowance.ts for why that share is read
   * off the CLI rather than worked out from the tokens.
   */
  const measured: Spent | null = used
    ? {
        inTokens: used.inTokens,
        outTokens: used.outTokens,
        turns: used.turns,
        ...shareOf(seen.first, seen.last),
        used: seen.last?.used,
        resets: seen.last?.resets,
      }
    : null;

  if (used) {
    log(
      `  it used ${(used.inTokens / 1000).toFixed(0)}k in / ` +
        `${(used.outTokens / 1000).toFixed(1)}k out over ${used.turns} turns` +
        (used.costUsd ? ` — about $${used.costUsd.toFixed(2)} at list prices` : ""),
    );
  }
  if (measured?.percent !== undefined) {
    log(
      `  that is about ${measured.percent.toFixed(1)}% of a five-hour window ` +
        `(anything else running on this machine at the time is inside that figure)`,
    );
  }
  if (seen.last) {
    const back = new Date(seen.last.resets).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    log(`  the allowance now reads ${Math.round(seen.last.used * 100)}% used, back at ${back}`);
  }

  /*
   * Did it run out of allowance?
   *
   * Two sources, in order of how much they can be trusted. First the CLI's
   * own `rate_limit_event` with `status: "rejected"` — structured, exact
   * about when the window reopens, and unaffected by anybody rewording an
   * error. Then, only if there was no such event, the words: stderr always
   * counts, because a CLI that dies before it can emit an event says so only
   * there, and the result text counts only when the result says it failed.
   */
  const limited =
    refused ?? limitedBy([trouble, ending.failed || code !== 0 ? ending.text : ""].join("\n"));
  if (limited) {
    log(`  it stopped on the usage limit, not on the work: ${limited.said}`);
  }

  return { code, announced, said, trouble, used, spent: measured, since: since(), limited };
}
