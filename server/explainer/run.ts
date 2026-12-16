/**
 * Explainers, made by the skill rather than by this engine.
 *
 * Everything else here is a renderer: this app decides what a frame looks
 * like and draws it. This is the opposite. Bart Slodyczka's motion-graphics
 * skills (github.com/Barty-Bart/motion-graphics, MIT) tell Claude how to
 * *write* an animation — one self-contained HTML page with `window.seek(t)`
 * as a pure function of time, a camera that does the editing, the product's
 * own interface rebuilt and filmed up close, a synthesised soundtrack — and
 * then render it with motion blur. The animation is written fresh for each
 * video instead of composed from a vocabulary, which is the whole reason it
 * moves better than a template can.
 *
 * So this module does not draw anything. It hands Claude Code the brief, a
 * folder of its own, and the tools to work, then watches.
 *
 * ── What this is allowed to do ──────────────────────────────────────────
 *
 * This is the only place in the app where the model is given a shell and a
 * place to write. That is a real difference and it is deliberately fenced:
 *
 *  - a fresh folder per job, under this project's work directory, and that
 *    folder is the only one added to the session;
 *  - the CLI runs with the working directory set to it;
 *  - the API key is stripped from the environment, like everywhere else, so
 *    this is drawn from the subscription and never billed to a card;
 *  - nothing from the page ever reaches a shell: the brief is written to a
 *    file and the model is pointed at it, so a brief cannot be a command.
 */

import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { EXPLAINER_DIR, ROOT, WORK_DIR, env } from "../config.ts";
import { duration, ffmpegInfo } from "../ffmpeg.ts";
import { askJson } from "../llm.ts";
import { z } from "zod";
import { ceilingFor, lengthFloor, lessonShape, teachingBudget } from "./length.ts";
import { runLesson } from "./lesson/render.ts";
import { paceWord } from "./pace.ts";
import type { LessonTheme } from "./lesson/theme.ts";

/** The styles the skills offer, with what each is for. */
export const STYLES = {
  "explainer-default": {
    label: "Product demo",
    blurb: "A calm 45–90s demo: your interface rebuilt and filmed up close while it is used.",
    seconds: 60,
    min: 45,
    // Past the ninety the skill is written around.
    //
    // Its budget table stops there — 4–5 feature chapters of about twelve
    // seconds — but the structure it describes is chapters, and chapters add
    // up. So longer is allowed, with the brief telling it how to spend the
    // extra time, and the page warning that the render grows with it.
    max: 240,
  },
  "explainer-engaging": {
    label: "One-take story",
    blurb: "10–30s, one continuous shot: a single element travels through the whole workflow.",
    seconds: 24,
    min: 10,
    max: 30,
  },
  "explainer-high-energy": {
    label: "High-energy promo",
    blurb: "12–20s of beat-locked kinetic type and shape transitions.",
    seconds: 16,
    min: 12,
    max: 20,
  },
  "explainer-lesson": {
    label: "Learning lesson",
    blurb:
      "A 45s–4min course video drawn by this engine, not written by a skill: a rail of steps " +
      "along the top and every step taught the same way — explain, example, quiz, answer. " +
      "Your colours.",
    seconds: 120,
    min: 45,
    // Four minutes. Nothing here is a guess about length: the timeline is
    // divided up before a frame is drawn, so a longer lesson is more steps
    // and longer holds rather than the same lesson stretched. Past four
    // minutes a single video stops being one lesson.
    max: 240,
  },
  "explainer-teaching": {
    label: "Teaching / lesson",
    blurb:
      "A 45s–3min lesson: one board built a piece at a time, each part drawn as it is named, " +
      "then a worked example and a recap.",
    seconds: 90,
    // Three minutes, and the skill's own budget table is written for all of
    // it — 45, 60, 90, 120 and 180 — so a long lesson is this style working
    // as designed rather than the demo being stretched past its range.
    min: 45,
    max: 180,
  },
} as const;

export type StyleName = keyof typeof STYLES;

