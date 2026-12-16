/**
 * A poster: real type, at an exact size, in the colour you asked for.
 *
 * Asking the image model for a poster does not work and cannot be made to
 * work. Given a Khmer heading it draws letter-shaped marks that are not Khmer
 * — Lao-looking, unreadable — because it has seen far more Thai and Lao
 * writing than Khmer, and because it is drawing a picture of text rather than
 * setting it. The one thing it got right was the colour.
 *
 * So nothing here asks it for words. The model draws a background and nothing
 * else, or there is no model at all, and the heading and subtext are set in
 * Kantumruy Pro through libass — the renderer that already puts Khmer on the
 * videos, which shapes it properly: subscript consonants under their base,
 * vowels on the side they belong on. What comes out says exactly what was
 * typed, every time.
 *
 * The type is fitted by measuring, not by guessing: a line is rendered, its
 * ink is measured with ffmpeg's bbox filter, and the size comes down until it
 * fits the space. Khmer has no reliable width per character, so measuring is
 * the only honest way to lay it out.
 */

import { existsSync } from "node:fs";
import { mkdir, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { FONT_DIR, PICTURE_DIR } from "./config.ts";
import { ffmpegInfo } from "./ffmpeg.ts";
import { graphemes, intoWords } from "./captions.ts";
import {
  circle,
  globeGlyph,
  phoneGlyph,
  planeGlyph,
  roundedRect,
  sparkle,
  swoosh,
  wave,
} from "./shapes.ts";

const run = promisify(execFile);

export interface PosterRequest {
  heading: string;
  sub?: string;
  /** #RRGGBB. The heading takes it, and so does the rule under it. */
  colour?: string;
  width: number;
  height: number;
  /**
   * What the background photograph should be. Empty means no photograph at
   * all: a clean coloured field, which costs nothing and takes no time.
   */
  background?: string;
  /** Where the words sit when there is a photograph behind them. */
  place?: "bottom" | "top";

  /**
   * "promo" is the marketing poster: outlined headline, a lozenge, a bordered
   * subtext pill, room for a product shot, a contact row and a wave along the
   * bottom. "plain" is the quiet one — type on a field.
   */
  layout?: "promo" | "plain";
  /** A picture of the thing being sold, laid over the background. */
  hero?: string;
  /** The line above the contacts: "call us about this". */
  call?: string;
  phoneLabel?: string;
  phone?: string;
  telegramLabel?: string;
  telegram?: string;
  website?: string;
}

const INK = "#1F2A26"; // near-black with a little of the green in it
const PAPER = "#F6F8F7";

/**
 * Lay out and render the poster.
 *
 * `backgroundFile` is a picture already drawn by the model, or undefined for
 * a plain coloured field.
 */
export async function compose(
  request: PosterRequest,
  backgroundFile: string | undefined,
  log: (line: string) => void,
): Promise<string> {
  if ((request.layout ?? "promo") === "promo") return promo(request, backgroundFile, log);
  return plain(request, backgroundFile, log);
}

async function plain(
  request: PosterRequest,
  backgroundFile: string | undefined,
  log: (line: string) => void,
): Promise<string> {
  const { width: W, height: H } = exactSize(request);
  const brand = tidyColour(request.colour) ?? "#3E9E7A";
  const heading = request.heading.trim();
  if (!heading) throw new Error("A poster needs a heading.");
  const sub = (request.sub ?? "").trim();
  const onPhoto = !!backgroundFile;

  await mkdir(PICTURE_DIR, { recursive: true });
  const id = randomUUID().replace(/-/g, "").slice(0, 16);
  const file = path.join(PICTURE_DIR, `${id}.png`);

  // ── the text block ──────────────────────────────────────────────────────
  // Measured, not guessed. Khmer glyphs have no dependable width, so the
  // heading is rendered and its ink measured, and the size comes down until
  // it fits the column it has to sit in.
  const column = Math.round(W * 0.84);
  log("Fitting the heading…");

  // On a plain poster the words are the poster, so they take the room they
  // want. Over a photograph they sit on a panel, and a panel that covers the
  // picture defeats having one: the first attempt buried 72% of it. So the
  // type comes down in steps until the panel leaves the photograph visible.
  const ceiling = onPhoto ? H * 0.52 : H;
  let head!: Fitted;
  let subFit: Fitted | null = null;
  let panelH = 0;
  let gap = 0;
  let rule = 0;
  let headBlock = 0;
  let subBlock = 0;
  let pad = 0;

  for (const scale of [1, 0.82, 0.68, 0.56]) {
    head = await fit(heading, {
      font: "Kantumruy Pro",
      bold: true,
      start: Math.round(H * 0.115 * scale),
      least: Math.round(H * 0.030),
      column,
      maxLines: 3,
      W,
      H,
    });
    subFit = sub
      ? await fit(sub, {
          font: "Kantumruy Pro",
          bold: false,
          start: Math.round(head.size * 0.40),
          least: Math.round(H * 0.016),
          column,
          maxLines: 4,
          W,
          H,
        })
      : null;
    gap = Math.round(head.size * 0.42);
    rule = Math.max(3, Math.round(H * 0.005));
    headBlock = head.lines.length * Math.round(head.size * 1.32);
    subBlock = subFit ? subFit.lines.length * Math.round(subFit.size * 1.45) : 0;
    pad = Math.round(H * (onPhoto ? 0.045 : 0.058));
    panelH = pad + headBlock + (subFit ? gap + rule + gap + subBlock : 0) + pad;
    if (panelH <= ceiling) break;
  }
  log(`  heading ${head.size}px over ${head.lines.length} line(s)` +
      (subFit ? `, subtext ${subFit.size}px over ${subFit.lines.length}` : ""));

  // ── where everything sits ───────────────────────────────────────────────
  const top = request.place === "top";
  const panelY = onPhoto ? (top ? 0 : H - panelH) : Math.round((H - panelH) / 2);
  const textTop = panelY + pad;

  // On a photograph the words sit on a panel so they are readable whatever
  // the picture turns out to be; on a plain field the paper is the panel.
  const headColour = brand;
  const subColour = INK;

  const ass = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    "WrapStyle: 2", // no wrapping of ours: the lines are already decided
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour," +
      " Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline," +
      " Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Head,Kantumruy Pro,${head.size},${assColour(headColour)},${assColour(headColour)},` +
      `&H00FFFFFF,&H00000000,1,0,0,0,100,100,0,0,1,0,0,7,0,0,0,0`,
    `Style: Sub,Kantumruy Pro,${subFit?.size ?? 40},${assColour(subColour)},${assColour(subColour)},` +
      `&H00FFFFFF,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,0`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const left = Math.round((W - column) / 2);
  let y = textTop;
  for (const line of head.lines) {
    ass.push(`Dialogue: 0,0:00:00.00,0:00:10.00,Head,,0,0,0,,{\\pos(${left},${y})}${line}`);
    y += Math.round(head.size * 1.32);
  }
  let ruleY = 0;
  if (subFit) {
    y += gap;
    ruleY = y;
    y += rule + gap;
    for (const line of subFit.lines) {
      ass.push(`Dialogue: 0,0:00:00.00,0:00:10.00,Sub,,0,0,0,,{\\pos(${left},${y})}${line}`);
      y += Math.round(subFit.size * 1.45);
    }
  }

  const assFile = path.join(PICTURE_DIR, `${id}.ass`);
  await writeFile(assFile, ass.join("\n"), "utf8");

  // ── the picture under it ────────────────────────────────────────────────
  const filters: string[] = [];
  const inputs: string[] = [];
  if (backgroundFile) {
    inputs.push("-i", backgroundFile);
    // Cover the canvas at the exact size asked for, cropped from the middle,
    // so an odd poster size never letterboxes or squashes the photograph.
    filters.push(
      `scale=${W}:${H}:force_original_aspect_ratio=increase`,
      `crop=${W}:${H}`,
      // The panel, so the words are legible over whatever was drawn.
      `drawbox=x=0:y=${panelY}:w=${W}:h=${panelH}:color=${PAPER}@0.94:t=fill`,
    );
  } else {
    inputs.push("-f", "lavfi", "-i", `color=c=${PAPER}:s=${W}x${H}`);
    // A band of the brand colour across the top, so a plain poster still
    // reads as belonging to something.
    filters.push(`drawbox=x=0:y=0:w=${W}:h=${Math.round(H * 0.018)}:color=${brand}:t=fill`);
  }
  if (subFit) {
    const ruleW = Math.round(column * 0.16);
    filters.push(`drawbox=x=${left}:y=${ruleY}:w=${ruleW}:h=${rule}:color=${brand}:t=fill`);
  }
  filters.push(`ass=filename=${esc(assFile)}:fontsdir=${esc(FONT_DIR)}`);

  const { bin: ff } = await ffmpegInfo();
  await run(ff, ["-y", ...inputs, "-vf", filters.join(","), "-frames:v", "1", file], {
    maxBuffer: 8 << 20,
  });
  await unlink(assFile).catch(() => undefined);
  if (!existsSync(file) || (await stat(file)).size < 2_000) {
    throw new Error("The poster could not be rendered.");
  }
  return file;
}


/* ── the marketing poster ─────────────────────────────────────────────── */

/** Everything on the promo poster is placed as a fraction of its height. */
const L = {
  side: 0.055,
  headTop: 0.055,
  headLine: 0.082,
  pillPadX: 0.035,
  pillPadY: 0.020,
  subTop: 0.030,
  subSize: 0.0305,
  heroTop: 0.015,
  callY: 0.838,
  rowY: 0.880,
  siteY: 0.930,
  waveTop: 0.930,
} as const;

/**
 * The poster people actually print.
 *
 * It is built from the pieces a marketing poster is made of rather than from
 * a rectangle of text: the headline in white with a heavy outline so it holds
 * over any photograph, its second line inside a lozenge of the brand colour,
 * the promise in a bordered pill under it, the product in the middle, and a
 * contact row over a wave along the bottom. All of it — panels, icons, wave
 * and words — is one libass pass, so nothing is composited twice and the
 * Khmer is shaped by the same renderer that puts it on the videos.
 */
async function promo(
  request: PosterRequest,
  backgroundFile: string | undefined,
  log: (line: string) => void,
): Promise<string> {
  const { width: W, height: H } = exactSize(request);
  const brand = tidyColour(request.colour) ?? "#3E9E7A";
  const deep = darken(brand, 0.42);
  const heading = request.heading.trim();
  if (!heading) throw new Error("A poster needs a heading.");
  const sub = (request.sub ?? "").trim();

  await mkdir(PICTURE_DIR, { recursive: true });
  const id = randomUUID().replace(/-/g, "").slice(0, 16);
  const file = path.join(PICTURE_DIR, `${id}.png`);
  const side = Math.round(W * L.side);
  const column = W - side * 2;

  // ── the headline, in two parts ──────────────────────────────────────────
  // The first line is plain and outlined; the second sits in the lozenge.
  // Which words go where is decided by fitting, not by asking.
  log("Fitting the headline…");
  const headFit = await fit(heading, {
    font: "Kantumruy Pro",
    bold: true,
    start: Math.round(H * L.headLine),
    least: Math.round(H * 0.045),
    column: Math.round(column * 0.92),
    maxLines: 2,
    W,
    H,
  });
  const top = headFit.lines[0] ?? heading;
  const inPill = headFit.lines[1] ?? "";
  const hSize = headFit.size;

  const subFit = sub
    ? await fit(sub, {
        font: "Kantumruy Pro",
        bold: true,
        start: Math.round(H * L.subSize),
        least: Math.round(H * 0.019),
        column: Math.round(column * 0.86),
        maxLines: 3,
        W,
        H,
      })
    : null;
  log(`  headline ${hSize}px, ${headFit.lines.length} line(s)` +
      (subFit ? `, subtext ${subFit.size}px over ${subFit.lines.length}` : ""));

  // ── geometry ────────────────────────────────────────────────────────────
  const cx = Math.round(W / 2);
  const lineH = Math.round(hSize * 1.26);
  let y = Math.round(H * L.headTop);
  const topY = y + Math.round(lineH / 2);
  y += lineH;

  const pillTextW = inPill ? await inkWidth(inPill, hSize, true, W, H) : 0;
  const padX = Math.round(H * L.pillPadX);
  const padY = Math.round(H * L.pillPadY);
  const pillH = lineH + padY * 2;
  const pillW = Math.min(column, pillTextW + padX * 2);
  const pillX = Math.round(cx - pillW / 2);
  const pillY = y;
  const pillMidY = pillY + Math.round(pillH / 2);
  if (inPill) y += pillH;

  const subPad = Math.round(H * 0.019);
  const subLineH = subFit ? Math.round(subFit.size * 1.42) : 0;
  const subH = subFit ? subFit.lines.length * subLineH + subPad * 2 : 0;
  const subY = y + Math.round(H * L.subTop);
  const subW = Math.round(column * 0.98);
  const subX = Math.round(cx - subW / 2);
  const border = Math.max(3, Math.round(H * 0.0035));

  const heroTop = (subFit ? subY + subH : y) + Math.round(H * L.heroTop);
  const heroBottom = Math.round(H * L.callY) - Math.round(H * 0.02);

  // ── the drawing and the words, in one subtitle file ────────────────────
  const events: string[] = [];
  const draw = (path_: string, colour: string, layer = 0, alpha = "00") =>
    events.push(
      `Dialogue: ${layer},0:00:00.00,0:00:10.00,Shape,,0,0,0,,` +
        `{\\an7\\pos(0,0)\\c${assColour(colour)}\\1a&H${alpha}&\\bord0\\shad0\\p1}${path_}{\\p0}`,
    );
  const say = (
    text: string,
    style: string,
    x: number,
    yy: number,
    extra = "",
    layer = 5,
  ) =>
    events.push(
      `Dialogue: ${layer},0:00:00.00,0:00:10.00,${style},,0,0,0,,{\\pos(${x},${yy})${extra}}${text}`,
    );

  // The lozenge, then the headline over it.
  if (inPill) {
    draw(roundedRect(pillX, pillY, pillW, pillH, Math.round(pillH * 0.42)), brand, 1);
    draw(
      swoosh(
        Math.round(cx - pillTextW * 0.42),
        pillY + pillH - Math.round(padY * 0.72),
        Math.round(pillTextW * 0.84),
        Math.max(3, Math.round(hSize * 0.055)),
      ),
      "#FFFFFF",
      2,
    );
  }
  draw(
    sparkle(
      Math.min(W - side, pillX + pillW - Math.round(hSize * 0.1)),
      Math.max(0, pillY - Math.round(hSize * 0.75)),
      Math.round(hSize * 0.62),
    ),
    "#FFFFFF",
    2,
  );

  say(top, "Head", cx, topY);
  if (inPill) say(inPill, "HeadPill", cx, pillMidY);

  // The promise, in a white pill with a brand-coloured edge.
  if (subFit) {
    const radius = Math.round(Math.min(subH, subW) * 0.34);
    draw(roundedRect(subX, subY, subW, subH, radius), brand, 1);
    draw(
      roundedRect(subX + border, subY + border, subW - border * 2, subH - border * 2, radius - border),
      "#FFFFFF",
      2,
    );
    const lines = subFit.lines.map((l) => highlightLatin(l, brand, INK)).join("\\N");
    say(lines, "Sub", cx, subY + Math.round(subH / 2), "", 6);
  }

  // The wave, and the contact row standing on it.
  //
  // Over a photograph the footer had dark text on whatever the picture put
  // there — plant leaves and chair legs, in the first attempt, which made the
  // phone number unreadable. It gets a field of its own.
  if (backgroundFile) {
    const footTop = Math.round(H * L.callY - H * 0.042);
    draw(
      roundedRect(
        Math.round(W * 0.03),
        footTop,
        Math.round(W * 0.94),
        Math.round(H * L.waveTop) - footTop + Math.round(H * 0.012),
        Math.round(H * 0.022),
      ),
      "#FFFFFF",
      2,
      "14", // a little of the photograph still shows through
    );
  }
  draw(wave(W, Math.round(H * L.waveTop), H), brand, 3);

  if (request.call?.trim()) {
    say(request.call.trim(), "Call", cx, Math.round(H * L.callY));
  }

  const contacts = [
    request.phone?.trim()
      ? { glyph: phoneGlyph, label: request.phoneLabel?.trim() || "Call us now", value: request.phone.trim() }
      : null,
    request.telegram?.trim()
      ? { glyph: planeGlyph, label: request.telegramLabel?.trim() || "Telegram", value: request.telegram.trim() }
      : null,
  ].filter(Boolean) as { glyph: typeof phoneGlyph; label: string; value: string }[];

  if (contacts.length) {
    const r = Math.round(H * 0.0175);
    const rowY = Math.round(H * L.rowY);
    const slot = W / contacts.length;
    contacts.forEach((c, i) => {
      const centre = slot * i + slot / 2;
      const iconX = Math.round(centre - slot * 0.30);
      draw(circle(iconX, rowY, r), brand, 4);
      draw(c.glyph(iconX, rowY, r), "#FFFFFF", 5);
      const textX = iconX + Math.round(r * 1.75);
      say(c.label, "Label", textX, rowY - Math.round(r * 0.52), "\\an4", 6);
      say(c.value, "Value", textX, rowY + Math.round(r * 0.58), "\\an4", 6);
    });
  }

  if (request.website?.trim()) {
    const r = Math.round(H * 0.0165);
    const siteY = Math.round(H * L.siteY);
    const text = request.website.trim();
    const textW = await inkWidth(text, Math.round(H * 0.0215), false, W, H);
    const whole = r * 2 + Math.round(r * 0.9) + textW;
    const iconX = Math.round(cx - whole / 2 + r);
    draw(circle(iconX, siteY, r), brand, 4);
    for (const piece of globeGlyph(iconX, siteY, r)) draw(piece, "#FFFFFF", 5);
    say(text, "Value", iconX + Math.round(r * 1.75), siteY, "\\an4", 6);
  }

  // ── styles ──────────────────────────────────────────────────────────────
  const bord = Math.max(4, Math.round(hSize * 0.105));
  const style = (
    name: string,
    size: number,
    fill: string,
    outline: string,
    bold: number,
    b: number,
    shadow: number,
    align = 5,
  ) =>
    `Style: ${name},Kantumruy Pro,${size},${assColour(fill)},${assColour(fill)},` +
    `${assColour(outline)},&H80000000,${bold},0,0,0,100,100,0,0,1,${b},${shadow},${align},0,0,0,0`;

  const head = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour," +
      " Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline," +
      " Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // White on a heavy dark-green edge: the one combination that stays
    // readable whether the photograph behind it is a bright window or a
    // dark ceiling.
    style("Head", hSize, "#FFFFFF", deep, 1, bord, Math.round(bord * 0.42)),
    style("HeadPill", hSize, "#FFFFFF", deep, 1, Math.round(bord * 0.45), 0),
    style("Sub", subFit?.size ?? 40, INK, "#FFFFFF", 1, 0, 0),
    style("Call", Math.round(H * 0.030), brand, "#FFFFFF", 1, Math.max(3, Math.round(H * 0.004)), 0),
    style("Label", Math.round(H * 0.0155), INK, "#FFFFFF", 1, 0, 0, 4),
    style("Value", Math.round(H * 0.0215), INK, "#FFFFFF", 1, 0, 0, 4),
    "Style: Shape,Kantumruy Pro,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,0",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const assFile = path.join(PICTURE_DIR, `${id}.ass`);
  await writeFile(assFile, [...head, ...events].join("\n"), "utf8");

  // ── put it together ─────────────────────────────────────────────────────
  const { bin: ff } = await ffmpegInfo();
  const args: string[] = ["-y"];
  const chain: string[] = [];
  if (backgroundFile) {
    args.push("-i", backgroundFile);
    chain.push(
      `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},` +
        // Lifted and softened: a photograph at full strength fights the type.
        `eq=brightness=0.06:saturation=0.92[bg]`,
    );
  } else {
    args.push("-f", "lavfi", "-i", `color=c=${PAPER}:s=${W}x${H}`);
    chain.push(`[0:v]null[bg]`);
  }

  const hero = request.hero?.trim();
  if (hero && existsSync(hero)) {
    const boxH = Math.max(80, heroBottom - heroTop);
    const boxW = Math.round(W * 0.96);
    args.push("-i", hero);
    chain.push(
      `[1:v]scale=${boxW}:${boxH}:force_original_aspect_ratio=decrease[hero]`,
      `[bg][hero]overlay=x=(W-w)/2:y=${heroTop}+(${boxH}-h)/2[plate]`,
    );
  } else {
    chain.push(`[bg]null[plate]`);
  }
  chain.push(`[plate]ass=filename=${esc(assFile)}:fontsdir=${esc(FONT_DIR)}[out]`);

  args.push("-filter_complex", chain.join(";"), "-map", "[out]", "-frames:v", "1", file);
  await run(ff, args, { maxBuffer: 8 << 20 });
  await unlink(assFile).catch(() => undefined);
  if (!existsSync(file) || (await stat(file)).size < 2_000) {
    throw new Error("The poster could not be rendered.");
  }
  return file;
}

/**
 * Latin words inside Khmer, in the brand colour.
 *
 * A product name in the middle of a Khmer sentence is the thing the eye
 * should land on, and it is the one run of text that is unambiguously
 * separable — Khmer and Latin do not share a code block.
 */
function highlightLatin(line: string, brand: string, ink: string): string {
  return line.replace(/[A-Za-z][A-Za-z0-9&.\-]*(?: [A-Za-z][A-Za-z0-9&.\-]*)*/g,
    (run) => `{\\c${assColour(brand)}}${run}{\\c${assColour(ink)}}`);
}

/** The same colour, pushed toward black, for an outline that reads as shadow. */
function darken(hex: string, by: number): string {
  const c = hex.replace("#", "");
  const parts = [0, 2, 4].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - by)));
  return `#${parts.map((n) => n.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/* ── fitting ──────────────────────────────────────────────────────────── */

interface Fitted {
  size: number;
  lines: string[];
}

/**
 * The largest size at which the words fit the column in at most `maxLines`.
 *
 * It calibrates rather than assumes: one render tells it how wide this text
 * actually is per grapheme in this font, which is the number no table can
 * give you for Khmer, and the wrapping and sizing follow from that.
 */
async function fit(
  text: string,
  o: {
    font: string;
    bold: boolean;
    start: number;
    least: number;
    column: number;
    maxLines: number;
    W: number;
    H: number;
  },
): Promise<Fitted> {
  const count = Math.max(1, graphemes(text));
  const probe = 100;
  const width = await inkWidth(text, probe, o.bold, o.W, o.H);
  // Width of one grapheme at font size 1, in this font, for this text.
  const unit = width / count / probe;

  for (let size = o.start; size >= o.least; size = Math.round(size * 0.94)) {
    const perLine = Math.max(1, Math.floor(o.column / (unit * size)));
    let lines = wrap(text, perLine);
    if (lines.length <= o.maxLines) {
      // Even out the lines. Filling each one to the brim leaves a last line
      // with two words on it, or — as the first poster did — a short line
      // above a full one, which reads as a mistake rather than a layout.
      if (lines.length > 1) {
        const even = wrap(text, Math.ceil(count / lines.length) + 1);
        if (even.length === lines.length) lines = even;
      }
      // Trust but verify: the estimate is an average, and one long line can
      // still overrun it, so the widest line is measured before accepting.
      const widest = await inkWidth(
        lines.reduce((a, b) => (graphemes(a) > graphemes(b) ? a : b)),
        size,
        o.bold,
        o.W,
        o.H,
      );
      if (widest <= o.column) return { size, lines };
    }
  }
  return { size: o.least, lines: wrap(text, Math.max(1, Math.floor(o.column / (unit * o.least)))) };
}

/** How wide this text's ink actually is, rendered at this size. */
async function inkWidth(
  text: string,
  size: number,
  bold: boolean,
  W: number,
  H: number,
): Promise<number> {
  const plate = Math.max(W * 3, 4000);
  const ass = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${plate}`,
    `PlayResY: ${H}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour," +
      " Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline," +
      " Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: M,Kantumruy Pro,${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,` +
      `${bold ? 1 : 0},0,0,0,100,100,0,0,1,0,0,7,0,0,0,0`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    `Dialogue: 0,0:00:00.00,0:00:10.00,M,,0,0,0,,{\\pos(10,10)}${text}`,
  ].join("\n");

  const file = path.join(PICTURE_DIR, `.measure-${randomUUID().slice(0, 8)}.ass`);
  await writeFile(file, ass, "utf8");
  const { bin: ff } = await ffmpegInfo();
  try {
    const { stderr } = await run(
      ff,
      [
        "-f", "lavfi", "-i", `color=c=black:s=${plate}x${H}`,
        "-vf", `ass=filename=${esc(file)}:fontsdir=${esc(FONT_DIR)},bbox=min_val=40`,
        "-frames:v", "1", "-f", "null", "-",
      ],
      { maxBuffer: 8 << 20 },
    );
    // bbox reports the ink's box; x1 is where it starts, x2 where it ends.
    const seen = [...stderr.matchAll(/x1:(\d+).*?x2:(\d+)/g)].pop();
    if (!seen) return 1;
    return Number(seen[2]) - Number(seen[1]);
  } finally {
    await unlink(file).catch(() => undefined);
  }
}

