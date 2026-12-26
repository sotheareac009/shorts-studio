/**
 * The 3D explainer: something explained by showing it.
 *
 * It is made the way a cartoon is — a script, a voice, a world built and drawn
 * to that voice — so it goes through cartoon.ts and has all of its resuming,
 * languages, captions and shapes. What is its own is here: how its script goes,
 * the kit it is built from, and what whoever builds it is told.
 *
 * There are two looks. `toon` is bright and outlined, for a problem anybody
 * meets and its fix. `inside` is a dark studio, for going into a thing.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { CARTOON_KIT, KIT_3D, ROOT } from "./config.ts";
import { readJson } from "./dub.ts";
import { askJson } from "./llm.ts";
import { turnWide, type Shape } from "./cartoonShape.ts";
import type { Log } from "./skill.ts";

export type Look3d = "toon" | "inside";
export const look3dOf = (one: { look?: unknown } | undefined | null): Look3d => (one?.look === "inside" ? "inside" : "toon");

// ── the script ───────────────────────────────────────────────────────────────

/** How many of the middle's steps fit. A step needs about five seconds to be seen. */
const stepsIn = (seconds: number) => (seconds <= 20 ? "one step" : seconds <= 35 ? "two steps" : seconds <= 60 ? "three or four steps" : "five or six steps");

const shapeOf = (look: Look3d, seconds: number): string[] =>
  look === "inside"
    ? [
        `The film goes into something: it starts with the whole thing, and each part of the script is one place deeper inside it.`,
        `1. Hook. One short question about a thing everybody knows, that few can answer.`,
        `2. In, ${stepsIn(seconds)}: each names the part we are now looking at and says the one thing it does, with cause and effect.`,
        `3. The heart of it: the smallest part, where the real work happens. The most surprising moment.`,
        `4. Back out to the whole thing working, with one true number that makes it amazing, or one line that sums it up.`,
      ]
    : [
        `The film shows one thing being made better, or one everyday problem being understood. The same thing stays in the picture throughout.`,
        `1. Hook. One short sentence with the thing already in the picture: what it is, or what somebody tries to do with it.`,
        `2. The problem: what goes wrong when it is done the plain way, and what we see happen.`,
        `3. The fix, ${stepsIn(seconds)}: what is changed, what that does, and why. If one fix brings a new problem, that is the next step.`,
        `4. The last line: it works now, and the simple rule or the name of the principle behind it.`,
      ];

export function lessonPrompt({ idea, look, seconds, target, language, letters }: {
  idea: string; look: Look3d; seconds: number; target: number; language: string; /** The most Khmer letters that can be said in the time. */ letters?: number;
}): string {
  return [
    `Write the narration for a ${seconds}-second 3D explainer: a short video that makes one thing clear by showing it.`,
    ``,
    `The idea, in the film-maker's own words:`,
    idea.trim(),
    ``,
    ...shapeOf(look, seconds),
    ``,
    `Rules:`,
    `- One narrator. No stage directions, no speaker labels, no headings, nothing in brackets.`,
    `- About ${target} words. Within ten per cent either way.`,
    `- One idea to a sentence, five to twelve words. Say it the way you would to a friend standing beside it. No textbook words`,
    `  unless the film shows what they mean at that moment.`,
    `- Every sentence is something that can be *seen* in 3D: a thing that moves, breaks, fits, turns, fills, tips or lights up.`,
    `- **It has to be true.** Explain it the way it really works. Leave out a number, a name or a claim you are not sure of; a`,
    `  plain true sentence is better than an impressive doubtful one. If the idea itself is wrong, explain what is really so.`,
    `- No story characters with names, no jokes that need a cast, no real living people, no brands.`,
    `- No greeting, no "in this video", no asking to like or follow.`,
    ...(letters ? [`- It has to fit: about ${letters} Khmer characters without spaces at the very most.`] : []),
    /khmer/i.test(language) ? `- Write it in Khmer, in natural spoken Khmer, ending each sentence with ។` : `- Write it in plain spoken ${language}.`,
    ``,
    `Answer as JSON: {"title": "three to eight words that make somebody curious", "script": "the narration"}`,
  ].join("\n");
}