export interface ExplainerRequest {
  /** What it is about. The only thing that is really required. */
  idea: string;
  style?: StyleName;
  /** 9:16 for a short, 16:9 for a site. */
  format?: "9:16" | "16:9";
  seconds?: number;
  /** The one thing a viewer must remember. */
  takeaway?: string;
  /** Brand colours, fonts, a URL — anything it should match. */
  brand?: string;
  /** A website to read for real wording and colours. */
  url?: string;
  /** Anything to include or avoid. */
  notes?: string;
  /**
   * The language of the words *on screen* — which is not the same question
   * as the voiceover. In this style the on-screen text is the voice, so for
   * a Khmer audience it is the one that matters most.
   */
  textLanguage?: string;
  /**
   * Slower or brisker than the style's own rhythm.
   *
   * A number from 0.7 to 1.3, where 1 is the style's own. The three old words
   * still work and still mean what they meant — briefs saved before the
   * slider existed carry them — see explainer/pace.ts.
   */
  pace?: number | "slow" | "normal" | "fast";
  /**
   * The lesson style's colours.
   *
   * Only that style reads them — everything else here is drawn by a skill,
   * which takes its palette from `brand` in words. Anything missing or not a
   * hex colour falls back to the default dress; see lesson/theme.ts.
   */
  theme?: Partial<LessonTheme>;
  /**
   * The exact words of the closing ask, if you want to choose them.
   *
   * Left out, the skill writes a short like-and-follow in the language the
   * words on screen are in, which is what the page sends today. Set, it is
   * used verbatim — the place to put "subscribe" for YouTube, a handle, or a
   * campaign line.
   */
  callToAction?: string;
  /** Words will be burned along the bottom, so leave room for them. */
  captionBand?: boolean;
  /**
   * Speak it as well, in the same job.
   *
   * The skill writes a silent-but-for-music video whose words are on screen.
   * Asking for the voice afterwards means waiting twice, so when this is here
   * the narration follows the render without being asked again.
   */
  voiceover?: {
    language: string;
    voice: { key: string; style?: string };
    captions?: boolean;
    colours?: { highlight: string; text: string };
    under?: number;
  };
  /**
   * The lesson's own sound effects — the tick on the question's countdown,
   * the chime when the right answer lights up, a knock as each card lands.
   *
   * On unless this is false. They are built by the engine rather than being
   * files it ships, so there is nothing to install and nothing to license:
   * see lesson/sound.ts. Only the lesson style has them.
   */
  sound?: boolean;
  /**
   * A draft is 30fps with no motion blur and renders in minutes; the final
   * multiplies the work by its subframes and can take an hour.
   */
  quality?: "draft" | "final";
}

export interface ExplainerResult {
  id: string;
  /**
   * The video this one's voice was laid over.
   *
   * A voiced explainer is a second file beside the first, not a replacement,
   * and speaking it again must go back to the silent original — otherwise a
   * second pass lays a voice on top of a voice.
   */
  source?: string;
  title: string;
  style: StyleName;
  file: string;
  /** The page itself, which can be scrubbed live in a browser. */
  page?: string;
  seconds: number;
  /**
   * The length that was asked for, when it is not what came out. The skill
   * decides the real duration — the page says how long it is and the renderer
   * believes it — so a video can finish at eighty seconds when three minutes
   * were asked for, and nothing used to mention it.
   */
  asked?: number;
  bytes: number;
  created: number;
  request?: ExplainerRequest;
}

type Log = (line: string) => void;

/**
 * The brief, as a file.
 *
 * The skill's first step is to ask the seven questions it needs. Nobody is
 * there to answer them, so they are answered up front — and written to disk
 * rather than pasted into an argument, because everything in it came from a
 * text box on a web page.
 */
/**
 * What a non-Latin script needs, said plainly.
 *
 * The skill picks beautiful fonts and downloads them — Montserrat,
 * Instrument Serif, JetBrains Mono on a real run — and not one of them has a
 * Khmer glyph in it. Asked for Khmer text without this, it renders boxes. So
 * the brief names the font files on this machine and the handful of rules
 * that Latin typography gets wrong about Khmer.
 */
/**
 * What to do with a length the style was not written for.
 *
 * The demo skill budgets 45, 60 and 90 seconds and stops. Past that it is
 * guessing, and left to guess it fills the time by slowing everything down,
 * which is the one thing that ruins this style. So the brief extends the
 * skill's own table in the skill's own terms.
 *
 * **The chapters get longer, they do not simply multiply.** Dividing the
 * extra seconds by the skill's twelve gives fourteen chapters at three
 * minutes, and almost nothing has fourteen features worth a chapter each —
 * so the brief used to offer an escape ("make a shorter video instead"),
 * which is a request for three minutes quietly answered with ninety seconds.
 * A chapter at this length shows a whole flow end to end instead of one
 * click, which is what a long demo is *for*: between six and ten of them,
 * each as long as it needs to be.
 */
function longerThanUsual(style: StyleName, seconds: number): string[] {
  if (style !== "explainer-default" || seconds <= 90) return [];
  const body = seconds - 18; // the open and the closer are the other 18s
  // The chapter grows with the video rather than the count growing: twelve
  // seconds at ninety, up to twenty-two at four minutes, which keeps the
  // number of chapters in the six-to-ten a product can actually fill. Taking
  // the count from a fixed twelve instead gave nine chapters of *eleven*
  // seconds at two minutes — shorter than the skill's own, while the brief
  // told it they were longer.
  const target = Math.min(22, Math.max(12, 12 + (seconds - 90) / 12));
  const chapters = Math.min(10, Math.max(4, Math.round(body / target)));
  const per = Math.round(body / chapters);
  return [
    ``,
    `**This is longer than the range in your skill (${seconds}s against 90).**`,
    `Do not stretch the pacing to fill it — a slow demo is a worse demo, and`,
    `every beat still moves at the speed the skill describes.`,
    ``,
    `Spend the extra time like this: about **${chapters} chapters of roughly`,
    `${per} seconds each**, plus the open, proof, integrations and the closer.`,
    `That is longer than the twelve seconds your table budgets, and it is`,
    `deliberate — at ${per}s a chapter shows a whole flow from start to finish`,
    `(open it, change it, see the result) rather than a single click. Depth is`,
    `what fills a long demo. Padding, idle camera moves and held end cards are`,
    `not, and neither is repeating a chapter you have already shown.`,
    `If the product has less in it than that, go further into each flow —`,
    `and say so in your DONE line — but make the length you were asked for.`,
  ];
}

