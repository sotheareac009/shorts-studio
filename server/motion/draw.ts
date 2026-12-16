/**
 * Diagrams the script draws itself.
 *
 * Three thousand brand logos and two thousand icons still cannot cover what a
 * video might be about. Ask for a rocket and you get the Rocket.Chat logo;
 * ask for "stage separation" and you get nothing. The only way out of a fixed
 * vocabulary is to stop having one, so a scene can carry its own drawing:
 * Claude writes the paths, and this draws them.
 *
 * What makes that safe is the box they are drawn in. A path is strokes inside
 * a fixed viewBox, in the scene's colour, at a width this file decides — so
 * the worst a bad drawing can be is an ugly squiggle in the right place, at
 * the right size, in the right colour. It cannot overlap the headline, leave
 * the frame, load anything, or run anything: everything but the path data
 * itself is thrown away before it reaches the page.
 */

/** A path is numbers and the twenty letters SVG uses for drawing. Nothing else. */
const SAFE = /^[MmLlHhVvCcSsQqTtAaZz0-9\s.,+\-eE]+$/;

export interface Drawing {
  /** Up to twelve paths, each a plain `d` attribute. */
  paths: string[];
  /** The square they are drawn in. Always 0 0 100 100 by the time it is used. */
  label?: string;
  /** How it arrives: traced on, raised, turned, or breathing. */
  motion?: "trace" | "rise" | "spin" | "pulse";
  /** Which paths are filled rather than stroked, by index. */
  fill?: number[];
}

/**
 * Keep what is a drawing and throw away the rest.
 *
 * A model asked for path data will sometimes send a whole `<svg>` element, or
 * a path with a style attribute on it, or something that is not a path at
 * all. Rather than trusting any of it, the `d` is pulled out, checked
 * character by character against what SVG path syntax actually is, and
 * dropped if it is anything else.
 */
export function readDrawing(raw: unknown): Drawing | null {
  const given = raw as Partial<Drawing> & { d?: string[]; svg?: string };
  const from = Array.isArray(given?.paths) ? given.paths : Array.isArray(given?.d) ? given.d : [];
  const paths: string[] = [];

  for (const item of from.slice(0, 12)) {
    if (typeof item !== "string") continue;
    // A whole <path d="…"> is acceptable; only the d survives it.
    const inner = /\bd\s*=\s*["']([^"']+)["']/.exec(item);
    const data = (inner ? inner[1] : item).trim();
    if (!data || data.length > 2000 || !SAFE.test(data)) continue;
    // It has to start somewhere: a path that never moves draws nothing.
    if (!/^[Mm]/.test(data)) continue;
    paths.push(data);
  }
  if (!paths.length) return null;

  const motion = given?.motion;
  return {
    paths,
    label: typeof given?.label === "string" ? given.label.slice(0, 40) : undefined,
    motion:
      motion === "trace" || motion === "rise" || motion === "spin" || motion === "pulse"
        ? motion
        : "trace",
    fill: Array.isArray(given?.fill)
      ? given.fill.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < paths.length)
      : [],
  };
}

/**
 * The drawing, as SVG.
 *
 * Stroked rather than filled, because a stroke can be traced on and a fill
 * cannot, and because a single-weight line drawing sits with the rest of the
 * design where a filled blob would not. The dash length is set per path from
 * a rough guess at its length — tracing does not need to be exact, it needs
 * to finish.
 */
export function drawingSvg(drawing: Drawing, size: number, colour: string): string {
  const body = drawing.paths
    .map((d, i) => {
      const filled = drawing.fill?.includes(i);
      const guess = Math.min(900, Math.max(120, d.length * 3));
      return (
        `<path d="${d}" ${filled ? `fill="${colour}" stroke="none"` : `fill="none" stroke="${colour}"`}` +
        ` stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"` +
        ` data-len="${guess}" style="stroke-dasharray:${guess};stroke-dashoffset:${guess}"/>`
      );
    })
    .join("");
  return (
    `<svg class="drawn" viewBox="0 0 100 100" width="${size}" height="${size}"` +
    ` xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`
  );
}
