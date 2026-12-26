/**
 * 2D animations: flat cut-out people in painted places, drawn from a plan.
 *
 * Everything around the drawing is a cartoon's: the script and its formulas,
 * a voice for each person, the captions, the list of ideas, pausing, the
 * library. See cartoon.ts, which calls this where a cartoon would hand its
 * folder to the skill. What is different is what happens there:
 *
 *  1. Claude plans the scenes from the measured voice (cutoutPlan.ts). It is
 *     the only thing here that spends tokens, and it is one short question.
 *  2. kit/cutout draws every frame of that plan, at a hundred a second or so.
 *  3. The music and effects come out of the same plan.
 *
 * So another language or the other shape is not cut from the frames of the
 * first: it is drawn again, to its own voice, with its own words on the signs.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Spent } from "./allowance.ts";
import type { CaptionPosition } from "./captions.ts";
import { framesSaid } from "./cartoonCost.ts";
import type { Shape } from "./cartoonShape.ts";
import { SIZE } from "./cartoonShape.ts";
import { planStand, type Promo } from "./cartoonPromo.ts";
import type { Spoken, Timed } from "./cartoonVoice.ts";
import { CARTOON_KIT, CUTOUT_KIT } from "./config.ts";
import { drawer, FILM } from "./cutoutLook.ts";
import { breakable, Checked, checkPrompt, corrected, partsOf, wordsOf, writePlan, type Person, type Plan } from "./cutoutPlan.ts";
import { readJson, writeJson } from "./dub.ts";
import { askJson, jobLog } from "./llm.ts";
import { LimitReached, type Log } from "./skill.ts";

/** Ten minutes: it is drawn faster than it is spoken, so the voice is what sets the end. */
export const LONGEST_CUTOUT = 600;

export const planFile = (work: string) => path.join(work, "work", "plan.json");
const partFile = (work: string) => path.join(work, "work", "plan.part.json");
export const canRedraw = (work: string) => existsSync(planFile(work)) && existsSync(path.join(work, "work", "phrases.json"));

export interface Run {
  signal?: AbortSignal;
  env?: Record<string, string>;
  line?: (text: string) => void;
}
export function run(cmd: string, args: string[], cwd: string, what: string, { signal, env, line }: Run = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Cancelled."));
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    // Asked, not killed: the drawer stops its helpers on the way out.
    const stop = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", stop, { once: true });
    let tail = "";
    let rest = "";
    child.stderr.on("data", (d: Buffer) => (tail = (tail + d.toString()).slice(-2000)));
    child.stdout.on("data", (d: Buffer) => {
      const got = (rest + d.toString()).split("\n");
      rest = got.pop() ?? "";
      for (const one of got) if (one.trim()) line?.(one);
    });
    const over = () => signal?.removeEventListener("abort", stop);
    child.on("error", (e) => (over(), reject(new Error(`${what}: ${e.message}`))));
    child.on("close", (code) => {
      over();
      if (signal?.aborted) reject(new Error("Cancelled."));
      else if (code === 0) resolve();
      else reject(new Error(`${what} failed: ${tail.trim().split("\n").slice(-3).join(" ").slice(0, 300)}`));
    });
  });
}

export interface Drawing {
  plan: string;
  /** Where `work/phrases.json` is, and what the frames are drawn next to. */
  timing: string;
  into: string;
  shape: Shape;
  captions: "off" | CaptionPosition;
  voice?: string;
  /** The words of the signs in another language. */
  words?: string;
  log: Log;
  signal?: AbortSignal;
}

const countIn = async (dir: string) => (await readdir(dir).catch(() => [] as string[])).filter((n) => /^f\d+\.jpg$/.test(n)).length;

/** Every frame, a few at a time. Those already there are left alone, so it is also how a stopped film carries on. */
export async function drawFrames({ plan, timing, into, shape, captions, voice, words, log, signal }: Drawing): Promise<number> {
  const python = await drawer(log);
  const total = (await readJson<{ frames: number }>(timing))?.frames ?? 0;
  if (!total) throw new Error("The measured timings are gone, so there is nothing to draw to.");
  const { w, h } = SIZE[shape];
  log(`Drawing it at ${w}x${h}: ${total} frames.`);
  let said = 0;
  await run(
    python,
    [FILM, "frames", "--plan", plan, "--timing", timing, "--out", into, "--shape", shape, "--captions", captions,
      ...(voice && existsSync(voice) ? ["--voice", voice] : []), ...(words ? ["--words", words] : [])],
    CUTOUT_KIT, "The drawing",
    {
      signal,
      line: (text) => {
        const n = Number(/^drawn (\d+)/.exec(text)?.[1]);
        const now = n ? framesSaid(n, total) : undefined;
        if (!now || Date.now() - said < 3000) return;
        said = Date.now();
        log(`  …still ${now}${shape === "wide" ? " (16:9)" : ""}`);
      },
    },
  );
  const drawn = await countIn(into);
  if (drawn < total) throw new Error(`Only ${drawn} of ${total} frames were drawn. Ask again to draw the rest.`);
  return total;
}

