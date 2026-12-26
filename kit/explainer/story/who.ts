// The people of a 3D cartoon, in the round. `actor(look)` builds one from a list of choices; `act.ts` makes them act.
// Inside, one is about 3 high and faces +z; `root` is already the right size, in metres, standing on y = 0.
import * as THREE from "three";
import { cloth as woven, flesh, shiny } from "./look";
import { add, ball, box, group, lathe, mesh, picture, post, ring, type P } from "./shapes";

/** What somebody looks like. Leave out what they do not have. Colours are like "#1f6fd0". */
export interface Look {
  /** Not a person: that animal's head, ears and tail, standing on two legs. `skin` is its fur, `belly` the lighter part. */
  animal?: string; belly?: string; paws?: string; eyes?: string; markings?: string; marks?: "stripes" | "spots" | "patches" | "none";
  sex?: "man" | "woman"; build?: "adult" | "stout" | "kid"; skin?: string;
  hair?: "short" | "slick" | "curly" | "bald" | "long" | "bun" | "tail" | "topknot" | "plaits"; hairColour?: string;
  /** The shirt, and what is under it. The `top` of a "dress" goes on down as the dress. */
  top?: string; bottom?: string; bottomKind?: "trousers" | "shorts" | "skirt" | "sampot" | "dress"; pattern?: string; /** The skin colour if barefoot. */ shoes?: string;
  jacket?: string; tie?: string; stripes?: string; harness?: string; pack?: string; /** A checked scarf round the neck. */ krama?: string;
  /** On the head. `straw` is the palm-leaf hat, `headcloth` a krama tied round the head. */
  headcloth?: string; straw?: string; hatFlag?: boolean; cap?: string; helmet?: string; crown?: boolean; tophat?: boolean; flower?: string;
  goggles?: string; glasses?: boolean; mask?: string; mustache?: boolean; beard?: boolean; stubble?: boolean;
  earrings?: boolean; necklace?: boolean; patched?: boolean;
}
/** The channel's own man. Never changed. */
export const PU_MAO: Look = {
  sex: "man", build: "adult", skin: "#c9813f", hair: "short", hairColour: "#241326", top: "#1f6fd0", bottom: "#262444", bottomKind: "trousers",
  shoes: "#17304a", straw: "#efdcae", hatFlag: true, krama: "#cf3a22", mustache: true,
};

/* ── colours ── */
/** Cloth, hair, straw and what people hold. */
export const soft = woven;
const shade = (color: string, k: number) => { const c = new THREE.Color(color).convertLinearToSRGB(); return "#" + new THREE.Color(c.r * k, c.g * k, c.b * k).convertSRGBToLinear().getHexString(); };
const light = (color: string) => { const c = new THREE.Color(color).convertLinearToSRGB(); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; };

/* ── the head ── */
const R = 0.5, HEAD_Y = 2.42;
type Way = (x: number, y: number, z: number) => number;
const blend = (a: number, b: number, k: number) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25; };
const egg = (x: number, y: number, z: number, a: number, b: number, c: number) => { const k = Math.hypot(x / a, y / b, z / c); return (k - 1) * Math.min(a, b, c); };
/** How far the skin is from the middle of a person's head, in any direction. Jaw, cheeks, brow, nose and chin melt into each other. */
const skull = (look: Look): Way => {
  const kid = look.build === "kid", woman = look.sex === "woman", stout = look.build === "stout", jaw = kid ? 0.9 : woman ? 0.86 : stout ? 1.2 : 1.04, nose = kid ? 0.68 : woman ? 0.74 : 1.06;
  const at = (x: number, y: number, z: number) => {
    const X = Math.abs(x);
    let d = egg(x, y - 0.1, z + 0.03, 0.415, 0.4, 0.45);
    d = blend(d, egg(x, y + 0.2, z - 0.1, 0.3 * jaw, 0.29, 0.3), 0.16);
    d = blend(d, Math.hypot(x * 0.8, y + 0.41, z - 0.25) - 0.085 * jaw, 0.14);
    d = blend(d, Math.hypot(X - 0.185, y + 0.15, z - 0.27) - (kid ? 0.15 : stout ? 0.15 : 0.125), 0.12);
    if (!kid && !woman) d = blend(d, egg(X - 0.13, y - 0.115, z - 0.375, 0.13, 0.035, 0.05), 0.09);
    d = Math.max(d, -(Math.hypot(X - 0.165, y - 0.015, z - 0.5) - 0.085) * 0.8 - 0.012);
    const t = Math.min(1, Math.max(0, (0.05 - y) / 0.15));
    d = blend(d, Math.hypot(x, y - (0.05 - 0.15 * t), z - (0.4 + 0.075 * t * nose)) - (0.026 + 0.012 * t) * nose, 0.06);
    d = blend(d, Math.hypot(x, y + 0.105, z - 0.485) - 0.056 * nose, 0.045);
    d = blend(d, Math.hypot(X - 0.052 * nose, y + 0.12, z - 0.445) - 0.036 * nose, 0.03);
    return d;
  };
  return (x, y, z) => { let a = 0.2, b = 0.75; for (let i = 0; i < 15; i++) { const m = (a + b) / 2; if (at(x * m, y * m, z * m) > 0) b = m; else a = m; } return (a + b) / 2; };
};
const round: Way = () => R * 0.98;
/** The head being built. An animal's is round. */
let skin3: Way = round, human = false;
const onHead = (u: number, v: number, lift = 0): [number, number, number] => {
  if (human && v < 0) v = v > -0.4 ? v * 1.3 : -0.52 + (v + 0.4) * 0.72;   // a person's mouth is lower on the face than an animal's
  const k = Math.hypot(u, v); if (k > 0.985) { u *= 0.985 / k; v *= 0.985 / k; }
  const z = Math.sqrt(Math.max(0, 1 - u * u - v * v)), q = skin3(u, v, z) + lift; return [u * q, v * q, z * q];
};
/** A line that thins toward its ends. */
const stroke = (pts: P[], r: number, m: THREE.Material, thin = 1) => {
  const n = 40, sides = 10, curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), g = new THREE.TubeGeometry(curve, n, r, sides), a = g.attributes.position;
  for (let i = 0; i <= n; i++) { const c = curve.getPointAt(i / n), k = 1 - thin * Math.pow(Math.abs((i / n) * 2 - 1), 2.4); for (let j = 0; j <= sides; j++) { const q = i * (sides + 1) + j; a.setXYZ(q, c.x + (a.getX(q) - c.x) * k, c.y + (a.getY(q) - c.y) * k, c.z + (a.getZ(q) - c.z) * k); } }
  return mesh(g, m);
};
const arc = (cx: number, cy: number, w: number, h: number, lift = 0.004, n = 9) => Array.from({ length: n }, (_, i) => { const a = (i / (n - 1)) * 2 - 1; return onHead(cx + a * w, cy + h * (1 - a * a), lift); });
/** A flat shape laid on the head. */
const patch = (pts: [number, number][], lift: number, m: THREE.Material) => {
  const mid = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]), pos: number[] = [], idx: number[] = [], rings = 8, n = pts.length;
  for (let r = 0; r <= rings; r++) for (const p of pts) pos.push(...onHead(mid[0] + ((p[0] - mid[0]) * r) / rings, mid[1] + ((p[1] - mid[1]) * r) / rings, lift));
  for (let r = 0; r < rings; r++) for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + ((i + 1) % n); idx.push(a, a + n, b, b, a + n, b + n); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); const o = mesh(g, m); o.castShadow = false; return o;
};
const oval = (cx: number, cy: number, w: number, h: number) => Array.from({ length: 32 }, (_, i): [number, number] => [cx + w * Math.cos((i / 32) * 6.2832), cy + h * Math.sin((i / 32) * 6.2832)]);

