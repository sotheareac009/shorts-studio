// Things that are ready to use, in the bright look. One unit is a metre. Each stands on y = 0 with its middle at
// nought and its front towards +x, unless it says otherwise. Build what is missing from `shapes.ts` the same way.
import * as THREE from "three";
import { add, ball, bar, box, disc, group, lathe, many, mesh, picture, place, post, ring, shadeless, slab, tube, write, type Skin } from "./shapes";
import { bright, noInk, paint, printed, clear } from "./look";
import { rng } from "./time";
export * from "./shapes";
export * from "./look";
export * from "./time";

/* ── vehicles ── */
/** A wheel facing the camera, its hub at nought. A bike's has spokes. Turn it with rotation.z = -distance / r. */
export const wheel = (r = 0.42, wide = 0.2, spokes = false) => {
  const g = group();
  add(g, ring(r * 0.8, r * 0.2, "#33353c")).scale.z = wide / (r * 0.4);
  const treads: THREE.Matrix4[] = [];
  for (let i = 0; i < 30; i++) for (const s of [-1, 1]) treads.push(new THREE.Matrix4().makeRotationZ(((i + (s > 0 ? 0.5 : 0)) / 30) * Math.PI * 2).multiply(new THREE.Matrix4().makeTranslation(0, r * 0.99, s * wide * 0.24)));
  g.add(many(new THREE.BoxGeometry(r * 0.13, r * 0.09, wide * 0.42), treads, "#2a2c32"));
  if (spokes) {
    add(g, ring(r * 0.62, r * 0.045, "#d7dce2")); add(g, disc(r * 0.16, wide * 1.05, "#aab1ba"));
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; g.add(bar([0, 0, 0], [Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, 0], r * 0.013, "#c2c8d0")); }
  } else {
    add(g, disc(r * 0.62, wide * 0.55, "#d5dae0")); add(g, disc(r * 0.2, wide * 1.02, "#f0f2f4"));
    for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; add(g, disc(r * 0.075, 0.02, "#4b5058", 16), Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, s * wide * 0.28); add(g, disc(r * 0.034, 0.05, "#8d949d", 6), Math.cos(a + 0.4) * r * 0.27, Math.sin(a + 0.4) * r * 0.27, s * wide * 0.3); }
  }
  return g;
};
/** A step-through motorbike. Nought is the middle of its FRONT wheel, 0.33 above the road; the back one is at x = -1.32. */
export const motorbike = (color = "#d8392f") => {
  const g = group(), RW = -1.32, front = add(g, wheel(0.33, 0.12, true)), back = add(g, wheel(0.33, 0.13, true), RW, 0, 0);
  for (const z of [-0.09, 0.09]) { g.add(bar([0, 0, z], [-0.27, 0.64, z], 0.03, "#c2c8d0")); g.add(bar([RW, 0, z * 1.2], [RW + 0.62, 0.05, z], 0.03, "#5b626c")); g.add(bar([RW, 0.02, z * 1.4], [RW + 0.16, 0.42, z * 1.4], 0.035, "#e3b63a")); }
  g.add(tube([[-0.27, 0.62, 0], [-0.42, 0.24, 0], [-0.75, 0.1, 0], [-1.02, 0.36, 0], [-1.42, 0.46, 0]], 0.05, color));
  const engine = add(g, box(0.4, 0.3, 0.24, "#9aa1ab", 0.05), -0.62, 0.08, 0); for (let i = 0; i < 4; i++) add(g, box(0.3, 0.02, 0.28, "#6d747e"), -0.6, i * 0.06, 0);
  add(g, box(0.3, 0.46, 0.2, color, 0.08), -0.36, 0.38, 0).rotation.z = 0.35; add(g, box(0.52, 0.2, 0.24, color, 0.08), -0.72, 0.42, 0); add(g, box(0.86, 0.13, 0.27, "#2c2e35", 0.06), -1.0, 0.55, 0).rotation.z = -0.03; add(g, box(0.42, 0.18, 0.2, color, 0.06), -1.32, 0.42, 0).rotation.z = -0.18;
  g.add(tube([[-0.38, 0.72, -0.34], [-0.3, 0.78, -0.16], [-0.27, 0.74, 0], [-0.3, 0.78, 0.16], [-0.38, 0.72, 0.34]], 0.022, "#c2c8d0"));
  for (const s of [-1, 1]) { g.add(bar([-0.38, 0.72, s * 0.33], [-0.42, 0.71, s * 0.45], 0.034, "#2c2e35")); g.add(bar([-0.3, 0.78, s * 0.2], [-0.36, 1.0, s * 0.27], 0.012, "#5b626c")); add(g, box(0.03, 0.1, 0.15, "#cfe6f2", 0.012), -0.37, 1.02, s * 0.28); }
  add(g, ball(0.11, "#fff3c4"), -0.12, 0.66, 0); add(g, box(0.18, 0.2, 0.22, color, 0.06), -0.2, 0.67, 0);
  const f = ring(0.37, 0.03, color, 2); f.scale.z = 2.6; f.rotation.z = 0.7; add(g, f); const q = ring(0.38, 0.03, color, 1.9); q.scale.z = 2.8; q.rotation.z = 1.1; add(g, q, RW, 0, 0);
  g.add(tube([[-0.5, -0.02, 0.15], [-0.8, -0.1, 0.19], [-1.55, 0.02, 0.2]], 0.045, "#c9ced5")); add(g, box(0.06, 0.08, 0.13, "#e2483d", 0.02), -1.56, 0.4, 0); g.add(bar([RW + 0.1, 0.42, 0], [RW - 0.3, 0.5, 0], 0.04, "#5b626c"));
  return Object.assign(g, { front, back, engine, RW, roll: (x: number) => { front.rotation.z = back.rotation.z = -x / 0.33; } });
};
const planks = () => picture(1024, 512, (g, r) => { for (let i = 0; i < 6; i++) { g.fillStyle = ["#d99a55", "#cf8d48", "#e0a45f"][i % 3]; g.fillRect(0, i * 85.4, 1024, 86); g.strokeStyle = "#a9692f"; g.lineWidth = 2; for (let k = 0; k < 5; k++) { const y = i * 85.4 + 10 + r() * 66; g.beginPath(); g.moveTo(r() * 500, y); g.bezierCurveTo(300, y + 6, 600, y - 6, 500 + r() * 520, y); g.stroke(); } g.fillStyle = "#3a2413"; g.fillRect(0, i * 85.4 - 2, 1024, 5); } });
/**
 * A remork (រ៉ឺម៉ក): a flat cargo trailer for a motorbike. Nought is on the road under its axle.
 * `tilt` turns about the axle (rotation.z > 0 lifts the front); load goes in `bed`, whose floor is at y = DECK in it.
 * The ball that a motorbike hooks on to is at HITCH along x. Parts can be hidden to build it up piece by piece.
 */
