/**
 * How much of the Claude plan is used, asked for rather than overheard.
 *
 * allowance.ts reads the five-hour window out of a job's own output, so it is
 * only as fresh as the last job, and it never sees what the same account
 * spends in VS Code or a terminal. `claude -p "/usage"` answers for the whole
 * account. It is a local command: no turn of the model, no tokens.
 *
 * It does cost a few seconds of a whole CLI starting up, so one answer is
 * shared by everybody who asks within a minute of it.
 */

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { lastKnown, remember } from "./allowance.ts";

export interface Limit {
  /** 0 to 100. */
  percent: number;
  /** When it starts again, in ms, when it said. */
  resets: number | null;
}

/** Whose plan it is. */
export interface Account {
  /** What they call themselves, or the email when they have not said. */
  name: string;
  email: string;
  /** "pro", "max"… Empty when it did not say. */
  plan: string;
}

export interface Usage {
  /** `missing`: no Claude Code here. `signedOut`: nobody signed in. `unknown`: it did not say. */
  state: "ok" | "missing" | "signedOut" | "unknown";
  session: Limit | null;
  week: Limit | null;
  account: Account | null;
  /** When this was read, in ms. */
  at: number;
}

const FRESH = 60_000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec 22 at 11:50am", or the time alone, in this machine's own time zone. */
export function resetIn(said: string, now: number): number | null {
  const found = /(?:([a-z]{3})[a-z]*\s+(\d{1,2})(?:,?\s+at|,)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(said);
  if (!found) return null;
  const [, month, day, hour, minute, half] = found;
  const today = new Date(now);
  const hours = (Number(hour) % 12) + (half.toLowerCase() === "pm" ? 12 : 0);
  const when = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hours, Number(minute ?? 0));
  if (month) {
    const nth = MONTHS.indexOf(month.toLowerCase());
    if (nth < 0) return null;
    when.setMonth(nth, Number(day));
    // It says no year. A date months gone is the one still to come.
    if (when.getTime() < now - 180 * 86_400_000) when.setFullYear(when.getFullYear() + 1);
  } else if (when.getTime() < now - 60_000) {
    when.setDate(when.getDate() + 1);
  }
  return when.getTime();
}

export function limitsIn(said: string, now: number): { session: Limit | null; week: Limit | null } {
  const read = (label: RegExp): Limit | null => {
    const line = said.split("\n").find((one) => label.test(one));
    const percent = /(\d+(?:\.\d+)?)%\s*used/i.exec(line ?? "");
    if (!line || !percent) return null;
    return { percent: Number(percent[1]), resets: resetIn(/resets\s+(.*)$/i.exec(line)?.[1] ?? "", now) };
  };
  return { session: read(/^\s*current session\b/i), week: read(/^\s*current week \(all models\)/i) };
}

/** `claude auth status`, and the display name from Claude Code's own settings if it is of the same person. */
export function accountIn(status: string, settings: string): Account | null {
  const read = (text: string): Record<string, unknown> => {
    try {
      return (JSON.parse(text) as Record<string, unknown>) ?? {};
    } catch {
      return {};
    }
  };
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const now = read(status);
  const email = text(now.email);
  if (now.loggedIn !== true || !email) return null;
  const who = (read(settings).oauthAccount ?? {}) as Record<string, unknown>;
  const name = text(who.emailAddress).toLowerCase() === email.toLowerCase() ? text(who.displayName) : "";
  return { name: name || email, email, plan: text(now.subscriptionType) };
}

async function ask(): Promise<Usage> {
  const none = (state: Usage["state"]): Usage => ({ state, session: null, week: null, account: null, at: Date.now() });
  // The plan, never a key left in a shell profile: see llm.ts.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;

  const run = (args: string[]) =>
    new Promise<{ out: string; missing: boolean }>((resolve) => {
      // Somewhere with no project in it, so none is loaded to answer this.
      const child = spawn("claude", args, { stdio: ["ignore", "pipe", "pipe"], cwd: tmpdir(), env });
      const late = setTimeout(() => child.kill("SIGKILL"), 30_000);
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("error", (e) => {
        clearTimeout(late);
        resolve({ out, missing: (e as NodeJS.ErrnoException).code === "ENOENT" });
      });
      child.on("close", () => {
        clearTimeout(late);
        resolve({ out, missing: false });
      });
    });
  const [got, status, settings] = await Promise.all([
    run(["-p", "/usage", "--output-format", "json", "--no-session-persistence"]),
    run(["auth", "status"]),
    readFile(path.join(process.env.CLAUDE_CONFIG_DIR || homedir(), ".claude.json"), "utf8").catch(() => ""),
  ]);
  if (got.missing) return none("missing");

  let said = got.out;
  try {
    said = String((JSON.parse(got.out) as { result?: unknown }).result ?? "");
  } catch {
    /* an older CLI, or a complaint in plain words */
  }
  const limits = limitsIn(said, Date.now());
  const account = accountIn(status.out, settings);
  if (!limits.session)
    return { ...none(/not logged in|log ?in|sign in|authenticat/i.test(said) ? "signedOut" : "unknown"), account };
  if (limits.session.resets) void remember({ used: limits.session.percent / 100, resets: limits.session.resets });
  return { state: "ok", ...limits, account, at: Date.now() };
}

let held: Usage | null = null;
let asking: Promise<Usage> | null = null;

export async function usageNow(): Promise<Usage> {
  const over = held?.session?.resets ? held.session.resets <= Date.now() : false;
  if (held && !over && Date.now() - held.at < FRESH) return held;
  asking ??= ask()
    .then(async (got) => {
      if (got.state === "unknown") {
        // It is there but did not say: what a job last saw is better than nothing.
        const last = await lastKnown();
        if (last) return { state: "ok" as const, session: { percent: Math.round(last.used * 100), resets: last.resets }, week: null, account: got.account, at: last.at };
      }
      return got;
    })
    .then((got) => (held = got))
    .finally(() => (asking = null));
  return asking;
}