/**
 * Break text into lines of at most `perLine` graphemes.
 *
 * Khmer does not put spaces between words, so a long sentence is one
 * unbreakable run to anything that breaks on spaces — which is why the
 * subtext overflowed every naive attempt. Where there are spaces they are
 * used, because breaking there reads better. Where there are none, ICU's
 * Khmer dictionary says where the words end — the same dictionary the
 * captions are cut with — and the break falls between two of them.
 *
 * It used to fall between grapheme clusters instead, which keeps a consonant
 * with its vowel but knows nothing about words, and on a long title that
 * showed: a cover read "…បុរាណដែលស / ង់លើសសរខ្ពស់", with សង់ broken in half
 * across the line. Only a word longer than the whole line is cut inside now,
 * and then still between clusters, because there is nowhere better.
 */
function wrap(text: string, perLine: number): string[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const words = text.split(/(\s+)/).filter((w) => w !== "");
  const lines: string[] = [];
  let line = "";

  const push = () => {
    if (line.trim()) lines.push(line.trim());
    line = "";
  };

  for (const word of words) {
    if (/^\s+$/.test(word)) {
      if (line) line += " ";
      continue;
    }
    if (graphemes(line) + graphemes(word) <= perLine) {
      line += word;
      continue;
    }
    // Too long for what is left of this line.
    if (graphemes(word) <= perLine) {
      push();
      line = word;
      continue;
    }
    // A run longer than a whole line. In Khmer this is the ordinary case, not
    // the odd one: a whole title is one run.
    push();
    let piece = "";
    const cut = (text: string) => {
      for (const { segment } of segmenter.segment(text)) {
        if (graphemes(piece) + 1 > perLine) {
          lines.push(piece);
          piece = "";
        }
        piece += segment;
      }
    };
    for (const part of intoWords(word)) {
      if (graphemes(part) > perLine) {
        // One word wider than the line it has to sit on. Nothing to do but
        // break inside it, between clusters.
        cut(part);
        continue;
      }
      if (piece && graphemes(piece) + graphemes(part) > perLine) {
        lines.push(piece);
        piece = "";
      }
      piece += part;
    }
    line = piece;
  }
  push();
  return lines.filter(Boolean);
}