export const remork = (color = "#3f6db3") => {
  const g = group(), AXLE = 0.42, BED = 0.78, DECK = BED - AXLE + 0.05, HITCH = 2.75, h = BED - AXLE, edge = "#c58443";
  const tilt = add(g, group(), 0, AXLE, 0), bed = add(tilt, group());
  const deck = add(bed, new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.1, 1.7), [paint(edge), paint(edge), printed(planks()), paint(edge), paint(edge), paint(edge)]), 0, h, 0);
  const frame = add(bed, group()), rails = add(bed, group()), tongue = add(bed, group()), axle = add(tilt, group());
  for (const z of [-0.55, 0.55]) add(frame, box(3.5, 0.12, 0.09, color), 0, h - 0.11, z); for (const x of [-1.5, -0.5, 0.5, 1.5]) add(frame, box(0.08, 0.08, 1.2, color), x, h - 0.12, 0);
  for (const z of [-0.82, 0.82]) { for (const x of [-1.75, -0.6, 0.6, 1.75]) rails.add(bar([x, h, z], [x, h + 0.34, z], 0.028, color)); rails.add(bar([-1.75, h + 0.34, z], [1.75, h + 0.34, z], 0.032, "#4c7dc6")); }
  for (const s of [-1, 1]) add(rails, box(0.05, 0.1, 0.16, "#e2483d"), -1.87, h, s * 0.6);
  for (const z of [-0.5, 0.5]) tongue.add(bar([1.6, h - 0.11, z], [HITCH - 0.12, h + 0.02, 0], 0.045, color)); add(tongue, ball(0.095, "#aab1ba"), HITCH, h + 0.03, 0);
  axle.add(bar([0, 0, -1], [0, 0, 1], 0.05, "#8d949d")); for (const z of [-0.5, 0.5]) add(axle, box(0.8, 0.05, 0.09, "#6b727c"), 0, 0.12, z);
  const wheels = [-1, 1].map((s) => add(axle, wheel(0.42, 0.2), 0, 0, s * 1.02)); for (const s of [-1, 1]) { const f = ring(0.51, 0.03, "#4c7dc6", Math.PI); f.scale.z = 4; add(axle, f, 0, 0.02, s * 1.02); }
  return Object.assign(g, { tilt, bed, deck, frame, rails, tongue, axle, wheels, AXLE, BED, DECK, HITCH, roll: (x: number) => wheels.forEach((w) => (w.rotation.z = -x / 0.42)) });
};
/**
 * A small cargo truck. Nought is on the road half way between its axles (x = -1.5 and 1.5). `bed` holds the load, its
 * floor at y = 0 in it; `body` is everything above the wheels, to lean or bounce. Bed floor 1.0 above the road.
 */
