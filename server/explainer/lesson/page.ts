/**
 * The lesson, as one page whose every frame is a function of time.
 *
 * This is the part the person asked for in so many words: the animation is
 * written here, in HTML and CSS, by this engine. No skill is involved and no
 * model sees this file — `write.ts` returns the content of a lesson and this
 * draws it, the same way every time.
 *
 * ── How it moves ───────────────────────────────────────────────────────
 *
 * Nothing in the page animates on its own. There is no CSS transition and no
 * keyframe anywhere in it, because both of those depend on when the browser
 * decided to start them, and a renderer that jumps to frame 1,847 and takes a
 * picture would get whatever the transition happened to be doing. Instead
 * `renderAt(t)` sets every moving value from `t` and nothing else, so the
 * same second always produces the same pixels, a render can be stopped and
 * started without a seam, and the page can be scrubbed in a browser to see
 * exactly what the video will be.
 *
 * ── Where the look comes from ──────────────────────────────────────────
 *
 * The reference the person pointed at: near-black with a warm accent, a rail
 * of labelled nodes along the top, rounded dark cards with a one-pixel
 * border, monospace tiles for anything that is notation, arrows drawn between
 * boxes. The colours are the person's (see theme.ts); the furniture is fixed,
 * so that four videos in a row feel like one course rather than four
 * experiments.
 *
 * ── Why the content is injected as JSON ────────────────────────────────
 *
 * Every word in the lesson came from a model, and the model was given a
 * subject that came from a text box. None of it is written into the markup:
 * the page receives one JSON object and builds its own DOM with
 * `textContent`, so a lesson about `<script>` is a lesson about the word.
 */

import type { Lesson } from "./write.ts";
import type { Plan } from "./plan.ts";
import { mix, on, tint, type LessonTheme } from "./theme.ts";
import { CAPTION_BAND } from "../../captions.ts";
import { FRAME_H } from "../../images.ts";

export interface PageRequest {
  lesson: Lesson;
  plan: Plan;
  theme: LessonTheme;
  width: number;
  height: number;
  /**
   * Keep the bottom strip clear: captions will be burned into it.
   *
   * The strip is not a guess. `captionBand` in run.ts tells the skill that
   * nothing readable may sit below `CAPTION_BAND` of 1920, because that is
   * where the voiceover draws its line of large type — so this page ends its
   * stage at exactly the same line rather than at a tidier number. The band
   * is wide because the phone's own interface takes the bottom of the frame
   * before the captions do; see PHONE_UI.
   */
  captionBand: boolean;
  /** The beat sheet, which the narration writer reads back out of the page. */
  sheet: string;
  fonts: { khmer: string; khmerBold: string };
}