/**
 * The strip along the bottom where spoken words will be burned.
 *
 * The skill has no idea a caption is coming — it has no notion of a safe
 * area at all, and will happily put a label exactly where one lands. A real
 * video came back with its own card sitting under the caption. So when
 * captions are wanted, the brief claims the band in advance.
 */
function captionBand(on: boolean | undefined, format: string | undefined): string[] {
  if (!on || format === "16:9") return [];
  return [
    ``,
    `**Keep the bottom of the frame clear.** Spoken words will be burned along`,
    `it afterwards, in two lines of large type centred at y≈1712 of 1920.`,
    `Nothing may be placed below y=1540: no titles, labels, cards, captions,`,
    `logos, chips or UI. Backgrounds, gradients and glow may run through it —`,
    `only things that must be read may not. If a composition needs the lower`,
    `third, move it up rather than shrinking it.`,
  ];
}

/**
 * The sign-off the video ends on.
 *
 * None of the four skills ends on one. The lesson's end card is "the one
 * sentence they should leave with, in the centre; the subject name and any
 * source small below"; the demo's is a logo and a URL "if given", and nothing
 * gives one. So every video so far has simply stopped — the last step lands,
 * three seconds of a card, black. A viewer who liked it is given nothing to
 * do and no sign that it is over, which is the one thing a feed video cannot
 * afford.
 *
 * This is a line, not a new beat: the end card is already in every style's
 * budget, so the ask goes *inside* that card rather than after it. The wording is left to the skill because it has to be in the
 * language the rest of the words are in — `scriptNotes` has already said which
 * — and a hand-written Khmer line here would be one more thing to keep right
 * in a file that is otherwise all English.
 */
function signOff(cta: string | undefined, format: string | undefined): string[] {
  const asked = cta?.trim();
  // Built as its own list rather than with blank placeholders in the one
  // below: a `filter` that drops empty strings drops the deliberate blank
  // lines too, and the whole section arrives as a single wall of text.
  const ask = asked
    ? [
        `- under it, exactly this, as the ask: "${asked}"`,
        `  Keep it on one line, large enough to read on a phone.`,
      ]
    : [
        `- under it, a short ask to like the video and follow for more — four to`,
        `  eight words, in the same language as every other word on screen, in`,
        `  type large enough to read on a phone at arm's length.`,
      ];
  return [
    ``,
    `## End on a sign-off`,
    ``,
    `The end card is the last thing on screen and it has one more job than the`,
    `skill gives it: the viewer has to know the video is over, and be asked for`,
    `something. Inside the end card the style already budgets — not as a new`,
    `beat tacked on after it — put:`,
    ``,
    `- the one sentence they should leave with, as the style says; and`,
    ...ask,
    ``,
    `Make it unmistakably an ending: the ask arrives with the card rather than`,
    `fading in at the last moment, it holds still until the final frame, and`,
    `nothing new starts after it. ${
      format === "16:9" ? `Keep it clear of the lower edge.` : `Centre it.`
    }`,
    ``,
    `What it must not be: a second takeaway, a new idea, a URL you invented, a`,
    `platform you were not told about, or an animation that is still moving when`,
    `the video ends.`,
  ];
}

/**
 * How fast the whole thing moves.
 *
 * The styles have their own rhythm written into them — a title line holds
 * about two seconds, typing runs at twenty-five characters a second, the
 * grid is 128 beats a minute. There is no dial for it, so this moves those
 * numbers rather than inventing a new idea.
 */
