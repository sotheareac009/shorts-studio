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
  const khmer = /khmer|ខ្មែរ/i.test(request.language);
  // Scene count follows length: too many scenes on a short video and every
  // line is a fragment; too few and the picture never changes.
  const scenes = Math.max(5, Math.min(14, Math.round(request.seconds / 4.5)));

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
    `- About ${scenes} scenes. One idea per scene.`,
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
  ]
    .filter(Boolean)
    .join("\n");
}
