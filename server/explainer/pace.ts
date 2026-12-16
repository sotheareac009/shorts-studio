/**
 * The pace dial.
 *
 * It used to be three words — slow, normal, fast — and three words is the
 * wrong shape for this control. "Fast" is a long way from "normal", and a
 * person who finds normal a little slow and fast much too quick has nowhere
 * to go: that is exactly what happened on the first voiced lesson, which was
 * made at "fast" and came back quicker than anybody wanted.
 *
 * So the dial is a number now, and the three words are what that number is
 * called when something downstream can only understand words. Everything
 * that reads a pace reads it through here, so there is one mapping rather
 * than one per caller.
 *
 * ── What the number means ──────────────────────────────────────────────
 *
 * 1 is the style's own rhythm, and it is the default. Below 1 is slower in
 * every sense that is actually under this engine's control:
 *
 *  - a lesson's steps get longer, so there are fewer of them in the same
 *    minutes (see `stepsFor`);
 *  - each card is given fewer words to say, so more of it is silence (see
 *    `budgetFor`);
 *  - the voice model is asked to read slowly.
 *
 * Above 1 is the reverse. The ends are 0.7 and 1.3 because past those the
 * lesson stops being the same film: at 1.5 a three-minute video wants nine
 * steps, and nobody remembers nine things.
 */

/** The slowest and briskest the dial goes. */
export const SLOWEST = 0.7;
export const QUICKEST = 1.3;

/** Where the dial sits when nobody has touched it. */
export const NATURAL = 1;

/** What the three old words are worth on the dial. */
const WORDS: Record<string, number> = { slow: 0.8, normal: NATURAL, natural: NATURAL, fast: 1.2 };

/**
 * The dial as a number, from whatever a request carried.
 *
 * Briefs saved before the slider existed hold "slow", "normal" or "fast", and
 * a video remade from one of those should come back the same as it was.
 */
export function paceValue(pace: string | number | undefined): number {
  return paceGiven(pace) ?? NATURAL;
}

/**
 * The dial, or nothing at all.
 *
 * `paceValue` answers "where is the dial", and for that an unreadable value
 * is simply the middle. Some callers need the other question — "did anyone
 * actually set this?" — because they have a fallback of their own to fall
 * through to. The voiceover is one: it reads the dial off the voice settings
 * first and off the brief second, and a junk value in the first must not
 * answer as "natural" and swallow the real setting in the second.
 */
export function paceGiven(pace: string | number | undefined): number | undefined {
  if (typeof pace === "number") {
    return Number.isFinite(pace) ? Math.min(QUICKEST, Math.max(SLOWEST, pace)) : undefined;
  }
  const word = String(pace ?? "").trim().toLowerCase();
  if (!word) return undefined;
  if (word in WORDS) return WORDS[word];
  // A number that arrived as text, from a hand-edited request.
  const n = Number(word);
  return Number.isFinite(n) ? Math.min(QUICKEST, Math.max(SLOWEST, n)) : undefined;
}

/**
 * The nearest of the three words.
 *
 * For everything that cannot take a number: the briefs the skills read, and
 * the voice model, whose own pace setting has three positions and not
 * thirteen. The dial's finer steps still do something at those settings —
 * they change the lesson's own timing — but the reading speed itself moves in
 * three, and saying so is better than implying otherwise.
 */
export function paceWord(pace: string | number | undefined): "slow" | "normal" | "fast" {
  const value = paceValue(pace);
  if (value <= 0.92) return "slow";
  if (value >= 1.08) return "fast";
  return "normal";
}

/** The dial in words, for a log line or a form. */
export function paceLabel(pace: string | number | undefined): string {
  const value = paceValue(pace);
  if (value <= 0.75) return "much slower";
  if (value < 0.95) return "slower";
  if (value <= 1.05) return "natural";
  if (value < 1.25) return "brisker";
  return "much brisker";
}
