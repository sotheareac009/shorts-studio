/**
 * The same cartoon in another language, cut from the frames already drawn.
 *
 * Drawing is what a cartoon costs. Every frame is rasterised on the
 * processor at 1080x1920 — seconds each, an hour or more for a short — while
 * speaking a line takes about as long as saying it. So a second language
 * re-speaks the story and re-uses the picture, and costs minutes instead of
 * another afternoon.
 *
 * The catch, and what most of this file is about: the picture was cut to the
 * *first* voice. Khmer and English never take the same time to say the same
 * sentence, so laying a second voice flat against those frames would start
 * right and drift, and by the twist the reaction would land on the wrong
 * word — which is the one fault this whole feature was arranged to avoid.
 *
 * What happens instead is a re-cut. The translation keeps the lines one for
 * one, so line four of the Khmer is the same beat as line four of the
 * English, and each line's frames are resampled to that line's new spoken
 * length. Both edges of every line are pinned: the shot starts on its first
 * word and ends on its last, and the breaths between them keep their real
 * length because they are the same breath in both. Nothing drifts and no cut
 * moves. What does change is the speed of the motion *inside* a shot — a
 * line a quarter longer plays its own shot a quarter slower. At the ratios
 * real translations produce that is not visible; at extreme ratios it is,
 * and the log says which lines are near that edge so the language can be
 * re-rendered properly if it matters.
 *
 * This is a deliberate trade and it is the one asked for: re-render nothing,
 * merge the new voice with the frames that exist.
 */