/** Part of a shell round the head: everything `inside` says yes to, going down from its top. `from` leaves the crown bare. */
const shell = (inside: (u: number, v: number, z: number) => boolean, m: THREE.Material, from = 0, thick = 0.05, locks = 0, M = 40) => {
  const N = 288, pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2; let end = from;
    for (let k = from; k < Math.PI; k += 0.006) { if (!inside(Math.sin(k) * Math.sin(a), Math.cos(k), Math.sin(k) * Math.cos(a))) break; end = k; }
    for (let j = 0; j <= M; j++) { const w = j / M, k = from + (end - from) * w, n = [Math.sin(k) * Math.sin(a), Math.cos(k), Math.sin(k) * Math.cos(a)];
      // Thick, and rolled in at its edge, so that it sits on the head and is not painted there.
      const under = skin3(n[0], n[1], n[2]), edge = under - 0.012 + (end - from < 0.03 ? 0 : thick + 0.012) * Math.sqrt(Math.max(0, 1 - Math.pow(w, 7))) * (from ? Math.sqrt(Math.max(0, 1 - Math.pow(1 - w, 5))) : 1), lock = locks * Math.sin(k) * (0.4 + 0.6 * w) * (Math.sin(a * 19 + Math.sin(k * 3) * 1.8) + 0.55 * Math.sin(a * 43 + k * 5)), q = thick ? edge + lock : under; pos.push(n[0] * q, n[1] * q, n[2] * q); nor.push(...n); }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const p = i * (M + 1) + j, q = p + M + 1; idx.push(p, p + 1, q, q, p + 1, q + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); g.computeVertexNormals();
  // The seam where it closes has one normal, not two.
  const N3 = g.attributes.normal; for (let j = 0; j <= M; j++) { const q = N * (M + 1) + j, v = new THREE.Vector3(N3.getX(j) + N3.getX(q), N3.getY(j) + N3.getY(q), N3.getZ(j) + N3.getZ(q)).normalize(); N3.setXYZ(j, v.x, v.y, v.z); N3.setXYZ(q, v.x, v.y, v.z); }
  return mesh(g, m);
};
/** Where hair may be: `brow` is how low it comes on the forehead, `part` how wide the face is there, `nape` how low behind. */
const hairline = (brow: number, part: number, nape: number) => (u: number, v: number, z: number) => {
  if (z < 0) return v > nape - z * -0.36;
  return v > brow || Math.abs(u) > part + ((brow - v) / 0.62) * (0.92 - part);
};
const hairOf = (look: Look) => {
  const g = group(), m = soft(look.hairColour ?? "#241a1c"), kind = look.hair ?? "short", woman = look.sex === "woman", hatted = !!(look.straw || look.cap || look.helmet || look.headcloth || look.crown || look.tophat);
  if (kind === "bald") { g.add(shell((u, v, z) => z < 0.02 && v > -0.3, m, 1.3)); return g; }
  g.add(shell(kind === "slick" ? hairline(0.56, 0.42, -0.2) : woman ? hairline(0.44, 0.34, -0.3) : hairline(0.42, 0.2, -0.235), m, 0, hatted ? 0.022 : kind === "slick" ? 0.08 : 0.055, hatted ? 0.003 : 0.009));
  if (kind === "curly") for (let i = 0; i < 64; i++) { const k = 1 - (i / 63) * 1.12, a = i * 2.4, s = Math.sqrt(Math.max(0, 1 - k * k)), z = s * Math.cos(a); if ((z > 0.25 && k < 0.5) || (hatted && k > 0.2)) continue; add(g, ball(0.115, m), s * Math.sin(a) * skin3(s * Math.sin(a), k, z), k * skin3(s * Math.sin(a), k, z), z * skin3(s * Math.sin(a), k, z)); }
  if (kind === "long") {
    // Down the back as one fall of hair, with a thick lock before each shoulder.
    const back = lathe([[0.02, -0.9], [0.27, -0.88], [0.36, -0.8], [0.405, -0.55], [0.42, -0.25], [0.44, 0.0], [0.43, 0.2]], m, 1.45, Math.PI * 2 - 2.9), a = back.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) { const x = a.getX(i), z = a.getZ(i), k = 1 + 0.02 * Math.sin(Math.atan2(x, z) * 21); a.setXYZ(i, x * k, a.getY(i), z * k * 0.98); } back.geometry.computeVertexNormals(); g.add(back);
    for (const s of [-1, 1]) for (const [x, z, w, y] of [[0.425, 0.05, 0.062, -0.72], [0.41, -0.06, 0.075, -0.84]]) g.add(stroke([[s * x, 0.16, z], [s * (x + 0.025), -0.15, z + 0.01], [s * (x + 0.005), -0.48, z + 0.03], [s * (x - 0.05), y, z + 0.05]], w, m, 0.9));
  }
  if (kind === "bun") add(g, ball(0.19, m), 0, 0.3, -0.52);
  if (kind === "topknot") { add(g, ball(0.15, m), 0, 0.62, -0.05); add(g, ring(0.075, 0.03, soft("#c8322c")), 0, 0.51, -0.04).rotation.x = Math.PI / 2; }
  if (kind === "tail") { g.add(stroke([[0, 0.22, -0.48], [0, 0.2, -0.72], [0, -0.1, -0.86], [0, -0.55, -0.74]], 0.125, m, 0.75)); add(g, ball(0.075, soft("#c8322c")), 0, 0.23, -0.54); }
  if (kind === "plaits") for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) add(g, ball(0.1 - i * 0.011, m), s * (0.43 + i * 0.014), -0.16 - i * 0.135, 0.0); add(g, ball(0.05, soft("#e0407a")), s * 0.495, -0.77, 0.0); }
  return g;
};

/* ── hats ── */
let goldMade: THREE.Material | undefined;
const metalGold = () => (goldMade ??= new THREE.MeshStandardMaterial({ color: "#f0b429", metalness: 0.55, roughness: 0.3, side: THREE.DoubleSide }));
const flag = () => picture(600, 384, (c) => {
  c.fillStyle = "#1c0f1e"; c.fillRect(0, 0, 600, 384); c.fillStyle = "#0a35a8"; c.fillRect(16, 16, 568, 352); c.fillStyle = "#e0112b"; c.fillRect(16, 104, 568, 176); c.fillStyle = "#ffffff";
  c.fillRect(180, 244, 240, 18); c.fillRect(200, 226, 200, 20);
  for (const [x, w, top] of [[300, 32, 118], [234, 25, 156], [366, 25, 156]]) { c.beginPath(); c.moveTo(x - w, 230); c.lineTo(x - w * 0.95, top + 46); c.quadraticCurveTo(x - w * 0.6, top + 18, x, top); c.quadraticCurveTo(x + w * 0.6, top + 18, x + w * 0.95, top + 46); c.lineTo(x + w, 230); c.fill(); }
});
const DOME = { w: 0.475, h: 0.44 };
const straw = (color: string, flagged?: boolean) => {
  const g = group(), m = soft(color);
  g.add(lathe([[0, DOME.h], ...Array.from({ length: 24 }, (_, i) => { const a = ((i + 1) / 24) * Math.PI * 0.5; return [Math.sin(a) * DOME.w, Math.cos(a) * DOME.h] as [number, number]; }), [0.5, -0.02], [0.62, -0.05], [0.74, -0.115], [0.755, -0.14], [0.735, -0.15], [0.6, -0.09], [0.47, -0.06]].reverse() as [number, number][], m));
  g.add(lathe([[DOME.w - 0.004, 0.0], [DOME.w + 0.014, 0.0], [DOME.w + 0.006, 0.075], [DOME.w - 0.012, 0.075]], soft("#2a1626"))); add(g, ball(0.035, m), 0, DOME.h + 0.01, 0);
  if (flagged) {
    const f = new THREE.PlaneGeometry(0.36, 0.23, 24, 16), a = f.attributes.position;
    for (let i = 0; i < a.count; i++) { const turn = a.getX(i) / DOME.w, y = 0.215 + a.getY(i), r = DOME.w * Math.sqrt(Math.max(0, 1 - (y / DOME.h) ** 2)) + 0.012; a.setXYZ(i, Math.sin(turn) * r, y, Math.cos(turn) * r); }
    f.computeVertexNormals(); g.add(mesh(f, soft("#ffffff", flag())));
  }
  return g;
};
const checks = (color: string, across: number, down: number) => picture(64 * across, 64 * down, (c) => { for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) { c.fillStyle = (x + y) % 2 ? "#fbf3e6" : color; c.fillRect(x * 64, y * 64, 65, 65); } });
const hatOf = (look: Look) => {
  const g = group();
  if (look.straw) { const h = add(g, straw(look.straw, look.hatFlag), 0, 0.235, -0.02); h.rotation.x = -0.1; }
  else if (look.cap) { const m = soft(look.cap); g.add(shell((_u, v, z) => v > 0.34 - (z < 0 ? 0.12 * -z : 0), m, 0, 0.045)); const b = add(g, mesh(new THREE.CylinderGeometry(0.36, 0.35, 0.05, 40, 1, false, -1.25, 2.5), soft(shade(look.cap, 0.85))), 0, 0.235, 0.3); b.scale.z = 1.25; b.rotation.x = 0.12; add(g, ball(0.04, m), 0, 0.57, 0); }
  else if (look.helmet) { g.add(shell((_u, v, z) => (z > 0.3 ? v > 0.36 : v > -0.36), soft(look.helmet), 0, 0.085)); g.add(shell((_u, v, z) => z > 0.25 && v > 0.31 && v < 0.42, soft("#2c2e35"), 1.14, 0.1)); }
  else if (look.headcloth) { const m = soft("#ffffff", checks(look.headcloth, 24, 4)); const t = add(g, mesh(new THREE.TorusGeometry(0.475, 0.075, 16, 80), m), 0, 0.23, -0.01); t.rotation.x = Math.PI / 2 + 0.12; g.add(shell((_u, v) => v > 0.45, soft(look.headcloth), 0, 0.045)); for (const s of [-1, 1]) { const e = add(g, ball(0.1, soft(look.headcloth)), 0.44, 0.24 + s * 0.09, 0.2); e.scale.set(0.7, 1.4, 0.5); e.rotation.z = -s * 0.7; } }
  else if (look.crown) {
    const m = metalGold(), red = soft("#c8202f"); add(g, lathe([[0.4, 0], [0.455, 0.0], [0.47, 0.03], [0.45, 0.06], [0.45, 0.13], [0.47, 0.16], [0.43, 0.19], [0.36, 0.21]], m), 0, 0.25, -0.02);
    let y = 0.45; for (let i = 0; i < 6; i++) { const w = 0.35 * (1 - i / 7.2), h = 0.085 - i * 0.004; add(g, lathe([[w * 0.8, 0], [w, 0.012], [w * 1.03, h * 0.45], [w * 0.86, h], [0, h]], m), 0, y, -0.02); y += h; }
    add(g, lathe([[0.075, 0], [0.05, 0.09], [0.022, 0.22], [0, 0.32]], m), 0, y, -0.02); add(g, ball(0.045, red), 0, 0.345, 0.445).scale.z = 0.6; for (let i = 0; i < 12; i++) { const t = ((i + 0.5) / 12) * Math.PI * 2; add(g, ball(0.02, i % 2 ? red : m), Math.sin(t) * 0.455, 0.345, Math.cos(t) * 0.455 - 0.02); }
  }
  else if (look.tophat) { const m = soft("#2b2733"); add(g, post(0.36, 0.5, m, 0.34), 0, 0.62, 0); add(g, post(0.56, 0.035, m), 0, 0.37, 0); add(g, post(0.362, 0.09, soft("#c8322c"), 0.35), 0, 0.44, 0); }
  if (look.flower) { const at = onHead(0.72, 0.42, 0.05), f = add(g, group(), ...at); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; add(f, ball(0.055, soft(look.flower)), Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0); } add(f, ball(0.045, soft("#ffd23f")), 0, 0, 0.03); f.rotation.y = 0.8; }
  return g;
};

