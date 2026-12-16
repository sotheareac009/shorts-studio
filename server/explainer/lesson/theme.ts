/**
 * The lesson's colours, which belong to the person making the video.
 *
 * Everything else about this style is fixed — the rail, the card, the four
 * beats, the way a quiz resolves — because that is what makes a series of
 * them feel like one course. The colours are the part that should not be
 * fixed: a channel has its own, and a lesson that cannot wear them looks like
 * somebody else's.
 *
 * Five is the whole set. More knobs than that and a video stops being
 * designed and starts being configured, which is how a clean screen turns
 * into seven colours fighting.
 *
 * ── Why the sanitising is not optional ─────────────────────────────────
 *
 * These values arrive from a text box and are written into a stylesheet. A
 * value that is not a colour is a way to write arbitrary CSS into a page this
 * engine then runs in a browser, so nothing reaches the page that is not six
 * hex digits. Anything else quietly falls back to the default rather than
 * failing the render — a mistyped colour should cost you a colour, not a
 * three-minute job.
 */

export interface LessonTheme {
  /** The page behind everything: near-black, and the darker the better. */
  background: string;
  /** The teaching colour. What is being pointed at right now. */
  accent: string;
  /** The other side of a comparison, and the second half of a flow. */
  second: string;
  /** A right answer. */
  good: string;
  /** The words. */
  text: string;
}

/**
 * The default dress, measured off the reference this style was built from:
 * near-black with a warm amber as the teaching colour, a cool cyan as its
 * opposite, and a green that only ever means "this one is right".
 */
export const DEFAULT_THEME: LessonTheme = {
  background: "#0B0B0D",
  accent: "#F0A830",
  second: "#4FC9D9",
  good: "#5BD6A0",
  text: "#ECEFF4",
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#abc` → `#aabbcc`, so every colour downstream is the same six digits. */
function full(hex: string): string {
  const clean = hex.trim().toLowerCase();
  if (clean.length !== 4) return clean;
  return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
}

/** One colour, or the default in its place. */
function colour(given: string | undefined, fallback: string): string {
  return given && HEX.test(given.trim()) ? full(given) : fallback;
}

/** A theme from whatever the form sent, with every missing or bad value filled in. */
export function themeFrom(given?: Partial<LessonTheme>): LessonTheme {
  return {
    background: colour(given?.background, DEFAULT_THEME.background),
    accent: colour(given?.accent, DEFAULT_THEME.accent),
    second: colour(given?.second, DEFAULT_THEME.second),
    good: colour(given?.good, DEFAULT_THEME.good),
    text: colour(given?.text, DEFAULT_THEME.text),
  };
}

/** The three channels of a `#rrggbb`. */
export function rgb(hex: string): [number, number, number] {
  const n = parseInt(full(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The same colour, see-through: `tint("#f0a830", 0.12)`. */
export function tint(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * A colour mixed towards another, by eye rather than by colour science.
 *
 * Used for the card surfaces, which are the background nudged a few percent
 * towards the accent so that a yellow lesson and a blue one do not share the
 * same grey furniture.
 */
export function mix(from: string, to: string, amount: number): string {
  const a = rgb(from);
  const b = rgb(to);
  const at = Math.max(0, Math.min(1, amount));
  const out = a.map((v, i) => Math.round(v + (b[i] - v) * at));
  return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Whether a colour is light enough to need dark text on it.
 *
 * The accent is used as a fill behind small labels — a step number, the
 * letter of a chosen answer — and an amber chip with white text on it is
 * unreadable at phone size. Rec. 709 luma, the same number every video tool
 * uses for this.
 */
export function isLight(hex: string): boolean {
  const [r, g, b] = rgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.6;
}

/** Text that can be read on top of a colour. */
export const on = (hex: string, dark: string): string => (isLight(hex) ? dark : "#ffffff");
