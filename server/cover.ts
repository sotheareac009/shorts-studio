/**
 * The covers a video is posted with, made when the video is.
 *
 * A cover is a picture with a few large words on it. The words are set here,
 * by a browser, because the drawing model cannot spell Khmer; the picture is
 * one that was staged for it (kit/cartoon/tools/cover.sh, asked for in the
 * brief) or, failing that, the best frame of the film. Frames on disk have no
 * captions in them: those go on in the encode.
 *
 * TikTok shows a 3:4 piece of a cover on the profile and Facebook the whole
 * 9:16. So there is one picture, laid out for the piece both show, and the
 * TikTok file is that piece cut out.
 *
 * **It is never allowed to fail the film.** What goes wrong is a line in the log.
 */
import { existsSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { intoWords } from "./captions.ts";
import { workFolder } from "./cartoonResume.ts";
import type { Shape } from "./cartoonShape.ts";
import { CARTOON_DIR, FONT_DIR } from "./config.ts";
import { readJson, writeJson } from "./dub.ts";
import { duration, ffmpeg } from "./ffmpeg.ts";
import { askJson } from "./llm.ts";
import { Shutter } from "./motion/chrome.ts";
import type { Log } from "./skill.ts";

/** Names beside the video. A tall one has the first two, a wide one the last. */
export interface Covers {
  tiktok?: string;
  reel?: string;
  wide?: string;
  /** When, so a page does not show an older one from its memory. */
  made: number;
}

export interface Words {
  lines: string[];
  badge?: string;
}

/** Which side the badge is on, or that there is no room for one. */
type Side = "left" | "right" | "none";

/** What was decided for a film, kept so its other versions get the same. */
interface Choice {
  frame: number;
  drop: number;
  side?: Side;
  words: Record<string, Words>;
}

/** The part of a 1080x1920 cover TikTok's file is cut from: 3:4. */
export const CUT = { top: 220, height: 1440 };
/** Where the words go, on the tall one and on the wide one. */
export const WORDS_AT = { tall: { top: 240, bottom: 700 }, wide: { top: 40, bottom: 430 } };
const MOST_STILLS = 24;

// ── the picture ─────────────────────────────────────────────────────────────

/** What whoever draws the film is told about staging the cover. */
export function coverRules(shape: Shape): string[] {
  const wide = shape === "wide";
  const at = WORDS_AT[shape];
  return [
    ``,
    `## The cover, once the film is finished`,
    ``,
    `Only after the finished film is in \`out/\`. It is one still picture, staged to make somebody stop scrolling:`,
    `the whole idea of the film at a glance. It does not have to be a moment from the film.`,
    ``,
    `1. \`bash tools/cover.sh\` makes \`cover/web\`, a copy of the page. Change **only** that copy. \`web/\`, \`frames/\` and`,
    `   \`out/\` stay exactly as they are, because the film may be drawn again from them.`,
    `2. Stage it there: replace what one frame shows with a camera, people and props of its own.`,
    `3. \`bash tools/cover.sh 0\` (or another frame number) draws it into \`cover/cover.jpg\`. Look at it, fix it, and stop`,
    `   after three tries at most: one good picture, not a second film.`,
    ``,
    `- One or two people, large and close, from the knees or the waist up, with big readable feelings: shock beside delight.`,
    `  A film with nobody in it shows its main thing large instead.`,
    `- The thing the story turns on is big and clear behind or between them. Contrast is the hook: what should not be together.`,
    `- If the story is at a festival or a season, dress the picture for it.`,
    `- ${wide
      ? `Words go across the top later, y ${at.top} to ${at.bottom} of 1080: only sky or plain background there. Faces between y 450 and 1000.`
      : `Words go on later, between y ${at.top} and ${at.bottom} of 1920: only sky or plain background there. Every face, hats included, between y 960 and 1440, and nothing important below 1600. A small red sticker may go at the right, y 740 to 900.`}`,
    `- Bright, saturated and simple: it is seen two centimetres wide. No letters, no title, no captions, no "The End".`,
  ];
}

/** `count` places spread evenly over `total`, the first and the last a little way in. */
export const spread = (total: number, count = MOST_STILLS): number[] => {
  const n = Math.max(0, Math.min(total, count));
  return Array.from({ length: n }, (_, i) => Math.min(total - 1, Math.floor(((i + 0.5) / n) * total)));
};

const isFrame = (name: string) => /^f\d+\.jpg$/.test(name);
const framesIn = async (dir: string) => (await readdir(dir).catch(() => [] as string[])).filter(isFrame).sort().map((name) => path.join(dir, name));

/** Keeps a few frames of a film whose drawing is about to be cleared away. */
export async function keepStills(work: string): Promise<void> {
  const all = await framesIn(path.join(work, "frames"));
  const into = path.join(work, "cover", "stills");
  await rm(into, { recursive: true, force: true });
  await mkdir(into, { recursive: true });
  for (const n of spread(all.length)) await cp(all[n], path.join(into, path.basename(all[n])), { dereference: true });
}

/** Stills out of a finished video, for one with no frames left. Its captions are in them. */
async function fromVideo(video: string, into: string): Promise<string[]> {
  const long = await duration(video);
  await mkdir(into, { recursive: true });
  await ffmpeg(["-i", video, "-vf", `fps=${(MOST_STILLS / long).toFixed(5)}`, "-frames:v", String(MOST_STILLS), "-q:v", "2", path.join(into, "f%04d.jpg")], "take stills for the cover");
  return framesIn(into);
}

// ── the words ───────────────────────────────────────────────────────────────

const Said = z.object({
  frame: z.coerce.number().catch(1),
  drop: z.coerce.number().catch(0),
  side: z.enum(["left", "right", "none"]).catch("right"),
  covers: z.array(z.object({ lines: z.array(z.string().trim().min(1)).min(1).max(2), badge: z.string().trim().nullish() })),
});

/** A title in at most three even lines, for when nobody could be asked. */
export function titleLines(title: string): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean).flatMap((part) => intoWords(part).map((word, i) => (i ? word : ` ${word}`)));
  const long = (text: string) => [...text.trim()].length;
  const want = Math.max(10, Math.ceil(long(words.join("")) / 3));
  const lines: string[] = [""];
  for (const word of words) {
    if (lines.length < 3 && lines.at(-1)!.trim() && long(lines.at(-1)! + word) > want) lines.push("");
    lines[lines.length - 1] += word;
  }
  return lines.map((line) => line.trim()).filter(Boolean);
}

