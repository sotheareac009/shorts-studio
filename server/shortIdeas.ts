/**
 * Ideas to choose a short from, for the Shorts and Batch pages.
 *
 * The same panel as the cartoons' (cartoonIdeas.ts), and the same way of
 * looking at a video and of never giving one twice. What differs is what an
 * idea is: a short has nobody in it and tells something true, so it is an
 * angle on something real and not a story.
 */

import { z } from "zod";
import { askNew, HOW_MANY, hadLines, seenIn, videoLines, wordsOf, type Idea, type Ideas, type Wanting } from "./cartoonIdeas.ts";
import * as library from "./library.ts";
import { scriptPrompt } from "./prompts.ts";

export interface ShortIdeasAsk extends Wanting {
  seconds: number;
  tone: string;
  language: string;
}

export function shortIdeasPrompt(ask: ShortIdeasAsk, video?: { seconds: number; said: string; frames: number }): string {
  const { wanted, moods } = wordsOf(ask);
  return [
    `Think of ${HOW_MANY} ideas for a ${ask.seconds}-second vertical faceless short: a narrator over pictures, with nobody on camera.`,
    `The person making it picks one, and another writer turns it into the script.`,
    ``,
    `That writer will be given the instructions below. They are here only so that you know what the video is like. Do not follow`,
    `them, and do not write a script.`,
    `<writer>`,
    scriptPrompt({ ...ask, idea: "(the chosen idea goes here)" }),
    `</writer>`,
    ``,
    ...(wanted
      ? [`What they want, in their own words:`, `<wanted>`, wanted, `</wanted>`]
      : video
        ? [`They gave no words, only the video.`]
        : [`They have nothing particular in mind. Surprise them. Many of their viewers are in Cambodia, so most of the ideas should matter there.`]),
    ...(video ? videoLines(video, wanted, [
      `is the closest to it and the later ones go further away. Each is a new video of its own: never the same lines or`,
      `the same pictures again, and nothing claimed about a private person seen in it.`,
    ]) : []),
    ...(moods.length ? [``, `How it should feel: ${moods.join(", ")}. Every idea should plainly give that feeling. "Horror" is eerie and tense, never bloody.`] : []),
    ...hadLines(ask.not, "videos", [
      `The same subject with the same point, in other words or in another language, is still the same idea. A subject from above may come`,
      `back only with a different question and a different answer.`,
    ]),
    ``,
    `Each idea:`,
    `- "title": three to seven words that make somebody curious.`,
    `- "idea": one or two plain sentences, at most forty words: the exact question or claim, and what the viewer finds out.`,
    `  Say the answer outright, since the writer needs it. One particular thing, not a category: "Why Angkor's stones were cut`,
    `  this way", not "history facts".`,
    `- True, and something you are sure of. No invented numbers, no "trending" and no rumour. When unsure, choose another idea.`,
    `- It can be told in ${ask.seconds} seconds, and shown in pictures with no words in them.`,
    `- The ${HOW_MANY} are really different from each other: another subject and another kind of surprise.`,
    `- Nothing graphic, no party politics, no advertising, and no medical or money advice that could hurt somebody.`,
    ``,
    `Write them in ${wanted ? "the language they used above" : ask.language}, in everyday words.`,
    ``,
    `Answer as JSON: {"ideas": [{"title": "…", "idea": "…"}]}`,
  ].join("\n");
}

type Saved = { title?: string; request?: { idea?: string } };

/** What the finished shorts were made from. One from before that was kept has only its title. */
const topicsOf = (all: Saved[]): string[] => [
  ...new Set(all.map((one) => [one.title, one.request?.idea].filter(Boolean).join(": ").trim()).filter(Boolean)),
];

/** The ideas that are shorts now, so the page can say so on the idea. */
export const shortIdeasMade = async (): Promise<string[]> => [
  ...new Set(((await library.list()) as Saved[]).map((one) => one.request?.idea?.trim() ?? "").filter(Boolean)),
];

const text = z.string().trim();
/** What the page sent, with the bounds the script is held to. */
const Sent = z.object({
  wanted: text.max(4000).optional(),
  moods: z.array(z.string()).max(8).optional(),
  video: z.string().optional(),
  not: z.array(z.string()).max(3000).optional(),
  seconds: z.number().optional(),
  tone: text.max(200).optional(),
  language: text.max(60).optional(),
});
export function checkShortIdeas(body: unknown): ShortIdeasAsk {
  const got = Sent.safeParse(body ?? {});
  if (!got.success) throw new Error("That could not be read. Try again.");
  const { seconds, tone, language, ...rest } = got.data;
  return {
    ...rest,
    seconds: Math.min(300, Math.max(15, seconds || 45)),
    tone: tone || "Clear and confident",
    language: language || "Khmer",
  };
}

export async function thinkOfShorts(ask: ShortIdeasAsk): Promise<Ideas> {
  const got = ask.video ? await seenIn(ask.video) : undefined;
  // Newest first in the library, and the oldest first here.
  const films = topicsOf((await library.list()) as Saved[]).reverse();
  const ideas: Idea[] = await askNew(
    [...films, ...(ask.not ?? [])],
    (not) => shortIdeasPrompt({ ...ask, not }, got && { seconds: got.seen.seconds, said: got.seen.said, frames: got.pictures.length }),
    got?.pictures,
  );
  return { ideas, ...(got && { heard: !!got.seen.said }) };
}
