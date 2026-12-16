/**
 * One diagram the camera flies around.
 *
 * Every scene so far has been its own frame: a drawing, a line, some pills,
 * then a cut to the next one. That is a slideshow with good typography, and
 * it is why six scenes about one system feel like six subjects. The reference
 * film does the opposite — it builds one world, keeps it on screen for the
 * whole explanation, and moves the camera to whichever part is being talked
 * about. Nothing cuts; the view travels.
 *
 * So a film can declare a system once — boxes and the links between them —
 * and any scene can say "look at the server" and "run a request from the
 * client to it". The diagram is drawn once, outside the scenes, and the
 * camera is interpolated between what consecutive scenes asked to see. The
 * scenes themselves are then only words.
 *
 * The positions are the script's: nodes sit on a 0–100 grid, which is small
 * enough that a model places them sensibly and abstract enough that the
 * renderer can lay them out at any size.
 */

import { markFor, svgFor } from "./icons.ts";

export interface SystemNode {
  id: string;
  label: string;
  /** A second line under the label — a role, a protocol, a number. */
  note?: string;
  /** A logo or icon name for the box. */
  icon?: string;
  /** Where it sits, 0–100 in each direction. */
  at: [number, number];
  /** A wider box for something that holds other things. */
  wide?: boolean;
}

export interface SystemLink {
  from: string;
  to: string;
  label?: string;
  /** Drawn as a return path — dashed, and curving the other way. */
  back?: boolean;
}

export interface SystemMap {
  nodes: SystemNode[];
  links: SystemLink[];
}

/** The box the diagram is drawn in, in page pixels. */
export const WORLD = { w: 1080, h: 1000, top: 300 };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** `host->client` and `host>client` both name the same link. */
export function linkId(link: SystemLink): string {
  return `${link.from}>${link.to}`;
}

export function placeOf(node: SystemNode): { x: number; y: number } {
  return { x: (node.at[0] / 100) * WORLD.w, y: (node.at[1] / 100) * WORLD.h };
}

/**
 * The curve between two boxes.
 *
 * Bowed rather than straight, and bowed the other way for a return path, so
 * a request and its answer are two lines the eye can tell apart rather than
 * one line with arrows at both ends.
 */
function curve(a: { x: number; y: number }, b: { x: number; y: number }, back: boolean): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const bow = (back ? -1 : 1) * Math.min(90, len * 0.18);
  // Perpendicular to the line, so the bow is always sideways to it.
  const cx = mx + (-dy / len) * bow;
  const cy = my + (dx / len) * bow;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

export function worldHtml(map: SystemMap, accent: string): string {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));

  const links = map.links
    .map((link) => {
      const a = byId.get(link.from);
      const b = byId.get(link.to);
      if (!a || !b) return "";
      const d = curve(placeOf(a), placeOf(b), !!link.back);
      const id = esc(linkId(link));
      return (
        `<g class="wlink" data-link="${id}">` +
        `<path class="wire" d="${d}"/>` +
        `<path class="pulse" d="${d}"/>` +
        (link.label
          ? `<text class="wlabel"><textPath href="#t-${id}" startOffset="50%">${esc(link.label)}</textPath></text>` +
            `<path id="t-${id}" d="${d}" fill="none" stroke="none"/>`
          : "") +
        `</g>`
      );
    })
    .join("");

  const nodes = map.nodes
    .map((node) => {
      const at = placeOf(node);
      const mark = markFor(node.icon, node.icon ? "any" : "icon");
      return (
        `<div class="wnode${node.wide ? " wide" : ""}" data-node="${esc(node.id)}"` +
        ` style="left:${at.x.toFixed(1)}px;top:${at.y.toFixed(1)}px">` +
        `<div class="wbox">` +
        (mark ? `<span class="wmark">${svgFor(mark, 52, mark.hex ?? accent)}</span>` : "") +
        `<span class="wname">${esc(node.label)}</span>` +
        (node.note ? `<span class="wnote">${esc(node.note)}</span>` : "") +
        `</div></div>`
      );
    })
    .join("");

  return (
    `<div class="world"><div class="world-cam">` +
    `<svg class="wires" viewBox="0 0 ${WORLD.w} ${WORLD.h}" width="${WORLD.w}" height="${WORLD.h}">${links}</svg>` +
    nodes +
    `</div></div>`
  );
}

/** What the page's clock needs to know: where everything is. */
export function worldData(map: SystemMap): {
  nodes: Record<string, { x: number; y: number }>;
  box: typeof WORLD;
} {
  const nodes: Record<string, { x: number; y: number }> = {};
  for (const node of map.nodes) nodes[node.id] = placeOf(node);
  return { nodes, box: WORLD };
}
