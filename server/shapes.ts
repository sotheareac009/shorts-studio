/**
 * Shapes, drawn by the subtitle renderer.
 *
 * A poster is not type on a rectangle: it is lozenges, pills, circles and a
 * wave along the bottom. libass draws vector paths as well as text, in the
 * same pass and the same coordinate space, so the whole poster — panels,
 * icons, wave and words — can be one file rather than a pile of overlays
 * composited by hand. These build the path data for that.
 *
 * ASS drawing commands: `m` move, `l` line, `b` cubic bezier (two control
 * points then the end point). Coordinates are plain pixels in PlayRes space.
 */

/** How far a bezier control point sits from a circle's quadrant corner. */
const K = 0.5523;

export function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, w / 2, h / 2);
  const c = radius * (1 - K);
  const [x2, y2] = [x + w, y + h];
  return [
    `m ${x + radius} ${y}`,
    `l ${x2 - radius} ${y}`,
    `b ${x2 - c} ${y} ${x2} ${y + c} ${x2} ${y + radius}`,
    `l ${x2} ${y2 - radius}`,
    `b ${x2} ${y2 - c} ${x2 - c} ${y2} ${x2 - radius} ${y2}`,
    `l ${x + radius} ${y2}`,
    `b ${x + c} ${y2} ${x} ${y2 - c} ${x} ${y2 - radius}`,
    `l ${x} ${y + radius}`,
    `b ${x} ${y + c} ${x + c} ${y} ${x + radius} ${y}`,
  ].join(" ");
}

export function circle(cx: number, cy: number, r: number): string {
  const k = r * K;
  return [
    `m ${cx - r} ${cy}`,
    `b ${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r}`,
    `b ${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy}`,
    `b ${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r}`,
    `b ${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy}`,
  ].join(" ");
}

/**
 * The band along the bottom, with a crest and a trough rather than a straight
 * edge — the one shape that stops a poster looking like a slide.
 */
export function wave(W: number, top: number, bottom: number): string {
  const rise = (bottom - top) * 0.55;
  return [
    `m 0 ${top + rise}`,
    `b ${W * 0.22} ${top - rise * 0.5} ${W * 0.46} ${top + rise * 1.6} ${W * 0.68} ${top + rise * 0.55}`,
    `b ${W * 0.83} ${top - rise * 0.2} ${W * 0.93} ${top + rise * 0.3} ${W} ${top - rise * 0.1}`,
    `l ${W} ${bottom}`,
    `l 0 ${bottom}`,
  ].join(" ");
}

/** A soft underline that thickens in the middle, drawn under a headline. */
export function swoosh(x: number, y: number, w: number, thick: number): string {
  return [
    `m ${x} ${y}`,
    `b ${x + w * 0.3} ${y - thick * 1.1} ${x + w * 0.7} ${y - thick * 1.1} ${x + w} ${y}`,
    `b ${x + w * 0.7} ${y + thick * 0.4} ${x + w * 0.3} ${y + thick * 0.4} ${x} ${y}`,
  ].join(" ");
}

/** Three short strokes, the mark a headline gets when something is new. */
export function sparkle(x: number, y: number, size: number): string {
  const bar = (dx: number, dy: number, len: number, angle: number) => {
    const t = size * 0.11;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const [px, py] = [x + dx, y + dy];
    return [
      `m ${px} ${py}`,
      `l ${px + c * len} ${py + s * len}`,
      `l ${px + c * len - s * t} ${py + s * len + c * t}`,
      `l ${px - s * t} ${py + c * t}`,
    ].join(" ");
  };
  return [
    bar(0, 0, size * 0.52, -Math.PI / 2.6),
    bar(size * 0.42, size * 0.1, size * 0.5, -Math.PI / 9),
    bar(size * 0.12, size * 0.46, size * 0.42, Math.PI / 5),
  ].join(" ");
}

/* ── the icons in the contact row ─────────────────────────────────────── */

