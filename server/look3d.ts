/**
 * The people of a 3D cartoon: the same list of choices as in a 2D animation, built in the round.
 *
 * kit/explainer/story/who.ts builds them. Because the choices are the same ones, somebody designed for a 2D animation
 * can walk into a 3D cartoon as they are.
 */
import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { CARTOON_KIT, KIT_3D } from "./config.ts";
import type { Look } from "./cutoutLook.ts";

/** The channel's own man in the round. `PU_MAO` in who.ts is the same, and a test holds the two together. */
export const PU_MAO_3D: Look = {
  sex: "man", build: "adult", skin: "#c9813f", hair: "short", hairColour: "#241326", top: "#1f6fd0", bottom: "#262444", bottomKind: "trousers",
  shoes: "#17304a", straw: "#efdcae", hatFlag: true, krama: "#cf3a22", mustache: true,
};

/** Somebody as a file of a film: web/hero.ts, or web/cast_<who>.ts. */
export const lookFile = (look: Look): string =>
  `// Drawn already: use it exactly as it is.\nimport type { Look } from "./who";\n\nexport const HERO: Look = ${JSON.stringify(look, null, 1)};\n`;

const GPU = [`--use-angle=${({ darwin: "metal", win32: "d3d11" } as Record<string, string>)[process.platform] ?? "gl"}`, "--ignore-gpu-blocklist", "--enable-gpu"];
const CPU = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

/** One picture of somebody in the round, as a data URL. */
export async function drawLook3d(look: Look): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "round-look-"));
  try {
    const web = path.join(dir, "web");
    await mkdir(web);
    await mkdir(path.join(dir, "work"));
    for (const from of ["common", "toon", "story"])
      for (const name of (await readdir(path.join(KIT_3D, from))).filter((n) => n.endsWith(".ts"))) await copyFile(path.join(KIT_3D, from, name), path.join(web, name));
    await writeFile(path.join(dir, "work", "phrases.json"), JSON.stringify({ duration: 1, frames: 30, phrases: [{ text: "", start: 0, end: 1 }] }));
    await writeFile(path.join(dir, "work", "words.json"), "{}");
    await writeFile(path.join(web, "whose.ts"), `import type { Look } from "./who";\nexport const WHO: Look = ${JSON.stringify(look)};\n`);
    const out = path.join(dir, "page.js");
    await new Promise<void>((resolve, reject) => {
      const child = spawn(path.join(CARTOON_KIT, "node_modules", ".bin", "esbuild"), [path.join(web, "portrait.ts"), "--bundle", `--outfile=${out}`, "--log-level=error"], {
        env: { ...process.env, NODE_PATH: path.join(CARTOON_KIT, "node_modules") }, stdio: ["ignore", "ignore", "pipe"],
      });
      let trouble = "";
      child.stderr.on("data", (d) => (trouble += d));
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`The character could not be put together: ${trouble.trim().slice(0, 300)}`))));
    });
    const code = await readFile(out, "utf8");
    // The graphics chip takes a moment. A computer that will not lend it draws the same picture on its processor.
    const shot = (await photograph(code, GPU).catch(() => undefined)) ?? (await photograph(code, CPU));
    if (!shot) throw new Error("The character could not be drawn.");
    return shot;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function photograph(code: string, args: string[]): Promise<string | undefined> {
  const browser: Browser = await chromium.launch({ args, timeout: 30_000 });
  const stop = setTimeout(() => void browser.close(), 40_000);
  try {
    const page = await (await browser.newContext({ offline: true })).newPage();
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: code });
    return (await page.evaluate("window.shot")) as string | undefined;
  } finally {
    clearTimeout(stop);
    await browser.close().catch(() => {});
  }
}
