#!/usr/bin/env node
// Photograph the page, one frame at a time.
//
//   node tools/render.mjs frames 0-599            every frame of a 20 s short
//   node tools/render.mjs stills/a 5,40,120 --scale 0.5   a few stills, half size, for the look check
//
// The page is a pure function of the frame number, so this can stop and start: with RESUME=1 a frame whose JPEG is
// already on disk is skipped, which is what makes a long render survive a laptop lid.
//
// Chromium runs on SwiftShader (CPU WebGL). That is the only reliable way to get WebGL in a headless browser on a
// machine with no display, and it costs about 3-10 s a frame at 1080x1920.
//
// DRAW_ON=gpu asks for the graphics chip instead: about 0.1 s a frame on an Apple chip, and the same picture to the
// eye (45 dB PSNR against SwiftShader). It falls back to the CPU by itself when the chip cannot be had.
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat, rename, rm } from "node:fs/promises";
import { join, extname, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(here, "..", "web");

const [outArg, specArg, ...rest] = process.argv.slice(2);
if (!outArg || !specArg) {
  console.error("usage: render.mjs <out dir> <frames, e.g. 0-599 or 5,40,120> [--scale 0.5] [--quality 0.95]");
  process.exit(2);
}
const flag = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i === -1 ? fallback : Number(rest[i + 1]);
};
const scale = flag("scale", 1);
const quality = flag("quality", 0.95);
const outDir = resolve(process.cwd(), outArg);

/** "0-599" or "5,40,120" or a mix of both, in the order given. */
const parseFrames = (spec) =>
  spec.split(",").flatMap((part) => {
    const span = part.trim().match(/^(\d+)-(\d+)$/);
    if (!span) return [Number(part.trim())];
    const [, a, b] = span;
    const from = Number(a), to = Number(b);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }).filter((n) => Number.isInteger(n) && n >= 0);

const frames = parseFrames(specArg);
if (!frames.length) { console.error("no frames asked for"); process.exit(2); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".glb": "model/gltf-binary", ".png": "image/png", ".jpg": "image/jpeg" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
  const file = join(webDir, path === "/" ? "index.html" : path);
  if (!resolve(file).startsWith(webDir)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const port = server.address().port;

await mkdir(outDir, { recursive: true });
const name = (f) => join(outDir, `f${String(f).padStart(4, "0")}.jpg`);
const done = async (f) => { try { return (await stat(name(f))).size > 0; } catch { return false; } };

const todo = process.env.RESUME === "1"
  ? (await Promise.all(frames.map(async (f) => (await done(f)) ? null : f))).filter((f) => f !== null)
  : frames;
if (!todo.length) { console.log("every frame is already on disk"); server.close(); process.exit(0); }

const CPU = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--use-gl=angle"];
const GPU = [`--use-angle=${{ darwin: "metal", win32: "d3d11" }[process.platform] ?? "gl"}`, "--ignore-gpu-blocklist", "--enable-gpu"];
/** A browser really drawing on the graphics chip, or nothing. */
const onGpu = async () => {
  const b = await chromium.launch({ args: GPU }).catch(() => null);
  if (!b) return null;
  const p = await b.newPage();
  const chip = await p.evaluate(() => {
    const g = document.createElement("canvas").getContext("webgl2");
    const x = g?.getExtension("WEBGL_debug_renderer_info");
    return x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : "";
  }).catch(() => "");
  await p.close();
  if (chip && !/swiftshader|llvmpipe|software|basic render/i.test(chip)) return b;
  await b.close();
  return null;
};
const gpu = process.env.DRAW_ON === "gpu" ? await onGpu() : null;
if (process.env.DRAW_ON === "gpu") console.log(gpu ? "drawing on the graphics chip" : "no graphics chip to draw on; using the processor");
const browser = gpu ?? await chromium.launch({ args: CPU });
const page = await browser.newPage({ viewport: { width: 1080, height: 1080 } });
const trouble = [];
const missing = new Set();
const note = (what) => { trouble.push(what); console.error(what); };
page.on("pageerror", (e) => note(String(e)));
page.on("console", (m) => { if (/Context Lost/.test(m.text())) note("the graphics chip dropped the page"); });
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) note(m.text()); });
// A prop model that is not on disk is not trouble: the world catches it and leaves that prop out. Worth one
// line at the end so a missing set piece is not a mystery, but never a reason to stop a render.
page.on("requestfailed", (r) => missing.add(r.url()));
page.on("response", (r) => { if (r.status() === 404) missing.add(r.url()); });

await page.goto(`http://127.0.0.1:${port}/index.html?scale=${scale}`, { waitUntil: "load" });
await page.waitForFunction("window.ready !== undefined", null, { timeout: 60_000 })
  .catch(() => { throw new Error("the page never finished loading" + (trouble.length ? ":\n" + trouble.join("\n") : " and said nothing about why")); });
await page.evaluate("window.ready");
if (trouble.length) { console.error("the page reported trouble before the first frame:\n" + trouble.join("\n")); await browser.close(); server.close(); process.exit(1); }

if (missing.size) console.log(`${missing.size} prop model(s) are not on disk; the world leaves them out`);
const total = await page.evaluate("window.TOTAL");
const size = await page.evaluate(() => { const c = document.getElementById("out"); return `${c.width}x${c.height}`; });
console.log(`${todo.length} frame(s) to make, of ${total} in the film, at ${size}`);

const began = Date.now();
for (const [i, f] of todo.entries()) {
  const url = await page.evaluate(([frame, q]) => window.frameJPEG(frame, q), [f, quality]);
  // Under another name first: a frame cut short by a stop would be skipped as finished by RESUME.
  await writeFile(`${name(f)}.part`, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  await rename(`${name(f)}.part`, name(f));
  const per = (Date.now() - began) / (i + 1) / 1000;
  const left = Math.round((per * (todo.length - i - 1)) / 60);
  console.log(`frame ${f} (${i + 1}/${todo.length}) ${per.toFixed(1)}s each, about ${left} min left`);
  if (trouble.length) { console.error("the page reported trouble:\n" + trouble.join("\n"));
    // Told a moment late, so the frame before may be blank as well.
    for (const g of todo.slice(Math.max(0, i - 1), i + 1)) await rm(name(g), { force: true });
    break;
  }
}

await browser.close();
server.close();
if (trouble.length) process.exit(1);
console.log(`done in ${Math.round((Date.now() - began) / 1000)}s`);
