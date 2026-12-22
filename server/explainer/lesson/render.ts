/**
 * A lesson, end to end, drawn by this engine.
 *
 * The other explainer styles hand the job to Claude Code, which writes a
 * fresh animation for each one. This one does not: the model writes the
 * *lesson* — the steps, the examples, the questions and the answers — and
 * every pixel after that comes from `page.ts`. Three consequences, all of
 * them the reason this mode exists:
 *
 *  - **It is the same video every time.** A learner who watched the last one
 *    already knows where the question appears, what the rail along the top
 *    means, and that a green tick is the answer. None of their attention is
 *    spent working out this video's conventions.
 *  - **It is the length it was asked for.** The timeline is divided up before
 *    a frame is drawn, so three minutes is three minutes — see `plan.ts`.
 *  - **It is minutes, not an hour.** Nothing is written but a few hundred
 *    words of JSON, and the frames come straight out of the browser.
 */

import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { EXPLAINER_DIR, FONT_DIR, WORK_DIR } from "../../config.ts";
import { duration, ffmpeg } from "../../ffmpeg.ts";
import { capture } from "../../motion/capture.ts";
import type { ExplainerRequest, ExplainerResult } from "../run.ts";
import { pageFor } from "./page.ts";
import { paceLabel } from "../pace.ts";
import { planLesson, sheetFor, shortestFor, stepsFor, targetFor, type Plan } from "./plan.ts";
import { fitToVoice, lessonNarration, worthRecutting } from "./narration.ts";
import { soundtrack } from "./sound.ts";
import { speakLesson } from "../voice.ts";
import { themeFrom, type LessonTheme } from "./theme.ts";
import { writeLesson, type Lesson } from "./write.ts";

type Log = (line: string) => void;

