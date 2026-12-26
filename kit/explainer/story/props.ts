// Things people in a story use, in metres, each standing on y = 0 unless it says otherwise. More are in parts.ts.
import * as THREE from "three";
import { add, ball, bar, box, disc, group, lathe, many, mesh, picture, place, post, ring, tube } from "./shapes";
import { bright, noInk, printed } from "./look";
import { rng } from "./time";
import { soft } from "./who";

/** A woven basket, 0.6 high, heaped with `full` (a colour), or empty with "". */
export const basket = (full = "#f4efe2") => {
  const g = group(), inner = add(g, group()), weave = picture(1024, 512, (c) => { c.fillStyle = "#d9a13a"; c.fillRect(0, 0, 1024, 512); for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) { c.fillStyle = (x + y) % 2 ? "#e6b655" : "#cb9131"; c.fillRect(x * 32 + 2, y * 32 + 2, 28, 28); } }, [2, 1]);
  inner.add(lathe([[0, 0.02], [0.44, 0.02], [0.52, 0.5], [0.6, 0.98], [0.55, 0.98], [0.5, 0.7]], printed(weave))); for (const [r, y] of [[0.6, 0.98], [0.525, 0.5], [0.455, 0.05]]) add(inner, ring(r, r > 0.55 ? 0.05 : 0.03, "#c4811f"), 0, y, 0).rotation.x = Math.PI / 2;
  if (full) { const heap = mesh(new THREE.SphereGeometry(0.55, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), full); heap.scale.y = 0.26; add(inner, heap, 0, 0.9, 0); const q = rng(9), all = Array.from({ length: 300 }, () => { const a = q() * 6.283, r = Math.sqrt(q()) * 0.5; return place([Math.cos(a) * r, 0.905 + 0.143 * Math.sqrt(1 - (r / 0.55) ** 2), Math.sin(a) * r], [q() * 3, q() * 3, 0], [1, 0.45, 0.45]); }); inner.add(noInk(many(new THREE.SphereGeometry(0.017, 6, 5), all, "#fffdf6"))); }
  inner.scale.setScalar(0.6); return g;
};
/** The bamboo bed (គ្រែ) everybody sits on: 2 x 1.2, its top 0.45 up. Sit or lie on it with `high: 0.45`. */
export const bamboo = () => { const g = group(), slats = picture(512, 64, (c) => { for (let x = 0; x < 16; x++) { c.fillStyle = x % 2 ? "#dcb46a" : "#cfa355"; c.fillRect(x * 32, 0, 30, 64); c.fillStyle = "#8d6a32"; c.fillRect(x * 32 + 30, 0, 2, 64); } }); add(g, box(2, 0.07, 1.2, printed(slats), 0.02), 0, 0.415, 0); for (const x of [-0.9, 0.9]) for (const z of [-0.5, 0.5]) g.add(bar([x, 0, z], [x, 0.4, z], 0.045, "#b98a45")); for (const z of [-0.55, 0.55]) g.add(bar([-1, 0.36, z], [1, 0.36, z], 0.04, "#b98a45")); return g; };
/** A stool, its seat 0.42 up. */
export const stool = (color = "#d8392f") => { const g = group(); add(g, post(0.2, 0.05, color), 0, 0.4, 0); for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; g.add(bar([Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22], [Math.cos(a) * 0.14, 0.39, Math.sin(a) * 0.14], 0.026, color)); } return g; };
/** A table, 0.75 high. */
export const table = (w = 1.4, d = 0.8, color = "#a86f3d") => { const g = group(); add(g, box(w, 0.07, d, color, 0.02), 0, 0.72, 0); for (const x of [-1, 1]) for (const z of [-1, 1]) add(g, box(0.08, 0.7, 0.08, color), x * (w / 2 - 0.09), 0.35, z * (d / 2 - 0.09)); return g; };
/** A black pot over a wood fire. Call `.burn(t)` from pose. */
export const fire = (pot = true) => {
  const g = group(); for (let i = 0; i < 5; i++) { const a = i * 1.257, l = add(g, bar([Math.cos(a) * 0.42, 0.04, Math.sin(a) * 0.42], [Math.cos(a) * 0.05, 0.12, Math.sin(a) * 0.05], 0.045, "#7a4b28")); void l; }
  const flames = Array.from({ length: 6 }, (_, i) => add(g, noInk(mesh(new THREE.ConeGeometry(0.1, 0.34, 12), bright(i % 2 ? "#ffcf3f" : "#ff8a24"))), Math.cos(i * 1.05) * 0.12, 0.2, Math.sin(i * 1.05) * 0.12)); flames.forEach((f) => (f.castShadow = false));
  if (pot) { for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; add(g, box(0.16, 0.34, 0.16, "#8d8a86", 0.05), Math.cos(a) * 0.3, 0.17, Math.sin(a) * 0.3); } add(g, lathe([[0, 0.34], [0.2, 0.35], [0.33, 0.5], [0.33, 0.66], [0.26, 0.76], [0.3, 0.8], [0.25, 0.8]], "#3a3840")); add(g, lathe([[0.27, 0.8], [0.15, 0.87], [0, 0.89]], "#55525c")); add(g, ball(0.04, "#2c2a30"), 0, 0.9, 0); }
  return Object.assign(g, { burn(t: number) { flames.forEach((f, i) => { const k = 0.8 + 0.35 * Math.sin(t * 13 + i * 2.1) + 0.15 * Math.sin(t * 29 + i); f.scale.set(1, k, 1); f.position.y = 0.05 + 0.17 * k; }); } });
};
/** A hoe, 1.3 long, for a hand: nought is where the hand holds it, the blade is away in front. */
export const hoe = () => { const g = group(); g.add(bar([0, 0.25, -0.35], [0, -0.35, 0.75], 0.022, "#a9713a")); add(g, box(0.18, 0.26, 0.025, "#8b929c", 0.01), 0, -0.45, 0.72).rotation.x = -0.5; return g; };
/** A stick for a hand, along +z a little downward. */
export const stick = (long = 0.9, color = "#9a5c26") => { const g = group(); g.add(bar([0, 0.08, -0.12], [0, -long * 0.45, long * 0.85], 0.02, color)); return g; };
export const phone = (color = "#23252c", screen = "#8fd0ff") => { const g = group(); add(g, box(0.09, 0.17, 0.016, color, 0.012)); add(g, box(0.078, 0.145, 0.004, bright(screen)), 0, 0, -0.009); g.rotation.x = -0.5; return g; };
/** A fan of banknotes. */
export const money = (color = "#7fb98a") => { const g = group(); for (let i = -2; i <= 2; i++) { const n = add(g, box(0.09, 0.19, 0.004, i % 2 ? "#d99a8b" : color), i * 0.02, 0.07, i * 0.004); n.rotation.z = -i * 0.22; } return g; };
export const bowl = (full = "#fbf7ea") => { const g = group(); g.add(lathe([[0, 0], [0.06, 0], [0.12, 0.07], [0.125, 0.085], [0.11, 0.08]], "#f4f6f8")); const f = mesh(new THREE.SphereGeometry(0.108, 24, 12, 0, 7, 0, 1.57), full); f.scale.y = 0.45; add(g, f, 0, 0.07, 0); return g; };
/** A hammock between two posts 2.6 apart; its lowest place is 0.45 up. */
export const hammock = (color = "#3f86c9") => { const g = group(); for (const x of [-1.3, 1.3]) g.add(bar([x, 0, 0], [x, 1.7, 0], 0.07, "#80644a")); const n = 24, w = 10, a: number[] = [], idx: number[] = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= w; j++) { const u = i / n, x = -1.25 + 2.5 * u, y = 0.45 + 0.95 * (2 * u - 1) ** 2, z = (j / w - 0.5) * 0.85 * Math.sin(Math.PI * u) ** 0.6; a.push(x, y + z * z * 1.1, z); } for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) { const p = i * (w + 1) + j, q = p + w + 1; idx.push(p, q, p + 1, p + 1, q, q + 1); } const m = new THREE.BufferGeometry(); m.setAttribute("position", new THREE.Float32BufferAttribute(a, 3)); m.setIndex(idx); m.computeVertexNormals(); g.add(mesh(m, soft(color))); return g; };
/** A wooden boat, 3.4 long along x, floating with the water at y = 0. Its floor is 0.05 up. */
export const boat = (color = "#a86a35") => { const g = group(), hull = lathe([[0, -0.3], [0.3, -0.26], [0.5, 0.02], [0.56, 0.3], [0.5, 0.3], [0.44, 0.05], [0, 0.04]], color); hull.scale.set(3, 1, 0.95); const p = hull.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + 0.32 * Math.abs(p.getX(i) / 0.56) ** 3.2); hull.geometry.computeVertexNormals(); g.add(hull); for (const x of [-0.7, 0.6]) add(g, box(0.2, 0.05, 0.9, "#c98d52"), x, 0.24, 0); return g; };

