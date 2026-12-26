/**
 * How a film ends.
 *
 * A film used to be exactly as long as its voice, so it stopped on the last
 * word with the camera still moving. Now there is a moment after that word:
 * the picture goes on without anybody speaking, a circle closes on it, and
 * "The End" stands there in the film's own language.
 *
 * The circle and the words are captions, one a frame, so they go on in the
 * one encode there is and no film is encoded twice. The picture under them is
 * drawn like the rest, so nothing here is a frozen frame.
 */

import { SIZE, type Shape } from "./cartoonShape.ts";

/** Seconds after the last word, in all. */
export const ENDING = 3.4;
/** How long before the end the circle starts to close, how long that takes, and when the words come up. */
const CLOSES = 1.8;
const CLOSING = 0.6;
const WORDS = 1.3;

/** Not black, which is what a broken film looks like. */
const DARK = "&H00261724&";
const CREAM = "&H00D9EFFB&";

const THE_END: Record<string, string> = {
  khmer: "ចប់", english: "The End", vietnamese: "Hết", french: "Fin", chinese: "完",
};
export const theEnd = (language = "") => THE_END[language.trim().toLowerCase()] ?? "The End";

/** The silence after the last word. One from before there was an ending has none. */
export const quietAfter = (seconds: number, lastWord: number): number => (seconds - lastWord >= ENDING - 0.5 ? seconds - lastWord : 0);

const stamp = (seconds: number) => {
  const cs = Math.max(0, Math.round(seconds * 100));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(cs / 360_000)}:${two(Math.floor(cs / 6000) % 60)}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
};

/** The whole frame with a round hole in it. The hole goes the other way round, which is what makes it one. */
const around = (w: number, h: number, r: number): string => {
  const all = `m -20 -20 l ${w + 20} -20 l ${w + 20} ${h + 20} l -20 ${h + 20}`;
  if (r < 1) return all;
  const [x, y, k] = [w / 2, h * 0.46, r * 0.5523];
  const n = (...at: number[]) => at.map((one) => Math.round(one)).join(" ");
  return `${all} m ${n(x, y - r)} b ${n(x - k, y - r, x - r, y - k, x - r, y)} b ${n(x - r, y + k, x - k, y + r, x, y + r)}` +
    ` b ${n(x + k, y + r, x + r, y + k, x + r, y)} b ${n(x + r, y - k, x + k, y - r, x, y - r)}`;
};

/** The style line and the events, for the end of an .ass file. */
export function endingAss(seconds: number, language: string | undefined, shape: Shape = "tall", fps = 30): { style: string; events: string[] } {
  const { w, h } = SIZE[shape];
  // Khmer letters are drawn small for their size.
  const size = Math.round((/[\u1780-\u17ff]/.test(theEnd(language)) ? 400 : 230) * (shape === "wide" ? 0.8 : 1));
  const widest = Math.hypot(w / 2, h * 0.54) + 10;
  const first = Math.round((seconds - CLOSES) * fps);
  const steps = Math.round(CLOSING * fps);
  // Half a frame early, so rounding never leaves a frame between two of them.
  const at = (frame: number) => (frame - 0.5) / fps;
  const shape_ = (from: number, to: number, r: number) =>
    `Dialogue: 5,${stamp(from)},${stamp(to)},End,,0,0,0,,{\\an7\\pos(0,0)\\bord0\\shad0\\1c${DARK}\\p1}${around(w, h, r)}`;
  const events = Array.from({ length: steps }, (_, n) => {
    const t = (n + 1) / steps;
    return shape_(at(first + n), at(first + n + 1), widest * (1 - t * t * (3 - 2 * t)));
  });
  events.push(shape_(at(first + steps), seconds + 1, 0));
  // Never quite still: a picture that stops looks like a player that has.
  events.push(
    `Dialogue: 6,${stamp(seconds - WORDS)},${stamp(seconds + 1)},End,,0,0,0,,` +
      `{\\an5\\pos(${w / 2},${Math.round(h * 0.46)})\\fad(180,0)\\fscx82\\fscy82\\t(0,220,\\fscx100\\fscy100)\\t(220,${WORDS * 1000},\\fscx108\\fscy108)}${theEnd(language)}`,
  );
  return {
    style: `Style: End,Kantumruy Pro,${size},${CREAM},${CREAM},${DARK},${DARK},-1,0,0,0,100,100,0,0,1,0,0,5,40,40,0,0`,
    events,
  };
}

/** An .ass file with the ending in it. */
export function withEnding(ass: string, seconds: number, language: string | undefined, shape?: Shape): string {
  const { style, events } = endingAss(seconds, language, shape);
  return `${ass.replace(/\n\[Events\]/, () => `${style}\n\n[Events]`).trimEnd()}\n${events.join("\n")}\n`;
}

/** What whoever builds a 3D explainer is told about it. */
export const endingFor3d = (frames: number, quiet: number): string[] => {
  if (!quiet) return [];
  const from = frames - quiet, closes = frames - Math.round(CLOSES * 30);
  return [
    ``,
    `## The ending`,
    ``,
    `The last word is over at frame ${from}. Frames ${from} to ${frames - 1} have nobody speaking, and they are why the film does not stop dead.`,
    `Stay in the last scene: the thing goes on working, slows or comes to rest, and the camera eases back to show all of it, near`,
    `the middle and a little above it. Take titles and numbers away by frame ${closes - 6}: a circle closes on the picture from frame ${closes} with`,
    `"The End" on it, laid on by \`tools/finish.sh\`. Do not draw that yourself, but do draw the frames under it. The music rests by itself.`,
  ];
};

/** What the animator is told about it. */
export const endingRules = (frames: number, quiet: number): string[] => {
  if (!quiet) return [];
  const from = frames - quiet, closes = frames - Math.round(CLOSES * 30), shut = closes + Math.round(CLOSING * 30);
  return [
    ``,
    `## The ending`,
    ``,
    `The last word is over at frame ${from}. Frames ${from} to ${frames - 1} have nobody speaking: they are the end scene, and`,
    `they are why the film does not stop dead. This wins over "no outro" in \`STYLE_BIBLE.md\`. Give it a row in the plan.`,
    ``,
    `- Stay in the place of the last shot. Whatever move carries the last line comes to rest by about frame ${from + 10}, then the`,
    `  camera eases slowly back so we see where everybody ended up. No new cut, no new event and no new joke.`,
    `- The people keep living in it: the reaction to the twist plays out, somebody laughs, shakes their head or goes back to`,
    `  work, and the main character has a last small gesture. Keep the main one near the middle, a little above it.`,
    `- A circle closes on the picture from frame ${closes} and is shut at ${shut}, with "The End" on it. That is laid on by`,
    `  \`tools/finish.sh\`. Do not draw a circle, a fade, a card or those words yourself, but do draw the frames under it.`,
    `- Music: from the end of the last phrase it comes back warm and finishes its tune, with one last soft note about`,
    `  a second before \`timing["duration"]\`. It must sound finished, not cut. A last laugh or sigh is welcome; read its`,
    `  time from the last phrase's \`end\`.`,
  ];
};
