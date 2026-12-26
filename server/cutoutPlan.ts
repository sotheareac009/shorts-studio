/**
 * What happens on the screen of a 2D animation, line by line.
 *
 * Claude is shown the lines with how long each was measured to be, and answers
 * with a plan made only of things the kit can draw: a place, who stands in it,
 * how they feel, what they do and which signs come up on which words. It never
 * writes code, so there is nothing to go wrong while drawing, and it takes a
 * minute or two instead of the better part of an hour.
 *
 * The plan names lines and never seconds. That is what lets the same plan be
 * drawn again for another language, whose lines are longer or shorter.
 */
import { z } from "zod";
import type { Timed } from "./cartoonVoice.ts";
import { LOOK_GUIDE, LookSchema, type Look } from "./cutoutLook.ts";
import type { PlannedPromo } from "./cartoonPromo.ts";
import { askJson } from "./llm.ts";

export const PLACES = ["home", "kitchen", "bedroom", "office", "shop", "school", "street", "market", "village", "field", "river", "forest", "pagoda", "roof", "stage", "plain"] as const;
export const POSES = ["idle", "hips", "cross", "point", "shrug", "think", "wave", "up", "sad", "hold", "present", "head", "pray", "sit"] as const;
export const FEELS = ["neutral", "happy", "laugh", "worried", "angry", "sly", "think", "sad", "shock", "sleepy"] as const;
export const MOVES = ["jump", "shake", "panic", "fall", "leave-left", "leave-right", "under", "out"] as const;
export const THINGS = [
  "money", "bag", "house", "heart", "shield", "clock", "trophy", "scale", "question", "bill", "warning", "phone", "briefcase", "gear", "book", "lock",
  "handshake", "mango", "umbrella", "coconut", "rice", "basket", "fish", "moto", "dog", "chicken", "cow", "monkey", "tree", "rain", "helmet", "gift", "star", "cup", "lifejacket",
] as const;
/** What can stand in a place behind the people. kit/cutout/scenery.py draws it, in every shot of that place. */
export const SCENERY = ["mango tree", "coconut tree", "well", "jars", "table", "bench", "cart", "haystack", "stove", "fence", "puddle"] as const;
export const SIGNS = ["title", "big", "bubble", "thought", "stamp", "tag", "thing", "fall", "list", "swap", "count"] as const;
export const MUSICS = ["playful", "calm", "tense", "sad", "proud"] as const;

/** Things that are drawn under another name. */
const CALLED: Record<string, (typeof THINGS)[number]> = {
  fruit: "mango", cash: "money", coin: "money", dollar: "money", "money bag": "bag", sack: "bag", backpack: "bag", motorbike: "moto", motorcycle: "moto",
  scooter: "moto", hen: "chicken", rooster: "chicken", puppy: "dog", buffalo: "cow", ape: "monkey", home: "house", hut: "house", watch: "clock", alarm: "clock",
  love: "heart", medal: "trophy", prize: "trophy", cog: "gear", key: "lock", padlock: "lock", present: "gift", box: "gift", drink: "cup", coffee: "cup", tea: "cup",
  parasol: "umbrella", "life jacket": "lifejacket", "life vest": "lifejacket", "floating vest": "lifejacket", raindrop: "rain", water: "rain", palm: "tree", bowl: "rice", notebook: "book", deal: "handshake", balance: "scale", receipt: "bill",
};
/** The thing meant by "mango", "Mangoes" or "ripe mangoes", or nothing. */
export function thingIn(said: unknown): (typeof THINGS)[number] | undefined {
  if (typeof said !== "string") return undefined;
  const words = said.toLowerCase().replace(/[^a-z ]+/g, " ").trim().split(/\s+/);
  const one = (word: string) => [word, word.replace(/s$/, ""), word.replace(/es$/, "")].map((w) => THINGS.find((t) => t === w) ?? CALLED[w]).find(Boolean);
  return CALLED[words.join(" ")] ?? words.map(one).reverse().find(Boolean);
}
const thing = z.preprocess(thingIn, z.enum(THINGS).optional());

const text = (most: number) => z.string().optional().catch(undefined).transform((v) => v?.replace(/\s+/g, " ").trim().slice(0, most) || undefined);
const line = z.coerce.number().int().catch(0);
const at = z.coerce.number().min(0).max(1).catch(0);
const maybe = <T extends readonly [string, ...string[]]>(of: T) => z.enum(of as unknown as [string, ...string[]]).optional().catch(undefined);