/** The music and the effects of a plan, mixed under a voice: `mix.wav` in the same folder. */
export async function makeSound(ask: { plan: string; timing: string; voice: string; into: string; python: string; setting: Record<string, string>; log: Log; signal?: AbortSignal }): Promise<void> {
  const { plan, timing, voice, into, python, setting, log, signal } = ask;
  const how = { signal, env: setting, line: (text: string) => log(`  ${text.trim()}`) };
  log("Making the music and the effects…");
  await run(python, [path.join(CUTOUT_KIT, "sound.py"), "--plan", plan, "--timing", timing, "--out", into], into, "The music", how);
  await run(python, [path.join(CARTOON_KIT, "audio", "mix.py"), voice, path.join(into, "music.wav"), path.join(into, "sfx.wav"), "-o", path.join(into, "mix.wav")], into, "The mix", how);
}

/** What the questions asked while `work` runs cost, read off the lines that say so. */
async function counted<T>(work: () => Promise<T>): Promise<{ got?: T; failed?: unknown; spent?: Spent }> {
  const outer = jobLog.getStore();
  const step = { inTokens: 0, outTokens: 0, turns: 0 };
  const got = await jobLog
    .run((line) => {
      const took = /Claude took (\d+) tokens in, (\d+) out/.exec(line);
      if (took) {
        step.inTokens += +took[1];
        step.outTokens += +took[2];
        step.turns += 1;
      }
      outer?.(line);
    }, async () => ({ got: await work() }))
    .catch((failed: unknown) => ({ failed }));
  return { ...got, ...(step.turns ? { spent: { ...step, steps: [{ key: "plan" as const, ...step }] } } : {}) };
}

export interface Film {
  work: string;
  title: string;
  language: string;
  said: Spoken;
  people: Person[];
  /** A story with no standing people, which makes up its own. */
  free: boolean;
  shape: Shape;
  captions: "off" | CaptionPosition;
  setting: Record<string, string>;
  python: string;
  /** What the film promotes, for the banner in it. */
  promo?: Promo;
  log: Log;
  signal?: AbortSignal;
  /** Told what the planning cost as soon as it is known, so a stop after it does not lose the count. */
  paid: (spent: Spent) => Promise<void>;
}

/** Looked at, corrected, and looked at once more if anything was. After that it is as good as it gets. */
const LOOKS = 2;

/**
 * A plan looked over before it is drawn: small stills of every shot, held against the lines by Claude, which writes
 * again the shots that say something else. A long film goes in the parts it was planned in, two at a time.
 *
 * Each part is kept as it is done, so a film that was stopped does not pay for it twice. A check that fails is only
 * a check that was not made; the film goes on. The limit is different: the film waits for it like everywhere else.
 */
export async function lookOver(film: Pick<Film, "work" | "title" | "language" | "said" | "people" | "shape" | "captions" | "log" | "signal">): Promise<void> {
  const { work, title, language, said, people, shape, captions, log, signal } = film;
  const file = planFile(work);
  const timing = path.join(work, "work", "phrases.json");
  const lines = said.phrases;
  let plan = (await readJson<Plan>(file))!;
  const parts = partsOf(lines.length);
  const todo = parts.map((part, i) => ({ part, i })).filter(({ i }) => !plan.checked?.includes(i));
  if (!todo.length) return;
  const python = await drawer(log);
  const keys = new Set(Object.keys(plan.cast));
  const names = Object.fromEntries([...keys].map((key) => [key, people.find((one) => one.key === key)?.name ?? "somebody the film made up"]));
  log("Checking every scene against the story before it is drawn…");
  let fixed = 0;
  // Two parts are looked at together, and there is one file.
  let writing = Promise.resolve();
  const keep = () => (writing = writing.then(() => writeJson(file, plan)));

  const look = async ({ part: [from, to], i }: (typeof todo)[number]) => {
    for (let round = 0; round < LOOKS; round++) {
      const shots = plan.shots.filter((one) => one.from >= from && one.from <= to);
      if (!shots.length) break;
      const dir = path.join(work, "check", String(i));
      await rm(dir, { recursive: true, force: true });
      await run(python, [FILM, "sheets", "--plan", file, "--timing", timing, "--out", dir, "--shape", shape, "--captions", captions, "--at", `${from},${to}`], CUTOUT_KIT, "The test pictures", { signal });
      const pictures = await Promise.all((await readdir(dir)).sort().map(async (one) => ({ type: "image/jpeg" as const, data: (await readFile(path.join(dir, one))).toString("base64") })));
      const got = await askJson(checkPrompt({ title, language, lines, from, to, names, shots, again: round > 0, promo: plan.promo }), Checked, { timeoutMs: 8 * 60_000, pictures });
      if (signal?.aborted) throw new Error("Cancelled.");
      const fixes = got.shots.filter((one) => shots.some((s) => s.from === one.from));
      if (!fixes.length) break;
      const now = corrected(shots, fixes, from, to, keys, lines);
      plan = { ...plan, shots: plan.shots.flatMap((one) => (one === shots[0] ? now : shots.includes(one) ? [] : [one])) };
      await keep();
      fixed += fixes.length;
      for (const one of got.problems) log(`  line ${one.from + 1}: ${one.what}`);
    }
    plan = { ...plan, checked: [...(plan.checked ?? []), i] };
    await keep();
  };
  const failures: unknown[] = [];
  const worker = async () => {
    for (let next = todo.shift(); next && !signal?.aborted; next = todo.shift())
      await look(next).catch((e: unknown) => failures.push(e));
  };
  await Promise.all([worker(), worker()]);
  await rm(path.join(work, "check"), { recursive: true, force: true });
  if (signal?.aborted) throw new Error("Cancelled.");
  const limit = failures.find((e) => e instanceof LimitReached);
  if (limit) throw limit;
  for (const e of failures) log(`  some scenes could not be checked and are drawn as planned: ${(e as Error).message}`);
  log(fixed ? `  ${fixed} ${fixed === 1 ? "scene" : "scenes"} corrected.` : failures.length ? "  the rest fits the story." : "  every scene fits the story.");
}

