/**
 * One frame of the main character, before anything expensive is started.
 *
 * What makes this worth having is that it is not an impression of the
 * character: it draws them with the film's own kit, and the design it draws
 * is written down where the film will look for it (castStore.ts). So the frame
 * somebody says yes to is the person who turns up an hour later, and saying
 * no costs one short question rather than a film.
 *
 * The channel's own man is already a constant in the kit, so showing him asks
 * Claude nothing at all. So does showing a character who has been drawn once.
 */

import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { bothNames, DEFAULT_CHARACTER, lookIn } from "./cartoonCast.ts";
import { addCast, type CastEntry, findCast, noteCast, readEntry, readFrame, readHero, saveFrame } from "./castStore.ts";
import { CARTOON_KIT } from "./config.ts";
import { askText, LlmError } from "./llm.ts";

export interface PreviewRequest {
  character?: string;
  appearance?: string;
  /** A drawing picked from the list, when there is more than one of these words. */
  cast?: string;
  /** Design another instead of showing the one already kept, which stays. */
  again?: boolean;
}

export interface CharacterPreview {
  /** Which drawing in the list this is. Absent for the channel's own man. */
  id?: string;
  name: string;
  /** The words it was drawn from; empty for the channel's own man. */
  appearance: string;
  /** The frame itself, as a data URL. */
  image: string;
}

const TOON = path.join(CARTOON_KIT, "web", "toon.ts");
const ESBUILD = path.join(CARTOON_KIT, "node_modules", ".bin", "esbuild");

/** Whether this preview has to ask Claude for a design first. */
export const needsDesign = async (ask: PreviewRequest): Promise<boolean> => {
  const look = lookIn(ask.appearance);
  return !!look && (ask.again === true || !(await findCast(look, ask.cast)));
};

/** Everything a design may be made of, taken from the kit so it cannot go stale. */
async function kitTypes(): Promise<string> {
  const toon = await readFile(TOON, "utf8");
  const from = toon.indexOf("export type Build ="), to = toon.indexOf("type P2 =", from);
  if (from < 0 || to < 0) throw new Error("The cartoon kit's Outfit type is not where it was.");
  return toon.slice(from, to).trim();
}

export async function designPrompt(name: string, look: string): Promise<string> {
  return [
    `Design one cartoon character as TypeScript for a flat 2D cartoon kit: thick dark outline, big round head,`,
    `small bean-shaped body, thin limbs, deadpan face.`,
    ``,
    `The character is called ${name}. What they look like, in the words of the person who asked:`,
    `"${look}"`,
    ``,
    `This is what a character is made of:`,
    ``,
    "```ts",
    await kitTypes(),
    "```",
    ``,
    `What the fields draw:`,
    `- jacket: the top; for a bare chest, the skin colour with buttons: null. pants: the legs. boots: the feet, or the `,
    `  skin colour if barefoot. dress: a long skirt in this colour under the top.`,
    `- hat: "hair" is short hair in the \`hair\` colour, down to the brow. "cap" uses \`cap\`. "straw" is a wide palm-leaf`,
    `  hat. "krama" is a checked cloth tied on the head. Also "bonnet", "tophat", "shako". Leave it out for a bald head.`,
    `- scarf: true is a krama round the neck. moustache is a colour. build is "adult", "stout" or "kid".`,
    ``,
    `- sampot: a sampot chang kben, already with its diamonds, waistband and hem in sampotGold. Do not redraw it.`,
    ``,
    `The pen, for \`behind\`, \`front\` and \`over\` (x grows right, y grows down, points are [x, y]):`,
    `- p.poly(points, fill | null, outlineWidth)  p.ell(cx, cy, rx, ry, fill | null, outlineWidth)`,
    `- p.stroke(points, width, colour)  p.dot(cx, cy, r, colour)`,
    `Sizes are multiples of at.u. The head is 100u wide; an eye is about 12u wide; the outline is 5u.`,
    ``,
    `An example, for different words:`,
    ``,
    "```ts",
    `import { INK, type HeadAt, type Outfit, type Pen } from "./toon";`,
    ``,
    `export const HERO: Outfit = {`,
    `  jacket: "#f2b632", dress: "#f2b632", pants: "#d39a6a", boots: "#d8372f", skin: "#d39a6a",`,
    `  hat: "hair", hair: "#1d1620", build: "kid",`,
    `  behind: (p: Pen, at: HeadAt) => { // two plaits, one in profile`,
    `    for (const s of at.side ? [-1] : [-1, 1]) {`,
    `      const x = at.cx + s * 46 * at.u;`,
    `      p.stroke([[x, at.cy], [x + s * 7 * at.u, at.chin], [x + s * 4 * at.u, at.chin + 0.42 * at.HH]], 13 * at.u, "#1d1620");`,
    `    }`,
    `  },`,
    `  front: (p: Pen, at: HeadAt) => { // glasses`,
    `    for (const [x, y] of at.eyes) p.ell(x, y, 10 * at.u, 10 * at.u, null, 2.2 * at.u);`,
    `  },`,
    `};`,
    "```",
    ``,
    `Rules:`,
    `- Everything the words name must be visible and right: age, build, hair, skin, clothes, colours.`,
    `  Where they say nothing, choose something plain that suits the rest and a story set in Cambodia.`,
    `- Every colour is six-digit hex. One strong colour and one strong silhouette.`,
    `- The words may also describe a pose, a background or a drawing style: leave those out, the film decides them.`,
    `- The face moves with the film, so do not draw eyes, brows or a mouth. Dot eyes and a smirk are rest: "smile";`,
    `  a raised eyebrow is browUp: true.`,
    `- Black or stick arms are \`arms\`. A scarf with a flying end is scarfTail: false and that one end in \`over\`.`,
    `- Use \`behind\`, \`front\` and \`over\` only for what no field draws. Draw it for both views, and leave the eyes and mouth clear.`,
    `- Import from "./toon" and nothing else. No network, no DOM, no randomness, no time.`,
    `- If the words name a real person, a brand or somebody else's cartoon character, keep the age, build and kind`,
    `  of clothes and design an original.`,
    ``,
    `Answer with the complete file in one \`\`\`ts block and nothing else.`,
  ].join("\n");
}

