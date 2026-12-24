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
import { SIZE, type Shape } from "./cartoonShape.ts";

export type CaptionStyle = "pop" | "minimal" | "boxed";
export type CaptionPosition = "middle" | "bottom";

export interface CaptionColours {
  /** The spoken word, as #RRGGBB. */
  highlight?: string;
  /** Every other word in the group, as #RRGGBB. */
  text?: string;
}

/**
 * `#RRGGBB` as ASS writes colours, which is `&HAABBGGRR` — alpha first and the
 * channels backwards. Anything unparseable falls back rather than throwing: a
 * bad colour in the interface should not fail a render that has already cost
 * minutes of voice.
 */
export function assColour(hex: string | undefined, fallback: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!match) return fallback;
  const [r, g, b] = [0, 2, 4].map((i) => match[1].slice(i, i + 2).toUpperCase());
  return `&H00${b}${g}${r}`;
}

export interface Cue {
  start: number;
  end: number;
  text: string;
  /**
   * Whether a real space goes in front of this piece on screen.
   *
   * Khmer runs its words together and uses a space only between phrases, so
   * joining every piece with a space — which is what this did at first —
   * writes the sentence wrongly and looks like broken Khmer to anyone who
   * reads it. Where the original has no space, the pieces are glued with a
   * zero-width space instead: nothing is drawn, but the line can still break
   * there if it has to.
   */
  space: boolean;
}

/** One piece of narration, and whether a space precedes it. */
export interface Piece {
  text: string;
  space: boolean;
}

