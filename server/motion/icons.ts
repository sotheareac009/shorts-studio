/**
 * Logos and icons, looked up by name.
 *
 * A film about JavaScript should show the JavaScript logo, not a rounded
 * rectangle with "JS" typed in it. Two libraries sit on this machine and
 * neither touches the network at render time:
 *
 *  - **Simple Icons**: 3 472 brand marks, each with the brand's own official
 *    colour. That colour is the better half of the deal — it is where a
 *    scene's palette comes from, so a film about JavaScript is built on
 *    #F7DF1E and one about Python on #3776AB, rather than on whatever was
 *    sixth in a list of pretty blues.
 *  - **Lucide**: 2 416 plain icons for everything that is not a brand — a
 *    lock, a clock, a flame, a database.
 *
 * Brand marks belong to their owners; this uses them the way an article
 * uses them, to say what the subject is.
 */

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

export interface Mark {
  /** The path data, ready to drop inside an <svg viewBox="0 0 24 24">. */
  body: string;
  /** The brand's own colour, when it is a brand. */
  hex?: string;
  title: string;
  /** Brands are filled shapes; lucide icons are strokes. They are drawn differently. */
  stroked: boolean;
}

/** `node.js` → `nodedotjs`, `C++` → `cplusplus`: how Simple Icons names things. */
function slugOf(name: string): string {
  return name
    .toLowerCase()
    .replace(/\+/g, "plus")
    .replace(/\./g, "dot")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

let brands: Record<string, { title: string; hex: string; svg: string }> | null = null;

function brandIcons() {
  if (!brands) brands = require("simple-icons") as typeof brands;
  return brands!;
}

/** Everything inside the <svg> of a Simple Icons mark. */
function insideOf(svg: string): string {
  const open = svg.indexOf(">", svg.indexOf("<svg"));
  const close = svg.lastIndexOf("</svg>");
  return open < 0 || close < 0 ? "" : svg.slice(open + 1, close).trim();
}

const LUCIDE = path.join(
  path.dirname(require.resolve("lucide-static/package.json")),
  "icons",
);

/**
 * Find a mark for a name.
 *
 * Brands first, because "react" and "docker" mean one specific thing and a
 * generic icon for them would be wrong. Anything that is not a brand falls
 * through to lucide, and a name neither of them knows returns nothing at all
 * — a scene with no icon is better than a scene with the wrong one.
 */
export function markFor(name: string | undefined, prefer: "any" | "logo" | "icon" = "any"): Mark | null {
  if (!name) return null;
  const slug = slugOf(name);

  // A plain word is not a brand. "rocket" matched Rocket.Chat and "starship"
  // matched a chat app in pink, which is worse than drawing nothing — so when
  // a concept is asked for, only the plain icons are searched.
  if (prefer === "icon") return lucideFor(name);

  const all = brandIcons();
  const key = `si${slug.charAt(0).toUpperCase()}${slug.slice(1)}`;
  const brand = all[key];
  if (brand?.svg) {
    return { body: insideOf(brand.svg), hex: `#${brand.hex}`, title: brand.title, stroked: false };
  }

  return prefer === "logo" ? null : lucideFor(name);
}

/** lucide names are kebab-case: "trending-up", "shield-check". */
function lucideFor(name: string): Mark | null {
  const plain = name.toLowerCase().trim().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "");
  for (const candidate of [plain, plain.replace(/-/g, "")]) {
    const file = path.join(LUCIDE, `${candidate}.svg`);
    if (candidate && existsSync(file)) {
      return {
        body: insideOf(readFileSync(file, "utf8")),
        title: candidate.replace(/-/g, " "),
        stroked: true,
      };
    }
  }
  return null;
}

/** The colour a subject brings with it, if it brings one. */
export function colourOf(name: string | undefined): string | null {
  const mark = markFor(name);
  return mark?.hex ?? null;
}

/**
 * One mark, as SVG.
 *
 * A brand mark is a filled shape and takes the colour it is given; a lucide
 * icon is a stroke and needs its width set in the icon's own units, or it
 * comes out hairline at this size.
 */
export function svgFor(mark: Mark, size: number, colour: string): string {
  const stroke = mark.stroked
    ? ` fill="none" stroke="${colour}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"`
    : ` fill="${colour}"`;
  return (
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}"${stroke}` +
    ` xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${mark.body}</svg>`
  );
}
