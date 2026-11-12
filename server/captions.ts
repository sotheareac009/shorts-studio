/**
 * Captions: when each piece of narration is on screen, and how it looks.
 *
 * The hard part is Khmer. Khmer writes words without spaces, so nothing on
 * this side can split a line into words — which is why the script model
 * returns `chunks` with the sentence already cut at word boundaries. What is
 * left here is timing, and timing has to be measured in *graphemes*, not in
 * `string.length`: "ខ្មែរ" is one syllable of five code units, and counting
 * code units would hold it on screen five times too long.
 *
 * `Intl.Segmenter` does the clustering, so a Khmer consonant with its
 * subscript and vowel counts as the one unit a reader sees.
 */

import { FRAME_H, FRAME_W } from "./images.ts";

export type CaptionStyle = "pop" | "minimal" | "boxed";
export type CaptionPosition = "middle" | "bottom";

export interface Cue {
  start: number;
  end: number;
  text: string;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function graphemes(text: string): number {
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

/** Shortest time a caption may hold, so a one-word chunk is still readable. */
const MIN_CUE = 0.38;

/**
 * Lay a scene's chunks across the time its narration actually takes.
 *
 * Proportional to length rather than evenly spaced: "ដូច្នេះ" and
 * "តាមដងផ្លូវបុរាណ" are not spoken for the same length of time, and even
 * spacing visibly drifts out of sync by the end of a long scene.
 */
export function timeChunks(chunks: string[], start: number, duration: number): Cue[] {
  const pieces = chunks.map((c) => c.trim()).filter(Boolean);
  if (pieces.length === 0) return [];

  const weights = pieces.map((p) => Math.max(1, graphemes(p)));
  const total = weights.reduce((a, b) => a + b, 0);

  const cues: Cue[] = [];
  let at = start;
  pieces.forEach((text, i) => {
    const last = i === pieces.length - 1;
    const span = last ? start + duration - at : (duration * weights[i]) / total;
    const end = last ? start + duration : at + span;
    cues.push({ start: at, end, text });
    at = end;
  });

  // Merge anything too brief to read into its neighbour rather than flashing it.
  const merged: Cue[] = [];
  for (const cue of cues) {
    const previous = merged[merged.length - 1];
    if (previous && cue.end - cue.start < MIN_CUE) {
      previous.end = cue.end;
      previous.text = `${previous.text} ${cue.text}`;
    } else {
      merged.push({ ...cue });
    }
  }
  return merged;
}

/**
 * Chunks to fall back on when the ones from the script do not cover the line.
 *
 * The model leaves punctuation out of its chunks, which is fine, but a reply
 * that drops whole words is not: the captions would then say something the
 * voice does not. Coverage is measured in graphemes, and anything under 70%
 * is thrown away in favour of cutting the text mechanically.
 */
export function chunksFor(text: string, chunks: string[] | undefined): string[] {
  const covered = (chunks ?? []).reduce((n, c) => n + graphemes(c), 0);
  if (chunks && chunks.length > 0 && covered >= graphemes(text) * 0.7) return chunks;

  // Latin text splits on spaces; Khmer has none, so it is cut by length.
  if (/\s/.test(text.trim()) && /[A-Za-z]/.test(text)) {
    const words = text.split(/\s+/).filter(Boolean);
    const out: string[] = [];
    for (let i = 0; i < words.length; i += 2) out.push(words.slice(i, i + 2).join(" "));
    return out;
  }
  const units = [...segmenter.segment(text)].map((s) => s.segment);
  const out: string[] = [];
  for (let i = 0; i < units.length; i += 9) out.push(units.slice(i, i + 9).join(""));
  return out.filter((s) => s.trim());
}

/**
 * Group cues into the lines that appear on screen together.
 *
 * "Pop + highlight" shows a short phrase and colours the word being spoken,
 * which needs the neighbouring words present — one word alone has nothing to
 * highlight against. A line ends when it is long enough to read, or when the
 * clock jumps, which is how a scene boundary shows up here: cues inside a
 * scene are laid end to end, so any gap at all means a new scene, and a line
 * must never span two.
 */
function intoLines(cues: Cue[], maxCues = 3, maxGraphemes = 20): Cue[][] {
  const lines: Cue[][] = [];
  let line: Cue[] = [];
  let size = 0;
  for (const cue of cues) {
    const previous = line[line.length - 1];
    const newScene = !!previous && cue.start - previous.end > 0.001;
    const full = line.length >= maxCues || size + graphemes(cue.text) > maxGraphemes;
    if (previous && (newScene || full)) {
      lines.push(line);
      line = [];
      size = 0;
    }
    line.push(cue);
    size += graphemes(cue.text);
  }
  if (line.length) lines.push(line);
  return lines;
}

function timestamp(seconds: number, comma: boolean): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const frac = ms % 1000;
  return comma
    ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(frac).padStart(3, "0")}`
    : `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(Math.floor(frac / 10)).padStart(2, "0")}`;
}

export function toSrt(cues: Cue[]): string {
  return cues
    .map((c, i) =>
      [i + 1, `${timestamp(c.start, true)} --> ${timestamp(c.end, true)}`, c.text, ""].join("\n"),
    )
    .join("\n");
}

/** Only Latin letters have case; Khmer is left exactly as written. */
export function upper(text: string): string {
  return text.replace(/[a-z]/g, (c) => c.toUpperCase());
}

function escape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}").replace(/\n/g, "\\N");
}

interface AssLook {
  size: number;
  outline: number;
  shadow: number;
  border: 1 | 3;
  /** &HAABBGGRR */
  primary: string;
  back: string;
  highlight: string;
  bold: 0 | 1;
}

const LOOKS: Record<CaptionStyle, AssLook> = {
  // Big, heavy, thick outline: the TikTok default, readable on any picture.
  pop: {
    size: 122, outline: 9, shadow: 4, border: 1,
    primary: "&H00FFFFFF", back: "&H80000000", highlight: "&H0027E0FF", bold: 1,
  },
  minimal: {
    size: 96, outline: 5, shadow: 3, border: 1,
    primary: "&H00FFFFFF", back: "&H80000000", highlight: "&H00FFFFFF", bold: 0,
  },
  // BorderStyle 3 draws the box; the "back" colour is that box.
  boxed: {
    size: 98, outline: 12, shadow: 0, border: 3,
    primary: "&H00FFFFFF", back: "&HA0101010", highlight: "&H0027E0FF", bold: 1,
  },
};

/**
 * An .ass subtitle file, which is what gets burned in.
 *
 * `.srt` goes to the viewer as a separate download; `.ass` is what libass
 * draws, because it is the only one of the two that can place text in the
 * middle of a 9:16 frame, colour one word and scale it.
 */
export function toAss(
  cues: Cue[],
  options: { style: CaptionStyle; position: CaptionPosition; uppercase: boolean },
): string {
  const look = LOOKS[options.style];
  // \an5 centres on the point; \an2 sits on the bottom margin.
  const align = options.position === "middle" ? 5 : 2;
  const marginV = options.position === "middle" ? 0 : Math.round(FRAME_H * 0.17);

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${FRAME_W}`,
    `PlayResY: ${FRAME_H}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour," +
      " Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline," +
      " Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Caption,Kantumruy Pro,${look.size},${look.primary},${look.highlight},&H00101010,${look.back},` +
      `${look.bold},0,0,0,100,100,0,0,${look.border},${look.outline},${look.shadow},${align},` +
      `${Math.round(FRAME_W * 0.08)},${Math.round(FRAME_W * 0.08)},${marginV},0`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const centred = options.position === "middle" ? `{\\pos(${FRAME_W / 2},${FRAME_H / 2})}` : "";
  const show = (text: string) => escape(options.uppercase ? upper(text) : text);
  const event = (cue: Cue, text: string) =>
    `Dialogue: 0,${timestamp(cue.start, false)},${timestamp(cue.end, false)},Caption,,0,0,0,,${centred}${text}`;

  const body: string[] = [];
  if (options.style === "pop") {
    // The phrase stays put and the spoken word lights up inside it: one event
    // per word, each drawing the whole line. `\r` puts the rest of the line
    // back to the style's own colour and size.
    for (const line of intoLines(cues)) {
      line.forEach((active, index) => {
        const text = line
          .map((cue, i) =>
            i === index
              ? `{\\c${look.highlight}\\fscx108\\fscy108}${show(cue.text)}{\\r}`
              : show(cue.text),
          )
          .join(" ");
        body.push(event(active, text));
      });
    }
  } else {
    // One piece at a time, with a small entry pop for "boxed".
    for (const cue of cues) {
      const pop = options.style === "boxed" ? `{\\fscx112\\fscy112\\t(0,110,\\fscx100\\fscy100)}` : "";
      body.push(event(cue, `${pop}${show(cue.text)}`));
    }
  }

  return [...header, ...body, ""].join("\n");
}
