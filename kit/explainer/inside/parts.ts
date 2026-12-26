// Things that are ready to use, in the dark look. Every scene has a scale of its own, so make each thing three to six
// units across whatever its real size. Build what is missing from `shapes.ts` the same way.
import * as THREE from "three";
import { add, ball, bar, box, disc, group, mesh, picture, post, ring, slab, swarm, tube, type Skin } from "./shapes";
import { DARK, dull, glass, glow, gloss, GREEN, metal, printed } from "./look";
import { clamp, rnd, type V3 } from "./time";
export * from "./shapes";
export * from "./look";
export * from "./time";

/* ── the studio ── */
/** The dark floor, with a faint grid to travel over. */
export const studio = (y = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2).translate(0, y, 0), new THREE.MeshStandardMaterial({ color: "#5a636e", metalness: 0.5, roughness: 0.5, map: picture(256, 256, (g) => { g.fillStyle = "#0b0f15"; g.fillRect(0, 0, 256, 256); g.strokeStyle = "#27313d"; g.lineWidth = 4; g.strokeRect(0, 0, 256, 256); }, [70, 70]) })); return m; };
/** A thin glowing ring lying flat, round the thing on show. */
export const halo = (r = 3.5, color = GREEN) => { const o = mesh(new THREE.RingGeometry(r, r + 0.05, 120).rotateX(-Math.PI / 2), glow(color, 1.1, 0.8)); return o; };
/** Lines of light rushing past along -x. Call `.rush(distance)` from pose. */
export const streaks = (parent: THREE.Object3D, n = 90, color = GREEN) => { const s = swarm(parent, n, new THREE.BoxGeometry(1, 0.018, 0.018), glow(color, 1, 0.55)); return { rush(d: number) { s.each((i, o) => { o.position.set(25 - ((rnd(i) * 50 + d * (1.6 + rnd(i + 9))) % 50), 0.1 + rnd(i + 3) * 5, (rnd(i + 5) < 0.5 ? -1 : 1) * (1.8 + rnd(i + 7) * 7)); o.scale.x = 1 + rnd(i + 11) * 2.4; }); } }; };

/* ── cutting things open ── */
/** The back half of a ring standing up along y: a pipe, a wall or a fin cut open towards the camera. */
export const halfPipe = (inner: number, outer: number, h: number, m: Skin) => { const s = new THREE.Shape(); s.absarc(0, 0, outer, 0, Math.PI, false); s.absarc(0, 0, Math.max(0.001, inner), Math.PI, 0, true); const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 48 }); g.rotateX(-Math.PI / 2); return mesh(g, m); };
/** Particles in a round space, for gas, mist, water, blood or current. `.fill(t, floor, top, radius, how)` from pose. */
export const cloud = (parent: THREE.Object3D, n = 600, r = 0.017) => { const s = swarm(parent, n, new THREE.IcosahedronGeometry(r, 1), new THREE.MeshBasicMaterial({ color: "#ffffff" }), true); return Object.assign(s, { fill(t: number, floor: number, top: number, radius: number, how: (i: number, height: number) => { color: V3; size: number }) { s.each((i, o, c) => { const q = Math.sqrt(rnd(i)) * radius, a = rnd(i + 900) * 6.283 + t * 0.6, h = (rnd(i + 1800) + t * 0.12) % 1, one = how(i, h); o.position.set(Math.cos(a) * q, floor + h * (top - floor), Math.sin(a) * q); o.scale.setScalar(Math.max(0.001, one.size)); c.setRGB(...one.color); }); } }); };
/** Beads travelling along a path: current in a wire, water in a pipe. `.run(t, speed)` from pose. */
export const beads = (parent: THREE.Object3D, path: number[][], n = 24, color = GREEN, r = 0.05) => { const line = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), s = swarm(parent, n, new THREE.SphereGeometry(r, 14, 10), glow(color, 1.8)); return { run(t: number, speed = 0.2, on = 1) { s.visible = on > 0.01; s.each((i, o) => { line.getPointAt((((i / n + t * speed) % 1) + 1) % 1, o.position); o.scale.setScalar(Math.max(0.001, on)); }); } }; };
/** A glowing arrow pointing down, its tip at nought, 0.5 long. */
export const push = (color = "#ffb547") => { const g = group(); g.add(slab([[-0.045, 0.5], [0.045, 0.5], [0.045, 0.2], [0.12, 0.2], [0, 0], [-0.12, 0.2], [-0.045, 0.2]], 0.05, glow(color, 1.5), { bevel: 0 })); return g; };

