/**
 * A finished cartoon again, in 16:9.
 *
 * Nothing is written, spoken or planned a second time. The page that drew the
 * film draws any frame from its number alone, and it is still in the work
 * folder, so the wide film is that same page with its size changed: the same
 * world, the same timings, the same cameras, with more of the set on either
 * side. The sound is copied off the finished film. No tokens are spent.
 *
 * It works in a folder of its own under the film's, so nothing here can touch
 * what the tall film was made from. Stopped part way, the frames stay there
 * and asking again draws only the missing ones.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, readlink, rename, rm, stat, symlink } from "node:fs/promises";
import path from "node:path";
import type { CartoonRequest, CartoonResult } from "./cartoon.ts";
import { framesSaid } from "./cartoonCost.ts";
import { cutOf, findFrames } from "./cartoonLanguages.ts";
import { workFolder } from "./cartoonResume.ts";
import { canTurn, SIZE, turnWide } from "./cartoonShape.ts";
import { FPS, writeCaptions, type Timed } from "./cartoonVoice.ts";
import { CARTOON_DIR, CARTOON_KIT, FONT_DIR } from "./config.ts";
import { bundle, BundleError } from "./bundle.ts";
import { canRedraw, drawFrames, planFile } from "./cutout.ts";
import { from3dKit, styleOf } from "./cutoutLook.ts";
import { drawAgain } from "./explain3d.ts";
import { deliver, wasMade } from "./deliver.ts";
import { readJson, writeJson } from "./dub.ts";
import { duration, ffmpeg } from "./ffmpeg.ts";
import { wasPaused } from "./jobs.ts";
import type { Log } from "./skill.ts";

type Film = CartoonResult & { request?: CartoonRequest };

export const wideId = (id: string) => `${id}-wide`;
const metaFile = (id: string) => path.join(CARTOON_DIR, `${id}.json`);
const isId = (id: string) => /^[A-Za-z0-9_-]+$/.test(id);

/** Whether a finished film can still be drawn again. */
export function canDrawWide(id: string): boolean {
  const work = workFolder(id);
  if (isId(id) && canRedraw(work)) return true;
  return (
    isId(id) &&
    existsSync(path.join(work, "web", "main.ts")) &&
    existsSync(path.join(work, "web", "story.ts")) &&
    existsSync(path.join(work, "work", "phrases.json"))
  );
}

/** Every finished tall version of one film, the drawn one first. */
async function versionsOf(id: string): Promise<Film[]> {
  const first = await readJson<Film>(metaFile(id));
  if (!first?.file) throw new Error("There is no such cartoon in the library.");
  const others: Film[] = [];
  for (const name of (await readdir(CARTOON_DIR)).filter((n) => n.startsWith(`${id}-`) && n.endsWith(".json")).sort()) {
    const one = await readJson<Film>(path.join(CARTOON_DIR, name));
    if (one?.file && one.set === id && one.id !== id && one.shape !== "wide") others.push(one);
  }
  return [first, ...others].filter((one) => existsSync(path.join(CARTOON_DIR, one.file)));
}

/** One older than its film has the voice the film had before. */
const madeWide = async ({ id, created }: Film): Promise<CartoonResult | null> => {
  const was = await readJson<CartoonResult>(metaFile(wideId(id)));
  return was?.file && was.created >= created && wasMade(path.join(CARTOON_DIR, was.file)) ? was : null;
};

const frameName = (n: number) => `f${String(n).padStart(4, "0")}.jpg`;

/**
 * Which drawn frame each frame of another language shows.
 *
 * Read off the links that version was cut from, not worked out again: they
 * are the answer the finished film was made with.
 */
export async function orderOf(cut: string): Promise<number[]> {
  const names = (await readdir(cut).catch(() => [] as string[])).filter((n) => /^f\d+\.jpg$/.test(n)).sort();
  const order: number[] = [];
  for (const name of names) {
    const from = /f(\d+)\.jpg$/.exec(await readlink(path.join(cut, name)).catch(() => ""));
    if (!from) return [];
    order.push(Number(from[1]));
  }
  return order;
}

