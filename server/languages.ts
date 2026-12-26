/**
 * One script, one video per language.
 *
 * The expensive parts of a short are the pictures (about forty seconds of
 * this Mac's GPU each) and the voice. Only the voice is language-specific, so
 * this renders the first language normally and then hands the pictures it
 * drew to every language after it. A second language therefore costs a
 * retelling and a soundtrack, not another video.
 *
 * One language failing is its own. A model that refuses a retelling, or a
 * voice engine that drops out halfway through the English, must not take the
 * Khmer video down with it — the failure is recorded against that language
 * and the rest carry on, exactly the way a batch treats one bad idea.
 */

import { wasMade } from "./deliver.ts";
import path from "node:path";
import { VIDEO_DIR } from "./config.ts";
import type { Script } from "./prompts.ts";
import { render, type RenderRequest, type RenderResult } from "./render.ts";
import { retell, sameLanguage } from "./retell.ts";
import * as scenes from "./scenes.ts";

/** A script the page already holds for one language, so it is not made twice. */
export interface SaidAlready {
  language: string;
  script: Script;
}

/**
 * What is already made of a short, filled in as it is made.
 *
 * Handed in by runs.ts, which writes it down, so that a short taken up again
 * starts from here instead of from nothing.
 */
export interface Kept {
  /** A batch's own script for the idea, once it is written. */
  script?: Script;
  /** The script in each language, as it was rendered. */
  scripts: Record<string, Script>;
  /** Whose spoken lines are whose. One a language, because a line spoken again replaces the last. */
  projects: Record<string, string>;
  /** Each scene's picture, by name. */
  shots: (string | undefined | null)[];
  /** The videos that are finished, by language. */
  made: Record<string, RenderResult>;
}

/** Finished, and not deleted from the library since. */
export const stillThere = (video: RenderResult | undefined) =>
  !!video?.file && wasMade(path.join(VIDEO_DIR, video.file));

/** Past this it is an afternoon of rendering and almost certainly a slip. */
export const MOST_LANGUAGES = 6;

/**
 * The languages worth rendering, out of whatever the page sent.
 *
 * Two things are being kept apart here. `spokenIn` is what the script in
 * hand is written in; the list is what videos are wanted. They are usually
 * the same language plus others, but they need not be: a script written in
 * Khmer can be asked for in English alone, and then no Khmer video is made.
 *
 * When the script's own language *is* wanted it goes first, because it is
 * the one that needs no retelling — so it is the one that draws the pictures
 * the rest borrow, and doing it first is what makes the rest cheap.
 *
 * Duplicates and blanks go. A list holding "Khmer" twice would render the
 * same video twice and fill the library with a pair nobody can tell apart.
 */
export function pickLanguages(list: unknown, spokenIn: string): string[] {
  const asked = (Array.isArray(list) ? list : [])
    .map((one) => String(one).trim())
    .filter(Boolean);
  const source = spokenIn.trim();
  const picked: string[] = [];
  // Spelled the way the script's own language is spelled, so "ខ្មែរ" asked
  // for against a "Khmer" script does not look like a different language in
  // the log, the label and the file.
  if (source && asked.some((one) => sameLanguage(one, source))) picked.push(source);
  for (const one of asked) {
    if (!picked.some((had) => sameLanguage(had, one))) picked.push(one);
  }
  // Nothing asked for is the script as it stands, not nothing at all.
  if (!picked.length) picked.push(source || "English");
  return picked.slice(0, MOST_LANGUAGES);
}

/** What the page is told as each language is made, so it can show a list. */
export interface LanguageStep {
  language: {
    index: number;
    total: number;
    name: string;
    state: "saying" | "rendering" | "done" | "failed";
    why?: string;
    /** What is said in it, once that is known. */
    script?: Script;
  };
  video?: RenderResult;
}

export interface LanguageSet {
  videos: RenderResult[];
  /** The languages that did not come out, and why — never silently dropped. */
  failed: { language: string; why: string }[];
}

