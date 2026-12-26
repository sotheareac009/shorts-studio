// The dark "look inside" look: real metal and paint in a black studio, with glowing light, diving from big to small.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BlendFunction, BloomEffect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";

export const BACK = "#04060a", GREEN = "#3df5c8", AMBER = "#ffb547", STEEL = "#aeb6c0", DARK = "#1b2028";
const made = new Map<string, THREE.Material>();
const keep = <T extends THREE.Material>(key: string, make: () => T) => { if (!made.has(key)) made.set(key, make()); return made.get(key) as T; };
/** Brushed metal. `rough` 0.15 is chrome, 0.5 is cast iron. */
export const metal = (color = STEEL, rough = 0.32) => keep(`m${color}${rough}`, () => new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: rough }));
/** Glossy paint, as on a tank or a car. */
export const gloss = (color = "#c8202b") => keep(`g${color}`, () => new THREE.MeshPhysicalMaterial({ color, metalness: 0.25, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.12 }));
/** Rubber, wood, skin, earth, cloth: anything that does not shine. */
export const dull = (color = "#14161a", rough = 0.75) => keep(`d${color}${rough}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough }));
/** What a plain colour word gives: a soft shine. */
export const paint = (color: string) => keep(`p${color}`, () => new THREE.MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.45 }));
/** Light itself. `strength` over 1 glows; 2 is a lamp, 6 is a spark. Small things only, or the picture washes out. */
export const glow = (color = GREEN, strength = 1.6, opacity = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: THREE.DoubleSide });
/** Glass: seen through, with an edge. */
export const glass = (color = "#9fe9ff", opacity = 0.12) => new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.05, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
/** A material with a picture on it. */
export const printed = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
/** Make everything in `o` fade: 1 is solid, 0.1 is an x-ray. Its materials become its own, so nothing else fades with it. */
export const xray = (o: THREE.Object3D) => {
  const all: THREE.Material[] = [];
  o.traverse((m) => { const one = m as THREE.Mesh; if (!one.isMesh) return; const mine = (one.material as THREE.Material).clone(); one.material = mine; mine.transparent = true; mine.userData.full = mine.opacity; all.push(mine); });
  return (solid: number) => { for (const m of all) { m.opacity = m.userData.full * solid; m.depthWrite = m.opacity > 0.995; } o.visible = solid > 0.01; };
};

export function makeLook(R: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, W: number, H: number) {
  R.toneMapping = THREE.NoToneMapping;
  scene.background = new THREE.Color(BACK); scene.fog = new THREE.FogExp2(BACK, 0.018);
  scene.environment = new THREE.PMREMGenerator(R).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
  scene.add(new THREE.AmbientLight("#ffffff", 0.22));
  const key = new THREE.DirectionalLight("#ffffff", 2), rim = new THREE.DirectionalLight("#6fb7ff", 0.9); key.position.set(6, 10, 5); rim.position.set(-7, 4, -6); scene.add(key, rim);
  const composer = new EffectComposer(R, { multisampling: 4, frameBufferType: THREE.HalfFloatType }); composer.setSize(W, H);
  const bloom = new BloomEffect({ blendFunction: BlendFunction.ADD, intensity: 0.75, luminanceThreshold: 0.9, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.7 });
  // The glow is as wide in a small still as in the film.
  const mip = (bloom as unknown as { mipmapBlurPass: { setSize(w: number, h: number): void } }).mipmapBlurPass, size = mip.setSize.bind(mip); mip.setSize = (w, h) => size(Math.round((1920 * w) / Math.max(h, 1)), 1920);
  composer.addPass(new RenderPass(scene, cam)); composer.addPass(new EffectPass(cam, bloom)); composer.addPass(new EffectPass(cam, new VignetteEffect({ darkness: 0.5, offset: 0.3 }), new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL })));
  return {
    dive: true, ink: BACK, title: "#f4f6f8", number: AMBER, outline: 0.12, glow: "rgba(61,245,200,0.35)",
    draw(_focus: THREE.Vector3, _t: number) { composer.render(); },
    over(ctx: CanvasRenderingContext2D, W: number, H: number, scale: number, _t: number, { label, number, since, coming }: { label?: string; number: number; since: number; coming: number }) {
      const shade = ctx.createLinearGradient(0, 0, 0, H); shade.addColorStop(0, "rgba(4,6,10,0.55)"); shade.addColorStop(0.16, "rgba(4,6,10,0)"); shade.addColorStop(0.62, "rgba(4,6,10,0)"); shade.addColorStop(1, "rgba(4,6,10,0.75)"); ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
      if (label) { const p = Math.min(1, Math.max(0, (since - 0.15) / 0.4)), x = (64 - (1 - p) * 24) * scale; ctx.save(); ctx.globalAlpha = p; ctx.textBaseline = "middle"; ctx.fillStyle = GREEN; ctx.font = `${40 * scale}px K`; ctx.fillText(String(number).padStart(2, "0"), x, 142 * scale); ctx.fillStyle = "#e6ebf1"; ctx.font = `${50 * scale}px K`; ctx.fillText(label, x + 74 * scale, 142 * scale); ctx.restore(); }
      const flash = coming > 0 ? Math.exp(-Math.pow(since / 0.09, 2)) * 0.5 : 0;
      if (flash > 0.01) { const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, H * 0.6); g.addColorStop(0, `rgba(225,255,245,${flash})`); g.addColorStop(0.35, `rgba(61,245,200,${flash * 0.45})`); g.addColorStop(1, "rgba(4,6,10,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    },
  };
}
