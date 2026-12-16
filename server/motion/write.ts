/**
 * Writing a motion script.
 *
 * A motion scene is not a narrated picture, it is a slide with a point. The
 * narration is what is said; the headline is the three or four words that
 * stay on screen while it is said; the pills are the things the viewer should
 * take away; the drawing is the one object the scene is about. They are four
 * different lengths of the same idea and a model will happily make them the
 * same sentence, so the prompt asks for each of them separately and says what
 * each is for.
 *
 * The drawings are named, not described. There is no image model here — a
 * scene can only show what the page knows how to draw — so the choice is from
 * a list, and anything else is dropped rather than rendered wrong.
 */

import { z } from "zod";
import { askJson } from "../llm.ts";
import { isKhmer } from "../prompts.ts";
import { readDrawing } from "./draw.ts";
import type { Art, Layout, MotionScene } from "./scene.ts";

export interface MotionRequest {
  idea: string;
  language: string;
  tone: string;
  seconds: number;
}

/**
 * Art, as the model is allowed to describe it.
 *
 * Rows and lines are plain strings — "name: Dara" — rather than objects,
 * because a nested shape is where a model's JSON comes apart, and splitting a
 * string on its first colon never does.
 */
const ArtSchema = z.object({
  kind: z.enum([
    "system", "draw", "icon", "icons", "stat", "steps", "bars", "phone",
    "card", "browser", "servers", "versus", "sticky",
    "none",
  ]),
  value: z.string().max(12).optional(),
  steps: z.array(z.string().max(28)).max(4).optional(),
  bars: z.array(z.object({ label: z.string().max(28), value: z.number().min(0).max(1) })).max(4).optional(),
  title: z.string().max(40).optional(),
  rows: z.array(z.string().max(60)).max(5).optional(),
  count: z.number().int().min(2).max(5).optional(),
  active: z.number().int().min(0).max(4).optional(),
  label: z.string().max(40).optional(),
  left: z.string().max(24).optional(),
  leftNote: z.string().max(40).optional(),
  right: z.string().max(24).optional(),
  rightNote: z.string().max(40).optional(),
  /** A logo or icon name — "react", "lock", "coffee". */
  name: z.string().max(30).optional(),
  leftIcon: z.string().max(30).optional(),
  rightIcon: z.string().max(30).optional(),
  items: z.array(z.object({ name: z.string().max(30), label: z.string().max(24).optional() })).max(4).optional(),
  /** Which library to look in — a brand, or a plain concept. */
  prefer: z.enum(["any", "logo", "icon"]).optional(),
  focus: z.array(z.string().max(20)).max(5).optional(),
  flow: z.array(z.string().max(45)).max(5).optional(),
  /** A drawing of its own: SVG path data in a 100×100 box. */
  paths: z.array(z.string().max(2000)).max(12).optional(),
  motion: z.enum(["trace", "rise", "spin", "pulse"]).optional(),
  fill: z.array(z.number().int()).max(12).optional(),
});

const SceneSchema = z.object({
  say: z.string().min(4),
  layout: z.enum(["classic", "hero", "flip", "quote", "list"]).optional(),
  compose: z
    .object({
      art: z.enum(["none", "small", "medium", "large", "full"]).optional(),
      artAt: z.enum(["above", "below", "behind"]).optional(),
      block: z.enum(["top", "centre", "bottom"]).optional(),
      text: z.enum(["s", "m", "l", "xl"]).optional(),
      pills: z.enum(["below", "above", "none"]).optional(),
    })
    .optional(),
  headline: z.string().min(2).max(90),
  highlight: z.array(z.string()).max(3).optional(),
  chips: z.array(z.string().max(44)).max(3).optional(),
  kicker: z.string().max(60).optional(),
  art: ArtSchema.optional(),
});

const SystemSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: z.string().max(20),
        label: z.string().max(24),
        note: z.string().max(34).optional(),
        icon: z.string().max(30).optional(),
        at: z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]),
        wide: z.boolean().optional(),
      }),
    )
    .min(2)
    .max(7),
  links: z
    .array(
      z.object({
        from: z.string().max(20),
        to: z.string().max(20),
        label: z.string().max(20).optional(),
        back: z.boolean().optional(),
      }),
    )
    .max(10),
});