/** Four legs, for what walks about in a yard: "cow", "buffalo", "dog", "pig", "cat", "goat". Faces +x. Call `.step(x)` with how far it has walked, or `.idle(t)`. */
export const beast = (kind: "cow" | "buffalo" | "dog" | "pig" | "cat" | "goat" = "cow", color = { cow: "#d9a566", buffalo: "#5b5660", dog: "#b9793f", pig: "#f3a9ae", cat: "#e8953c", goat: "#eee6d6" }[kind]) => {
  const g = group(), big = kind === "cow" || kind === "buffalo", S = big ? 1 : kind === "pig" ? 0.52 : kind === "goat" ? 0.55 : kind === "dog" ? 0.45 : 0.3, b = add(g, group()), m = soft(color), dark = soft("#2b1c20"), pale = soft(kind === "buffalo" ? "#8d8791" : "#f7e8cf");
  const body = add(b, ball(0.42, m), 0, 0.86, 0); body.scale.set(1.75, kind === "pig" ? 1.1 : 0.95, 0.95);
  const head = add(b, group(), 0.86, 1.16, 0); add(head, ball(0.24, m)).scale.set(1.05, 1, 0.95); g.add(tube([[0.5, 0.95, 0], [0.7, 1.05, 0], [0.86, 1.14, 0]], 0.17, m)); const nose = add(head, ball(0.15, kind === "pig" ? soft("#e88f97") : pale), 0.2, -0.07, 0); nose.scale.set(1.1, 0.85, 1.05);
  for (const s of [-1, 1]) { add(head, ball(0.03, dark), 0.31, -0.03, s * 0.055); add(head, ball(0.036, dark), 0.17, 0.08, s * 0.14); const e = add(head, ball(0.1, m), -0.04, 0.13, s * 0.24); e.scale.set(0.5, 0.6, big ? 1.3 : 0.7); if (big || kind === "goat") head.add(tube(kind === "buffalo" ? [[0, 0.18, s * 0.12], [-0.1, 0.26, s * 0.36], [-0.3, 0.42, s * 0.42]] : [[0, 0.18, s * 0.1], [0, 0.32, s * 0.24], [0.06, 0.46, s * 0.22]], 0.035, "#e9dcc0")); }
  const legs = [[0.42, 1], [0.42, -1], [-0.45, 1], [-0.45, -1]].map(([x, s]) => { const l = add(b, group(), x, 0.7, s * 0.2); add(l, post(0.085, 0.62, m, 0.065), 0, -0.31, 0); add(l, post(0.07, 0.1, dark, 0.08), 0, -0.65, 0); return l; });
  const tail = add(b, group(), -0.7, 1.0, 0); tail.add(tube([[0, 0, 0], [-0.14, -0.1, 0], [-0.17, -0.45, 0]], 0.025, m)); add(tail, ball(0.05, big ? dark : m), -0.17, -0.48, 0); g.scale.setScalar(S);
  return Object.assign(g, { head, tail, step(x: number) { const p = (x / S) * 3.6; legs.forEach((l, i) => (l.rotation.z = Math.sin(p + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.42)); head.rotation.z = Math.sin(p * 2) * 0.05; }, idle(t: number) { legs.forEach((l) => (l.rotation.z = 0)); head.rotation.z = Math.sin(t * 1.1) * 0.08; tail.rotation.x = Math.sin(t * 2.7) * 0.4; } });
};
/** A hen or a cock, 0.4 high, facing +x. `.peck(t)` from pose. */
export const chicken = (color = "#f7f0e2") => {
  const g = group(), m = soft(color), b = add(g, ball(0.13, m), 0, 0.21, 0); b.scale.set(1.25, 1, 0.9); for (const s of [-1, 0, 1]) { const f = add(g, ball(0.06, soft(s ? "#2f5d45" : "#c4532a")), -0.17, 0.3, s * 0.035); f.scale.set(0.6, 1.6, 0.5); f.rotation.z = 0.6; }
  const head = add(g, group(), 0.12, 0.26, 0); add(head, ball(0.055, m), 0.02, 0.09, 0); head.add(tube([[-0.02, -0.02, 0], [0.01, 0.05, 0], [0.02, 0.09, 0]], 0.045, m)); const k = add(head, mesh(new THREE.ConeGeometry(0.018, 0.05, 10), "#f2a321"), 0.088, 0.085, 0); k.rotation.z = -Math.PI / 2; for (const x of [0, 0.03]) add(head, ball(0.022, "#dd3327"), x, 0.15, 0); for (const s of [-1, 1]) { add(head, ball(0.01, "#17181c"), 0.05, 0.1, s * 0.045); g.add(bar([0, 0, s * 0.05], [0, 0.11, s * 0.045], 0.01, "#f2a321")); const w = add(g, ball(0.09, m), -0.02, 0.22, s * 0.1); w.scale.set(1.1, 0.7, 0.35); }
  return Object.assign(g, { peck(t: number) { head.rotation.z = -1.25 * Math.max(0, Math.sin(t * 5) * Math.sin(t * 0.9)); } });
};
/** A coin, 0.12 across. */
export const coin = () => disc(0.06, 0.015, "#f3bf2e");
