// The bright cartoon look: flat steps of colour, black ink lines, sun and blue sky.
import * as THREE from "three";
import { EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { InkPass, NOINK } from "./ink";

const steps = new THREE.DataTexture(new Uint8Array([150, 205, 255, 255]), 4, 1, THREE.RedFormat);
steps.minFilter = steps.magFilter = THREE.NearestFilter; steps.needsUpdate = true;
const made = new Map<string, THREE.MeshToonMaterial>();
/** The material for a colour. */
export const paint = (color: string) => { let m = made.get(color); if (!m) made.set(color, (m = new THREE.MeshToonMaterial({ color, gradientMap: steps }))); return m; };
/** A material with a picture on it. */
export const printed = (map: THREE.Texture) => new THREE.MeshToonMaterial({ color: "#ffffff", gradientMap: steps, map });
/** See-through, for glass, water and cut-aways. */
export const clear = (color: string, opacity = 0.35) => new THREE.MeshToonMaterial({ color, gradientMap: steps, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
/** The same colour in light and shade: a lamp, a flame, a painted line. */
export const bright = (color: string) => new THREE.MeshBasicMaterial({ color });
/** For grass, dust and other small stuff that lines would turn into scribble. */
export const noInk = <T extends THREE.Object3D>(o: T): T => { o.traverse((m) => m.layers.set(NOINK)); return o; };

export function makeLook(R: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, W: number, H: number) {
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap;
  scene.background = new THREE.Color("#8fcdf0"); scene.fog = new THREE.Fog("#bfe3f2", 60, 330); cam.layers.enable(NOINK);
  scene.add(new THREE.HemisphereLight("#e8f4ff", "#c9d8a8", 1.55));
  const sun = new THREE.DirectionalLight("#fff4dc", 2.3); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = 0.03; scene.add(sun, sun.target);
  const composer = new EffectComposer(R, { multisampling: 4, frameBufferType: THREE.HalfFloatType }); composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, cam));
  composer.addPass(new InkPass(scene, cam, { widthNear: 5.2, widthFar: 2.6, distNear: 4, distFar: 70, color: "#17181c", fadeNear: 120, fadeFar: 300 }));
  composer.addPass(new EffectPass(cam, new ToneMappingEffect({ mode: ToneMappingMode.LINEAR })));
  return {
    dive: false, ink: "#17181c", title: "#ffbf24", number: "#ffbf24", outline: 0.2, glow: "",
    draw(focus: THREE.Vector3, _t: number) {
      // Shadows only where the camera looks, and finer the closer it is.
      const r = Math.min(45, Math.max(6, cam.position.distanceTo(focus) * 1.5)), s = sun.shadow.camera;
      Object.assign(s, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 60 + r * 3 }); s.updateProjectionMatrix();
      sun.target.position.copy(focus); sun.position.set(focus.x - 9, focus.y + 22, focus.z + 13);
      composer.render();
    },
    over(_ctx: CanvasRenderingContext2D, _W: number, _H: number, _scale: number, _t: number, _at: { label?: string; number: number; since: number; coming: number }) {},
  };
}