async function decide(ask: { versions: { language: string; title: string; script: string }[]; sheet?: Buffer; stills: number }): Promise<Choice> {
  const { versions, sheet, stills } = ask;
  const got = await askJson(
    [
      `Write the few large words that go on the cover picture of a short video, the kind that makes somebody stop scrolling.`,
      ``,
      ...versions.flatMap((one, i) => [`Version ${i + 1}, in ${one.language}. Title: ${one.title}`, one.script, ``]),
      `For each version, in its own language and spelled correctly:`,
      `- "lines": two short lines, one to three words each, at most about 12 letters a line. The most surprising thing in the story, said plainly or`,
      `  asked as a question. Not the whole title, and never how it ends. Only what the story really says.`,
      `- "badge": a sticker of at most 6 characters that makes the surprise bigger, such as a number, a price or a temperature the story gives. "" when it has none.`,
      ...(sheet
        ? [
            ``,
            `The picture is ${stills} numbered stills from the film. Choose the one for the cover: large faces with a strong feeling, beside the`,
            `strange thing the story is about when one still has both. Only a film with nobody in it gets a thing alone. It has to be clear when very small. The words will cover the band from 12% to 37% of the height, so nothing important may be there.`,
            `- "frame": its number.`,
            `- "side": the badge goes at 39% to 47% of the height, against the left or the right edge, a third of the width. "left" or "right", whichever`,
            `  covers no face there after the move, or "none" when both would.`,
            `- "drop": how far down to move that picture to free the band, from 0 to 0.25 of its height. 0 when the band is free already.`,
          ]
        : []),
      ``,
      `Answer as JSON: {${sheet ? `"frame": 1, "drop": 0, "side": "right", ` : ""}"covers": [{"lines": ["…", "…"], "badge": "…"}]}, exactly ${versions.length} in "covers", in the same order.`,
    ].join("\n"),
    Said.refine((one) => one.covers.length === versions.length, { message: `there must be exactly ${versions.length} covers` }),
    { timeoutMs: 4 * 60_000, ...(sheet ? { pictures: [{ type: "image/jpeg" as const, data: sheet.toString("base64") }] } : {}) },
  );
  return {
    frame: Math.max(0, Math.min(stills - 1, Math.round(got.frame) - 1)),
    drop: Math.max(0, Math.min(0.25, got.drop)),
    side: got.side,
    words: Object.fromEntries(versions.map((one, i) => [one.language, { lines: got.covers[i].lines, ...(got.covers[i].badge ? { badge: got.covers[i].badge! } : {}) }])),
  };
}