function paceNotes(asked: string | number | undefined, style: StyleName, seconds: number): string[] {
  // The skills read words, not a dial. See explainer/pace.ts.
  const pace = asked === undefined || asked === null || asked === "" ? undefined : paceWord(asked);
  if (!pace || pace === "normal") return [];
  const slow = pace === "slow";

  if (style === "explainer-high-energy") {
    // This style is already a grid: the grid is the pace.
    const bpm = slow ? "104–112" : "140–150";
    const scene = slow ? "2.6–3.2" : "1.0–1.6";
    const scenes = Math.max(4, Math.round(seconds / (slow ? 2.9 : 1.3)));
    return [
      ``,
      `**Pace: ${slow ? "slower" : "much faster"} than this style's default.**`,
      `- the grid at ${bpm} BPM, not 128;`,
      `- scenes of ${scene} s, which makes about ${scenes} scenes in ${seconds} s — not 6–8;`,
      slow
        ? `- let each slam settle; hold the end card a beat longer.`
        : `- cut on the beat every time, never between beats, and never hold a frame`,
      slow ? `` : `  after it has read. If a scene is still on screen with nothing changing,`,
      slow ? `` : `  it is one scene too few.`,
    ].filter(Boolean);
  }

  if (style === "explainer-teaching") {
    // A lesson's pace is how long the viewer gets to read, and the hold at
    // the end of each step is the one part that may never be what gets cut:
    // taking it out is not a faster lesson, it is a video that stops teaching.
    // No count here. The budget section above works it out from this same
    // dial and says so; a second count in the same brief is what made the
    // dial do nothing at all. See `teachingBudget`.
    return [
      ``,
      `**Pace: ${slow ? "slower" : "brisker"} than this style's default.** The step count`,
      `is the one in the budget above. This is how each of those steps is drawn:`,
      ``,
      slow
        ? `- the claim holds about 1.6 s after it lands, not 1;`
        : `- the claim holds about 0.7 s after it lands, not 1;`,
      slow
        ? `- draw each line over about 0.8 s, count values up over 1.2 s;`
        : `- draw each line over about 0.35 s, count values up over 0.6 s;`,
      `- **the hold at the end of every step stays ${slow ? "2.5" : "1.5"} seconds, whatever else`,
      `  changes.** It is the only part of this style that is not a matter of`,
      `  taste: a learner who is still reading when the frame moves has lost the`,
      `  step, and ${slow ? "a slow lesson with no holds is just slow" : "a brisk lesson with no holds teaches nothing at all"}.`,
      ``,
      slow
        ? `A slower lesson is not a longer one: teach the budget's fewer steps`
        : `**The failure to avoid**: taking the budget's extra steps and paying for`,
      slow
        ? `properly, not the usual number more slowly. Cut to the ones the one`
        : `them out of the holds. The holds are fixed. If the steps will not fit,`,
      slow
        ? `sentence in the brief needs.`
        : `teach fewer than the budget says and say so — a lesson that lands three`,
      slow ? `` : `things beats one that shows eight and lands none of them.`,
    ].filter(Boolean);
  }

  // The demo and the one-take story are chapter films: the pace is how many.
  const per = slow ? 16 : 8.5;
  const chapters = Math.max(2, Math.round((seconds - 18) / per));
  return [
    ``,
    `**Pace: ${slow ? "slower" : "much faster"} than this style's default, and this is a count,**`,
    `**not a feeling.** ${seconds} seconds at this pace is about **${chapters} chapters**`,
    `of roughly ${slow ? 16 : 8.5} seconds each, plus the open and the closer —`,
    `not the ${Math.round((seconds - 18) / 12)} chapters the usual rhythm would give you.`,
    ``,
    slow
      ? `- a title line holds about 3 s after it lands, not 2;`
      : `- a title line holds about 1.2 s after it lands, not 2;`,
    slow
      ? `- typing at about 18 characters a second, pauses of 0.8 s after each result;`
      : `- typing at about 34 characters a second, pauses of 0.25 s after each result;`,
    slow
      ? `- camera moves of 1.0–1.2 s, nothing hurried.`
      : `- camera moves of 0.5–0.7 s, the next beginning as the last ends;`,
    slow ? `` : `- no single moment longer than 2.5 s, including the open and the end card.`,
    ``,
    slow
      ? `A slower film is not a longer one: show fewer things, not the same things`
      : `**The failure to avoid**: shortening the beats and keeping the same number of`,
    slow
      ? `stretched. Drop a chapter rather than pad one.`
      : `them, then filling the gap by holding frames. If you reach the end of your`,
    slow ? `` : `chapters with time left, you have too few chapters — add another feature,`,
    slow ? `` : `not another second of waiting. Every line must still be readable once.`,
  ].filter(Boolean);
}

function scriptNotes(language: string): string[] {
  if (!/khmer|ខ្មែរ/i.test(language)) return [];
  const fonts = path.join(ROOT, "assets", "fonts");
  return [
    ``,
    `**The words on screen are in Khmer.** Every headline, label, chip and end`,
    `card. Keep technical names in English inside the Khmer line (JavaScript,`,
    `API, Server, TikTok) — that is how Khmer writes them.`,
    ``,
    `Khmer needs a Khmer font, and the ones you would normally fetch have no`,
    `Khmer glyphs at all. Use these files, already on this machine, and embed`,
    `them base64 the way you embed any font:`,
    `  ${path.join(fonts, "KantumruyPro-Variable.ttf")}`,
    `      Kantumruy Pro, variable weight 100–700. Khmer *and* Latin in one`,
    `      family, so a mixed line stays even. This is the body and headline face.`,
    `  ${path.join(fonts, "NotoSansKhmer-Black.ttf")}`,
    `      Noto Sans Khmer Black, for anything that must hit hard.`,
    `A Latin display face may still be used for English-only moments (a logo,`,
    `a code line), but never for a line containing Khmer.`,
    ``,
    `Khmer is not Latin, so:`,
    `- line-height at least 1.5 — subscripts and vowel marks sit below and above`,
    `  the baseline and get clipped at the tight leading Latin display type uses;`,
    `- never tighten letter-spacing on Khmer: it breaks the clusters apart;`,
    `- no uppercase transform — Khmer has no case, and the rule would do nothing`,
    `  on Khmer and shout on the English words in the same line;`,
    `- a Khmer line is physically longer than its English equivalent, so allow`,
    `  more width or fewer words per line before the camera pushes in;`,
    `- a weight morph works: Kantumruy Pro is variable, so animate wght.`,
  ];
}

