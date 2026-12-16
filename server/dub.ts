/**
 * Dubbing: an existing video, spoken in another language, still in sync.
 *
 * The hard part is not translation or speech, it is time. The picture was cut
 * to the original narration, so every translated line has to start on the beat
 * its original started on — otherwise the video shows one thing while the
 * voice describes another.
 *
 * That is won in the *translation*, not in the edit. Each phrase is given the
 * number of seconds it occupies and a character budget taken from the voice's
 * measured rate (about 16 Khmer characters a second), and the model is asked
 * to say the same thing inside it. On the first real video that produced lines
 * running 0.76–0.87× their slots, so eighteen of twenty-two needed no fitting
 * at all and the four that did were nudged by at most 1.25×.
 *
 * What is kept from the original: everything except the voice. A soundtrack
 * stripped of its music sounds broken, so the stems are separated and only the
 * narration is replaced.
 */

import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { env, VIDEO_DIR, WORK_DIR, PYTHON_DIR } from "./config.ts";
import { duration, ffmpeg } from "./ffmpeg.ts";
import { askJson } from "./llm.ts";
// The rate table lives with the other pacing figures, because the script
// writer, the retelling and this all budget against the same voice.
import { speakingRate } from "./prompts.ts";
import { speak } from "./voiceStudio.ts";

const run = promisify(execFile);

/** Past this, speeding a line up to fit starts to sound hurried. */
const MAX_TEMPO = 1.25;
/** How many more times a bad line may be spoken before its best take is kept. */
const MAX_RETAKES = 2;

export interface DubRequest {
  /** The uploaded video, already on disk. */
  source: string;
  /** What the narration should become. */
  language: string;
  voice: { key: string; style: string; pace: string; mastering: string };
  /** Keep the original music and effects under the new voice. */
  keepMusic: boolean;
  /** ISO code of the speech in the video, or "auto" to detect it. */
  spokenIn?: string;
  /** Whisper model, when something other than the default is wanted. */
  model?: string;
}

export interface DubResult {
  id: string;
  file: string;
  srt: string;
  title: string;
  seconds: number;
  bytes: number;
  created: number;
  lines: number;
}

/**
 * What an earlier attempt left on disk, or null when there is nothing usable
 * there. A dub resumes from these files, and the attempts it resumes from were
 * killed — the engine restarting, the app quitting — so a file may have been
 * half written. Reusing a half-written one would fail every later attempt for
 * the same video, for good, which is worse than listening again.
 */
