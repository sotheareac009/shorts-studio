/**
 * What Claude is asked for, and the exact shape the answer must have.
 *
 * The pacing numbers below are measured, not guessed. Voice Studio's engine
 * (VoxCPM2) speaks Khmer at roughly 16 characters per second — a 63-character
 * line came back as 3.8 s of audio, a 73-character one as 4.0 s. English runs
 * at about 2.5 words per second. Both are in the prompt so the script arrives
 * already the right length, instead of being cut to fit afterwards.
 */

import { z } from "zod";
import { KHMER_NARRATION_GUIDE } from "./khmerStyle.ts";

export const MUSIC_MOODS = ["upbeat", "calm", "dramatic", "mysterious", "inspiring"] as const;

export const NicheSchema = z.object({
  niches: z
    .array(
      z.object({
        name: z.string().min(2),
        why: z.string().min(10),
        audience: z.string().min(3),
        ideas: z.array(z.string().min(5)).min(3).max(5),
      }),
    )
    .min(3)
    .max(6),
});
export type Niches = z.infer<typeof NicheSchema>;

export const SceneSchema = z.object({
  /** What the voice says, in the target language. */
  text: z.string().min(1),
  /** Always English, always a picture — the image model only reads English. */
  imagePrompt: z.string().min(10),
  /**
   * The narration cut into caption-sized pieces.
   *
   * Khmer does not put spaces between words, so nothing downstream can split
   * a line correctly by itself — a space-based splitter would put a whole
   * sentence on screen at once. The model that wrote the sentence is the only
   * thing here that knows where its words end, so it is asked to do the
   * cutting while it still has that context.
   */
  chunks: z.array(z.string().min(1)).min(1),
});

export const ScriptSchema = z.object({
  title: z.string().min(2),
  scenes: z.array(SceneSchema).min(4).max(16),
  caption: z.string().min(5),
  hashtags: z.array(z.string()).min(3).max(15),
  musicMood: z.enum(MUSIC_MOODS),
});
export type Script = z.infer<typeof ScriptSchema>;

/**
 * Scenes for a given length: enough that the picture changes, few enough
 * that no line is a fragment.
 *
 * A short holds a picture for about four and a half seconds, which is right
 * when the whole video is under a minute and the viewer is deciding whether
 * to stay. It is the wrong rule for a five-minute one: it would ask for
 * sixty-seven pictures, and each picture is forty seconds of this Mac's GPU —
 * three quarters of an hour of drawing for one video. Longer videos are also
 * watched differently, by someone who has already decided to watch, so a
 * picture can hold for seven seconds without the thing feeling static.
 */
export function plannedScenes(seconds: number): number {
  if (seconds <= 75) return Math.max(5, Math.min(14, Math.round(seconds / 4.5)));
  return Math.max(14, Math.min(44, Math.round(seconds / 7)));
}

/** Roughly how long this machine needs to make it, in minutes. */
export function effortMinutes(seconds: number, khmer: boolean): number {
  const scenes = plannedScenes(seconds);
  const drawing = (scenes * 40) / 60; // measured: ~37-43s a picture at 4 steps
  const speaking = seconds / (khmer ? 60 : 75); // the voice runs faster than real time
  const stitching = 0.4 + seconds / 180;
  return Math.round((drawing + speaking + stitching) * 10) / 10;
}

/**
 * How fast each language is spoken, for turning a slot into a budget.
 *
 * Languages that do not put spaces between words cannot be budgeted in words
 * — splitting on spaces would find one "word" per sentence and judge every
 * line far too short, so the translation would come back at several times the
 * length it has room for. Those are counted in characters instead, and their
 * rates differ enormously: a Chinese character is close to a whole word,
 * while a Khmer one is a letter.
 *
 * Only Khmer is measured on this engine (16 characters a second, timed across
 * a 22-line video). The rest are reasonable figures for ordinary narration and
 * should be re-measured if a language starts being used seriously.
 */
export const CHARACTER_RATES: Record<string, number> = {
  // 13, not the 16 this started with, and not the 14.8 that was measured.
  //
  // Across 118 spoken lines the engine averaged 14.8 characters a second, but
  // the spread is what matters: the slowest tenth ran at 12.2, and a line
  // budgeted at the average is then a third longer than its slot, past what
  // speeding it up can hide — which is how nine lines in one video came to
  // spill into the next. Budgeting at 13 leaves an average line using 0.88 of
  // its slot and a slow one just fitting. The cost is a slightly shorter
  // script; the alternative is voices overlapping, which no listener forgives.
  khmer: 13, ខ្មែរ: 13,
  thai: 15, ไทย: 15,
  lao: 15,
  burmese: 12, myanmar: 12,
  japanese: 8, 日本語: 8,
  chinese: 5, mandarin: 5, 中文: 5,
};
const WORDS_PER_SECOND = 2.5;

/**
 * The rate for a language, and whether it is counted in characters.
 *
 * Used wherever words have to fit a number of seconds: the dub fitting a
 * line into the slot the picture gives it, and a retelling keeping the same
 * script about the same length in another language.
 */
