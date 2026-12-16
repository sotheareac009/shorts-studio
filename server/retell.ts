/**
 * The same short, said in another language.
 *
 * Asked for a video in Khmer and English, the obvious thing to do is write
 * two scripts. It is also the wrong thing: two scripts mean two sets of
 * scenes, two sets of pictures to draw — forty seconds of GPU each — and two
 * videos that are about the same idea without being the same video. What a
 * person means by "also in English" is this video, in English.
 *
 * So the script is written once, in one language, and retold in the others.
 * The scenes stay as they are, which means:
 *
 * * **The pictures are drawn once** and every language shares them. On a
 *   ten-scene short that is about seven minutes of drawing saved per extra
 *   language, and it is the only reason a second language is cheap.
 * * **The structure holds.** Scene 3 is the same beat in both, so a video
 *   that works in Khmer works in English rather than being re-planned.
 * * **Only the voice and the captions change**, which is exactly what was
 *   asked for.
 *
 * Each line is given the seconds the original occupies and a budget for that
 * many seconds at the target language's own pace, so the retold video comes
 * out about the same length rather than a third longer. The budget is
 * guidance, not a cut: a scene's picture is held for as long as its line
 * takes, so going over costs length, never sync.
 */

import { z } from "zod";
import { KHMER_NARRATION_GUIDE, tidyKhmer, tidyKhmerChunk } from "./khmerStyle.ts";
import { askJson } from "./llm.ts";
import { isKhmer, speakingRate, type Script } from "./prompts.ts";

/**
 * How long a line takes to say in the language it is written in.
 *
 * The same measure the budget uses, run backwards: count the line the way
 * that language is counted, divide by that language's rate. It is the only
 * way to compare a Khmer line with an English one, since one is letters and
 * the other words.
 */
export function lineSeconds(text: string, language: string): number {
  const { rate, counts } = speakingRate(language);
  const size =
    counts === "characters"
      ? [...text.replace(/\s/g, "")].length
      : text.split(/\s+/).filter(Boolean).length;
  return size / rate;
}

/** What a line of that many seconds may run to in the target language. */
export function budgetFor(seconds: number, language: string): number {
  const { rate } = speakingRate(language);
  // A floor, because a two-word original must not become a one-word budget
  // the model cannot say anything inside.
  return Math.max(4, Math.round(seconds * rate));
}

/**
 * Two language names that mean the same language.
 *
 * "Khmer" and "ខ្មែរ" are one language, and retelling a Khmer script in Khmer
 * would be a model call that can only make it worse. Compared loosely on
 * purpose — the list the page offers is short and fixed, so a substring match
 * is enough and costs nothing when it is wrong in the other direction.
 */
export function sameLanguage(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (!left || !right) return false;
  if (left === right) return true;
  // Khmer has two names people type, and only that pair needs the help.
  return isKhmer(left) && isKhmer(right);
}

const Retold = z.object({
  title: z.string().min(1),
  caption: z.string().min(3),
  hashtags: z.array(z.string().min(2)).min(3).max(15),
  scenes: z
    .array(
      z.object({
        n: z.number().int().positive(),
        text: z.string().min(1),
        chunks: z.array(z.string().min(1)).min(1),
      }),
    )
    .min(1),
});

/**
 * The prompt, built from the script's own lines and their measured lengths.
 *
 * Separated from the call so a test can read what the model is actually
 * asked — the rules below are the difference between a dub that sounds
 * written and one that sounds spoken, and they are easy to break by accident.
 */
