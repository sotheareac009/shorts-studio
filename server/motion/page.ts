/**
 * The film, as a web page.
 *
 * Every frame is a pure function of one number: `renderAt(t)` puts the page
 * into the state it should be in at `t` seconds and nothing else moves. No
 * CSS transitions, no requestAnimationFrame, no timers — because a frame
 * grabber that asks for second 12.4 must get exactly the same pixels whether
 * it asked a microsecond or a minute after the last one, and anything that
 * animates itself will have drifted on by the time the shutter opens.
 *
 * The look is all box, border, blur and glow: a dark stage, two big soft
 * lights drifting behind it, a dot grid fading out towards the edges, and
 * cards outlined in the scene's accent colour. There are no images in it at
 * all, which is why it stays sharp at any size and why a scene costs nothing
 * to change — it is text in a file.
 */

import { drawingSvg } from "./draw.ts";
import { markFor, svgFor } from "./icons.ts";
import { worldData, worldHtml, WORLD } from "./world.ts";
import {
  accentFor,
  chipColours,
  compositionsFor,
  designFrom,
  LIT,
  type Art,
  type Composition,
  type MotionFilm,
  type MotionScene,
} from "./scene.ts";

/** Fonts are read off the disk, so the page must be loaded from a file too. */
export interface Fonts {
  /** Kantumruy Pro — Khmer and Latin in one family, which keeps a mixed line even. */
  khmerBold: string;
  khmer: string;
  /** Noto Sans Khmer Black — the weight the poster look is built on. */
  khmerBlack: string;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** `#7C8CFF` and an alpha, as a colour the browser will take. */
function alpha(hex: string, a: number): string {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${a})`;
}

function artHtml(art: Art | undefined, accent: string): string {
  if (!art || art.kind === "none") return "";
  const glow = alpha(accent, 0.55);
  switch (art.kind) {
    case "card":
      return `
        <div class="stack">
          <i class="ghost g2"></i><i class="ghost g1"></i>
          <div class="card" style="--edge:${accent};--glow:${glow}">
            <div class="card-bar"><span class="dotlet"></span>${esc(art.title)}</div>
            <div class="card-body">
              ${art.rows
                .map(
                  (r, i) =>
                    `<div class="row part" data-in="${0.25 + i * 0.12}" data-beat="${i}">` +
                    `<span class="k${r.dim ? " dim" : ""}">${esc(r.key)}</span>` +
                    (r.value ? `<span class="v${r.dim ? " dim" : ""}">${esc(r.value)}</span>` : "") +
                    `</div>`,
                )
                .join("")}
            </div>
          </div>
        </div>`;
    case "browser":
      return `
        <div class="stack">
          <i class="ghost g2"></i><i class="ghost g1"></i>
          <div class="card window" style="--edge:${accent};--glow:${glow}">
            <div class="card-bar">
              <span class="traffic"><i></i><i></i><i></i></span>${esc(art.title)}
            </div>
            <div class="card-body">
              ${art.lines
                .map(
                  (l, i) =>
                    `<div class="line part${l.dim ? " dim" : ""}" data-in="${0.3 + i * 0.16}" data-beat="${i}">${esc(l.text)}</div>`,
                )
                .join("")}
            </div>
          </div>
        </div>`;
    case "servers":
      return `
        <div class="rack">
          ${Array.from({ length: art.count }, (_, i) => {
            const on = art.active === i;
            return `<div class="srv part${on ? " on pulse" : ""}" data-in="${0.2 + i * 0.1}" style="--edge:${accent}">
              ${[0, 1, 2].map(() => `<span class="slot"><i></i></span>`).join("")}
            </div>`;
          }).join("")}
          ${art.label ? `<div class="rack-label part" data-in="0.6">${esc(art.label)}</div>` : ""}
        </div>`;
    case "versus": {
      const side = (s: typeof art.left, colour: string) => {
        const mark = markFor(s.name);
        return (
          `<div class="vs-box" style="--edge:${colour};--glow:${alpha(colour, 0.4)}">` +
          (mark
            ? `<span class="vs-mark">${svgFor(mark, 108, mark.hex ?? colour)}</span>`
            : `<b>${esc(s.text)}</b>`) +
          (mark ? `<b class="vs-name">${esc(s.text)}</b>` : "") +
          (s.note ? `<span>${esc(s.note)}</span>` : "") +
          `</div>`
        );
      };
      const leftColour = markFor(art.left.name)?.hex ?? accent;
      const rightColour = markFor(art.right.name)?.hex ?? "#8ea0c8";
      return `
        <div class="versus">
          <div class="part" data-in="0.15" data-from="left" data-beat="0">${side(art.left, leftColour)}</div>
          <div class="vs-word part" data-in="0.45" data-from="scale">vs</div>
          <div class="part" data-in="0.3" data-from="right" data-beat="1">${side(art.right, rightColour)}</div>
        </div>`;
    }
    case "system":
      // Nothing here. The diagram is one layer for the whole film, and this
      // scene only says where to look — see the camera in the clock below.
      return "";
    case "draw": {
      const colour = accent;
      return `
        <div class="mark-one">
          <span class="drawing part ${"mo-" + (art.drawing.motion ?? "trace")}" data-in="0.1"
                data-from="scale" data-beat="0" style="--edge:${colour}">
            ${drawingSvg(art.drawing, 340, colour)}
          </span>
          ${art.drawing.label ? `<span class="mark-label part" data-in="0.5">${esc(art.drawing.label)}</span>` : ""}
        </div>`;
    }
    case "icon": {
      const mark = markFor(art.name, art.prefer ?? "any");
      if (!mark) return "";
      const colour = mark.hex ?? accent;
      return `
        <div class="mark-one">
          <span class="halo part" data-in="0.1" data-from="scale" data-beat="0" style="--edge:${colour}">
            <i class="ring"></i>${svgFor(mark, 240, colour)}
          </span>
          ${art.label ? `<span class="mark-label part" data-in="0.45">${esc(art.label)}</span>` : ""}
        </div>`;
    }
    case "icons":
      return `
        <div class="mark-row">
          ${art.items
            .slice(0, 4)
            .map((item, i) => {
              const mark = markFor(item.name);
              if (!mark) return "";
              const colour = mark.hex ?? accent;
              return `<div class="mark-cell part" data-in="${0.15 + i * 0.16}" data-from="scale" data-beat="${i}">
                <span class="halo small" style="--edge:${colour}"><i class="ring"></i>${svgFor(mark, 132, colour)}</span>
                ${item.label ? `<span>${esc(item.label)}</span>` : ""}
              </div>`;
            })
            .join("")}
        </div>`;
    case "stat": {
      // A number that is simply there is a caption. A number that arrives at
      // its value is the point of the scene, so it counts.
      const digits = /^[^\d]*([\d.,]+)(.*)$/.exec(art.value);
      const counts = digits
        ? ` data-count="${digits[1].replace(/,/g, "")}" data-suffix="${esc(digits[2])}"` +
          ` data-prefix="${esc(art.value.slice(0, art.value.indexOf(digits[1])))}"`
        : "";
      return `
        <div class="stat">
          <b class="part" data-in="0.12" data-from="scale"${counts} style="--edge:${accent}">${esc(art.value)}</b>
          ${art.label ? `<span class="part" data-in="0.55">${esc(art.label)}</span>` : ""}
        </div>`;
    }
    case "steps":
      return `
        <div class="steps">
          ${art.steps
            .slice(0, 4)
            .map(
              (step, i) =>
                (i > 0 ? `<span class="arrow part" data-in="${0.25 + i * 0.18}">→</span>` : "") +
                `<div class="step part" data-in="${0.15 + i * 0.18}"` +
                ` data-lit="${0.75 + i * 0.5}" style="--edge:${accent}">` +
                `<i>${i + 1}</i><span>${esc(step)}</span></div>`,
            )
            .join("")}
        </div>`;
    case "bars":
      return `
        <div class="bars">
          ${art.bars
            .slice(0, 4)
            .map((bar, i) => {
              const edge = i === 0 ? accent : "rgba(255,255,255,.22)";
              const w = Math.max(6, Math.min(100, Math.round(bar.value * 100)));
              return `<div class="bar part" data-in="${0.2 + i * 0.16}" data-beat="${i}">
                <span class="bar-label">${esc(bar.label)}</span>
                <span class="bar-track"><i data-w="${w}" data-grow="${0.45 + i * 0.22}"` +
                ` style="width:0%;background:${edge};box-shadow:0 0 26px ${edge}"></i></span>
              </div>`;
            })
            .join("")}
        </div>`;
    case "phone":
      return `
        <div class="phone part" data-in="0.15" style="--edge:${accent};--glow:${glow}">
          <span class="notch"></span>
          ${art.title ? `<div class="phone-bar">${esc(art.title)}</div>` : ""}
          <div class="phone-body">
            ${art.lines
              .slice(0, 5)
              .map(
                (l, i) => `<div class="line part${i ? " dim" : ""}" data-in="${0.35 + i * 0.14}">${esc(l)}</div>`,
              )
              .join("")}
          </div>
        </div>`;
    case "sticky":
      return `
        <div class="rack wide">
          ${Array.from({ length: art.count }, (_, i) => {
            const on = art.at === i;
            return `<div class="srv part${on ? " on" : ""}" data-in="${0.2 + i * 0.1}" style="--edge:${accent}">
              ${[0, 1, 2].map(() => `<span class="slot"><i></i></span>`).join("")}
              ${on ? `<span class="pin part" data-in="0.8" data-from="drop">●</span>` : ""}
            </div>`;
          }).join("")}
          ${art.label ? `<div class="rack-label part" data-in="0.8">${esc(art.label)}</div>` : ""}
        </div>`;
  }
}

const ART_H: Record<Composition["art"], string> = {
  none: "0px",
  small: "300px",
  medium: "440px",
  large: "660px",
  full: "900px",
};
const HEAD_SIZE: Record<Composition["text"], string> = {
  s: "56px",
  m: "66px",
  l: "80px",
  xl: "94px",
};
const JUSTIFY: Record<Composition["block"], string> = {
  top: "flex-start",
  centre: "center",
  bottom: "flex-end",
};

/**
 * How much of the column is actually in use.
 *
 * A kicker, a headline and two pills centred in a 1920-tall frame leave four
 * hundred pixels of nothing above and the same below, which reads as a
 * mistake rather than as space. When a scene has two or more blocks and none
 * of them is large, they are spread across the frame instead of stacked in
 * the middle of it — the top band and the bottom band get used, and nothing
 * has to sit on top of anything else.
 */
function spreads(scene: MotionScene, compose: Composition): boolean {
  const blocks =
    (compose.art === "none" ? 0 : 1) +
    1 +
    (compose.pills !== "none" && scene.chips?.length ? 1 : 0);
  const big = compose.art === "large" || compose.art === "full";
  return blocks >= 3 && !big;
}

/**
 * The furniture.
 *
 * A headline and two pills in a 1080×1920 frame is mostly air, and air reads
 * as unfinished. These are the quiet things around the edges of a designed
 * frame — a number, a rule, corner marks, a plate under the words, the
 * keyword itself set enormous and faint behind everything. None of them says
 * anything; they are there so the frame has somewhere for the eye to rest
 * between the parts that do.
 *
 * They are added by how empty the scene is, not by taste: a scene with a
 * full-frame drawing and three pills gets none of them, and a lone sentence
 * gets the lot.
 */
function furnitureFor(
  scene: MotionScene,
  compose: Composition,
  index: number,
  total: number,
  accent: string,
): string {
  // A drawing washed behind the words takes up no room in the frame, so it
  // counts for nothing here — those scenes are the emptiest of all.
  const drawn = compose.artAt === "behind" ? 0 : ({ none: 0, small: 1, medium: 2, large: 3, full: 4 }[compose.art] ?? 2);
  const weight = drawn + (scene.chips?.length ?? 0) + (scene.kicker ? 1 : 0);
  const room = weight <= 2 ? "lots" : weight <= 4 ? "some" : "little";

  // The word set enormous behind everything: the one the scene is about.
  const big = (scene.highlight ?? [])[0] ?? "";
  const latin = /^[\w\s.+#-]+$/.test(big) ? big : "";
  // The big faint word and the plate are for a frame with nothing in it —
  // a line on its own. Put either behind a drawing and they are just a
  // second thing to read through.
  const ghost =
    compose.art === "none"
      ? `<div class="ghost-word part" data-in="0.05" data-dim="${room === "lots" ? 0.075 : 0.05}">` +
        `${esc(latin || String(index + 1).padStart(2, "0"))}</div>`
      : "";

  const plate =
    compose.art === "none"
      ? `<div class="plate part" data-in="0.12" data-dim="0.9" data-base="translateY(-50%)"></div>`
      : "";
  const brackets =
    room !== "little"
      ? `<div class="brackets part" data-in="0.3" data-dim="0.5"><i></i><i></i><i></i><i></i></div>`
      : "";
  const sparks =
    compose.art === "large" || compose.art === "full"
      ? `<div class="sparks">${[0, 1, 2, 3, 4]
          .map((k) => `<i data-k="${k}" style="--edge:${accent}"></i>`)
          .join("")}</div>`
      : "";

  return (
    `<div class="furniture">` +
    ghost +
    plate +
    brackets +
    sparks +
    `<div class="counter part" data-in="0.5" data-dim="0.75">` +
    `<b>${String(index + 1).padStart(2, "0")}</b><span>/ ${String(total).padStart(2, "0")}</span>` +
    `<i class="tick"></i></div>` +
    `</div>`
  );
}

function sceneHtml(scene: MotionScene, index: number, compose: Composition, total: number): string {
  const accent = accentFor(scene, index);
  const words = scene.headline.split(/\s+/).filter(Boolean);
  const lit = new Map<number, number>(); // word index → its turn in the highlight
  (scene.highlight ?? []).forEach((want, turn) => {
    const at = words.findIndex((w, i) => w === want && !lit.has(i));
    if (at >= 0) lit.set(at, turn);
  });

  return `
    <section class="scene sz-${compose.art} at-${compose.artAt} bk-${compose.block} pl-${compose.pills}${
      scene.art?.kind === "system" ? " on-world" : ""
    }"
      data-i="${index}"
      style="--accent:${accent};--accent-soft:${alpha(accent, 0.18)};--lit:${scene.lit ?? LIT};` +
      `--art-h:${ART_H[compose.art]};--head-size:${HEAD_SIZE[compose.text]};` +
      `--justify:${spreads(scene, compose) ? "space-between" : JUSTIFY[compose.block]}">
      ${furnitureFor(scene, compose, index, total, accent)}
      <div class="art part" data-in="0.1"${
        compose.artAt === "behind" ? ` data-dim="0.17" data-base="scale(1.45)"` : ""
      }>${artHtml(scene.art, accent)}</div>
      <div class="words">
      ${
        scene.kicker
          ? `<div class="kicker part" data-in="0.05"><span>${esc(scene.kicker)}</span></div>`
          : ""
      }
      <h1 class="head part" data-in="0.22"><span class="rule"></span>${words
        .map((w, i) =>
          lit.has(i)
            ? `<span class="w" data-turn="${lit.get(i)}">${esc(w)}</span>`
            : `<span class="w">${esc(w)}</span>`,
        )
        .join(" ")}</h1>
      </div>
      ${
        compose.pills !== "none" && scene.chips?.length
          ? `<div class="chips">${scene.chips
              .map((c, i) => {
                const edge = chipColours(accent)[i % 3];
                const number = compose.art === "small" ? `<i>${i + 1}</i>` : "";
                return (
                  `<span class="chip part" data-in="${0.45 + i * 0.26}"` +
                  ` style="--edge:${edge};--edge-soft:${alpha(edge, 0.22)}">${number}${esc(c)}</span>`
                );
              })
              .join("")}</div>`
          : ""
      }
    </section>`;
}