const FilmSchema = z.object({
  title: z.string().min(2),
  system: SystemSchema.optional(),
  look: z.enum(["glow", "poster", "mono"]).optional(),
  design: z
    .object({
      align: z.enum(["centre", "left"]).optional(),
      height: z.enum(["high", "middle", "low"]).optional(),
      pills: z.enum(["stack", "row", "inline"]).optional(),
      energy: z.enum(["calm", "snappy", "bold"]).optional(),
      backdrop: z.enum(["aurora", "rays", "grid", "plain"]).optional(),
    })
    .optional(),
  caption: z.string().min(5),
  hashtags: z.array(z.string()).min(3).max(12),
  musicMood: z.enum(["upbeat", "calm", "dramatic", "mysterious", "inspiring"]),
  scenes: z.array(SceneSchema).min(3).max(40),
});

export type WrittenScene = z.infer<typeof SceneSchema>;
export type WrittenFilm = z.infer<typeof FilmSchema>;

/** Turn what the model said into something the page can draw. */
export function artOf(art: z.infer<typeof ArtSchema> | undefined): Art {
  if (!art) return { kind: "none" };
  const split = (row: string): { key: string; value?: string } => {
    const at = row.indexOf(":");
    return at < 0 ? { key: row } : { key: row.slice(0, at + 1), value: row.slice(at + 1).trim() };
  };
  switch (art.kind) {
    case "stat":
      return { kind: "stat", value: art.value ?? art.title ?? "?", label: art.label };
    case "steps":
      return { kind: "steps", steps: (art.steps ?? art.rows ?? []).slice(0, 4) };
    case "bars":
      return { kind: "bars", bars: (art.bars ?? []).slice(0, 4) };
    case "phone":
      return { kind: "phone", title: art.title, lines: (art.rows ?? []).slice(0, 5) };
    case "card":
      return {
        kind: "card",
        title: art.title ?? "token",
        rows: (art.rows ?? []).slice(0, 4).map((r, i) => ({ ...split(r), dim: i > 0 })),
      };
    case "browser":
      return {
        kind: "browser",
        title: art.title ?? "browser",
        lines: (art.rows ?? []).slice(0, 4).map((text, i) => ({ text, dim: i > 0 })),
      };
    case "servers":
      return {
        kind: "servers",
        count: art.count ?? 3,
        active: art.active,
        label: art.label,
      };
    case "sticky":
      return {
        kind: "sticky",
        count: art.count ?? 3,
        at: Math.min(art.active ?? 1, (art.count ?? 3) - 1),
        label: art.label,
      };
    case "versus":
      return {
        kind: "versus",
        left: { text: art.left ?? "A", name: art.leftIcon, note: art.leftNote },
        right: { text: art.right ?? "B", name: art.rightIcon, note: art.rightNote },
      };
    case "draw": {
      const drawing = readDrawing({
        paths: art.paths,
        label: art.label,
        motion: art.motion,
        fill: art.fill,
      });
      // A drawing that did not survive being read is no drawing: the scene
      // shows its words rather than a broken shape.
      return drawing ? { kind: "draw", drawing } : { kind: "none" };
    }
    case "system":
      return { kind: "system", focus: art.focus ?? [], flow: art.flow ?? [] };
    case "icon":
      return { kind: "icon", name: art.name ?? art.title ?? "", label: art.label, prefer: art.prefer };
    case "icons":
      return { kind: "icons", items: art.items ?? [] };
    default:
      return { kind: "none" };
  }
}

/**
 * The words that light up, kept honest.
 *
 * A highlight is an index into the headline, not a wish: a word the model
 * asked to light that is not in the headline would light nothing, so it is
 * dropped here rather than silently doing nothing at render time.
 */
export function litWords(scene: WrittenScene): string[] {
  const words = scene.headline.split(/\s+/).filter(Boolean);
  return (scene.highlight ?? []).filter((w) => words.includes(w)).slice(0, 3);
}

/**
 * When each highlighted word is actually said.
 *
 * The headline is a short version of the narration, but the words that light
 * up are nearly always in both — they are the nouns the scene is about. So
 * the word is found in the narration, and where it sits in the line decides
 * when it lights: this voice speaks at a steady rate, which is the same
 * assumption the captions next door are timed on and measured to hold.
 *
 * A word that is not in the narration cannot be placed, so it is spread
 * evenly between the ones that could be. The result is forced to go forwards
 * and to leave a quarter of a second between beats, because a highlight that
 * jumps backwards or flickers is worse than one that is slightly late.
 */