import { mkdir, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { z } from "zod";
import { drawFrames, makeSound, planFile, tidyUp, translateSigns } from "./cutout.ts";
import { CARTOON_DIR, CARTOON_KIT } from "./config.ts";
import { hearVoice } from "./cartoon3d.ts";
import { drawAgain, translateWords } from "./explain3d.ts";
import type { CaptionPosition } from "./captions.ts";
import type { Shape } from "./cartoonShape.ts";
import { duration } from "./ffmpeg.ts";
import { askJson } from "./llm.ts";
import { isKhmer, speakingRate } from "./prompts.ts";
import { nameIn } from "./cartoonCast.ts";
import { budgetFor, lineSeconds } from "./retell.ts";
import { plainOf } from "./cartoonHeard.ts";
import { scriptOf, castOf, tagFor, USUAL_PEOPLE, type People, type Role, type RoleVoices, type Mood, type SaidLine } from "./cartoonRoles.ts";
import type { Log } from "./skill.ts";
import {
  FPS,
  speakLines,
  writeCaptions,
  writePhrases,
  type CartoonVoice,
  type Timed,
} from "./cartoonVoice.ts";

/** Where one line of narration sits in the film, in frames. */
export interface Span {
  f0: number;
  f1: number;
}

/**
 * Which drawn frame to show at each moment of the new voice.
 *
 * Returns one source frame number per frame of the new film. The film is cut
 * into alternating pieces — line, breath, line, breath — and each piece is
 * resampled on its own, so every line's picture is pinned to that line's
 * audio at both ends and a breath keeps the length it was really spoken at.
 *
 * Nearest-frame resampling, not interpolation: these are finished rendered
 * frames with ink outlines and grain, and blending two of them together
 * makes a ghost that is far more visible than a repeated frame.
 */
export function mapFrames(
  was: Span[],
  now: Span[],
  sourceFrames: number,
  targetFrames: number,
): number[] {
  if (was.length !== now.length) {
    throw new Error(
      `The two versions have ${was.length} and ${now.length} lines. ` +
        `They must match line for line or the picture cannot follow the words.`,
    );
  }
  if (!was.length) throw new Error("There are no lines to cut to.");
  if (targetFrames < 1) throw new Error("The new voice has no length.");

  /** Half-open pieces of film: source frames [s0, s1) become target [d0, d1). */
  const pieces: { s0: number; s1: number; d0: number; d1: number }[] = [];
  for (let i = 0; i < was.length; i++) {
    pieces.push({ s0: was[i].f0, s1: was[i].f1 + 1, d0: now[i].f0, d1: now[i].f1 + 1 });
    const after = i + 1 < was.length
      // The breath between this line and the next.
      ? { s0: was[i].f1 + 1, s1: was[i + 1].f0, d0: now[i].f1 + 1, d1: now[i + 1].f0 }
      // Whatever rounding left at the end of the film.
      : { s0: was[i].f1 + 1, s1: sourceFrames, d0: now[i].f1 + 1, d1: targetFrames };
    pieces.push(after);
  }

  const out = new Array<number>(targetFrames);
  let filled = 0;
  let last = 0;
  for (const piece of pieces) {
    // A piece can be empty at either end: a line spoken in fewer frames than
    // it was drawn in has no source gap to give, and two lines that begin on
    // the same frame leave no room between them.
    const d0 = Math.max(0, Math.min(targetFrames, piece.d0));
    const d1 = Math.max(d0, Math.min(targetFrames, piece.d1));
    const s0 = Math.max(0, Math.min(sourceFrames - 1, piece.s0));
    const s1 = Math.max(s0 + 1, Math.min(sourceFrames, piece.s1));
    const span = d1 - d0;
    if (span <= 0) continue;
    /*
     * First frame to first frame, last to last, the rest spread between —
     * which is why this maps the *inclusive* ends onto each other rather
     * than the half-open ones. Done the obvious way, a line squeezed into
     * fewer frames stopped one or two frames short of the end of its own
     * shot, dropping the very frames a punchline is drawn on.
     *
     * The multiplication comes before the division on purpose. In floating
     * point `(13 / 93) * 93` is 12.999999999999998, so even re-speaking a
     * film in its own language — where every line is the length it already
     * was — slipped a frame here and there.
     */
    const reach = s1 - 1 - s0;
    for (let d = d0; d < d1; d++) {
      const picked =
        span === 1 || reach <= 0 ? s0 : s0 + Math.round(((d - d0) * reach) / (span - 1));
      out[d] = Math.max(s0, Math.min(s1 - 1, picked));
      last = out[d];
      filled++;
    }
  }

  // Any frame no piece claimed — only reachable through a table with gaps in
  // it — holds the picture rather than going black.
  if (filled < targetFrames) {
    for (let d = 0; d < targetFrames; d++) {
      if (out[d] === undefined) out[d] = last;
      else last = out[d];
    }
  }
  return out;
}

/**
 * How much each line's picture has to stretch, as a ratio.
 *
 * Above one the shot plays slower than it was drawn, below one faster. Worth
 * saying out loud: it is the one visible cost of re-using the frames, and a
 * translation that runs away with a line shows up here before anybody has to
 * watch for it.
 */
export function stretchOf(was: Span[], now: Span[]): number[] {
  return was.map((span, i) => {
    const before = span.f1 - span.f0 + 1;
    const after = now[i] ? now[i].f1 - now[i].f0 + 1 : before;
    return before > 0 ? after / before : 1;
  });
}

/** Who says a line, for the translator: "the village chief", or a name as it was given. */
const saidBy = (who: Role, people: People): string =>
  who === "main"
    ? "the main character"
    : people === USUAL_PEOPLE
      ? `the ${tagFor(who, "", "English").toLowerCase()}`
      : tagFor(who, "", "English", people);

/** A line of the drawn film: what was said, and how long its shot runs. */
export interface DrawnLine {
  text: string;
  seconds: number;
  /** Which character says it, if one does. */
  who?: Role;
}

const Translated = z.object({
  /**
   * Optional, and deliberately so: the lines are what the film is made of and
   * the title is what the file is called. A model that answers with the lines
   * and forgets the title should not cost the language a retry — the original
   * title stands in.
   */
  title: z.string().min(1).max(120).optional(),
  lines: z.array(z.string().min(1)).min(1),
});

/**
 * The prompt, kept apart from the call so a test can read what is actually
 * asked. Three rules in it carry the whole feature: the same number of lines,
 * the same beat in each, and about the same time to say it.
 *
 * The length is given as a number, per line, in the unit that language is
 * actually counted in — characters for Khmer, words for the rest. Asking for
 * "about as long" in words alone is not enough: told only that, the model
 * turned a 1.0-second English line into a 2.2-second Khmer one, and its shot
 * played at under half speed. A target it can count against is the
 * difference between a shot that drifts slightly and one in slow motion.
 */
export function translatePrompt(
  lines: DrawnLine[],
  from: string,
  to: string,
  title?: string,
  /**
   * The channel's standing character, so his name survives the crossing.
   *
   * Left to itself a translator renders ពូម៉ៅ as "Pu Mao" in one film and
   * "Uncle Mao" in the next, which for a recurring character is the same
   * damage as redrawing his face.
   */
  character?: string,
  people: People = USUAL_PEOPLE,
  /** The name of what the film promotes, which is the same in every language. */
  keep?: string,
): string {
  const { counts } = speakingRate(to);
  // Short enough to sit inside the brackets on every line; the aside about
  // spaces goes in the rules, once, instead of ten times down the list.
  const unit = counts === "characters" ? `${to} characters` : `${to} words`;
  const total = lines.reduce((sum, line) => sum + line.seconds, 0);
  return [
    `Translate the narration of an animated cartoon short from ${from} into ${to}.`,
    ``,
    `The picture is already drawn and cut to this narration, one shot per line, so:`,
    `- Answer with exactly ${lines.length} lines, in the same order.`,
    `- Line N must carry the same beat of the story as line N — the same event, the same`,
    `  surprise, the same joke. Do not merge two lines, do not split one, do not add one.`,
    `- Each line has a length in brackets: how long its shot runs, and about how many`,
    `  ${unit}${counts === "characters" ? " (spaces not counted)" : ""} fit in that time.`,
    `  Keep to it. A line that runs long plays its shot in slow`,
    `  motion; one that runs short rushes it. Say the same thing in the same breath, not`,
    `  word for word — cut an adjective before you let a line run over.`,
    `- The whole thing should come to about ${total.toFixed(0)} seconds, as it does now.`,
    ``,
    `Write it the way a person narrating a cartoon would say it, not the way a document is`,
    `translated. Contractions, plain words, numbers written as words.`,
    isKhmer(to) ? `End every line with ។` : `Keep the original's sentence-ending punctuation.`,
    ...(character
      ? [
          ``,
          `The character the film is about is called ${nameIn(character, from)} in ${from}. In ${to} the name`,
          !isKhmer(to) && /[\u1780-\u17ff]/.test(nameIn(character, to))
            ? `has no spelling yet: write it the way it sounds, in the letters ${to} is written in, spelled the same every time. No Khmer letters anywhere. Do not translate, shorten or`
            : `is ${nameIn(character, to)} — use exactly that, every time, and do not translate, shorten or`,
          `explain it. It is the same character in every film on this channel, and the audience knows`,
          `them by that name. Keep whichever pronoun the original uses.`,
        ]
      : []),
    ...(keep ? [``, `"${keep}" is the name of a real product or service. Write it exactly like that wherever it is said; it is not translated.`] : []),
    ...(title
      ? [
          ``,
          `The film is called "${title}" in ${from}. Give it that title in ${to} as well: the`,
          `same promise to somebody scrolling past, in their language, about as short. It is`,
          `what this version of the video will be named, so it is not a word-for-word`,
          `translation of the ${from} words — it is the title that film would have had if it`,
          `had been made in ${to}.`,
        ]
      : []),
    ``,
    ...(lines.some((line) => line.who)
      ? [`A line marked "said by" is that person talking, not the narrator. Keep it as their own spoken words.`, ``]
      : []),
    `The lines:`,
    ...lines.map(
      (line, i) =>
        `${i + 1}. [${line.seconds.toFixed(1)}s, about ${budgetFor(line.seconds, to)} ${unit}${line.who ? `, said by ${saidBy(line.who, people)}` : ""}] ${line.text}`,
    ),
    ``,
    title
      ? `Answer as JSON: {"title": "the title in ${to}", "lines": ["line one", "line two", …]} —`
      : `Answer as JSON: {"lines": ["line one", "line two", …]} —`,
    `exactly ${lines.length} lines, without the brackets.`,
  ].join("\n");
}

/** The narration again, in another language, line for line. */
export async function translateLines(
  lines: DrawnLine[],
  from: string,
  to: string,
  log: Log = () => {},
  title?: string,
  character?: string,
  people: People = USUAL_PEOPLE,
  keep?: string,
): Promise<{ title?: string; lines: string[] }> {
  log(`Translating ${lines.length} lines into ${to}…`);
  const drawn = lines.reduce((sum, line) => sum + line.seconds, 0);
  const got = await askJson(
    translatePrompt(lines, from, to, title, character, people, keep),
    /*
     * Both rules are checked in the schema rather than after it, so askJson's
     * own retry does the arguing: the model is handed its own answer and the
     * exact complaint, which works far better than asking again.
     *
     * The length rule is deliberately loose, and only on the total. A single
     * line running over is a shot playing slow, which is a blemish; failing
     * the whole language over it would lose the video altogether, which is
     * worse. It is here to catch a translation that is systematically a third
     * too long, which is what an unguided one tends to be.
     */
    Translated.refine((answer) => answer.lines.length === lines.length, {
      message: `there must be exactly ${lines.length} lines, one per shot of the film`,
    }).refine(
      (answer) => {
        if (answer.lines.length !== lines.length) return true;
        const said = answer.lines.reduce((sum, line) => sum + lineSeconds(line, to), 0);
        return said <= drawn * 1.3 && said >= drawn * 0.7;
      },
      {
        message:
          `the whole narration must come to about ${drawn.toFixed(0)} seconds spoken, ` +
          `and this is too far from it — say the same things in fewer or more words`,
      },
    ),
    { timeoutMs: 5 * 60_000 },
  );
  return {
    title: got.title?.trim() || undefined,
    lines: got.lines.map((line) => line.trim()).filter(Boolean),
  };
}

/**
 * The frames the first language rendered.
 *
 * `frames/` is what the brief asks for and what `finish.sh` defaults to, but
 * the model does the rendering and a folder it named something else is still
 * a folder full of frames. So the name is a preference, not a requirement.
 */
export async function findFrames(work: string): Promise<{ dir: string; count: number }> {
  const look = async (dir: string) => {
    try {
      return (await readdir(dir)).filter((n) => /^f\d+\.jpg$/.test(n)).length;
    } catch {
      return 0;
    }
  };
  const preferred = path.join(work, "frames");
  const count = await look(preferred);
  if (count) return { dir: preferred, count };

  /*
   * Nothing called `frames`, so look for the biggest folder of them.
   *
   * Biggest, not first: the look check at stage 4.6 renders a handful of
   * stills under `stills/`, named exactly the same way, and cutting a whole
   * film from three test frames would "work" in every way except the one
   * that matters.
   */
  let best = { dir: "", count: 0 };
  for (const name of await readdir(work).catch(() => [])) {
    if (name === "takes" || name === "node_modules" || name === "out" || name === "lang" || name === "wide") continue;
    const dir = path.join(work, name);
    const found = await look(dir);
    if (found > best.count) best = { dir, count: found };
    // Stills live one level down, in a folder each.
    for (const inner of await readdir(dir).catch(() => [])) {
      const deeper = await look(path.join(dir, inner));
      if (deeper > best.count) best = { dir: path.join(dir, inner), count: deeper };
    }
  }
  if (best.count) return best;
  throw new Error(
    "The frames this film was drawn from are not in its work folder any more, " +
      "so another language cannot be cut from them.",
  );
}

/** Run a command and fail loudly, with what it said. */
async function run(
  cmd: string,
  args: string[],
  cwd: string,
  what: string,
  log: Log,
  setting: Record<string, string> = {},
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...setting },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let tail = "";
    const keep = (d: Buffer) => {
      tail = (tail + d.toString()).slice(-2000);
    };
    child.stdout.on("data", (d: Buffer) => {
      keep(d);
      for (const line of d.toString().split("\n")) {
        if (line.trim()) log(`  ${line.trim()}`);
      }
    });
    child.stderr.on("data", keep);
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${what} failed: ${tail.trim().split("\n").slice(-3).join(" ").slice(0, 300)}`)),
    );
  });
}

/** A python with numpy and scipy in it, for the kit's sound tools. */
let python = "";
export async function pickPython(): Promise<string> {
  if (python) return python;
  const tries = [process.env.CARTOON_PYTHON, "python3", process.env.VOICE_PYTHON, "python"].filter(
    Boolean,
  ) as string[];
  for (const candidate of tries) {
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn(candidate, ["-c", "import numpy, scipy"], { stdio: "ignore" });
      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));
    });
    if (ok) return (python = candidate);
  }
  throw new Error(
    "No python with numpy and scipy was found, so the music and effects cannot be made. " +
      "Set CARTOON_PYTHON in .env to one that has them.",
  );
}

export interface AnotherLanguage {
  /** The job's work folder: the kit, the tools and the frames are all in it. */
  work: string;
  /**
   * Every line of the drawn film: what was said, and the frames it occupies.
   * One list, not a script and a table that could disagree about where a
   * sentence ends — the whole re-cut rests on them lining up.
   */
  was: Timed[];
  /** How many frames were drawn. */
  sourceFrames: number;
  /** What the drawn film is narrated in. */
  spokenIn: string;
  /** What this version is narrated in. */
  language: string;
  title: string;
  voice: CartoonVoice;
  /** The characters' own voices, in a film where they talk. */
  voices?: RoleVoices;
  /** Who they are, when they are not the usual ones. */
  people?: People;
  /** The script names nobody in brackets, so neither does this one. */
  plain?: boolean;
  /** The id this version gets on disk. */
  id: string;
  /** The channel's standing character, so his name survives the translation. */
  character?: string;
  /**
   * Burn this language's own words into the picture.
   *
   * Its own, not the drawn film's: the frames carry no text, so each language
   * gets captions timed to the voice that was actually spoken over them. This
   * is the one thing the re-cut gets for free — the words are already
   * measured, and the encode has to happen anyway.
   */
  captions?: boolean;
  /**
   * Where they sit. The drawn film's own position, always: the picture was
   * composed around that strip and this language is that same picture.
   */
  captionsAt?: CaptionPosition;
  /** The shape the drawn frames are, which is what the words are laid out on. */
  shape?: Shape;
  /** A 2D animation: drawn again from its plan, to this voice and with its own words, rather than cut from frames. */
  redraw?: boolean;
  /** A 3D explainer: when its picture has words in it, another language is drawn again with them translated. */
  lesson?: boolean;
  /** A 3D cartoon: always drawn again, because its people's lips follow the voice. */
  lips?: boolean;
  /** The name of what the film promotes, kept as it is. */
  keep?: string;
  /** The words it has already, for another voice and not another language: nothing is translated. */
  again?: { lines: string[]; /** Its folder, kept so that lines already spoken are not spoken twice. */ into: string; signs: boolean };
  /** Mix levels for the kit's mixer to read. See `mixSetting` in cartoon.ts. */
  setting?: Record<string, string>;
}

/**
 * Where a version was cut: a folder of its own for another language, or for
 * the drawn film once its voice was changed. Otherwise the film's own.
 */
export function cutOf(work: string, set: string, id: string): string {
  const own = path.join(work, "lang", id);
  return id !== set || existsSync(path.join(own, "work", "phrases.json")) ? own : work;
}

export interface MadeAgain {
  /** The finished film, a name inside the cartoons folder. */
  file: string;
  /**
   * The title in this language.
   *
   * The drawn film's title when the translation did not give one. It matters
   * because it is what the person's own copy of this video is named: a Khmer
   * film and its English version in one folder, both called the Khmer title,
   * is two files nobody can tell apart.
   */
  title: string;
  /** Its voiceover, likewise. */
  voice?: string;
  seconds: number;
  bytes: number;
  /** The narration as it was spoken, in this language. */
  script: string;
  /** The widest and narrowest a shot had to be stretched, for the record. */
  stretch: { most: number; least: number };
}

/**
 * Re-speak a finished cartoon in another language and cut its frames to the
 * new voice.
 *
 * Everything happens in a folder of its own under the job, so a language
 * that fails leaves the finished one and the frames untouched.
 */
export async function makeInLanguage(
  ask: AnotherLanguage,
  log: Log,
  signal?: AbortSignal,
): Promise<MadeAgain> {
  const { work, language } = ask;
  const here = ask.again?.into ?? path.join(work, "lang", ask.id);
  if (!ask.again) await rm(here, { recursive: true, force: true });
  await mkdir(here, { recursive: true });

  // 1. the words, and the title they go under
  const told: { title?: string; lines: string[] } = ask.again ? { lines: ask.again.lines } : await translateLines(
    ask.was.map((line) => ({ text: line.text, seconds: line.end - line.start, who: line.who as Role | undefined })),
    ask.spokenIn,
    language,
    log,
    ask.title,
    ask.character,
    ask.people,
    ask.keep,
  );
  const lines = told.lines;
  const title = told.title || ask.title;
  if (told.title) log(`  "${title}"`);
  // Line for line the same film, so each line is still the same person's.
  const by = lines.map((text, i): SaidLine => ({
    text, who: ask.was[i]?.who as Role | undefined, mood: ask.was[i]?.mood as Mood | undefined,
    ...(ask.was[i]?.cut ? { cut: true as const } : {}), ...(ask.was[i]?.beat ? { beat: true as const } : {}),
  }));
  const script = ask.plain ? plainOf(by) : scriptOf(by, ask.character ?? "", language, ask.people);
  await writeFile(path.join(here, "script.txt"), script + "\n");

  // 2. the voice, spoken and measured exactly as the first one was
  if (signal?.aborted) throw new Error("Cancelled.");
  // The drawn length of each shot goes with the lines, so a translation that
  // comes out short holds its shot instead of hurrying it.
  const said = await speakLines(
    // The engine holds a film to the voice of its first line, so another voice is another film to it.
    lines, ask.voice, ask.again ? `cartoon-${ask.id}-${ask.voice.key}` : `cartoon-${ask.id}`, here, log, signal,
    ask.redraw ? undefined : ask.was.map((line) => line.end - line.start),
    castOf(by, ask.voice, ask.voices),
    // Frames drawn before films had an ending have nothing to show for one.
    ask.redraw || ask.sourceFrames - ask.was[ask.was.length - 1].f1 > FPS,
  );
  const targetFrames = await writePhrases(here, said);
  const cues = await writeCaptions(here, said, { position: ask.captionsAt ?? "bottom", shape: ask.shape, language, words: ask.captions === true });
  if (ask.captions) {
    log(`  ${cues} caption cues in ${language}, timed to this voice.`);
  }

  // 3. the picture, re-cut
  if (signal?.aborted) throw new Error("Cancelled.");
  if (ask.redraw) {
    const plan = planFile(work);
    const timing = path.join(here, "work", "phrases.json");
    const words = ask.again ? (ask.again.signs ? path.join(here, "work", "words.json") : undefined) : await translateSigns(work, here, ask.spokenIn, language, said.phrases, log);
    await drawFrames({
      plan, timing, into: path.join(here, "frames"), shape: ask.shape ?? "tall", captions: ask.captions ? ask.captionsAt ?? "bottom" : "off",
      voice: said.file, words, log, signal,
    });
    await makeSound({ plan, timing, voice: said.file, into: here, python: await pickPython(), setting: ask.setting ?? {}, log, signal });
    return encoded(1, 1);
  }
  const translated = (ask.lesson || ask.lips) && (ask.again
    ? ask.again.signs
    : await translateWords(work, here, ask.spokenIn, language, ask.was.map((one, i) => ({ was: one.text, now: lines[i] })), log));
  if (ask.lips) await hearVoice(said.file, here);
  if (translated || ask.lips) {
    const page = path.join(here, "page");
    await rm(page, { recursive: true, force: true });
    const drawn = await drawAgain({ work, from: here, page, shape: ask.shape ?? "tall", log, signal });
    await rm(path.join(here, "frames"), { recursive: true, force: true });
    await rename(drawn, path.join(here, "frames"));
    await rm(page, { recursive: true, force: true });
    await sound();
    const made = await encoded(1, 1);
    // Drawn again whenever they are wanted, so they are not worth the room.
    await rm(path.join(here, "frames"), { recursive: true, force: true });
    return made;
  }
  const frames = await findFrames(work);
  const stretch = stretchOf(ask.was, said.phrases);
  const most = Math.max(...stretch);
  const least = Math.min(...stretch);
  log(
    `Re-cutting ${frames.count} drawn frames to ${targetFrames} — ` +
      `shots play between ${least.toFixed(2)}x and ${most.toFixed(2)}x their drawn speed.`,
  );
  for (const [i, ratio] of stretch.entries()) {
    if (ratio > 1.6 || ratio < 0.625) {
      log(`  line ${i + 1} is ${ratio.toFixed(2)}x — its shot will visibly change speed`);
    }
  }

  const order = mapFrames(ask.was, said.phrases, Math.min(ask.sourceFrames, frames.count), targetFrames);
  const into = path.join(here, "frames");
  await mkdir(into, { recursive: true });
  // Links, not copies: a minute of film is a couple of gigabytes of JPEG and
  // ffmpeg reads a link exactly as it reads a file.
  for (const [i, source] of order.entries()) {
    const from = path.join(frames.dir, `f${String(source).padStart(4, "0")}.jpg`);
    if (!existsSync(from)) continue;
    await symlink(from, path.join(into, `f${String(i).padStart(4, "0")}.jpg`)).catch(() => {});
  }
  const linked = (await readdir(into)).length;
  if (linked < targetFrames) {
    log(`  ${targetFrames - linked} frame(s) of the original were missing; the film is ${linked} long.`);
  }
  if (!linked) throw new Error("None of the drawn frames could be found to re-cut.");

  // 4. the sound, re-made against the new timings — the story's own cue table
  // is in audio.py and it reads work/phrases.json, so the cues move with the
  // lines instead of being nailed to the first language's clock.
  await sound();
  return encoded(most, least);

  async function sound(): Promise<void> {
    if (signal?.aborted) throw new Error("Cancelled.");
    const py = await pickPython();
    log("Re-making the music and the effects to the new timings…");
    // The project's own `audio.py`, because its cue table was written for this
    // story — but the kit's `mix.py`, because the levels are not this story's
    // business, and a film set up before a level was fixed should not be
    // re-mixed with whatever the mixer happened to do back then.
    await run(py, [path.join(work, "audio", "audio.py"), "--work", path.join(here, "work"), "--out", here],
      here, "the score", log, ask.setting);
    await run(py, [path.join(CARTOON_KIT, "audio", "mix.py"), said.file,
      path.join(here, "music.wav"), path.join(here, "sfx.wav"), "-o", path.join(here, "mix.wav")],
      here, "the mix", log, ask.setting);
  }

  // 5. the film
  async function encoded(most: number, least: number): Promise<MadeAgain> {
    if (signal?.aborted) throw new Error("Cancelled.");
    log("Encoding…");
    // The kit's own `finish.sh`, like the mixer above and for the same reason:
    // a film whose project was set up months ago has a copy of the tools from
    // months ago, and this one burns the captions in as it encodes.
    await run("bash", [path.join(CARTOON_KIT, "tools", "finish.sh"), title, "frames", "mix.wav"],
      here, "the encode", log, ask.setting);

    const outDir = path.join(here, "out");
    const made = (await readdir(outDir).catch(() => [])).find((n) => n.endsWith(".mp4"));
    if (!made) throw new Error("The encode finished without producing a film.");

    const file = `${ask.id}.mp4`;
    const voiceName = `${ask.id}-voice.wav`;
    await mkdir(CARTOON_DIR, { recursive: true });
    await rename(path.join(outDir, made), path.join(CARTOON_DIR, file));
    await rename(said.file, path.join(CARTOON_DIR, voiceName)).catch(() => {});

    const full = path.join(CARTOON_DIR, file);
    const { size } = await stat(full);
    const seconds = await duration(full).catch(() => said.seconds);
    log(`Done: ${file} — ${seconds.toFixed(1)}s`);
    if (ask.redraw) await tidyUp(here);

    return {
      file,
      title,
      voice: existsSync(path.join(CARTOON_DIR, voiceName)) ? voiceName : undefined,
      seconds,
      bytes: size,
      script,
      stretch: { most, least },
    };
  }
}

/** Frames a second, re-exported so a caller needs one import for the pair. */
export { FPS };