/**
 * The length this video is actually being made at.
 *
 * Held inside the style's own range. Each of these styles is built around a
 * length — twelve to twenty seconds of beat-locked type is a different film
 * from a three-minute demo, and asking one to be the other produces neither.
 * A length outside the range is pulled to its nearest edge rather than
 * refused.
 */
export function lengthFor(request: ExplainerRequest, style: StyleName): number {
  const asked = Number(request.seconds) || STYLES[style].seconds;
  return Math.round(Math.min(STYLES[style].max, Math.max(STYLES[style].min, asked)));
}

/** The brief as the skill will read it. Exported so it can be checked. */
export function briefFor(request: ExplainerRequest, style: StyleName, out: string): string {
  const seconds = lengthFor(request, style);
  const size = request.format === "16:9" ? "16:9 (1920×1080)" : "9:16 (1080×1920)";
  return [
    `# Brief`,
    ``,
    `**Subject**: ${request.idea}`,
    request.url ? `**Website to read for real wording, colours and fonts**: ${request.url}` : null,
    request.takeaway ? `**The one thing to remember**: ${request.takeaway}` : null,
    request.brand ? `**Brand**: ${request.brand}` : `**Brand**: none given — use the style's default palette.`,
    `**Format**: ${size}`,
    `**Length**: ${seconds} seconds`,
    `**Music**: synthesise it.`,
    request.notes ? `**Direction**: ${request.notes}` : null,
    ...teachingBudget(style, seconds, request.pace),
    ...lessonShape(style, seconds, request.pace),
    ...longerThanUsual(style, seconds),
    ...lengthFloor(style, seconds),
    ...scriptNotes(request.textLanguage ?? "English"),
    ...paceNotes(request.pace, style, seconds),
    ...signOff(request.callToAction, request.format),
    ...captionBand(request.captionBand, request.format),
    ``,
    `Everything above is the answer to your first-step questions. Do not ask`,
    `anything else — decide the rest yourself and say what you chose.`,
    ``,
    `Write the page as \`${path.basename(out)}.html\` and render to \`${path.basename(out)}\`.`,
  ]
    // Only the optional fields are dropped. A blank line is deliberate — the
    // sections below are paragraphs and a heading, and `filter(Boolean)` used
    // to flatten the lot into one wall of text.
    .filter((line): line is string => line !== null)
    .join("\n");
}

/**
 * The rest of the brief, worked out from the idea.
 *
 * The whole point of this screen is that a person types one sentence. Asking
 * them for the takeaway, the palette and the direction straight afterwards
 * undoes that — they are the questions a director asks, and a director can
 * answer most of them from the subject alone. So they are suggested, in the
 * boxes, where they can be edited or thrown away.
 *
 * The URL is never suggested: a made-up address is worse than an empty box.
 */
const SuggestionSchema = z.object({
  style: z.enum([
    "explainer-default",
    "explainer-engaging",
    "explainer-high-energy",
    "explainer-lesson",
    "explainer-teaching",
  ]),
  // The range the styles between them allow, not the range this prompt
  // recommends: a sensible answer is never thrown away for being long.
  seconds: z.number().int().min(10).max(240),
  takeaway: z.string().min(4).max(90),
  brand: z.string().min(4).max(120),
  notes: z.string().min(4).max(220),
  why: z.string().max(140),
});

export type Suggestion = z.infer<typeof SuggestionSchema>;

export function suggest(idea: string, format: string): Promise<Suggestion> {
  return askJson(
    [
      `Someone wants a motion-graphics video about this, and has typed nothing else:`,
      ``,
      `  ${idea.trim().slice(0, 600)}`,
      ``,
      `Shape: ${format === "16:9" ? "16:9, for a website" : "9:16, for a phone"}.`,
      ``,
      `Fill in the rest of the brief the way a director would, from the subject`,
      `alone. Return ONLY JSON:`,
      `{"style":"explainer-default | explainer-engaging | explainer-high-energy | explainer-lesson | explainer-teaching",`,
      ` "seconds":60,`,
      ` "takeaway":"the one thing a viewer must remember, one short sentence",`,
      ` "brand":"colours and type — real hex values and a font that exists",`,
      ` "notes":"what to show and what to avoid, one or two sentences",`,
      ` "why":"one short line on why that style suits this"}`,
      ``,
      `The styles:`,
      `  explainer-default     45-90s. A calm product demo: the interface rebuilt`,
      `                        and filmed up close while it is used. For anything`,
      `                        with a screen and steps to show. It may go up to`,
      `                        240s, but only when the subject really has that`,
      `                        many separate flows worth watching — a long demo`,
      `                        with nothing to fill it is the worst of both.`,
      `  explainer-engaging    10-30s. One continuous shot: a single element`,
      `                        travels through the whole workflow. For one idea`,
      `                        that is easier shown than listed.`,
      `  explainer-high-energy 12-20s. Beat-locked kinetic type and shapes. For a`,
      `                        launch, an offer, a slogan — anything with no UI.`,
      `  explainer-lesson      45-240s. A course video with a fixed shape: a rail`,
      `                        of steps along the top, and every step taught the`,
      `                        same way — explain, example, a question held long`,
      `                        enough to answer, then the answer. Pick this over`,
      `                        explainer-teaching whenever the subject is one of a`,
      `                        series, or whenever the viewer should be tested`,
      `                        rather than only told: networking, maths, grammar,`,
      `                        anything with rules and worked cases.`,
      `  explainer-teaching    45-180s. A lesson: one board built a piece at a time,`,
      `                        a worked example, a recap. For teaching a concept, a`,
      `                        process, a formula or a piece of history — anything`,
      `                        where the viewer has to understand rather than be`,
      `                        impressed. Pick this whenever the subject is taught`,
      `                        rather than sold, even when it involves software.`,
      ``,
      `Rules:`,
      `- "seconds" must sit in the range of the style you chose.`,
      `- "brand" is concrete: hex colours and a named font, suited to the subject,`,
      `  not "modern and clean". If the subject is Khmer, say Kantumruy Pro.`,
      `- "notes" is direction, not description: name the scenes worth showing and`,
      `  the thing to avoid.`,
      `- Invent no facts about the product — no users, prices, ratings or claims.`,
    ].join("\n"),
    SuggestionSchema,
    { timeoutMs: 180_000 },
  );
}