export const truck = (color = "#e8a02c") => {
  const g = group(), body = add(g, group()), cab = add(body, group(), 1.75, 0, 0), bed = add(body, group(), -0.85, 1.0, 0);
  add(body, box(5, 0.16, 1.1, "#4b5058"), 0, 0.74, 0);
  cab.add(slab([[-0.72, 0.72], [0.86, 0.72], [0.9, 1.35], [0.74, 1.5], [0.42, 2.28], [-0.72, 2.32]], 1.75, color, { bevel: 0.06 }));
  for (const s of [-1, 1]) { add(cab, slab([[-0.45, 1.5], [0.52, 1.5], [0.26, 2.12], [-0.45, 2.12]], 0.03, "#bfe3f2", { bevel: 0.01 }), 0, 0, s * 0.95); add(cab, box(0.16, 0.05, 0.04, "#33353c", 0.02), -0.3, 1.34, s * 0.96); add(cab, disc(0.15, 0.05, "#fff3c4"), 0.95, 1.02, s * 0.62).rotation.set(0, 0, Math.PI / 2); add(cab, box(0.05, 0.3, 0.18, "#33353c", 0.02), 0.56, 1.72, s * 1.14); }
  { const glass = box(0.04, 0.78, 1.5, "#bfe3f2", 0.02); add(cab, glass, 0.68, 1.88, 0).rotation.z = 0.39; } add(cab, box(0.08, 0.26, 0.9, "#33353c", 0.03), 0.95, 1.02, 0); add(cab, box(0.16, 0.2, 1.9, "#d5dae0", 0.05), 0.98, 0.72, 0);
  add(bed, box(3.4, 0.12, 1.9, printed(planks())), 0, -0.06, 0); const sides = add(bed, group());
  for (const s of [-1, 1]) add(sides, box(3.4, 0.5, 0.07, color, 0.02), 0, 0.27, s * 0.95); for (const x of [-1.7, 1.7]) add(sides, box(0.07, x > 0 ? 0.9 : 0.5, 1.95, color, 0.02), x, x > 0 ? 0.46 : 0.27, 0);
  const wheels = [-1.5, 1.5].flatMap((x) => [-0.86, 0.86].map((z) => add(g, wheel(0.46, 0.28), x, 0.46, z)));
  return Object.assign(g, { body, cab, bed, sides, wheels, roll: (x: number) => wheels.forEach((w) => (w.rotation.z = -x / 0.46)) });
};

/* ── loads ── */
const sackShape = (() => { const g = box(0.86, 0.26, 0.56, "#ffffff", 0.12).geometry, p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 0.43, z = p.getZ(i) / 0.28; p.setY(i, p.getY(i) * (1.18 - 0.42 * Math.max(x * x, z * z))); } g.computeVertexNormals(); return g; })();
/** A full sack lying flat, 0.86 x 0.26 x 0.56, its middle at nought, with a word on it. */
export const sack = (word = "អង្ករ", color = "#d8392f") => {
  const t = printed(picture(512, 340, (g) => { g.fillStyle = "#f3ead2"; g.fillRect(0, 0, 512, 340); g.strokeStyle = "#ddd0ae"; g.lineWidth = 2; for (let x = 0; x < 512; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 340); g.stroke(); } for (let y = 0; y < 340; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); } g.fillStyle = color; g.fillRect(0, 34, 512, 20); g.fillRect(0, 286, 512, 20); write(g, word, color, 200, 256, 180); }));
  const plain = paint("#efe4c8"), o = new THREE.Mesh(sackShape, [plain, plain, t, plain, t, t]); o.castShadow = o.receiveShadow = true; return o;
};
/** A wooden crate with a word on it, its middle at nought. */
export const crate = (w = 0.7, h = 0.6, d = 0.6, word = "") => { const g = group(); add(g, box(w, h, d, word ? printed(picture(512, 440, (c) => { c.fillStyle = "#d9a866"; c.fillRect(0, 0, 512, 440); c.strokeStyle = "#a9713a"; c.lineWidth = 6; for (const y of [110, 220, 330]) { c.beginPath(); c.moveTo(0, y); c.lineTo(512, y); c.stroke(); } write(c, word, "#6b3f1c", 150); })) : "#d9a866", 0.02)); for (const x of [-1, 1]) for (const z of [-1, 1]) add(g, box(0.07, h + 0.03, 0.07, "#b9814a", 0.01), x * (w / 2 - 0.02), 0, z * (d / 2 - 0.02)); return g; };
/** A round clay water jar (ពាងទឹក), 1 high. */
export const jar = (color = "#b5673a") => { const g = group(); g.add(lathe([[0, 0], [0.26, 0], [0.44, 0.3], [0.46, 0.55], [0.33, 0.84], [0.28, 0.9], [0.34, 1], [0.27, 1], [0.22, 0.88]], color)); return g; };

/* ── pointing ── */
/** A fat arrow pointing down, its tip at nought, 0.95 long. Turn it to point elsewhere. Bob it a little in `pose`. */
export const arrow = (color = "#ffb91f") => { const g = group(); g.add(slab([[-0.13, 0.95], [0.13, 0.95], [0.13, 0.4], [0.32, 0.4], [0, 0], [-0.32, 0.4], [-0.13, 0.4]], 0.13, color, { bevel: 0 })); return g; };
/** A board on two legs with words on it, facing the camera. */
export const board = (text: string, wide = 2.4, color = "#23477f") => { const g = group(), h = 0.8; for (const x of [-1, 1]) g.add(bar([x * wide * 0.4, 0, 0], [x * wide * 0.4, 1.5, 0], 0.05, "#80644a")); add(g, box(wide, h, 0.09, color, 0.03), 0, 1.7, 0); const face = new THREE.Mesh(new THREE.PlaneGeometry(wide * 0.95, h * 0.88), printed(picture(1024, Math.round((1024 * h) / wide), (c) => { c.fillStyle = color; c.fillRect(0, 0, c.canvas.width, c.canvas.height); write(c, text, "#fff6dc", c.canvas.height * 0.55); }))); add(g, face, 0, 1.7, 0.052); return g; };