/* ── a motorbike, 6 across, its front towards +x ── */
export const motorbike = (color = "#c8202b") => {
  const g = group(), red = gloss(color), chrome = metal("#cfd5db", 0.2), steel = metal(), black = dull();
  const wheel = (x: number) => { const w = add(g, group(), x, 1, 0); add(w, ring(0.88, 0.14, dull("#111418"))); add(w, ring(0.74, 0.045, steel)); add(w, disc(0.2, 0.26, metal("#7c8691"))); for (let i = 0; i < 32; i++) { const a = (i / 32) * 6.283, s = add(w, box(0.62, 0.014, 0.014, chrome), Math.cos(a) * 0.44, Math.sin(a) * 0.44, i % 2 ? 0.05 : -0.05); s.rotation.z = a + (i % 4 < 2 ? 0.18 : -0.18); } return w; };
  const wheels = [wheel(2.15), wheel(-2)];
  g.add(slab([[-2.35, 2.12], [-1.2, 1.98], [-0.3, 1.72], [0.35, 1.42], [0.95, 1.75], [1.25, 2.35], [1.02, 2.4], [0.55, 1.9], [-0.1, 1.98], [-1.2, 2.3], [-2.3, 2.36]], 0.34, red, { smooth: true, bevel: 0.08 }));
  g.add(slab([[0.98, 2.35], [0.78, 1.7], [0.42, 1.15], [0.32, 0.85], [0.52, 0.82], [0.82, 1.2], [1.12, 1.75], [1.3, 2.35]], 1, red, { smooth: true, bevel: 0.05 }), slab([[1, 2.35], [1.35, 2.3], [1.62, 2.5], [1.5, 2.78], [1.12, 2.85], [0.95, 2.65]], 0.42, red, { smooth: true, bevel: 0.12 }));
  g.add(slab([[-2.1, 2.42], [-1.1, 2.33], [-0.1, 2.12], [0.05, 2.22], [-0.4, 2.42], [-1.2, 2.55], [-2.05, 2.6]], 0.42, black, { smooth: true, bevel: 0.08 }));
  for (const [x, m] of [[2.15, red], [-2, metal(DARK, 0.5)]] as [number, Skin][]) { const f = ring(1.1, 0.13, m, 1.9); f.rotation.z = 0.75; f.scale.z = 1.5; add(g, f, x, 1, 0); }
  for (const z of [-0.24, 0.24]) {
    g.add(bar([1.3, 2.3, z], [2.15, 1, z], 0.065, steel), bar([-0.3, 0.95, z], [-2, 1, z], 0.06, metal("#66707b")), bar([-1.75, 2.1, z * 1.3], [-2, 1, z * 1.3], 0.05, steel), bar([-1.75, 1.95, z * 1.3], [-1.93, 1.3, z * 1.3], 0.095, red));
    g.add(bar([1.15, 2.85, z * 0.5], [0.95, 3.05, z * 3.2], 0.04, steel), bar([0.95, 3.05, z * 3], [0.86, 3.06, z * 4.4], 0.065, black), bar([1, 3.02, z * 2.8], [0.95, 3.5, z * 3.4], 0.02, steel)); add(g, ball(0.2, metal(DARK)), 0.95, 3.55, z * 3.5).scale.set(0.35, 0.8, 1);
  }
  add(g, ball(0.2, glow("#fff0d0", 1.7)), 1.62, 2.6, 0).scale.set(0.5, 1, 1); add(g, ball(0.14, glow("#ff2a1a", 1.7)), -2.42, 2.25, 0).scale.set(0.5, 0.7, 1.4);
  const engine = add(g, group(), -0.2, 0.98, 0); add(engine, disc(0.4, 0.62, metal("#8c96a1"))); add(engine, disc(0.3, 0.56, metal("#7a848f")), -0.42, 0, 0); add(engine, disc(0.29, 0.06, metal("#c3cad2", 0.22), 48, 0.33), 0, 0, 0.34);
  const barrel = add(engine, group()); barrel.rotation.z = -1.25; for (let i = 0; i < 7; i++) add(barrel, box(0.5, 0.035, 0.52, metal("#9aa4af")), 0, 0.42 + i * 0.075, 0); add(barrel, box(0.42, 0.14, 0.44, steel), 0, 1, 0);
  const core = glow(GREEN, 1), lit = core.color.clone(); add(barrel, post(0.2, 0.55, core), 0, 0.66, 0);
  g.add(tube([[0.75, 1.2, 0.2], [0.75, 0.75, 0.36], [0, 0.55, 0.42], [-1, 0.65, 0.42], [-1.4, 0.75, 0.42]], 0.06, chrome), bar([-1.2, 0.7, 0.42], [-2.6, 1.05, 0.42], 0.13, chrome));
  return Object.assign(g, { wheels, engine, /** The light in its engine, 0 to 2. */ heart(k: number) { core.color.copy(lit).multiplyScalar(0.05 + k); }, roll(x: number) { wheels.forEach((w) => (w.rotation.z = -x)); } });
};