export function beatsFor(say: string, words: string[], seconds: number): number[] {
  if (!words.length) return [];
  const spoken = (text: string) => text.replace(/\s+/g, "").length;
  const total = spoken(say) || 1;

  const found: (number | null) = null;
  const times: (number | null)[] = [];
  let from = 0;
  for (const word of words) {
    const at = word ? say.indexOf(word, from) : -1;
    if (at >= 0) {
      times.push((spoken(say.slice(0, at)) / total) * seconds);
      from = at + word.length;
    } else {
      times.push(null);
    }
  }
  void found;

  // Anything that could not be found is spread between its neighbours.
  const first = times.findIndex((t) => t !== null);
  const last = times.length - 1 - [...times].reverse().findIndex((t) => t !== null);
  for (let i = 0; i < times.length; i++) {
    if (times[i] !== null) continue;
    const before = i > 0 ? (times[i - 1] as number) : null;
    let afterAt = -1;
    for (let j = i + 1; j < times.length; j++) if (times[j] !== null) { afterAt = j; break; }
    const after = afterAt >= 0 ? (times[afterAt] as number) : null;
    if (before !== null && after !== null) times[i] = before + (after - before) / (afterAt - i + 1);
    else if (before !== null) times[i] = before + (seconds - before) / (times.length - i + 1);
    else if (after !== null) times[i] = after * (i + 1) / (afterAt + 1);
    else times[i] = ((i + 0.5) / times.length) * seconds;
  }
  void first;
  void last;

  // Forwards only, and never on top of each other.
  const out: number[] = [];
  let floor = 0;
  for (const t of times) {
    const want = Math.max(floor, Math.min(seconds - 0.25, t as number));
    out.push(Math.max(0, want));
    floor = want + 0.25;
  }
  return out;
}

/** A written scene, ready to draw. The length comes later, from the voice. */
export function sceneOf(written: WrittenScene, seconds: number, spoken = seconds): MotionScene {
  const lit = litWords(written);
  return {
    seconds,
    layout: written.layout as Layout | undefined,
    compose: written.compose,
    kicker: written.kicker,
    headline: written.headline,
    highlight: lit,
    beats: beatsFor(written.say, lit, spoken),
    chips: written.chips,
    art: artOf(written.art),
  };
}