export async function readJson<T>(file: string): Promise<T | null> {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Writes JSON where an interrupted write cannot leave half a file behind. */
export async function writeJson(file: string, value: unknown): Promise<void> {
  await writeFile(`${file}.part`, JSON.stringify(value, null, 2));
  await rename(`${file}.part`, file);
}

/**
 * Throws away lines spoken against a script we no longer have. Kept takes are
 * only meaningful next to the translation they were spoken from; if that
 * translation could not be reused, the takes have to go too, or the dub would
 * say one thing and the words would be another.
 */
export async function dropSpokenLines(work: string, log: (line: string) => void): Promise<void> {
  const stale = (await readdir(work)).filter((f) => /^line-\d+-kept\.wav$/.test(f));
  if (stale.length === 0) return;
  await Promise.all(stale.map((f) => rm(path.join(work, f), { force: true })));
  log(`  discarded ${stale.length} lines spoken from a script that is no longer on disk`);
}

const Translation = z.object({
  /**
   * How it decided the video should sound — asked for so the decision is
   * visible in the log instead of buried in the model's head, and so a wrong
   * reading can be seen rather than merely heard.
   */
  reading: z.string().min(3),
  lines: z.array(z.object({ n: z.number(), text: z.string().min(1) })).min(1),
});

interface Phrase {
  start: number;
  end: number;
  text: string;
  translated?: string;
  spoken?: number;
}

/**
 * The interpreter that has Whisper and Demucs in it.
 *
 * Deliberately the voice engine's own environment rather than one of this
 * app's: those libraries and a copy of PyTorch are already installed there,
 * and a second copy would be gigabytes for nothing.
 */
export function voicePython(): string {
  const candidates = [
    process.env.VOICE_PYTHON,
    path.resolve(env.voiceUrl ? "" : "", "../voice-clone-tts/python/.venv-voxcpm/bin/python"),
    path.resolve("../voice-clone-tts/python/.venv-voxcpm/bin/python"),
    path.resolve(process.env.HOME ?? "", "Desktop/Reach/voice-clone-tts/python/.venv-voxcpm/bin/python"),
  ].filter(Boolean) as string[];
  const found = candidates.find((c) => existsSync(c));
  if (!found) {
    throw new Error(
      "Could not find the voice engine's Python, which is what has Whisper and " +
        "Demucs in it. Set VOICE_PYTHON in .env to its path.",
    );
  }
  return found;
}

interface Take {
  seconds: number;
  expected: number;
  length_ratio: number | null;
  f0: number | null;
  voiced: number;
  drift: number | null;
}

/** Measure takes against the voice they are supposed to be. */
async function checkTakes(
  python: string,
  voice: string,
  letters: number,
  files: string[],
): Promise<Record<string, Take>> {
  const { stdout } = await run(
    python,
    [path.join(PYTHON_DIR, "takecheck.py"),
     "--voice", voice, "--chars", String(letters), ...files],
    { maxBuffer: 8 << 20, timeout: 10 * 60_000 },
  );
  return (JSON.parse(stdout) as { takes: Record<string, Take> }).takes;
}

/**
 * How wrong a take is. Zero is perfect and 1.0 is the edge of acceptable —
 * the same scale the engine's own drift figure uses, with the other two faults
 * folded in at comparable weight.
 *
 * Length matters as much as voice here. A take at a quarter of its expected
 * length has swallowed most of the sentence, and no amount of right-sounding
 * timbre makes that understandable.
 */
function takeScore(take: Take | undefined): number {
  if (!take) return 99;
  let score = take.drift ?? 0.5;
  const ratio = take.length_ratio;
  if (ratio !== null) {
    if (ratio < 0.65) score += (0.65 - ratio) * 4;
    else if (ratio > 1.45) score += (ratio - 1.45) * 2;
  }
  if (take.voiced < 0.6) score += (0.6 - take.voiced) * 3;
  return score;
}

function describe(take: Take | undefined): string {
  if (!take) return "unmeasured";
  const parts = [`drift ${take.drift?.toFixed(2) ?? "?"}`];
  if (take.length_ratio !== null) parts.push(`${Math.round(take.length_ratio * 100)}% of expected length`);
  parts.push(`${Math.round(take.voiced * 100)}% voiced`);
  return parts.join(", ");
}

/** A filename-safe name for the finished file. */
function slug(name: string): string {
  const latin = name.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
  return (latin || "dub").slice(0, 48).toLowerCase();
}

function stamp(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
}

export async function dub(
  request: DubRequest,
  id: string,
  log: (line: string) => void,
  signal?: AbortSignal,
): Promise<DubResult> {
  const started = Date.now();

  // The working folder is named after the job, not after this attempt.
  //
  // A dub is twenty minutes of speaking, and it has been lost four times to
  // something restarting underneath it — the voice engine, this engine, the
  // app. Naming the folder after what is being made rather than after the
  // attempt means the next attempt finds the lines already spoken and picks up
  // where it stopped, instead of paying for all of them again.
  const key = createHash("sha1")
    .update([
      path.basename(request.source),
      (await stat(request.source)).size,
      request.language,
      request.voice.key,
      request.voice.style,
      String(request.keepMusic),
    ].join("|"))
    .digest("hex")
    .slice(0, 16);
  const work = path.join(WORK_DIR, `dub-${key}`);
  await mkdir(work, { recursive: true });
  await mkdir(VIDEO_DIR, { recursive: true });
  const stop = () => {
    if (signal?.aborted) throw new Error("Cancelled.");
  };
  const python = voicePython();

  // ── 1. the original's speech, on its own ───────────────────────────────
  const speech = path.join(work, "speech.wav");
  await ffmpeg(["-i", request.source, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", speech], "extract audio");
  const videoSeconds = await duration(request.source);
  log(`Listening to ${videoSeconds.toFixed(1)}s of video…`);

  // ── 2. what is said, and exactly when ──────────────────────────────────
  stop();
  const transcript = path.join(work, "english.json");
  const transcribed = await readJson<Phrase[]>(transcript);
  if (transcribed && transcribed.length > 0) {
    log("  reusing the transcript from the earlier attempt");
  } else {
    if (existsSync(transcript)) log("  the earlier attempt's transcript was unusable — listening again");
  const asr = await run(
    python,
    [path.join(PYTHON_DIR, "transcribe.py"), speech, transcript,
     request.model ?? "", "--language", request.spokenIn || "auto"],
    { maxBuffer: 16 << 20, timeout: 30 * 60_000 },
  );
  for (const line of asr.stdout.split("\n").filter((l) => l.startsWith("[dub]"))) {
    log(`  ${line.replace("[dub] ", "")}`);
  }
  }
  const heard = transcribed && transcribed.length > 0
    ? transcribed
    : (await readJson<Phrase[]>(transcript)) ?? [];
  if (heard.length === 0) throw new Error("No speech was found in that video.");

  // Belt and braces. The transcriber already refuses to emit phrases that
  // overlap or run backwards, but a dub is expensive enough that it is worth
  // checking again here: a transcript whose clock goes backwards lays two
  // voices on the same moment, which is the one fault a listener cannot
  // ignore.
  const phrases: Phrase[] = [];
  for (const phrase of heard) {
    const previous = phrases[phrases.length - 1];
    if (previous && phrase.start < previous.end - 0.01) continue;
    if (phrase.end - phrase.start < 0.15) continue;
    phrases.push(phrase);
  }
  if (phrases.length !== heard.length) {
    log(`  ignored ${heard.length - phrases.length} phrases that overlapped or had no length`);
  }
  if (phrases.length === 0) throw new Error("That video's speech could not be timed.");
  log(`Heard ${phrases.length} phrases`);

  // ── 3. translated to fit the time it has ───────────────────────────────
  stop();
  const { rate, counts: unit } = speakingRate(request.language);
  const byCharacter = unit === "characters";
  const listing = phrases
    .map((p, i) => {
      const seconds = p.end - p.start;
      return `${i + 1}. [${seconds.toFixed(1)}s, at most ${Math.floor(seconds * rate)} ${unit}] ${p.text}`;
    })
    .join("\n");

  // Kept on disk for the same reason as the lines: a resumed attempt must say
  // exactly what the already-spoken lines say, and a fresh translation would
  // not — the audio and the words would drift apart.
  const translationFile = path.join(work, "translation.json");
  let translated: z.infer<typeof Translation>;
  const saved = await readJson<unknown>(translationFile);
  const reusable = saved === null ? null : Translation.safeParse(saved);
  if (reusable?.success) {
    translated = reusable.data;
    log(`  reusing the translation from the earlier attempt`);
  } else {
    if (existsSync(translationFile)) {
      log("  the earlier attempt's translation was incomplete — translating again");
    }
    await dropSpokenLines(work, log);
  log(`Translating into ${request.language}…`);
  translated = await askJson(
    [
      `You are writing the ${request.language} narration for a video being dubbed.`,
      `You are not translating it. You are saying the same thing to a ${request.language}`,
      `audience, the way someone speaking ${request.language} would actually say it.`,
      ``,
      `First read the whole script and work out what this video is: what kind of video`,
      `(an explainer, an advert, a tutorial, a story, a review, a piece of news, a joke),`,
      `who it is talking to, and how it sounds — calm, urgent, funny, salesy, plain.`,
      `Then write every line in that voice. A recipe and a product launch and a history`,
      `story do not sound alike in any language, and the dub should not flatten them into`,
      `the same neutral narration.`,
      ``,
      `The whole script:`,
      ``,
      phrases.map((p) => p.text).join(" "),
      ``,
      `Now the lines. Each carries the seconds it occupies and a budget that fits those`,
      `seconds at a natural speaking pace.`,
      ``,
      listing,
      ``,
      `How to write it:`,
      `- Say what the line MEANS, not what its words are. Rebuild the sentence if that is`,
      `  what it takes: change the order, split it, join it, turn a question into a`,
      `  statement — as long as a listener ends up knowing the same thing.`,
      `- Use everyday spoken ${request.language}, in the register this particular video`,
      `  calls for. Not written or formal language, and not the stiff phrasing that comes`,
      `  from following the original's word order.`,
      `- An idiom becomes the ${request.language} way of saying that idea, or plain words.`,
      `  Never a word-for-word version of the image behind it.`,
      `- Drop filler that carries no meaning. Add a small connecting word where the`,
      `  language needs one to sound natural.`,
      `- Keep every fact the line states. Making a line shorter means saying the same`,
      `  thing in fewer words, never saying less: if the original names what something`,
      `  shows, or when, or how much, the ${request.language} says it too.`,
      `- Keep a term translated the same way every time it appears.`,
      `- The lines are consecutive narration, so keep them flowing: what line 4 refers to`,
      `  should follow from line 3.`,
      `- Keep in English, in Latin letters, anything that is a name or a technical term:`,
      `  product and brand names, programming languages, libraries, tools, commands,`,
      `  file names, code identifiers, and the words an audience in this field normally`,
      `  says in English anyway — API, database, server, deploy, commit, build, update.`,
      `  Do not invent a ${request.language} word for a technical term: a listener who`,
      `  works with it knows the English one, and a translation only makes the sentence`,
      `  harder to follow. Translate the ordinary words around them as normal.`,
      `- Write numbers and times the way they are spoken, not as digits.`,
      `- Stay inside each line's budget. Meaning first, then length; never pad to fill time.`,
      ``,
      `Return ONLY JSON, no prose and no code fence:`,
      `{"reading":"what this video is and how you are writing it, one sentence",`,
      ` "lines":[{"n":1,"text":"..."}]}`,
      `One entry per numbered line above, in order, all ${phrases.length} of them.`,
    ].join("\n"),
    Translation,
    { timeoutMs: 15 * 60_000 },
  );
  await writeJson(translationFile, translated);
  }
  log(`  read as: ${translated.reading}`);
  const byNumber = new Map(translated.lines.map((l) => [l.n, l.text.trim()]));
  let over = 0;
  phrases.forEach((p, i) => {
    p.translated = byNumber.get(i + 1) ?? "";
    const size = byCharacter
      ? [...p.translated.replace(/\s/g, "")].length
      : p.translated.split(/\s+/).filter(Boolean).length;
    if (size > (p.end - p.start) * rate) over += 1;
  });
  const missing = phrases.filter((p) => !p.translated).length;
  if (missing) throw new Error(`The translation came back missing ${missing} of ${phrases.length} lines.`);
  log(`  ${phrases.length} lines translated${over ? `, ${over} over budget` : ", all within budget"}`);

  // ── 4. spoken, one line at a time, and checked before moving on ───────
  //
  // Every line is its own request, so nothing carries the voice from one to
  // the next and each is an independent roll of the model. Most are fine; a
  // few come back in the wrong register, or breathy, or — the one that ruins
  // a dub — truncated, with three-quarters of the sentence missing. A take
  // like that is unintelligible however well it is placed.
  //
  // So each take is measured against the clip this voice is cloned from, on
  // the engine's own terms (`consistency.py`: pitch in semitones and timbre
  // as an MFCC distance, combined into one figure where 1.0 is its limit),
  // plus two checks that catch a mangled take at the right pitch: how much of
  // the clip is steadily voiced, and whether its length is credible for the
  // words it contains. A failing take is spoken again, up to twice, and the
  // best of them is kept.
  const voiced: { file: string; start: number }[] = [];
  log(`Speaking with ${request.voice.key}…`);
  let reRolled = 0;
  for (const [i, phrase] of phrases.entries()) {
    stop();
    const text = phrase.translated!;
    const letters = [...text.replace(/\s/g, "")].length;

    const kept = path.join(work, `line-${i}-kept.wav`);
    if (existsSync(kept)) {
      const already = await duration(kept);
      phrase.spoken = already;
      voiced.push({ file: kept, start: phrase.start });
      log(`  line ${i + 1}/${phrases.length}: kept from the earlier attempt (${already.toFixed(1)}s)`);
      continue;
    }

    const attempts: { file: string; seconds: number; score: number; note: string }[] = [];
    for (let attempt = 0; attempt < 1 + MAX_RETAKES; attempt++) {
      const file = path.join(work, `line-${i}${attempt ? `-take${attempt}` : ""}.wav`);
      const spoken = await speak(text, file, {
        voice: request.voice.key,
        style: request.voice.style,
        pace: request.voice.pace,
        mastering: request.voice.mastering,
      });
      const checked = await checkTakes(python, request.voice.key, letters, [file]);
      const take = checked[file];
      const score = takeScore(take);
      attempts.push({ file, seconds: spoken.seconds, score, note: describe(take) });
      if (score <= 1.0) break;          // good enough; stop paying for takes
      if (attempt === 0) reRolled += 1;
    }
    const best = attempts.reduce((a, b) => (b.score < a.score ? b : a));
    phrase.spoken = best.seconds;

    // Room is up to the *next* line's start: the pause after a phrase belongs
    // to that phrase, and using it avoids speeding anything up needlessly.
    const next = phrases[i + 1]?.start ?? videoSeconds;
    const room = Math.max(0.4, next - phrase.start);
    const tempo = best.seconds > room ? Math.min(MAX_TEMPO, best.seconds / room) : 1;
    let file = best.file;
    if (tempo > 1.001) {
      file = path.join(work, `line-${i}-fit.wav`);
      await ffmpeg(["-i", best.file, "-af", `atempo=${tempo.toFixed(4)}`, "-ar", "48000", "-ac", "1", file],
        `fit line ${i + 1}`);
    }
    // Under a name a later attempt will look for, already fitted to its slot.
    await copyFile(file, kept);
    voiced.push({ file: kept, start: phrase.start });
    log(
      `  line ${i + 1}/${phrases.length}: ${best.seconds.toFixed(1)}s into ${room.toFixed(1)}s` +
        (attempts.length > 1 ? ` — ${attempts.length} takes, kept ${best.note}` : ` — ${best.note}`) +
        (tempo > 1.001 ? `, sped ${tempo.toFixed(2)}x` : ""),
    );
  }
  if (reRolled) log(`  ${reRolled} line${reRolled > 1 ? "s" : ""} needed another take`);

  // ── 5. the original's music, without its voice ─────────────────────────
  stop();
  let bed = "";
  if (request.keepMusic) {
    log("Separating the original's music from its voice…");
    const stereo = path.join(work, "original.wav");
    await ffmpeg(["-i", request.source, "-vn", "-ac", "2", "-ar", "44100", stereo], "original audio");
    bed = path.join(work, "bed.wav");
    await run(python, [path.join(PYTHON_DIR, "unvoice.py"), stereo, bed],
      { maxBuffer: 16 << 20, timeout: 30 * 60_000 });
  }

  // ── 6. every line on the original's clock ──────────────────────────────
  stop();
  log("Laying the new voice on the original's timing…");
  const inputs: string[] = ["-f", "lavfi", "-t", videoSeconds.toFixed(3), "-i", "anullsrc=r=48000:cl=mono"];
  const filters: string[] = [];
  const labels: string[] = ["[0:a]"];
  voiced.forEach((line, i) => {
    inputs.push("-i", line.file);
    const ms = Math.round(line.start * 1000);
    filters.push(`[${i + 1}:a]adelay=${ms}|${ms}[v${i}]`);
    labels.push(`[v${i}]`);
  });
  if (bed) {
    inputs.push("-i", bed);
    filters.push(`[${voiced.length + 1}:a]volume=0.35,pan=mono|c0=0.5*c0+0.5*c1[bed]`);
    labels.push("[bed]");
  }
  filters.push(`${labels.join("")}amix=inputs=${labels.length}:normalize=0:duration=first[mix]`);
  filters.push("[mix]loudnorm=I=-16:TP=-1.5:LRA=11[out]");
  const track = path.join(work, "track.m4a");
  await ffmpeg([...inputs, "-filter_complex", filters.join(";"), "-map", "[out]", "-ar", "48000", "-ac", "2", track], "mix");

  // ── 7. back onto the picture ───────────────────────────────────────────
  const title = path.basename(request.source).replace(/\.[^.]+$/, "");
  const outFile = path.join(VIDEO_DIR, `${slug(title)}_${id}.mp4`);
  await ffmpeg(
    ["-i", request.source, "-i", track, "-map", "0:v:0", "-map", "1:a:0",
     "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", outFile],
    "mux",
  );

  const srtFile = outFile.replace(/\.mp4$/, ".srt");
  await writeFile(
    srtFile,
    phrases.map((p, i) => `${i + 1}\n${stamp(p.start)} --> ${stamp(p.end)}\n${p.translated}\n`).join("\n"),
  );

  const { size } = await stat(outFile);
  const result: DubResult = {
    id,
    file: path.basename(outFile),
    srt: path.basename(srtFile),
    title: `${title} — ${request.language}`,
    seconds: await duration(outFile),
    bytes: size,
    created: Date.now(),
    lines: phrases.length,
  };
  await writeFile(outFile.replace(/\.mp4$/, ".json"), JSON.stringify({ ...result, request, phrases }, null, 2));
  await rm(work, { recursive: true, force: true });
  log(`Done in ${((Date.now() - started) / 1000).toFixed(0)}s: ${result.file}`);
  return result;
}
