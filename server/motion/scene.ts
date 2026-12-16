import { colourOf } from "./icons.ts";
import type { Drawing } from "./draw.ts";
import type { SystemMap } from "./world.ts";

/**
 * What a motion scene is made of.
 *
 * A scene is four things stacked up the frame: a small label, a drawing, a
 * headline, and a row of pills. Everything else — the glow behind it, when
 * each part arrives, which word turns colour and when — is derived, because a
 * video of forty scenes cannot be written by hand and a template that asks
 * for a position in pixels is a template nobody will fill in twice.
 */

/** One side of a comparison: a name, and the mark for it if there is one. */
export interface Side {
  /** What it is called on screen. */
  text: string;
  /** A logo or icon name — "react", "lock". Left out, the text carries it. */
  name?: string;
  note?: string;
}

/** The drawings. Built from type, boxes and real marks — never from an image. */
export type Art =
  /** A code-ish card: a title bar and rows of key/value, like a decoded token. */
  | { kind: "card"; title: string; rows: { key: string; value?: string; dim?: boolean }[] }
  /** A browser window with a few lines in it. */
  | { kind: "browser"; title: string; lines: { text: string; dim?: boolean }[] }
  /** A rack of servers, one of them picked out. */
  | { kind: "servers"; count: number; active?: number; label?: string }
  /** One mark, large: the logo of the thing the scene is about. */
  | { kind: "icon"; name: string; label?: string; prefer?: "any" | "logo" | "icon" }
  /** A diagram the script drew itself, for anything no library has. */
  | { kind: "draw"; drawing: Drawing }
  /** A row of marks — a stack, a set of tools, an ecosystem. */
  | { kind: "icons"; items: { name: string; label?: string }[] }
  /** Two things weighed against each other, each with its own mark. */
  | { kind: "versus"; left: Side; right: Side }
  /** A row of boxes with a user under one of them — a session stuck to a server. */
  | { kind: "sticky"; count: number; at: number; label?: string }
  /** One big number, and what it is. Works for any subject there is. */
  | { kind: "stat"; value: string; label?: string }
  /** Two to four numbered boxes in a row: a process, in order. */
  | { kind: "steps"; steps: string[] }
  /** A few labelled bars, for comparing sizes without a chart library. */
  | { kind: "bars"; bars: { label: string; value: number }[] }
  /** A phone, with lines of something in it. */
  | { kind: "phone"; title?: string; lines: string[] }
  /**
   * The film's own diagram, with the camera on part of it.
   *
   * Unlike every other drawing, this one is not in the scene: it belongs to
   * the film and stays on screen across all the scenes that use it, so the
   * view travels between them instead of cutting.
   */
  | { kind: "system"; focus?: string[]; flow?: string[]; }
  /** Nothing — the headline carries the scene on its own. */
  | { kind: "none" };

/**
 * How a scene is arranged.
 *
 * Content variety is not the same as edit variety: six scenes that each hold
 * a different drawing, in the same three bands of the frame, are six slides.
 * The layout is what the eye reads as an edit, so it is chosen per scene —
 * the line worth remembering gets the whole frame, the number gets to be
 * enormous, and a run of three identical compositions is broken up whether
 * the script asked for it or not.
 */
export type Layout = "classic" | "hero" | "flip" | "quote" | "list";

/**
 * How one scene is composed, as five decisions rather than a named preset.
 *
 * Five presets is still five: two films land on the same arrangement often,
 * and a scene about one enormous number wants a different frame from a scene
 * listing three things, whatever the film around it chose. These dials are
 * what a layout is made of, so the script sets them from what the scene
 * means — and they multiply into roughly nine hundred arrangements instead
 * of five.
 *
 * They cannot produce a broken frame. The scene is a column that lays itself
 * out, so nothing here can overlap anything else or fall off the edge; the
 * dials decide size, order and where the weight sits, and the browser does
 * the arithmetic.
 */
export interface Composition {
  /** How much of the frame the drawing is given. */
  art: "none" | "small" | "medium" | "large" | "full";
  /** Above the words, below them, or behind them as a wash. */
  artAt: "above" | "below" | "behind";
  /** Where the weight of the scene sits. */
  block: "top" | "centre" | "bottom";
  /** The size of the headline. */
  text: "s" | "m" | "l" | "xl";
  /** Where the pills go, if there are any. */
  pills: "below" | "above" | "none";
}

export const COMPOSITION: Composition = {
  art: "medium",
  artAt: "above",
  block: "centre",
  text: "m",
  pills: "below",
};

/** The old named layouts, kept as starting points a script can still name. */
export const PRESETS: Record<Layout, Composition> = {
  classic: { art: "medium", artAt: "above", block: "centre", text: "m", pills: "below" },
  hero:    { art: "large",  artAt: "above", block: "centre", text: "s", pills: "below" },
  flip:    { art: "medium", artAt: "below", block: "centre", text: "m", pills: "below" },
  quote:   { art: "none",   artAt: "above", block: "centre", text: "xl", pills: "below" },
  list:    { art: "small",  artAt: "above", block: "top",    text: "s", pills: "below" },
};

