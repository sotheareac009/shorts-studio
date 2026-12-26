/**
 * The 3D cartoon: a story of the Cartoon page, acted by people in the round.
 *
 * Its idea, formula, characters, voices and script are a cartoon's, word for word, so all of that is cartoon.ts. The
 * picture is built from the 3D explainer's kit, with a cast that can act added to it (kit/explainer/story), and so it is
 * drawn on the graphics chip in a minute or two. What is its own is here: what whoever builds it is told, and how loud
 * the voice is at every moment, which is what the lips follow.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ffmpeg } from "./ffmpeg.ts";
import type { Shape } from "./cartoonShape.ts";
import { LOOK_GUIDE } from "./cutoutLook.ts";

/** How loud a voice is, 0 to 1 for every frame at 30 a second, from its samples. */
export function loudnessOf(samples: Float32Array, rate: number): number[] {
  const step = rate / 30, all: number[] = [];
  for (let i = 0; i * step < samples.length; i++) {
    let sum = 0, n = 0;
    for (let j = Math.floor(i * step); j < Math.min(samples.length, Math.floor((i + 1) * step)); j++, n++) sum += samples[j] ** 2;
    all.push(Math.sqrt(sum / Math.max(1, n)));
  }
  // Against its own loud moments, so that a quiet recording opens a mouth as wide as a loud one.
  const top = all.filter((v) => v > 0.002).sort((a, b) => a - b), full = top[Math.floor(top.length * 0.9)] ?? 1;
  return all.map((v) => Math.round(Math.min(1, v / full) * 100) / 100);
}

/** Write `work/voice.json` in `into`, from its voice. Without it the lips move by themselves, so it never stops a film. */
export async function hearVoice(voice: string, into: string): Promise<void> {
  const file = path.join(into, "work", "voice.json"), raw = path.join(into, "work", "voice.f32");
  await mkdir(path.dirname(file), { recursive: true });
  try {
    await ffmpeg(["-i", voice, "-ac", "1", "-ar", "12000", "-f", "f32le", raw], "listen to the voice");
    const bytes = await readFile(raw);
    await writeFile(file, JSON.stringify({ loud: loudnessOf(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length - (bytes.length % 4))), 12000) }));
  } catch {
    if (!existsSync(file)) await writeFile(file, "{}");
  } finally {
    await rm(raw, { force: true });
  }
}

/** The first thing said to it, in place of being pointed at the cartoon skill. */
export const STORY_START = [
  `Build the 3D cartoon that BRIEF.md in this folder describes, and render it to a finished video.`,
  ``,
  `Read BRIEF.md first; it says what is already done and what is left. No skill is needed: everything is in this folder.`,
];

/** How a mouth talks here, in place of what a cartoon's animator is told. */
export const LIPS_3D = [
  `- While somebody's line plays, they are on screen with their face clear, and they are the one talking. Give their part`,
  `  \`voice: "…"\` with the same word as the line's \`who\`, and their lips, head and hands follow the voice by themselves.`,
];

export interface Hero {
  name: string;
  /** What they look like in words. Empty for the channel's own man. */
  look: string;
  /** Whether web/hero.ts is there. */
  drawn: boolean;
}

/** Who the main character is, for whoever builds it. */
export function heroRules3d(hero: Hero | undefined, others: string[]): string[] {
  const rest = [
    `- Everyone else${others.length ? ` but ${others.map((one) => `\`${one}\``).join(" and ")}` : ""} is new. Design each as a \`Look\` in \`web/cast.ts\`: a different build, hair, hat, main colour and age for each, so`,
    `  that nobody could mix them up, and nobody like the main character. The choices:`,
    ...LOOK_GUIDE.map((line) => `  - ${line.trim()}`),
  ];
  if (!hero)
    return [
      `## The cast`,
      ``,
      `Nobody is carried over from another film. Read the narration and design whoever it needs. \`PU_MAO\` belongs to other films; leave him out.`,
      ``,
      ...rest,
    ];
  const code = hero.look ? "HERO" : "PU_MAO";
  return [
    `## ${hero.name}, the main character`,
    ``,
    ...(hero.look && !hero.drawn
      ? [
          `This is what ${hero.name} looks like, in the words of the person who runs the channel:`,
          ``,
          `> ${hero.look}`,
          ``,
          `First of all write that as \`export const HERO: Look = { … }\` in \`web/hero.ts\` (\`import type { Look } from "./who"\`), with everything the words name.`,
        ]
      : [
          `The same person is in every film of this channel and has been drawn already: \`import { ${code} } from "./${hero.look ? "hero" : "stage"}"\`.`,
          `Use \`${code}\` exactly as it is in every shot. Never change a colour, take off the hat or type it out again.`,
          ...(hero.look ? [`In words: "${hero.look}"`] : [`He wears a palm-leaf hat with the flag of Cambodia, a red krama, a blue shirt and a black moustache.`]),
        ]),
    ``,
    `- Calm and quietly amused: the stillest one on screen. A small smile at rest (\`mood: "calm"\`). The shock, the shouting and the`,
    `  arm-waving belong to the people who doubt. Where this story asks for something else, the story wins.`,
    ...rest,
  ];
}