export function pageFor(film: MotionFilm, fonts: Fonts): string {
  const W = film.width ?? 1080;
  const H = film.height ?? 1920;
  const layouts = compositionsFor(film.scenes);
  const look = film.look ?? "glow";
  // What the script asked for, and a decision taken from the title for
  // everything it did not ask for — so two films are never composed alike.
  const design = designFrom(film.title ?? film.scenes[0]?.headline ?? "film", film.design);
  const starts: number[] = [];
  let at = 0;
  for (const s of film.scenes) {
    starts.push(at);
    at += s.seconds;
  }

  const world = film.system ? worldData(film.system) : null;
  const data = film.scenes.map((s, i) => {
    const lit = (s.highlight ?? []).length;
    return {
      start: starts[i],
      seconds: s.seconds,
      accent: accentFor(s, i),
      turns: lit,
      // When each word lights, in seconds from the scene's start. Worked out
      // from the narration; evenly spread only when there is nothing better.
      beats:
        s.beats?.length === lit && lit > 0
          ? s.beats
          : Array.from({ length: lit }, (_, k) => s.seconds * (0.34 + (0.52 * k) / Math.max(1, lit))),
      // What the camera should be looking at, and which links carry
      // something while this scene is spoken.
      world: s.art?.kind === "system" ? { focus: s.art.focus ?? [], flow: s.art.flow ?? [] } : null,
      note: s.kicker ?? "",
    };
  });

  return `<!doctype html>
<html><head><meta charset="utf-8">
<style>
@font-face { font-family: "Kantumruy"; src: url("file://${fonts.khmer}") format("truetype"); font-weight: 400 700; }
@font-face { font-family: "KantumruyB"; src: url("file://${fonts.khmerBold}") format("truetype"); font-weight: 700; }
@font-face { font-family: "KhmerBlack"; src: url("file://${fonts.khmerBlack}") format("truetype"); font-weight: 900; }

* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #05070c; }
body {
  font-family: "Kantumruy", -apple-system, sans-serif;
  -webkit-font-smoothing: antialiased;
  text-rendering: geometricPrecision;
}
.stage { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; }

/* ── the light behind everything ─────────────────────────────────────── */
.lights { position: absolute; inset: -20%; }
/*
 * The lights are gradients, not blurred circles.
 *
 * A blur that big is the most expensive thing on the page — three of them
 * moving every frame held the whole render to four frames a second. A radial
 * gradient with soft stops looks the same from a metre away and costs almost
 * nothing, which took the same film to fifteen.
 */
.lights i { position: absolute; display: block; will-change: transform; }
.l1 { width: 1500px; height: 1500px; }
.l2 { width: 1280px; height: 1280px; }
.l3 { width: 1900px; height: 1000px; }
/*
 * The background is four things, not one.
 *
 * A single colour with a glow on it is a slide. Depth comes from layers that
 * move at different speeds: two wide bands that rotate slowly behind
 * everything, a fine grid that drifts, dust that floats up through the frame,
 * and grain over all of it. None of them is noticeable on its own, which is
 * the point — together they are the difference between a background and a
 * backdrop.
 */
.aurora { position: absolute; inset: -30%; filter: blur(8px); opacity: .7; }
.aurora i { position: absolute; left: -10%; right: -10%; height: 620px; display: block;
            transform-origin: 50% 50%;
            /* A band with an edge is a seam. It has to end in every direction. */
            -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 38%, #000 62%, transparent 100%); }
.mesh { position: absolute; inset: 0; opacity: .5;
        background-image:
          linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px),
          linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px);
        background-size: 112px 112px;
        -webkit-mask-image: radial-gradient(ellipse 80% 55% at 50% 38%, #000 5%, transparent 78%); }
.dust { position: absolute; inset: 0; overflow: hidden; }
.dust i { position: absolute; display: block; width: 4px; height: 4px; border-radius: 50%;
          background: rgba(255,255,255,.7); }

.grain {
  position: absolute; inset: 0; opacity: .4;
  background-image: radial-gradient(rgba(255,255,255,.06) 1.1px, transparent 1.1px);
  background-size: 38px 38px;
  -webkit-mask-image: radial-gradient(ellipse 70% 45% at 50% 30%, #000 10%, transparent 75%);
}
/*
 * Grain.
 *
 * Large flat gradients on a dark screen band — the eye sees rings where the
 * maths says there is a smooth ramp, and an H.264 encoder makes it worse. A
 * fine noise over the whole frame breaks the rings up, and it is what the
 * difference between "a dark background" and "a photographed dark surface"
 * actually is. Drawn once as an SVG turbulence and reused by every frame.
 */
.noise {
  position: absolute; inset: -50%; opacity: .035; pointer-events: none;
  background-image: url("data:image/svg+xml;utf8,\
<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'>\
<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3'/></filter>\
<rect width='180' height='180' filter='url(%23n)'/></svg>");
}
.vignette {
  position: absolute; inset: 0;
  background:
    radial-gradient(ellipse 88% 62% at 50% 40%, transparent 38%, rgba(0,0,0,.66) 100%),
    linear-gradient(180deg, rgba(0,0,0,.35) 0%, transparent 22%, transparent 70%, rgba(0,0,0,.45) 100%);
}

/* ── a scene ─────────────────────────────────────────────────────────── */
.scene { position: absolute; inset: 0; }
.part  { will-change: transform, opacity; }

/*
 * A scene is a column, not a set of coordinates.
 *
 * Every arrangement the script can ask for is a few numbers on this column —
 * how tall the drawing is, which side of the words it sits on, where the
 * weight of the block sits, how big the type is. Because the browser does
 * the stacking, no combination of those can overlap anything or fall off the
 * frame, which is the difference between a layout engine and a thousand
 * chances to produce a broken video.
 */
.scene  { --art-h: 440px; --head-size: 66px; --side: 86px; --shift: 0px;
          display: flex; flex-direction: column; align-items: center;
          justify-content: var(--justify, center);
          padding: calc(190px + var(--shift)) var(--side) calc(230px - var(--shift));
          gap: 46px; }
.scene[style*="space-between"] { padding-top: calc(230px + var(--shift));
          padding-bottom: calc(250px - var(--shift)); }
.art    { position: relative; width: 100%; height: var(--art-h); flex: none;
          display: flex; align-items: center; justify-content: center; }
/* The label belongs to the line it labels: they move as one block, so a
   spread scene never leaves a kicker floating on its own in the middle. */
.words  { width: 100%; display: flex; flex-direction: column; gap: 26px; }
.kicker { width: 100%; text-align: center;
          font-family: ui-monospace, "SF Mono", Menlo, monospace;
          font-size: 22px; letter-spacing: .20em; text-transform: uppercase; color: #93a3c4; }
.kicker span { display: inline-flex; align-items: center; gap: 16px; padding: 0; }
.kicker span::before, .kicker span::after { content: ""; width: 54px; height: 1px;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,.35), transparent); }
.head   { width: 100%; text-align: center; margin: -14px 0 0;
          font-family: "KantumruyB", "Kantumruy", sans-serif; font-weight: 700;
          font-size: var(--head-size); line-height: 1.6; letter-spacing: -0.005em;
          color: #f4f7ff; text-shadow: 0 8px 46px rgba(0,0,0,.7);
          overflow-wrap: anywhere; }
.head .w { display: inline-block; }
.head .w.lit { color: var(--lit); text-shadow: 0 0 38px var(--lit), 0 0 90px var(--lit); }
.chips  { width: 100%; display: flex; flex-direction: column; align-items: center;
          gap: 20px; margin-top: 10px; }
.chip   { font-family: "KantumruyB", "Kantumruy", sans-serif; font-size: 33px; font-weight: 700;
          color: #eef3ff; padding: 17px 34px; border-radius: 18px;
          border: 1px solid color-mix(in srgb, var(--edge) 55%, transparent);
          background: linear-gradient(180deg,
            color-mix(in srgb, var(--edge) 16%, rgba(10,15,28,.72)),
            rgba(10,15,28,.72));
          box-shadow: 0 16px 36px rgba(0,0,0,.45), 0 0 30px var(--edge-soft),
                      inset 0 1px 0 rgba(255,255,255,.12);
          white-space: nowrap; }

/* the drawing below the words, or washed behind all of them */
.at-below .art   { order: 3; }
.at-below .chips { order: 4; }
.pl-above .chips { order: -1; margin: 0 0 10px; }
.at-behind .art  { position: absolute; inset: 0; height: auto; filter: blur(1px);
                   pointer-events: none; }

/* ── five arrangements of the same four things ───────────────────────── */
.sz-full .stat b, .sz-large .stat b { font-size: 300px; }
.sz-full .halo, .sz-large .halo { width: 440px; height: 440px; }
.sz-full .halo svg, .sz-large .halo svg { width: 300px; height: 300px; }
.sz-small .chips { gap: 24px; align-items: stretch; }

/* hero: the drawing IS the scene, and the line is a label under it. */


/* flip: the words land first and the drawing answers them. */


/* quote: one line, the whole frame, nothing else competing with it. */


/* list: a small drawing, then the points as a numbered run. */

.lay-list .chip   { font-size: 36px; padding: 20px 34px; display: flex; align-items: center; gap: 20px; }
.lay-list .chip i { font-style: normal; font-family: ui-monospace, "SF Mono", Menlo, monospace;
                    font-size: 26px; width: 44px; height: 44px; border-radius: 50%; flex: none;
                    display: flex; align-items: center; justify-content: center;
                    background: var(--edge); color: #080c16; font-weight: 700; }

/* ── and the dials that make one film's composition its own ──────────── */
/* where the whole thing sits */
.hi-high   .scene { --shift: -78px; }
.hi-low    .scene { --shift: 76px; }

/* centred, or ranged left like a page */
.al-left .kicker, .al-left .head { text-align: left; }
.al-left .scene  { --side: 96px; }
/* The headline is a flex item in flow, not a positioned box: offsetting its
   right edge does not narrow it, it shoves it 150px off the left of the
   frame. Padding is what shortens a measure. */
.al-left .head   { padding-right: 130px; }
.al-left .kicker span::before { display: none; }
.al-left .chips  { align-items: flex-start; }
.al-left .art    { justify-content: flex-start; padding-left: 96px; }

/* pills: stacked, wrapped, or run together on one line */
.pi-row .chips  { flex-direction: row; flex-wrap: wrap; justify-content: center; gap: 16px; }
.al-left.pi-row .chips { justify-content: flex-start; }
.pi-inline .chips { flex-direction: row; flex-wrap: wrap; gap: 0 10px; justify-content: center; }
.al-left.pi-inline .chips { justify-content: flex-start; }
.pi-inline .chip { background: none; border: none; box-shadow: none; padding: 6px 16px;
                   font-size: 31px; color: color-mix(in srgb, var(--edge) 72%, #ffffff); }
.pi-inline .chip + .chip { border-left: 1px solid rgba(255,255,255,.18); }

/* backdrops: which layers are behind it all */
.bd-plain .aurora, .bd-plain .mesh { display: none; }
.bd-grid  .aurora { display: none; }
.bd-aurora .mesh  { display: none; }
.bd-rays  .mesh   { display: none; }
.bd-rays  .aurora i { left: 26%; right: 26%; height: 2600px;
            -webkit-mask-image: linear-gradient(to bottom, transparent, #000 25%, #000 70%, transparent); }

/* ── three ways of dressing all of that ──────────────────────────────── */
.scan { display: none; position: absolute; inset: 0; opacity: .35;
        background: repeating-linear-gradient(to bottom, rgba(255,255,255,.045) 0 1px, transparent 1px 4px); }

/* poster: heavy, flat, square. Nothing glows; the colour does the work. */
.look-poster .head   { font-family: "KhmerBlack", "KantumruyB", sans-serif; font-size: 72px;
                       line-height: 1.5; text-shadow: none; }
.look-poster .head .w.lit { color: #0a0f1c; background: var(--lit); border-radius: 6px;
                       padding: 0 12px; text-shadow: none; }
.look-poster .chip   { border-radius: 6px; border-width: 3px; box-shadow: none;
                       background: rgba(8,12,22,.9); font-family: "KhmerBlack", sans-serif; }
.look-poster .card, .look-poster .vs-box, .look-poster .phone, .look-poster .step,
.look-poster .ghost { border-radius: 8px; box-shadow: none; }
.look-poster .card   { border-width: 3px; }
.look-poster .stat b { text-shadow: none; }
.look-poster .kicker span { border-radius: 6px; box-shadow: none; }
.look-poster .grain  { display: none; }

/* mono: a terminal that has been art-directed. Thin, squared, scanlined. */
.look-mono .head     { font-family: "Kantumruy", sans-serif; font-weight: 600; font-size: 62px; }
.look-mono .head .w.lit { text-shadow: 0 0 18px var(--lit); }
.look-mono .chip     { border-radius: 4px; border-width: 1.5px; box-shadow: none; font-size: 30px; }
.look-mono .card, .look-mono .vs-box, .look-mono .phone, .look-mono .step,
.look-mono .ghost    { border-radius: 6px; }
.look-mono .card     { border-width: 1.5px; box-shadow: inset 0 0 40px rgba(0,0,0,.6); }
.look-mono .scan     { display: block; }
.look-mono .stat b   { text-shadow: 0 0 40px var(--edge); }

/* ── one diagram, and a camera on it ─────────────────────────────────── */
.world { position: absolute; left: 0; right: 0; top: ${WORLD.top}px; height: ${WORLD.h}px;
         opacity: 0; pointer-events: none;
         /* The caption lives in the bottom third, so the diagram stops being
            there — otherwise a zoomed-in link label lands under the words. */
         -webkit-mask-image: linear-gradient(to bottom, #000 70%, rgba(0,0,0,.25) 88%, transparent 97%); }
.world-cam { position: absolute; left: 0; top: 0; width: ${WORLD.w}px; height: ${WORLD.h}px;
         transform-origin: 0 0; will-change: transform; }
.wires { position: absolute; left: 0; top: 0; overflow: visible; }
.wire  { fill: none; stroke: rgba(255,255,255,.17); stroke-width: 2.5; }
.pulse { fill: none; stroke: var(--accent); stroke-width: 4;
         stroke-linecap: round; opacity: 0; filter: drop-shadow(0 0 10px var(--accent)); }
.wlabel { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 21px;
         fill: #93a3c4; text-anchor: middle; }
.wnode { position: absolute; transform: translate(-50%, -50%); }
.wbox  { min-width: 210px; padding: 22px 26px; border-radius: 22px;
         border: 1px solid rgba(255,255,255,.12);
         background: linear-gradient(180deg, rgba(20,27,45,.96), rgba(12,17,30,.96));
         box-shadow: 0 24px 60px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.1);
         display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
.wnode.wide .wbox { min-width: 330px; }
.wmark { display: block; line-height: 0; }
.wname { font-family: "KantumruyB", sans-serif; font-size: 30px; color: #eef3ff; white-space: nowrap; }
.wnote { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 20px; color: #8ea0c8;
         white-space: nowrap; }
.wnode.lit .wbox { border-color: var(--accent); box-shadow: 0 24px 60px rgba(0,0,0,.55),
         0 0 50px color-mix(in srgb, var(--accent) 45%, transparent),
         inset 0 1px 0 rgba(255,255,255,.14); }

/* the strip that stays up while the diagram is on screen */
.hud { position: absolute; left: 54px; right: 54px; top: 92px; opacity: 0;
       display: flex; align-items: baseline; justify-content: space-between;
       font-family: ui-monospace, "SF Mono", Menlo, monospace;
       padding-bottom: 18px; border-bottom: 1px solid rgba(255,255,255,.1); }
.hud-title { font-size: 24px; color: #e7edff; letter-spacing: .02em; }
.hud-note  { font-size: 21px; color: var(--hud-accent, #8ea0c8); letter-spacing: .14em;
       text-transform: uppercase; }
.hud i { position: absolute; left: 0; bottom: -1px; height: 2px; width: 0; display: block;
       background: var(--hud-accent, #7C8CFF); box-shadow: 0 0 12px var(--hud-accent, #7C8CFF); }

/* a scene that only carries words keeps them low, like a caption */
.on-world .art { display: none; }
.on-world { justify-content: flex-end; padding-bottom: 250px; }
.on-world .head { font-size: 52px; }
.on-world .words { background: rgba(8,11,20,.72); border: 1px solid rgba(255,255,255,.08);
       border-radius: 26px; padding: 26px 34px; backdrop-filter: blur(6px); }

/* ── the furniture ───────────────────────────────────────────────────── */
.furniture { position: absolute; inset: 0; pointer-events: none; }

/* the keyword, enormous and faint, behind everything */
.ghost-word { position: absolute; left: -2%; right: -2%; top: 50%;
      transform: translateY(-50%); text-align: center; white-space: nowrap;
      font-family: "KhmerBlack", "KantumruyB", sans-serif; font-weight: 900;
      font-size: 300px; line-height: 1; color: #ffffff; letter-spacing: -0.03em; }

/* a plate for the words to sit on when nothing else is in the frame */
.plate { position: absolute; left: 54px; right: 54px; top: 50%; height: 640px;
      border-radius: 44px;
      border: 1px solid rgba(255,255,255,.07);
      background: linear-gradient(180deg, rgba(255,255,255,.045), rgba(255,255,255,.008));
      box-shadow: 0 40px 120px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.08); }

/* corner marks on the safe area */
.brackets i { position: absolute; width: 46px; height: 46px; display: block;
      border: 2px solid rgba(255,255,255,.4); }
.brackets i:nth-child(1) { left: 54px;  top: 150px;    border-right: 0; border-bottom: 0; }
.brackets i:nth-child(2) { right: 54px; top: 150px;    border-left: 0;  border-bottom: 0; }
.brackets i:nth-child(3) { left: 54px;  bottom: 150px; border-right: 0; border-top: 0; }
.brackets i:nth-child(4) { right: 54px; bottom: 150px; border-left: 0;  border-top: 0; }

/* where the film has got to */
.counter { position: absolute; left: 58px; bottom: 58px; display: flex; align-items: baseline; gap: 10px;
      font-family: ui-monospace, "SF Mono", Menlo, monospace; color: #cdd8f0; }
.counter b { font-size: 34px; font-weight: 500; }
.counter span { font-size: 22px; color: #7b89a6; }
.counter .tick { position: absolute; left: 2px; bottom: -16px; height: 2px; width: 0;
      background: var(--accent); box-shadow: 0 0 14px var(--accent); display: block; }

/* small marks that twinkle around a big drawing */
.sparks i { position: absolute; display: block; width: 10px; height: 10px; }
.sparks i::before, .sparks i::after { content: ""; position: absolute; background: var(--edge); }
.sparks i::before { left: 4px; top: 0; width: 2px; height: 10px; }
.sparks i::after  { left: 0; top: 4px; width: 10px; height: 2px; }
.sparks i:nth-child(1) { left: 16%; top: 24%; }
.sparks i:nth-child(2) { right: 18%; top: 18%; }
.sparks i:nth-child(3) { left: 12%; top: 62%; }
.sparks i:nth-child(4) { right: 14%; top: 56%; }
.sparks i:nth-child(5) { left: 50%; top: 12%; }

/* a rule that draws itself under the headline */
.rule { position: absolute; left: 50%; bottom: -26px; height: 2px; width: 0;
      transform: translateX(-50%); display: block;
      background: linear-gradient(90deg, transparent, var(--accent), transparent); }
.al-left .rule { left: 0; transform: none;
      background: linear-gradient(90deg, var(--accent), transparent); }
.head { position: relative; }

/* ── the drawings ────────────────────────────────────────────────────── */
.stack { position: relative; }
.ghost { position: absolute; inset: 0; border-radius: 22px; border: 1.5px solid rgba(255,255,255,.08);
         background: rgba(12,18,32,.5); }
.g1 { transform: translate(-14px,-14px); opacity: .55; }
.g2 { transform: translate(-28px,-28px); opacity: .28; }
.card { position: relative; width: 560px; min-height: 250px; border-radius: 26px;
        border: 1px solid rgba(255,255,255,.10);
        background: linear-gradient(180deg, rgba(255,255,255,.06), rgba(255,255,255,.015));
        box-shadow: 0 30px 70px rgba(0,0,0,.55), 0 0 70px var(--glow),
                    inset 0 1px 0 rgba(255,255,255,.14);
        overflow: hidden; }
.card-bar { display: flex; align-items: center; gap: 14px; padding: 20px 28px;
        background: rgba(255,255,255,.04); border-bottom: 1px solid rgba(255,255,255,.07);
        font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 24px; color: #e7edff;
        letter-spacing: .10em; text-transform: uppercase; }
.dotlet { width: 12px; height: 12px; border-radius: 50%; background: var(--edge);
        box-shadow: 0 0 14px var(--edge); }
.traffic { display: flex; gap: 8px; }
.traffic i { width: 11px; height: 11px; border-radius: 50%; background: rgba(255,255,255,.25); }
.card-body { padding: 24px 28px; display: flex; flex-direction: column; gap: 14px;
        font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 27px; }
.row { display: flex; gap: 14px; }
.row .k { color: #dbe6ff; }
.row .v { color: #9fb2d8; }
.row .dim, .line.dim { color: #5d6b88; }
.line { color: #cbd8f2; }
.window .card-body { min-height: 150px; }

.rack { display: flex; gap: 26px; align-items: flex-end; position: relative; }
.rack .srv { width: 118px; border-radius: 14px; border: 1.5px solid rgba(255,255,255,.14);
        background: rgba(12,18,32,.72); padding: 14px 12px; display: flex; flex-direction: column; gap: 10px; }
.rack .srv.on { border-color: var(--edge); box-shadow: 0 0 36px var(--edge); }
.slot { display: block; height: 26px; border-radius: 6px; background: rgba(255,255,255,.10);
        position: relative; }
.slot i { position: absolute; right: 8px; top: 9px; width: 8px; height: 8px; border-radius: 50%;
        background: rgba(255,255,255,.4); }
.srv.on .slot i { background: var(--edge); box-shadow: 0 0 10px var(--edge); }
.pin { position: absolute; bottom: -46px; left: 50%; transform: translateX(-50%);
       color: var(--edge); font-size: 30px; text-shadow: 0 0 18px var(--edge); }
.rack-label { position: absolute; left: 50%; bottom: -74px; transform: translateX(-50%);
       font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 24px; color: #9fb2d8; }

.versus { display: flex; align-items: stretch; gap: 36px; }
.vs-box { width: 380px; min-height: 300px; border-radius: 26px;
       border: 1px solid rgba(255,255,255,.10);
       background: linear-gradient(180deg, rgba(255,255,255,.055), rgba(255,255,255,.012));
       box-shadow: 0 30px 70px rgba(0,0,0,.5), 0 0 60px var(--glow),
                   inset 0 1px 0 rgba(255,255,255,.14);
       display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
       padding: 28px; }
.vs-box b { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 76px; color: #e7edff;
       letter-spacing: .02em; }
.vs-box .vs-name { font-family: "KantumruyB", sans-serif; font-size: 30px; color: #e7edff;
       letter-spacing: .01em; }
.vs-box span { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 22px; color: #91a0bd; }
.vs-mark { display: block; filter: drop-shadow(0 0 28px var(--edge)); }
.vs-word { align-self: center; font-family: ui-monospace, "SF Mono", Menlo, monospace;
       font-size: 24px; color: #8d9ab6; letter-spacing: .24em; text-transform: uppercase; }

/* one mark, large: the logo of the thing itself */
.mark-one { display: flex; flex-direction: column; align-items: center; gap: 30px; }
.halo { display: grid; place-items: center; width: 330px; height: 330px; border-radius: 50%;
       background: radial-gradient(circle, color-mix(in srgb, var(--edge) 22%, transparent) 0%,
                   rgba(0,0,0,0) 68%);
       filter: drop-shadow(0 0 40px color-mix(in srgb, var(--edge) 55%, transparent)); }
.halo.small { width: 210px; height: 210px; }
/*
 * Attention.
 *
 * A viewer is being told about one thing at a time, and on a phone, muted,
 * with four other things on screen, they cannot know which. So the thing
 * being spoken about reacts the moment it is named: it lifts, brightens, and
 * a ring goes out from it — and everything else dims a little, which is the
 * half that actually does the work.
 */
.ring { position: absolute; inset: 0; border-radius: 50%; border: 2px solid var(--edge);
        opacity: 0; pointer-events: none; }
.beat-off { opacity: .42; }
.mark-label { font-family: "KantumruyB", sans-serif; font-size: 34px; color: #dce5fb; }
/* a drawing the script wrote: strokes in a box, traced on by the clock */
.drawing { display: grid; place-items: center; }
.drawing svg { overflow: visible; filter: drop-shadow(0 0 26px color-mix(in srgb, var(--edge) 55%, transparent)); }
.mark-row { display: flex; align-items: flex-start; gap: 28px; }
.mark-cell { display: flex; flex-direction: column; align-items: center; gap: 12px; }
.mark-cell span { font-family: "Kantumruy", sans-serif; font-size: 26px; color: #b7c4de; }

/* one big number */
.stat { display: flex; flex-direction: column; align-items: center; gap: 14px; }
.stat b { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 190px; line-height: 1;
       color: var(--edge); text-shadow: 0 0 60px var(--edge), 0 0 140px var(--edge); }
.stat span { font-family: "KantumruyB", "Kantumruy", sans-serif; font-size: 34px; color: #cbd8f2; }

/* a process, in order */
.steps { display: flex; align-items: center; gap: 18px; }
.step { width: 190px; min-height: 150px; border-radius: 18px; border: 2px solid var(--edge);
       background: rgba(10,16,32,.78); padding: 20px 16px; display: flex; flex-direction: column;
       align-items: center; justify-content: center; gap: 12px; text-align: center; }
.step { transition: none; }
.step.lit { border-color: var(--edge); box-shadow: 0 0 40px var(--edge); }
.step.lit i { box-shadow: 0 0 24px var(--edge); }
.step:not(.lit) { border-color: rgba(255,255,255,.14); }
.step:not(.lit) i { background: rgba(255,255,255,.22); color: #cbd8f2; }
.step i { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-style: normal; font-size: 24px;
       width: 42px; height: 42px; border-radius: 50%; display: flex; align-items: center;
       justify-content: center; background: var(--edge); color: #0a0f1c; font-weight: 700; }
.step span { font-family: "Kantumruy", sans-serif; font-size: 25px; color: #e3ebff; line-height: 1.45; }
.arrow { font-size: 34px; color: rgba(255,255,255,.4); }

/* sizes, compared */
.bars { display: flex; flex-direction: column; gap: 26px; width: 720px; }
.bars .bar { display: flex; flex-direction: column; gap: 10px; }
.bar-label { font-family: "Kantumruy", sans-serif; font-size: 27px; color: #dbe6ff; }
.bar-track { display: block; height: 26px; border-radius: 999px; background: rgba(255,255,255,.08);
       overflow: hidden; }
.bar-track i { display: block; height: 100%; border-radius: 999px; }

/* a phone */
.phone { position: relative; width: 300px; height: 420px; border-radius: 40px;
       border: 2.5px solid var(--edge); background: #0b1020;
       box-shadow: 0 0 60px var(--glow), inset 0 0 40px rgba(0,0,0,.6); overflow: hidden; }
.notch { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); width: 92px;
       height: 10px; border-radius: 999px; background: rgba(255,255,255,.18); }
.phone-bar { margin-top: 42px; padding: 0 22px 14px; font-family: ui-monospace, "SF Mono", Menlo, monospace;
       font-size: 22px; color: #ffcf66; border-bottom: 1px solid rgba(255,255,255,.08); }
.phone-body { padding: 20px 22px; display: flex; flex-direction: column; gap: 14px;
       font-family: "Kantumruy", sans-serif; font-size: 23px; color: #cbd8f2; }

.mark { position: absolute; right: 42px; bottom: 38px;
       font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 20px;
       color: rgba(255,255,255,.26); letter-spacing: .06em; }
</style></head>
<body class="look-${look} al-${design.align === "left" ? "left" : "centre"} hi-${design.height} pi-${design.pills} bd-${design.backdrop}">
  <div class="stage">
    <div class="lights"><i class="l1"></i><i class="l2"></i><i class="l3"></i></div>
    <div class="aurora"><i></i><i></i></div>
    <div class="mesh"></div>
    <div class="dust">${Array.from({ length: 26 }, () => `<i></i>`).join("")}</div>
    <div class="grain"></div>
    <div class="noise"></div>
    <div class="scan"></div>
    <div class="vignette"></div>
    ${film.system ? worldHtml(film.system, accentFor(film.scenes[0] ?? { seconds: 0, headline: "" }, 0)) : ""}
    ${film.system ? `<div class="hud"><span class="hud-title">${esc(film.title ?? "")}</span><span class="hud-note"></span><i></i></div>` : ""}
    ${film.scenes.map((s, i) => sceneHtml(s, i, layouts[i], film.scenes.length)).join("")}
    ${film.mark ? `<div class="mark">${esc(film.mark)}</div>` : ""}
  </div>
<script>
const SCENES = ${JSON.stringify(data)};
const WORLD = ${JSON.stringify(world)};
const BASE = ${JSON.stringify(film.base ?? "#05070c")};

/*
 * How a scene hands over, and how a part arrives, belong to the look.
 *
 * A third of a second of cross-fade is right for something soft and lit; a
 * poster should land on the beat, so it cuts in an eighth of that, and its
 * parts snap in rather than drifting up. This is the difference between two
 * films looking like two designs and looking like one template in two
 * colourways.
 */
const SURFACE = {
  glow:   { fade: 0.34, dur: 0.55, dist: 26, scale: 0.00 },
  poster: { fade: 0.14, dur: 0.34, dist: 10, scale: 0.06 },
  mono:   { fade: 0.22, dur: 0.40, dist: 14, scale: 0.00 },
}[${JSON.stringify(look)}] || { fade: 0.34, dur: 0.55, dist: 26, scale: 0 };

/* The look decides the surface; the energy decides the pace of it. */
const PACE = {
  calm:   { fade: 1.15, dur: 1.15, dist: 1.2, scale: 1 },
  snappy: { fade: 0.55, dur: 0.62, dist: 0.5, scale: 1.4 },
  bold:   { fade: 0.8,  dur: 0.85, dist: 0.8, scale: 2.2 },
}[${JSON.stringify(design.energy)}] || { fade: 1, dur: 1, dist: 1, scale: 1 };

const DRESS = {
  fade: SURFACE.fade * PACE.fade,
  dur: SURFACE.dur * PACE.dur,
  dist: SURFACE.dist * PACE.dist,
  scale: Math.min(0.14, SURFACE.scale * PACE.scale + (PACE.scale > 1.3 ? 0.04 : 0)),
};
const FADE = DRESS.fade;

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

/** Which beat the scene is on at local time l, or -1 before the first. */
function whichBeat(list, l) {
  let at = -1;
  for (let k = 0; k < list.length; k++) if (l >= list[k]) at = k;
  return at;
}
const ease  = (p) => 1 - Math.pow(1 - clamp(p), 3);          // out-cubic: arrives, settles
const inOut = (p) => (p < .5 ? 4*p*p*p : 1 - Math.pow(-2*p + 2, 3) / 2);

const aurora = [...document.querySelectorAll(".aurora i")];
const mesh   = document.querySelector(".mesh");
const dust   = [...document.querySelectorAll(".dust i")];
// Fixed, not random: the same second of the same film is the same frame.
const seeds  = dust.map((_, i) => ({
  x: ((i * 137) % 100) / 100,
  drift: ((i * 71) % 60) - 30,
  speed: 10 + ((i * 29) % 26),
  size: 2 + ((i * 17) % 4),
  dim: 0.12 + ((i * 13) % 30) / 100,
}));

const layers = [...document.querySelectorAll(".scene")];
const beats  = [];
const rings  = [];
const parts  = layers.map((l) => [...l.querySelectorAll(".part")]);
const words  = layers.map((l) => [...l.querySelectorAll(".head .w")]);
const lights = [...document.querySelectorAll(".lights i")];
const counts = layers.map((l) => [...l.querySelectorAll("[data-count]")]);
const grows  = layers.map((l) => [...l.querySelectorAll("[data-grow]")]);
const steps  = layers.map((l) => [...l.querySelectorAll("[data-lit]")]);
const pulses = layers.map((l) => [...l.querySelectorAll(".pulse")]);
const rules  = layers.map((l) => l.querySelector(".rule"));
const ticks  = layers.map((l) => l.querySelector(".tick"));
const sparks = layers.map((l) => [...l.querySelectorAll(".sparks i")]);
const ghosts = layers.map((l) => l.querySelector(".ghost-word"));
const drawn  = layers.map((l) => [...l.querySelectorAll(".drawing svg path")]);
const drawMo = layers.map((l) => l.querySelector(".drawing"));
layers.forEach((l) => {
  beats.push([...l.querySelectorAll("[data-beat]")]);
  rings.push([...l.querySelectorAll(".ring")]);
});

/**
 * Where a part comes from.
 *
 * A scene whose every part rises the same twenty-six pixels is a slideshow
 * with nice type. The two halves of a comparison come in from their own
 * sides, a number scales up into place, a pin drops — the movement says what
 * the thing is, which is the whole difference between motion and a fade.
 */
function enter(from, a) {
  const back = 1 - a;
  if (from === "left")  return "translateX(" + (-70 * back) + "px)";
  if (from === "right") return "translateX(" + (70 * back) + "px)";
  if (from === "drop")  return "translate(-50%," + (-34 * back) + "px)";
  if (from === "scale") return "scale(" + (0.82 + 0.18 * a) + ")";
  const lift = "translateY(" + (DRESS.dist * back) + "px)";
  return DRESS.scale ? lift + " scale(" + (1 - DRESS.scale * back) + ")" : lift;
}

/** A colour, in either notation, with an alpha put on it. */
function rgbaOf(colour, a) {
  if (colour.startsWith("rgb")) return colour.replace("rgb(", "rgba(").replace(")", "," + a + ")");
  const n = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  return "rgba(" + n.join(",") + "," + a + ")";
}

/** A soft light: bright in the middle, gone by the edge. */
function pool(colour, a1, a2) {
  const rgba = (a) => colour.replace("rgb(", "rgba(").replace(")", "," + a + ")");
  return "radial-gradient(closest-side circle, " + rgba(a1) + " 0%, " +
         rgba(a2) + " 40%, rgba(0,0,0,0) 72%)";
}

function mix(a, b, p) {                                       // hex or rgb(), either way
  const n = (c) => c.startsWith("rgb")
    ? c.replace(/[^\d,]/g, "").split(",").map(Number)
    : [1,3,5].map((i) => parseInt(c.slice(i, i+2), 16));
  const [x, y] = [n(a), n(b)];
  return "rgb(" + x.map((v, i) => Math.round(v + (y[i]-v)*p)).join(",") + ")";
}

/**
 * Make every headline fit, before a single frame is taken.
 *
 * Type is set in pixels and a headline is whatever the script wrote, so the
 * two can disagree: one long Khmer word at 94px is wider than the frame, and
 * a span cannot break inside itself. Rather than hoping, each headline is
 * measured once the fonts have loaded and shrunk until it fits its measure
 * and its column — four percent at a time, down to a floor.
 *
 * It runs once, before the first frame, so it costs nothing per frame and
 * every frame of that scene is identical to the last.
 */
const FITS = [
  [".head", 0.5], [".stat b", 0.26], [".stat span", 0.6], [".chip", 0.55],
  [".mark-label", 0.6], [".vs-box b", 0.45], [".vs-box .vs-name", 0.6],
  [".bar-label", 0.6], [".step span", 0.55], [".kicker span", 0.7],
  [".card-bar", 0.6], [".row", 0.6], [".line", 0.6], [".phone-body .line", 0.6],
];

window.fitAll = function () {
  layers.forEach((sc) => {
    const was = sc.style.display, wasOp = sc.style.opacity;
    sc.style.display = "";            // let the column lay itself out
    sc.style.opacity = "0";

    const pad = getComputedStyle(sc);
    const room = sc.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);

    FITS.forEach((pair) => {
      const sel = pair[0], low = pair[1];
      sc.querySelectorAll(sel).forEach((el) => {
        // The narrower of the frame and whatever box it actually sits in: a
        // word inside a 190px step may not use the width of the column.
        const parent = el.parentElement;
        const pw = parent ? parent.clientWidth : 0;
        const space = Math.max(60, Math.min(room, pw > 0 ? pw : room));
        const asked = parseFloat(getComputedStyle(el).fontSize) || 40;
        let size = asked, guard = 0;
        const over = () =>
          Math.max(el.scrollWidth, Math.ceil(el.getBoundingClientRect().width)) > space + 1;
        while (guard++ < 40 && size > asked * low && over()) {
          size *= 0.95;
          el.style.fontSize = size.toFixed(2) + "px";
        }
      });
    });

    // Last, the column itself: a headline that fits its measure can still
    // run a line too many and push the scene out of the frame.
    const h = sc.querySelector(".head");
    if (h) {
      const asked = parseFloat(getComputedStyle(h).fontSize) || 66;
      let size = asked, guard = 0;
      while (guard++ < 24 && size > asked * 0.6 && sc.scrollHeight > sc.clientHeight + 1) {
        size *= 0.95;
        h.style.fontSize = size.toFixed(2) + "px";
      }
    }

    sc.style.display = was;
    sc.style.opacity = wasOp;
  });
};

/**
 * Where the camera should be, for a scene.
 *
 * The centre of whatever that scene asked to look at, and a zoom that comes
 * from how much of the diagram that is: one box is worth leaning into, the
 * whole system is worth standing back from. A scene that asks for nothing
 * gets the whole diagram, which is what makes the first and last scenes of
 * an explanation feel like an establishing shot.
 */
function shotFor(scene) {
  const all = Object.keys(WORLD.nodes);
  const want = (scene.world && scene.world.focus.length ? scene.world.focus : all).filter(
    (id) => WORLD.nodes[id],
  );
  const ids = want.length ? want : all;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  ids.forEach((id) => {
    const p = WORLD.nodes[id];
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  });
  // Room around whatever is being looked at, so a box is never flush to the edge.
  const pad = 320;
  const w = Math.max(360, x1 - x0 + pad);
  const h = Math.max(360, y1 - y0 + pad);
  const zoom = Math.max(0.55, Math.min(2.1, Math.min(WORLD.box.w / w, WORLD.box.h / h)));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: zoom };
}

const shots = SCENES.map(shotFor);
const worldEl = document.querySelector(".world");
const camEl = document.querySelector(".world-cam");
const hudEl = document.querySelector(".hud");
const hudNote = document.querySelector(".hud-note");
const hudTick = document.querySelector(".hud i");
const nodeEls = [...document.querySelectorAll(".wnode")];
const linkEls = [...document.querySelectorAll(".wlink")];

window.renderAt = function (t) {
  // Which scene, and how far into it.
  let cur = 0;
  for (let i = 0; i < SCENES.length; i++) if (t >= SCENES[i].start) cur = i;
  const s = SCENES[cur];
  const local = t - s.start;
  const next = SCENES[cur + 1];

  // The two lights drift and take their colour from the scene, crossing over
  // into the next one's while the scenes hand over.
  const toNext = next ? clamp((local - (s.seconds - FADE)) / FADE) : 0;
  const colour = next ? mix(s.accent, next.accent, inOut(toNext)) : mix(s.accent, s.accent, 0);
  const slow = t * 0.055;
  // The ground the film stands on is the subject's own colour, taken almost
  // all the way down: a film about JavaScript is built on a warm near-black
  // and one about Python on a cold one. Not a palette, the content.
  document.body.style.background = mix(colour, BASE, .93);

  lights[0].style.background = pool(colour, .50, .20);
  lights[0].style.transform =
    "translate(" + (-100 + Math.sin(slow) * 130) + "px," + (-90 + Math.cos(slow * .8) * 100) + "px)";
  lights[1].style.background = pool(mix(colour, "#ff8a3d", .55), .30, .12);
  lights[1].style.transform =
    "translate(" + (480 + Math.cos(slow * .7) * 150) + "px," + (1020 + Math.sin(slow * .9) * 120) + "px)";
  // The floor: a wide, low pool so the bottom of the frame is dark rather
  // than empty. Without it everything below the pills reads as a hole.
  lights[2].style.background = pool(mix(colour, "#ffb067", .4), .17, .07);
  lights[2].style.transform = "translate(" + (-180 + Math.sin(slow * .6) * 60) + "px,1500px)";

  // Two wide bands, turning slowly in opposite directions behind everything.
  const warm = mix(colour, "#ff9a5c", .5);
  aurora[0].style.background =
    "linear-gradient(100deg, rgba(0,0,0,0) 8%, " + rgbaOf(colour, .30) + " 45%, rgba(0,0,0,0) 86%)";
  const rays = ${JSON.stringify(design.backdrop === "rays")};
  aurora[0].style.transform = rays
    ? "translate(" + (Math.sin(t * 0.06) * 90) + "px,-420px) rotate(" + (8 + Math.sin(t * 0.04) * 4) + "deg)"
    : "translateY(" + (420 + Math.sin(t * 0.07) * 90) + "px) rotate(" + (-14 + Math.sin(t * 0.05) * 5) + "deg)";
  aurora[1].style.background =
    "linear-gradient(80deg, rgba(0,0,0,0) 12%, " + rgbaOf(warm, .20) + " 52%, rgba(0,0,0,0) 88%)";
  aurora[1].style.transform = rays
    ? "translate(" + (-120 + Math.cos(t * 0.05) * 80) + "px,-380px) rotate(" + (-7 - Math.cos(t * 0.035) * 4) + "deg)"
    : "translateY(" + (1180 + Math.cos(t * 0.06) * 110) + "px) rotate(" + (11 - Math.cos(t * 0.045) * 6) + "deg)";

  // The grid drifts, which is what stops the frame reading as a still.
  mesh.style.transform = "translate(" + ((t * 3) % 112 - 112) + "px," + ((t * 2.2) % 112 - 112) + "px)";

  // Dust floats up through the frame and wraps round.
  dust.forEach((d, i) => {
    const seed = seeds[i];
    const y = 1980 - ((t * seed.speed + i * 190) % 2100);
    d.style.transform =
      "translate(" + (seed.x * 1040 + Math.sin(t * 0.25 + i) * seed.drift) + "px," + y + "px)";
    d.style.width = d.style.height = seed.size + "px";
    d.style.opacity = seed.dim * (0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.8 + i)));
  });

  // ── the camera ────────────────────────────────────────────────────────
  //
  // One diagram for the whole film, so the view is interpolated rather than
  // cut: while a scene hands over, the camera travels from what the last one
  // was looking at to what the next one wants. That continuity is the whole
  // difference between a diagram and a slideshow of a diagram.
  if (worldEl) {
    const here = shots[cur];
    const after = next ? shots[cur + 1] : here;
    const ease2 = inOut(toNext);
    const x = here.x + (after.x - here.x) * ease2;
    const y = here.y + (after.y - here.y) * ease2;
    const z = here.zoom + (after.zoom - here.zoom) * ease2;

    const onWorld = (sc) => !!(sc && sc.world);
    const live = onWorld(s) || (next && toNext > 0.5 && onWorld(next));
    const arrive = clamp(local / 0.7) * (1 - (next && !onWorld(next) ? inOut(toNext) : 0));
    worldEl.style.opacity = live ? (onWorld(s) ? arrive : inOut(toNext)) : 0;
    worldEl.style.display = live ? "block" : "none";

    // A slow drift on top of the move, so a held shot is never quite still.
    const driftX = Math.sin(t * 0.12) * 14;
    const driftY = Math.cos(t * 0.1) * 10;
    camEl.style.transform =
      "translate(" + (540 - x * z + driftX) + "px," + (WORLD.box.h * 0.42 - y * z + driftY) + "px) scale(" + z.toFixed(4) + ")";

    const focus = s.world ? s.world.focus : [];
    nodeEls.forEach((el) => el.classList.toggle("lit", focus.indexOf(el.dataset.node) >= 0));

    // Something travelling a link is what says a system is running rather
    // than drawn: the dash is laid along the path and walked down it.
    const flow = s.world ? s.world.flow : [];
    linkEls.forEach((el) => {
      const pulse = el.querySelector(".pulse");
      const at = flow.indexOf(el.dataset.link);
      if (at < 0) { pulse.style.opacity = 0; return; }
      const len = pulse.getTotalLength ? pulse.getTotalLength() : 600;
      const period = 1.9;
      const phase = ((local - 0.35 - at * 0.45) % period) / period;
      if (phase < 0 || local < 0.35 + at * 0.45) { pulse.style.opacity = 0; return; }
      pulse.style.strokeDasharray = (len * 0.22).toFixed(1) + " " + (len * 2).toFixed(1);
      pulse.style.strokeDashoffset = (len * (0.22 - phase * 1.22)).toFixed(1);
      pulse.style.opacity = 0.95;
    });

    if (hudEl) {
      hudEl.style.opacity = worldEl.style.opacity;
      hudEl.style.setProperty("--hud-accent", colour);
      hudNote.textContent = s.note || "";
      hudTick.style.width = (clamp((t - 0) / (SCENES[SCENES.length - 1].start + SCENES[SCENES.length - 1].seconds)) * 100).toFixed(1) + "%";
    }
  }

  layers.forEach((layer, i) => {
    const sc = SCENES[i];
    const l = t - sc.start;
    // A scene starts fading up a whole hand-over before its own first second,
    // over the top of the one still leaving. Without the overlap both scenes
    // are part-way gone at the crossing and the frame goes briefly empty.
    const inP  = clamp((l + FADE) / FADE);
    const outP = i === SCENES.length - 1 ? 0 : clamp((l - (sc.seconds - FADE)) / FADE);
    const vis = l < -FADE * 1.2 || l > sc.seconds + FADE ? 0 : ease(inP) * (1 - inOut(outP));
    layer.style.opacity = vis;
    // Empty, not "block": the scene is a flex column, and setting display
    // here at all would override the stylesheet and take the layout with it.
    // That is why the ordering and the vertical centring quietly did nothing.
    layer.style.display = vis <= 0.001 ? "none" : "";
    if (vis <= 0.001) return;

    // Each part arrives on its own beat, and the whole scene drifts up a
    // little as it goes, which is what stops a still frame looking still.
    //
    // The parts run a hand-over ahead of the scene's own clock, so that by
    // the second the scene is properly up its drawing and headline are
    // already most of the way in. Without that lead the outgoing scene has
    // gone and the incoming one has not started, and the frame is empty for
    // a third of a second at every change.
    const drift = -8 * clamp(l / sc.seconds);
    parts[i].forEach((p) => {
      const begin = parseFloat(p.dataset.in || "0");
      const a = ease((l + FADE - begin) / DRESS.dur);
      // A part can declare its own resting opacity and transform — a drawing
      // washed behind the words sits at a sixth of full and a size and a half
      // — and the arrival animates on top of that rather than replacing it.
      p.style.opacity = a * (parseFloat(p.dataset.dim) || 1);
      const base = p.dataset.base ? p.dataset.base + " " : "";
      const from = p.dataset.from;
      p.style.transform =
        base + (from ? enter(from, a) : enter("", a) + " translateY(" + drift.toFixed(2) + "px)");
    });

    // A number arrives at its value rather than appearing at it.
    counts[i].forEach((n) => {
      const to = parseFloat(n.dataset.count);
      const a = inOut(clamp((l + FADE - 0.2) / 1.1));
      const whole = n.dataset.count.indexOf(".") < 0;
      const now = to * a;
      n.textContent =
        (n.dataset.prefix || "") +
        (whole ? Math.round(now) : now.toFixed(1)) +
        (n.dataset.suffix || "");
    });

    // Bars grow. A bar that is simply drawn at its length says nothing about
    // being longer than the one under it.
    grows[i].forEach((bar) => {
      const begin = parseFloat(bar.dataset.grow);
      const a = inOut(clamp((l + FADE - begin) / 0.85));
      bar.style.width = (parseFloat(bar.dataset.w) * a).toFixed(1) + "%";
    });

    // Steps light one after another, in the order they happen.
    steps[i].forEach((step) => {
      step.classList.toggle("lit", l + FADE >= parseFloat(step.dataset.lit));
    });

    // The one that matters breathes, so the eye keeps going back to it.
    pulses[i].forEach((el) => {
      const b = 0.5 + 0.5 * Math.sin(l * 2.6);
      el.style.boxShadow = "0 0 " + (22 + 26 * b) + "px var(--edge)";
    });

    // The furniture: none of it says anything, so none of it arrives with a
    // flourish — the rule draws itself, the tick fills as the scene is spent,
    // the marks breathe, and the big faint word drifts a few pixels so it
    // never looks printed on.
    const rule = rules[i];
    if (rule) {
      const drawn = ease((l + FADE - 0.42) / 0.7);
      rule.style.width = (drawn * 320).toFixed(0) + "px";
      rule.style.opacity = (drawn * 0.85).toFixed(2);
    }
    const tick = ticks[i];
    if (tick) tick.style.width = (clamp(l / sc.seconds) * 96).toFixed(0) + "px";
    sparks[i].forEach((sp, k) => {
      const b = 0.5 + 0.5 * Math.sin(t * 1.4 + k * 1.7);
      sp.style.opacity = (0.18 + 0.4 * b).toFixed(3);
      sp.style.transform = "scale(" + (0.8 + 0.4 * b).toFixed(3) + ") rotate(" + (t * 6 + k * 40) + "deg)";
    });
    const ghost = ghosts[i];
    if (ghost) {
      ghost.style.transform =
        "translateY(" + (-50 + Math.sin(t * 0.18) * 1.2) + "%) translateX(" + (Math.sin(t * 0.13) * 14) + "px)";
    }

    // A drawing the script wrote: the line is laid down rather than faded in,
    // which is the one piece of motion that reads as "being explained".
    if (drawn[i].length) {
      const how = drawMo[i] ? drawMo[i].className : "";
      const p = clamp((l + FADE - 0.25) / 1.25);
      const eased = inOut(p);
      drawn[i].forEach((path, k) => {
        const len = parseFloat(path.dataset.len) || 300;
        const stagger = clamp((p - k * 0.06) / 0.72);
        path.style.strokeDashoffset = (len * (1 - inOut(stagger))).toFixed(1);
      });
      const box = drawMo[i];
      if (box) {
        if (how.indexOf("mo-rise") >= 0) box.style.transform = "translateY(" + (26 * (1 - eased)) + "px)";
        else if (how.indexOf("mo-spin") >= 0) box.style.transform = "rotate(" + (t * 14) + "deg)";
        else if (how.indexOf("mo-pulse") >= 0)
          box.style.transform = "scale(" + (1 + 0.035 * Math.sin(t * 2.2)) + ")";
      }
    }

    // The drawing follows the words.
    //
    // The highlight already walks the headline in time with the narration, so
    // the piece of the drawing with the same number walks with it: when the
    // second word lights, the second logo lifts and rings, and the others
    // step back. Nothing here is a guess about timing — it is the timing that
    // is already there.
    if (beats[i].length) {
      const live = whichBeat(sc.beats, l);
      const on = Math.max(0, Math.min(live, beats[i].length - 1));
      const since = live >= 0 ? l - sc.beats[live] : -1;
      const hit = since >= 0 && since < 0.55 ? Math.sin((Math.PI * since) / 0.55) : 0;
      beats[i].forEach((el, k) => {
        const mine = live >= 0 && k === on;
        el.classList.toggle("beat-off", live >= 0 && !mine);
        const base = el.style.transform.replace(/ scale\([^)]*\)$/, "");
        el.style.transform = mine && hit ? base + " scale(" + (1 + 0.06 * hit) + ")" : base;
        el.style.filter = mine ? "brightness(" + (1 + 0.45 * hit) + ")" : "";
      });
      rings[i].forEach((ring) => {
        const owner = ring.closest("[data-beat]");
        const mine = owner && Number(owner.dataset.beat) === on && live >= 0;
        ring.style.opacity = mine && hit ? (0.75 * (1 - since / 0.55)).toFixed(3) : 0;
        ring.style.transform = mine ? "scale(" + (1 + 0.38 * (since / 0.55)) + ")" : "scale(1)";
      });
    }

    // One word at a time, when the voice actually says it.
    if (sc.turns > 0) {
      const turn = whichBeat(sc.beats, l);
      words[i].forEach((w) => {
        const mine = w.dataset.turn;
        const on = mine !== undefined && Number(mine) === turn;
        w.classList.toggle("lit", on);
        // A small pop as it lights: the eye follows the change, not the colour.
        const since = on ? l - sc.beats[turn] : 1;
        const pop = since < 0.22 ? 1 + 0.07 * (1 - since / 0.22) : 1;
        w.style.transform = pop === 1 ? "" : "scale(" + pop.toFixed(3) + ")";
      });
    }
  });
};

window.renderAt(0);
document.title = "ready";
</script>
</body></html>`;
}