/**
 * How the whole film is dressed.
 *
 * A look is not a colour scheme. It changes the weight of the type, whether
 * edges glow or are flat, how square the corners are, how a part arrives and
 * how one scene hands over to the next — so two films made from two ideas do
 * not look like the same template with the words swapped.
 */
export type Look = "glow" | "poster" | "mono";

export const LOOKS: Look[] = ["glow", "poster", "mono"];

/**
 * The dials that make one film's composition its own.
 *
 * A look alone is not enough: three looks means every fourth film repeats,
 * and two films that both sit centred with stacked pills read as the same
 * template however different their colours are. These are independent, so
 * they multiply — three looks times two alignments times three heights times
 * three pill styles times three speeds times four backdrops is six hundred
 * and forty-eight arrangements, and the first thing a viewer notices about a
 * frame is its arrangement.
 */
export interface Design {
  /** Centred is the poster reading; left is the editorial one. */
  align: "centre" | "left";
  /** Where the whole composition sits in the frame. */
  height: "high" | "middle" | "low";
  /** Pills stacked, wrapped in a row, or run together on one line. */
  pills: "stack" | "row" | "inline";
  /** How parts arrive and how fast a scene hands over. */
  energy: "calm" | "snappy" | "bold";
  /** Which layers are behind everything. */
  backdrop: "aurora" | "rays" | "grid" | "plain";
}

export const DESIGN: Design = {
  align: "centre",
  height: "middle",
  pills: "stack",
  energy: "calm",
  backdrop: "aurora",
};

/**
 * A design for a film that did not ask for one.
 *
 * Taken from the title, so it is the same every time that film is rendered
 * and different for the next one — which is the whole point. A model that
 * answers "centre, middle, stack" for every script would otherwise undo all
 * of this on its own.
 */
export function designFrom(title: string, want?: Partial<Design>): Design {
  let hash = 2166136261;
  for (const ch of title) hash = Math.imul(hash ^ ch.codePointAt(0)!, 16777619) >>> 0;
  // Each dial gets its own avalanche of the same hash. Shifting one hash by a
  // few bits does not: neighbouring bits stay correlated and four titles out
  // of six came back with the same alignment.
  const pick = <T>(list: readonly T[], salt: number): T => {
    let h = Math.imul(hash ^ Math.imul(salt + 1, 0x9e3779b1), 0x85ebca6b) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    return list[h % list.length];
  };
  return {
    align: want?.align ?? pick(["centre", "left"] as const, 2),
    height: want?.height ?? pick(["high", "middle", "low"] as const, 7),
    pills: want?.pills ?? pick(["stack", "row", "inline"] as const, 12),
    energy: want?.energy ?? pick(["calm", "snappy", "bold"] as const, 17),
    backdrop: want?.backdrop ?? pick(["aurora", "rays", "grid", "plain"] as const, 22),
  };
}

export interface MotionScene {
  /** Chosen by the script; `classic` when nothing is said. */
  layout?: Layout;
  /** The composition, decided scene by scene. Overrides `layout`. */
  compose?: Partial<Composition>;
  /** How long it is on screen. The voice decides this once there is a voice. */
  seconds: number;
  /** The colour of the glow and the first pill. */
  accent?: string;
  /**
   * The colour a word turns when the narration reaches it. Amber by default,
   * whatever the accent is — a highlight in the same colour as the glow
   * behind it is not a highlight.
   */
  lit?: string;
  /** The small mono line above the drawing. */
  kicker?: string;
  /** The headline. Khmer or Latin; spaces decide the words. */
  headline: string;
  /**
   * Which of those words turn the accent colour, in the order they light up.
   * They light one after another across the scene, the way the narration
   * reaches them.
   */
  highlight?: string[];
  /**
   * When each highlighted word lights, in seconds from the scene's start.
   *
   * Worked out from where the word sits in the narration, so the colour moves
   * when the voice says it. Without this the highlight walks the headline at
   * fixed fractions of the scene and matches the voice only by accident.
   */
  beats?: number[];
  /** The pills at the bottom, which arrive one at a time. */
  chips?: string[];
  art?: Art;
}

export interface MotionFilm {
  /** One look for the whole film. */
  look?: Look;
  /**
   * One diagram for the whole film, if it has one. Scenes point the camera
   * at parts of it rather than each drawing their own picture.
   */
  system?: SystemMap;
  /** How this film in particular is composed. */
  design?: Partial<Design>;
  /** Used to derive a design for anything the script did not decide. */
  title?: string;
  /**
   * The colour the film is built on — the near-black behind everything.
   * Taken from the subject when the subject has a colour.
   */
  base?: string;
  /** 1080×1920 unless something else is asked for. */
  width?: number;
  height?: number;
  fps?: number;
  /** The signature in the corner. Left out, there is none. */
  mark?: string;
  scenes: MotionScene[];
}

