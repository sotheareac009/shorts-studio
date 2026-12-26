// Shapes to build things from. A colour is a word like "#d8392f"; a material can be given instead.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paint } from "./look";
import { rng, type V3 } from "./time";
import { PAINTED, tr } from "./words";

export type Skin = THREE.Material | string;
export type P = [number, number, number] | number[];
const v = (p: P) => new THREE.Vector3(p[0], p[1], p[2]);
const skin = (m: Skin) => (typeof m === "string" ? paint(m) : m);
export const group = () => new THREE.Group();
/** Put `o` in `parent` at a place, casting and catching shadows. Gives `o` back. */
export const add = <T extends THREE.Object3D>(parent: THREE.Object3D, o: T, x = 0, y = 0, z = 0): T => {
  o.position.set(x, y, z); parent.add(o);
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = !m.userData.noShadow; if (m.castShadow) m.receiveShadow = true; });
  return o;
};
/** Something that must throw no shadow: water, glass, stars, light. */
export const shadeless = <T extends THREE.Object3D>(o: T): T => { o.traverse((m) => { m.userData.noShadow = true; m.castShadow = false; }); return o; };
export const mesh = (g: THREE.BufferGeometry, m: Skin) => { const o = new THREE.Mesh(g, skin(m)); o.castShadow = o.receiveShadow = true; return o; };
/** A box, its middle at nought. `r` rounds its edges. */
export const box = (w: number, h: number, d: number, m: Skin, r = 0) => mesh(r ? new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d), m);
export const ball = (r: number, m: Skin) => mesh(new THREE.SphereGeometry(r, 36, 24), m);
/** A round post standing up. `top` and `foot` are its two radii. */
export const post = (top: number, h: number, m: Skin, foot = top, sides = 40) => mesh(new THREE.CylinderGeometry(top, foot, h, sides), m);
/** A round disc facing the camera (its middle line runs along z), like a wheel. */
export const disc = (r: number, thick: number, m: Skin, sides = 48, back = r) => { const o = mesh(new THREE.CylinderGeometry(r, back, thick, sides), m); o.rotation.x = Math.PI / 2; return o; };
/** A ring facing the camera. `arc` under 2π leaves part of it out. */
export const ring = (r: number, thick: number, m: Skin, arc = Math.PI * 2) => mesh(new THREE.TorusGeometry(r, thick, 14, 64, arc), m);
/** A round bar from one point to another. */
export const bar = (a: P, b: P, r: number, m: Skin) => {
  const A = v(a), B = v(b), o = mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 16), m);
  o.position.copy(A).lerp(B, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize()); return o;
};
/** A pipe or a cable bending smoothly through the points. */
export const tube = (pts: P[], r: number, m: Skin, n = 48) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(v)), n, r, 14), m);
/** A flat outline seen from the side, given thickness: a body panel, a gable, a gear. `smooth` rounds its corners. */
export const slab = (pts: [number, number][], thick: number, m: Skin, { bevel = 0.03, smooth = false } = {}) => {
  const line = smooth ? new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, "catmullrom", 0.35).getPoints(90).map((p) => new THREE.Vector2(p.x, p.y)) : pts.map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(line), { depth: thick, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4 });
  g.translate(0, 0, -thick / 2); return mesh(g, m);
};
/** A shape turned on a lathe from its outline [distance from the middle, height]: a jar, a bottle, a bell. */
export const lathe = (pts: [number, number][], m: Skin, from = 0, arc = Math.PI * 2) => mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 56, from, arc), m);
/** Many copies of one shape as one mesh, which draws hundreds of them as fast as one. */
export const many = (geometry: THREE.BufferGeometry, places: THREE.Matrix4[], m: Skin) => mesh(mergeGeometries(places.map((one) => geometry.clone().applyMatrix4(one)))!, m);
export const place = (p: P, turn: V3 = [0, 0, 0], size: number | V3 = 1) => new THREE.Matrix4().compose(v(p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), typeof size === "number" ? new THREE.Vector3(size, size, size) : new THREE.Vector3(...size));
/** Particles: one shape, many places that change every frame. Call what it gives back from `pose`. */
export const swarm = (parent: THREE.Object3D, n: number, geometry: THREE.BufferGeometry, m: Skin, coloured = false) => {
  const o = new THREE.InstancedMesh(geometry, skin(m), n), d = new THREE.Object3D(), c = new THREE.Color(); o.frustumCulled = false; parent.add(o);
  return Object.assign(o, {
    each(fn: (i: number, one: THREE.Object3D, color: THREE.Color) => void) {
      for (let i = 0; i < n; i++) { d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); c.setRGB(1, 1, 1); fn(i, d, c); d.updateMatrix(); o.setMatrixAt(i, d.matrix); if (coloured) o.setColorAt(i, c); }
      o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true;
    },
  });
};
/** A painted surface: draw on a canvas. With `repeat` it tiles. The letters are Khmer and Latin, in the font "K". */
export const picture = (w: number, h: number, draw: (g: CanvasRenderingContext2D, random: () => number) => void, repeat?: [number, number]) => {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")!, rng(w * 31 + h * 7 + 5));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
};
/** Words painted in the middle of a picture. They shrink to fit. */
export const write = (g: CanvasRenderingContext2D, text: string, color: string, size: number, x = g.canvas.width / 2, y = g.canvas.height / 2, most = g.canvas.width * 0.88) => {
  PAINTED.add(text); text = tr(text);
  g.font = `${size}px K`; const w = g.measureText(text).width; if (w > most) g.font = `${(size * most) / w}px K`;
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, x, y);
};
