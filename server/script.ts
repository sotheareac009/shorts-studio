/**
 * Writing the script, at any length.
 *
 * Up to about ninety seconds a script is one answer from Claude and that is
 * the simplest thing that works. A five-minute one is not: forty-odd scenes,
 * each with its narration and its caption pieces, is far more text than a
 * single reply comfortably holds, and a reply that runs out mid-array is not
 * a short script — it is broken JSON, after several minutes of waiting.
 *
 * So a long script is written the way a person would write one: an outline
 * first, then each part on its own, then the parts put together. Each call is
 * small enough to finish, and a part that comes back wrong is re-asked on its
 * own instead of costing the whole script.
 */

import { z } from "zod";
import { askJson } from "./llm.ts";
import {
  isKhmer,
  MUSIC_MOODS,
  plannedScenes,
  SceneSchema,
  scriptPrompt,
  scriptSchemaFor,
  type Script,
  type ScriptRequest,
} from "./prompts.ts";
import { KHMER_NARRATION_GUIDE, tidyKhmer, tidyKhmerChunk } from "./khmerStyle.ts";

/** Above this, the script is written in parts rather than in one answer. */
const IN_ONE_GO = 90;

/** How many seconds of narration one part covers. */
const PART_SECONDS = 60;

export async function write(
  request: ScriptRequest,
  log: (line: string) => void = () => {},
): Promise<Script> {
  const script =
    request.seconds <= IN_ONE_GO
      ? await askJson(scriptPrompt(request), scriptSchemaFor(request), { timeoutMs: 15 * 60_000 })
      : await inParts(request, log);
  return isKhmer(request.language) ? readyForVoice(script) : script;
}

/**
 * The last pass before the voice: fix what the guide asked for but the model
 * still slipped on — a "?", a "៖", Khmer digits, "20ឆ្នាំ", a bracketed cue.
 * Done here rather than by rejecting the answer, because one stray symbol is
 * not worth failing a script that took a minute to write.
 */
function readyForVoice(script: Script): Script {
  return {
    ...script,
    scenes: script.scenes.map((scene) => ({
      ...scene,
      text: tidyKhmer(scene.text),
      chunks: scene.chunks.map(tidyKhmerChunk).filter(Boolean),
    })),
  };
}

const Outline = z.object({
  title: z.string().min(2),
  caption: z.string().min(5),
  hashtags: z.array(z.string()).min(3).max(15),
  musicMood: z.enum(MUSIC_MOODS),
  parts: z
    .array(z.object({ beat: z.string().min(5) }))
    .min(2)
    .max(10),
});

async function inParts(request: ScriptRequest, log: (line: string) => void): Promise<Script> {
  const khmer = isKhmer(request.language);
  const partCount = Math.max(2, Math.min(10, Math.round(request.seconds / PART_SECONDS)));
  const scenes = plannedScenes(request.seconds);
  const perPart = Math.max(3, Math.round(scenes / partCount));
  const partSeconds = Math.round(request.seconds / partCount);

  log(`Planning ${request.seconds}s in ${partCount} parts`);
  const outline = await askJson(
    [
      `Plan a ${request.seconds}-second vertical video — about ${Math.round(request.seconds / 60)} minutes.`,
      `Idea: ${request.idea}`,
      `Tone: ${request.tone}`,
      `Language: ${request.language}. Everything written for the viewer is in ${request.language}.`,
      ``,
      `This is long enough that it has to go somewhere: it needs an argument that`,
      `develops, not ${partCount} restatements of the same point. Each part moves to`,
      `something the one before it earned.`,
      ``,
      `Return ONLY JSON:`,
      `{"title":"...","caption":"...","hashtags":["#..."],`,
      ` "musicMood":"upbeat | calm | dramatic | mysterious | inspiring",`,
      ` "parts":[{"beat":"what this part covers, in English, one sentence"}]}`,
      ``,
      `Exactly ${partCount} parts. Part 1 opens with the hook; the last part ends`,
      `with the call to action.`,
    ].join("\n"),
    Outline,
    { timeoutMs: 10 * 60_000 },
  );
  log(`  "${outline.title}" — ${outline.parts.length} parts`);

  const Part = z
    .object({ scenes: z.array(SceneSchema).min(2) })
    .refine((p) => p.scenes.length <= perPart + 2, {
      path: ["scenes"],
      message: `too many scenes — use at most ${perPart + 2}`,
    });

  const all: Script["scenes"] = [];
  for (const [i, part] of outline.parts.entries()) {
    const first = i === 0;
    const last = i === outline.parts.length - 1;
    log(`  part ${i + 1}/${outline.parts.length}: ${part.beat.slice(0, 60)}`);
    const written = await askJson(
      [
        `Write part ${i + 1} of ${outline.parts.length} of a ${request.language} video script.`,
        `The whole video: ${outline.title} — ${request.idea}`,
        `This part covers: ${part.beat}`,
        i > 0 ? `The part before it ended: "${all[all.length - 1]?.text ?? ""}"` : ``,
        `Tone: ${request.tone}`,
        ``,
        `Return ONLY JSON:`,
        `{"scenes":[{"text":"narration in ${request.language}","imagePrompt":"English description of one photograph","chunks":["...","..."]}]}`,
        ``,
        `Rules:`,
        `- ${perPart} scenes, ${perPart + 2} at the very most. One idea per scene.`,
        first
          ? `- This is the opening: scene 1 must make someone stop scrolling in two seconds.`
          : `- Carry on from the part before. Do not re-introduce the subject.`,
        last ? `- The last scene is the call to action.` : `- Do not end this part with a conclusion; it continues.`,
        khmer
          ? `- This voice speaks Khmer at about 16 characters a second, so this part is` +
            ` about ${Math.round(partSeconds * 16)} Khmer characters in total.`
          : `- The voice reads about 2.5 words a second, so this part is about` +
            ` ${Math.round(partSeconds * 2.5)} words in total.`,
        `- "chunks": the same narration cut into caption pieces of 1-3 words, in order,`,
        `  which joined back together say exactly what "text" says.`,
        khmer ? `  Khmer has no spaces between words, so you decide where the words end.` : ``,
        `- "imagePrompt" is always English, describes ONE image, is vertical 9:16,`,
        `  and must contain no text, no letters, no captions and no logos.`,
        `- Never promise anything untrue, and do not invent statistics.`,
        khmer ? `\n${KHMER_NARRATION_GUIDE}` : ``,
      ]
        .filter(Boolean)
        .join("\n"),
      Part,
      { timeoutMs: 10 * 60_000 },
    );
    all.push(...written.scenes);
  }

  log(`  ${all.length} scenes written`);
  return {
    title: outline.title,
    scenes: all,
    caption: outline.caption,
    hashtags: outline.hashtags,
    musicMood: outline.musicMood,
  };
}
