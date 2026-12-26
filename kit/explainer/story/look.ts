// The look of a 3D cartoon: rounded things under real light. Soft shadow, shine and sky light, and no lines drawn round anything.
// It takes the place of toon/look.ts and gives the same names, so places and props built for that one work here as they are.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";

const made = new Map<string, THREE.Material>();
const keep = <T extends THREE.Material>(key: string, make: () => T) => { if (!made.has(key)) made.set(key, make()); return made.get(key) as T; };
/** The material for a colour. */
export const paint = (color: string) => keep(`p${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.72 }));
/** A material with a picture on it. */
export const printed = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.75 });
/** See-through, for glass, water and cut-aways. */
export const clear = (color: string, opacity = 0.35) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, clearcoat: 1, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
/** The same colour in light and shade: a lamp, a flame, a painted line. */
export const bright = (color: string) => new THREE.MeshBasicMaterial({ color });
/** Cloth and hair: a soft edge of light, no shine. */
export const cloth = (color: string, map?: THREE.Texture) => { const make = () => new THREE.MeshPhysicalMaterial({ color, map: map ?? null, roughness: 0.82, sheen: 0.25, sheenRoughness: 0.55, sheenColor: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.35), side: THREE.DoubleSide }); return map ? make() : keep(`c${color}`, make); };
/** Skin: warm where the light grazes it, with a little shine. */
export const flesh = (color: string) => keep(`f${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.52, sheen: 0.55, sheenRoughness: 0.45, sheenColor: new THREE.Color(color).lerp(new THREE.Color("#ffd9c4"), 0.6), clearcoat: 0.12, clearcoatRoughness: 0.5, side: THREE.DoubleSide }));
/** Wet or polished: an eye, a tooth, a tear, glass beads. */
export const shiny = (color: string) => keep(`s${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide }));
/** Nothing has lines here; kept so that places made for the other look can ask for none. */
export const noInk = <T extends THREE.Object3D>(o: T): T => o;

/** What everything reflects: a blue sky, a pale horizon, a warm ground and a big soft lamp. */
const surroundings = (R: THREE.WebGLRenderer) => {
  const s = new THREE.Scene(), g = new THREE.SphereGeometry(50, 48, 32), a = g.attributes.position, c: number[] = [], up = new THREE.Color("#7fb8ee"), rim = new THREE.Color("#f6f1e4"), low = new THREE.Color("#c2b39c"), one = new THREE.Color();
  for (let i = 0; i < a.count; i++) { const y = a.getY(i) / 50; one.copy(rim).lerp(y > 0 ? up : low, Math.min(1, Math.abs(y) * 1.7)); c.push(one.r, one.g, one.b); }
  g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(11, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff3dc").multiplyScalar(7), side: THREE.DoubleSide })); lamp.position.set(-20, 27, 26); lamp.lookAt(0, 0, 0); s.add(lamp);
  return new THREE.PMREMGenerator(R).fromScene(s, 0.02).texture;
};

export function makeLook(R: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, W: number, H: number) {
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.VSMShadowMap; R.toneMapping = THREE.LinearToneMapping;   // a banner or a flag keeps the exact colours it has
  scene.background = new THREE.Color("#8fcdf0"); scene.fog = new THREE.Fog("#bfe3f2", 60, 330);
  scene.environment = surroundings(R); scene.environmentIntensity = 0.5;
  // A plain material reflects no sky, so some of the light comes this way for everything.
  scene.add(new THREE.HemisphereLight("#e6f1ff", "#cdbb9e", 0.55));
  const sun = new THREE.DirectionalLight("#fff1dc", 2.25), back = new THREE.DirectionalLight("#bfe0ff", 1.2); scene.add(sun, sun.target, back, back.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = 0.02; sun.shadow.bias = -0.0004; sun.shadow.blurSamples = 20;
  const composer = new EffectComposer(R, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 })); composer.setPixelRatio(1); composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, cam));
  // The darkness where things meet: under a chin, a hat brim, a foot.
  const near = new GTAOPass(scene, cam, W, H); near.blendIntensity = 0.85; near.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.4, thickness: 0.35, scale: 1.15, samples: 16 }); near.updatePdMaterial({ radius: 6, samples: 16 }); composer.addPass(near);
  composer.addPass(new OutputPass());
  return {
    dive: false, ink: "#17181c", title: "#ffbf24", number: "#ffbf24", outline: 0.2, glow: "",
    draw(focus: THREE.Vector3, _t: number) {
      // Shadows only where the camera looks, and finer the closer it is.
      const r = Math.min(45, Math.max(5, cam.position.distanceTo(focus) * 1.4)), s = sun.shadow.camera;
      Object.assign(s, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 60 + r * 3 }); s.updateProjectionMatrix(); sun.shadow.radius = Math.max(1.5, 26 / r);
      sun.target.position.copy(focus); sun.position.set(focus.x - 10, focus.y + 19, focus.z + 15);
      // One light from behind, which lifts everybody off the background.
      const away = focus.clone().sub(cam.position).setY(0).normalize(); back.target.position.copy(focus); back.position.copy(focus).addScaledVector(away, 14).add(new THREE.Vector3(6, 9, 0));
      composer.render();
    },
    over(_ctx: CanvasRenderingContext2D, _W: number, _H: number, _scale: number, _t: number, _at: { label?: string; number: number; since: number; coming: number }) {},
  };
}