export async function renderLanguages(
  request: RenderRequest & { languages?: string[]; scripts?: SaidAlready[] },
  id: string,
  log: (line: string) => void,
  signal?: AbortSignal,
  step: (data: unknown) => void = () => {},
  part: (index: number, total: number) => void = () => {},
  kept?: Kept & { save: () => Promise<void> },
): Promise<LanguageSet> {
  const spokenIn = request.language?.trim() || "English";
  const languages = pickLanguages(request.languages, spokenIn);
  const videos: RenderResult[] = [];
  const failed: LanguageSet["failed"] = [];

  if (languages.length > 1) {
    log(`${languages.length} languages: ${languages.join(", ")}. The pictures are drawn once.`);
  }

  // The pictures, once the first language has drawn them. Handed to every
  // language after it, so they are drawn once however many are asked for.
  let shared: (string | undefined)[] | undefined = request.images;
  if (kept?.shots.some(Boolean)) {
    // One at a time, so a picture that has gone is one picture to draw again.
    shared = await Promise.all(
      Array.from(kept.shots, (name) =>
        scenes.resolve([name ?? undefined]).then(([file]) => file, () => undefined),
      ),
    );
  }
  const heard = (data: unknown) => {
    const shot = data as Partial<scenes.SceneShot>;
    // Not a plain field drawn because a picture failed: that is worth another try.
    if (kept && typeof shot.index === "number" && shot.name && shot.source !== "gradient") {
      kept.shots[shot.index] = shot.name;
      void kept.save().catch(() => undefined);
    }
    step(data);
  };

  for (const [index, name] of languages.entries()) {
    if (signal?.aborted) throw new Error("Cancelled.");
    // The bar covers the whole set; see `part` in jobs.ts.
    part(index, languages.length);
    const only = languages.length === 1;
    const tell = (state: LanguageStep["language"]["state"], over: { why?: string; script?: Script } = {}, video?: RenderResult) =>
      step({ language: { index, total: languages.length, name, state, ...over }, video });

    try {
      const before = kept?.made[name];
      if (before && stillThere(before)) {
        videos.push(before);
        log(`  the ${name} video is already made`);
        tell("done", {}, before);
        continue;
      }
      if (!only) log(`── ${index + 1} of ${languages.length}: ${name}`);
      tell("saying");
      /*
       * The page's own copy wins.
       *
       * Every language's script is written and shown before a render
       * starts, so by the time one gets here it has been read and possibly
       * edited. Saying it again would throw that away and quietly render
       * words nobody approved. Retelling here is the fallback for a caller
       * that sends only one script — a batch, or an older page.
       */
      const held = request.scripts?.find((one) => sameLanguage(one.language, name));
      const script = held
        ? (log(`Using the ${name} script from the page`), held.script)
        : (kept?.scripts[name] ?? (await retell(request.script, spokenIn, name, log)));
      if (kept) {
        kept.scripts[name] = script;
        kept.projects[name] ??= request.project ?? scenes.newProject();
        await kept.save();
        if (signal?.aborted) throw new Error("Cancelled.");
      }
      tell("rendering", { script });

      const made = await render(
        {
          ...request,
          script,
          language: name,
          images: shared,
          project: kept?.projects[name] ?? request.project,
          // What ties this short's languages together on disk, so opening
          // one of them later finds the rest. Only when there are others.
          set: only ? undefined : id,
        },
        // Each language is its own video on disk. One alone keeps the job's
        // own id, so a single-language render is byte for byte the render it
        // always was; the rest are numbered after it.
        only ? id : `${id}-${index + 1}`,
        log,
        signal,
        heard,
      );
      videos.push(made);
      if (kept) {
        kept.made[name] = made;
        await kept.save();
      }
      tell("done", {}, made);

      // What it drew, for the languages after it. Names on the way out,
      // paths on the way in — the same journey the page's kept pictures make.
      if (!shared?.length && made.shots?.length) {
        shared = await scenes
          .resolve(made.shots.sort((a, b) => a.index - b.index).map((shot) => shot.name))
          .catch(() => undefined);
      }
    } catch (e) {
      if (signal?.aborted) throw new Error("Cancelled.");
      const why = (e as Error).message || "something went wrong";
      failed.push({ language: name, why });
      log(`  the ${name} one did not come out: ${why}`);
      tell("failed", { why });
      if (languages.length > 1) log(`  carrying on with the rest`);
    }
  }

  part(languages.length, languages.length);
  if (!videos.length) {
    // Nothing to show is a failure, not an empty success, and the page says
    // the first real reason rather than "0 videos".
    throw new Error(
      failed.length === 1
        ? failed[0].why
        : `None of the ${languages.length} languages came out. The first said: ${failed[0]?.why ?? "?"}`,
    );
  }
  if (languages.length > 1) {
    log(
      `Done: ${videos.length} video${videos.length > 1 ? "s" : ""}` +
        (failed.length ? `, ${failed.length} that did not come out` : ""),
    );
  }
  return { videos, failed };
}