/** What somebody asking for ideas is told about this kind of film. */
export const lessonIdeas = (look: Look3d, seconds: number): string[] =>
  look === "inside"
    ? [
        `The films are ${seconds}-second 3D explainers that go inside something everybody knows — a machine, a phone, a fruit, the body —`,
        `from the whole thing down to the small part where the real work happens, and back out.`,
      ]
    : [
        `The films are ${seconds}-second 3D explainers in a bright cartoon look: an everyday thing, a problem or puzzle with it that`,
        `anybody has seen, and the simple reason or fix, shown step by step with the same thing in the picture throughout.`,
      ];

// ── the kit ──────────────────────────────────────────────────────────────────

const run = (cmd: string, args: string[], cwd?: string) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "ignore", "pipe"] });
    let trouble = "";
    child.stderr.on("data", (d) => (trouble += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`The 3D kit would not set up: ${trouble.trim().slice(0, 300)}`))));
  });

/** The page, the renderer and the sounds, in the job's own folder. Left alone when it is there: that is somebody's work. */
export async function setUp3d(work: string, look: Look3d | "story", shape: Shape, log: Log): Promise<void> {
  if (existsSync(path.join(work, "package.json")) && existsSync(path.join(work, "web", "main.ts"))) {
    log("The render engine is already set up in this folder.");
    return;
  }
  const setup = path.join(KIT_3D, "tools", "setup.sh");
  if (!existsSync(setup)) throw new Error(`The 3D explainer kit is not at ${path.relative(ROOT, KIT_3D)}, so nothing can be drawn.`);
  log("Setting up the 3D kit…");
  await run("bash", [setup, look, work]);
  if (shape === "wide") {
    await turnWide(path.join(work, "web"));
    await run("npm", ["run", "bundle"], work);
  }
}

// ── the same film in another language ────────────────────────────────────────

const Told = z.object({ words: z.array(z.string().min(1)) });

/** The words in the picture, said in another language, in `into/work/words.json`. False when the picture has none. */
export async function translateWords(work: string, into: string, from: string, to: string, lines: { was: string; now: string }[], log: Log): Promise<boolean> {
  if (!existsSync(path.join(work, "web", "words.ts"))) return false;
  const words = JSON.parse(await output(process.execPath, [path.join(KIT_3D, "tools", "words.mjs"), work])) as string[];
  if (!words.length) return false;
  log(`Translating ${words.length} words in the picture into ${to}…`);
  const got = await askJson(
    [
      `These words are written in the picture of a short 3D explainer film: names of parts, titles, signs. Give each one in ${to} instead of ${from}.`,
      `As short as it is now or shorter, the everyday word a person would use, and the same word the narration uses for that thing. Write numbers in the digits ${to} normally uses. No words in ${from} letters anywhere.`,
      ``,
      `The narration, line by line, in both languages:`,
      ...lines.map((one) => `- ${one.was}  =>  ${one.now}`),
      ``,
      `The words:`,
      ...words.map((one, i) => `${i + 1}. ${one}`),
      ``,
      `Answer as JSON: {"words": ["…"]}, exactly ${words.length} of them, in the same order.`,
    ].join("\n"),
    Told.refine((one) => one.words.length === words.length, { message: `there must be exactly ${words.length} of them` }),
    { timeoutMs: 4 * 60_000 },
  );
  await mkdir(path.join(into, "work"), { recursive: true });
  await writeFile(path.join(into, "work", "words.json"), JSON.stringify(Object.fromEntries(words.map((one, i) => [one, got.words[i].trim()])), null, 1));
  return true;
}