// ── putting them together ───────────────────────────────────────────────────

const safe = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const url = (file: string) => safe(pathToFileURL(file).href);

/** The page a cover is photographed from. `zoom` cuts the captions off the bottom of a picture that has them. */
export function coverPage(picture: string, { lines, badge }: Words, shape: Shape, { drop = 0, zoom = 1, side = "right" }: { drop?: number; zoom?: number; side?: Side } = {}): string {
  const wide = shape === "wide";
  const { w, h } = wide ? { w: 1920, h: 1080 } : { w: 1080, h: 1920 };
  const at = WORDS_AT[shape];
  const biggest = wide ? 210 : 220;
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:K;src:url("${url(path.join(FONT_DIR, "KantumruyPro-Variable.ttf"))}");font-weight:100 700}
*{box-sizing:border-box}
body{margin:0;width:${w}px;height:${h}px;position:relative;overflow:hidden;background:#0a0a3a}
.back,.pic,.shade{position:absolute;inset:0}
.back{background:url("${url(picture)}") top/cover;filter:blur(40px);transform:scale(1.15)}
.pic{top:${Math.round(drop * h)}px;background:url("${url(picture)}") top center/${(100 * zoom).toFixed(1)}% auto no-repeat;height:${h}px${drop ? ";-webkit-mask-image:linear-gradient(transparent,#000 160px)" : ""}}
.shade{background:linear-gradient(#0a0a3ab0,#0a0a3a80 ${wide ? 34 : 26}%,#0a0a3a00 ${wide ? 50 : 38}%)}
.words{position:absolute;left:0;right:0;top:${at.top}px;height:${at.bottom - at.top}px;display:flex;flex-direction:column;align-items:center;justify-content:center;transform:rotate(-3deg)}
.line{font:700 ${biggest}px/1.08 K,sans-serif;white-space:nowrap;color:#fff;paint-order:stroke fill;-webkit-text-stroke:34px #1a0524;stroke-linejoin:round;text-shadow:0 10px 0 #1a0524}
.line:last-child:not(:first-child){color:#ffd62e}
.badge{position:absolute;${side === "left" ? "left" : "right"}:44px;top:${wide ? 470 : 752}px;transform:rotate(${side === "left" ? -7 : 7}deg);background:#f0222c;border:10px solid #1a0524;outline:9px solid #fff;outline-offset:-19px;border-radius:40px;padding:14px 38px;font:700 100px/1.15 K,sans-serif;color:#fff;box-shadow:0 10px 0 #1a0524;white-space:nowrap}
</style><div class="back"></div><div class="pic"></div><div class="shade"></div>
<div class="words">${lines.map((line) => `<div class="line">${safe(line)}</div>`).join("")}</div>
${badge && side !== "none" ? `<div class="badge">${safe(badge)}</div>` : ""}
<script>
window.fitAll = () => {
  const lines = [...document.querySelectorAll(".line")], room = ${at.bottom - at.top}, wide = ${w - 120};
  const most = Math.min(${biggest}, room / lines.length / 1.02);
  lines.forEach((line, i) => {
    let size = i ? most * 0.84 : most;
    line.style.fontSize = size + "px";
    // offsetWidth, which the tilt does not change.
    if (line.offsetWidth > wide) line.style.fontSize = size * wide / line.offsetWidth + "px";
  });
};
</script>`;
}

/** Photograph one cover, into the one file or the two its shape has. */
async function shoot(ask: { picture: string; words: Words; shape: Shape; drop?: number; zoom?: number; side?: Side; dir: string; name: string }): Promise<Covers> {
  const { picture, words, shape, dir, name } = ask;
  const wide = shape === "wide";
  const tmp = await mkdtemp(path.join(tmpdir(), "cover-"));
  const camera = new Shutter();
  try {
    const page = path.join(tmp, "cover.html");
    await writeFile(page, coverPage(picture, words, shape, ask));
    await camera.open(pathToFileURL(page).href, wide ? 1920 : 1080, wide ? 1080 : 1920);
    // Large type is painted in pieces, and a photograph taken at once can miss some of them.
    await camera.eval("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 250))))", true);
    const whole = path.join(tmp, "cover.png");
    await writeFile(whole, await camera.shoot("png"));
    const save = (file: string, ...how: string[]) => ffmpeg(["-i", whole, ...how, "-frames:v", "1", "-q:v", "2", "-pix_fmt", "yuvj420p", path.join(dir, file)], "save the cover");
    if (wide) {
      await save(`${name}-cover-wide.jpg`);
      return { wide: `${name}-cover-wide.jpg`, made: Date.now() };
    }
    await save(`${name}-cover-reel.jpg`);
    await save(`${name}-cover-tiktok.jpg`, "-vf", `crop=1080:${CUT.height}:0:${CUT.top}`);
    return { tiktok: `${name}-cover-tiktok.jpg`, reel: `${name}-cover-reel.jpg`, made: Date.now() };
  } finally {
    await camera.close();
    await rm(tmp, { recursive: true, force: true });
  }
}

/** The stills on one numbered sheet, for choosing between. */
async function sheetOf(stills: string[], shape: Shape): Promise<Buffer> {
  const [w, h, across] = shape === "wide" ? [320, 180, 4] : [200, 356, 8];
  const tmp = await mkdtemp(path.join(tmpdir(), "cover-"));
  const camera = new Shutter();
  try {
    const page = path.join(tmp, "sheet.html");
    await writeFile(page, `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#000;display:flex;flex-wrap:wrap}div{position:relative;width:${w}px;height:${h}px}img{width:100%;height:100%}b{position:absolute;left:0;top:0;background:#ff0;color:#000;font:700 28px Arial;padding:0 8px}</style>${
      stills.map((file, i) => `<div><img src="${url(file)}"><b>${i + 1}</b></div>`).join("")}`);
    await camera.open(pathToFileURL(page).href, w * across, h * Math.ceil(stills.length / across));
    return await camera.shoot("jpeg", 85);
  } finally {
    await camera.close();
    await rm(tmp, { recursive: true, force: true });
  }
}

const NAMED = { tiktok: "TikTok cover", reel: "Reels cover", wide: "16x9 cover" } as const;

/** Put them in the folder the person's own copy of the video went to. */
export async function handOver(covers: Covers, from: string, folder: string | undefined): Promise<void> {
  if (!folder || !existsSync(folder)) return;
  for (const [kind, called] of Object.entries(NAMED) as [keyof typeof NAMED, string][]) {
    const file = covers[kind];
    if (file && existsSync(path.join(from, file))) await copyFile(path.join(from, file), path.join(folder, `${path.basename(folder)} - ${called}.jpg`));
  }
}

/** Every file a video's covers can be, for throwing them away with it. */
export const coverFiles = (name: string): string[] => ["tiktok", "reel", "wide"].map((kind) => `${name}-cover-${kind}.jpg`);

// ── a film ──────────────────────────────────────────────────────────────────

/** As much of a film as this needs. */
interface Film {
  id: string;
  title: string;
  file: string;
  script: string;
  language?: string;
  shape?: Shape;
  saved?: string;
  covers?: Covers;
}

const languageOf = (one: Film) => one.language ?? "Khmer";
const has = (one: Film) => !!one.covers && Object.values(one.covers).some((file) => typeof file === "string" && existsSync(path.join(CARTOON_DIR, file)));

/**
 * Covers for every version of a film that has none, or for all of them again.
 *
 * The film is finished and saved before this is asked, and comes back as it
 * was if anything here goes wrong.
 */
export async function coverFilm<T extends Film & { also?: T[] }>(film: T, log: Log, signal?: AbortSignal, again = false): Promise<T> {
  const all: T[] = [film, ...(film.also ?? [])];
  const todo = again ? all : all.filter((one) => !has(one));
  if (!todo.length || signal?.aborted) return film;
  const dir = path.join(workFolder(film.id), "cover");
  const loose = await mkdtemp(path.join(tmpdir(), "cover-"));
  const made = new Map<string, Covers>();
  try {
    log("");
    log("Making the cover…");
    await mkdir(dir, { recursive: true });
    const main = film.shape ?? "tall";
    const staged = path.join(dir, "cover.jpg");
    const isStaged = existsSync(staged);
    // Its frames, the few that were kept of them, or the video itself.
    let stills = await framesIn(path.join(workFolder(film.id), "frames"));
    let clean = true;
    if (stills.length) stills = spread(stills.length).map((n) => stills[n]);
    else stills = await framesIn(path.join(dir, "stills"));
    if (!stills.length) {
      stills = await fromVideo(path.join(CARTOON_DIR, film.file), path.join(loose, "main"));
      clean = false;
    }
    if (!stills.length && !isStaged) throw new Error("there is no picture to make it from");

    // One still is chosen for whichever versions the staged picture does not fit.
    const choosing = stills.length > 0 && (!isStaged || todo.some((one) => (one.shape ?? "tall") !== main));
    const file = path.join(dir, "choice.json");
    const kept = again ? null : await readJson<Choice>(file);
    let choice = kept && todo.every((one) => kept.words[languageOf(one)]) ? kept : null;
    if (!choice) {
      const versions = [...new Map(all.map((one) => [languageOf(one), one])).values()].map((one) => ({ language: languageOf(one), title: one.title, script: one.script }));
      try {
        choice = await decide({ versions, sheet: choosing ? await sheetOf(stills, main) : undefined, stills: stills.length });
        await writeJson(file, choice);
      } catch (e) {
        if (signal?.aborted) return film;
        log(`  its words could not be written, so it has the title: ${(e as Error).message}`);
        choice = { frame: Math.floor(stills.length / 3), drop: 0.12, words: Object.fromEntries(versions.map((one) => [one.language, { lines: titleLines(one.title) }])) };
      }
    }

    for (const one of todo) {
      if (signal?.aborted) break;
      const shape = one.shape ?? "tall";
      const own = shape === main;
      let picture = own && isStaged ? staged : stills[choice.frame];
      // The wide pictures of a tall film are not kept, so they come out of its video.
      if (!own) picture = (await fromVideo(path.join(CARTOON_DIR, one.file), path.join(loose, one.id)))[choice.frame] ?? picture;
      const captioned = own ? !isStaged && !clean : true;
      made.set(one.id, await shoot({
        picture, words: choice.words[languageOf(one)], shape, dir: CARTOON_DIR, name: one.id,
        side: own && isStaged ? "right" : choice.side, drop: own && !isStaged ? choice.drop : 0, zoom: captioned && shape === "wide" ? 1.28 : 1,
      }));
      const covers = made.get(one.id)!;
      const meta = path.join(CARTOON_DIR, `${one.id}.json`);
      const was = await readJson<T>(meta);
      if (was) await writeJson(meta, { ...was, covers });
      await handOver(covers, CARTOON_DIR, one.saved).catch((e: Error) => log(`  not copied to your folder: ${e.message}`));
      log(`  ${Object.entries(covers).filter(([kind]) => kind !== "made").map(([, name]) => name).join(", ")}`);
    }
  } catch (e) {
    log(`No cover this time: ${(e as Error).message}`);
  } finally {
    await rm(loose, { recursive: true, force: true });
  }
  const give = (one: T): T => (made.has(one.id) ? { ...one, covers: made.get(one.id)! } : one);
  return { ...give(film), ...(film.also ? { also: film.also.map(give) } : {}) };
}

// ── a short ─────────────────────────────────────────────────────────────────

/** Covers for a short, out of the pictures its scenes were made from. */
export async function coverShort(ask: { pictures: string[]; title: string; script: string; language: string; dir: string; name: string }, log: Log, signal?: AbortSignal): Promise<Covers | undefined> {
  const all = ask.pictures.filter((file) => file && existsSync(file));
  if (!all.length || signal?.aborted) return undefined;
  try {
    const pictures = spread(all.length).map((n) => all[n]);
    let choice: Choice;
    try {
      choice = await decide({ versions: [{ language: ask.language, title: ask.title, script: ask.script }], sheet: await sheetOf(pictures, "tall"), stills: pictures.length });
    } catch (e) {
      if (signal?.aborted) return undefined;
      log(`  the cover's words could not be written, so it has the title: ${(e as Error).message}`);
      choice = { frame: 0, drop: 0, words: { [ask.language]: { lines: titleLines(ask.title) } } };
    }
    const covers = await shoot({ picture: pictures[choice.frame], words: choice.words[ask.language], shape: "tall", drop: choice.drop, side: choice.side, dir: ask.dir, name: ask.name });
    log(`Covers: ${covers.tiktok}, ${covers.reel}`);
    return covers;
  } catch (e) {
    log(`No cover this time: ${(e as Error).message}`);
    return undefined;
  }
}