/* ── people ── */
export interface Clothes { shirt?: string; trousers?: string; skin?: string; hair?: string; hat?: "" | "krama" | "cap" | "straw" | "helmet"; long?: boolean; size?: number }
/**
 * A person, 1.7 tall, standing on nought and facing +x. Joints turn about z: shoulders and hips forward with a plus,
 * elbows forward with a plus, knees back with a minus. `head` turns and nods. A face is always there: `mood` sets it.
 */
export const person = ({ shirt = "#2f7fc1", trousers = "#3b4252", skin = "#c98a5b", hair = "#1f1a17", hat = "", long = false, size = 1 }: Clothes = {}) => {
  const g = group(), hips = add(g, group(), 0, 0.86, 0), chest = add(hips, group());
  chest.add(add(group(), lathe([[0, -0.06], [0.17, -0.06], [0.18, 0.1], [0.2, 0.36], [0.19, 0.5], [0.1, 0.57], [0, 0.58]], shirt))); chest.children[0].scale.set(0.82, 1, 1.12); add(hips, box(0.29, 0.16, 0.38, trousers, 0.07), 0, -0.04, 0);
  const head = add(chest, group(), 0.01, 0.64, 0); add(head, post(0.055, 0.12, skin), 0, -0.03, 0); add(head, ball(0.165, skin), 0.01, 0.15, 0).scale.set(0.94, 1.08, 0.94);
  const cap = mesh(new THREE.SphereGeometry(0.182, 32, 20, 0, Math.PI * 2, 0, 1.55), hair); add(head, cap, -0.014, 0.17, 0).rotation.z = 0.32; if (long) add(head, box(0.12, 0.36, 0.3, hair, 0.06), -0.12, 0.06, 0);
  if (hat === "krama") { add(head, ring(0.178, 0.038, "#c8393b"), 0, 0.23, 0).rotation.x = Math.PI / 2; add(head, box(0.05, 0.2, 0.08, "#c8393b", 0.02), -0.19, 0.13, 0.05); } else if (hat === "straw") add(head, lathe([[0.36, 0], [0.2, 0.05], [0.16, 0.17], [0, 0.2]], "#e6c779"), 0, 0.24, 0); else if (hat === "cap") { add(head, mesh(new THREE.SphereGeometry(0.192, 30, 16, 0, 7, 0, 1.4), "#d8392f"), 0, 0.18, 0); add(head, box(0.19, 0.025, 0.24, "#d8392f", 0.01), 0.23, 0.215, 0); } else if (hat === "helmet") add(head, mesh(new THREE.SphereGeometry(0.21, 32, 20, 0, 7, 0, 1.75), "#f3f4f6"), -0.01, 0.17, 0);
  for (const s of [-1, 1]) add(head, ball(0.036, skin), -0.01, 0.14, s * 0.158);
  const eyes = [-1, 1].map((s) => add(head, noInk(mesh(new THREE.SphereGeometry(0.023, 16, 12), bright("#191512"))), 0.152, 0.17, s * 0.06)), brows = [-1, 1].map((s) => add(head, noInk(box(0.014, 0.014, 0.062, bright("#191512"))), 0.156, 0.22, s * 0.062));
  const smile = add(head, noInk(mesh(new THREE.TorusGeometry(0.045, 0.0085, 8, 20, Math.PI), bright("#5e2418"))), 0.158, 0.105, 0), open = add(head, noInk(ball(0.03, bright("#5e2418"))), 0.148, 0.085, 0); smile.rotation.set(Math.PI, Math.PI / 2, 0);
  const limb = (parent: THREE.Object3D, y: number, z: number, a: number, b: number, r: number, over: string, under: string, end: Skin, foot: boolean) => { const top = add(parent, group(), 0, y, z), low = group(); add(top, post(r, a, over, r * 0.85), 0, -a / 2, 0); add(top, ball(r * 1.02, over)); add(top, low, 0, -a, 0); add(low, ball(r * 0.87, over)); add(low, post(r * 0.84, b, under, r * 0.66), 0, -b / 2, 0); if (foot) add(low, box(0.25, 0.08, 0.11, end, 0.035), 0.055, -b + 0.0, 0); else add(low, ball(r * 1.15, end), 0, -b - 0.02, 0); return { top, low }; };
  const arms = [-1, 1].map((s) => limb(chest, 0.47, s * 0.245, 0.25, 0.23, 0.056, shirt, skin, skin, false)), legs = [-1, 1].map((s) => limb(hips, -0.05, s * 0.095, 0.39, 0.38, 0.078, trousers, trousers, "#33353c", true));
  g.scale.setScalar(size);
  const me = Object.assign(g, {
    hips, chest, head, eyes, brows, /** left (away) and right (near the camera) */ arms, legs,
    /** "happy", "worried", "surprised" or "calm"; `t` blinks. */
    mood(how: "calm" | "happy" | "worried" | "surprised", t = 1) { smile.visible = how !== "surprised"; open.visible = how === "surprised"; smile.rotation.x = how === "worried" ? 0 : Math.PI; smile.scale.set(how === "happy" ? 1.25 : 0.9, how === "calm" ? 0.4 : how === "happy" ? 1.1 : 0.7, 1); brows.forEach((b, i) => { b.position.y = how === "surprised" ? 0.245 : 0.222; b.rotation.x = how === "worried" ? (i ? 0.45 : -0.45) : 0; }); const shut = (t * 0.31) % 1 < 0.035; eyes.forEach((e) => (e.scale.y = shut ? 0.12 : how === "surprised" ? 1.35 : 1)); return me; },
    /** Talking: opens and shuts the mouth. */
    talk(t: number) { const k = Math.abs(Math.sin(t * 17) * Math.sin(t * 7.3)); open.visible = k > 0.25; smile.visible = !open.visible; open.scale.set(1, 0.5 + k, 1); return me; },
    /** Standing still but alive: breathing, arms loose. */
    stand(t: number) { chest.scale.y = 1 + Math.sin(t * 2.1) * 0.008; arms.forEach((a, i) => { a.top.rotation.set((i ? 1 : -1) * -0.12, 0, Math.sin(t * 1.3 + i) * 0.04); a.low.rotation.z = 0.18; }); legs.forEach((l) => { l.top.rotation.z = 0; l.low.rotation.z = 0; }); hips.position.y = 0.86; hips.rotation.z = 0; return me; },
    /** Walking `x` metres: move the person along by the same x. */
    walk(x: number) { const p = x * 4.4; legs.forEach((l, i) => { const a = Math.sin(p + i * Math.PI); l.top.rotation.z = a * 0.5; l.low.rotation.z = -Math.max(0, Math.cos(p + i * Math.PI)) * 0.8; }); arms.forEach((a, i) => { a.top.rotation.set((i ? 1 : -1) * -0.1, 0, -Math.sin(p + i * Math.PI) * 0.45); a.low.rotation.z = 0.45; }); hips.position.y = 0.845 + Math.abs(Math.cos(p)) * 0.02; return me; },
    /** Sitting with the seat at height `y` above the feet's floor (a chair is 0.45). */
    sit(y = 0.45) { hips.position.y = y + 0.1; legs.forEach((l) => { l.top.rotation.z = 1.45; l.low.rotation.z = -1.45; }); return me; },
    /** Point an arm: 0 hangs down, 1.57 is straight ahead, 3 is up. `which` 1 is the near one. */
    reach(angle: number, bend = 0.1, which = 1) { arms[which].top.rotation.set(0, 0, angle); arms[which].low.rotation.z = bend; return me; },
  });
  return me.mood("calm").stand(0);
};