export function storyBrief({ title, idea, script, seconds, frames, quiet, outName, shape, hero, others, speaking, extra, captions, shapeNotes, ending }: {
  title: string; idea: string; script: string; seconds: number; frames: number; quiet: number; outName: string; shape: Shape;
  hero?: Hero; /** The constants of the others who are drawn already. */ others: string[]; speaking: string[]; /** The formula's own look and what is promoted. */ extra: string[];
  captions: string[]; shapeNotes: string[]; ending: string[];
}): string {
  const wide = shape === "wide";
  return [
    `# ${title}`,
    ``,
    `A ${seconds.toFixed(1)}-second 3D cartoon, ${wide ? "1920x1080" : "1080x1920"} at 30 fps, ${frames} frames exactly. The finished film must be \`out/${outName}\`.`,
    ...shapeNotes,
    ``,
    `## The idea it came from`,
    ``,
    idea.trim(),
    ``,
    `## The narration (already spoken, do not change a word of it)`,
    ``,
    "```",
    script,
    "```",
    ``,
    `\`voice.wav\` is that, spoken. \`work/phrases.json\` has the exact start and end of every line, measured.`,
    ``,
    ...speaking,
    ...heroRules3d(hero, others),
    ...extra,
    ``,
    `## What is in this folder`,
    ``,
    `Everything is set up and bundled. Install nothing and download nothing. Read these first, in this order:`,
    ``,
    `- \`web/story.ts\`: **the film. This is the file you replace.** What is there now is a small example that works. Never leave any of it in your film.`,
    `- \`web/act.ts\`: how people act. \`perform(look, part)\` does the walking, talking, blinking and every move in \`Doing\`; \`shot()\` makes cameras.`,
    `- \`web/who.ts\`, only its \`Look\` and what \`actor\` gives back. \`web/props.ts\`: things people use. \`web/parts.ts\`: places, vehicles, loads, skies.`,
    `  \`web/shapes.ts\`: what to build the rest from. \`web/film.ts\`: what a film is made of. All of it comes from \`"./stage"\`.`,
    ``,
    `Leave \`main.ts\`, \`look.ts\`, \`who.ts\` and \`act.ts\` as they are. What you build for this film goes in \`web/story.ts\`, or beside it in`,
    `\`web/world.ts\` (places and props) and \`web/cast.ts\` (people).`,
    ``,
    `## How the picture works`,
    ``,
    `- **It looks like a 3D animated film**: rounded things, real light, soft shadows, no lines round anything. Build with round edges (\`box\` takes a`,
    `  radius) and many real parts, from \`paint\`, \`cloth\`, \`flesh\` and \`shiny\` in \`web/look.ts\`. Nothing is a flat cut-out or drawn on.`,
    `- **It is a comedy that is acted, not a slide show.** With the sound off somebody should still follow the story and laugh. Every line`,
    `  has somebody *doing* what it says: going, taking, dropping, chasing, hiding, falling. Two people standing and talking is the last resort.`,
    `- **Faces tell it.** Give everybody a \`mood\` that changes when something happens to them, one beat after they see it. The listener`,
    `  reacts too: \`look\` at whoever speaks, then \`nod\`, \`laugh\`, \`shock\`, \`facepalm\`.`,
    `- **What they hold and use is real.** \`man.man.hold(thing)\` puts it in a hand, \`.carry(thing)\` in both arms. What is picked up leaves the`,
    `  ground at that moment, and what is put down stays there. Nobody walks through a wall, a table or somebody else.`,
    `- **The place belongs to the story** and changes with it: the yard, the kitchen (\`room\`), the rice field, the market, the river, night. Dress`,
    `  each with six or more things that belong there, some near, some far. Everyday life happens in Cambodia unless the idea says otherwise.`,
    `  A person is 1.7 metres, so build a door 2, a table 0.75 and a buffalo 1.4.`,
    `- **It is timed to the voice.** What a line tells is seen nought to three frames before its word. Every time comes from \`at()\`, \`S()\`, \`E()\`,`,
    `  \`LAST_WORD\` and \`END\`; never type in a second, because the film is drawn again for other languages.`,
    `- **The camera has two ways of working, and the story chooses.** Mix the sizes in both: \`wide\` for a new place, \`full\` for what they do,`,
    `  \`half\` for talk, \`face\` for the joke.`,
    `  - **Cut**: a new scene. For a new place or time, an answer, a shock, a punchline. Two \`shot()\` keys with a small difference keep it alive.`,
    `  - **Glide**: one scene that runs on over two to four lines without a cut, and the camera travels round what happens. For work done step by`,
    `    step in one place (cooking, mending, building), somebody arriving, trouble that grows, a reveal, a quiet moment. A key at every beat,`,
    `    1.5 to 3 seconds apart: come round to one side (\`side\` changes by 0.3 to 0.6 from key to key), push in (\`close\` 0.6 to 0.7) as the thing`,
    `    that matters happens, then draw back and round for who reacts. It leaves for the next beat just before its word. Two keys the same hold it`,
    `    still for a joke. \`side\` stays between -0.9 and 0.9, and there is nothing tall between the camera and them anywhere on its way.`,
    `  Glide where it helps, usually one to three times in a film and never two in a row. A story that never needs it has none. Everywhere else,`,
    `  a new shot for nearly every line, and a change inside a line longer than four seconds.`,
    `  ${wide ? "Pass `wide: true` to `shot` when you use `apart`." : "The picture is tall and narrow: two people fit in it only with `apart`, about 1.2 metres from each other and turned half to us."}`,
    `  For something small in a hand, aim at \`handOf(player, t)\`. Never cut between two shots that are nearly the same.`,
    `- \`face: somebody\` turns people to each other the way actors on a stage do, so the face is still seen. Use that and not an angle when they talk.`,
    `- People are whole in the picture or cut at the waist, never at the ankles, and nobody stands with their back to us while they speak.`,
    `- **Frames are drawn in any order**, so \`pose(t)\` works everything out from \`t\` alone: no Math.random(), no clocks, nothing kept from the frame`,
    `  before. Call \`play(t)\` for everybody in it.`,
    `- Letters on signs are painted with \`write\`, in the font "K", which has Khmer and Latin, in the film's own language and correct.`,
    ``,
    `## The work, in order`,
    ``,
    `1. \`work/PLAN.md\`: one row for each shot with its line, place, camera size, cut or glide (and why it glides), who does what at which word, faces, what is held, and every sound a`,
    `   viewer would expect. Short rows. Say in one line where the biggest laugh is and how the picture sets it up.`,
    `2. \`web/cast.ts\`, \`web/story.ts\`, then \`npm run bundle\`. It has to bundle without a warning.`,
    `3. Look: \`node tools/render.mjs stills/a "<three frames a shot>" --scale 0.5\`, then \`bash tools/sheet.sh stills/a stills/sheet_a.jpg\`, and read the`,
    `   sheet. A still takes a tenth of a second, so take plenty, and look at single ones in full where hands meet things.`,
    `   Look for: somebody floating, sunk or inside something; a hand that misses what it holds; a face hidden, or cut by the edge; somebody facing away`,
    `   from who they talk to; an empty place; a shot like the one before. Then look at six frames in a row of each big move, and at eight across each glide: nobody leaves the picture or is hidden on the way. Fix it, usually in`,
    `   two or three rounds.`,
    `4. Sound: write \`effects()\` in \`audio/audio.py\` with a cue for everything that is seen to happen: \`cues.key\` for an event, \`cues.bed\` for the place.`,
    `   Anything funny gets a laugh: \`K.laugh(r, "man" | "woman" | "giggle" | "child")\` on somebody seen laughing, \`K.boing\`, \`K.bonk\`, \`K.wah_wah\` or \`K.pop\``,
    `   in the pause after a joke. Where the voice itself laughs (ហាហាហា, hahaha), no recorded laugh over it. Set \`MOOD = "deep"\` there only for a sad or`,
    `   frightening story. Then \`python3 audio/audio.py --work work --out .\` and \`python3 audio/mix.py voice.wav music.wav sfx.wav\`. The levels are set for you.`,
    `5. \`node tools/render.mjs frames 0-${frames - 1}\`, about two minutes. Then \`bash tools/finish.sh "${title.replace(/["$`\\]/g, "")}"\` and look at \`out/qa_sheet.jpg\`.`,
    `   A frozen or black stretch is a fault to fix. If the drawing changes after that, delete the frames it changes and draw them again.`,
    `6. Copy the finished film to \`out/${outName}\` if it has another name. Leave \`frames/\` where it is.`,
    ...ending,
    ``,
    `## Rules`,
    ``,
    `- Between frames 0 and ${frames - quiet} something is always moving. The story and everybody in it${hero ? ` but ${hero.name}` : ""} are original: no real living people, no brand marks.`,
    ...captions,
    `- \`titles\` are for a single word that lands a joke, at most two in the film.`,
  ].join("\n");
}
