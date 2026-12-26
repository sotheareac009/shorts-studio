/**
 * A list of ideas in, a video for each one out.
 *
 * The one-video flow is three deliberate steps — write the script, draw its
 * pictures, look at them, then render — because a picture that disappoints is
 * cheap to fix before the voice has been spoken and expensive afterwards.
 * That is the right shape for a video you care about, and the wrong shape for
 * ten of them: nobody wants to sit through thirty approvals to fill a week's
 * posting schedule.
 *
 * So this is the other end of the same pipeline, and it asks nothing on the
 * way: each idea gets a script, the render draws its own pictures, and the
 * finished video lands in the library.
 *
 * What the page has already written, drawn or spoken for an idea is used as it
 * is (see `Prepared`), so a list can also be read through before it is made.
 *
 * One idea's failure is its own. A model that refuses one script, or an image
 * server that drops a request, must not cost you the nine videos either side
 * of it, so a failure is recorded against that idea and the list carries on.
 */

import { renderLanguages, pickLanguages, stillThere, type Kept } from "./languages.ts";
import { type RenderRequest, type RenderResult } from "./render.ts";
import { write as writeScript } from "./script.ts";
import type { Script } from "./prompts.ts";
import { resolve } from "./scenes.ts";

/** Above this many, it is a weekend's rendering and almost certainly a typo. */
export const MOST_IDEAS = 20;

/**
 * The ideas worth making videos from, out of whatever the page sent.
 *
 * A pasted list keeps its bullets and numbers, and "1. " is not part of
 * anybody's video idea. Blank entries are how a list gets spaced out rather
 * than ideas. Past MOST_IDEAS it is a weekend of rendering and almost
 * certainly a mistake, so the rest are left rather than quietly queued.
 */
export function pickIdeas(list: unknown): string[] {
  return (Array.isArray(list) ? list : [])
    .map((idea) => String(idea).replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, "").trim())
    .filter(Boolean)
    .slice(0, MOST_IDEAS);
}

/** What the page already has for one idea, read and perhaps changed. */
export interface Prepared {
  /** What its script was written in, which every other language is said again from. */
  spokenIn: string;
  scripts: Record<string, Script>;
  /** Its pictures in scene order, by name, "" where there is none yet. */
  shots: string[];
  /** Where each language's spoken lines are. */
  projects: Record<string, string>;
}

/** What was sent, checked: one for each idea, null where nothing is written yet. */
export async function readPrepared(sent: unknown, ideas: number): Promise<(Prepared | null)[]> {
  const list = Array.isArray(sent) ? sent : [];
  if (list.length && list.length !== ideas) throw new Error("The scripts do not match the ideas. Write them again.");
  return Promise.all(
    Array.from({ length: ideas }, async (_, n) => {
      const one = list[n] as Partial<Prepared> | null | undefined;
      const scripts = Object.fromEntries(
        Object.entries(one?.scripts ?? {}).filter(([name, script]) => name.trim() && Array.isArray(script?.scenes) && script.scenes.length),
      );
      const spokenIn = String(one?.spokenIn ?? "").trim();
      const first = scripts[spokenIn];
      if (!first) return null;
      const title = first.title;
      for (const [name, script] of Object.entries(scripts)) {
        if (script.scenes.length !== first.scenes.length) throw new Error(`"${title}" has a different number of scenes in ${name}. Write it again.`);
        if (script.scenes.some((scene) => !String(scene?.text ?? "").trim())) throw new Error(`"${title}" has an empty scene in ${name}. Write something in it, or delete it.`);
      }
      const shots = (Array.isArray(one!.shots) ? one!.shots : []).map((name) => String(name ?? ""));
      if (shots.length && shots.length !== first.scenes.length) throw new Error(`The pictures of "${title}" do not match its script. Draw them again.`);
      await resolve(shots);
      const projects = Object.fromEntries(Object.entries(one!.projects ?? {}).filter(([, id]) => /^[0-9a-f]{16}$/.test(String(id))));
      return { spokenIn, scripts, shots, projects };
    }),
  );
}

export interface BatchRequest {
  /** One idea per video, in the order they will be made. */
  ideas: string[];
  seconds: number;
  tone: string;
  /** What each script is written in. */
  language: string;
  /**
   * Every language a video is wanted in, the script's own included.
   *
   * One idea then makes one video per language, over one set of pictures —
   * see languages.ts. Left out, it is the one language, which is what every
   * batch run before this did.
   */
  languages?: string[];
  voice: RenderRequest["voice"];
  visuals: RenderRequest["visuals"];
  captions: RenderRequest["captions"];
  music: RenderRequest["music"];
  transition?: RenderRequest["transition"];
  /**
   * A folder of the person's own to put the copies in — one folder per video,
   * each named after that video.
   *
   * This is the case the flat library serves worst. `slug()` keeps only ASCII,
   * so ten Khmer titles all become "short" and a batch arrives as
   * `short_<id>-1` through `-10`: ten files nobody can tell apart without
   * opening them. It needs no handling of its own here — it travels with the
   * rest of the settings into each render, which is where a video learns its
   * own title. See deliver.ts.
   */
  saveTo?: string;
}

