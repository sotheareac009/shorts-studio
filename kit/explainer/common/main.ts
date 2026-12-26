// The page the renderer photographs, one frame at a time. It plays the film in `story.ts` in the look of `look.ts`.
// Nothing here belongs to one story, so nothing here needs changing for one.
import * as THREE from "three";
import { camAt, clamp, ease, END, FPS, spring, TOTAL, type V3 } from "./time";
import { makeLook } from "./look";
import { PAINTED, tr } from "./words";
import type { Film, Sky } from "./film";

const WIDE = 1080, TALL = 1920;
const scale = Number(new URLSearchParams(location.search).get("scale") ?? 1) || 1;
const W = Math.round(WIDE * scale), H = Math.round(TALL * scale);
const gl = document.createElement("canvas"); gl.width = W; gl.height = H;
const out = document.getElementById("out") as HTMLCanvasElement; out.width = W; out.height = H;
const ctx = out.getContext("2d", { alpha: false })!;
const renderer = new THREE.WebGLRenderer({ canvas: gl, preserveDrawingBuffer: true, powerPreference: "high-performance" });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(42, W / H, 0.05, 900);
const look = makeLook(renderer, scene, cam, W, H);
let film: Film;
let under: Sky | undefined;
const setSky = (sky?: Sky) => {
  if (!sky) return;
  scene.background = new THREE.Color(sky.color);
  scene.fog = sky.near === undefined ? null : new THREE.Fog(sky.haze ?? sky.color, sky.near, sky.far ?? sky.near * 5);
};

const sceneAt = (t: number) => { let i = film.scenes.findIndex((s) => t < s.to - 1e-4); if (i < 0) i = film.scenes.length - 1; return i; };
const words = (text: string, x: number, y: number, size: number, fill: string, { line = look.outline, k = 1, alpha = 1, glow = "", align = "center" as CanvasTextAlign, room = WIDE - 110 } = {}) => {
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x * scale, y * scale); ctx.scale(k * scale, k * scale);
  ctx.font = `${size}px K`; ctx.textAlign = align; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  // Never wider than the picture, however long the word.
  const wide = ctx.measureText(text).width, most = room; if (align === "center" && wide > most) ctx.scale(most / wide, most / wide);
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 40 * scale; }
  if (line) { ctx.strokeStyle = look.ink; ctx.lineWidth = size * line; ctx.strokeText(text, 0, 0); }
  ctx.fillStyle = fill; ctx.fillText(text, 0, 0); ctx.restore();
};