export async function runLesson(
  request: ExplainerRequest,
  id: string,
  log: Log = () => {},
  signal?: AbortSignal,
): Promise<ExplainerResult> {
  const stop = () => {
    if (signal?.aborted) throw new Error("Cancelled.");
  };
  const work = path.join(WORK_DIR, "explainer", id);
  await mkdir(work, { recursive: true });
  await mkdir(EXPLAINER_DIR, { recursive: true });

  const portrait = (request.format ?? "9:16") !== "16:9";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const fps = request.quality === "final" ? 60 : 30;
  const asked = request.seconds ?? 90;
  const language = request.textLanguage?.trim() || "English";
  const theme = themeFrom(request.theme);

  // ── 1. The lesson ──────────────────────────────────────────────────────
  stop();
  const steps = stepsFor(asked, request.pace);
  log(
    `${asked}s of lesson at a ${paceLabel(request.pace)} pace is ${steps} steps, ` +
      `four beats each — ${steps * 4 + 3} cards in all.`,
  );
  // Said out loud rather than discovered afterwards in the finished length.
  const shortest = shortestFor(steps, request.pace);
  if (shortest > asked + 1) {
    log(
      `  ${steps} steps cannot be said in under ${shortest}s, so this one will ` +
        `run to about that rather than ${asked}s — every card has a floor, and ` +
        `two steps is the fewest a lesson is allowed.`,
    );
  }
  const lesson = await writeLesson(
    {
      idea: request.idea,
      steps,
      language,
      takeaway: request.takeaway,
      notes: request.notes,
      brand: request.brand,
      url: request.url,
    },
    log,
  );

  // ── 2. The clock ───────────────────────────────────────────────────────
  stop();
  const plan = planLesson(lesson, asked, request.pace);
  log(
    `${plan.seconds.toFixed(1)}s planned` +
      (plan.seconds > asked ? ` — ${(plan.seconds - asked).toFixed(1)}s over ${asked}, ` +
        `which is the room the narration needs between its lines` : ""),
  );
  for (const beat of plan.beats.filter((b) => b.kind === "quiz")) {
    log(`  the question in step ${beat.step + 1} holds for ${beat.length.toFixed(1)}s`);
  }

  // ── 3. The voice first, when there is one ──────────────────────────────
  //
  // This is the order the whole mode turns on. The script is written to the
  // length that was asked for; the voice says that script; and only then is
  // the film drawn, with every card given exactly the seconds its own line
  // came out at. Nothing is sped up to fit, and nothing is drawn twice.
  //
  // Without a voice there is nothing to cut to, so the film is drawn to the
  // planned clock and a voice can be laid over it later — which re-cuts it.
  const pageFile = path.join(work, `${id}.html`);
  const silent = path.join(work, "silent.mp4");

  /** Draw the lesson to this clock, put it in the library, and record it. */
  const publish = async (final: Plan): Promise<ExplainerResult> => {
    stop();
    log(`Drawing it at ${width}×${height}, ${fps} fps…`);
    await drawLesson({
      lesson, plan: final, language, theme, width, height, fps,
      request, pageFile, out: silent, log, signal,
    });
    // The lesson's own sounds go on here, as the film's audio track — which
    // is also what makes the voiceover pass work, since it mixes the
    // narration against `[0:a]` and a video with no audio stream at all
    // fails on the first line of its filter graph. Silence if the sounds
    // could not be built: see sound.ts.
    stop();
    const sounds = request.sound === false ? "" : await soundtrack(final, work, log, signal);
    const made = path.join(work, `${id}.mp4`);
    await ffmpeg(
      [
        "-i", silent,
        ...(sounds
          ? ["-i", sounds]
          : ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"]),
        "-shortest", "-c:v", "copy", "-c:a", "aac", "-b:a", sounds ? "160k" : "96k",
        "-movflags", "+faststart",
        made,
      ],
      sounds ? "the sounds onto the film" : "silent track",
      signal,
    );
    const finalName = `${id}.mp4`;
    await rename(made, path.join(EXPLAINER_DIR, finalName));
    await rename(pageFile, path.join(EXPLAINER_DIR, `${id}.html`));
    const file = path.join(EXPLAINER_DIR, finalName);
    const { size } = await stat(file);
    const got = await duration(file).catch(() => final.seconds);
    const result: ExplainerResult = {
      id,
      title: lesson.title,
      style: "explainer-lesson",
      file: finalName,
      page: existsSync(path.join(EXPLAINER_DIR, `${id}.html`)) ? `${id}.html` : undefined,
      seconds: got,
      bytes: size,
      created: Date.now(),
    };
    // The plan recorded is the one the frames were drawn from, so speaking
    // this lesson again starts from the clock it actually has.
    await writeFile(
      path.join(EXPLAINER_DIR, `${id}.json`),
      JSON.stringify({ ...result, request, lesson, plan: final }, null, 2),
    );
    log(
      `Done: ${finalName} — ${got.toFixed(0)}s against the ${asked}s asked for ` +
        `(up to ${targetFor(asked)}s planned).`,
    );
    return result;
  };

  const wants = request.voiceover;
  if (!wants?.voice?.key) return await publish(plan);

  // ── 3a. The script, written to the planned clock ───────────────────────
  stop();
  const spoken = wants.language?.trim() || "Khmer";
  log("");
  log(`The ${spoken} script first, then the voice, then the picture cut to it.`);
  const lines = await lessonNarration(lesson, plan, spoken, log, undefined, request.pace);

  // ── 3b. The voice, and the picture cut to it ───────────────────────────
  //
  // `speakLesson` measures every take and then calls this back with their
  // lengths. What comes out of it is the voiced film; the silent one is put
  // in the library on the way through, because the two share the one render.
  let silentResult: ExplainerResult | undefined;
  const speak = () => speakLesson(
    {
      made: {
        id,
        title: lesson.title,
        style: "explainer-lesson",
        file: `${id}.mp4`,
        seconds: plan.seconds,
        bytes: 0,
        created: Date.now(),
        request,
      },
      lesson: { lesson, plan, request },
      lines,
      draw: async (takes) => {
        const final = fitToVoice(plan, takes, request.pace);
        const grew = final.seconds - plan.seconds;
        log(
          `The voice came to ${final.seconds.toFixed(1)}s of cards — ` +
            (Math.abs(grew) < 0.1
              ? `exactly the ${plan.seconds.toFixed(1)}s planned`
              : `${Math.abs(grew).toFixed(1)}s ${grew > 0 ? "more" : "less"} than the ` +
                `${plan.seconds.toFixed(1)}s planned, which the cards take, not the voice`),
        );
        silentResult = await publish(final);
        return {
          file: path.join(EXPLAINER_DIR, silentResult.file),
          page: path.join(EXPLAINER_DIR, `${id}.html`),
          plan: final,
        };
      },
      request: {
        id,
        language: spoken,
        voice: wants.voice,
        captions: wants.captions,
        colours: wants.colours,
        // Six rather than the usual fourteen: what the voice is being laid
        // over is this lesson's own sound effects, not a music bed, and a
        // tick ducked fourteen decibels under a sentence is a tick nobody
        // hears. The compressor still pulls them down while a line plays.
        under: wants.under ?? (request.sound === false ? undefined : 6),
      },
      work,
    },
    log,
    signal,
  );

  try {
    return await speak();
  } catch (e) {
    // Drawing after the voice means a voice that never arrives would leave
    // nothing at all — where the old order at least left a silent film. So
    // if the voice falls over before the picture was drawn, the picture is
    // drawn to the planned clock anyway: the lesson is in the library, and
    // "speak this one again" will cut it to the voice when the voice is
    // back. The job still fails, because the voice was asked for.
    if (signal?.aborted) throw e;
    if (!silentResult) {
      log("");
      log(`The voice failed — drawing the lesson anyway so you keep the video:`);
      log(`  ${(e as Error).message.slice(0, 160)}`);
      try {
        await publish(plan);
        log(`Speak it from your library when the voice is back — it will cut the picture to it.`);
      } catch (also) {
        log(`  and the picture could not be drawn either: ${(also as Error).message.slice(0, 120)}`);
      }
    }
    throw e;
  }
}

/** Everything the page needs to be written and filmed. */
interface Draw {
  lesson: Lesson;
  plan: Plan;
  language: string;
  theme: LessonTheme;
  width: number;
  height: number;
  fps: number;
  request: ExplainerRequest;
  pageFile: string;
  out: string;
  log: Log;
  signal?: AbortSignal;
}

/** Write the page for this timeline and film it. */
async function drawLesson(d: Draw): Promise<void> {
  await writeFile(
    d.pageFile,
    pageFor({
      lesson: d.lesson,
      plan: d.plan,
      theme: d.theme,
      width: d.width,
      height: d.height,
      captionBand: Boolean(d.request.captionBand),
      sheet: sheetFor(d.lesson, d.plan, d.language),
      fonts: {
        khmer: path.join(FONT_DIR, "KantumruyPro-Variable.ttf"),
        khmerBold: path.join(FONT_DIR, "KantumruyPro-Bold.ttf"),
      },
    }),
  );
  await capture({
    page: d.pageFile,
    out: d.out,
    width: d.width,
    height: d.height,
    fps: d.fps,
    seconds: d.plan.seconds,
    log: d.log,
    signal: d.signal,
  });
}

/**
 * Draw the lesson again, this time to a clock made from the voice.
 *
 * The voiceover pass measures every take before it places any of them, which
 * is the one moment where the real length of each line is known and nothing
 * has been committed to yet. Handed those lengths, this gives each card the
 * seconds its own line needs and films the whole lesson again — so a line
 * that ran long holds its card longer instead of being played fast. See
 * `fitToVoice`.
 *
 * The new film is left in the work folder, not the library: it is the picture
 * *this* voice goes on, and the original stays exactly as it was so a second
 * language starts from the same place rather than from Khmer's timings.
 *
 * @param takes Seconds each line came out at, one per card, in order.
 * @returns The re-cut film, its page and its timeline, or null if nothing moved.
 */
export async function recutLesson(
  meta: { id: string; lesson: Lesson; plan: Plan; request?: ExplainerRequest },
  takes: number[],
  work: string,
  log: Log = () => {},
  signal?: AbortSignal,
): Promise<{ file: string; page: string; plan: Plan } | null> {
  const recut = fitToVoice(meta.plan, takes, meta.request?.pace);
  if (!worthRecutting(meta.plan, recut)) {
    log(`  every line fits the card it was written for — the picture stays as it is`);
    return null;
  }
  // No request means no record of the colours, the shape or the caption band
  // this lesson was drawn with, and re-drawing it from defaults would hand
  // back the same lesson in somebody else's palette. Better to leave the film
  // alone and let the voice be placed against it the old way.
  const request = meta.request;
  if (!request) {
    log(`  the picture can't be re-cut — this lesson has no record of how it was drawn`);
    return null;
  }
  const portrait = (request.format ?? "9:16") !== "16:9";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const fps = request.quality === "final" ? 60 : 30;
  const moved = meta.plan.beats.filter((b, i) => recut.beats[i].length - b.length > 0.15).length;
  log(
    `Re-drawing the picture to fit the voice: ${recut.seconds.toFixed(1)}s instead of ` +
      `${meta.plan.seconds.toFixed(1)}s, ${moved} card(s) held longer so nothing is played fast.`,
  );
  const pageFile = path.join(work, `${meta.id}-recut.html`);
  const silent = path.join(work, "recut-silent.mp4");
  await drawLesson({
    lesson: meta.lesson,
    plan: recut,
    language: request.textLanguage?.trim() || "English",
    theme: themeFrom(request.theme),
    width,
    height,
    fps,
    request,
    pageFile,
    out: silent,
    log,
    signal,
  });
  // The sounds again, on the new clock — they are placed off the plan, so a
  // re-cut film needs its own set rather than the first film's.
  const sounds = request.sound === false ? "" : await soundtrack(recut, work, log, signal);
  const file = path.join(work, "recut.mp4");
  await ffmpeg(
    [
      "-i", silent,
      ...(sounds
        ? ["-i", sounds]
        : ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"]),
      "-shortest", "-c:v", "copy", "-c:a", "aac", "-b:a", sounds ? "160k" : "96k",
      "-movflags", "+faststart",
      file,
    ],
    sounds ? "the sounds onto the film" : "silent track",
    signal,
  );
  return { file, page: pageFile, plan: recut };
}