/* ── inside an engine: crank, rod and piston in a cylinder whose bore is 0.5 and runs from y = 1 to 3.1 ── */
const THROW = 0.6, ROD = 1.9;
export const BORE = { r: 0.5, floor: 1, roof: 3.1 };
/** `.turn(a)` sets the crank: 0 is the piston at the top, π at the bottom. Gives back the height of the piston's top. */
export const piston = () => {
  const g = group(), head = add(g, group()), rod = add(g, post(0.09, ROD, metal("#8d97a3"))), end = add(g, disc(0.2, 0.26, metal("#8d97a3"))), hot = new THREE.MeshStandardMaterial({ color: "#d5dbe2", metalness: 0.8, roughness: 0.28, emissive: "#ff8a2a", emissiveIntensity: 0 });
  add(head, post(0.485, 0.56, hot, 0.485, 64)); for (const y of [0.2, 0.11, 0.02]) add(head, post(0.492, 0.03, metal("#30363f"), 0.492, 64), 0, y, 0); add(head, disc(0.1, 0.9, metal("#6d7681")), 0, -0.12, 0);
  const crank = add(g, group()); for (const z of [-0.27, 0.27]) { add(crank, disc(0.82, 0.16, metal("#59626d", 0.4), 64), 0, 0, z); add(crank, disc(0.13, 0.04, metal("#c9d0d8")), 0, 0.6, z * 1.35); } add(g, disc(0.14, 1.5, metal("#6d7681")));
  return Object.assign(g, { turn(a: number, heat = 0) { const x = THROW * Math.sin(a), c = THROW * Math.cos(a), y = c + Math.sqrt(ROD * ROD - x * x); head.position.y = y + 0.12; rod.position.set(x / 2, (y + c) / 2, 0); rod.rotation.z = Math.atan2(x, y - c); end.position.set(x, c, 0); crank.rotation.z = -a; hot.emissiveIntensity = heat; return y + 0.41; } });
};
export const sparkPlug = () => { const g = group(), m = metal(); add(g, post(0.1, 0.34, m), 0, 0.12, 0); add(g, post(0.19, 0.16, m, 0.19, 6), 0, 0.36, 0); add(g, post(0.09, 0.5, dull("#f1f3f5", 0.25), 0.13), 0, 0.68, 0); add(g, post(0.06, 0.12, m), 0, 0.98, 0); return g; };
/** The cylinder round that piston, cut open towards the camera, with its fins, head, valves and plug. */
export const cutCylinder = () => { const g = group(), wall = new THREE.MeshStandardMaterial({ color: "#7e8893", metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide }); add(g, halfPipe(0.5, 0.64, 2.1, wall), 0, 1, 0); for (let i = 0; i < 11; i++) add(g, halfPipe(0.64, 1, 0.06, metal("#8f99a4", 0.42)), 0, 1.12 + i * 0.18, 0); add(g, halfPipe(0, 1, 0.42, metal("#8b949e", 0.4)), 0, BORE.roof, 0); g.add(mesh(new THREE.CylinderGeometry(0.5, 0.5, 2.1, 48, 1, true, -Math.PI / 2, Math.PI).translate(0, 2.05, 0), glass())); add(g, sparkPlug(), 0, BORE.roof + 0.02, 0.02); for (const x of [-0.27, 0.27]) { add(g, post(0.05, 0.07, metal("#d9dee4"), 0.15), x, BORE.roof, 0.1); add(g, post(0.03, 0.9, metal("#d9dee4")), x, BORE.roof + 0.45, 0.1); } return g; };
/** The whole engine from outside, round the same piston. `head` can be lifted; give `case` to `xray`. */
export const engineCase = () => {
  const g = group(), head = add(g, group());
  add(g, disc(1.12, 1.3, metal("#8a949f"), 72)); add(g, disc(0.92, 1.2, metal("#7b8590"), 72), -1.35, -0.1, 0); add(g, box(1.6, 0.85, 1.18, metal("#7b8590")), -0.7, -0.62, 0); add(g, disc(0.86, 0.16, metal("#c3cad2", 0.22), 72, 0.94), 0, 0, 0.7); add(g, disc(0.62, 0.16, metal("#c3cad2", 0.22), 72, 0.7), -1.35, -0.1, 0.65);
  for (let i = 0; i < 8; i++) { const b = (i / 8) * 6.283; add(g, disc(0.055, 0.1, metal("#e4e8ec"), 6), Math.cos(b) * 1.02, Math.sin(b) * 1.02, 0.68); } for (let i = 0; i < 11; i++) add(g, box(1.75, 0.06, 1.7, metal("#9aa4af", 0.42), 0.02), 0, 1.16 + i * 0.165, 0); add(g, post(0.68, 1.95, metal("#59636e")), 0, 2, 0);
  add(head, box(1.5, 0.42, 1.45, metal("#b3bbc5"), 0.04), 0, 3.3, 0); add(head, sparkPlug(), 0, 3.5, 0); g.add(tube([[0.7, 3.2, 0.2], [1.4, 3.1, 0.3], [1.75, 2.2, 0.5], [1.6, 0, 0.7], [0.6, -1.15, 0.85], [-2.6, -1.15, 0.85]], 0.17, metal("#cfd5db", 0.18)), bar([-0.7, 3.2, 0], [-1.75, 3.3, 0], 0.24, metal("#4b545f")));
  return Object.assign(g, { head });
};
/** A spark that crackles: `.crackle(t, on)` with `on` from 0 to 1. */
export const spark = (parent: THREE.Object3D, size = 1) => { const g = add(parent, group()), core = add(g, mesh(new THREE.IcosahedronGeometry(0.06, 1), glow("#8fc4ff", 5))), arms = Array.from({ length: 9 }, () => add(g, box(0.16, 0.012, 0.012, glow("#8fc4ff", 4)))); g.scale.setScalar(size); return Object.assign(g, { crackle(t: number, on: number) { g.visible = on > 0.01; core.scale.setScalar(clamp(on) * (0.6 + 0.4 * Math.sin(t * 90))); arms.forEach((a, i) => { const b = rnd(i + Math.floor(t * 30)) * 6.283; a.position.set(Math.cos(b) * 0.09, Math.sin(b) * 0.09, 0.03); a.rotation.z = b; a.scale.setScalar(Math.max(0.01, on)); }); } }); };
export { printed };