/** The film's page, its size changed, in a folder of its own. */
async function setUp(work: string, wide: string): Promise<void> {
  if (existsSync(path.join(wide, "web", "bundle.js"))) return;
  const main = await readFile(path.join(work, "web", "main.ts"), "utf8");
  if (!canTurn(main)) throw new Error("This film's page was changed too much to be drawn wide.");
  const making = `${wide}.new`;
  await rm(making, { recursive: true, force: true });
  await mkdir(making, { recursive: true });
  await cp(path.join(work, "web"), path.join(making, "web"), { recursive: true });
  // The kit's own renderer, not the film's copy, which may be from before it
  // could use the graphics chip.
  await cp(path.join(CARTOON_KIT, "tools"), path.join(making, "tools"), { recursive: true });
  await symlink(path.join(CARTOON_KIT, "node_modules"), path.join(making, "node_modules"), "junction"); // the kind of link Windows lets anybody make
  // A 3D explainer reads the times of its lines from beside its page.
  if (existsSync(path.join(work, "work", "phrases.json"))) {
    await mkdir(path.join(making, "work"));
    await cp(path.join(work, "work", "phrases.json"), path.join(making, "work", "phrases.json"));
    for (const name of ["words.json", "voice.json"]) if (existsSync(path.join(work, "work", name))) await cp(path.join(work, "work", name), path.join(making, "work", name));
  }
  await turnWide(path.join(making, "web"));
  await bundle(path.join(making, "web", "main.ts"), path.join(making, "web", "bundle.js"), { esm: true }).catch((e: Error) => {
    throw e instanceof BundleError ? new Error(`Putting the page together failed: ${e.message.slice(0, 300)}`) : e;
  });
  await rename(making, wide);
}