/* ── animals ── */
interface Kind { fur: string; belly: string; ear: "point" | "round" | "flop" | "long" | "side" | "big" | "none"; nose: "cat" | "dog" | "pig" | "cow" | "beak" | "bill" | "trunk" | "long" | "none"; tail: "thin" | "bush" | "curl" | "tuft" | "fat" | "feather" | "stub" | "none"; horns?: boolean; mane?: string; comb?: boolean }
const BEASTS: Record<string, Kind> = {
  cat: { fur: "#e8953c", belly: "#fbead0", ear: "point", nose: "cat", tail: "thin" }, dog: { fur: "#b9793f", belly: "#f3dfc0", ear: "flop", nose: "dog", tail: "curl" },
  rabbit: { fur: "#efe7df", belly: "#ffffff", ear: "long", nose: "cat", tail: "stub" }, mouse: { fur: "#a9a5ad", belly: "#e9e4e6", ear: "round", nose: "cat", tail: "thin" },
  monkey: { fur: "#7c4f30", belly: "#e8bd8e", ear: "round", nose: "none", tail: "curl" }, pig: { fur: "#f3a9ae", belly: "#f9c9cc", ear: "point", nose: "pig", tail: "curl" },
  cow: { fur: "#d9a566", belly: "#f7e8cf", ear: "side", nose: "cow", tail: "tuft", horns: true }, buffalo: { fur: "#5b5660", belly: "#8d8791", ear: "side", nose: "cow", tail: "tuft", horns: true },
  goat: { fur: "#eee6d6", belly: "#fffaf0", ear: "side", nose: "cow", tail: "stub", horns: true }, horse: { fur: "#96592f", belly: "#c98d5b", ear: "point", nose: "cow", tail: "bush", mane: "#3a2218" },
  tiger: { fur: "#ef8f2b", belly: "#fdf0dc", ear: "round", nose: "cat", tail: "thin" }, lion: { fur: "#e3aa4e", belly: "#f8e2b5", ear: "round", nose: "cat", tail: "tuft", mane: "#a3571f" },
  fox: { fur: "#e2702a", belly: "#fff1e0", ear: "point", nose: "dog", tail: "bush" }, bear: { fur: "#7d5232", belly: "#c79a6a", ear: "round", nose: "dog", tail: "stub" },
  elephant: { fur: "#98a3b3", belly: "#bcc5d1", ear: "big", nose: "trunk", tail: "tuft" }, frog: { fur: "#5fb244", belly: "#dff0a8", ear: "none", nose: "none", tail: "none" },
  lizard: { fur: "#8fae58", belly: "#e6e8b0", ear: "none", nose: "long", tail: "fat" }, crocodile: { fur: "#4f8a4a", belly: "#d5df9c", ear: "none", nose: "long", tail: "fat" },
  chicken: { fur: "#f7f0e2", belly: "#ffffff", ear: "none", nose: "beak", tail: "feather", comb: true }, duck: { fur: "#f6d13c", belly: "#fdea93", ear: "none", nose: "bill", tail: "stub" }, bird: { fur: "#4aa3df", belly: "#e3f3fb", ear: "none", nose: "beak", tail: "feather" },
};
const beastHead = (kind: Kind, look: Look) => {
  const g = group(), fur = look.skin ?? kind.fur, m = soft(fur), pale = soft(look.belly ?? kind.belly), inner = soft("#f0a8a4"), dark = soft("#2b1c20"), horn = soft("#e9dcc0");
  if (kind.nose !== "beak" && kind.nose !== "bill") g.add(patch(oval(0, -0.36, 0.36, 0.3), 0.003, pale));
  if (kind.mane && kind.ear === "round") for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2; add(g, ball(0.17, soft(kind.mane)), Math.sin(a) * 0.52, Math.cos(a) * 0.52, -0.1 - (i % 2) * 0.12); }
  else if (kind.mane) for (let i = 0; i < 8; i++) add(g, ball(0.12, soft(kind.mane)), 0, Math.cos(i * 0.32) * 0.52, 0.16 - Math.sin(i * 0.32) * 0.62);
  for (const s of [-1, 1]) {
    if (kind.ear === "point") { const e = add(g, mesh(new THREE.ConeGeometry(0.17, 0.36, 24), m), s * 0.31, 0.5, 0); e.rotation.z = -s * 0.36; e.scale.z = 0.55; const i = add(g, mesh(new THREE.ConeGeometry(0.1, 0.24, 20), inner), s * 0.305, 0.49, 0.055); i.rotation.z = -s * 0.36; i.scale.z = 0.5; }
    if (kind.ear === "round") { const e = add(g, ball(0.17, m), s * 0.41, 0.36, -0.03); e.scale.z = 0.5; const i = add(g, ball(0.105, inner), s * 0.41, 0.36, 0.045); i.scale.z = 0.35; }
    if (kind.ear === "flop") { const e = add(g, ball(0.17, soft(shade(fur, 0.78))), s * 0.47, 0.12, 0.03); e.scale.set(0.5, 1.45, 0.75); e.rotation.z = s * 0.2; }
    if (kind.ear === "long") { const e = add(g, ball(0.13, m), s * 0.17, 0.74, -0.03); e.scale.set(0.8, 2.6, 0.55); e.rotation.z = -s * 0.12; const i = add(g, ball(0.08, inner), s * 0.17, 0.74, 0.035); i.scale.set(0.75, 2.9, 0.4); i.rotation.z = -s * 0.12; }
    if (kind.ear === "side") { const e = add(g, ball(0.13, m), s * 0.56, 0.13, -0.02); e.scale.set(1.5, 0.75, 0.5); e.rotation.z = -s * 0.2; }
    if (kind.ear === "big") { const e = add(g, ball(0.34, m), s * 0.68, 0.08, -0.12); e.scale.set(0.95, 1.2, 0.22); const i = add(g, ball(0.24, inner), s * 0.69, 0.07, -0.06); i.scale.set(0.9, 1.15, 0.18); }
    if (kind.horns) g.add(stroke([[s * 0.26, 0.4, 0], [s * 0.46, 0.55, 0], [s * 0.52, 0.76, 0.02], [s * 0.42, 0.92, 0.04]], 0.062, horn, 0.5));
    if (kind.nose === "cat" && kind.ear !== "long") for (const v of [-0.27, -0.34]) g.add(stroke([onHead(s * 0.36, v, 0.01), [s * 0.5, v * 0.5 + 0.02, 0.42], [s * 0.66, v * 0.52 + 0.03, 0.36]], 0.007, dark, 0.6));
    if (kind === BEASTS.frog) add(g, ball(0.17, m), s * 0.25, 0.4, 0.2);
  }
  if (kind.nose === "cat") { const n = add(g, ball(0.045, inner), ...onHead(0, -0.17, 0.02)); n.scale.set(1.25, 0.8, 0.8); }
  if (kind.nose === "dog") { const n = add(g, ball(0.17, pale), 0, -0.12, 0.45); n.scale.set(1.1, 0.72, 0.8); const b = add(g, ball(0.062, dark), 0, -0.06, 0.585); b.scale.set(1.25, 0.85, 0.8); }
  if (kind.nose === "pig" || kind.nose === "cow") { const w = kind.nose === "pig" ? 0.14 : 0.2, n = add(g, ball(w, kind.nose === "pig" ? soft(shade(fur, 0.9)) : pale), 0, -0.09, 0.46); n.scale.set(1.15, 0.72, 0.6); for (const s of [-1, 1]) { const h = add(g, ball(0.024, dark), s * w * 0.42, -0.08, 0.455 + w * 0.56); h.scale.set(0.8, 1.2, 0.6); } }
  if (kind.nose === "long") { const n = add(g, ball(0.2, m), 0, -0.1, 0.46); n.scale.set(1.15, 0.55, 1.05); for (const s of [-1, 1]) add(g, ball(0.02, dark), s * 0.07, -0.04, 0.645); }
  if (kind.nose === "trunk") g.add(stroke([[0, -0.02, 0.44], [0, -0.14, 0.66], [0.02, -0.4, 0.74], [0.06, -0.62, 0.7], [0.13, -0.7, 0.8]], 0.095, m, 0.25));
  if (kind.nose === "beak") { const n = add(g, mesh(new THREE.ConeGeometry(0.1, 0.24, 24), soft("#f2a321")), 0, -0.12, 0.56); n.rotation.x = Math.PI / 2 + 0.15; }
  if (kind.nose === "bill") { const n = add(g, ball(0.18, soft("#f08a1c")), 0, -0.12, 0.52); n.scale.set(1.1, 0.34, 1); }
  if (kind.comb) { for (const [i, r] of [[0, 0.1], [1, 0.12], [2, 0.09]]) add(g, ball(r, soft("#dd3327")), 0, 0.53 - Math.abs(i - 1) * 0.03, 0.14 - i * 0.14); for (const s of [-1, 1]) add(g, ball(0.055, soft("#dd3327")), s * 0.07, -0.32, 0.45).scale.y = 1.5; }
  const ink = soft(look.markings ?? shade(fur, 0.45));
  if ((look.marks ?? (kind === BEASTS.tiger ? "stripes" : "none")) === "stripes") for (const u of [-0.16, 0, 0.16]) g.add(stroke([onHead(u, 0.62, 0.01), onHead(u * 0.9, 0.38, 0.012)], 0.026, ink, 0.8));
  if (look.marks === "spots") for (const [u, v] of [[-0.5, 0.35], [0.55, 0.3], [0.1, 0.6], [-0.62, -0.05]]) g.add(patch(oval(u, v, 0.07, 0.06), 0.006, ink));
  if (look.marks === "patches") g.add(patch(oval(0.28, 0.1, 0.24, 0.27), 0.0035, ink));
  return g;
};
const tailOf = (kind: Kind, look: Look) => {
  const g = group(), fur = look.skin ?? kind.fur, m = soft(fur), tip = soft(look.paws ?? look.belly ?? kind.belly);
  if (kind.tail === "thin") g.add(stroke([[0, 1.2, -0.28], [0.1, 1.05, -0.55], [0.22, 1.25, -0.8], [0.2, 1.62, -0.82]], 0.055, m, 0.25));
  if (kind.tail === "curl") g.add(stroke([[0, 1.25, -0.28], [0, 1.4, -0.52], [0.1, 1.62, -0.5], [0.12, 1.55, -0.36]], 0.06, m, 0.4));
  if (kind.tail === "tuft") { g.add(stroke([[0, 1.25, -0.28], [0.05, 1.05, -0.5], [0.08, 0.75, -0.55]], 0.032, m, 0)); add(g, ball(0.075, soft(kind.mane ?? "#33242a")), 0.08, 0.7, -0.55); }
  if (kind.tail === "bush") { const c = soft(kind.mane ?? fur); g.add(stroke([[0, 1.2, -0.25], [0.05, 1.1, -0.6], [0.12, 1.4, -0.86], [0.12, 1.75, -0.84]], 0.16, c, 0.8)); if (!kind.mane) add(g, ball(0.085, tip), 0.12, 1.72, -0.84); }
  if (kind.tail === "fat") g.add(stroke([[0, 1.5, -0.1], [0, 1.05, -0.45], [0, 0.55, -0.75], [0.1, 0.3, -1.15]], 0.17, m, 0.85));
  if (kind.tail === "stub") add(g, ball(0.09, tip), 0, 1.2, -0.34);
  if (kind.tail === "feather") for (const s of [-1, 0, 1]) { const f = add(g, ball(0.15, soft(shade(fur, s ? 0.86 : 1))), s * 0.09, 1.42, -0.46); f.scale.set(0.5, 1.7, 0.7); f.rotation.set(-0.7, 0, -s * 0.3); }
  return g;
};

