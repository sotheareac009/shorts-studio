// The page the renderer drives. This is the kit's host: it does the job Remotion's `Bridge.tsx` did upstream,
// without Remotion, React or react-three-fiber, so a frame costs one function call in a headless browser
// instead of a React render inside a bundler.
//
// The post chain is the upstream one, in the upstream order, because every pixel value in it was measured
// against the reference frames:
//   RenderPass -> InkPass (world ink lines, its own pass, before the blur so lines blur with what they belong to)
//     -> lens blur pre + main (thin-lens DOF, per shot from `dofAt`)
//     -> bloom (emissive only, after the blur so glows defocus with their source)
//     -> NEUTRAL tone mapping -> colour grade (display-referred, so it comes last), MSAA 4, HalfFloat buffers.
//
// Two things the page owns rather than the engine:
//   - the crossfade. A place change stacks the next shot over the current one for a few frames. Upstream that was
//     a second canvas at `opacity`; here both shots are drawn into one 2D canvas, which is also what gets encoded,
//     so a frame is one JPEG whatever it is made of.
//   - the white flash on the hook's time jump.
//
// Every parameter is specified at 1080x1920 and scales with the output, so `?scale=0.5` stills match the full render.
import * as THREE from "three";
import { BlendFunction, BloomEffect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { World, loadKit } from "./world";
import { InkPass, noInkFallback } from "./ink";
import { LensBlur, GrainEffect } from "./lensblur";
import { GradeEffect, GRADES, GRADE_STRENGTH, gradeFor } from "./grade";
import { TOTAL, FLASH_AT, SHOTS, layersAt, dofAt } from "./story";

const WIDE = 1080, TALL = 1920;
const params = new URLSearchParams(location.search);
const scale = Number(params.get("scale") ?? 1) || 1;
const grainOn = params.get("grain") === "1"; // the reference measures no grain, and it quadruples the file size
const W = Math.round(WIDE * scale), H = Math.round(TALL * scale);

// ---------------- canvases ----------------
// `gl` is the WebGL drawing buffer; `out` is what the renderer photographs. They are separate because a frame can
// hold two shots and a flash, and because reading a composited 2D canvas is reliable in headless Chromium.
const gl = document.createElement("canvas");
gl.width = W; gl.height = H;
const out = document.getElementById("out") as HTMLCanvasElement;
out.width = W; out.height = H;
const ctx = out.getContext("2d", { alpha: false })!;

const renderer = new THREE.WebGLRenderer({
  canvas: gl,
  antialias: false,       // the composer does MSAA 4 on its own buffers
  stencil: false,
  alpha: true,
  powerPreference: "high-performance",
  preserveDrawingBuffer: true, // the 2D canvas reads this buffer after each pass
});
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping; // ToneMappingEffect does it, in the chain, where it was measured
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, W / H, 0.2, 1500);

/** Bloom for emissive sources only. Its MIP chain always starts at half of 1080x1920 whatever the output size, so
 *  the glow keeps the same size relative to the frame at 540, 1080 and 1440 widths. ADD blend is HDR-safe. */
const makeBloom = () => {
  const b = new BloomEffect({ blendFunction: BlendFunction.ADD, intensity: 0.5, luminanceThreshold: 1.0, luminanceSmoothing: 0.2, mipmapBlur: true, levels: 6, radius: 0.6 });
  const mip = b.mipmapBlurPass;
  const setSize = mip.setSize.bind(mip);
  mip.setSize = (w: number, h: number) => setSize(Math.round((1920 * w) / Math.max(h, 1)), 1920);
  return b;
};

const ink = new InkPass(scene, camera);
const lens = new LensBlur({ maxCoC: 24, nearScale: 1.2 });
const bloom = makeBloom();
const tone = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });
const grade = new GradeEffect(GRADES.day, GRADE_STRENGTH.day);
const grain = new GrainEffect({ amount: 0.025, cellPx: 1.5 });

const composer = new EffectComposer(renderer, { multisampling: 4, frameBufferType: THREE.HalfFloatType });
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(ink);
// The two blur stages and the bloom are convolution effects: each one has to be its own pass, because a
// convolution reads its neighbours and so cannot be merged into a shared fragment shader. Upstream's React
// composer split them the same way without saying so; only the last group really merges.
composer.addPass(new EffectPass(camera, lens.pre));
composer.addPass(new EffectPass(camera, lens.main));
composer.addPass(new EffectPass(camera, bloom));
composer.addPass(new EffectPass(camera, tone, ...(grainOn ? [grade, grain] : [grade])));

const fwd = new THREE.Vector3(), fpt = new THREE.Vector3();
let world: World | null = null;

/** Pose the world for one shot at one frame and run the whole chain. Pure in (id, f): the same pair always
 *  gives the same pixels, which is what lets a render resume mid-way and still match. */
const drawShot = (id: number, f: number) => {
  const w = world!;
  const target = w.update(id, f, camera, scene);
  noInkFallback(w.root);
  // thin-lens focus: distance along the view axis to the shot's focus point (default: the camera's look target)
  const d = dofAt(f);
  camera.getWorldDirection(fwd);
  if (d.focus) fpt.set(...d.focus(f)); else fpt.copy(target);
  lens.focus = Math.max(0.3, fpt.sub(camera.position).dot(fwd));
  lens.cInf = d.cInf;
  gradeFor(grade, SHOTS[id - 1].light);
  grain.seed = f; // deterministic per frame: the same frame always gets the same grain
  composer.render();
};

const renderFrame = (f: number) => {
  ctx.fillStyle = "#cfe3f2"; // shows only where the sky does not reach
  ctx.fillRect(0, 0, W, H);
  for (const layer of layersAt(f)) {
    drawShot(layer.id, f);
    ctx.globalAlpha = layer.alpha;
    ctx.drawImage(gl, 0, 0);
  }
  ctx.globalAlpha = 1;
  const flash = f >= FLASH_AT && f < FLASH_AT + 4 ? [1, 0.75, 0.45, 0.2][f - FLASH_AT] : 0;
  if (flash > 0) {
    ctx.globalAlpha = flash;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }
};

declare global {
  interface Window {
    ready: Promise<void>;
    renderFrame: (f: number) => void;
    frameJPEG: (f: number, quality?: number) => string;
    TOTAL: number;
    SHOTS: typeof SHOTS;
    inkDebug: (mode: number) => void;
  }
}

window.TOTAL = TOTAL;
window.SHOTS = SHOTS;
window.renderFrame = renderFrame;
window.frameJPEG = (f, quality = 0.95) => { renderFrame(f); return out.toDataURL("image/jpeg", quality); };
window.inkDebug = (mode) => { ink.debug = mode; };
// `ready` resolves once the prop models are in and frame 0 has been through the whole chain, so the first frame
// the renderer asks for is not also the first frame that compiles every shader.
window.ready = loadKit().then((kit) => {
  world = new World(kit);
  scene.add(world.root);
  renderFrame(0);
});