/** Plan, draw and score one film in its folder. What is there already is used. The encode is left in `out/`. */
export async function animateCutout(film: Film): Promise<void> {
  const { work, title, language, said, people, free, shape, captions, setting, python, log, signal, paid, promo } = film;
  const plan = planFile(work);
  const timing = path.join(work, "work", "phrases.json");
  await drawer(log);
  if (!existsSync(plan)) {
    log(`Planning the scenes for ${said.phrases.length} lines…`);
    const { got, failed, spent } = await counted(async () => {
      const stand = promo && (await planStand(path.dirname(plan), promo, said.phrases.map((one) => one.text)));
      const begun = (await readJson<Plan & { planned: number }>(partFile(work))) ?? undefined;
      const made = await writePlan({ promo: stand, title, language, lines: said.phrases, people, free, log, signal, begun, keep: (part) => writeJson(partFile(work), part) });
      return stand ? { ...made, promo: stand } : made;
    });
    if (spent) await paid(spent);
    if (!got) throw failed;
    await writeJson(plan, got);
    await rm(partFile(work), { force: true });
    log(`  ${got.shots.length} scenes, ${Object.keys(got.cast).length} people.`);
  } else {
    log("The scenes are planned already.");
  }
  // Frames drawn already belong to the plan as it is.
  if (!(await countIn(path.join(work, "frames")))) {
    const looked = await counted(() => lookOver(film));
    if (looked.spent) await paid(looked.spent);
    if ("failed" in looked) throw looked.failed;
  }
  await drawFrames({ plan, timing, into: path.join(work, "frames"), shape, captions, voice: said.file, log, signal });
  await makeSound({ plan, timing, voice: said.file, into: work, python, setting, log, signal });
  log("Encoding…");
  await run("bash", [path.join(CARTOON_KIT, "tools", "finish.sh"), title, "frames", "mix.wav"], work, "The encode", {
    signal, env: setting, line: (text) => log(`  ${text.trim()}`),
  });
}

/** The frames are the biggest thing a film leaves behind and take a minute to draw again, so they go when it is made. */
export const tidyUp = async (work: string): Promise<void> => {
  for (const one of ["frames", "music.wav", "sfx.wav", "hits.wav", "mix.wav"]) await rm(path.join(work, one), { recursive: true, force: true });
};

const Told = z.object({ words: z.array(z.string()) });

/** The signs of a plan in another language, kept as a list of "this is that". */
export async function translateSigns(work: string, into: string, from: string, to: string, lines: Timed[], log: Log): Promise<string | undefined> {
  const words = wordsOf((await readJson<Plan>(planFile(work)))!);
  if (!words.length) return undefined;
  log(`Translating ${words.length} signs into ${to}…`);
  const plain = words.map((one) => one.replace(/\u200b/g, ""));
  const got = await askJson(
    [
      `These are the signs, name cards and thought bubbles on the screen of an animation. Say each one in ${to} instead of ${from}, as short as it is now or shorter: the same joke, the way a person in that language would write it on a sign.`,
      ``,
      `What is said while they are up, for the names and the tone:`,
      ...lines.map((one) => `- ${one.text}`),
      ``,
      `The signs:`,
      ...plain.map((one, i) => `${i + 1}. ${one}`),
      ``,
      `Answer as JSON: {"words": ["…"]}, exactly ${plain.length} of them, in the same order.`,
    ].join("\n"),
    Told.refine((one) => one.words.length === plain.length, { message: `there must be exactly ${plain.length} of them` }),
    { timeoutMs: 4 * 60_000 },
  );
  const file = path.join(into, "work", "words.json");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(Object.fromEntries(words.map((one, i) => [one, breakable(got.words[i].trim())])), null, 1));
  return file;
}