/** Invisible, but a legal line-break opportunity. */
export const GLUE = "\u200b";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function graphemes(text: string): number {
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

/** Shortest time a caption may hold, so a one-word chunk is still readable. */
/**
 * The shortest a cue may be before it is merged into the one before it.
 *
 * 0.38s was right when a cue was a phrase of one to three words. It is
 * catastrophic now that a cue is a single word: a Khmer word takes about
 * 0.2 seconds to say, so every one of them fell under the limit and was
 * glued to its neighbour — a twenty-word scene collapsed into two cues
 * holding the whole sentence, which the width guard then condensed to a
 * quarter of its proper width. That is the crushed, unreadable line.
 *
 * In the pop style nothing flashes at 0.14s anyway: the group of words stays
 * on screen for its whole span and only the yellow moves between them, which
 * is the entire point of highlighting word by word.
 */
const MIN_CUE = 0.14;

/**
 * Lay a scene's chunks across the time its narration actually takes.
 *
 * Proportional to length rather than evenly spaced: "ដូច្នេះ" and
 * "តាមដងផ្លូវបុរាណ" are not spoken for the same length of time, and even
 * spacing visibly drifts out of sync by the end of a long scene.
 */
export function timeChunks(input: Piece[] | string[], start: number, duration: number): Cue[] {
  const pieces: Piece[] = input
    .map((p) => (typeof p === "string" ? { text: p, space: true } : p))
    .map((p) => ({ ...p, text: p.text.trim() }))
    .filter((p) => p.text);
  if (pieces.length === 0) return [];

  const weights = pieces.map((p) => Math.max(1, graphemes(p.text)));
  const total = weights.reduce((a, b) => a + b, 0);

  const cues: Cue[] = [];
  let at = start;
  pieces.forEach((piece, i) => {
    const last = i === pieces.length - 1;
    const span = last ? start + duration - at : (duration * weights[i]) / total;
    const end = last ? start + duration : at + span;
    cues.push({ start: at, end, text: piece.text, space: piece.space });
    at = end;
  });

  // Merge anything too brief to read into its neighbour rather than flashing it.
  const merged: Cue[] = [];
  for (const cue of cues) {
    const previous = merged[merged.length - 1];
    if (previous && cue.end - cue.start < MIN_CUE) {
      previous.end = cue.end;
      previous.text = `${previous.text}${cue.space ? " " : GLUE}${cue.text}`;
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
  // Khmer is cut by ICU's dictionary, and the script's own chunks are not
  // consulted at all.
  //
  // They were, and it produced the worst captions yet. The model writes them
  // only sometimes — a fourteen-scene script came back with none — and the
  // fallback then cut the line every nine clusters, blind to where words end:
  //
  //   នេះគឺជាអាចម៍ដាយណូ | ស័រពិតៗ។ វាវែ | ងជាងសាមសិបសង់ | ទីម៉ែត្រវែងជាងបន្ទា
  //
  // Half of those are not words. ICU knows the same line as នេះ · គឺជា ·
  // អាចម៍ · ដាយណូស័រ · ពិត · វា · វែង · ជាង · សាមសិប · សង់ទីម៉ែត្រ ·
  // បន្ទាត់, which is what a reader expects to see light up. A dictionary
  // beats a guess every time, so the guess is gone.
  if (/[\u1780-\u17FF]/.test(text)) return intoWords(text);

  const covered = (chunks ?? []).reduce((n, c) => n + graphemes(c), 0);
  if (chunks && chunks.length > 0 && covered >= graphemes(text) * 0.7) return chunks;

  // Latin has spaces, so its words are not in doubt.
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length) return words;
  return [text];
}

/**
 * Groups for the pop style: 2–4 words, never wider than the reference allows.
 *
 * Width is estimated from the measured 55.6 px per Khmer cluster rather than
 * counted in characters, because a group of four short words and one of four
 * long ones are not the same size on screen, and the reference never lets a
 * group exceed about 600 px or wrap to two lines.
 */
function intoGroups(cues: Cue[]): Cue[][] {
  const groups: Cue[][] = [];
  let group: Cue[] = [];
  let width = 0;
  for (const cue of cues) {
    const previous = group[group.length - 1];
    const cueWidth = graphemes(cue.text) * POP.pxPerGrapheme;
    const newScene = !!previous && cue.start - previous.end > 0.001;
    const full =
      group.length >= POP.maxWords ||
      (group.length >= POP.minWords && width + cueWidth > POP.maxWidth) ||
      // Never past the edge of the picture, whatever the word count.
      (group.length >= 1 && width + cueWidth > POP.hardWidth);
    if (previous && (newScene || full)) {
      groups.push(group);
      group = [];
      width = 0;
    }
    group.push(cue);
    width += cueWidth;
  }
  if (group.length) groups.push(group);
  return groups;
}

/**
 * The caption pieces of a line, each marked with whether a space precedes it.
 *
 * The chunks the script model returns drop punctuation and spacing, so the
 * spacing is recovered by walking the original text: whatever was skipped
 * between one piece and the next says whether the writer put a space there.
 */
/**
 * One word at a time, for Khmer.
 *
 * The script writes caption pieces, and for Khmer it writes them badly: it
 * has no reliable sense of where a word ends, so pieces arrive as
 * "មួយគីឡូម៉ែត្រគូប។" — seventeen clusters and four words in one highlight.
 * The point of highlighting as the voice speaks is that one word lights up at
 * a time, so the pieces are cut again here.
 *
 * ICU's Khmer dictionary does the cutting, through Intl.Segmenter: it knows
 * that "មួយគីឡូម៉ែត្រគូប" is មួយ · គីឡូម៉ែត្រ · គូប, which no amount of
 * counting clusters would ever work out. Punctuation it returns on its own is
 * put back on the word before it, because "?" is not a word and should not
 * get a highlight of its own.
 */
const words = new Intl.Segmenter("km", { granularity: "word" });

export function intoWords(piece: string): string[] {
  if (!/[\u1780-\u17FF]/.test(piece)) return [piece];
  const out: string[] = [];
  for (const { segment } of words.segment(piece)) {
    if (!segment) continue;
    // A run with no letters in it — a comma, a khan, a space — belongs to
    // whatever came before rather than standing on its own.
    const letters = /[\u1780-\u17A2\u17DC\u17E0-\u17E9A-Za-z0-9]/.test(segment);
    if (!letters && out.length) out[out.length - 1] += segment;
    else if (letters || out.length === 0) out.push(segment);
  }
  // Trailing spaces came in with the punctuation; the word itself is what is
  // shown and measured.
  const kept = out.map((w) => w.trim()).filter(Boolean);
  if (!kept.length) return [piece];

  // Nothing is merged by length here, and the attempt is worth recording: a
  // rule that glued any one-cluster piece onto the word before it looked
  // reasonable and was wrong, because a Khmer cluster is often a whole word —
  // វា is one cluster and means "it". It produced "ណូស័រពិ | តៗ។ វា". ICU's
  // boundaries are left exactly as ICU drew them.
  return kept;
}

export function piecesFor(text: string, chunks: string[] | undefined): Piece[] {
  // Each piece the script wrote, cut down to single words.
  const list = chunksFor(text, chunks).flatMap(intoWords);
  const pieces: Piece[] = [];
  let cursor = 0;
  list.forEach((piece, index) => {
    const at = text.indexOf(piece, cursor);
    const between = at >= 0 ? text.slice(cursor, at) : "";
    if (at >= 0) cursor = at + piece.length;
    pieces.push({
      text: piece,
      // A piece the model reworded cannot be located; fall back to the script
      // it is written in — Latin needs its spaces, Khmer does not.
      space: index > 0 && (at >= 0 ? /\s/.test(between) : /^[A-Za-z0-9]/.test(piece)),
    });
  });
  return pieces;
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
  // Grouped, not word by word: a subtitle file is read, and one word per
  // entry is unreadable in any player.
  return intoGroups(cues)
    .map((group, i) =>
      [
        i + 1,
        `${timestamp(group[0].start, true)} --> ${timestamp(group[group.length - 1].end, true)}`,
        group.map((c, j) => (j === 0 ? c.text : `${c.space ? " " : GLUE}${c.text}`)).join(""),
        "",
      ].join("\n"),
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

const LOOKS: Record<Exclude<CaptionStyle, "pop">, AssLook> = {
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
 * How much of a 1080x1920 frame the phone's own interface covers.
 *
 * TikTok publishes no safe-area spec: there is no official number to look
 * up, and the figures vendors measure differ by more than the thing being
 * measured. For the bottom of a 1080x1920 video they run from 240 px to
 * 660 px, with 320-480 the common range for an ordinary post and 660 only
 * for an in-feed ad. The post's caption, the username, the music ticker and
 * the lower half of the button rail all live down there, and Reels and
 * Shorts put their own furniture in much the same place.
 *
 * 480 is the top of that common range, chosen deliberately. A caption that
 * clears it is readable on all three apps. The two mistakes are not the same
 * size: a hundred pixels too cautious puts the words a little higher than
 * the reference, and a hundred pixels too bold means the viewer cannot read
 * them at all.
 */
export const PHONE_UI = {
  /** Caption, username, music ticker, and the button rail's lower half. */
  bottom: 480,
  /** The search button and the "Following / For you" tabs. */
  top: 240,
  /** The button rail on the right, and the rounded corners on both sides. */
  side: 120,
} as const;

/**
 * "Pop + highlight", measured off a funshort.app video frame by frame rather
 * than designed. Every number here came from `reference/funshort_reference.mp4`
 * (1080×1920, 30 fps) and can be re-derived from it:
 *
 *   position      caption ink centred on y = 1501, x centred on 537 ≈ 540
 *   size          the group `ចំណាយច្រើនជាងអ្វីដែល` is 556 px wide, 83 px tall
 *   highlight     sampled #FCE401 — a saturated yellow, not the #FFD60A the
 *                 written brief guessed
 *   pop           90% → 95.5% → 100% across frames 47–50, so ~110 ms, and it
 *                 plays once per group, not once per word
 *
 * The font is Noto Sans Khmer Black — a static Black instance cut from the
 * variable font, because libass cannot pick a weight inside one. At the size
 * that matches the reference's height it is too wide, so it is condensed to
 * 80%: that lands 557×83 against the reference's 556×83. Kantumruy Pro Bold
 * condensed to 86% matches the box just as closely (559×81) but is visibly
 * lighter than the reference, which is why it is not the one used here.
 */
const POP = {
  font: "Noto Sans Khmer Black",
  size: 134,
  /** Condensed, to match the reference's proportions. */
  scaleX: 80,
  outline: 6.5,
  shadow: 4,
  white: "&H00FFFFFF",
  /** #FCE401 as &HAABBGGRR. */
  highlight: "&H0001E4FC",
  outlineColour: "&H00000000",
  /** A soft dark drop shadow, about 56% opaque. */
  back: "&H70000000",
  /**
   * Where `\pos` is put, which is not where the ink lands: with `\an5` the
   * position is the line box's centre, and this font's vertical metrics put
   * the drawn glyphs 8 px above it. Measured against the reference's ink
   * centre of y = 1501, so this is 1509.
   *
   * This is the reference's own line and it is no longer the default: see
   * `POP_SAFE_Y` below. It is kept because every other number here is
   * measured against the same frames, and because it is the line to come
   * back to if the phone interface this now dodges ever changes shape.
   */
  y: 1509,
  /** How far the ink sits above `y`, from this font's vertical metrics. */
  inkAbove: 8,
  /** The drawn height of one line of this type: 83 px of ink, measured. */
  inkHeight: 83,
  /**
   * The group enters at 84% and reaches full size in 110 ms.
   *
   * Read off the reference frame by frame: 84.7% at the first frame of the
   * group, then 90.1%, 95.5%, 100% — four frames at 30 fps. An earlier pass
   * put the start at 90%, having mistaken the second frame for the first.
   */
  popScale: 0.84,
  popMs: 110,
  /** 2–4 words, and never wider than this. */
  maxWords: 4,
  minWords: 2,
  maxWidth: 600,
  /**
   * The width the frame actually allows, which is a different thing from
   * `maxWidth` above.
   *
   * `maxWidth` is a look — the reference keeps its lines short. This is what
   * the phone allows: 1080 less the button rail on the right and the same
   * margin on the left, which is 840. It was 880 — the picture's own edge
   * less 40 px — and that is 20 px per side under TikTok's like, comment and
   * share buttons, which sit at exactly the height the words do. A group is
   * never allowed past this however few words it holds, and a single word
   * that cannot fit is condensed until it does. Before any of this there was
   * no limit at all when a group had fewer than `minWords` in it, so one long
   * word ran off both edges of the video.
   */
  hardWidth: FRAME_W - 2 * PHONE_UI.side,
  /**
   * Mean width of one Khmer cluster at this size, for deciding where a group
   * ends. Measured on the reference's own two groups as rendered here: 558 px
   * for ten clusters and 509 px for eleven, so 46–56 px depending on the
   * cluster, and 51 as the average. Both of the reference's groups fit inside
   * `maxWidth` at this figure, which is the test that matters — an estimate
   * that split them where the reference does not would be wrong however
   * precise it looked.
   */
  pxPerGrapheme: 51,
} as const;

/**
 * Where the pop line goes: as low as it can sit and still be read.
 *
 * Derived rather than chosen, from the measured size of the type. The ink is
 * 83 px tall and sits 8 px above `\pos`, and the outline and the drop shadow
 * hang a further 10.5 px below it, so the lowest `\pos` that keeps every
 * drawn pixel out of the bottom `PHONE_UI.bottom` is this one: 1396, with
 * the shadow's last row landing exactly on 1440.
 */
export const POP_SAFE_Y = Math.floor(
  FRAME_H - PHONE_UI.bottom - (POP.inkHeight / 2 + POP.outline + POP.shadow) + POP.inkAbove,
);

/**
 * Every pixel the pop line draws, for whoever has to keep clear of it.
 *
 * The numbers are all measured and all in `POP` above; this is them put
 * together, so that a check can ask where the words actually land instead of
 * repeating the arithmetic and drifting from it.
 */
export function popInk(y: number = POP_SAFE_Y): { top: number; bottom: number; width: number } {
  const centre = y - POP.inkAbove;
  return {
    top: centre - POP.inkHeight / 2 - POP.outline,
    // The shadow is cast down and to the right, so it is the last thing drawn.
    bottom: centre + POP.inkHeight / 2 + POP.outline + POP.shadow,
    width: POP.hardWidth,
  };
}

/**
 * The pop line centred in the frame, for `position: "middle"`.
 *
 * The ink, not the box: `\pos` sits 8 px under the glyphs, so putting the
 * position itself on 960 would hang the words slightly low of centre.
 */
export const POP_MIDDLE_Y = FRAME_H / 2 + POP.inkAbove;

/**
 * Where the pop line goes for a chosen position.
 *
 * It ignored the position until now, and said so in a comment — the style was
 * measured off one reference video and pinned where that video put it. That
 * was defensible while the only honest answer was "the reference's line", and
 * it stopped being defensible once the page offered a Middle/Bottom switch
 * that silently did nothing for the style it ships with.
 */
export function popLine(position: CaptionPosition | undefined, shape: Shape = "tall"): number {
  if (shape === "wide") {
    // No phone interface over a wide video, only a player's own bar along the
    // very bottom, so the words sit lower than they do on a tall one.
    const ink = position === "middle" ? SIZE.wide.h / 2 : 960;
    return Math.round(ink + POP.inkAbove * WIDE_TYPE);
  }
  return position === "middle" ? POP_MIDDLE_Y : POP_SAFE_Y;
}

/**
 * How much smaller the type is on a wide picture. The frame is little more
 * than half as tall, and at full size one line would take a tenth of it.
 */
const WIDE_TYPE = 0.8;

/**
 * The strip a picture must keep clear for the captions, at a position.
 *
 * Rounded outwards to a tidy ten, so a tall cluster or a heavy outline still
 * has room. A brief is given these numbers; nothing anywhere repeats the
 * arithmetic.
 */
export function captionBandFor(position: CaptionPosition, shape: Shape = "tall"): { top: number; bottom: number } {
  if (shape === "wide") {
    const centre = popLine(position, shape) - POP.inkAbove * WIDE_TYPE;
    const half = (POP.inkHeight / 2 + POP.outline) * WIDE_TYPE;
    return {
      top: Math.floor((centre - half) / 10) * 10,
      bottom: Math.ceil((centre + half + POP.shadow * WIDE_TYPE) / 10) * 10,
    };
  }
  const ink = popInk(popLine(position));
  return { top: Math.floor(ink.top / 10) * 10, bottom: Math.ceil(ink.bottom / 10) * 10 };
}

/**
 * The top of the strip the captions need, for a picture that has to keep it
 * clear.
 *
 * A cartoon or an explainer draws its own signs, titles and cards, and will
 * happily put one exactly where the words land — one real video came back
 * with a label under the caption. Those briefs are given this number, so the
 * band and the captions cannot drift apart: it is the highest pixel the line
 * draws, rounded down to a tidy ten so a tall cluster still has room.
 */
export const CAPTION_BAND = captionBandFor("bottom").top;

/**
 * An .ass subtitle file, which is what gets burned in.
 *
 * `.srt` goes to the viewer as a separate download; `.ass` is what libass
 * draws, because it is the only one of the two that can place text in the
 * middle of a 9:16 frame, colour one word and scale it.
 */
export function toAss(
  cues: Cue[],
  options: {
    style: CaptionStyle;
    position: CaptionPosition;
    uppercase: boolean;
    colours?: CaptionColours;
    /**
     * Where the pop style's line sits, in frame pixels.
     *
     * Overrides `position`, for a caller that needs an exact line rather
     * than one of the two the page offers. Left out, `bottom` is the lowest
     * the line can go without the phone's own interface covering it, and
     * `middle` is the centre of the frame. The reference's own height,
     * `POP.y`, is 113 px below the bottom line and was the default until
     * posts came back with TikTok's caption and buttons on top of the words.
     */
    y?: number;
    /** The picture they are burned into. Only the pop style knows wide. */
    shape?: Shape;
  },
): string {
  // The reference's own colours stand in whenever the interface sends none.
  const highlight = assColour(options.colours?.highlight, POP.highlight);
  const plain = assColour(options.colours?.text, POP.white);
  const show = (text: string) => escape(options.uppercase ? upper(text) : text);

  // ── Pop + highlight ────────────────────────────────────────────────────
  // Its own style line, its own grouping, and its own two heights: the look
  // is pinned to the reference video, the height is not. See `popLine`.
  if (options.style === "pop") {
    const y = options.y ?? popLine(options.position, options.shape);
    const frame = SIZE[options.shape ?? "tall"];
    const type = options.shape === "wide" ? WIDE_TYPE : 1;
    const sized = (n: number) => Number((n * type).toFixed(2));
    const header = [
      "[Script Info]",
      "ScriptType: v4.00+",
      `PlayResX: ${frame.w}`,
      `PlayResY: ${frame.h}`,
      // 2: never wrap. A group is built to fit on one line by construction,
      // and the reference never shows two.
      "WrapStyle: 2",
      "ScaledBorderAndShadow: yes",
      "YCbCr Matrix: TV.709",
      "",
      "[V4+ Styles]",
      "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour," +
        " BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle," +
        " BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
      `Style: Pop,${POP.font},${sized(POP.size)},${plain},${highlight},${POP.outlineColour},` +
        `${POP.back},0,0,0,0,${POP.scaleX},100,0,0,1,${sized(POP.outline)},${sized(POP.shadow)},5,40,40,0,0`,
      "",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ];

    // The pop is expressed against the style's own ScaleX, so a condensed
    // style still starts at 90% of *its* width rather than of 100%.
    const fromX = Math.round(POP.scaleX * POP.popScale);
    const fromY = Math.round(100 * POP.popScale);
    const pop =
      `\\fscx${fromX}\\fscy${fromY}` +
      `\\t(0,${POP.popMs},\\fscx${POP.scaleX}\\fscy100)`;

    const body: string[] = [];
    for (const group of intoGroups(cues)) {
      // One word can still be wider than the frame on its own, and a word
      // cannot be broken in half. It is squeezed instead: the same line, a
      // little narrower, which reads as emphasis rather than as a fault.
      const wide = group.reduce((n, cue) => n + graphemes(cue.text) * POP.pxPerGrapheme, 0);
      const squeeze = wide > POP.hardWidth ? POP.hardWidth / wide : 1;
      const scaleX = Math.round(POP.scaleX * squeeze);
      const fit = squeeze < 1 ? `\\fscx${scaleX}` : "";
      group.forEach((active, index) => {
        const text = group
          .map((cue, i) => {
            const glue = i === 0 ? "" : cue.space ? " " : GLUE;
            // Only the spoken word is yellow; the ones before it go back to
            // white, which is what makes this different from karaoke fill.
            const colour = i === index ? highlight : plain;
            return `${glue}{\\c${colour}}${show(cue.text)}`;
          })
          .join("");
        // The animation belongs to the group, so only its first line carries
        // it — otherwise every word would re-pop and the line would judder.
        const enter =
          index === 0
            ? squeeze < 1
              ? `\\fscx${Math.round(scaleX * POP.popScale)}\\fscy${fromY}` +
                `\\t(0,${POP.popMs},\\fscx${scaleX}\\fscy100)`
              : pop
            : fit;
        body.push(
          `Dialogue: 0,${timestamp(active.start, false)},${timestamp(active.end, false)},Pop,,0,0,0,,` +
            `{\\an5\\pos(${frame.w / 2},${y})${enter}}${text}`,
        );
      });
    }
    return [...header, ...body, ""].join("\n");
  }

  // ── Minimal and boxed: one piece at a time, unchanged ──────────────────
  const look = LOOKS[options.style];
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
    `Style: Caption,Kantumruy Pro,${look.size},${assColour(options.colours?.text, look.primary)},` +
      `${assColour(options.colours?.highlight, look.highlight)},&H00101010,${look.back},` +
      `${look.bold},0,0,0,100,100,0,0,${look.border},${look.outline},${look.shadow},${align},` +
      `${Math.round(FRAME_W * 0.08)},${Math.round(FRAME_W * 0.08)},${marginV},0`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const centred = options.position === "middle" ? `{\\pos(${FRAME_W / 2},${FRAME_H / 2})}` : "";
  // Minimal and boxed put one cue on screen at a time and then replace it,
  // so a word on its own would flash past. They are given the same groups the
  // pop style builds, shown whole for the group's whole span.
  const body = intoGroups(cues).map((group) => {
    const enter = options.style === "boxed" ? `{\\fscx112\\fscy112\\t(0,110,\\fscx100\\fscy100)}` : "";
    const text = group
      .map((cue, i) => (i === 0 ? cue.text : `${cue.space ? " " : GLUE}${cue.text}`))
      .join("");
    return (
      `Dialogue: 0,${timestamp(group[0].start, false)},${timestamp(group[group.length - 1].end, false)},Caption,,0,0,0,,` +
      `${centred}${enter}${show(text)}`
    );
  });

  return [...header, ...body, ""].join("\n");
}