/* ── limbs and clothes ── */
/** Two edges of a wrapped surface are one line on it, so they share their light. */
const weld = (g: THREE.BufferGeometry, rows: number, across: number) => { g.computeVertexNormals(); const n = g.attributes.normal, v = new THREE.Vector3(); for (let i = 0; i <= rows; i++) { const a = i * (across + 1), b = a + across; v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); } return g; };
/** A limb through `pts`, as thick as `r` says from 0 to 1 along it. `folds` creases the cloth, most where it bends (`at`). */
const limb = (pts: THREE.Vector3[], r: (w: number) => number, folds = 0, at = 0.5) => {
  const n = 44, sides = 20, curve = new THREE.CatmullRomCurve3(pts, false, "centripetal"), g = new THREE.TubeGeometry(curve, n, 1, sides), a = g.attributes.position;
  for (let i = 0; i <= n; i++) {
    const w = i / n, c = curve.getPointAt(w), near = Math.exp(-(((w - at) / 0.13) ** 2)), low = Math.exp(-(((w - 0.93) / 0.09) ** 2));
    for (let j = 0; j <= sides; j++) { const q = i * (sides + 1) + j, b = (j / sides) * Math.PI * 2, k = r(w) * (1 + folds * (near * Math.sin(w * 95 + Math.sin(b) * 1.7) + low * 0.8 * Math.sin(w * 120 + Math.cos(b) * 1.4))); a.setXYZ(q, c.x + (a.getX(q) - c.x) * k, c.y + (a.getY(q) - c.y) * k, c.z + (a.getZ(q) - c.z) * k); }
  }
  return weld(g, n, sides);
};
const mixed = (keys: [number, number][]) => (w: number) => { for (let i = 1; i < keys.length; i++) if (w <= keys[i][0]) { const k = (w - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]); return keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * k * k * (3 - 2 * k); } return keys[keys.length - 1][1]; };

/* ── moving ── */
export type Eyes = "happy" | "open" | "wide" | "shut";
export type Mouth = "smile" | "flat" | "sad" | "small" | "mid" | "grin" | "o";
export type Brows = "none" | "up" | "angry" | "sad";
/** Everything about how somebody stands, in their own measure (3 high). Feet are on their ground, hands move with the body. */
export interface Pose {
  left?: P; right?: P; feet?: [P, P]; /** Toes up with a plus. */ pitch?: [number, number]; /** Knees outward: 0.12 is standing, 3 is cross-legged. */ splay?: number;
  turn?: number; tip?: number; nod?: number; bob?: number; lean?: number; sway?: number; twist?: number; squash?: number;
  eyes?: Eyes; mouth?: Mouth; brows?: Brows; /** 0 to 1: how far the tears have run. */ tears?: number;
}
export type Actor = ReturnType<typeof actor>;
/** Hips, waist, chest, shoulders and the slope to the neck. */
const BODY: [number, number][] = [[0, 1.0], [0.2, 1.0], [0.296, 1.03], [0.306, 1.12], [0.296, 1.26], [0.3, 1.4], [0.322, 1.54], [0.335, 1.66], [0.318, 1.76], [0.25, 1.845], [0.15, 1.9], [0.115, 1.94], [0, 1.945]];
const BODY_STOUT: [number, number][] = [[0, 0.98], [0.2, 0.98], [0.33, 1.03], [0.4, 1.14], [0.42, 1.28], [0.4, 1.44], [0.37, 1.58], [0.345, 1.7], [0.31, 1.78], [0.24, 1.86], [0.15, 1.91], [0.115, 1.945], [0, 1.95]];
const BODY_WOMAN: [number, number][] = [[0, 1.0], [0.2, 1.0], [0.31, 1.04], [0.315, 1.13], [0.268, 1.29], [0.25, 1.4], [0.282, 1.54], [0.296, 1.64], [0.268, 1.75], [0.2, 1.845], [0.12, 1.9], [0.098, 1.94], [0, 1.945]];
const LEG = 0.514;