const Shot = z.object({
  from: line,
  place: z.enum(PLACES).catch("village"),
  time: z.enum(["day", "gold", "dusk", "night"]).catch("day"),
  weather: maybe(["rain", "wind"] as const),
  camera: z.enum(["in", "out", "left", "right", "close"]).catch("in"),
  on: text(40),
  scenery: z.array(z.string()).optional().catch(undefined).transform((all) => {
    const known = (all ?? []).flatMap((one) => SCENERY.find((s) => one.toLowerCase().replace(/_/g, " ").includes(s.replace(/s$/, ""))) ?? []);
    return known.length ? [...new Set(known)] : undefined;
  }),
  people: z.array(z.object({
    who: z.string(), pose: z.enum(POSES).catch("idle"), feel: z.enum(FEELS).catch("neutral"),
    faces: maybe(["left", "right"] as const), enter: maybe(["left", "right"] as const), holding: thing,
    /** Under the umbrella somebody else in the shot holds, from its start. */
    under: z.preprocess((v) => (v ? true : undefined), z.boolean().optional()),
  })).catch([]),
  acts: z.array(z.object({ line, at, who: z.string(), pose: maybe(POSES), feel: maybe(FEELS), move: maybe(MOVES) })).catch([]),
  shows: z.array(z.object({
    line, at, kind: z.enum(SIGNS).catch("thing"), text: text(90), sub: text(60), who: text(40), thing,
    side: maybe(["left", "middle", "right"] as const), items: z.array(z.string().transform((v) => v.trim().slice(0, 70))).max(5).optional().catch(undefined),
    a: z.coerce.number().optional().catch(undefined), b: z.coerce.number().optional().catch(undefined),
  }).transform((one) =>
    // Named as its text as often as not. Whatever it is, it is a thing and not a sign.
    one.kind === "thing" || one.kind === "fall" ? { ...one, thing: one.thing ?? thingIn(one.text) ?? thingIn(one.items?.[0]), said: one.text } : one,
  )).catch([]),
});
const Answer = z.object({
  music: z.enum(MUSICS).catch("playful"),
  cast: z.record(LookSchema.partial().passthrough()).catch({}),
  shots: z.array(Shot).min(1),
});

/** Shots as they were sent, read. */
export const readShots = (sent: unknown) => z.array(Shot).parse(sent);

export type PlanShot = z.infer<typeof Shot> & { to: number };
export interface Plan {
  /** The parts of it that were looked at against the story. See lookOver. */
  checked?: number[];
  title: string;
  music: string;
  cast: Record<string, Look>;
  shots: PlanShot[];
  /** The banner of what the film promotes, which stands there without being planned. See cartoonPromo.ts. */
  promo?: PlannedPromo;
}

/** Somebody the film already has: a name, what they are like, and their drawing if they were drawn before. */
export interface Person {
  key: string;
  name: string;
  about: string;
  look?: Look;
}

/** How many lines are planned at a time. More, and the end of a long film is planned worse than its start. */
export const AT_ONCE = 26;

/** First and last line of each part. */
export function partsOf(lines: number): [number, number][] {
  const pieces = Math.max(1, Math.ceil(lines / AT_ONCE));
  return Array.from({ length: pieces }, (_, i) => [Math.round((i * lines) / pieces), Math.round(((i + 1) * lines) / pieces) - 1]);
}

/** Where a line of Khmer may be broken, marked so the drawing can wrap it. */
const km = new Intl.Segmenter("km", { granularity: "word" });
export const breakable = (words: string): string =>
  /[\u1780-\u17ff]/.test(words)
    ? [...km.segment(words.replace(/\u200b/g, ""))].map((one) => one.segment).join("\u200b").replace(/\u200b*(\s)\u200b*/g, "$1").replace(/\u200b(?=[?!។៕៖,.])/g, "")
    : words;