/** ffmpeg reads a filter graph, where these three characters are syntax. */
function esc(file: string): string {
  return file.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/* ── small things ─────────────────────────────────────────────────────── */

/** ASS wants &HBBGGRR, the opposite way round from #RRGGBB. */
export function assColour(hex: string): string {
  const c = hex.replace("#", "");
  return `&H00${c.slice(4, 6)}${c.slice(2, 4)}${c.slice(0, 2)}`.toUpperCase();
}

export function tidyColour(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const hex = value.trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex.toUpperCase()}` : undefined;
}

/**
 * The size asked for, exactly.
 *
 * 1080x1350 is what a poster is actually wanted at, and neither side is a
 * multiple of 16 — which the model requires. So the model draws at a size it
 * can, and the poster is composed at this one.
 */
export function exactSize(request: { width: number; height: number }): {
  width: number;
  height: number;
} {
  const width = Math.min(4096, Math.max(256, Math.round(request.width) || 1080));
  const height = Math.min(4096, Math.max(256, Math.round(request.height) || 1350));
  return { width, height };
}

/** What the model should draw at: the same shape, in whole 16-pixel blocks. */
export function drawSize(width: number, height: number): { w: number; h: number } {
  const block = (n: number) => Math.max(256, Math.round(n / 16) * 16);
  // Keep the longer side near 1.4 megapixels, where this model is happiest.
  const scale = Math.sqrt(1_400_000 / (width * height));
  return { w: block(width * scale), h: block(height * scale) };
}