/** Somebody, from their look. `tall` is their height in metres, hat not counted; 1.7 for a grown-up and 1.15 for a child if unsaid. */
export const actor = (look: Look = PU_MAO, tall = look.build === "kid" ? 1.15 : look.sex === "woman" ? 1.62 : 1.7) => {
  const root = group(), g = add(root, group()), legs = add(g, group()), top = add(g, group()), size = tall / 2.86; g.scale.setScalar(size);
  const beast = look.animal ? BEASTS[look.animal] ?? BEASTS.cat : undefined, kid = look.build === "kid", stout = look.build === "stout", woman = look.sex === "woman";
  const skin = look.skin ?? beast?.fur ?? "#c98a5b", SKIN = beast ? soft(skin) : flesh(skin), LINE = soft(light(skin) < 0.24 ? "#0b0709" : "#20141a"), HAND = beast ? soft(look.paws ?? skin) : flesh(look.paws ?? skin);
  const kindOf = look.bottomKind ?? "trousers", bare = !!beast && !look.top, shirt = look.top ?? (beast ? skin : "#4d8f6a"), bottom = kindOf === "dress" ? shirt : look.bottom ?? (beast ? skin : "#3b3a4e");

  // The body: one round shape, wider for somebody stout.
  const wide = stout ? 1.08 : kid ? 0.84 : woman ? 0.94 : 1.08, DEEP = stout ? 0.86 : kid ? 0.84 : 0.72;
  human = !beast; skin3 = beast ? round : skull(look); const face = skin3;
  const line = new THREE.CatmullRomCurve3((stout ? BODY_STOUT : woman ? BODY_WOMAN : BODY).map(([x, y]) => new THREE.Vector3(x * wide, y, 0))).getPoints(80);
  const bodyR = (y: number) => { for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i]; if (y >= a.y && y <= b.y && b.y > a.y && a.x > 0.05) return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y); } return y < 1.1 ? 0.28 * wide : 0.11 * wide; };
  const bodyZ = (x: number, y: number) => DEEP * Math.sqrt(Math.max(0, bodyR(y) ** 2 - x * x));
  const outline = (k: number, from = 0, to = 9) => line.filter((p) => p.y >= from && p.y <= to).map((p) => [p.x * k, p.y] as [number, number]);
  const striped = look.stripes ? soft("#ffffff", picture(64, 1024, (c) => { for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? look.stripes! : shirt; c.fillRect(0, i * 85.4, 64, 86); } })) : soft(shirt);
  const body = lathe(line.map((p) => [p.x, p.y] as [number, number]), striped); body.scale.z = DEEP; add(top, body);
  {  // Creases where a shirt gathers: at the waist, and from under the arms.
    const a = body.geometry.attributes.position; for (let i = 0; i < a.count; i++) { const x = a.getX(i), y = a.getY(i), z = a.getZ(i), b = Math.atan2(x, z), d = 0.0065 * Math.exp(-(((y - 1.2) / 0.09) ** 2)) * Math.sin(y * 85 + Math.sin(b * 3) * 2.2) + 0.006 * Math.abs(Math.sin(b)) * Math.exp(-(((y - 1.62) / 0.08) ** 2)) * Math.sin(y * 70 + b * 4), q = Math.hypot(x, z) || 1; const k = kindOf === "skirt" || kindOf === "sampot" || kindOf === "dress" ? 1 - 0.14 * Math.min(1, Math.max(0, (1.2 - y) / 0.05)) : 1; a.setXYZ(i, (x + (x / q) * d) * k, y, (z + (z / q) * d) * k); }
    body.geometry.computeVertexNormals(); weld(body.geometry, 56, line.length - 1).userData; }
  /** A band down the front or the back, following the body. */
  const strip = (x: number, y0: number, y1: number, w: number, m: THREE.Material, lift = 0.028, slant = 0, back = false) => {
    const s = new THREE.BoxGeometry(w, y1 - y0, 0.035, 6, 40, 1), a = s.attributes.position;
    for (let i = 0; i < a.count; i++) { const y = (y0 + y1) / 2 + a.getY(i), X = x + a.getX(i) + slant * (y - (y0 + y1) / 2), z = Math.max(bodyZ(X, y), y > 1.8 ? 0.17 : 0) + lift + a.getZ(i); a.setXYZ(i, X, y, back ? -z : z); }
    s.computeVertexNormals(); return mesh(s, m);
  };
  if (bare) { const b = lathe(outline(1.022, 1.06, 1.74), soft(look.belly ?? beast!.belly), -0.8, 1.6); b.scale.z = DEEP; add(top, b); }
  if (look.jacket) { const j = lathe(outline(1.05, 1.06), soft(look.jacket), 0.42, Math.PI * 2 - 0.84); j.scale.z = DEEP; add(top, j); }
  if (!bare && !look.stripes && !look.tie && !woman) for (const y of [1.74, 1.56, 1.38, 1.2]) { const b = mesh(new THREE.SphereGeometry(0.026, 20, 14), soft(shade(shirt, 0.6))); b.scale.z = 0.5; add(top, b, 0, y, bodyZ(0, y) + 0.02); }
  if (look.tie) { const m = soft(look.tie); top.add(strip(0, 1.34, 1.84, 0.1, m, 0.02)); add(top, ball(0.06, m), 0, 1.85, 0.25); }
  if (look.harness) for (const s of [-1, 1]) for (const b of [false, true]) top.add(strip(0, 1.14, 1.84, 0.08, soft(look.harness), 0.02, s * 0.5, b));
  if (look.pack) { const m = soft(look.pack); add(top, box(0.5, 0.62, 0.24, m, 0.1), 0, 1.48, -0.36); add(top, box(0.36, 0.24, 0.1, soft(shade(look.pack, 0.82)), 0.04), 0, 1.38, -0.5); for (const s of [-1, 1]) top.add(strip(s * 0.17, 1.3, 1.84, 0.07, m, 0.014)); }
  if (look.patched) for (const [x, y, c] of [[0.17, 1.28, "#d9a441"], [-0.19, 1.5, "#7a9f5a"]] as [number, number, string][]) top.add(strip(x, y - 0.06, y + 0.06, 0.12, soft(c), 0.0));
  if (look.krama) {
    const bands = soft("#ffffff", checks(look.krama, 24, 1)), neck = add(top, mesh(new THREE.TorusGeometry(0.182, 0.068, 20, 96), bands), 0, 1.925, 0.005); neck.rotation.x = Math.PI / 2 - 0.12; neck.scale.set(1.08, 1, 1.05); { const a = neck.geometry.attributes.position; for (let i = 0; i < a.count; i++) { const b = Math.atan2(a.getY(i), a.getX(i)); a.setZ(i, a.getZ(i) * (1 + 0.16 * Math.sin(b * 7)) + 0.012 * Math.sin(b * 3)); } neck.geometry.computeVertexNormals(); }
    top.add(strip(0.12, 1.32, 1.88, 0.135, soft("#ffffff", picture(64, 1024, (c) => { for (let i = 0; i < 9; i++) { c.fillStyle = i % 2 ? "#fbf3e6" : look.krama!; c.fillRect(0, i * 113.8, 64, 115); } }))));
    for (let i = 0; i < 5; i++) { const x = 0.065 + i * 0.0275; top.add(stroke([[x, 1.33, bodyZ(x, 1.33) + 0.028], [x, 1.3, bodyZ(x, 1.3) + 0.032], [x + 0.003, 1.265, bodyZ(x, 1.265) + 0.034]], 0.011, soft(look.krama), 0)); }
  } else if (!bare && !look.jacket) { const c = add(top, mesh(new THREE.TorusGeometry(0.135 * (woman || kid ? 0.88 : stout ? 1.15 : 1), 0.026, 12, 48), soft(shade(shirt, 0.85))), 0, 1.898, 0); c.rotation.x = Math.PI / 2 - 0.06; }
  if (look.necklace) for (let i = 0; i < 15; i++) { const a = (i / 14 - 0.5) * 2.6; add(top, ball(0.03, soft("#f1bd2f")), Math.sin(a) * (stout ? 0.27 : 0.2), (stout ? 1.86 : 1.85) - Math.cos(a) * 0.09, 0.03 + Math.cos(a) * (stout ? 0.26 : 0.185)); }
  if (beast) { const t = tailOf(beast, look); t.position.z = 0.09; top.add(t); }

  if (!beast) { const n = add(top, post(0.112 * (woman || kid ? 0.84 : stout ? 1.2 : 1), 0.3, SKIN, 0.132 * (woman || kid ? 0.84 : stout ? 1.2 : 1)), 0, 1.98, -0.012); n.rotation.x = 0.08; }
  if (!beast && !look.krama && !look.stripes && !look.tie && !woman && !kid) for (const s of [-1, 1]) { const c = add(top, box(0.15, 0.085, 0.022, soft(shade(shirt, 0.93)), 0.01), s * 0.085, 1.878, 0.135); c.rotation.set(-0.55, s * 0.5, -s * 0.42); }
  if (!bare && !look.stripes && !look.tie && !woman) { top.add(strip(0, 1.05, 1.84, 0.052, soft(shade(shirt, 0.93)), 0.0)); if (!look.jacket && !look.pack) top.add(strip(-0.165, 1.5, 1.62, 0.12, soft(shade(shirt, 0.92)), 0.002), strip(-0.165, 1.6, 1.63, 0.13, soft(shade(shirt, 0.86)), 0.007)); }
  // The head.
  const head = add(top, group(), 0, HEAD_Y, 0); head.scale.setScalar(beast ? 0.94 : kid ? 1.06 : 0.86);
  if (beast) add(head, ball(R * 0.98, SKIN)); else {
    // Blood shows in the cheeks, the nose and the ears.
    const sculpt = shell(() => true, SKIN, 0, 0, 0, 200), a = sculpt.geometry.attributes.position, c: number[] = [], m = (SKIN as THREE.MeshPhysicalMaterial).clone(); m.vertexColors = true; sculpt.material = m;
    for (let i = 0; i < a.count; i++) { const x = Math.abs(a.getX(i)), y = a.getY(i), z = a.getZ(i), k = z < 0.15 ? 0 : Math.min(1, 0.75 * Math.exp(-(((x - 0.2) / 0.1) ** 2) - ((y + 0.14) / 0.09) ** 2) + 0.8 * Math.exp(-((x / 0.07) ** 2) - ((y + 0.11) / 0.06) ** 2)); const e = !look.stubble || z < -0.05 ? 0 : 0.42 * Math.min(1, Math.max(0, (-0.14 - y) / 0.07)) * Math.min(1, Math.max(0, (z + 0.05) / 0.12)); c.push((1 + 0.06 * k) * (1 - e), (1 - 0.17 * k) * (1 - e * 0.95), (1 - 0.2 * k) * (1 - e * 0.85)); }
    sculpt.geometry.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); head.add(sculpt);
  }
  if (beast) head.add(beastHead(beast, look)); else {
    head.add(hairOf(look)); for (const s of [-1, 1]) { const n = add(head, ball(0.013, soft(shade(skin, 0.35))), s * 0.034, -0.158, 0.482); n.scale.set(1.2, 0.6, 1); }
    if (look.hair !== "long") for (const s of [-1, 1]) { const e = add(head, ball(0.1, SKIN), s * 0.425, -0.05, -0.01); e.scale.set(0.42, 1.12, 0.74); e.rotation.y = -s * 0.35; const i = add(head, ball(0.055, flesh(shade(skin, 0.75))), s * 0.452, -0.05, 0.018); i.scale.set(0.32, 1.12, 0.7); }
  }
  const HAIR = soft(look.hairColour ?? "#241a1c");
  if (look.mustache) for (const s of [-1, 1]) head.add(stroke([onHead(-s * 0.015, -0.3, 0.03), onHead(s * 0.1, -0.275, 0.034), onHead(s * 0.22, -0.32, 0.022), onHead(s * 0.32, -0.385, 0.006)], 0.042, HAIR, 0.85));
  if (look.beard) { for (let i = 0; i < 17; i++) { const a = -0.12 - ((Math.PI - 0.24) * i) / 16; add(head, ball(0.105, HAIR), Math.cos(a) * 0.34, Math.sin(a) * 0.4 - 0.05, 0.2 - 0.04 * Math.cos(a * 2)); } }
  if (look.earrings) for (const s of [-1, 1]) add(head, ball(0.04, soft("#f1bd2f")), s * 0.45, -0.18, 0.02);
  head.add(hatOf(look));

  const DARK = soft("#4a0d14"), WHITE = shiny("#fbf8f2"), PINK = shiny("#d9606a"), BLUE = shiny("#7cc8f2"), LIP = beast ? LINE : flesh(shade(skin, 0.62)), PUPIL = shiny("#0d0808"), IRIS = shiny(look.eyes ?? "#6e3d1d"), RING = shiny("#1d0f0a"), LID = beast ? SKIN : flesh(shade(skin, 0.93));
  const set = <K extends string>(names: K[]) => Object.fromEntries(names.map((n) => [n, add(head, group())])) as Record<K, THREE.Group>;
  const eyes = set<Eyes>(["happy", "open", "wide", "shut"]), mouths = set<Mouth>(["smile", "flat", "sad", "small", "mid", "grin", "o"]), brows = set<Brows>(["none", "up", "angry", "sad"]);
  const high = beast === BEASTS.frog ? 0.2 : 0;
  for (const s of [-1, 1]) {
    // A shut eye is a rounded lid with its lashes under it; an open one is a wet ball in the head, with the lid over its top.
    const lid = (into: THREE.Group, up: boolean) => { const l = add(into, ball(0.112, LID), ...onHead(s * 0.32, 0.03, -0.055)); l.scale.set(1.12, 1, 0.92); into.add(stroke(arc(s * (beast ? 0.27 : 0.33), up ? -0.03 : 0.015, 0.118, up ? 0.075 : -0.045, 0.036), 0.0165, LINE, 0.4)); };
    lid(eyes.happy, true); lid(eyes.shut, false);
    const EX = s * (beast ? 0.255 : 0.33), EY = beast ? 0.012 : 0.03;
    const seeing = (into: THREE.Group, r: number, iris: number, open: number) => {
      const at = onHead(EX, EY, 0), n = new THREE.Vector3(...at).normalize(), e = add(into, group(), ...(n.clone().multiplyScalar(Math.hypot(...at) - r * (beast ? 0.42 : 0.62)).toArray() as [number, number, number]));
      e.lookAt(n.x * 0.62 * 9, n.y * 9, 9 * n.z + 3); e.updateMatrix(); add(e, ball(r, WHITE)).scale.set(1, 1.1, 1);
      // Iris and pupil are caps of the same ball, so they curve with it.
      const cap = (a: number, lift: number, m: THREE.Material) => { const c = add(e, mesh(new THREE.SphereGeometry(r + lift, 40, 20, 0, Math.PI * 2, 0, a), m)); c.rotation.x = Math.PI / 2; c.scale.set(1, 1, 1.1); };
      cap(iris * 1.1, 0.0012, RING); cap(iris, 0.0022, IRIS); cap(iris * 0.52, 0.0042, PUPIL); add(e, ball(r * 0.13, new THREE.MeshBasicMaterial({ color: "#ffffff" })), -r * 0.3, r * 0.42, r * 0.9);
      const cover = mesh(new THREE.SphereGeometry(r * 1.1, 40, 24, 0, Math.PI * 2, 0, Math.PI * open), LID); add(e, cover); cover.rotation.set(-0.35, 0, -s * 0.2); cover.scale.set(1.02, 1.1, 1.02);
      const under = mesh(new THREE.SphereGeometry(r * 1.09, 40, 16, 0, Math.PI * 2, Math.PI * 0.74, Math.PI * 0.26), LID); add(e, under); under.rotation.x = -0.12; under.scale.set(1.02, 1.1, 1.02);
      const rim = Math.PI * open, lash = Array.from({ length: 13 }, (_, i) => { const a = -1.25 + (i / 12) * 2.5, q = new THREE.Vector3(Math.sin(rim) * Math.sin(a), Math.cos(rim), Math.sin(rim) * Math.cos(a)).multiplyScalar(r * 1.11); q.y *= 1.1; q.applyEuler(new THREE.Euler(-0.35, 0, -s * 0.2)); return q.toArray() as number[]; });
      add(e, stroke(lash, 0.0105, LINE, 0.55));
    };
    const k = beast ? 1.12 : 1; seeing(eyes.open, beast ? 0.13 : woman || kid ? 0.112 : 0.1, 0.7, 0.36); seeing(eyes.wide, beast ? 0.16 : woman || kid ? 0.128 : 0.116, 0.52, 0.2);
    if (woman) for (const [e, w, y] of [[eyes.open, 0.12, 0.08], [eyes.happy, 0.115, -0.02], [eyes.wide, 0.145, 0.12]] as [THREE.Group, number, number][]) for (const k of [0, 1]) e.add(stroke([onHead(s * ((beast ? 0.25 : 0.33) + w * (0.75 + k * 0.2)), y - k * 0.035, 0.03), onHead(s * ((beast ? 0.25 : 0.33) + w + 0.06), y + 0.055 - k * 0.045, 0.045)], 0.011, LINE, 0.4));
    const brow = (into: THREE.Group, inner: number, outer: number) => into.add(stroke([onHead(s * (beast ? 0.12 : 0.17), inner, 0.012), onHead(s * (beast ? 0.25 : 0.33), (inner + outer) / 2 + 0.026, 0.02), onHead(s * (beast ? 0.4 : 0.5), outer, 0.01)], 0.028, beast ? LINE : HAIR, 0.55));
    brow(brows.none, 0.295, 0.27); brow(brows.up, 0.37, 0.345); brow(brows.angry, 0.205, 0.33); brow(brows.sad, 0.365, 0.235);
  }
  if (high) for (const e of Object.values(eyes)) { e.position.set(0, 0.2, 0.03); }
  /** An open mouth, flat along the top: `w` half its width, `h` its depth. */
  const open = (into: THREE.Object3D, w: number, h: number, teeth: boolean) => {
    const y = -0.375, shape = (gw: number, up: number, down: number) => Array.from({ length: 48 }, (_, i): [number, number] => { if (i < 16) return [-gw + (i / 16) * gw * 2, y + up]; const a = ((i - 16) / 32) * Math.PI; return [gw * Math.cos(a), y + up - (h + up + down) * Math.sin(a)]; });
    into.add(patch(shape(w, 0, 0), 0.004, DARK), patch(oval(0, y - h * 0.76, w * 0.55, h * 0.2), 0.008, PINK));
    into.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(shape(w, 0, 0).filter((_, i) => i % 2 === 0).map(([a, b]) => new THREE.Vector3(...onHead(a, b, 0.008))), true), 96, 0.0135, 10), LIP));
    if (teeth) into.add(patch([[-w * 0.86, y], [w * 0.86, y], [w * 0.78, y - 0.058], [-w * 0.78, y - 0.058]].flatMap(([x, q], i, all) => { const [a, b] = all[(i + 1) % 4]; return Array.from({ length: 8 }, (_, k): [number, number] => [x + ((a - x) * k) / 8, q + ((b - q) * k) / 8]); }), 0.012, WHITE));
  };
  mouths.smile.add(stroke(arc(0, -0.38, 0.14, -0.075, 0.006), 0.018, LIP, 0.4)); mouths.flat.add(stroke(arc(0, -0.42, 0.11, 0.0, 0.006), 0.018, LIP, 0.4)); mouths.sad.add(stroke(arc(0, -0.49, 0.13, 0.08, 0.006), 0.018, LIP, 0.4));
  open(mouths.small, 0.09, 0.07, false); open(mouths.mid, 0.135, 0.15, true); open(mouths.grin, 0.2, 0.235, true);
  mouths.o.add(patch(oval(0, -0.485, 0.066, 0.092), 0.005, DARK), mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(oval(0, -0.485, 0.07, 0.096).map(([a, b]) => new THREE.Vector3(...onHead(a, b, 0.009))), true), 64, 0.016, 10), LIP));
  if (look.goggles) { const m = soft(look.goggles); for (const s of [-1, 1]) { head.add(patch(oval(s * 0.27, 0.02, 0.22, 0.17), 0.03, m)); head.add(patch(oval(s * 0.27 - 0.07, 0.08, 0.05, 0.03), 0.036, WHITE)); } head.add(stroke([onHead(-0.1, 0.03, 0.03), onHead(0.1, 0.03, 0.03)], 0.02, m, 0)); }
  if (look.glasses) { for (const s of [-1, 1]) { const c = oval(s * 0.33, 0.01, 0.2, 0.19); head.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c.map(([u, v]) => new THREE.Vector3(...onHead(u, v, 0.035))), true), 64, 0.013, 8), LINE)); head.add(stroke([onHead(s * 0.53, 0.03, 0.035), [s * 0.44, 0.02, 0.0]], 0.012, LINE, 0)); } head.add(stroke([onHead(-0.13, 0.03, 0.03), onHead(0, 0.05, 0.02), onHead(0.13, 0.03, 0.03)], 0.012, LINE, 0)); }
  if (look.mask) { head.add(patch([[-0.6, -0.14], [-0.3, -0.1], [0, -0.07], [0.3, -0.1], [0.6, -0.14], [0.56, -0.5], [0.3, -0.74], [0, -0.8], [-0.3, -0.74], [-0.56, -0.5]], 0.035, soft(look.mask))); }
  const drops = [-1, 1].flatMap((s) => [0, 1, 2].map((i) => { const d = add(head, ball(0.034, BLUE)); d.scale.set(0.8, 1.35, 0.6); return { s, i, d }; }));

  // Legs, or what is worn over them.
  const over = kindOf === "skirt" || kindOf === "sampot" || kindOf === "dress", low = over || kindOf === "shorts" ? HAND : soft(bottom), shoes = soft(look.shoes ?? look.paws ?? (beast ? shade(skin, 0.85) : "#3a2c2a"));
  const KBEN = kindOf === "shorts" && look.pattern ? soft("#ffffff", picture(512, 512, (c) => { c.fillStyle = bottom; c.fillRect(0, 0, 512, 512); c.fillStyle = look.pattern!; for (let x = 0; x < 4; x++) for (let y = 0; y < 5; y++) { const X = 70 + x * 95, Y = 64 + y * 128 + (x % 2) * 64; c.beginPath(); c.moveTo(X, Y - 26); c.lineTo(X + 20, Y); c.lineTo(X, Y + 26); c.lineTo(X - 20, Y); c.fill(); } c.fillRect(462, 0, 26, 512); })) : null;
  if (KBEN) { const belt = lathe(outline(1.035, 1.02, 1.1), metalGold()); belt.scale.z = DEEP; add(top, belt); }
  const barefoot = (look.shoes ?? "") === skin || (!!beast && !look.shoes), sole = soft(light(look.shoes ?? "#3a2c2a") > 0.6 ? "#d9d4ca" : "#efe9dc");
  /** A foot with a heel, an instep and a toe, flat underneath. */
  const last = (h: number, m: THREE.Material, grow = 1) => { const g = new THREE.SphereGeometry(1, 40, 28), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const z = a.getZ(i), y = Math.max(a.getY(i), -0.42), up = z < 0.1 ? 1 : 1 - 0.42 * Math.min(1, (z - 0.1) / 0.8); a.setXYZ(i, a.getX(i) * (0.088 + 0.018 * Math.min(1, Math.max(0, z + 0.3))) * grow, y * h * (y > 0 ? up : 1), z * 0.185 * grow); } g.computeVertexNormals(); return mesh(g, m); };
  const feet = [-1, 1].map((s) => { const thigh = add(legs, mesh(new THREE.BufferGeometry(), over ? HAND : KBEN ?? soft(bottom))), shin = add(legs, mesh(new THREE.BufferGeometry(), low)), foot = add(legs, group()); add(foot, last(0.115, shoes), 0, -0.048, 0.065); if (barefoot && beast) { /* paws */ } else if (barefoot) for (let i = 0; i < 4; i++) add(foot, ball(0.031 - i * 0.003, shoes), s * (-0.056 + i * 0.037), -0.062, 0.232 - i * 0.013); else add(foot, last(0.05, sole, 1.07), 0, -0.081, 0.065); const knee3 = add(legs, ball(1, kindOf === "trousers" && !bare ? soft(bottom) : HAND)); return { s, thigh, shin, foot, knee3 }; });
  const hips = add(legs, ball(1, over ? HAND : soft(bottom)), 0, 1.08, 0); hips.scale.set(0.285 * wide * (stout ? 1.2 : 1), 0.15, 0.285 * wide * DEEP * (stout ? 1.2 : 1));
  const RINGS = 16, SIDES = 108, HEM = kindOf === "skirt" ? 0.56 : 0.9;
  const cloth = over ? add(legs, mesh(new THREE.BufferGeometry(), kindOf === "sampot" && look.pattern ? soft("#ffffff", picture(1024, 512, (c) => { c.fillStyle = bottom; c.fillRect(0, 0, 1024, 512); c.fillStyle = look.pattern!; for (let y = 0; y < 7; y++) for (let x = 0; x < 20; x++) { const X = x * 51.2 + (y % 2) * 25.6, Y = 40 + y * 62; c.beginPath(); c.moveTo(X, Y - 13); c.lineTo(X + 9, Y); c.lineTo(X, Y + 13); c.lineTo(X - 9, Y); c.fill(); } c.fillRect(0, 476, 1024, 22); })) : soft(bottom))) : null;
  if (cloth) { const uv: number[] = [], idx: number[] = []; for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SIDES; j++) uv.push(j / SIDES, 1 - i / RINGS); for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) { const a = i * (SIDES + 1) + j, b = a + SIDES + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } cloth.geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(uv.length / 2 * 3), 3)); cloth.geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); cloth.geometry.setIndex(idx); cloth.frustumCulled = false; }

  const SLEEVE = soft(bare ? skin : look.jacket ?? shirt);
  const arms = [-1, 1].map((s) => {
    const sleeve = add(top, mesh(new THREE.BufferGeometry(), SLEEVE)), wrist = add(top, mesh(new THREE.BufferGeometry(), HAND)), hand = add(top, group()); hand.userData.hand = true; hand.scale.setScalar(kid ? 1.02 : woman ? 0.94 : 1.1);
    // A palm, a thumb and four fingers, half curled, so that a hand looks right empty and round something.
    const grip = add(hand, group()), palm = add(grip, ball(1, HAND), 0, -0.02, 0); palm.scale.set(0.074, 0.084, 0.044);
    const finger = (pts: P[], w: number) => { grip.add(stroke(pts, w, HAND, 0)); for (const end of [pts[0], pts[pts.length - 1]]) add(grip, ball(w, HAND), end[0], end[1], end[2]); };
    finger([[-s * 0.05, 0.0, 0.012], [-s * 0.092, -0.04, 0.034], [-s * 0.096, -0.09, 0.058]], 0.024);
    [-1.5, -0.5, 0.5, 1.5].forEach((i, n) => { const long = [0.92, 1.05, 1, 0.8][s < 0 ? 3 - n : n]; finger([[i * 0.034, -0.075, 0.004], [i * 0.038, -0.075 - 0.056 * long, 0.014], [i * 0.036, -0.075 - 0.092 * long, 0.046]], 0.0195); });
    return { s, sleeve, wrist, hand, grip };
  });
  const chest = add(top, group());
  const spots = top.children.map((o) => ({ o, y: o.position.y })).filter(({ o }) => !o.userData.hand && !arms.some((a) => a.sleeve === o || a.wrist === o));
  const reach = stout ? 0.1 : 0.03, S = kid ? 0.88 : woman ? 0.82 : stout ? 1.2 : 1;
  const SLEEVE_R = mixed([[0, 0.02], [0.02, 0.07], [0.1, 0.112], [0.3, 0.1], [0.5, 0.084], [0.72, 0.08], [0.93, 0.066], [0.985, 0.068], [1, 0.03]]), WRIST_R = mixed([[0, 0.05], [0.7, 0.05], [1, 0.042]]);
  const THIGH_R = kindOf === "shorts" && look.pattern ? mixed([[0, 0.15], [0.45, 0.176], [0.85, 0.16], [0.97, 0.115], [1, 0.05]]) : kindOf === "shorts" ? mixed([[0, 0.14], [0.5, 0.142], [0.97, 0.146], [1, 0.05]]) : over || bare ? mixed([[0, 0.125], [1, 0.085]]) : mixed([[0, 0.14], [0.5, 0.124], [1, 0.104]]), SHIN_R = kindOf === "shorts" || over || bare ? mixed([[0, 0.082], [0.3, 0.086], [0.8, 0.055], [1, 0.052]]) : mixed([[0, 0.104], [0.5, 0.096], [0.95, 0.094], [0.985, 0.097], [1, 0.04]]);

  const pose = ({ left = [-0.5, 1.12, 0.1], right = [0.5, 1.12, 0.1], feet: at = [[-0.155, 0.1, 0], [0.155, 0.1, 0]], pitch = [0, 0], splay = 0.12, turn = 0, tip = 0, nod = 0, bob = 0, lean = 0, sway = 0, twist = 0, squash = 1, eyes: eye = "open", mouth = "smile", brows: brow = "none", tears = 0 }: Pose = {}) => {
    // They bend about the hips, and are squashed from them too.
    top.position.set(0, 1.1 + bob, 0); top.rotation.set(lean, twist, sway, "YXZ"); top.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash)); for (const { o, y } of spots) o.position.y = y - 1.1;
    head.rotation.set(nod, turn, tip, "YXZ");
    for (const [n, f] of Object.entries(eyes)) f.visible = n === eye && !look.goggles; for (const [n, f] of Object.entries(mouths)) f.visible = n === mouth && !look.mask; for (const [n, f] of Object.entries(brows)) f.visible = n === brow && !look.goggles && !(brow === "none" && (eye === "happy" || eye === "wide" || !!beast)) && !(eye === "wide" && brow === "up");
    drops.forEach(({ s, i, d }) => { const k = (tears * 3 + i / 3) % 1; d.visible = tears > 0 && tears < 1; human = !beast; skin3 = face; const p = onHead(s * 0.34, -0.04 - k * 0.5, 0.02); d.position.set(...p); });
    hips.position.y = 1.08 + bob; const knees: THREE.Vector3[] = [], ankles: THREE.Vector3[] = [];
    feet.forEach(({ s, thigh, shin, foot, knee3 }, i) => {
      const hip = new THREE.Vector3(s * 0.13 * wide, 1.16 + bob, 0), a = new THREE.Vector3(...(at[i] as [number, number, number])), way = a.clone().sub(hip), d = Math.min(way.length(), LEG * 1.998); way.normalize(); a.copy(hip).addScaledVector(way, d);
      const out = Math.sqrt(Math.max(0, LEG * LEG - (d * d) / 4)), knee = hip.clone().lerp(a, 0.5).add(new THREE.Vector3(s * splay, 0, 1).cross(way).cross(way).multiplyScalar(-1).normalize().multiplyScalar(out)), mid = knee.clone();
      thigh.geometry.dispose(); shin.geometry.dispose(); const wear = kindOf === "shorts" || over || bare ? 0 : 0.045;
      // A knee is round, not a corner: each half runs a little past it.
      const top3 = hip.clone().add(new THREE.Vector3(0, 0.04, 0)), bent = 0.5 * (1 - Math.min(1, d / (LEG * 2)));
      thigh.geometry = limb([top3, hip.clone().lerp(mid, 0.55), mid.clone().lerp(hip, 0.12), mid.clone().lerp(a, 0.05 + 0.02 * bent)], (w) => THIGH_R(w) * S, wear, 0.97); shin.geometry = limb([mid.clone().lerp(hip, 0.05), mid.clone().lerp(a, 0.12), mid.clone().lerp(a, 0.55), a], (w) => SHIN_R(w) * S, wear, 0.03);
      knee3.position.copy(mid); knee3.scale.setScalar((kindOf === "trousers" && !bare ? 0.101 : 0.083) * S); foot.position.copy(a); foot.rotation.x = -pitch[i]; knees.push(knee); ankles.push(a);
    });
    if (cloth) {
      // It hangs from the waist round both legs, wherever they are.
      const waist = new THREE.Vector3(0, 1.2 + bob, 0), knee = knees[0].clone().lerp(knees[1], 0.5), ankle = ankles[0].clone().lerp(ankles[1], 0.5);
      // Standing or walking it falls straight; sitting it goes over the knees.
      const seated = Math.min(1, Math.max(0, (knee.y - (waist.y - 0.44)) / 0.2)), deep = [...knees, ...ankles].map((q) => q.z), back = Math.min(...deep), ahead = Math.max(...deep), all = Math.max(0, (ahead - back) / 2 - 0.12) * (1 - seated);
      ankle.z += ((back + ahead) / 2 - ankle.z) * (1 - seated); ankle.y += (Math.min(ankles[0].y, ankles[1].y) - ankle.y) * (1 - seated); knee.lerp(waist.clone().lerp(ankle, 0.5), 1 - seated);
      const a = cloth.geometry.attributes.position as THREE.BufferAttribute, q = new THREE.Vector3(), up = new THREE.Vector3(), front = new THREE.Vector3(), side = new THREE.Vector3(1, 0, 0);
      const spread = (n: THREE.Vector3[]) => [Math.abs(n[0].x - n[1].x) / 2, Math.abs(n[0].z - n[1].z) / 2, Math.abs(n[0].y - n[1].y) / 2], sk = spread(knees), sa = spread(ankles), curve = new THREE.QuadraticBezierCurve3(waist, knee.clone().multiplyScalar(2).sub(waist.clone().add(ankle).multiplyScalar(0.5)), ankle), r0 = bodyR(1.2) + 0.008;
      for (let i = 0; i <= RINGS; i++) {
        const u = (i / RINGS) * HEM, k = Math.min(1, u * 2), m = Math.max(0, u * 2 - 1); curve.getPoint(u, q); curve.getTangent(u, up).negate(); front.crossVectors(side, up).normalize();
        const wx = Math.max(r0 + 0.1 * k, (sk[0] * (1 - m) + sa[0] * m) * k + 0.13) + 0.03 * m, wz = r0 * DEEP + 0.03 * k + (Math.hypot(sk[1], sk[2]) * (1 - m) + sa[1] * 0.9 * m) * k * seated + all * u;
        for (let j = 0; j <= SIDES; j++) { const b = (j / SIDES) * Math.PI * 2, fold = 1 + 0.03 * k * Math.cos(b * 9); a.setXYZ(i * (SIDES + 1) + j, q.x + Math.sin(b) * wx * fold, q.y + front.y * Math.cos(b) * wz * fold, q.z + front.z * Math.cos(b) * wz * fold); }
      }
      a.needsUpdate = true; cloth.geometry.computeVertexNormals();
    }
    arms.forEach(({ s, sleeve, wrist, hand, grip }) => {
      const to = new THREE.Vector3(...((s < 0 ? left : right) as [number, number, number])), from = new THREE.Vector3(s * (stout ? 0.265 : woman ? 0.2 : 0.24) * wide, 1.755, -0.01); if (to.y < 1.6) to.x += s * reach;
      // The head is smaller than the reach was measured for, so hands that go to the face go nearer.
      if (!beast && to.y > 1.95) { to.x *= 0.88; to.z *= 0.88; }
      for (const v of [to, from]) v.y -= 1.1;
      // An upper arm and a forearm, with an elbow that goes down, out and back. They give a little, as in any cartoon.
      const span = to.clone().sub(from), d = span.length(), bone = Math.max(0.37, d / 1.985), way0 = span.clone().normalize(), out = new THREE.Vector3(s * (to.y > 0.75 ? 0.95 : 0.5), -0.75, -0.55), mid = from.clone().lerp(to, 0.5).add(out.addScaledVector(way0, -out.dot(way0)).normalize().multiplyScalar(Math.sqrt(Math.max(0, bone * bone - (d * d) / 4))));
      const stop = to.clone().lerp(mid, 0.17);
      sleeve.position.y = 0; sleeve.geometry.dispose(); sleeve.geometry = limb([from, from.clone().lerp(mid, 0.55), mid.clone().lerp(from, 0.1), mid.clone().lerp(to, 0.1), mid.clone().lerp(to, 0.5), stop], (w) => SLEEVE_R(w) * S, bare ? 0 : 0.05, 0.52); wrist.position.y = 0; wrist.geometry.dispose(); wrist.geometry = limb([stop.clone().lerp(mid, 0.12), stop, to], (w) => WRIST_R(w) * S);
      hand.position.copy(to); hand.rotation.z = s * -0.2;
      // The fingers go on the way the arm was going. What is held stays upright.
      const way = to.clone().sub(mid).normalize().applyQuaternion(hand.quaternion.clone().invert()); grip.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), way);
    });
  };
  // The hat shades the hair, not the face: a face has to be read.
  head.traverse((m) => { const one = m as THREE.Mesh; if (one.isMesh) one.receiveShadow = false; });
  pose(); human = false; skin3 = round;
  return {
    /** Place and turn this. */ root, pose, look, hands: arms.map((a) => a.hand), /** Metres to one of the body's own units. */ size, head, chest,
    /** Put something in a hand, `side` 1 is the right. It is in metres, with nought in the palm, and moves with it. Gives it back. */
    hold<T extends THREE.Object3D>(o: T, side: -1 | 1 = 1, x = 0, y = 0, z = 0.05): T { const h = group(); h.scale.setScalar(1 / size); add(arms[side < 0 ? 0 : 1].hand, h); return add(h, o, x, y, z); },
    /** Put something against the chest, to be carried in both arms. In metres, nought is where the hands are, so give it things that stand on y = 0; one higher than 0.35 hides the mouth. */
    carry<T extends THREE.Object3D>(o: T): T { const h = group(); h.scale.setScalar(1 / size); h.position.set(0, 1.2, 0.64); chest.add(h); return add(h, o); },
  };
};