function run(
  cmd: string,
  args: string[],
  cwd: string,
  what: string,
  { signal, env, line }: { signal?: AbortSignal; env?: Record<string, string>; line?: (text: string) => void } = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Cancelled."));
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    // Asked, not killed: the renderer closes its browser on the way out.
    const stop = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", stop, { once: true });
    let tail = "";
    let rest = "";
    child.stderr.on("data", (d: Buffer) => (tail = (tail + d.toString()).slice(-2000)));
    child.stdout.on("data", (d: Buffer) => {
      const got = (rest + d.toString()).split("\n");
      rest = got.pop() ?? "";
      for (const one of got) line?.(one);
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

/**
 * Draw a finished film again in 16:9, in every language it has.
 *
 * Asked twice it makes only what is missing, so it is also how one that was
 * stopped is carried on.
 */
export async function makeWide(id: string, log: Log = () => {}, signal?: AbortSignal): Promise<CartoonResult> {
  if (!isId(id)) throw new Error("That is not a cartoon id.");
  const versions = await versionsOf(id);
  const [film] = versions;
  if (!film || film.id !== id) throw new Error("The finished video is not in the library any more.");
  if (film.shape === "wide") throw new Error("This cartoon is 16:9 already.");

  const made = new Map<string, CartoonResult>();
  for (const one of versions) {
    const was = await madeWide(one);
    if (was) made.set(one.id, was);
  }
  const todo = versions.filter((one) => !made.has(one.id));
  const all = () => ({ ...film, also: [...versions.slice(1), ...versions.flatMap((one) => made.get(one.id) ?? [])] });
  if (!todo.length) return all();

  if (!canDrawWide(id)) {
    throw new Error("The world this cartoon was drawn from is not on this computer any more, so it cannot be drawn again in 16:9.");
  }
  const work = workFolder(id);
  const wide = path.join(work, "wide");
  if (styleOf(film) === "cutout") {
    log("");
    log(`── ${film.title}: the same film in 16:9`);
    for (const one of todo) {
      // Each language has a voice and signs of its own, so each is drawn.
      const from = cutOf(work, id, one.id);
      const frames = path.join(wide, `${one.id}-frames`);
      const words = path.join(from, "work", "words.json");
      try {
        await drawFrames({
          plan: planFile(work), timing: path.join(from, "work", "phrases.json"), into: frames, shape: "wide",
          captions: film.request?.captions === false ? "off" : film.request?.captionsAt ?? "bottom",
          voice: one.voice && path.join(CARTOON_DIR, one.voice), words: existsSync(words) ? words : undefined, log, signal,
        });
        log(`Encoding the 16:9 version${one.language ? ` in ${one.language}` : ""}…`);
        made.set(one.id, await encode(one, film, work, wide, log, signal, frames));
        await rm(frames, { recursive: true, force: true });
      } catch (e) {
        if (signal?.aborted && wasPaused(signal))
          throw new Error("Paused before the 16:9 version was done. Make the 16:9 version of this film again and it carries on from there.");
        if (signal?.aborted || one.id === id) throw e;
        log(`  the ${one.language ?? "other"} one did not come out: ${(e as Error).message}`);
      }
    }
    if (versions.every((one) => made.has(one.id))) await rm(wide, { recursive: true, force: true });
    return all();
  }
  // A 3D film in another language has its own words in the picture, or lips that follow its own voice, so its wide one is drawn for itself.
  const has = styleOf(film) === "toon3d" ? "phrases.json" : "words.json";
  const own = from3dKit(film) ? todo.filter((one) => existsSync(path.join(cutOf(work, id, one.id), "work", has)) && cutOf(work, id, one.id) !== work) : [];
  const drawOwn = async () => {
    for (const one of own) {
      const page = path.join(wide, `${one.id}-page`);
      try {
        const drawn = await drawAgain({ work, from: cutOf(work, id, one.id), page, shape: "wide", log, signal });
        log(`Encoding the 16:9 version${one.language ? ` in ${one.language}` : ""}…`);
        made.set(one.id, await encode(one, film, work, wide, log, signal, drawn));
        await rm(page, { recursive: true, force: true });
      } catch (e) {
        if (signal?.aborted && wasPaused(signal))
          throw new Error("Paused before the 16:9 version was done. Make the 16:9 version of this film again and it carries on from there.");
        if (signal?.aborted || one.id === id) throw e;
        log(`  the ${one.language ?? "other"} one did not come out: ${(e as Error).message}`);
      }
    }
    if (versions.every((one) => made.has(one.id))) await rm(wide, { recursive: true, force: true });
    return all();
  };
  const cuts = todo.filter((one) => !own.includes(one));
  if (!cuts.length) return drawOwn();
  const { w, h } = SIZE.wide;
  // The frames the tall film was encoded from, so the sound fits exactly.
  const total =
    (await findFrames(work).catch(() => null))?.count ??
    (await readJson<{ frames: number }>(path.join(work, "work", "phrases.json")))?.frames ??
    0;
  if (!total) throw new Error("There is no telling how long this film is, so it cannot be drawn again.");

  log("");
  log(`── ${film.title}: the same film in 16:9`);
  log(`Drawing it at ${w}x${h}: ${total} frames. The script, voice, music and sounds are kept as they are.`);
  await setUp(work, wide);

  const frames = path.join(wide, "frames");
  const count = async () => (await readdir(frames).catch(() => [] as string[])).filter((n) => /^f\d+\.jpg$/.test(n)).length;
  const before = await count();
  if (before) log(`  ${before} of them are drawn already.`);
  let said = Date.now();
  let telling = false;
  try {
    await run(process.execPath, ["tools/render.mjs", "frames", `0-${total - 1}`], wide, "The drawing", {
      signal,
      env: { RESUME: "1", DRAW_ON: "gpu" },
      line: (text) => {
        if (/^(drawing on|no graphics)/.test(text)) log(`  ${text}`);
        if (telling || Date.now() - said < 10_000) return;
        telling = true;
        void count().then((n) => {
          const now = framesSaid(n, total);
          if (now && !signal?.aborted) log(`  …still ${now} (16:9)`);
          said = Date.now();
          telling = false;
        });
      },
    });
  } catch (e) {
    if (signal?.aborted && wasPaused(signal)) {
      throw new Error(
        `Paused with ${await count()} of ${total} frames of the 16:9 version drawn. They are kept: ` +
          `make the 16:9 version of this cartoon again and it carries on from there.`,
      );
    }
    throw e;
  }
  const drawn = await count();
  if (drawn < total) throw new Error(`Only ${drawn} of ${total} frames were drawn. Ask again to draw the rest.`);

  for (const one of cuts) {
    log(`Encoding the 16:9 version${one.language ? ` in ${one.language}` : ""}…`);
    try {
      made.set(one.id, await encode(one, film, work, wide, log, signal));
    } catch (e) {
      // The drawn one is the film. Another language is not worth losing it for.
      if (signal?.aborted || one.id === id) throw e;
      log(`  the ${one.language ?? "other"} one did not come out: ${(e as Error).message}`);
    }
  }
  if (own.length) return drawOwn();
  // About a gigabyte, and minutes to draw again. Kept only while there is
  // something left to make from it.
  if (versions.every((one) => made.has(one.id))) await rm(wide, { recursive: true, force: true });
  return all();
}

async function encode(
  one: Film,
  film: Film,
  work: string,
  wide: string,
  log: Log,
  signal?: AbortSignal,
  /** Frames drawn for this language alone. */
  drawn?: string,
): Promise<CartoonResult> {
  const from = cutOf(work, film.id, one.id);
  const into = path.join(wide, "cut", one.id);
  await rm(into, { recursive: true, force: true });
  await mkdir(into, { recursive: true });

  let pictures = drawn ?? path.join(wide, "frames");
  if (from !== work && !drawn) {
    const order = await orderOf(path.join(from, "frames"));
    if (!order.length) throw new Error("how it was cut is not saved any more");
    const cut = path.join(into, "frames");
    await mkdir(cut);
    for (const [i, n] of order.entries()) await symlink(path.join(pictures, frameName(n)), path.join(cut, frameName(i)));
    pictures = cut;
  }

  // Words on the wide one when there are words on the tall one, laid out for
  // this shape and timed to the same voice.
  const words: string[] = [];
  if (existsSync(path.join(from, "work", "captions.ass"))) {
    const timing = await readJson<{ duration: number; phrases: Timed[] }>(path.join(from, "work", "phrases.json"));
    if (!timing?.phrases?.length) throw new Error("the times of its captions are not saved any more");
    const phrases = timing.phrases.map((p) => ({ ...p, spoken: p.spoken ?? p.end - p.start }));
    await writeCaptions(into, { file: "", seconds: timing.duration, phrases }, {
      position: film.request?.captionsAt ?? "bottom",
      shape: "wide",
      language: one.language,
      words: film.request?.captions !== false,
    });
    const safe = (file: string) => file.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
    words.push("-vf", `ass=filename=${safe(path.join(into, "work", "captions.ass"))}:fontsdir=${safe(FONT_DIR)}`);
  }

  const id = wideId(one.id);
  const file = `${id}.mp4`;
  const done = path.join(into, file);
  await ffmpeg(
    [
      "-framerate", String(FPS), "-i", path.join(pictures, "f%04d.jpg"),
      "-i", path.join(CARTOON_DIR, one.file),
      "-map", "0:v", "-map", "1:a", ...words,
      "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.2",
      "-c:a", "copy", "-movflags", "+faststart", "-metadata", `title=${one.title}`,
      done,
    ],
    "encode the 16:9 version",
    signal,
  );
  const seconds = await duration(done);
  if (Math.abs(seconds - one.seconds) > 1) {
    throw new Error(`it came out ${seconds.toFixed(1)}s long and the film is ${one.seconds.toFixed(1)}s`);
  }
  await rename(done, path.join(CARTOON_DIR, file));
  const { size } = await stat(path.join(CARTOON_DIR, file));

  // What it cost belongs to the drawing it was made from; this cost nothing.
  const { request, spent: _spent, also: _also, saved: _saved, covers: _covers, ...rest } = one;
  const result: CartoonResult = { ...rest, id, file, seconds, bytes: size, created: Date.now(), set: film.id, shape: "wide" };
  const saveTo = film.request?.saveTo?.trim();
  if (saveTo) result.saved = await deliver(saveTo, CARTOON_DIR, { title: `${one.title} 16x9`, file }, log);
  await writeJson(metaFile(id), { ...result, request });
  log(`Done: ${file} — ${seconds.toFixed(1)}s`);
  return result;
}

/**
 * The wide version of a film that was asked for in both shapes.
 *
 * The film is finished and saved by now, so nothing here may lose it: what
 * goes wrong is said, and the page still offers to make the wide one.
 */
export async function wideToo(film: CartoonResult, log: Log, signal?: AbortSignal): Promise<CartoonResult> {
  if (film.shape === "wide") return film;
  try {
    return await makeWide(film.id, log, signal);
  } catch (e) {
    log(`  the 16:9 version is not made yet: ${(e as Error).message}`);
    log(`  the 9:16 film is finished and saved`);
    return film;
  }
}