export function speakingRate(language: string): { rate: number; counts: "characters" | "words" } {
  const key = language.trim().toLowerCase();
  for (const [name, rate] of Object.entries(CHARACTER_RATES)) {
    if (key.includes(name)) return { rate, counts: "characters" };
  }
  return { rate: WORDS_PER_SECOND, counts: "words" };
}

/** Khmer is counted in characters, everything else in words. */
export function isKhmer(language: string): boolean {
  return /khmer|ខ្មែរ/i.test(language);
}

/**
 * The schema for one request, with its length limits built in.
 *
 * A plain schema cannot catch a script that is simply too long, and too long
 * is the common failure: asked for 30 seconds, opus came back with ten scenes
 * and about 48 seconds of speech. Putting the limit in the schema means the
 * existing retry does the arguing — the model is handed its own answer and
 * the exact complaint, which is far more effective than asking again.
 *
 * The tolerance is deliberately loose. A script 20% over is a judgement call
 * about pacing; one 60% over is a different video from the one asked for.
 */
export function scriptSchemaFor(request: ScriptRequest) {
  const cap = plannedScenes(request.seconds) + 2;
  const khmer = isKhmer(request.language);
  const budget = Math.round(request.seconds * (khmer ? 16 : 2.5) * 1.25);
  const unit = khmer ? "characters" : "words";
  return ScriptSchema.refine(
    (script) => script.scenes.length <= cap,
    { path: ["scenes"], message: `too many scenes — use at most ${cap}` },
  ).refine(
    (script) => {
      const text = script.scenes.map((s) => s.text).join(" ");
      const size = khmer ? [...text.replace(/\s/g, "")].length : text.split(/\s+/).filter(Boolean).length;
      return size <= budget;
    },
    {
      path: ["scenes"],
      message:
        `the narration is longer than ${request.seconds} seconds of speech — ` +
        `keep the whole script under ${budget} ${unit} by cutting words, not by cutting the hook or the call to action`,
    },
  );
}

export interface ScriptRequest {
  idea: string;
  seconds: number;
  tone: string;
  /** A language name as a person would write it: "Khmer", "English". */
  language: string;
}

export function researchPrompt(interest: string, platform: string, web: boolean): string {
  return [
    `You are a short-form video strategist. Find niches that work on ${platform} right now`,
    interest ? `within this broad interest: ${interest}.` : `across any topic.`,
    web
      ? `Search the web for what is actually getting views this month, and prefer what you find over what you remember.`
      : `Use what you know; do not claim anything is trending that you cannot stand behind.`,
    ``,
    `Return ONLY JSON, no prose and no code fence:`,
    `{"niches":[{"name":"...","why":"one sentence on why it works now","audience":"who watches it","ideas":["a specific video idea","...3 to 5 of them"]}]}`,
    ``,
    `Rules: 3 to 6 niches. Each idea is a specific video, not a category —`,
    `"Why Angkor's stones were cut this way" rather than "history facts".`,
  ].join("\n");
}

export function scriptPrompt(request: ScriptRequest): string {
  const khmer = isKhmer(request.language);
  const scenes = plannedScenes(request.seconds);

  return [
    `Write the script for a ${request.seconds}-second vertical faceless short.`,
    `Idea: ${request.idea}`,
    `Tone: ${request.tone}`,
    `Language of the narration: ${request.language}. Write the narration ONLY in ${request.language}.`,
    ``,
    `Return ONLY JSON, no prose and no code fence:`,
    `{`,
    `  "title": "short title, in ${request.language}",`,
    `  "scenes": [{"text":"narration in ${request.language}","imagePrompt":"English description of one photograph","chunks":["...","..."]}],`,
    `  "caption": "post caption in ${request.language}",`,
    `  "hashtags": ["#..."],`,
    `  "musicMood": "upbeat | calm | dramatic | mysterious | inspiring"`,
    `}`,
    ``,
    `Rules:`,
    `- ${scenes} scenes, ${scenes + 2} at the very most. One idea per scene.`,
    `- Scene 1 is the hook: it must make someone stop scrolling in two seconds.`,
    `- The last scene is a call to action.`,
    khmer
      ? `- Length: this voice speaks Khmer at about 16 characters per second, so aim for roughly ${Math.round(
          (request.seconds / scenes) * 16,
        )} Khmer characters per scene, and about ${Math.round(
          request.seconds * 16,
        )} characters in total.`
      : `- Length: the voice reads about 2.5 words per second, so aim for roughly ${Math.round(
          (request.seconds / scenes) * 2.5,
        )} words per scene.`,
    `- "chunks": the same narration cut into caption pieces of 1-3 words, in order,`,
    `  which joined back together say exactly what "text" says.`,
    khmer
      ? `  Khmer has no spaces between words, so you must decide where the words end.`
      : ``,
    `- "imagePrompt" is always English, describes ONE image, is vertical 9:16,`,
    `  and must contain no text, no letters, no captions and no logos.`,
    `- Never promise anything untrue, and do not invent statistics.`,
    khmer ? `\n${KHMER_NARRATION_GUIDE}` : ``,
  ]
    .filter(Boolean)
    .join("\n");
}