export async function runExplainer(
  request: ExplainerRequest,
  id: string,
  log: Log = () => {},
  signal?: AbortSignal,
): Promise<ExplainerResult> {
  const style: StyleName = request.style && STYLES[request.style] ? request.style : "explainer-default";

  // The one style this engine draws itself.
  //
  // Everything below this line is about handing the job to Claude Code: a
  // brief, a folder, a shell, forty minutes of watching a stream of tool
  // calls. A lesson needs none of that — the model writes a page of JSON and
  // this app draws every frame of it — so it leaves here before any of that
  // machinery starts. See lesson/render.ts.
  if (style === "explainer-lesson") {
    return runLesson({ ...request, seconds: lengthFor(request, style) }, id, log, signal);
  }

  const quality = request.quality ?? "draft";
  const work = path.join(WORK_DIR, "explainer", id);
  await mkdir(work, { recursive: true });
  await mkdir(EXPLAINER_DIR, { recursive: true });

  const outName = `${id}.mp4`;
  await writeFile(path.join(work, "BRIEF.md"), briefFor(request, style, outName));

  const cores = Math.max(2, Math.min(10, (await import("node:os")).cpus().length));
  const fps = quality === "final" ? 60 : 30;
  const subframes = quality === "final" ? 4 : 1;
  const render = `node render.mjs ${id}.html ${outName} ${fps} ${subframes} ${cores}`;

  // What a long one costs, in the only unit that is exactly knowable here.
  // Three minutes at final quality is ten thousand frames and forty thousand
  // draws of the page; it is better to read that before starting than to
  // wonder an hour in whether anything is happening.
  const asked = lengthFor(request, style);
  if (asked > 90) {
    const frames = asked * fps;
    log(
      `${asked}s at ${fps} fps is ${frames.toLocaleString()} frames` +
        (subframes > 1 ? ` and ${(frames * subframes).toLocaleString()} draws` : "") +
        ` — a long render, on ${cores} cores.`,
    );
  }

  const prompt = [
    `Use the ${style} skill to make this video.`,
    ``,
    `The brief is in BRIEF.md in this folder. Read it first.`,
    ``,
    `You are running headless: there is nobody to answer questions, so make`,
    `every decision yourself and keep going to the finished file.`,
    ``,
    `Notes for this machine:`,
    `- playwright and ffmpeg are already installed and on the PATH. Do not`,
    `  install anything, and do not go looking for a different ffmpeg: the one`,
    `  you will find first is the working one.`,
    `- Save the skill's render script as render.mjs in this folder.`,
    `- Before you render, check the page's own length against the brief —`,
    `  a page of the wrong length renders the wrong video.`,
    `- Check your stills first, fix what is wrong, then render with:`,
    `    ${render}`,
    `- The finished video must be ${outName} in this folder. Nothing else matters.`,
    ``,
    `When it is done, say DONE and the one-line title of the video.`,
  ].join("\n");

  // The subscription, never a card — the same rule as the script writer.
  const environment = { ...process.env };
  delete environment.ANTHROPIC_API_KEY;
  delete environment.ANTHROPIC_AUTH_TOKEN;

  // A working ffmpeg, first on the path.
  //
  // The skill's renderer calls plain `ffmpeg`, and on this machine that is
  // Homebrew's 9.0.1, which will not start at all: it is linked against
  // libx265.216.dylib and the installed x265 is 4.3, which does not have it.
  // A real run was spent on the model noticing that and finding a workaround
  // by itself, which is luck rather than engineering — so the one this
  // engine already uses for everything else is put in front of it.
  const { bin } = await ffmpegInfo();
  const ffmpegDir = path.dirname(bin);
  if (ffmpegDir && ffmpegDir !== ".") {
    environment.PATH = `${ffmpegDir}:${environment.PATH ?? ""}`;
  }

  log(`Making a ${STYLES[style].label.toLowerCase()} with the ${style} skill…`);
  log(`  working in ${path.relative(ROOT, work)}`);
  log(`  this writes its own animation, so it takes a while — ${quality === "final" ? "an hour is normal for a final" : "minutes for a draft"}`);

  const child = spawn(
    "claude",
    [
      "-p",
      // Streamed, not buffered.
      //
      // The default prints one block when the turn ends, which for a job that
      // runs for forty minutes means a blank log for forty minutes — and a
      // blank log is indistinguishable from a hang. Each event is turned into
      // one line below, so the page can show what it is doing now.
      "--output-format",
      "stream-json",
      "--verbose",
      "--model",
      env.claudeModel,
      // It has to write a page and run a renderer, which nothing else in this
      // app is allowed to do. The folder below is the only one it is given.
      "--add-dir",
      work,
      "--permission-mode",
      "acceptEdits",
      "--allowedTools",
      "Read,Write,Edit,Glob,Grep,Bash,WebFetch,Skill",
    ],
    { cwd: work, env: environment, stdio: ["pipe", "pipe", "pipe"] },
  );

  let said = "";
  let trouble = "";
  /*
   * The title, taken from the model's words rather than from the raw stream.
   *
   * It used to be found by running /DONE[:\s-]*(.+)/i over everything the CLI
   * had printed — which is a sequence of JSON events, not prose. The first
   * "done" in that blob won, and on this run that was the word inside the
   * skill's own text ("the working done on them is real"), so the library
   * showed a video called "on them is real. If you are unsure of a step…".
   * Reading it from the text blocks, and keeping the last one, gets the line
   * the model actually meant as its answer.
   */
  let announced = "";
  /*
   * A box rather than a variable.
   *
   * Every assignment to this happens inside the stream handler, and the
   * compiler does not follow assignments made in a callback: it decides the
   * variable is still null at the end of the function and narrows the check
   * below to nothing at all. A property on an object is not narrowed that way.
   */
  const spent: {
    used: { inTokens: number; outTokens: number; costUsd: number; turns: number } | null;
  } = { used: null };
  const stop = () => child.kill("SIGKILL");
  signal?.addEventListener("abort", stop, { once: true });

  /**
   * One line of log per event.
   *
   * What a person watching wants to know is which part of the job it is on —
   * writing the page, taking stills, rendering — and those are visible in the
   * tool calls. Its prose is worth showing too, but trimmed: the model
   * narrates at length and the log is a progress bar, not a transcript.
   */
  /**
   * A line every half minute, even when nothing is happening.
   *
   * The longest step by far is the one that produces no tool calls: writing
   * the page. On a real run the log went quiet from 15:27 to 15:34 — seven
   * minutes of silence in the middle of a job that was working perfectly —
   * and silence is indistinguishable from a hang. So the log says what it is
   * waiting for and how long it has been waiting.
   */
  const startedAt = Date.now();
  let lastAt = Date.now();
  let doing = "starting up";
  const since = () => {
    const s = Math.round((Date.now() - startedAt) / 1000);
    return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  };
  const heartbeat = setInterval(() => {
    if (Date.now() - lastAt < 28_000) return;
    log(`  …still ${doing} — ${since()}`);
    lastAt = Date.now();
  }, 10_000);

  let buffer = "";
  const heard = (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      said += line + "\n";
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      // The CLI's last event carries what the turn used. It is the only
      // honest number available here, so it goes in the log: on a plan you
      // are not billed this, you spend quota — but the tokens are the tokens,
      // and a person deciding whether to make a second draft deserves to know
      // what the first one took.
      if (event.type === "result") {
        const used = event.usage as Record<string, number> | undefined;
        const cost = event.total_cost_usd as number | undefined;
        const turns = event.num_turns as number | undefined;
        if (used || cost !== undefined) {
          spent.used = {
            inTokens:
              (used?.input_tokens ?? 0) +
              (used?.cache_creation_input_tokens ?? 0) +
              (used?.cache_read_input_tokens ?? 0),
            outTokens: used?.output_tokens ?? 0,
            costUsd: cost ?? 0,
            turns: turns ?? 0,
          };
        }
      }

      const message = event.message as { content?: unknown[] } | undefined;
      for (const part of message?.content ?? []) {
        const piece = part as { type?: string; text?: string; name?: string; input?: Record<string, unknown> };
        if (piece.type === "text" && piece.text?.trim()) {
          // An em dash is what it actually writes, and the title comes back
          // wrapped in markdown bold more often than not.
          const done = /^\s*DONE\b[:\s\u2014\u2013-]*(.+?)\s*$/m.exec(piece.text);
          if (done) {
            const clean = done[1].replace(/\*\*/g, "").replace(/["`]/g, "").trim();
            if (clean) announced = clean.slice(0, 80);
          }
          const first = piece.text.trim().split("\n").find((l) => l.trim());
          if (first) {
            lastAt = Date.now();
            log(`  ${first.slice(0, 150)}`);
          }
        }
        if (piece.type === "tool_use") {
          const input = piece.input ?? {};
          const what =
            (input.command as string) ??
            (input.file_path as string) ??
            (input.pattern as string) ??
            "";
          lastAt = Date.now();
          // What it is doing now, for the heartbeat to repeat while it is
          // quiet. A page is written in one long turn with no tool calls at
          // all, so the thing to name is what comes *after* the last call.
          const name = String(piece.name);
          if (name === "Write" && /\.html$/.test(what)) doing = "writing the animation";
          else if (name === "Write" && /render\.mjs$/.test(what)) doing = "about to write the page";
          else if (name === "Bash" && /render\.mjs/.test(what)) doing = "rendering frames";
          else if (name === "Bash" && /--stills/.test(what)) doing = "checking its own stills";
          else if (name === "Read" || name === "Skill") doing = "reading the skill";
          else if (name === "Edit") doing = "fixing what it found";
          else doing = "working";
          log(`  ${name}${what ? `: ${String(what).replace(/\s+/g, " ").slice(0, 120)}` : ""}`);
        }
      }
    }
  };

  child.stdout.on("data", (d) => heard(String(d)));
  child.stderr.on("data", (d) => (trouble += d));
  child.stdin.end(prompt);

  const code = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve(status ?? 0));
  }).finally(() => {
    clearInterval(heartbeat);
    signal?.removeEventListener("abort", stop);
  });
  log(`The skill finished after ${since()}`);
  const used = spent.used;
  if (used) {
    log(
      `  it used ${(used.inTokens / 1000).toFixed(0)}k in / ` +
        `${(used.outTokens / 1000).toFixed(1)}k out over ${used.turns} turns` +
        (used.costUsd ? ` — about $${used.costUsd.toFixed(2)} at list prices` : ""),
    );
  }

  if (signal?.aborted) throw new Error("Cancelled.");

  const made = path.join(work, outName);
  if (!existsSync(made)) {
    const why = trouble.trim().split("\n").slice(-2).join(" ") || said.trim().slice(-400);
    throw new Error(
      code === 0
        ? `The skill finished without producing a video. It said: ${why.slice(0, 300)}`
        : `Claude Code exited ${code}: ${why.slice(0, 300)}`,
    );
  }

  // Keep the page too: it can be scrubbed frame by frame in a browser, which
  // is the fastest way to see what to change for the next version.
  const page = path.join(work, `${id}.html`);
  const finalName = `${id}.mp4`;
  await rename(made, path.join(EXPLAINER_DIR, finalName));
  if (existsSync(page)) {
    await rename(page, path.join(EXPLAINER_DIR, `${id}.html`));
  }

  const file = path.join(EXPLAINER_DIR, finalName);
  const { size } = await stat(file);
  const title = announced || request.idea.split("\n")[0].trim().slice(0, 60);

  const got = await duration(file).catch(() => 0);
  // The skill decides the real length: the page says how long it is and the
  // renderer believes it. Asking for three minutes and being handed eighty
  // seconds is the likeliest way a long one goes wrong, and it is invisible
  // unless something compares the two.
  //
  // Only *short* is a fault now. The brief asks for the length as a floor
  // with a fifth of headroom above it, because the narration needs a second
  // of silence between its lines and a film cut to the exact number leaves it
  // 0.42 — see `HEADROOM`. A film that uses that headroom did as it was told,
  // so flagging it would be telling the person off for the thing we asked
  // for. Past the ceiling is a different matter: that is the length getting
  // away from the brief.
  const ceiling = ceilingFor(asked);
  const short = got > 0 && got < asked - Math.max(5, asked * 0.1);
  const over = got > ceiling + Math.max(5, asked * 0.05);
  if (short || over) {
    log(
      `You asked for ${asked}s (up to ${ceiling}s) and it made ${got.toFixed(0)}s — ` +
        `${short ? "shorter" : "longer"} than the brief by ` +
        `${(short ? asked - got : got - ceiling).toFixed(0)}s.`,
    );
  } else if (got > asked + 1) {
    log(`${got.toFixed(0)}s — inside the ${asked}–${ceiling}s the brief asked for.`);
  }

  const result: ExplainerResult = {
    id,
    title,
    style,
    file: finalName,
    page: existsSync(path.join(EXPLAINER_DIR, `${id}.html`)) ? `${id}.html` : undefined,
    seconds: got,
    ...(short || over ? { asked } : {}),
    bytes: size,
    created: Date.now(),
  };
  await writeFile(
    path.join(EXPLAINER_DIR, `${id}.json`),
    JSON.stringify({ ...result, request }, null, 2),
  );
  log(`Done: ${finalName}`);
  return result;
}

/** Finished explainers, newest first. */
export async function list(): Promise<ExplainerResult[]> {
  let names: string[];
  try {
    names = await readdir(EXPLAINER_DIR);
  } catch {
    return [];
  }
  const items: ExplainerResult[] = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    try {
      const item = JSON.parse(
        await readFile(path.join(EXPLAINER_DIR, name), "utf8"),
      ) as ExplainerResult;
      if (item?.file) items.push(item);
    } catch {
      /* a half-written meta file is skipped */
    }
  }
  return items.sort((a, b) => b.created - a.created).slice(0, 200);
}