/** The default palette: one accent per scene, cycled, unless a scene names its own. */
export const ACCENTS = [
  "#7C8CFF", // indigo
  "#FFC247", // amber
  "#FF5A7A", // rose
  "#38E1C2", // teal
  "#B57BFF", // violet
  "#4FC3FF", // sky
];

/** The mark a scene leads with, if it leads with one. */
function markName(art: Art | undefined): string | undefined {
  if (!art) return undefined;
  if (art.kind === "icon") return art.name;
  if (art.kind === "icons") return art.items[0]?.name;
  if (art.kind === "versus") return art.left.name;
  return undefined;
}

/**
 * The colour of a scene.
 *
 * In order: what the script asked for, then what the subject itself is —
 * JavaScript is #F7DF1E and Python is #3776AB whether anyone likes it or
 * not — and only then a house colour. A palette that comes from the content
 * is the difference between a film about a thing and a template with the
 * thing's name in it.
 */
export function accentFor(scene: MotionScene, index: number): string {
  return scene.accent ?? colourOf(markName(scene.art)) ?? ACCENTS[index % ACCENTS.length];
}

/** The word colour. */
export const LIT = "#FFC247";

/**
 * Pill colours, in the order they are used.
 *
 * Each pill gets its own, which is what stops a stack of three reading as one
 * block: the eye takes them one at a time, which is also the order they
 * arrive in.
 */
export function chipColours(accent: string): string[] {
  return [accent, LIT, "#4FC3FF"];
}

/**
 * The layouts, with a run of the same one broken up.
 *
 * A model asked to choose a composition per scene will often pick the same
 * one five times, because the scenes are all about the same subject. Three in
 * a row is where it starts to read as a template, so the third is moved to
 * something else — deterministically, so the same script always gives the
 * same film.
 */
/**
 * The composition of every scene, with a run of identical ones broken up.
 *
 * A script that answers the same five dials the same way for six scenes has
 * written a slideshow, so the third in a row is moved — the drawing changes
 * size and swaps side, which is the cheapest change that reads as a
 * different frame. Deterministic, so the same script always gives the same
 * film.
 */
export function compositionsFor(scenes: MotionScene[]): Composition[] {
  const out: Composition[] = [];
  const sizes: Composition["art"][] = ["small", "medium", "large"];
  for (const [i, scene] of scenes.entries()) {
    const base: Composition = {
      ...(scene.layout ? PRESETS[scene.layout] ?? COMPOSITION : COMPOSITION),
      ...(scene.compose ?? {}),
    };
    // A drawing that does not exist cannot be given room.
    const kind = scene.art?.kind ?? "none";
    let want: Composition =
      kind === "none" ? { ...base, art: "none" } : base.art === "none" ? { ...base, art: "medium" } : base;

    // Washing a drawing behind the words is for a frame that is already full.
    // On a sparse scene it puts two faint things under one line of type while
    // the top and bottom of the frame sit empty — so when there is room for a
    // band, the drawing gets a band.
    if (want.artAt === "behind" && !scene.chips?.length) want = { ...want, artAt: "above" };

    const same = (a: Composition, b: Composition) =>
      a.art === b.art && a.artAt === b.artAt && a.block === b.block && a.text === b.text;
    if (i >= 2 && same(out[i - 1], want) && same(out[i - 2], want)) {
      out.push({
        ...want,
        art: want.art === "none" ? "none" : sizes[(i + 1) % sizes.length],
        artAt: want.artAt === "above" ? "below" : "above",
      });
    } else {
      out.push(want);
    }
  }
  return out;
}

export function layoutsFor(scenes: MotionScene[]): Layout[] {
  const out: Layout[] = [];
  const others: Layout[] = ["flip", "hero", "quote", "list"];
  for (const [i, scene] of scenes.entries()) {
    let want: Layout = scene.layout ?? "classic";
    const sameRun = i >= 2 && out[i - 1] === want && out[i - 2] === want;
    if (sameRun) {
      // The drawing decides what it can be moved to: a quote has no drawing,
      // and a hero is only worth it for something with a single big shape.
      const kind = scene.art?.kind ?? "none";
      const fits = others.filter(
        (l) =>
          (l !== "quote" || kind === "none") &&
          (l !== "hero" || kind === "stat" || kind === "phone" || kind === "card"),
      );
      want = fits[i % fits.length] ?? "flip";
    }
    out.push(want);
  }
  return out;
}

/** How long the whole film runs. */
export function filmSeconds(film: MotionFilm): number {
  return film.scenes.reduce((sum, s) => sum + s.seconds, 0);
}