/**
 * Draw a finished film again to other times and with other words: those in `from/work`.
 *
 * Every time in it is read from its lines, so nothing is stretched, and it takes a minute or two on the graphics chip.
 * Works in `page`, where a stopped one carries on. Gives the folder of frames.
 */
export async function drawAgain({ work, from, page, shape, log, signal }: { work: string; from: string; page: string; shape: Shape; log: Log; signal?: AbortSignal }): Promise<string> {
  const total = (await readJson<{ frames: number }>(path.join(from, "work", "phrases.json")))?.frames ?? 0;
  if (!total) throw new Error("the times of its lines are not saved any more");
  if (!existsSync(path.join(page, "web", "bundle.js"))) {
    await rm(page, { recursive: true, force: true });
    await mkdir(path.join(page, "work"), { recursive: true });
    await cp(path.join(work, "web"), path.join(page, "web"), { recursive: true });
    await rm(path.join(page, "web", "bundle.js"), { force: true });
    await cp(path.join(CARTOON_KIT, "tools"), path.join(page, "tools"), { recursive: true });
    await cp(path.join(work, "package.json"), path.join(page, "package.json"));
    await symlink(path.join(CARTOON_KIT, "node_modules"), path.join(page, "node_modules"));
    await writeFile(path.join(page, "work", "words.json"), "{}");
    for (const name of ["phrases.json", "words.json", "voice.json"]) if (existsSync(path.join(from, "work", name))) await cp(path.join(from, "work", name), path.join(page, "work", name));
    if (shape === "wide") await turnWide(path.join(page, "web"));
    await run("npm", ["run", "-s", "bundle"], page);
  }
  log(`Drawing it again with its own words: ${total} frames${shape === "wide" ? " (16:9)" : ""}.`);
  await output(process.execPath, ["tools/render.mjs", "frames", `0-${total - 1}`], page, signal, { RESUME: "1", DRAW_ON: "gpu" });
  const frames = path.join(page, "frames"), drawn = (await readdir(frames)).filter((n) => /^f\d+\.jpg$/.test(n)).length;
  if (drawn < total) throw new Error(`only ${drawn} of ${total} frames were drawn`);
  return frames;
}

/** Run something and give what it printed. A stop is asked for, not forced, so that it closes its browser. */
const output = (cmd: string, args: string[], cwd?: string, signal?: AbortSignal, env: Record<string, string> = {}) =>
  new Promise<string>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Cancelled."));
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    const stop = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", stop, { once: true });
    let said = "", trouble = "";
    child.stdout.on("data", (d) => (said += d));
    child.stderr.on("data", (d) => (trouble = (trouble + d).slice(-2000)));
    child.on("error", reject);
    child.on("close", (code) => {
      signal?.removeEventListener("abort", stop);
      if (signal?.aborted) reject(new Error("Cancelled."));
      else if (code === 0) resolve(said);
      else reject(new Error(`the drawing failed: ${trouble.trim().split("\n").slice(-3).join(" ").slice(0, 300)}`));
    });
  });

// ── what whoever builds it is told ───────────────────────────────────────────