/** What a shot is made of. */
const shotGuide = [
  `A shot:`,
  `- from: the line it starts on. It lasts until the next shot's. A shot is one to three lines and three to nine seconds; a long line may be a shot by itself.`,
  `- place: ${PLACES.join(", ")}. "plain" is a coloured background, for an idea rather than a scene. Stay in one place while the story does, and change it when the story moves.`,
  `- scenery: what stands in that place because the story speaks of it or needs it: ${SCENERY.join(", ")}. Name it from the first shot there; it stays in every shot of that place. bench is the low bamboo platform people rest on; jars hold water; puddle is muddy water on the ground in the middle, between or under the people. At most two, and nothing the story has no use for.`,
  `- time: day, gold, dusk or night. weather, only when the story has it: rain or wind.`,
  `- camera: in, out, left, right, or close with \`on\`: the key of the person whose face matters most just then. Not twice the same in a row.`,
  `- people: who is there from left to right, at most four, each with pose, feel, and if needed faces, enter (walks in from that side; only somebody who is not there yet), holding (a thing; a lifejacket is worn), under: true (stands under the umbrella somebody else in the shot holds).`,
  `  pose: ${POSES.join(", ")}. "up" is both arms in the air, "head" both hands on the head, "present" an open hand to the side, "sit" on a low stool.`,
  `  feel: ${FEELS.join(", ")}.`,
  `- acts: a change during the shot, on a line and \`at\` 0 to 1 of the way through it: pose, feel or move (${MOVES.join(", ")}; panic is running to and fro; fall is tipping over flat on the ground, in front of the others, never in a close shot; under is running in under the umbrella somebody else holds, out is stepping out from it).`,
  `- shows: what comes up, on a line and \`at\`:`,
  `  - bubble or thought: who, text. A few words of their own, never the line that is being spoken.`,
  `  - title: text on a dark ribbon. big: one or two huge words. stamp: a red stamp, for a verdict. tag: a name card for who, with sub as the joke under the name.`,
  `  - thing: one prop, named in \`thing\`, with side. fall: many of one \`thing\` dropping from above, b is how many (up to 20); they bounce off people, or off an umbrella somebody holds. When the story says one hits somebody, or their hat, name them in who and the first one lands on their head.`,
  `  - list: text as its heading and two to four short items. swap: two short items with an arrow between. count: runs from a to b, sub before the number and text after it.`,
  `  things: ${THINGS.join(", ")}.`,
];

/** What makes a plan good, and true to its story. */
const rules = (language: string, talking: boolean) => [
  `- Show what the line says at the moment it is said: when something falls, breaks or arrives, it does so on that word, and people react a beat later.`,
  ...(talking ? [`- Whoever says a line must be in its shot. Their mouth moves by itself. The others listen and react: that is where the comedy is.`] : []),
  `- Every shot has something happening: an act or a show in each line longer than three seconds. Never more than two signs up together, and no sign in about a third of the shots.`,
  `- The place has to make sense of what happens in it. Fruit falls only where its tree stands, so out of doors and never in a room; water comes from a well, jars or a river; somebody cooks at a stove. If a line names a tree, a well or a table, it is there to be seen, and it was there before.`,
  `- One scene is one time of day and one weather until the story says it changed. Rain and wind start on the line that brings them, and go on until they are said to stop.`,
  `- An umbrella covers only whoever holds it, until others go under it. When somebody is called in, or the line says they shelter, they each go "under" on the words that say they run in, and not before; the umbrella then covers them all and nothing hits them. They stay under in the following shots until "out". Somebody who is being hit is not under it.`,
  `- Somebody who is said to sit has the pose sit, in every shot until they get up. Somebody who is said to run, hide, fall, laugh or cover their head does that, on that word.`,
  `- When the story turns on one object, it is on the screen from the line that names it: worn, held, standing there, or as a thing.`,
  `- A prop somebody carries stays with them from shot to shot until the story takes it away. Somebody who left does not stand there in the next shot.`,
  `- Every word on the screen is in ${language}, at most five words, correct, and adds a joke or a fact. Captions already show the spoken words, so never repeat them.`,
  `- list, swap and count are for explaining. In a story use them rarely or not at all.`,
  `- The last shot holds the twist: a clear reaction, close or with a strong pose. It stays up for about three seconds after the last word, with nobody speaking, and then a circle closes on it: leave the people in a pose and feeling that is good to end on, the main one near the middle.`,
];

/** What the planner is told about a banner it does not plan. */
const standNote = (promo: PlannedPromo | undefined, from: number, to: number): string[] =>
  promo && promo.from <= to && promo.to >= from
    ? [``, `Lines ${promo.from} to ${promo.to} promote ${promo.name}. A banner stand with its real picture is drawn in those shots by itself, ${promo.wide ? "a wide one on two posts, above their heads or on the right" : "on the right, as tall as a person"}; you do not plan it.`,
        `So in them: stay in one place that is out of doors or a shop, home or market, at most two people, camera "in", somebody points or looks right at it on the word that names it, and no thing, list or big sign that shows the product again.`]
    : [];