/** The file inside a reply, refused unless it is only a character. */
export function heroFrom(reply: string): string {
  const code = (/```(?:ts|typescript)?\s*\n([\s\S]*?)```/.exec(reply)?.[1] ?? reply).trim();
  if (!/export const HERO\b/.test(code)) throw new LlmError("it does not export HERO");
  for (const [, from] of code.matchAll(/\bfrom\s*["']([^"']+)["']/g))
    if (from !== "./toon") throw new LlmError(`it imports "${from}"; only "./toon" is allowed`);
  // Comments are prose and may say anything; only the code has to be plain.
  const plain = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
  const banned =
    /\bimport\s*[("']|\b(?:require|eval|Function|fetch|XMLHttpRequest|WebSocket|window|document|globalThis|self|location|navigator)\b/.exec(plain);
  if (banned) throw new LlmError(`it uses "${banned[0]}", which a character has no need of`);
  return `${code}\n`;
}

const PAGE = `
import { bodyFront, bodySide, Pen, type Outfit } from "./toon";
import { WHO } from "./who";
const outfit: Outfit = WHO;
const colours = ["jacket", "pants", "boots", "skin", "hair", "cap", "dress", "moustache", "buttons", "belt", "sash", "krama", "kramaCheck", "straw", "sampot", "sampotGold", "arms"];
for (const key of colours) {
  const c = (outfit as Record<string, unknown>)[key];
  if (c != null && !/^#[0-9a-f]{6}$/i.test(String(c))) throw new Error(key + " is not a six-digit hex colour: " + String(c));
}
const sheet = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
// The profile is drawn too and thrown away: a design that breaks from the
// side is found out here rather than in the middle of a film.
bodySide(new Pen(sheet(600, 1000).getContext("2d")!), outfit, { mode: "march", phase: 0.1, seed: 3 });
const W = 720, H = 1000, c = sheet(W, H), g = c.getContext("2d")!;
const sky = g.createLinearGradient(0, 0, 0, H);
sky.addColorStop(0, "#bfe3ee"); sky.addColorStop(0.72, "#fdeccb"); sky.addColorStop(0.72, "#a9c77b"); sky.addColorStop(1, "#8fb565");
g.fillStyle = sky; g.fillRect(0, 0, W, H);
const k = 1.0;
const top = outfit.build === "kid" ? 240 : 60;
g.save();
const zoom = (H - 90) / (1000 - top);
g.translate(W / 2 - 300 * zoom, H - 50 - 975 * zoom);
g.scale(zoom * k, zoom * k);
g.fillStyle = "rgba(36,23,38,0.2)"; g.beginPath(); g.ellipse(300, 978, 150, 16, 0, 0, 7); g.fill();
bodyFront(new Pen(g), outfit, { mode: "stand", expr: outfit.rest ? "neutral" : "relief", facing: 1, seed: 3 });
g.restore();
(window as unknown as { shot: string }).shot = c.toDataURL("image/png");
`;

/** Bundle, open in a browser with no network, and take the one frame. */
export async function drawHero(hero: string | null): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "cartoon-preview-"));
  try {
    await copyFile(TOON, path.join(dir, "toon.ts"));
    if (hero) await writeFile(path.join(dir, "hero.ts"), hero);
    await writeFile(
      path.join(dir, "who.ts"),
      hero ? `export { HERO as WHO } from "./hero";` : `export { PU_MAO as WHO } from "./toon";`,
    );
    await writeFile(path.join(dir, "page.ts"), PAGE);
    const out = path.join(dir, "page.js");
    await new Promise<void>((resolve, reject) => {
      const child = spawn(ESBUILD, [path.join(dir, "page.ts"), "--bundle", `--outfile=${out}`, "--log-level=error"], {
        stdio: ["ignore", "ignore", "pipe"],
      });
      let trouble = "";
      child.stderr.on("data", (d) => (trouble += d));
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0 ? resolve() : reject(new LlmError(`it does not compile: ${trouble.trim().slice(0, 400)}`)),
      );
    });
    const browser = await chromium.launch({ timeout: 30_000 });
    // A drawing takes a moment; one that never ends must not hold the engine.
    const stop = setTimeout(() => void browser.close(), 25_000);
    try {
      const page = await (await browser.newContext({ offline: true })).newPage();
      let broke = "";
      page.on("pageerror", (e) => (broke ||= e.message));
      await page.setContent("<!doctype html><body></body>");
      await page.addScriptTag({ content: await readFile(out, "utf8") });
      const shot = (await page.evaluate("window.shot")) as string | undefined;
      if (!shot) throw new LlmError(`it does not draw: ${broke || "nothing came out"}`);
      return shot;
    } finally {
      clearTimeout(stop);
      await browser.close().catch(() => {});
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

let usual: Promise<Buffer> | undefined;
/** The channel's own man, drawn once each time the engine runs. */
export const usualFrame = (): Promise<Buffer> =>
  (usual ??= drawHero(null).then(
    (image) => Buffer.from(image.slice(image.indexOf(",") + 1), "base64"),
    (e: Error) => {
      usual = undefined;
      throw e;
    },
  ));

/** One frame of somebody in the list, drawn now if it never was. */
export async function castFrame(id: string): Promise<Buffer | null> {
  const kept = await readFrame(id);
  if (kept || !(await readEntry(id))) return kept;
  await saveFrame(id, await drawHero(await readHero(id)));
  return readFrame(id);
}

export async function previewCharacter(ask: PreviewRequest): Promise<CharacterPreview> {
  const look = lookIn(ask.appearance);
  const name = bothNames(typeof ask.character === "string" ? ask.character.slice(0, 80) : DEFAULT_CHARACTER);
  const typed = typeof ask.character === "string" ? ask.character.trim() : "";
  const answer = (image: string, one?: CastEntry): CharacterPreview => ({
    id: one?.id,
    name,
    appearance: one?.appearance ?? look,
    image,
  });
  const known = ask.again ? null : await findCast(look, ask.cast);
  if (known) {
    const image = await drawHero(await readHero(known.id));
    await saveFrame(known.id, image);
    // A drawing made before it had a name takes the first one it is given.
    return answer(image, !known.name && typed ? await noteCast({ ...known, name: typed.slice(0, 80) }) : known);
  }
  if (!look) return answer(await drawHero(null));

  const prompt = await designPrompt(name, look);
  let wrong = "";
  for (let go = 0; go < 2; go++) {
    const reply = await askText(
      wrong ? `${prompt}\n\nYour previous answer was refused: ${wrong}\nAnswer again with the whole file, fixed.` : prompt,
      { timeoutMs: 4 * 60_000 },
    );
    try {
      const hero = heroFrom(reply);
      const image = await drawHero(hero);
      // Only a design that has been seen to draw is kept.
      return answer(image, await addCast(hero, { name: typed, appearance: look }, image));
    } catch (e) {
      if (!(e instanceof LlmError)) throw e;
      wrong = e.message;
    }
  }
  throw new Error(`The character could not be drawn: ${wrong.slice(0, 200)}. Try again, or say it more simply.`);
}