const LOOK: Record<Look3d, string[]> = {
  toon: [
    `Bright cartoon 3D: flat steps of colour, black ink outlines, daylight. It is on already.`,
    `- **One thing is the star**, and it stays in the picture from start to end. Build it properly, from many real parts: bolts, rails,`,
    `  spokes, planks. The viewer looks at it the whole time, and its detail is what makes the film look expensive.`,
    `- It is made better in front of us. A part slides in, drops on or pops up with \`spring\`, at the word that names it; what is`,
    `  wrong is *seen* going wrong — it tips, sags, spills, scrapes. Weight is felt: things land, squash a little and settle.`,
    `- Use \`arrow\` for a force or a direction, a few times. Use \`tags\` to name a part, and \`titles\` for the name of the thing and`,
    `  the name of the principle: two to four in the whole film, two or three words each.`,
    `- People only when somebody has to do something. \`person\` walks, reaches, sits and talks.`,
    `- **The place belongs to the idea**: a kitchen, the sea, a workshop, a road, space. \`parts.ts\` has \`room\`, \`sea\`, \`water\` (cut open`,
    `  at the front), \`ground\`, \`town\`, \`stars\`, \`countryside\` and \`village\` (Cambodian), and \`SKY.day / evening / night / space /`,
    `  underwater / indoors\` for the film's or a scene's \`sky\`. Everyday life happens in Cambodia unless the idea says otherwise.`,
    `  Do not use the village only because it is there. What is missing, build.`,
  ],
  inside: [
    `A dark studio: real metal, paint and glass, and light that glows. It is on already.`,
    `- **Each scene is one scale**, from the whole thing to its smallest working part, and back out at the end. The page dives from`,
    `  one to the next by itself: end a scene with the camera close to the part the next one is about.`,
    `- Give each scene a \`label\`, one or two words in the film's language: where we are.`,
    `- To see inside, cut it open (\`halfPipe\`, \`cutCylinder\`) or turn its shell to glass while we watch (\`xray\`). Show the real`,
    `  arrangement of the parts, moving as they really move, linked to each other: nothing passes through anything.`,
    `- What cannot be seen is shown as light: \`cloud\` for gas or liquid, \`beads\` for current or flow, \`spark\`, \`push\` for a force.`,
    `- Keep glow small and few. If the picture turns white or grey, there is too much of it. One accent colour (green), one for heat`,
    `  or force (amber). Everything else is metal, or its own true colour.`,
    `- At most one \`counts\` number, and only one the narration says or that is certainly true.`,
  ],
};