export function planPrompt(ask: {
  title: string; language: string; lines: Timed[]; from: number; to: number; people: Person[]; free: boolean; cast?: Record<string, Look>; look?: string; before?: PlanShot; promo?: PlannedPromo;
}): string {
  const { title, language, lines, from, to, people, free, cast, look, before, promo } = ask;
  const drawn = (one: Person) => one.look ?? cast?.[one.key];
  const talking = lines.some((one) => one.who);
  const whole = from === 0 && to === lines.length - 1;
  return [
    `Direct a flat 2D cut-out animation: thick outlines, warm colours, people standing in painted places, signs and props popping up on the exact word.`,
    `The voice is recorded already. You decide what is on the screen for ${whole ? "each line" : `lines ${from} to ${to}; the rest is planned apart`}. You only choose from lists; the drawing is done for you.`,
    ``,
    `The film: "${title}", in ${language}. Its lines, with the seconds each one takes${talking ? " and who says it (nobody named is the storyteller)" : ""}:`,
    ...lines.map((one, i) => `${i}. [${(one.end - one.start).toFixed(1)}s${one.who ? `, ${one.who}` : ""}] ${one.text}`),
    ``,
    `The people, by the key you use for them:`,
    ...people.map((one) => `- ${one.key}: ${one.name}${one.about ? `. ${one.about}` : ""}${drawn(one) ? " (drawn already)" : ""}`),
    ...Object.keys(cast ?? {}).filter((key) => !people.some((one) => one.key === key)).map((key) => `- ${key}: a person from earlier in the film (drawn already)`),
    ...(cast
      ? [`Use only these keys.`]
      : [
          `${free ? "Make up the people the story needs" : "Anybody else the story shows is yours to make up"}, at most ${free ? "five" : "three"}, with the keys extra1, extra2 and so on.`,
          `In "cast", design everybody who is not drawn already. The choices:`,
          ...LOOK_GUIDE.map((row) => `  - ${row}`),
          `  - Tell people apart at a glance: another main colour, hair and shape for each. Dress them for the story, which is in Cambodia unless it says otherwise.`,
          `  - An animal in the story that acts or talks is one of the people, with the field animal. One that is only seen for a moment is a thing.`,
          ...(look ? [`  - Follow what is said of how somebody looks exactly.`] : []),
        ]),
    ``,
    ...shotGuide,
    ``,
    `How to make it good:`,
    ...rules(language, talking),
    ...standNote(promo, from, to),
    ...(before ? [``, `The shot before yours, so that yours follows on from it:`, JSON.stringify(before)] : []),
    ``,
    `Answer as JSON, with nothing around it, and leave out what is empty:`,
    `{${cast ? "" : `"music": "${MUSICS.join(" | ")}", "cast": {"extra1": {"sex": "woman", "build": "adult", "skin": "#e0aa84", "hair": "bun", "hairColour": "#2b1f1a", "top": "#d0382e", "bottom": "#2f6a8a", "bottomKind": "sampot", "pattern": "#f0c23a", "shoes": "#3b2a26"}}, `}"shots": [`,
    `  {"from": ${from}, "place": "village", "scenery": ["coconut tree", "well"], "time": "day", "camera": "in", "people": [{"who": "extra1", "pose": "hips", "feel": "sly"}, {"who": "main", "pose": "idle", "feel": "neutral", "enter": "right", "holding": "basket"}],`,
    `   "acts": [{"line": ${from}, "at": 0.6, "who": "extra1", "pose": "point", "feel": "laugh"}], "shows": [{"line": ${from}, "at": 0.7, "kind": "thought", "who": "main", "text": "…"}, {"line": ${from}, "at": 0.9, "kind": "fall", "thing": "coconut", "b": 5}]}`,
    `]}`,
  ].join("\n");
}