const DIVE_OUT = 0.35, DIVE_IN = 0.5;
export const renderFrame = (f: number) => {
  const t = f / FPS, n = sceneAt(t), s = film.scenes[n];
  film.scenes.forEach((one) => (one.root.visible = one.root === s.root));   // two scenes may share a place
  s.pose?.(t);
  const sky = s.sky ?? film.sky; if (sky !== under) setSky((under = sky));
  const c = camAt(s.camera, t), by: V3 = s.follow?.(t) ?? [0, 0, 0];
  cam.position.set(c.from[0] + by[0], c.from[1] + by[1], c.from[2] + by[2]); cam.fov = c.fov; cam.updateProjectionMatrix();
  const to = new THREE.Vector3(c.to[0] + by[0], c.to[1] + by[1], c.to[2] + by[2]); cam.lookAt(to);
  s.root.updateMatrixWorld(true); look.draw(to, t);

  // The "inside" look dives from one scale to the next; the bright one simply cuts.
  const leaving = look.dive && n < film.scenes.length - 1 ? Math.pow(clamp((t - (s.to - DIVE_OUT)) / DIVE_OUT), 2) : 0;
  const coming = look.dive && n > 0 ? Math.pow(1 - clamp((t - s.from) / DIVE_IN), 3) : 0;
  const zoom = 1 + leaving * 0.18 + coming * 0.1, soft = (leaving * 14 + coming * 12) * scale;
  ctx.save(); if (soft > 0.2) ctx.filter = `blur(${soft}px)`;
  ctx.drawImage(gl, (W - W * zoom) / 2, (H - H * zoom) / 2, W * zoom, H * zoom); ctx.restore();
  look.over(ctx, W, H, scale, t, { label: s.label && tr(s.label), number: n + 1, since: t - s.from, coming });

  for (const one of film.tags ?? []) if (t >= one.from && t < one.to) {
    const p = new THREE.Vector3(...one.at(t)).project(cam); if (p.z > 1) continue;
    const k = clamp(Math.max(0, spring(one.from, t, 0.35))) * (1 - ease(one.to - 0.15, one.to, t)), x = ((p.x + 1) / 2) * WIDE, y = ((1 - p.y) / 2) * TALL, dx = one.dx ?? 190;
    // Its words stay in the picture, whichever shape that is.
    const want = one.dy ?? -190, dy = want < 0 ? clamp(y + want, Math.min(y, 120), TALL) - y : clamp(y + want, 0, Math.max(y, TALL - 120)) - y;
    ctx.save(); ctx.globalAlpha = clamp(k); ctx.scale(scale, scale); ctx.lineCap = "round";
    for (const [color, w] of [[look.ink, 13], [look.title, 6]] as [string, number][]) { ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx * k, y + dy * k); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, w * 1.15 + 3, 0, 7); ctx.fill(); }
    ctx.restore();
    ctx.save(); ctx.font = "56px K"; const half = ctx.measureText(tr(one.text)).width / 2 + 40; ctx.restore();
    words(tr(one.text), clamp(x + dx, half, WIDE - half), y + dy + (dy < 0 ? -44 : 48), 56, "#ffffff", { alpha: clamp(k), line: 0.24 });
  }
  // A title as high as the corner label keeps clear of it.
  ctx.save(); ctx.font = "50px K"; const corner = look.dive && s.label ? 2 * (138 + ctx.measureText(tr(s.label)).width + 60) : 110; ctx.restore();
  for (const one of film.titles ?? []) if (t > one.from && t < one.to)
    words(tr(one.text), WIDE / 2, TALL * (one.y ?? 0.24), one.size ?? 150, one.color ?? look.title, { k: Math.max(0.01, spring(one.from, t, 0.45)) * (1 - ease(one.to - 0.12, one.to, t)) + 0.001, glow: look.glow, room: WIDE - (Math.abs(TALL * (one.y ?? 0.24) - 142) < (one.size ?? 150) * 0.6 + 40 ? corner : 110) });
  for (const one of film.counts ?? []) if (t > one.from) {
    const k = ease(one.from, one.to, t), p = ease(one.from, one.from + 0.3, t), y = TALL * (one.y ?? 0.17);
    if (t > END - 1.9) continue;
    words((one.value * k).toLocaleString("en-US", { maximumFractionDigits: one.decimals ?? 0, minimumFractionDigits: one.decimals ?? 0 }) + tr(one.unit ?? ""), WIDE / 2, y, 176, look.number, { alpha: p, glow: look.glow });
    words(tr(one.label), WIDE / 2, y + 128, 54, "#ffffff", { alpha: p, line: Math.max(0.2, look.outline) });
  }
};

declare global { interface Window { WORDS: () => string[]; ready: Promise<void>; TOTAL: number; renderFrame: (f: number) => void; frameJPEG: (f: number, quality?: number) => string } }
window.TOTAL = TOTAL;
/** What there is to translate for another language. */
window.WORDS = () => [...new Set([...film.scenes.map((s) => s.label), ...(film.titles ?? []).map((o) => o.text), ...(film.tags ?? []).map((o) => o.text), ...(film.counts ?? []).flatMap((o) => [o.label, o.unit]), ...PAINTED].filter((w): w is string => !!w && /\p{L}/u.test(w)))];
window.renderFrame = renderFrame;
window.frameJPEG = (f, quality = 0.95) => { renderFrame(f); return out.toDataURL("image/jpeg", quality); };
// The letters first: a sign is painted once, when the story is built.
window.ready = document.fonts.load("80px K", "អង្ករ abc 123").then(async () => {
  const { build } = await import("./story");
  film = build();
  film.scenes.forEach((s) => scene.add(s.root));
  film.scenes.forEach((s) => renderFrame(Math.round(s.from * FPS)));   // every shader ready before the first real frame
});
