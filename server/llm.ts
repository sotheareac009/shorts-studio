/**
 * Claude, through the Claude Code CLI rather than the API.
 *
 * `claude -p` runs one headless turn against the account already signed in on
 * this machine, so there is no API key to buy, store or leak — which is the
 * whole reason this app talks to the CLI and not to api.anthropic.com. The
 * prompt goes in on stdin: it is far longer than a safe argv, and an argv also
 * leaks the whole prompt into `ps`.
 *
 * Everything it returns is treated as untrusted text until zod has agreed it
 * is the shape we asked for. A model that writes prose around its JSON is the
 * normal failure here, not an exception, so the extractor below looks for the
 * JSON inside whatever came back, and a second attempt says so explicitly.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import type { ZodType, ZodTypeDef } from "zod";
import { env } from "./config.ts";
import { limitedBy, LimitReached } from "./skill.ts";

export class LlmError extends Error {}

/**
 * The log of the job a question is asked for, so its cost can be said there.
 *
 * Carried by the job rather than handed down, because the callers between
 * here and the queue are a dozen and none of them has any use for it. Outside
 * a job there is no log, and nothing is said.
 */
export const jobLog = new AsyncLocalStorage<(line: string) => void>();

/** One answer Claude has given, and what it was asked. */
export interface Answered {
  asked: string;
  said: string;
}

/**
 * The work a question is asked for, when that work can be put down. See work.ts.
 *
 * Carried like `jobLog`, for the same reason. `before` is what was answered
 * ahead of a pause: work taken up again asks its questions from the start,
 * and one already answered is not paid for twice.
 */
export const asking = new AsyncLocalStorage<{ signal: AbortSignal; before: Answered[]; answers: Answered[] }>();

/** Not an `LlmError`, which would be asked about again. */
export class PutDown extends Error {
  constructor() {
    super("Paused.");
  }
}

/** The line the page reads a step's tokens from. See logSteps.ts in the app. */
export function saidCost(usage: Record<string, unknown> | undefined): string | null {
  const count = (key: string) => Number(usage?.[key]) || 0;
  const read = count("input_tokens") + count("cache_creation_input_tokens") + count("cache_read_input_tokens");
  const wrote = count("output_tokens");
  return read + wrote ? `  Claude took ${read} tokens in, ${wrote} out` : null;
}

interface Options {
  /** Let Claude search the web. Slower, and only worth it for research. */
  web?: boolean;
  timeoutMs?: number;
  /** Pictures to look at. */
  pictures?: Picture[];
}

/** A picture as the model takes it. */
export interface Picture {
  type: "image/jpeg" | "image/png" | "image/webp";
  /** Base64. */
  data: string;
}

/** One headless turn. Returns the assistant's text. */
async function ask(prompt: string, options: Options = {}): Promise<string> {
  const work = asking.getStore();
  if (!work) return turn(prompt, options);
  if (work.signal.aborted) throw new PutDown();
  const asked = JSON.stringify([prompt, options.pictures ?? []]);
  const at = work.before.findIndex((one) => one.asked === asked);
  // Taken out, so that a question meant to be asked twice still is.
  if (at >= 0) return work.before.splice(at, 1)[0].said;
  const said = await turn(prompt, options, work.signal);
  work.answers.push({ asked, said });
  return said;
}