/** Whatever came back, made into something that can always be drawn. */
export function tidyShots(shots: z.infer<typeof Shot>[], from: number, to: number, keys: Set<string>, lines: Timed[]): PlanShot[] {
  const sorted = shots.map((one) => ({ ...one, from: Math.max(from, Math.min(to, one.from)) })).sort((a, b) => a.from - b.from);
  const each = sorted.filter((one, i) => i === 0 || one.from !== sorted[i - 1].from);
  each[0].from = from;
  return each.map((one, i) => {
    const last = i + 1 < each.length ? each[i + 1].from - 1 : to;
    const inside = (n: number) => Math.max(one.from, Math.min(last, n));
    const people = one.people.filter((p, n) => keys.has(p.who) && one.people.findIndex((q) => q.who === p.who) === n).slice(0, 4);
    // Somebody whose voice is heard has to be seen saying it.
    for (const l of lines.slice(one.from, last + 1))
      if (l.who && keys.has(l.who) && people.length < 4 && !people.some((p) => p.who === l.who))
        people.push({ who: l.who, pose: "idle", feel: "neutral", faces: undefined, enter: undefined, holding: undefined, under: undefined });
    const here = new Set(people.map((p) => p.who));
    const shows = one.shows.filter((o) => {
      if (o.kind === "thing" || o.kind === "fall") return !!o.thing;
      if (o.kind === "swap") return (o.items?.length ?? 0) >= 2;
      if (o.kind === "list") return !!o.items?.length;
      if (o.kind === "count") return o.b !== undefined;
      return !!o.text;
    });
    return {
      ...one, to: last, people,
      acts: one.acts.filter((a) => here.has(a.who)).map((a) => ({ ...a, line: inside(a.line) })),
      shows: shows.slice(0, 5).map((o) => ({ ...o, line: inside(o.line), text: o.text && breakable(o.text), sub: o.sub && breakable(o.sub), items: o.items?.map(breakable) })),
    };
  });
}

/** Every word of a plan that somebody has to be able to read. */
export const wordsOf = (plan: Plan): string[] =>
  [...new Set(plan.shots.flatMap((s) => s.shows.flatMap((o) => [o.text, o.sub, ...(o.items ?? [])])).filter((one): one is string => !!one && /\p{L}/u.test(one)))];

export async function writePlan(ask: { title: string; language: string; lines: Timed[]; people: Person[]; free: boolean; log: (line: string) => void; signal?: AbortSignal;
  /** What an earlier go got through, and where to put each part as it comes: a long film is planned in several. */
  promo?: PlannedPromo;
  begun?: Plan & { planned: number }; keep?: (part: Plan & { planned: number }) => Promise<void>;
}): Promise<Plan> {
  const { title, language, lines, people, free, log, signal, begun, keep, promo } = ask;
  const fixed = Object.fromEntries(people.flatMap((one) => (one.look ? [[one.key, one.look]] : [])));
  const parts = partsOf(lines.length);

  /** Things nobody can draw are asked about once, and after that left out. */
  let asked = false;
  /** Long enough shots to see and short enough not to sit there. */
  const checked = (from: number, to: number, first: boolean) =>
    Answer.superRefine((got, ctx) => {
      const naked = first ? people.filter((one) => !one.look && !got.cast[one.key]) : [];
      if (naked.length) ctx.addIssue({ code: "custom", message: `cast has no design for ${naked.map((one) => one.key).join(", ")}` });
      const nothing = got.shots.flatMap((s) => s.shows).filter((o) => (o.kind === "thing" || o.kind === "fall") && !o.thing);
      if (nothing.length && !asked) {
        asked = true;
        ctx.addIssue({ code: "custom", message: `a thing or fall must name one from the list of things in "thing"; not on it: ${nothing.map((o) => ("said" in o && o.said) || "nothing").join(", ")}` });
      }
      const starts = [...new Set(got.shots.map((s) => Math.max(from, Math.min(to, s.from))))].sort((a, b) => a - b);
      starts[0] = from;
      starts.forEach((start, i) => {
        const last = i + 1 < starts.length ? starts[i + 1] - 1 : to;
        if (last > start && lines[last].end - lines[start].start > 16)
          ctx.addIssue({ code: "custom", message: `the shot from line ${start} runs for ${Math.round(lines[last].end - lines[start].start)} seconds; split it` });
      });
    });

  const plan = async ([from, to]: [number, number], cast?: Record<string, Look>, before?: PlanShot) => {
    if (signal?.aborted) throw new Error("Cancelled.");
    return askJson(planPrompt({ title, language, lines, from, to, people, free, cast, before, promo, look: people.some((one) => !one.look && one.about) ? "yes" : undefined }), checked(from, to, !cast), { timeoutMs: 8 * 60_000 });
  };

  let done: Plan & { planned: number };
  if (begun?.planned) {
    done = begun;
  } else {
    const first = await plan(parts[0]);
    const cast: Record<string, Look> = { ...fixed };
    for (const [key, look] of Object.entries(first.cast)) cast[key] ??= LookSchema.parse(look);
    done = { title, music: first.music, cast, shots: tidyShots(first.shots, ...parts[0], new Set(Object.keys(cast)), lines), planned: 1 };
    await keep?.(done);
  }
  const keys = new Set(Object.keys(done.cast));
  for (const [i, part] of parts.entries()) {
    if (i < done.planned) continue;
    log(`  part ${i + 1} of ${parts.length} of the scenes…`);
    const got = await plan(part, done.cast, done.shots[done.shots.length - 1]);
    done = { ...done, shots: [...done.shots, ...tidyShots(got.shots, ...part, keys, lines)], planned: i + 1 };
    await keep?.(done);
  }
  const { planned: _planned, ...plan_ } = done;
  return plan_;
}