export function retellPrompt(script: Script, from: string, to: string): string {
  const khmer = isKhmer(to);
  const { counts } = speakingRate(to);
  const unit = counts === "characters" ? "characters" : "words";
  const listing = script.scenes
    .map((scene, i) => {
      const seconds = lineSeconds(scene.text, from);
      return `${i + 1}. [${seconds.toFixed(1)}s, about ${budgetFor(seconds, to)} ${unit}] ${scene.text}`;
    })
    .join("\n");

  return [
    `You are writing the ${to} narration for a short video that already exists in ${from}.`,
    `You are not translating it. You are saying the same thing to a ${to} audience, the`,
    `way someone speaking ${to} would actually say it.`,
    ``,
    `The video is called "${script.title}". Read the whole script first and work out what`,
    `it is — a fact, a story, a how-to, an argument, a joke — who it is talking to, and`,
    `how it sounds. Then write every line in that voice.`,
    ``,
    `The lines, in order. Each carries the seconds it runs for in ${from} and a budget`,
    `that fits those seconds at a natural ${to} speaking pace:`,
    ``,
    listing,
    ``,
    `How to write it:`,
    `- Line 1 is the hook. It has two seconds to stop someone scrolling, and a hook that`,
    `  works in ${from} is often not the sentence that works in ${to} — write the one`,
    `  that works.`,
    `- The last line is the call to action. Keep it a call to action.`,
    `- Say what the line MEANS, not what its words are. Rebuild the sentence if that is`,
    `  what it takes — change the order, split it, join it — as long as a listener ends`,
    `  up knowing the same thing.`,
    `- Keep every fact. Shorter means fewer words, never less said.`,
    `- Use everyday spoken ${to}, not written or formal language.`,
    `- An idiom becomes the ${to} way of saying that idea, or plain words. Never a`,
    `  word-for-word version of the image behind it.`,
    `- Keep a term translated the same way every time it appears.`,
    `- Keep in English, in Latin letters, anything that is a name or a technical term:`,
    `  product and brand names, places as they are normally written, tools, commands.`,
    `  Do not invent a ${to} word for one.`,
    `- Write numbers and times the way they are spoken, not as digits.`,
    `- Stay near each line's budget. Meaning first, then length; never pad to fill time.`,
    ``,
    `"chunks" is the same line cut into caption pieces of one to three words, in order,`,
    `which joined back together say exactly what "text" says.`,
    khmer
      ? `${to} has no spaces between words, so you must decide where the words end.`
      : ``,
    ``,
    `Return ONLY JSON, no prose and no code fence:`,
    `{`,
    `  "title": "the video's title, in ${to}",`,
    `  "caption": "the post caption, in ${to}",`,
    `  "hashtags": ["#..."],`,
    `  "scenes": [{"n":1,"text":"...","chunks":["...","..."]}]`,
    `}`,
    `One entry per numbered line above, in order, all ${script.scenes.length} of them.`,
    `Hashtags: 3 to 15, the ones a ${to} audience would actually search.`,
    khmer ? `\n${KHMER_NARRATION_GUIDE}` : ``,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The script as it would be said in `to`.
 *
 * `imagePrompt` and `musicMood` come back untouched: the pictures are already
 * drawn and the music does not change because the words did. The scene count
 * is held to exactly — a retelling that dropped a scene would leave a picture
 * with nothing to say over it.
 */
export async function retell(
  script: Script,
  from: string,
  to: string,
  log: (line: string) => void = () => {},
): Promise<Script> {
  if (sameLanguage(from, to)) return script;

  log(`Saying it in ${to}…`);
  const retold = await askJson(
    retellPrompt(script, from, to),
    Retold.refine((r) => r.scenes.length === script.scenes.length, {
      path: ["scenes"],
      message: `there must be exactly ${script.scenes.length} scenes, one per numbered line`,
    }),
    { timeoutMs: 15 * 60_000 },
  );

  const byNumber = new Map(retold.scenes.map((scene) => [scene.n, scene]));
  const khmer = isKhmer(to);
  const scenes = script.scenes.map((scene, i) => {
    const said = byNumber.get(i + 1);
    if (!said) throw new Error(`The ${to} retelling came back missing line ${i + 1}.`);
    const text = khmer ? tidyKhmer(said.text) : said.text.trim();
    const chunks = (khmer ? said.chunks.map(tidyKhmerChunk) : said.chunks.map((c) => c.trim()))
      .filter(Boolean);
    return {
      ...scene,
      text,
      // A line whose chunks all tidied away still has to show something, so
      // the whole line becomes one caption rather than none.
      chunks: chunks.length ? chunks : [text],
    };
  });

  log(`  ${scenes.length} lines in ${to}, over the same ${scenes.length} pictures`);
  return {
    ...script,
    title: retold.title.trim(),
    caption: retold.caption.trim(),
    hashtags: retold.hashtags.map((tag) => tag.trim()).filter(Boolean),
    scenes,
  };
}