/* ── places ── */
const flat = (w: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m); o.position.set(x, y, z); o.receiveShadow = true; return o; };
/** A floor of any colour, for a yard or a room. */
export const floor = (w: number, d: number, color = "#d8a874") => flat(w, d, paint(color));
/** Grass to the horizon with hills round it. Everything else stands on it at y = 0. */
export const countryside = ({ hills = true, tufts = true } = {}) => {
  const g = group(), r = rng(77);
  g.add(flat(900, 900, printed(picture(512, 512, (c, q) => { c.fillStyle = "#7fc552"; c.fillRect(0, 0, 512, 512); c.strokeStyle = "#71b746"; c.lineWidth = 3; for (let i = 0; i < 120; i++) { const x = q() * 512, y = q() * 512; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 14, y - 5); c.stroke(); } }, [60, 60])), 0, -0.12, 0));
  if (hills) for (const [x, z, s, c] of [[-90, -190, 70, "#79bd6a"], [10, -215, 90, "#86c87a"], [120, -190, 75, "#74b765"], [220, -200, 80, "#86c87a"], [-190, -200, 80, "#86c87a"], [40, 210, 80, "#79bd6a"], [180, 190, 70, "#86c87a"], [-110, 200, 80, "#74b765"]] as [number, number, number, string][]) { const h = ball(1, c); h.scale.set(s, s * 0.24, s * 0.5); add(g, h, x, -2, z); }
  if (tufts) { const all: THREE.Matrix4[] = []; for (let i = 0; i < 240; i++) { const x = -45 + r() * 90, back = r() < 0.6, z = back ? -5.6 - r() * 8 : 9 + r() * 9; for (let k = 0; k < 4; k++) all.push(place([x + k * 0.03, -0.12, z + (k % 2) * 0.05], [0, 0, (1.5 - k) * 0.3])); } g.add(noInk(many(new THREE.ConeGeometry(0.028, 0.36, 4).translate(0, 0.18, 0), all, "#57a03c"))); }
  return g;
};
/** A road along x with its top at y = 0: 7 wide, with dirt shoulders, white edges and a dashed middle. */
export const road = (dirt = false) => {
  const g = group();
  add(g, box(900, 0.2, 10.4, printed(picture(512, 512, (c, q) => { c.fillStyle = "#cf9a63"; c.fillRect(0, 0, 512, 512); for (let i = 0; i < 420; i++) { c.fillStyle = q() < 0.5 ? "#bd8750" : "#dcab76"; c.beginPath(); c.ellipse(q() * 512, q() * 512, 2 + q() * 6, 2, 0, 0, 7); c.fill(); } }, [70, 1]))), 0, dirt ? -0.1 : -0.13, 0); if (dirt) return g;
  add(g, box(900, 0.1, 7, printed(picture(512, 512, (c, q) => { c.fillStyle = "#5d6470"; c.fillRect(0, 0, 512, 512); for (let i = 0; i < 260; i++) { c.fillStyle = q() < 0.5 ? "#555c68" : "#666d79"; c.fillRect(q() * 512, q() * 512, 3 + q() * 8, 2); } }, [60, 1]))), 0, -0.05, 0);
  for (const z of [-3.2, 3.2]) g.add(flat(900, 0.11, bright("#f2ead6"), 0, 0.006, z)); const dash: THREE.Matrix4[] = []; for (let x = -200; x < 260; x += 5) dash.push(place([x, 0.007, 0])); const m = many(new THREE.PlaneGeometry(2.4, 0.13).rotateX(-Math.PI / 2), dash, bright("#f3b72f")); m.castShadow = false; g.add(m); return g;
};
/** The sugar palm (ដើមត្នោត): a bare trunk and a ball of stiff fans. */
export const palm = (h = 8) => {
  const g = group(); g.add(tube([[0, -0.1, 0], [0.12, h * 0.5, 0.05], [0, h, 0]], 0.17, "#8a6a4b", 20)); for (let i = 0; i < 6; i++) add(g, ring(0.18, 0.025, "#6d5238"), 0.06, h * (0.12 + i * 0.15), 0).rotation.x = Math.PI / 2;
  const fan = new THREE.CircleGeometry(1.05, 9, 0, Math.PI * 1.25), p = fan.attributes.position; for (let i = 2; i < p.count; i += 2) p.setXY(i, p.getX(i) * 0.72, p.getY(i) * 0.72); const m = paint("#4f9a3f").clone(); m.side = THREE.DoubleSide;
  for (let i = 0; i < 20; i++) { const a = i * 2.4, e = -0.5 + (i / 20) * 1.9, d = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), f = new THREE.Mesh(fan, m); f.position.copy(d).add(new THREE.Vector3(0, h + 0.2, 0)); f.lookAt(d.clone().multiplyScalar(4).add(new THREE.Vector3(0, h + 2.4, 0))); f.castShadow = true; g.add(f, bar([0, h, 0], f.position.toArray(), 0.03, "#6f9a48")); }
  return g;
};
export const tree = (size = 1) => { const g = group(); g.add(bar([0, -0.1, 0], [0, 2.2, 0], 0.22, "#8a6344")); for (const [a, b, c, d] of [[0, 3.1, 0, 1.4], [1, 2.6, 0.3, 1], [-1, 2.7, -0.2, 1.05], [0.2, 2.7, 1, 0.95], [0.2, 4, -0.1, 0.95]]) add(g, mesh(new THREE.IcosahedronGeometry(d, 2), "#5fae45"), a, b, c); g.scale.setScalar(size); return g; };
/** A square of rice field with a low bank along its near side. */
export const riceField = (w = 20, d = 26, color = "#a9d35a") => { const g = group(); g.add(flat(w, d, printed(picture(512, 512, (c, q) => { c.fillStyle = color; c.fillRect(0, 0, 512, 512); for (let y = 0; y < 512; y += 32) for (let x = 0; x < 512; x += 20) { c.strokeStyle = q() < 0.5 ? "#7fb23c" : "#8fc046"; c.lineWidth = 5; c.beginPath(); c.moveTo(x, y + 26); c.lineTo(x + 5 - q() * 10, y + 4); c.stroke(); } }, [w / 2.5, d / 4.3])), 0, -0.04, 0)); add(g, box(w + 1, 0.35, 0.7, "#a8794a"), 0, 0, d / 2 + 0.4); return g; };
const slats = (color: string, dark: string) => picture(512, 256, (c) => { c.fillStyle = color; c.fillRect(0, 0, 512, 256); c.fillStyle = dark; for (let x = 0; x < 512; x += 32) c.fillRect(x, 0, 4, 256); }, [3, 1]);
const roofed = (g: THREE.Group, w: number, d: number, y: number, up: number, roof: string, wall: string) => { const a = Math.atan2(up, d / 2), long = Math.hypot(up, d / 2) + 0.7; for (const s of [-1, 1]) add(g, box(w + 1, 0.16, long, roof), 0, y + up / 2 - 0.1, s * (d / 4 + 0.18)).rotation.x = s * a; for (const s of [-1, 1]) { const q = slab([[-d / 2, 0], [d / 2, 0], [0, up]], 0.05, wall, { bevel: 0 }); q.rotation.y = Math.PI / 2; add(g, q, s * (w / 2 - 0.03), y, 0); } };
/** A shed or a shop, 9 x 5, its door to the camera (+z), with a sign over it. */
export const shed = (sign = "", wall = "#c98f5a", roof = "#c2503c") => { const g = group(); add(g, box(9, 3.6, 5, printed(slats(wall, "#a66f3f"))), 0, 1.8, 0); add(g, box(3, 2.7, 0.1, "#4a3a30"), -1.4, 1.35, 2.5); add(g, box(1.6, 1.2, 0.12, "#5b88b8"), 2.8, 2, 2.5); roofed(g, 9, 5, 3.6, 1.45, roof, wall); if (sign) { add(g, box(5, 0.98, 0.12, "#23477f"), 0, 3.15, 2.62); add(g, new THREE.Mesh(new THREE.PlaneGeometry(4.9, 0.9), printed(picture(1024, 188, (c) => { c.fillStyle = "#23477f"; c.fillRect(0, 0, 1024, 188); c.strokeStyle = "#f4e7c5"; c.lineWidth = 10; c.strokeRect(8, 8, 1008, 172); write(c, sign, "#fff6dc", 100, 512, 98); }))), 0, 3.15, 2.69); } return g; };
/** A wooden Khmer house on posts, 6 x 5, its stairs to the camera (+z). The floor is 2.1 up. */
export const stiltHouse = (wall = "#b98250", roof = "#a8452f") => { const g = group(); for (const x of [-2.7, 0, 2.7]) for (const z of [-2.1, 2.1]) g.add(bar([x, -0.1, z], [x, 2.1, z], 0.13, "#80644a")); add(g, box(6.4, 0.18, 5.2, "#9a6a40"), 0, 2.1, 0); add(g, box(6, 2.3, 4.6, printed(slats(wall, "#8f5f36"))), 0, 3.3, 0); add(g, box(1.1, 1.9, 0.08, "#4a3a30"), 0, 3.12, 2.31); for (const x of [-1.9, 1.9]) { add(g, box(1.1, 0.9, 0.08, "#4a3a30"), x, 3.45, 2.31); for (const s of [-1, 1]) add(g, box(0.5, 0.95, 0.05, "#5b88b8"), x + s * 0.8, 3.45, 2.36); } roofed(g, 6, 4.6, 4.45, 1.9, roof, wall); for (let i = 0; i < 7; i++) add(g, box(1.2, 0.08, 0.32, "#9a6a40"), 0, 0.15 + i * 0.3, 4.4 - i * 0.29); for (const x of [-0.6, 0.6]) g.add(bar([x, 0, 4.6], [x, 2.15, 2.5], 0.06, "#80644a")); return g; };
/** Power poles along x from `from` to `to`, with wires. */
export const poles = (from = -90, to = 120, gap = 24) => { const g = group(); for (let x = from; x <= to; x += gap) { g.add(bar([x, 0, 0], [x, 7.5, 0], 0.11, "#80644a"), bar([x, 7, -0.8], [x, 7, 0.8], 0.06, "#80644a")); for (const z of [-0.7, 0.7]) g.add(tube([[x, 7.05, z], [x + gap / 2, 6.5, z], [x + gap, 7.05, z]], 0.018, "#3b3f48", 16)); } return g; };
/** The usual surroundings of a Cambodian road, all at once: hills, fields, sugar palms, trees and poles. The road is along x at z = 0. */
export const village = ({ paved = true, wires = true } = {}) => {
  const g = group(), r = rng(77); g.add(countryside(), road(!paved)); for (let i = 0; i < 9; i++) add(g, riceField(), -70 + i * 22, 0, -34);
  for (let i = 0; i < 17; i++) add(g, palm(7 + r() * 3.5), -78 + i * 11 + r() * 6, 0, -21 - (i % 3) * 14 - r() * 4); for (let i = 0; i < 7; i++) add(g, palm(7 + r() * 3), -50 + i * 19, 0, 24 + r() * 14);
  for (const [x, z, s] of [[16, -14, 1.15], [30, -12, 0.9], [44, -15, 1.2], [-26, -12, 1.1], [60, -13, 1], [12, 17, 1.1], [38, 15, 1]]) add(g, tree(s), x, 0, z); if (wires) add(g, poles(), 0, 0, -6.6); return g;
};
/** Puffs of dust or smoke. Call `.puff(t, from, [x, y, z])` from pose; `from` is when it starts. */
export const dust = (parent: THREE.Object3D, n = 12, color = "#e9d3b0") => { const all = Array.from({ length: n }, () => add(parent, noInk(mesh(new THREE.IcosahedronGeometry(0.16, 1), color)))); all.forEach((m) => (m.castShadow = false)); return { puff(t: number, from: number, [x, y, z]: number[], back = 1.6) { all.forEach((m, i) => { const k = (t - from) * 1.3 - i * 0.05; m.visible = k > 0 && k < 1; m.scale.setScalar(Math.max(0.01, Math.sin(Math.PI * Math.min(1, Math.max(0, k))) * (1 + (i % 4) * 0.35))); m.position.set(x - k * back * (0.4 + (i % 5) * 0.2), y + k * (0.3 + (i % 3) * 0.3), z + ((i % 7) - 3) * 0.16 * (1 + k)); }); } }; };