/** Asks whether the pictures tell the story, with a picture of every shot in front of it. */
export function checkPrompt(ask: { title: string; language: string; lines: Timed[]; from: number; to: number; names: Record<string, string>; shots: PlanShot[]; again: boolean; promo?: PlannedPromo }): string {
  const { title, language, lines, from, to, names, shots, again, promo } = ask;
  const plain = (one: unknown) => JSON.stringify(one).replace(/\u200b/g, "");
  return [
    `You check a flat 2D animation before it is drawn. The pictures are small stills of every shot, two each: "early", and "late" when most of it has happened. Each has the number of its shot over it, which is the line it starts on.`,
    `Drawing takes long and cannot be mended after, so what is wrong has to be found now.${again ? " It was corrected once already: look whether that worked, and change only what is still plainly wrong." : ""}`,
    ``,
    `The film: "${title}", in ${language}. The lines of this part, with who says them:`,
    ...lines.slice(from, to + 1).map((one, i) => `${from + i}. [${(one.end - one.start).toFixed(1)}s${one.who ? `, ${one.who}` : ""}] ${one.text}`),
    ``,
    `The people: ${Object.entries(names).map(([key, name]) => `${key} is ${name}`).join("; ")}.`,
    ``,
    `The plan the pictures were made from:`,
    ...shots.map(plain),
    ``,
    ...shotGuide,
    ``,
    `The rules it was made by:`,
    ...rules(language, lines.some((one) => one.who)),
    ...standNote(promo, from, to),
    ``,
    `Go through the shots one by one. For each, read its lines, then look at its pictures, and ask what somebody watching would find wrong:`,
    `- Does everybody the line speaks of appear, and nobody who is not there? Do they do what the line says they do: run, hide, sit, laugh, cover their head, get hit, stay dry?`,
    `- Is everybody the line says is sheltered really under the umbrella, and is everybody who gets hit out from under it?`,
    `- Is what the line speaks of to be seen: the thing that falls, the tree it falls from, what they carry, wear, buy or give?`,
    `- Does it follow from the shot before: the same place, props still in the same hands, nobody who jumps, vanishes or comes back, the same weather and time of day?`,
    `- Do faces fit: nobody laughing while they are hurt or calm in a panic, unless that is the joke?`,
    `- Is a sign wrong, over a face, or giving the joke away before its line?`,
    `Leave alone what is right, and matters of taste. What the lists have no word for cannot be drawn: choose the nearest that does not contradict the line. The drawing of the people themselves is fixed.`,
    ``,
    `Answer as JSON, with nothing around it. In "problems", one short plain English sentence for each thing you change. In "shots", only the shots that change, each written out whole with the same "from" as now, without "to"; both empty when all is well:`,
    `{"problems": [{"from": ${shots[0].from}, "what": "…"}], "shots": [{"from": ${shots[0].from}, "place": "…", "people": [], "acts": [], "shows": []}]}`,
  ].join("\n");
}

export const Checked = z.object({
  problems: z.array(z.object({ from: line, what: z.string() })).catch([]),
  shots: z.array(Shot).catch([]),
});

/** The shots of a part with the corrected ones put in. A shot nobody planned is not added. */
export function corrected(shots: PlanShot[], fixes: z.infer<typeof Shot>[], from: number, to: number, keys: Set<string>, lines: Timed[]): PlanShot[] {
  const by = new Map(fixes.map((one) => [one.from, one]));
  return tidyShots(shots.map((one) => by.get(one.from) ?? one), from, to, keys, lines);
}