/** A comment cannot contain the sequence that ends it. */
const safeComment = (text: string) => text.replace(/\*\//g, "*​/");

export function pageFor(request: PageRequest): string {
  const { lesson, plan, theme, width, height, captionBand, sheet, fonts } = request;

  // The furniture, derived from the five colours so that a blue lesson and an
  // amber one do not share the same grey card.
  const card = mix(theme.background, theme.text, 0.055);
  const cardTop = mix(theme.background, theme.text, 0.085);
  const line = tint(theme.text, 0.1);
  const soft = tint(theme.text, 0.55);
  const faint = tint(theme.text, 0.3);
  const onAccent = on(theme.accent, "#101014");
  const onGood = on(theme.good, "#0b1410");

  // The band voice.ts burns into, as a share of the frame it was measured in
  // so that a page of another height keeps the same proportion — and less in
  // landscape, where no captions are burned at all.
  const portrait = height > width;
  const band = captionBand
    ? Math.round(height * (portrait ? (FRAME_H - CAPTION_BAND) / FRAME_H : 0.14))
    : Math.round(height * 0.05);

  const data = JSON.stringify({
    lesson,
    plan,
    captionBand,
    colours: {
      accent: theme.accent,
      second: theme.second,
      good: theme.good,
      text: theme.text,
      onAccent,
      onGood,
    },
  });

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(lesson.title)}</title>
<!--
${safeComment(sheet)}
-->
<style>
@font-face { font-family: "Kantumruy"; src: url("file://${fonts.khmer}") format("truetype"); font-weight: 300 800; }
@font-face { font-family: "KantumruyB"; src: url("file://${fonts.khmerBold}") format("truetype"); font-weight: 700; }

:root {
  --bg: ${theme.background};
  --accent: ${theme.accent};
  --second: ${theme.second};
  --good: ${theme.good};
  --text: ${theme.text};
  --card: ${card};
  --card-top: ${cardTop};
  --line: ${line};
  --soft: ${soft};
  --faint: ${faint};
  --on-accent: ${onAccent};
  --on-good: ${onGood};
  --sans: "Kantumruy", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --bold: "KantumruyB", "Kantumruy", system-ui, -apple-system, "Segoe UI", sans-serif;
  --band: ${band}px;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
}

* { margin: 0; padding: 0; box-sizing: border-box; }

html, body {
  width: ${width}px; height: ${height}px;
  background: var(--bg); color: var(--text);
  font-family: var(--sans);
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
  text-rendering: geometricPrecision;
}

/* The room the whole film stands in: a near-black floor, two slow lights in
   the lesson's own colours, and a vignette so the corners fall away. */
.room { position: absolute; inset: 0; overflow: hidden; }
.glow { position: absolute; width: 120vmin; height: 120vmin; border-radius: 50%; filter: blur(16vmin); }
.glow.a { background: radial-gradient(circle, var(--accent) 0%, transparent 60%); opacity: .17; }
.glow.b { background: radial-gradient(circle, var(--second) 0%, transparent 60%); opacity: .11; }
.grain { position: absolute; inset: 0;
  background: radial-gradient(130% 80% at 50% 0%, rgba(255,255,255,.045) 0%, transparent 55%),
              radial-gradient(120% 100% at 50% 120%, rgba(0,0,0,.55) 0%, transparent 60%); }

.frame { position: absolute; inset: 0; display: flex; flex-direction: column;
         align-items: center; padding: 5.5vmin 5vmin 0; }

/* ── The rail: the steps of the lesson, along the top ──────────────── */
.rail { position: relative; width: 100%; max-width: 92vmin; height: 11vmin; flex: none; }
.rail-line { position: absolute; top: 2.1vmin; height: .28vmin;
             background: var(--line); border-radius: 1vmin; overflow: hidden; }
.rail-fill { position: absolute; inset: 0 auto 0 0; width: 0; background: var(--accent);
             box-shadow: 0 0 1.6vmin var(--accent); }
.rail-steps { position: absolute; inset: 0; display: flex; justify-content: space-between; }
.rstep { display: flex; flex-direction: column; align-items: center; gap: 1.1vmin; flex: 1 1 0; min-width: 0; }
.rdot { width: 4.2vmin; height: 4.2vmin; border-radius: 50%; background: var(--card-top);
        border: .28vmin solid var(--line); display: flex; align-items: center; justify-content: center;
        font-family: var(--mono); font-size: 1.9vmin; color: var(--faint); position: relative; }
.rdot svg { width: 2.1vmin; height: 2.1vmin; display: none; }
.rlabel { font-family: var(--mono); font-size: 1.62vmin; letter-spacing: .06em; line-height: 1.5;
          color: var(--faint); text-align: center; max-width: 100%;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-transform: uppercase; }

/* ── The four beats of a step ──────────────────────────────────────── */
.phases { display: flex; gap: 1.2vmin; margin-top: 2.6vmin; flex: none; }
.phase { position: relative; display: flex; align-items: center; gap: .9vmin;
         padding: 1vmin 1.9vmin 1.5vmin; border-radius: 1.6vmin; line-height: 1.3;
         background: var(--card); border: .18vmin solid var(--line); overflow: hidden; }
.phase i { font-family: var(--mono); font-style: normal; font-size: 1.5vmin; color: var(--faint); }
.phase span { font-family: var(--bold); font-weight: 700; font-size: 1.85vmin; color: var(--soft); letter-spacing: .01em; }
.phase .bar { position: absolute; left: 0; bottom: 0; height: .34vmin; width: 0; background: var(--accent); }

/* ── The stage, where a beat's card lives ──────────────────────────── */
.stage { position: relative; width: 100%; max-width: 92vmin; flex: 1 1 auto; margin-top: 3vmin; }
/* A card is as tall as its content and sits in the middle of what is left
   between the pills and the caption band. Pinned to the top instead, a short
   board leaves two thirds of a phone screen empty under it. */
.slot { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
.card { width: 100%;
        display: flex; flex-direction: column; align-items: stretch; gap: 2.6vmin;
        padding: 4.4vmin 4vmin; border-radius: 3.4vmin;
        background: linear-gradient(180deg, var(--card-top), var(--card));
        border: .2vmin solid var(--line);
        box-shadow: 0 2.4vmin 7vmin rgba(0,0,0,.5);
        opacity: 0; will-change: opacity, transform; }
.card.plain { background: none; border: none; box-shadow: none; padding: 2vmin 1vmin; }

.kicker { display: flex; align-items: center; gap: 1.2vmin; }
.kicker b { font-family: var(--mono); font-weight: 400; font-size: 1.7vmin; letter-spacing: .14em;
            text-transform: uppercase; color: var(--on-accent); background: var(--accent);
            padding: .55vmin 1.2vmin; border-radius: .8vmin; }
.kicker span { font-family: var(--mono); font-size: 1.7vmin; letter-spacing: .1em;
               text-transform: uppercase; color: var(--faint); }

.head { font-family: var(--bold); font-weight: 700; font-size: 5.1vmin; line-height: 1.34;
        color: var(--text); letter-spacing: -.005em; }
.head.big { font-size: 7vmin; line-height: 1.28; }
.sub { font-size: 3.1vmin; line-height: 1.45; color: var(--soft); }

/* points */
.points { display: flex; flex-direction: column; gap: 1.8vmin; }
.pt { display: flex; gap: 1.6vmin; align-items: flex-start;
      background: rgba(255,255,255,.028); border: .18vmin solid var(--line);
      border-radius: 1.8vmin; padding: 2.1vmin 2.2vmin; }
.pt em { flex: none; width: 1.1vmin; height: 1.1vmin; margin-top: 1.5vmin; border-radius: 50%;
         background: var(--accent); box-shadow: 0 0 1.4vmin var(--accent); }
.pt span { font-size: 3.2vmin; line-height: 1.4; color: var(--text); }

/* compare */
.compare { display: flex; gap: 2.2vmin; align-items: stretch; }
.side { flex: 1 1 0; min-width: 0; border-radius: 2.2vmin; padding: 2.4vmin 2vmin;
        background: rgba(255,255,255,.028); border: .22vmin solid var(--line); }
.side h4 { font-family: var(--mono); font-size: 1.85vmin; font-weight: 400; letter-spacing: .1em;
           text-transform: uppercase; margin-bottom: 1.6vmin; padding-bottom: 1.2vmin;
           border-bottom: .18vmin solid var(--line); }
.side p { font-size: 2.8vmin; line-height: 1.38; color: var(--soft); margin-bottom: 1.1vmin; }
.side p:last-child { margin-bottom: 0; }
.side.one h4 { color: var(--accent); } .side.one { border-color: ${tint(theme.accent, 0.3)}; }
.side.two h4 { color: var(--second); } .side.two { border-color: ${tint(theme.second, 0.3)}; }
.vs { align-self: center; font-family: var(--mono); font-size: 1.9vmin; color: var(--faint); }

/* flow */
.flow { display: flex; flex-direction: column; gap: 1.1vmin; }
.fnode { display: flex; align-items: center; gap: 2vmin; }
.fbox { flex: 1 1 auto; border-radius: 1.8vmin; padding: 2vmin 2.2vmin;
        background: rgba(255,255,255,.028); border: .22vmin solid var(--line); }
.fbox b { display: block; font-family: var(--bold); font-weight: 700; font-size: 3.2vmin; color: var(--text); }
.fbox span { display: block; margin-top: .6vmin; font-size: 2.3vmin; color: var(--faint); }
.fnum { flex: none; width: 4.4vmin; height: 4.4vmin; border-radius: 1.2vmin;
        display: flex; align-items: center; justify-content: center;
        font-family: var(--mono); font-size: 2vmin; background: var(--card-top);
        border: .22vmin solid var(--line); color: var(--faint); }
.farrow { height: 3.4vmin; margin-left: 2.2vmin; width: .28vmin; background: var(--line); position: relative; }
.farrow::after { content: ""; position: absolute; left: -.62vmin; bottom: 0;
                 border-left: .75vmin solid transparent; border-right: .75vmin solid transparent;
                 border-top: .9vmin solid var(--line); }

/* tiles */
.tiles-wrap { display: flex; flex-direction: column; gap: 1.6vmin; align-items: center; }
.tiles { display: flex; gap: .9vmin; flex-wrap: wrap; justify-content: center; }
.tile { font-family: var(--mono); font-size: 3.7vmin; letter-spacing: .02em;
        padding: 1.4vmin 1.6vmin; min-width: 5.4vmin; text-align: center;
        border-radius: 1.1vmin; background: ${tint(theme.accent, 0.1)};
        border: .22vmin solid ${tint(theme.accent, 0.45)}; color: var(--accent); }
.tlabel, .tnote { font-family: var(--mono); font-size: 1.95vmin; color: var(--faint); text-align: center; }
.tnote { color: var(--soft); }

/* rows */
.rows { width: 100%; border-radius: 1.8vmin; overflow: hidden; border: .22vmin solid var(--line); }
.row { display: flex; }
.row > * { flex: 1 1 0; padding: 2vmin 2.2vmin; font-size: 2.75vmin; min-width: 0;
           border-top: .18vmin solid var(--line); }
.row > *:first-child { flex: 0 0 38%; font-family: var(--mono); color: var(--accent); }
.row.head > * { border-top: none; background: rgba(255,255,255,.04); font-family: var(--mono);
                font-size: 1.85vmin; letter-spacing: .1em; text-transform: uppercase; color: var(--faint); }
.row.head > *:first-child { color: var(--faint); }

/* quiz */
.ask { font-family: var(--bold); font-weight: 700; font-size: 4.5vmin; line-height: 1.38; }
.opts { display: flex; flex-direction: column; gap: 1.5vmin; }
.opt { display: flex; align-items: center; gap: 1.8vmin; padding: 2.2vmin 2.2vmin;
       border-radius: 1.8vmin; background: rgba(255,255,255,.03);
       border: .22vmin solid var(--line); }
.opt i { flex: none; width: 4.6vmin; height: 4.6vmin; border-radius: 1.2vmin; font-style: normal;
         display: flex; align-items: center; justify-content: center;
         font-family: var(--mono); font-size: 2.3vmin; color: var(--soft);
         background: var(--card-top); border: .22vmin solid var(--line); }
.opt span { font-size: 3.05vmin; line-height: 1.32; }
.opt .tick { display: none; margin-left: auto; width: 3.4vmin; height: 3.4vmin; flex: none; }
.timer { display: flex; align-items: center; justify-content: center; gap: 1.6vmin; margin-top: .6vmin; }
.timer svg { width: 7.4vmin; height: 7.4vmin; transform: rotate(-90deg); }
.timer .track { fill: none; stroke: var(--line); stroke-width: 7; }
.timer .run { fill: none; stroke: var(--accent); stroke-width: 7; stroke-linecap: round; }
.timer b { position: absolute; font-family: var(--mono); font-size: 2.4vmin; color: var(--accent); }
.timer .hold { position: relative; display: flex; align-items: center; justify-content: center; }
.timer em { font-family: var(--mono); font-style: normal; font-size: 1.9vmin;
            letter-spacing: .12em; text-transform: uppercase; color: var(--faint); }

/* answer */
.why { display: flex; gap: 1.6vmin; align-items: flex-start; padding: 2.2vmin 2.2vmin;
       border-radius: 1.8vmin; background: ${tint(theme.good, 0.09)};
       border: .22vmin solid ${tint(theme.good, 0.34)}; }
.why em { flex: none; width: 3.2vmin; height: 3.2vmin; margin-top: .2vmin; font-style: normal; }
.why span { font-size: 2.9vmin; line-height: 1.4; color: var(--text); }

/* recap and the end */
.ticks { display: flex; flex-direction: column; gap: 1.6vmin; }
.tickrow { display: flex; align-items: center; gap: 1.8vmin; padding: 1.9vmin 2.1vmin;
           border-radius: 1.8vmin; background: rgba(255,255,255,.03); border: .2vmin solid var(--line); }
.tickrow svg { width: 3.2vmin; height: 3.2vmin; flex: none; }
.tickrow span { font-size: 3.1vmin; line-height: 1.35; }
.endcard { align-items: center; text-align: center; gap: 3vmin; }
.endcard .head { text-align: center; }
.rule { width: 9vmin; height: .5vmin; border-radius: 1vmin; background: var(--accent);
        box-shadow: 0 0 2vmin var(--accent); }
.overline { font-family: var(--mono); font-size: 2.1vmin; letter-spacing: .14em;
            text-transform: uppercase; color: var(--faint); }

/* ── The bottom of the frame ───────────────────────────────────────── */
.band { flex: none; width: 100%; height: var(--band); }
.progress { position: absolute; left: 0; right: 0; bottom: 0; height: .42vmin; background: var(--line); }
.progress i { position: absolute; inset: 0 auto 0 0; width: 0; background: var(--accent); display: block; }
</style>
</head>
<body>
<div class="room">
  <div class="glow a"></div>
  <div class="glow b"></div>
  <div class="grain"></div>
</div>
<div class="frame">
  <div class="rail">
    <div class="rail-line"><i class="rail-fill"></i></div>
    <div class="rail-steps"></div>
  </div>
  <div class="phases"></div>
  <div class="stage"></div>
  <div class="band"></div>
</div>
<div class="progress"><i></i></div>

<script>
"use strict";
var DATA = ${data};
var L = DATA.lesson, PLAN = DATA.plan, C = DATA.colours;
var BEATS = PLAN.beats;
var W = L.words;
var PHASES = [["1", W.explain], ["2", W.example], ["3", W.quiz], ["4", W.answer]];
var KIND_AT = { explain: 0, example: 1, quiz: 2, answer: 3 };

function clamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
/* "#f0a830" -> "240,168,48", so a colour can be given an alpha in a shadow. */
function hexRgb(hex) {
  var n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255);
}
/* Slow in, slow out. Everything in this page eases on this curve, so the
   whole film moves with one hand. */
function ease(x) { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
function out(x) { x = clamp(x); return 1 - Math.pow(1 - x, 3); }

function el(tag, cls, text) {
  var node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}
/* An element that arrives: \`when\` is the second, inside its own beat, that
   it starts to fade in. renderAt does the rest. */
function arriving(node, when) { node.dataset.in = String(when); return node; }

function svgTick(colour) {
  var ns = "http://www.w3.org/2000/svg";
  var svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  var p = document.createElementNS(ns, "path");
  p.setAttribute("d", "M20 6L9 17l-5-5");
  p.setAttribute("fill", "none");
  p.setAttribute("stroke", colour);
  p.setAttribute("stroke-width", "3");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  svg.appendChild(p);
  return svg;
}

/* ── The rail ─────────────────────────────────────────────────────── */
var railSteps = document.querySelector(".rail-steps");
var railFill = document.querySelector(".rail-fill");
/* The line is drawn between the first dot and the last, not across the whole
   rail: a track that starts before the first dot and ends after the last one
   is a progress bar that is never empty and never full. */
var railLine = document.querySelector(".rail-line");
railLine.style.left = (50 / L.steps.length).toFixed(3) + "%";
railLine.style.right = (50 / L.steps.length).toFixed(3) + "%";
/* Six labels under six dots is a third of the room three of them had. */
if (L.steps.length >= 6) railSteps.style.fontSize = "76%";
else if (L.steps.length >= 4) railSteps.style.fontSize = "87%";
var dots = [], labels = [];
L.steps.forEach(function (step, i) {
  var wrap = el("div", "rstep");
  var dot = el("div", "rdot", String(i + 1));
  dot.appendChild(svgTick(C.onAccent));
  var label = el("div", "rlabel", step.title);
  wrap.appendChild(dot); wrap.appendChild(label);
  railSteps.appendChild(wrap);
  dots.push(dot); labels.push(label);
});

/* ── The four phases ──────────────────────────────────────────────── */
var phasesEl = document.querySelector(".phases");
var phaseEls = PHASES.map(function (p) {
  var node = el("div", "phase");
  node.appendChild(el("i", null, p[0]));
  node.appendChild(el("span", null, p[1]));
  var bar = el("i", "bar"); bar.textContent = "";
  node.appendChild(bar);
  phasesEl.appendChild(node);
  return { node: node, bar: bar, num: node.querySelector("i"), name: node.querySelector("span") };
});

/* ── The boards ───────────────────────────────────────────────────── */
function boardFor(board, from) {
  var wrap, at = from;
  if (board.kind === "points") {
    wrap = el("div", "points");
    board.points.forEach(function (text, i) {
      var row = el("div", "pt");
      row.appendChild(el("em"));
      row.appendChild(el("span", "fit", text));
      wrap.appendChild(arriving(row, at + i * .34));
    });
  } else if (board.kind === "compare") {
    wrap = el("div", "compare");
    [["one", board.left], ["two", board.right]].forEach(function (pair, i) {
      var side = el("div", "side " + pair[0]);
      side.appendChild(el("h4", "fit", pair[1].name));
      pair[1].items.forEach(function (item) { side.appendChild(el("p", "fit", item)); });
      wrap.appendChild(arriving(side, at + i * .42));
    });
  } else if (board.kind === "flow") {
    wrap = el("div", "flow");
    board.nodes.forEach(function (node, i) {
      if (i > 0) wrap.appendChild(arriving(el("div", "farrow"), at + i * .46 - .14));
      var row = el("div", "fnode");
      row.appendChild(el("div", "fnum", String(i + 1)));
      var box = el("div", "fbox");
      box.appendChild(el("b", "fit", node.name));
      if (node.note) box.appendChild(el("span", "fit", node.note));
      row.appendChild(box);
      // A box is live from the moment it arrives until the next one does, so
      // the chain lights up along itself rather than all at once.
      row.dataset.live = String(at + i * .46);
      row.dataset.until = i + 1 < board.nodes.length ? String(at + (i + 1) * .46) : "";
      wrap.appendChild(arriving(row, at + i * .46));
    });
  } else if (board.kind === "tiles") {
    wrap = el("div", "tiles-wrap");
    if (board.label) wrap.appendChild(arriving(el("div", "tlabel fit", board.label), at));
    var tiles = el("div", "tiles");
    board.tiles.forEach(function (text, i) {
      tiles.appendChild(arriving(el("div", "tile", text), at + .2 + i * .13));
    });
    wrap.appendChild(tiles);
    if (board.note) {
      wrap.appendChild(arriving(el("div", "tnote fit", board.note), at + .3 + board.tiles.length * .13));
    }
  } else {
    wrap = el("div", "rows");
    var head = el("div", "row head");
    head.appendChild(el("div", "fit", board.head[0]));
    head.appendChild(el("div", "fit", board.head[1]));
    wrap.appendChild(arriving(head, at));
    board.rows.forEach(function (pair, i) {
      var row = el("div", "row");
      row.appendChild(el("div", "fit", pair[0]));
      row.appendChild(el("div", "fit", pair[1]));
      wrap.appendChild(arriving(row, at + .3 + i * .34));
    });
  }
  return wrap;
}

/* ── One card per beat ────────────────────────────────────────────── */
var stage = document.querySelector(".stage");
var cards = BEATS.map(function (beat) {
  var step = beat.step >= 0 ? L.steps[beat.step] : null;
  var card = el("div", "card");
  if (beat.kind === "open" || beat.kind === "close") card.className = "card plain endcard";

  if (beat.kind === "open") {
    card.appendChild(arriving(el("div", "rule"), 0));
    card.appendChild(arriving(el("div", "head big fit", L.title), .18));
    card.appendChild(arriving(el("div", "sub fit", L.promise), .62));
  } else if (beat.kind === "explain" || beat.kind === "example") {
    var part = beat.kind === "explain" ? step.explain : step.example;
    // The chip says which step, the word beside it says which step it is:
    // the pill row above has already said which of the four beats this is,
    // and saying it twice spends a line of the card on nothing.
    var kick = el("div", "kicker");
    kick.appendChild(el("b", null, String(beat.step + 1)));
    kick.appendChild(el("span", "fit", step.title));
    card.appendChild(arriving(kick, 0));
    card.appendChild(arriving(el("div", "head fit", part.head), .18));
    card.appendChild(boardFor(part.board, .5));
  } else if (beat.kind === "quiz" || beat.kind === "answer") {
    var kick2 = el("div", "kicker");
    kick2.appendChild(el("b", null, String(beat.step + 1)));
    kick2.appendChild(el("span", "fit", step.title));
    card.appendChild(arriving(kick2, 0));
    card.appendChild(arriving(el("div", "ask fit", step.quiz.ask), .16));
    var opts = el("div", "opts");
    step.quiz.options.forEach(function (text, i) {
      var opt = el("div", "opt");
      opt.appendChild(el("i", null, "ABC"[i]));
      opt.appendChild(el("span", "fit", text));
      var tick = svgTick(C.onGood);
      tick.setAttribute("class", "tick");
      opt.appendChild(tick);
      opts.appendChild(arriving(opt, .45 + i * .26));
      if (beat.kind === "answer") {
        opt.dataset.right = i === step.quiz.correct ? "1" : "0";
      }
    });
    card.appendChild(opts);
    if (beat.kind === "quiz") {
      var timer = el("div", "timer");
      var hold = el("div", "hold");
      hold.innerHTML =
        '<svg viewBox="0 0 100 100"><circle class="track" cx="50" cy="50" r="42"></circle>' +
        '<circle class="run" cx="50" cy="50" r="42"></circle></svg>';
      var count = el("b", null, "");
      hold.appendChild(count);
      timer.appendChild(hold);
      timer.appendChild(el("em", "fit", W.think));
      card.appendChild(arriving(timer, .9));
      card.dataset.timer = "1";
    } else {
      var why = el("div", "why");
      var mark = el("em");
      mark.appendChild(svgTick(C.good));
      why.appendChild(mark);
      why.appendChild(el("span", "fit", step.answer.head + " — " + step.answer.why));
      card.appendChild(arriving(why, 1.2));
    }
  } else if (beat.kind === "recap") {
    var kick3 = el("div", "kicker");
    kick3.appendChild(el("b", null, "\\u2713"));
    kick3.appendChild(el("span", "fit", W.recap));
    card.appendChild(arriving(kick3, 0));
    var ticks = el("div", "ticks");
    L.recap.forEach(function (text, i) {
      var row = el("div", "tickrow");
      row.appendChild(svgTick(C.good));
      row.appendChild(el("span", "fit", text));
      ticks.appendChild(arriving(row, .4 + i * .4));
    });
    card.appendChild(ticks);
  } else {
    card.appendChild(arriving(el("div", "overline fit", L.title), 0));
    card.appendChild(arriving(el("div", "rule"), .2));
    card.appendChild(arriving(el("div", "head big fit", L.close), .4));
  }
  var slot = el("div", "slot");
  slot.appendChild(card);
  stage.appendChild(slot);
  return card;
});

/* Every element that arrives, found once rather than every frame. */
var moving = cards.map(function (card) {
  return [].slice.call(card.querySelectorAll("[data-in]")).map(function (node) {
    return { node: node, at: parseFloat(node.dataset.in) || 0 };
  });
});
var timers = cards.map(function (card) {
  if (!card.dataset.timer) return null;
  return { run: card.querySelector(".run"), count: card.querySelector(".timer b") };
});
var flows = cards.map(function (card) {
  return [].slice.call(card.querySelectorAll("[data-live]")).map(function (row) {
    return {
      box: row.querySelector(".fbox"),
      num: row.querySelector(".fnum"),
      from: parseFloat(row.dataset.live) || 0,
      until: row.dataset.until ? parseFloat(row.dataset.until) : Infinity,
    };
  });
});
var railFillEl = railFill;
var progressEl = document.querySelector(".progress i");
var glowA = document.querySelector(".glow.a");
var glowB = document.querySelector(".glow.b");

/* The circumference of the countdown ring, so the dash can be a fraction. */
var RING = 2 * Math.PI * 42;

/**
 * Make the words fit.
 *
 * Called once, after the fonts have loaded and before the first frame. Khmer
 * sets wider than Latin and a model's idea of a short headline is not always
 * short, so anything that would overflow its box is stepped down until it
 * does not. Doing it here rather than per frame costs nothing in the render
 * and keeps every frame of a beat identical.
 */
window.fitAll = function () {
  // The four pills are not in a card, and in a language whose word for
  // "example" is three times as long as the English one they run off the
  // side of the frame.
  var pillSize = 1;
  var guardRow = 0;
  while (guardRow++ < 24 && phasesEl.scrollWidth > phasesEl.clientWidth + 1) {
    pillSize *= .95;
    phasesEl.style.fontSize = (pillSize * 100).toFixed(1) + "%";
  }

  cards.forEach(function (card) {
    card.style.opacity = "1";
    card.style.display = "flex";
    card.querySelectorAll(".fit").forEach(function (node) {
      var asked = parseFloat(getComputedStyle(node).fontSize) || 30;
      var size = asked, guard = 0;
      var parent = node.parentElement;
      var room = parent ? parent.clientWidth : node.clientWidth;
      while (guard++ < 30 && size > asked * .62 &&
             (node.scrollWidth > room + 1 || node.scrollWidth > node.clientWidth + 1)) {
        size *= .95;
        node.style.fontSize = size.toFixed(2) + "px";
      }
    });
    // Then the card itself: a card taller than the stage is a card with its
    // last line below the caption band.
    var guard = 0;
    while (guard++ < 26 && card.scrollHeight > stage.clientHeight) {
      card.querySelectorAll(".fit, .head, .ask, .opt span, .pt span").forEach(function (node) {
        var now = parseFloat(getComputedStyle(node).fontSize) || 30;
        node.style.fontSize = (now * .96).toFixed(2) + "px";
      });
    }
    card.style.opacity = "0";
  });
};

/* How far in and out a card fades. Short enough to read as a cut with a soft
   edge, long enough that nothing snaps. */
var IN = .40, OUT = .26;

window.renderAt = function (t) {
  var i = 0;
  for (var k = 0; k < BEATS.length; k++) if (t >= BEATS[k].at) i = k;
  var beat = BEATS[i];
  var local = t - beat.at;
  var total = PLAN.seconds || 1;

  // The two lights, drifting. Nothing else moves during a hold, and a frame
  // that is perfectly still for six seconds looks like a freeze rather than
  // a pause.
  var ax = 50 + 26 * Math.sin(t * 0.09), ay = 24 + 16 * Math.cos(t * 0.07);
  var bx = 50 + 30 * Math.cos(t * 0.06 + 1.4), by = 76 + 14 * Math.sin(t * 0.05);
  glowA.style.left = "calc(" + ax + "% - 60vmin)";
  glowA.style.top = "calc(" + ay + "% - 60vmin)";
  glowB.style.left = "calc(" + bx + "% - 60vmin)";
  glowB.style.top = "calc(" + by + "% - 60vmin)";

  // Every card: fading in on its own beat, fading out under the next one.
  for (var c = 0; c < cards.length; c++) {
    var b = BEATS[c];
    var since = t - b.at;
    var after = t - (b.at + b.length);
    var alpha = ease(clamp(since / IN)) * (after <= 0 ? 1 : 1 - clamp(after / OUT));
    var card = cards[c];
    if (alpha <= .004) {
      if (card.style.display !== "none") card.style.display = "none";
      continue;
    }
    card.style.display = "flex";
    card.style.opacity = alpha.toFixed(3);
    // Rising in, lifting away: a sixth of a card's width of travel, which is
    // movement you feel rather than watch.
    var rise = (1 - ease(clamp(since / IN))) * 2.2 - (after > 0 ? clamp(after / OUT) * 1.4 : 0);
    var scale = .988 + .012 * ease(clamp(since / IN)) + (after > 0 ? clamp(after / OUT) * .01 : 0);
    card.style.transform = "translateY(" + rise.toFixed(2) + "vmin) scale(" + scale.toFixed(4) + ")";

    // What is inside it arrives piece by piece.
    var parts = moving[c];
    for (var p = 0; p < parts.length; p++) {
      var part = parts[p];
      var e = ease(clamp((since - part.at) / .42));
      part.node.style.opacity = e.toFixed(3);
      part.node.style.transform = "translateY(" + ((1 - e) * 1.5).toFixed(2) + "vmin)";
    }

    // A flow lights up along itself: the box that has just arrived is the
    // one being talked about, and the ones before it stay lit but settle.
    var flow = flows[c];
    for (var n = 0; n < flow.length; n++) {
      var node = flow[n];
      var lit = ease(clamp((since - node.from) / .45));
      var live = since >= node.from && since < node.until;
      node.num.style.background = lit > .5 ? C.accent : "";
      node.num.style.borderColor = lit > .5 ? C.accent : "";
      node.num.style.color = lit > .5 ? C.onAccent : "";
      node.box.style.borderColor = live
        ? C.accent
        : lit > .5
          ? "rgba(" + hexRgb(C.accent) + ",.28)"
          : "";
      node.box.style.boxShadow = live ? "0 0 2.6vmin rgba(" + hexRgb(C.accent) + ",.18)" : "none";
    }

    // The quiz clock.
    var timer = timers[c];
    if (timer) {
      var left = Math.max(0, b.length - since);
      var run = clamp(since / b.length);
      timer.run.style.strokeDasharray = RING.toFixed(1);
      timer.run.style.strokeDashoffset = (RING * run).toFixed(1);
      timer.count.textContent = String(Math.max(1, Math.ceil(left)));
    }
  }

  // The answer: the right option turns green, the others step back. It
  // resolves over the first third of a second rather than switching, so the
  // eye is led to it instead of having to find it.
  if (beat.kind === "answer") {
    var show = ease(clamp((local - .95) / .5));
    var opts = cards[i].querySelectorAll(".opt");
    for (var o = 0; o < opts.length; o++) {
      var right = opts[o].dataset.right === "1";
      if (right) {
        opts[o].style.borderColor = "rgba(0,0,0,0)";
        opts[o].style.boxShadow = "inset 0 0 0 " + (0.22 + show * .2).toFixed(2) + "vmin " + C.good;
        opts[o].style.background = "rgba(255,255,255," + (.03 + show * .04).toFixed(3) + ")";
        opts[o].querySelector("i").style.background = show > .4 ? C.good : "";
        opts[o].querySelector("i").style.color = show > .4 ? C.onGood : "";
        opts[o].querySelector("i").style.borderColor = show > .4 ? C.good : "";
        opts[o].querySelector(".tick").style.display = show > .4 ? "block" : "none";
        opts[o].querySelector(".tick").style.opacity = show.toFixed(2);
      } else {
        opts[o].style.opacity = (1 - show * .62).toFixed(3);
      }
    }
  }

  // The rail. A step is done once its answer has been given.
  var atStep = beat.step;
  var done = beat.kind === "recap" || beat.kind === "close" ? L.steps.length
           : atStep < 0 ? 0
           : atStep + (beat.kind === "answer" ? ease(clamp(local / (beat.length * .8))) : 0);
  for (var d = 0; d < dots.length; d++) {
    var isDone = d < Math.floor(done + .001);
    var isNow = d === atStep;
    var dot = dots[d];
    dot.firstChild.nodeValue = isDone ? "" : String(d + 1);
    dot.querySelector("svg").style.display = isDone ? "block" : "none";
    if (isNow) {
      // A slow breath on the live step, so the eye knows where it is even
      // when the card is holding still.
      var breath = .5 + .5 * Math.sin(t * 2.1);
      dot.style.background = C.accent;
      dot.style.borderColor = C.accent;
      dot.style.color = C.onAccent;
      dot.style.boxShadow = "0 0 " + (1.4 + breath * 1.3).toFixed(2) + "vmin " + C.accent;
      labels[d].style.color = C.text;
    } else {
      dot.style.background = "";
      dot.style.borderColor = isDone ? C.good : "";
      dot.style.color = "";
      dot.style.boxShadow = "none";
      labels[d].style.color = "";
    }
  }
  railFillEl.style.width = (Math.min(1, done / Math.max(1, L.steps.length - 1)) * 100).toFixed(2) + "%";

  // The four pills: which beat of the step this is, and how far through it.
  var now = KIND_AT[beat.kind];
  for (var f = 0; f < phaseEls.length; f++) {
    var live = f === now;
    var past = now !== undefined && f < now;
    var pill = phaseEls[f];
    pill.node.style.opacity = now === undefined ? ".32" : live ? "1" : past ? ".6" : ".38";
    pill.node.style.borderColor = live ? C.accent : "";
    pill.name.style.color = live ? C.text : "";
    pill.num.style.color = live ? C.accent : "";
    pill.bar.style.width = live ? (clamp(local / beat.length) * 100).toFixed(2) + "%" : "0%";
  }

  progressEl.style.width = (clamp(t / total) * 100).toFixed(3) + "%";
};

window.VIDEO = { w: ${width}, h: ${height}, duration: ${plan.seconds} };
/* The skill-written pages call this hook "seek", and retime.ts speaks that
   contract when it re-samples a finished film on a faster clock. One line,
   and a lesson can be sped up or slowed down like any other explainer. */
window.seek = window.renderAt;
window.renderAt(0);
</script>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