export interface BatchResult {
  videos: RenderResult[];
  /** The ideas that did not become videos, and why — never silently dropped. */
  failed: { idea: string; why: string }[];
}

/** What the page is told as each idea moves through, so it can show a list. */
export interface BatchStep {
  batch: {
    index: number;
    total: number;
    idea: string;
    state: "writing" | "rendering" | "done" | "failed";
    title?: string;
    scenes?: number;
    why?: string;
    /** How many videos this idea made, when more than one language. */
    made?: number;
    /** What was written for it, to read while it is being made. The other languages follow in their own steps. */
    script?: { language: string; script: Script };
  };
  video?: RenderResult;
}

export async function renderBatch(
  request: BatchRequest,
  id: string,
  log: (line: string) => void,
  signal?: AbortSignal,
  step: (data: unknown) => void = () => {},
  part: (index: number, total: number) => void = () => {},
  /** What an earlier pass at this list got done. See runs.ts. */
  kept?: { items: (Kept & { state: "waiting" | "done" | "failed"; why?: string; spokenIn?: string })[]; save: () => Promise<void> },
): Promise<BatchResult> {
  const { ideas, seconds, tone, language, languages: asked, ...settings } = request;
  const languages = pickLanguages(asked, language);
  const videos: RenderResult[] = [];
  const failed: BatchResult["failed"] = [];
  const started = Date.now();

  log(
    languages.length > 1
      ? `${ideas.length} ideas in ${languages.length} languages — ` +
          `${ideas.length * languages.length} videos, in order. Nothing to approve on the way.`
      : `${ideas.length} ideas, one video each, in order. Nothing to approve on the way.`,
  );

  for (const [index, idea] of ideas.entries()) {
    if (signal?.aborted) throw new Error("Cancelled.");
    // The bar covers the whole list; see `part` in jobs.ts. Announced on the
    // line straight after, which is what carries the new figure to the page.
    part(index, ideas.length);
    const nth = `${index + 1} of ${ideas.length}`;
    const tell = (over: Partial<BatchStep["batch"]>, video?: RenderResult) =>
      step({ batch: { index, total: ideas.length, idea, state: "writing", ...over }, video });

    const item = kept?.items[index];
    if (item?.state === "failed") {
      const why = item.why ?? "it did not come out";
      failed.push({ idea, why });
      tell({ state: "failed", why });
      continue;
    }
    const before = Object.values(item?.made ?? {}).filter(stillThere);
    if (item?.state === "done" && before.length) {
      videos.push(...before);
      log(`  ${nth}, "${before[0].title}", is already made`);
      tell({ state: "done", title: before[0].title, made: before.length }, before[0]);
      continue;
    }
    log(`── ${nth}: ${idea}`);

    try {
      tell({ state: "writing" });
      if (item?.script) log("  using the script already written for it");
      const script = item?.script ?? (await writeScript({ idea, seconds, tone, language }, log));
      if (item) {
        item.script = script;
        await kept!.save();
      }
      log(`  "${script.title}" — ${script.scenes.length} scenes`);
      const spokenIn = item?.spokenIn ?? language;
      tell({ state: "rendering", title: script.title, scenes: script.scenes.length, script: { language: spokenIn, script } });

      // A video of its own: its own work folder, its own name on disk, its
      // own project to keep its pictures and takes under. One per language,
      // over one set of pictures — the drawing happens once per idea, not
      // once per video.
      const set = await renderLanguages(
        { ...settings, script, language: spokenIn, languages, idea },
        `${id}-${index + 1}`,
        log,
        signal,
        step,
        undefined,
        item && { ...item, save: kept!.save },
      );
      videos.push(...set.videos);
      if (item) {
        item.state = "done";
        await kept!.save();
      }
      for (const miss of set.failed) {
        failed.push({ idea: `${idea} (${miss.language})`, why: miss.why });
      }
      tell(
        {
          state: "done",
          title: script.title,
          scenes: script.scenes.length,
          made: set.videos.length,
        },
        set.videos[0],
      );
    } catch (e) {
      // A cancel is the whole batch stopping, not one idea failing.
      if (signal?.aborted) throw new Error("Cancelled.");
      const why = (e as Error).message || "something went wrong";
      failed.push({ idea, why });
      if (item) {
        item.state = "failed";
        item.why = why;
        await kept!.save();
      }
      log(`  ${nth} did not come out: ${why}`);
      log(`  carrying on with the rest — this one can be tried again on its own`);
      tell({ state: "failed", why });
    }
  }

  part(ideas.length, ideas.length);
  const mins = ((Date.now() - started) / 60_000).toFixed(0);
  if (!videos.length) {
    // Nothing to show: this is a failure, so the page says so rather than
    // reporting an empty success.
    throw new Error(
      failed.length === 1
        ? failed[0].why
        : `None of the ${ideas.length} ideas came out. The first said: ${failed[0]?.why ?? "?"}`,
    );
  }
  log(
    `Done in ${mins} min: ${videos.length} video${videos.length > 1 ? "s" : ""}` +
      (failed.length ? `, ${failed.length} that did not come out` : ""),
  );
  return { videos, failed };
}