/** A handset, tilted, the way a call button draws one. */
export function phoneGlyph(cx: number, cy: number, r: number): string {
  const s = r / 10;
  const p = (x: number, y: number) => `${(cx + x * s).toFixed(1)} ${(cy + y * s).toFixed(1)}`;
  return [
    `m ${p(-6, -5)}`,
    `b ${p(-6, -7)} ${p(-4, -7.5)} ${p(-3, -6)}`,
    `l ${p(-1.5, -3.5)}`,
    `b ${p(-1, -2.5)} ${p(-1.5, -2)} ${p(-2.5, -1.3)}`,
    `b ${p(-3.5, -0.6)} ${p(-1, 2.8)} ${p(0.2, 2)}`,
    `b ${p(1.2, 1.3)} ${p(2, 1)} ${p(2.8, 1.6)}`,
    `l ${p(5.4, 3.2)}`,
    `b ${p(6.6, 4)} ${p(6.4, 5.6)} ${p(4.6, 6)}`,
    `b ${p(0.5, 7)} ${p(-6, 0.5)} ${p(-6, -5)}`,
  ].join(" ");
}

/** A paper plane. */
export function planeGlyph(cx: number, cy: number, r: number): string {
  const s = r / 10;
  const p = (x: number, y: number) => `${(cx + x * s).toFixed(1)} ${(cy + y * s).toFixed(1)}`;
  return [
    `m ${p(-7, -1)}`,
    `l ${p(7, -6)}`,
    `l ${p(2.2, 7)}`,
    `l ${p(-0.4, 2.2)}`,
    `l ${p(-7, -1)}`,
  ].join(" ");
}

/**
 * A globe: the ring, its equator, and the meridian that makes it a sphere.
 *
 * Returned as separate paths, and every hole is wound the opposite way round
 * from the shape it sits in. libass fills by winding, not by even-odd: an
 * inner contour drawn in the same direction as the outer one adds to it
 * instead of cutting it, which is why the first two attempts came out as a
 * plain white disc.
 */
export function globeGlyph(cx: number, cy: number, r: number): string[] {
  const ring = r * 0.80;
  const thin = Math.max(1.3, r * 0.11);
  return [
    `${ellipse(cx, cy, ring, ring)} ${ellipse(cx, cy, ring - thin, ring - thin, true)}`,
    ellipse(cx, cy, ring - thin * 0.5, thin * 0.5),
    `${ellipse(cx, cy, ring * 0.48, ring)} ${ellipse(cx, cy, ring * 0.48 - thin, ring - thin, true)}`,
  ];
}

/** One ellipse, clockwise — or counter-clockwise, to cut a hole in another. */
function ellipse(cx: number, cy: number, rx: number, ry: number, hole = false): string {
  const kx = rx * K;
  const ky = ry * K;
  const sweep = hole
    ? [
        `b ${cx - rx} ${cy + ky} ${cx - kx} ${cy + ry} ${cx} ${cy + ry}`,
        `b ${cx + kx} ${cy + ry} ${cx + rx} ${cy + ky} ${cx + rx} ${cy}`,
        `b ${cx + rx} ${cy - ky} ${cx + kx} ${cy - ry} ${cx} ${cy - ry}`,
        `b ${cx - kx} ${cy - ry} ${cx - rx} ${cy - ky} ${cx - rx} ${cy}`,
      ]
    : [
        `b ${cx - rx} ${cy - ky} ${cx - kx} ${cy - ry} ${cx} ${cy - ry}`,
        `b ${cx + kx} ${cy - ry} ${cx + rx} ${cy - ky} ${cx + rx} ${cy}`,
        `b ${cx + rx} ${cy + ky} ${cx + kx} ${cy + ry} ${cx} ${cy + ry}`,
        `b ${cx - kx} ${cy + ry} ${cx - rx} ${cy + ky} ${cx - rx} ${cy}`,
      ];
  return [`m ${cx - rx} ${cy}`, ...sweep].join(" ");
}