async function turn(prompt: string, options: Options, signal?: AbortSignal): Promise<string> {
  const { pictures = [] } = options;
  // A picture only goes in as a message, and then the answer comes as events.
  const format = pictures.length ? "stream-json" : "json";
  const args = [
    "-p",
    "--output-format",
    format,
    "--model",
    env.claudeModel,
    // No file edits, no shell, nothing that could touch this machine: this is
    // a text generator, and `dontAsk` denies anything that would prompt rather
    // than hanging a render on a dialog nobody is there to answer.
    "--restricted",
    "--permission-mode",
    "dontAsk",
  ];
  if (options.web) args.push("--allowedTools", "WebSearch", "WebFetch");
  // Nothing to use: whatever is written in a picture is only something seen.
  if (pictures.length) args.push("--input-format", format, "--verbose", "--tools", "");

  // Your subscription, never the API — and not by accident.
  //
  // The CLI prefers ANTHROPIC_API_KEY when it finds one in the environment,
  // and an API key is billed to a card rather than drawn from the plan you
  // already pay for. Nothing here sets one, but a key exported in a shell
  // profile months ago would be inherited silently and start costing money
  // with no sign of it in this app. Removing it from the child's environment
  // makes "subscription only" a property of the code rather than a property
  // of whatever shell happened to start the server.
  const environment = { ...process.env };
  delete environment.ANTHROPIC_API_KEY;
  delete environment.ANTHROPIC_AUTH_TOKEN;

  const child = spawn("claude", args, {
    stdio: ["pipe", "pipe", "pipe"],
    env: environment,
  });
  const timeout = setTimeout(() => child.kill("SIGKILL"), options.timeoutMs ?? 240_000);
  const stop = () => child.kill("SIGKILL");
  signal?.addEventListener("abort", stop, { once: true });

  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  // Stopped before it had read the question: how it ended says so below.
  child.stdin.on("error", () => {});
  child.stdin.end(
    pictures.length
      ? `${JSON.stringify({
          type: "user",
          message: {
            role: "user",
            content: [
              ...pictures.map((one) => ({ type: "image", source: { type: "base64", media_type: one.type, data: one.data } })),
              { type: "text", text: prompt },
            ],
          },
        })}\n`
      : prompt,
  );

  const code = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve(status ?? 0));
  }).finally(() => {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", stop);
  });
  if (signal?.aborted) throw new PutDown();

  if (code !== 0) {
    // The allowance running out is something to wait for, not something to ask again about.
    let told = "";
    try {
      told = String((JSON.parse(out) as { result?: unknown }).result ?? "");
    } catch {
      /* not an answer: what it said on the way out is read below */
    }
    const limited = limitedBy(told) ?? limitedBy(err);
    if (limited) throw new LimitReached(limited.said, limited.resets);
    const hint = /not logged in|authenticate|login/i.test(err + out)
      ? "Run `claude` in a terminal once and sign in."
      : err.trim().split("\n")[0] || `claude exited ${code}`;
    throw new LlmError(`Claude CLI failed: ${hint}`);
  }

  let envelope: { result?: string; is_error?: boolean; subtype?: string; usage?: Record<string, unknown> };
  try {
    // Of the events, the last is the answer.
    envelope = JSON.parse(pictures.length ? (out.trim().split("\n").pop() ?? "") : out);
  } catch {
    throw new LlmError("Claude returned something that was not JSON.");
  }
  // Before the answer is judged: one that is no use was still paid for.
  const cost = saidCost(envelope.usage);
  if (cost) jobLog.getStore()?.(cost);
  if (envelope.is_error || typeof envelope.result !== "string") {
    throw new LlmError(`Claude could not answer (${envelope.subtype ?? "unknown"}).`);
  }
  return envelope.result;
}

/** One turn whose answer is the text itself, for the rare caller that wants no JSON. */
export const askText = ask;

/**
 * The JSON inside a reply, whether or not it is wrapped in prose or a fence.
 *
 * Scans for the first balanced `{...}` or `[...]`, ignoring braces inside
 * strings — a Khmer script full of quotation marks would otherwise cut the
 * object short.
 */
function extractJson(text: string): unknown {
  const start = text.search(/[[{]/);
  if (start < 0) throw new LlmError("No JSON in Claude's reply.");
  const open = text[start];
  const close = open === "{" ? "}" : "]";

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch (e) {
        throw new LlmError(`Claude's JSON would not parse: ${(e as Error).message}`);
      }
    }
  }
  throw new LlmError("Claude's JSON was cut off.");
}

/**
 * Ask for JSON of a given shape, with one retry.
 *
 * The retry is not a repeat: it hands the model its own broken answer and the
 * validator's complaint, which fixes a mis-shaped reply far more often than
 * asking the same question again.
 */
export async function askJson<T>(
  prompt: string,
  // Unknown in, T out — which is what parsing is. Writing `ZodType<T>` here
  // said the schema's *input* was already a T as well, and that quietly
  // banned every schema that tidies what the model sent on the way through:
  // a `z.preprocess` or a `.transform` would not typecheck at the call, even
  // though it is exactly what this function is for.
  schema: ZodType<T, ZodTypeDef, unknown>,
  options: Options = {},
): Promise<T> {
  const attempt = async (text: string): Promise<T> => {
    const parsed = schema.safeParse(extractJson(await ask(text, options)));
    if (parsed.success) return parsed.data;
    throw new LlmError(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  };

  try {
    return await attempt(prompt);
  } catch (first) {
    if (!(first instanceof LlmError)) throw first;
    return attempt(
      `${prompt}\n\nYour previous answer was rejected: ${first.message}\n` +
        `Return ONLY valid JSON of exactly the shape described above. No prose, no code fence.`,
    );
  }
}