export async function writeMotion(
  request: MotionRequest,
  log: (line: string) => void = () => {},
): Promise<WrittenFilm> {
  const khmer = isKhmer(request.language);
  const scenes = Math.max(4, Math.min(30, Math.round(request.seconds / 5)));
  log(`Writing ${scenes} motion scenes for ${request.seconds}s…`);

  return askJson(
    [
      `Write a ${request.seconds}-second vertical explainer video — the kind that is`,
      `typography and diagrams on a dark screen, not footage.`,
      ``,
      `Idea: ${request.idea}`,
      `Tone: ${request.tone}`,
      `Language: ${request.language}. Everything the viewer reads or hears is in ${request.language},`,
      `except technical names, which stay in English (JSON Web Token, Database, Server).`,
      ``,
      `Return ONLY JSON:`,
      `{"title":"...","caption":"...","hashtags":["#..."],`,
      ` "musicMood":"upbeat | calm | dramatic | mysterious | inspiring",`,
      ` "look":"glow | poster | mono",`,
      ` "system": OPTIONAL — see below,`,
      ` "design":{"align":"centre|left","height":"high|middle|low",`,
      `           "pills":"stack|row|inline","energy":"calm|snappy|bold",`,
      `           "backdrop":"aurora|rays|grid|plain"},`,
      ` "scenes":[{`,
      `   "say":"the narration for this scene, one or two sentences",`,
      `   "compose":{"art":"none|small|medium|large|full","artAt":"above|below|behind",`,
      `              "block":"top|centre|bottom","text":"s|m|l|xl","pills":"below|above|none"},`,
      `   "headline":"3-7 words that stay on screen while it is said",`,
      `   "highlight":["one or two words, copied exactly from headline"],`,
      `   "chips":["a short takeaway","another"],`,
      `   "kicker":"optional small English line above the drawing",`,
      `   "art":{"kind":"card|browser|servers|versus|sticky|none", ...}`,
      ` }]}`,
      ``,
      `Rules:`,
      `- Exactly ${scenes} scenes. One idea each, in an order that builds.`,
      `- Scene 1 has to stop someone scrolling. The last scene is the takeaway.`,
      `- "say" is what is spoken; "headline" is NOT the same sentence — it is the`,
      `  short version that fits on a phone screen in two lines.`,
      khmer
        ? `- This voice speaks Khmer at about 16 characters a second, so each "say" is` +
          ` about ${Math.round((request.seconds / scenes) * 16)} Khmer characters.`
        : `- The voice reads about 2.5 words a second, so each "say" is about` +
          ` ${Math.round((request.seconds / scenes) * 2.5)} words.`,
      `- Every word in "highlight" must appear in "headline", spelled identically.`,
      `- THE ORDER OF "highlight" IS THE ORDER THE DRAWING LIGHTS UP. The first`,
      `  word lights the first logo, row or bar; the second lights the second,`,
      `  and the rest dim while it does. So list them in the order the narration`,
      `  reaches them, and make the Nth word the one that names the Nth thing in`,
      `  the drawing — "Node runs it, Database keeps it, Docker ships it" with`,
      `  three logos in that order is the whole trick.`,
      `- 0 to 3 "chips". They are labels, not sentences.`,
      ``,
      `"look" dresses the whole film — pick the one that suits the subject, not`,
      `the one that sounds best:`,
      `  glow   — lit, soft, rounded. Explainers, anything calm or technical.`,
      `  poster — heavy type, flat colour, square corners, lands on the beat.`,
      `           Bold claims, money, food, anything meant to stop a scroll.`,
      `  mono   — thin, squared, scanlined, like an art-directed terminal.`,
      `           Code, security, data, anything that should feel exact.`,
      ``,
      `"design" composes the whole film, and is where one film stops looking`,
      `like the last one. Choose it for this subject, and do not default to the`,
      `middle of every dial:`,
      `  align    centre reads like a poster; left reads like a page or an`,
      `           editorial. Use left for anything explanatory or listy.`,
      `  height   where the whole composition sits — high leaves room beneath`,
      `           for a caption, low lets the drawing breathe above it.`,
      `  pills    stack is the quiet one, row fits short labels across, inline`,
      `           runs them together on one line with dividers.`,
      `  energy   calm drifts, snappy lands on the beat, bold snaps and scales.`,
      `  backdrop aurora is soft bands, rays are vertical light columns, grid is`,
      `           a technical drift, plain is nothing but the light.`,
      ``,
      `"compose" arranges one scene, and it is a decision about meaning, not a`,
      `style choice. Compose each scene for what that scene is:`,
      `  art      how much of the frame the drawing deserves. "full" or "large"`,
      `           when the drawing IS the point — one enormous number, one logo.`,
      `           "small" when it is a reference and the words carry the scene.`,
      `           "none" for a line that should stand alone.`,
      `  artAt    "above" introduces, "below" answers the line, "behind" washes`,
      `           it faintly behind the words — use that for atmosphere, and`,
      `           only when the drawing has one strong shape.`,
      `  block    "centre" is balanced, "top" leaves air beneath a list, "bottom"`,
      `           lets a big drawing breathe above the words.`,
      `  text     the headline's size: "xl" for a line worth remembering, "s"`,
      `           when the drawing is doing the talking.`,
      `  pills    "below" normally, "above" to lead with the takeaways, "none"`,
      `           when they would clutter the frame.`,
      ``,
      `Do not repeat one arrangement down the film — a viewer reads the shape of`,
      `a frame before the words in it, and six identical shapes is a slideshow`,
      `however different the words are. Change it when the meaning changes.`,
      ``,
      `IF THIS IS AN EXPLANATION OF HOW SOMETHING WORKS — a protocol, a`,
      `pipeline, a request, a system with parts that talk to each other — give`,
      `the film a "system" and let most scenes look at it instead of drawing a`,
      `new picture each time. The diagram is drawn once and stays on screen;`,
      `the camera travels to whichever part a scene is about, and the links`,
      `light up as the narration reaches them. That continuity is what makes an`,
      `explainer feel explained rather than listed.`,
      ``,
      `  "system":{`,
      `    "nodes":[{"id":"client","label":"MCP Client","note":"one per server",`,
      `              "icon":"optional logo or icon","at":[20,60],"wide":false}],`,
      `    "links":[{"from":"client","to":"server","label":"JSON-RPC"},`,
      `             {"from":"server","to":"client","label":"result","back":true}]}`,
      ``,
      `  "at" is [x,y] on a 0-100 grid — left to right, top to bottom. Lay the`,
      `  parts out the way the flow runs, two to seven of them, and keep them`,
      `  apart: 20 to 80 in each direction, nothing closer than 25 to another.`,
      `  "back":true for a return path, which is drawn dashed the other way.`,
      ``,
      `  A scene then uses it with:`,
      `    "art":{"kind":"system","focus":["client","server"],"flow":["client>server"]}`,
      `  "focus" is which boxes the camera frames — one to lean in on it, several`,
      `  for a wider shot, none at all for the whole diagram, which is what the`,
      `  first and last scenes of an explanation want. "flow" names links in the`,
      `  form "from>to", and they run in the order listed while the scene plays.`,
      ``,
      `  With a system, a scene's headline becomes the caption under it, so keep`,
      `  those headlines to five or six words.`,
      ``,
      `The drawings are the only pictures in this video, and the page can draw`,
      `exactly these — anything else will be left blank:`,
      `  {"kind":"draw","paths":["M50 10 C62 28 62 54 50 74 C38 54 38 28 50 10 Z","M38 58 L28 78 L40 72","M62 58 L72 78 L60 72","M50 80 l-6 14 M50 80 l6 14"],`,
      `   "motion":"trace","label":"optional line under it"}`,
      `      A DRAWING OF YOUR OWN, when no logo or icon says what this scene`,
      `      means — a rocket with its boosters, a funnel, a trajectory, two`,
      `      tanks and a valve, a cell dividing. SVG path data inside a 100×100`,
      `      box, one to twelve paths, lines rather than solid shapes. It is`,
      `      traced on stroke by stroke as the scene opens, which is the one`,
      `      piece of motion that reads as something being explained. Draw`,
      `      simply: a dozen strokes that are unmistakable beat fifty that are`,
      `      accurate. "motion" can be trace, rise, spin or pulse.`,
      `  {"kind":"icon","name":"javascript","prefer":"logo","label":"optional"}`,
      `      the real logo of the thing, large. Use the exact brand name:`,
      `      javascript, react, python, nodedotjs, docker, postgresql, figma,`,
      `      tiktok, youtube… 3 400 brands are available, and anything that is`,
      `      not a brand falls back to a plain icon.`,
      `      "prefer":"logo" searches only the brands, "icon" only the plain`,
      `      ones — lock, key, clock, coffee, flame, rocket, orbit, shield,`,
      `      database, trending-up, users, zap. USE "icon" FOR PLAIN WORDS:`,
      `      asked for "rocket" without it you get the Rocket.Chat logo, and`,
      `      "starship" gets a chat app in pink.`,
      `      THE LOGO DECIDES THE SCENE'S COLOUR — JavaScript brings #F7DF1E`,
      `      with it — so name the thing the scene is actually about.`,
      `  {"kind":"icons","items":[{"name":"react","label":"UI"},{"name":"nodedotjs"}]}`,
      `      two to four marks in a row: a stack, a toolset, an ecosystem.`,
      `  {"kind":"stat","value":"90%","label":"short line under the number"}`,
      `      one big number — the one most subjects actually have.`,
      `  {"kind":"steps","steps":["first","then","finally"]}`,
      `      two to four numbered boxes in a row: a process, in order.`,
      `  {"kind":"bars","bars":[{"label":"before","value":0.3},{"label":"after","value":0.9}]}`,
      `      labelled bars for comparing sizes. value is 0 to 1.`,
      `  {"kind":"phone","title":"optional","rows":["a line","another"]}`,
      `      a phone with a few lines in it, for anything on a screen.`,
      `  {"kind":"card","title":"VIP · JWT","rows":["name: Dara","role: member"]}`,
      `      a data card: a title bar and up to four "key: value" rows.`,
      `  {"kind":"browser","title":"login","rows":["password: ••••••"]}`,
      `      a browser window with up to four lines in it.`,
      `  {"kind":"servers","count":3,"active":1,"label":"short label"}`,
      `      a rack of servers, one picked out.`,
      `  {"kind":"sticky","count":3,"active":1,"label":"short label"}`,
      `      the same rack, with a mark showing a user tied to one of them.`,
      `  {"kind":"versus","left":"React","leftIcon":"react","right":"Vue","rightIcon":"vuedotjs"}`,
      `      two things weighed against each other, each with its own logo.`,
      `      Leave an icon out and the name is shown as type instead.`,
      `  {"kind":"none"}  — the headline carries the scene alone. Use this sparingly.`,
      ``,
      `The last five are for software subjects. For anything else — food, money,`,
      `health, a craft, a story — use stat, steps, bars or phone, which fit any`,
      `subject, and vary them: four scenes of the same drawing is a slideshow.`,
      ``,
      `- Never promise anything untrue, and do not invent statistics.`,
    ].join("\n"),
    FilmSchema,
    { timeoutMs: 15 * 60_000 },
  );
}