export function lessonBrief({ title, idea, script, look, seconds, frames, quiet, outName, shape, captions, shapeNotes, ending }: {
  title: string; idea: string; script: string; look: Look3d; seconds: number; frames: number; quiet: number; outName: string; shape: Shape;
  captions: string[]; shapeNotes: string[]; ending: string[];
}): string {
  const last = frames - 1;
  return [
    `# ${title}`,
    ``,
    `A ${seconds.toFixed(1)}-second 3D explainer, ${shape === "wide" ? "1920x1080" : "1080x1920"} at 30 fps, ${frames} frames exactly. The finished film must be \`out/${outName}\`.`,
    ...shapeNotes,
    ``,
    `## The idea it came from`,
    ``,
    idea.trim(),
    ``,
    `## The narration (already spoken — do not change a word of it)`,
    ``,
    "```",
    script,
    "```",
    ``,
    `\`voice.wav\` is that, spoken. \`work/phrases.json\` has the exact start and end of every line, measured.`,
    ``,
    `## What is in this folder`,
    ``,
    `Everything is set up and bundled. Install nothing and download nothing. Read these first, in this order:`,
    ``,
    `- \`web/story.ts\` — **the film. This is the file you replace.** What is there now is an example that works; read how it is`,
    `  built, then write your own from the first line. Never leave any of the example's story in it unless this film is about that.`,
    `- \`web/parts.ts\` — things ready to use. \`web/shapes.ts\` — boxes, bars, tubes, lathes, slabs, particles, painted pictures.`,
    `- \`web/film.ts\` — what a film is made of. \`web/time.ts\` — \`at(line, part)\`, \`ease\`, \`spring\`, \`during\`.`,
    ``,
    `\`web/main.ts\` plays the film and \`web/look.ts\` holds the materials. Leave those two as they are. Things you build for this film go`,
    `in \`web/story.ts\`, or beside it in \`web/cast.ts\` when that gets long.`,
    ``,
    `## The look`,
    ``,
    ...LOOK[look],
    ``,
    `## How the picture works`,
    ``,
    `- **It explains.** With the sound off, somebody should still understand it. For each line ask: what moves, and what does that`,
    `  prove? A line whose picture only stands there is not done yet.`,
    `- **It is right.** Things connect, rest on each other and turn the way they do in life: wheels touch the road, a load sits on its`,
    `  bed, a chain goes round its gears. If you are not sure how it works, build the simpler thing you are sure of.`,
    `- **It is timed to the voice.** The change is seen nought to three frames before its word. Every time comes from \`at()\`, \`S()\`,`,
    `  \`E()\`, \`LAST_WORD\` and \`END\`; never type in a second, because the film may be spoken again in another language.`,
    `- **The camera never stops.** Three to four keys a line at most, two is often enough; low and close for weight, wide for the whole.`,
    `  It moves round the thing rather than jumping, and it comes to rest after the last word. The view is ${shape === "wide" ? "wide" : "tall and narrow: at distance d only about 0.43·d of width is seen at fov 42, so stand a long thing at an angle or step back"}.`,
    `- **The main thing is big, whole and in the middle.** ${shape === "wide" ? "It fills about half the height" : "It fills at least two thirds of the width"}, its middle is in the`,
    `  middle third from side to side, and its lowest part comes down to just above the captions, not to half way: empty ground may fill`,
    `  the bottom ${shape === "wide" ? "fifth" : "quarter"} of the picture and no more. To move it down, aim \`to\` higher. A person is either all in the picture, head and feet, or`,
    `  not in it; a thing may be cut off by the edge only in a close-up of one part of it.`,
    `- **The last line shows the real thing**, whole, working and in the middle, not a ghost, an outline or an empty place.`,
    `- **Frames are drawn in any order**, so \`pose(t)\` works everything out from \`t\` alone. No Math.random(), no clocks, nothing kept`,
    `  from the frame before.`,
    `- Letters in the picture are drawn with the font "K", which has Khmer and Latin. They are in the film's own language, and correct.`,
    ``,
    `## The work, in order`,
    ``,
    `1. \`work/PLAN.md\`: for every line, what is seen, what moves at which word, the camera, and its sound. Ten to thirty lines, not more.`,
    `2. \`web/story.ts\`, then \`npm run bundle\`. It has to bundle without a warning.`,
    `3. Look: \`node tools/render.mjs stills/a "<three frames a line>" --scale 0.5\`, then \`bash tools/sheet.sh stills/a stills/sheet_a.jpg\``,
    `   and read the sheet. A still takes a tenth of a second, so take plenty, and look at single ones in full where parts meet.`,
    `   Look for: something floating, sunk or passing through; the thing cut off, small, high up or off to one side; an empty or crowded picture; words over`,
    `   something important; a camera inside a wall. Fix and look again until it is right, usually two or three rounds.`,
    `4. Sound: write \`effects()\` in \`audio/audio.py\` with a cue for everything that is seen to happen, then \`python3 audio/audio.py --work work --out .\``,
    `   and \`python3 audio/mix.py voice.wav music.wav sfx.wav\`. The levels are set for you.`,
    `5. \`node tools/render.mjs frames 0-${last}\`, about two minutes. Then \`bash tools/finish.sh "${title.replace(/["$`\\]/g, "")}"\` and look at \`out/qa_sheet.jpg\`.`,
    `   A frozen or black stretch is a fault to fix. If the drawing changes after that, delete the frames it changes and draw them again.`,
    `6. Copy the finished film to \`out/${outName}\` if it has another name. Leave \`frames/\` where it is.`,
    ...ending,
    ``,
    `## Rules`,
    ``,
    `- Between frames 0 and ${frames - quiet} something is always moving. No real living people, no brand marks.`,
    ...captions,
    `- \`titles\` sit at \`y\` 0.24 unless you say otherwise, clear of that strip. Never two of them, or a title and a number, at once.`,
  ].join("\n");
}

/** The first thing said to it, in place of being pointed at the cartoon skill. */
export const LESSON_START = [
  `Build the 3D explainer that BRIEF.md in this folder describes, and render it to a finished video.`,
  ``,
  `Read BRIEF.md first; it says what is already done and what is left. No skill is needed: everything is in this folder.`,
];