/* ── places ── the ground, sky and surroundings follow the idea. `village()` and `countryside()` above are only two of them. */
/** Skies for `sky:` on a film or a scene. */
export const SKY = {
  day: { color: "#8fcdf0", haze: "#bfe3f2", near: 60, far: 330 }, evening: { color: "#f7b267", haze: "#f9cf9b", near: 50, far: 300 }, night: { color: "#1f2a55", haze: "#2b386b", near: 50, far: 300 },
  space: { color: "#0e1230" }, underwater: { color: "#2f8fc0", haze: "#2f8fc0", near: 12, far: 70 }, indoors: { color: "#efe3cf" },
};
/** The open sea, its top about y = 0. Call `.swell(t)` from pose. `see: true` lets things under it be seen. Behind `water`, set it lower by its `high`. */
export const sea = ({ color = "#2f8fd0", high = 0.18, see = false } = {}) => {
  const g = group(), geo = new THREE.PlaneGeometry(320, 320, 160, 160).rotateX(-Math.PI / 2), p = geo.attributes.position as THREE.BufferAttribute, top = mesh(geo, see ? clear(color, 0.55) : paint(color));
  // Lines are wanted where things meet the water, not along every ripple.
  g.add(noInk(shadeless(top)));
  const at = (x: number, z: number, t: number) => high * (Math.sin(x * 0.55 + t * 1.5) * 0.6 + Math.sin(z * 0.7 - t * 1.1 + x * 0.2) * 0.4);
  return Object.assign(g, { /** How high the water is at a place, so that something can ride on it. */ height: at,
    swell(t: number) { for (let i = 0; i < p.count; i++) p.setY(i, at(p.getX(i), p.getZ(i), t)); p.needsUpdate = true; geo.computeVertexNormals(); } });
};
/** A block of water cut open at the front: its top at y = 0 and `deep` going down. For floating, sinking, tanks and wells. */
export const water = (wide = 12, deep = 4, thick = 4, color = "#3aa0dc") => {
  const g = group(), wall = mesh(new THREE.PlaneGeometry(wide, deep), bright("#3f9fd6")), o = mesh(new THREE.BoxGeometry(wide, deep - 0.04, thick), clear(color, 0.34)), line = mesh(new THREE.BoxGeometry(wide, 0.05, 0.05), bright("#e9f8ff"));
  wall.position.set(0, -deep / 2, -thick / 2 + 0.01); o.position.y = -deep / 2 + 0.02; line.position.set(0, 0, thick / 2); g.add(wall, o, line); return noInk(shadeless(g));
};
/** Air inside water: the hold of a boat, a diving bell, a submarine cut open. What is in `o` is seen without the water's colour over it. */
export const dry = <T extends THREE.Object3D>(o: T): T => { o.traverse((m) => { const one = m as THREE.Mesh; if (!one.isMesh) return; const mine = (one.material as THREE.Material).clone(); mine.transparent = true; one.material = mine; one.renderOrder = 5; }); return o; };
/** Two walls and a floor, open to the camera: a kitchen, a workshop, a classroom. The floor is y = 0. */
export const room = (wide = 9, high = 4.2, deep = 6, wall = "#f0d9b0", ground = "#b9835a") => { const g = group(); add(g, box(wide, 0.2, deep, ground), 0, -0.1, 0); add(g, box(wide, high, 0.2, wall), 0, high / 2, -deep / 2); add(g, box(0.2, high, deep, wall), -wide / 2, high / 2, 0); add(g, box(wide, 0.22, 0.08, "#fff6e4"), 0, 0.11, -deep / 2 + 0.13); return g; };
/** Plain ground to the horizon in any colour: sand, snow, clay, the moon. */
export const ground = (color = "#e6c98a") => flat(900, 900, paint(color), 0, -0.01, 0);
/** Stars all round, for space or a night. */
export const stars = (n = 500, far = 160) => { const all: THREE.Matrix4[] = [], r = rng(31); for (let i = 0; i < n; i++) { const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u); all.push(place([Math.cos(a) * s * far, u * far, Math.sin(a) * s * far], [0, 0, 0])); } const m = many(new THREE.SphereGeometry(0.28, 6, 5), all, bright("#fff7d6")); return noInk(shadeless(m)); };
/** Blocks of a town, along the back. */
export const town = (from = -60, to = 60, z = -22) => { const g = group(), r = rng(12); for (let x = from; x < to; x += 7) { const w = 5 + r() * 1.6, h = 6 + r() * 13, c = ["#e8a87c", "#f2d2a0", "#9cc3d5", "#d98c7a", "#b9c98f"][Math.floor(r() * 5)], b = add(g, group(), x, 0, z - r() * 6); add(b, box(w, h, 5, c), 0, h / 2, 0); for (let y = 1.4; y < h - 1; y += 1.9) for (let k = -1; k <= 1; k++) add(b, box(0.8, 1, 0.08, "#4b6b86"), k * w * 0.29, y, 2.53); } return g; };
