/**
 * Cartoon shorts: a story, a voice, and a 3D toon world animated to it.
 *
 * The order matters and it is the opposite of how a video is usually made.
 * Here the voice is recorded first and the picture is cut to it — every
 * reaction lands on its word, and nothing is ever sped up or slowed down to
 * fit a shot. That is what makes a narrated cartoon feel performed rather
 * than assembled, and it is the one rule the whole module is arranged around.
 *
 * What happens, in order:
 *
 *  1. The script, written to the shape the `cartoon-audio-short` skill sets
 *     out: hook, setting, escalation, pivot, twist, at about 3.7 words a
 *     second so the finished film lands near the length that was asked for.
 *  2. The voice. Each sentence is spoken on its own but under one film id, so
 *     the engine holds every line to what the first one settled on — the same
 *     voice, the same loudness, the same pace. The lines are then laid end to
 *     end with a real breath between them. Because each line was spoken and
 *     measured separately, the time of every phrase is *known*, not guessed:
 *     `work/phrases.json` is written from measurement.
 *  3. The animation, by the skill, in a folder of its own, with the kit
 *     already set up and the timings already in it. From the skill's point of
 *     view this is its documented Stage 4 entry point: "if an audio file is
 *     already attached, skip to Stage 4".
 *  4. Any other language that was asked for, re-spoken over the frames step 3
 *     drew. Drawing is what a cartoon costs, so it happens once; see
 *     cartoonLanguages.ts for how the picture is re-cut to the new voice and
 *     what that trades away.
 *
 * Step 3 is the only part that hands a shell to the model; the fencing around
 * that lives in skill.ts.
 */

import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { CARTOON_DIR, CARTOON_KIT, FONT_DIR, ROOT } from "./config.ts";
import { duration, ffmpeg } from "./ffmpeg.ts";
import { costFrom, transcriptFolder, withSteps } from "./cartoonCost.ts";
import { askJson } from "./llm.ts";
import { deliver } from "./deliver.ts";
import { LimitReached, runSkill, type Log } from "./skill.ts";
import { wasPaused } from "./jobs.ts";
import { plus, said as costSaid, type Spent } from "./allowance.ts";
import { isKhmer } from "./prompts.ts";
import { pickLanguages } from "./languages.ts";
import { sameLanguage } from "./retell.ts";
import {
  sentences,
  speakScript,
  writeCaptions,
  writePhrases,
  WORDS_PER_SECOND,
  type CartoonVoice,
  type Spoken,
  type Timed,
} from "./cartoonVoice.ts";
import { captionBandFor, PHONE_UI, popLine, type CaptionPosition } from "./captions.ts";
import { makeInLanguage } from "./cartoonLanguages.ts";
import { bothNames, AS_DRAWN, bringHero, DEFAULT_CHARACTER, keepHero, lookFor, lookRules, storyRules } from "./cartoonCast.ts";
import { readJson, writeJson } from "./dub.ts";
import {
  drawnFrames,
  drop,
  note,
  readNote,
  workFolder,
  type Unfinished,
} from "./cartoonResume.ts";

// The useful halves on their own: re-speaking a cartoon needs these and
// nothing else here, and a caller should not have to know they moved.
export { sentences, speakScript, type CartoonVoice, type Timed };

/**
 * How long a cartoon may be.
 *
 * Shorter than fifteen seconds has no room for a twist. Ninety is where the
 * drawing stops being worth it rather than where the story does: a frame
 * takes a little over a second on this machine, so ninety seconds is about
 * twenty-seven hundred frames and the better part of two hours — and the
 * films this engine makes land a little longer than they are asked for, so
 * ninety is in practice closer to a hundred.
 */
export const SHORTEST = 15;
export const LONGEST = 90;

/**
 * How loud the music and effects sit under the narration.
 *
 * A setting rather than a constant because it is taste, and because the one
 * value the kit shipped with was wrong for this engine: -6 dB, read off a
 * reference channel whose narrator is fast and heavily compressed, buried a
 * naturally paced cloned voice. "normal" is a standard narration bed; the
 * music drops a further 6 dB while anybody is speaking either way.
 */
export type MusicLevel = "off" | "quiet" | "normal" | "loud";

/**
 * What each choice means to the kit's mixer: the music and effects *together*,
 * in dB under the voice, measured in the gaps between phrases.
 *
 * Together, because setting them one at a time is what got this wrong twice.
 * The effects a cartoon gets are not a few hits — on a real film the effects
 * track sounded two thirds of the time, which makes it a second bed, and two
 * stems that are each quiet enough are not quiet enough added up.
 */
const BED_DB: Record<MusicLevel, number> = { off: -60, quiet: -26, normal: -20, loud: -13 };

/** How much further the bed drops while anybody is actually speaking. */
const DUCK_DB: Record<MusicLevel, number> = { off: 0, quiet: 8, normal: 8, loud: 6 };

/**
 * The effects the story depends on — a laugh, a fall, a coin — at their
 * loudest moment, against the voice.
 *
 * Apart from the bed on purpose. Mixed in with it they were turned down with
 * it, and a village laughing at the hero came out as quiet as the crickets.
 * They are short, so they can be heard without hiding a word.
 */
const HIT_DB: Record<MusicLevel, number> = { off: -60, quiet: -12, normal: -8, loud: -6 };

/**
 * The mix levels, as environment the kit's `mix.py` reads for itself.
 *
 * Handed to the tools rather than written into the brief on purpose: the
 * model runs the mixer, and a number it has been *asked* to use is a number
 * it can round, forget or improve on, while one in the environment is simply
 * what the tool does.
 */
export function mixSetting(level: MusicLevel = "normal"): Record<string, string> {
  const pick: MusicLevel = BED_DB[level] === undefined ? "normal" : level;
  return { BED_DB: String(BED_DB[pick]), DUCK_DB: String(DUCK_DB[pick]), HIT_DB: String(HIT_DB[pick]) };
}

/**
 * Everything the kit's tools are told, as environment.
 *
 * `CAPTION_FONTS` is here and not in the brief for the same reason the mix
 * levels are: the caption font is a static Black cut that lives in this
 * repository and is not installed on the machine, so libass has to be pointed
 * at the folder. A path in a brief is a path that can be mistyped; a path in
 * the environment is simply where `finish.sh` looks.
 */
export const cartoonSetting = (request: CartoonRequest): Record<string, string> => ({
  ...mixSetting(request.music),
  ...(request.captions === false ? {} : { CAPTION_FONTS: FONT_DIR }),
});

export interface CartoonRequest {
  /** What the film is about, in the person's own words. */
  idea: string;
  /** Roughly how long, in seconds. Clamped to 15–60. */
  seconds?: number;
  /** The narration, if it has already been written or edited by hand. */
  script?: string;
  /** The title, if the script came with one. */
  title?: string;
  /**
   * Who the film is about: the channel's standing character.
   *
   * A name only; the look is `appearance`, below. See cartoonCast.ts, which
   * is where the recurring character is specified.
   * Empty means the default, which is the character this engine was built
   * around rather than a placeholder.
   */
  character?: string;
  /**
   * What that character looks like, in the person's own words.
   *
   * Empty means the channel's own man out of the kit. The same words give the
   * same drawing in every film; see `bringHero`.
   */
  appearance?: string;
  /** One particular drawing, picked from the list of them. See castStore.ts. */
  cast?: string;
  /**
   * What the script is written in. Khmer unless something says otherwise:
   * this engine is a Khmer studio first, and a blank box should give the
   * person who left it blank the language they make films in.
   */
  language?: string;
  /**
   * Every language a film is wanted in, the script's own included.
   *
   * The first one is drawn; the rest are re-spoken over its frames. See
   * cartoonLanguages.ts for what that costs and what it trades away.
   */
  languages?: string[];
  /** How loud the music and effects sit under the voice. Normal if unsaid. */
  music?: MusicLevel;
  /**
   * Burn the spoken words into the picture, pop-and-highlight. On unless it
   * is turned off: a cartoon is watched muted in a feed as often as not.
   */
  captions?: boolean;
  /**
   * Where the captions sit: along the bottom, above the phone's own
   * interface, or across the middle of the picture.
   *
   * It has to be chosen before anything is drawn, not after, which is why it
   * is here and not a switch on a finished film: the brief reserves that
   * strip, and the world is built around it.
   */
  captionsAt?: CaptionPosition;
  /**
   * A folder of the person's own to put a copy of each film in.
   *
   * The library here is named for the machine — `608a60292abd49fd.mp4` and
   * `608a60292abd49fd-2.mp4` — which is fine for an app reading its own meta
   * files and useless for somebody with two videos to post. A copy goes to
   * this folder under the film's own title instead, each language under its
   * own: see deliver.ts, and `title` in cartoonLanguages.ts for where the
   * other languages' titles come from.
   */
  saveTo?: string;
  voice: CartoonVoice;
}

export interface CartoonResult {
  id: string;
  title: string;
  /** The finished film, a name inside the cartoons folder. */
  file: string;
  seconds: number;
  bytes: number;
  created: number;
  /** The narration, kept so a second version can start from it. */
  script: string;
  /** The voiceover on its own, for re-cutting without speaking it again. */
  voice?: string;
  /** What this one is narrated in. */
  language?: string;
  /**
   * What ties one film's languages together on disk, so opening one of them
   * later finds the rest. Only set when there is more than one.
   */
  set?: string;
  /**
   * The other languages of the same film, on the one that was drawn. The
   * page shows them beside it rather than as unrelated videos.
   */
  also?: CartoonResult[];
  /** Where the person's own copy of this one went, if they asked for one. */
  saved?: string;
  /**
   * What it cost: tokens, and the share of a five-hour window.
   *
   * The share is measured off the CLI rather than converted from the tokens —
   * see allowance.ts for why that is the only honest way to have it. A
   * resumed film carries the total of every run that went into it, because
   * what anybody wants to know is what the film cost, not what its last
   * attempt cost.
   */
  spent?: Spent;
}

export interface WrittenScript {
  title: string;
  script: string;
  words: number;
  /** How long it should take to say, at this engine's measured rate. */
  seconds: number;
}

const ScriptSchema = z.object({
  title: z.string().min(3).max(80),
  script: z.string().min(20),
});

const clamp = (n: number | undefined, low: number, high: number, fallback: number) =>
  Math.min(high, Math.max(low, Math.round(Number.isFinite(n) ? (n as number) : fallback)));

export const lengthOf = (request: CartoonRequest) => clamp(request.seconds, SHORTEST, LONGEST, 25);

/**
 * What the script is written in.
 *
 * Khmer when nothing was chosen. The page offers a list and remembers the
 * choice, so a blank here means a caller that never asked — and this engine's
 * voices, its pronunciation rules and the films made with it are Khmer.
 */
export const spokenIn = (request: CartoonRequest) => request.language?.trim() || "Khmer";

const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/**
 * How many beats the middle of the story gets.
 *
 * The shape is the same at every length — hook, setting, escalation, pivot,
 * twist — but the escalation is the only part that can absorb more time. Left
 * at "two to four" a ninety-second film does not get a bigger story, it gets
 * the same story told slowly, which is the one way a longer cartoon is worse
 * than a short one.
 */
const beats = (seconds: number) =>
  seconds > 60 ? "five to seven beats" : seconds > 35 ? "three to five beats" : "two to four beats";

/** The script, to the skill's formula. */
export async function writeScript(request: CartoonRequest, log: Log = () => {}): Promise<WrittenScript> {
  const seconds = lengthOf(request);
  const target = Math.round(seconds * WORDS_PER_SECOND);
  const khmer = isKhmer(spokenIn(request));

  log(`Writing a ${seconds}s script — about ${target} words.`);
  const appearance = await lookFor(request.appearance, request.cast);
  const prompt = [
    `Write the narration for a ${seconds}-second animated cartoon short.`,
    ``,
    `The idea, in the film-maker's own words:`,
    request.idea.trim(),
    ``,
    `Shape it like this, in order:`,
    `1. Hook. One sentence, no setup: the surprising fact, stated flat.`,
    `2. Setting, one or two lines: when, where, who, and one concrete detail.`,
    `3. Escalation, ${beats(seconds)}, each bigger than the last. Others doubt or mock. One exaggeration joke.`,
    `4. The pivot: "But when…" or "You see," introducing the real mechanism, often through an everyday comparison.`,
    `5. The twist. Short, ironic, and the last words of the film.`,
    ``,
    `Rules:`,
    `- Narration only. No stage directions, no speaker labels, no scene headings, nothing in brackets.`,
    `- About ${target} words. Within ten per cent either way.`,
    `- Sentences of roughly eight to fifteen words. Contractions. Numbers written as words.`,
    `- Never describe what the viewer can already see.`,
    `- Every sentence must be something that can be *shown*: a thing happening, with a cause and an effect.`,
    `- The characters and the story are original. No real living people, no brands, no logos.`,
    ...storyRules(request.character ?? DEFAULT_CHARACTER, spokenIn(request), appearance),
    khmer
      ? `- Write it in Khmer, in natural spoken Khmer, ending each sentence with ។`
      : `- Write it in plain spoken ${spokenIn(request)}.`,
    ``,
    `Answer as JSON: {"title": "five to eight words, curiosity-driven", "script": "the narration"}`,
  ].join("\n");

  const got = await askJson(prompt, ScriptSchema, { timeoutMs: 5 * 60_000 });
  const script = got.script.replace(/\s+\n/g, "\n").trim();
  const words = countWords(script);
  log(`  "${got.title}" — ${words} words, about ${(words / WORDS_PER_SECOND).toFixed(0)}s`);
  return { title: got.title.trim(), script, words, seconds: words / WORDS_PER_SECOND };
}

/** The kit, copied into the job's folder and ready to render. */
async function setUpKit(work: string, log: Log): Promise<void> {
  if (!existsSync(path.join(CARTOON_KIT, "tools", "setup.sh"))) {
    throw new Error(
      `The cartoon render kit is not installed at ${path.relative(ROOT, CARTOON_KIT)}. ` +
        `Nothing can be animated without it — see kit/cartoon/README.md.`,
    );
  }
  if (!existsSync(path.join(CARTOON_KIT, "node_modules", "three"))) {
    throw new Error(
      `The cartoon kit has no packages installed. Run: cd ${path.relative(ROOT, CARTOON_KIT)} && npm install`,
    );
  }
  /*
   * Already here, from an attempt that was cut off.
   *
   * `setup.sh` copies `web/` and `tools/` into the project, and running it a
   * second time over a folder that has them would bury the world the model
   * built under a copy of the kit's own — which is the one thing a resumed
   * film cannot afford to lose.
   */
  if (existsSync(path.join(work, "web", "main.ts"))) {
    log("The render engine is already set up in this folder.");
    // Except for sounds the kit has gained since. The brief is written fresh
    // each time and names them, so a folder from before they existed would be
    // asked for files it does not have. Never `audio.py`: that is the story's.
    const sounds = path.join(work, "audio");
    if (existsSync(sounds) && !existsSync(path.join(sounds, "key_sfx.py"))) {
      for (const part of ["key_sfx.py", "laughs", "mix.py", "dsp.py"]) {
        await cp(path.join(CARTOON_KIT, "audio", part), path.join(sounds, part), { recursive: true });
      }
    }
    return;
  }

  log("Setting up the render engine…");
  await new Promise<void>((resolve, reject) => {
    const child = spawn("bash", [path.join(CARTOON_KIT, "tools", "setup.sh"), work], { stdio: ["ignore", "pipe", "pipe"] });
    let trouble = "";
    child.stderr.on("data", (d) => (trouble += d));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`The kit would not set up: ${trouble.trim().slice(0, 300)}`)),
    );
  });
}

function brief(
  request: CartoonRequest,
  title: string,
  script: string,
  seconds: number,
  frames: number,
  outName: string,
  /** The described character is already drawn, in web/hero.ts. */
  drawnBefore: boolean,
): string {
  return [
    `# ${title}`,
    ``,
    `A ${seconds.toFixed(1)}-second vertical cartoon short, 1080x1920 at 30 fps, ${frames} frames exactly.`,
    ``,
    `## The idea it came from`,
    ``,
    request.idea.trim(),
    ``,
    `## The narration (already spoken — do not change a word of it)`,
    ``,
    "```",
    script,
    "```",
    ``,
    `## What is already done`,
    ``,
    `- \`voice.wav\` is the finished voiceover. It is never re-timed, never sped up, never cut.`,
    `- \`script.txt\` is the text above.`,
    `- \`work/phrases.json\` holds the exact start and end frame of every line. These are **measured**, not`,
    `  estimated: each line was spoken on its own and its length read back from the engine. Do not re-run`,
    `  \`tools/timing.py\`; it exists for voiceovers that arrive from somewhere else.`,
    `- The render kit is set up in this folder, bundled and ready. \`node_modules\` is linked, so install nothing.`,
    ``,
    ...lookRules(request.character ?? DEFAULT_CHARACTER, request.appearance, drawnBefore),
    ``,
    `## What to make`,
    ``,
    `The finished film must be \`out/${outName}\` in this folder. Nothing else matters.`,
    ``,
    `Work through Stage 4 of the cartoon-audio-short skill, starting at 4.2 — 4.0 and 4.1 are done above:`,
    ``,
    `1. **4.2 Shot plan.** Write \`work/PLAN.md\` before any code: one row per shot with frames, the words it`,
    `   carries, the setting, the light, the camera move, who is in it and what they do, and the sound cues.`,
    `   In the sound column name every sound a viewer would expect: each laugh, fall, hit, gasp, splash, animal,`,
    `   door, coin or clap of thunder that is seen or spoken of. This column is the checklist for 4.7.`,
    `   Usually one shot per line of narration. Illustrate every sentence literally; the props carry the jokes.`,
    `2. **4.3–4.5 Build it.** The world goes in \`web/world.ts\`, the shot and camera timeline in \`web/story.ts\`,`,
    `   the cast in \`web/cast.ts\`. The engine around them — the toon materials, the ink pass, the cards, the`,
    `   lens blur, the grade, \`web/main.ts\` — stays as it is. Run \`npm run bundle\` after every edit.`,
    `3. **4.6 Look check, before the long render.** \`node tools/render.mjs stills/a "<middles of each shot>"`,
    `   --scale 0.5\` then \`bash tools/sheet.sh stills/a stills/sheet_a.jpg\`, and look at the sheet. Fix what`,
    `   is wrong before rendering ${frames} frames.`,
    `4. **4.7 Sound.** Rewrite the cue table in \`audio/audio.py\` for this story, then:`,
    `   \`python3 audio/audio.py --work work --out .\` and \`python3 audio/mix.py voice.wav music.wav sfx.wav\`.`,
    `   Two kinds of cue, and the difference decides whether anybody hears it:`,
    `   - \`cues.key(t, sound, size)\` — the story needs it. Heard clearly, even while the voice speaks.`,
    `   - \`cues.bed(t, sound)\` — the place it happens in: wind, rain, insects, footsteps. As quiet as the music.`,
    `   Every sound in the plan's sound column that belongs to an event is a \`key\`. \`"big"\` is for the two to`,
    `   four biggest moments of the film, \`"small"\` for whooshes and passing details, the default for the rest.`,
    `   **Anything funny gets a laugh.** When the narration says somebody laughs, or a character is seen`,
    `   laughing, use \`K.laugh(r, "man" | "woman" | "giggle" | "child" | "animal")\` or \`K.crowd_laugh(r)\``,
    `   on it — they are real recordings; never build a laugh from \`vox\`. When a line is a joke and nobody in`,
    `   the picture laughs, put a reaction on the punchline instead — \`K.boing\`, \`K.bonk\`, \`K.wah_wah\`,`,
    `   \`K.pop\`, or one short giggle — and start it in the pause after the line when there is one, so it does`,
    `   not cover the words that make it funny. Sad, frightening or tender lines get none of this.`,
    `   \`audio/key_sfx.py\` also has \`gasp\`, \`fall\`, \`slide\`, \`ding\`, \`tada\`, \`thunder\` and \`rain\`; read its`,
    `   docstrings. Before moving on, go down the plan's sound column and check each one has its cue.`,
    `   The levels are set for you and \`mix.py\` prints what it did. Do not pass levels, edit them in`,
    `   \`mix.py\`, or re-balance the stems by hand: the voice has to be the loudest thing in the film and`,
    `   that is already arranged. Write the cues; the mixer decides how loud they end up.`,
    `5. **4.8 Render and finish.** \`node tools/render.mjs frames 0-${frames - 1}\` (\`RESUME=1\` continues an`,
    `   interrupted one), then \`bash tools/finish.sh "${title.replace(/"/g, "")}"\`. Look at \`out/qa_sheet.jpg\`:`,
    `   a frozen span or a black frame needs fixing, not shipping.`,
    `6. Rename or copy the finished file to \`out/${outName}\` if \`finish.sh\` named it something else.`,
    ``,
    `## Rules`,
    ``,
    `- The picture is timed to the voice. Every visual reaction lands nought to three frames **before** its word.`,
    ...(request.captions === false
      ? [`- No captions. Diegetic text — a sign, a carved message — is fine, and it must read the right way round.`]
      : captionRules(request.captionsAt ?? "bottom")),
    `- The story is original and so is everyone in it but ${bothNames(request.character ?? DEFAULT_CHARACTER)},`,
    `  who is the channel's own recurring character, specified above. No real living people, no brand marks.`,
    `- Nothing is static for four frames or more. Idle, blink and breathe every character.`,
    `- \`kit/cartoon/README.md\` in this folder's parent project and \`STYLE_BIBLE.md\` beside you describe the look.`,
    `- Leave the \`frames\` folder where it is when you are done. This film may be spoken again in`,
    `  another language and re-cut from those exact frames, so they are not scratch files.`,
    `- In \`audio/audio.py\`, place every cue from \`work/phrases.json\` — a phrase's index, start or end —`,
    `  rather than from a time you have typed in. The same reason: another language's lines fall at`,
    `  different moments, and cues read from the phrase table move with them while typed seconds do not.`,
  ].join("\n");
}

/**
 * What the picture is told about the words that will be laid over it.
 *
 * The skill has no notion of a safe area and will put a sign, a card or a
 * character's face exactly where a caption lands — the explainer did, and the
 * label came back underneath the words. So the strip is claimed in advance,
 * and it is claimed from the same arithmetic that places the line.
 */
function captionRules(at: CaptionPosition): string[] {
  const band = captionBandFor(at);
  const shared = [
    `- **Do not draw the narration.** The spoken words are burned into the picture as \`finish.sh\``,
    `  encodes the film: one line of large type centred at y≈${popLine(at)} of 1920, with the word being`,
    `  spoken lit up. They are already written, in \`work/captions.ass\`, timed to the voice — leave`,
    `  that file alone and encode with \`finish.sh\`, which burns it in. Subtitles of your own would`,
    `  sit on top of them.`,
  ];
  if (at === "middle") {
    return [
      ...shared,
      `- **Keep the middle band clear.** Nothing that has to be read, and no face, may sit between`,
      `  y=${band.top} and y=${band.bottom} of 1920 — that strip crosses the centre of the picture, so compose`,
      `  around it: faces and the thing a shot is about go above it or below it, never in it. Scenery,`,
      `  ground, bodies, gradients and glow may run through it; only things that must be read, and`,
      `  faces, may not. A caption across a character's mouth is the one thing every viewer notices.`,
      `- This is a harder band to keep than the usual one at the bottom, and it is deliberate: the`,
      `  film-maker asked for the words across the middle. Frame wider, or lower the horizon, rather`,
      `  than shrinking everything.`,
      `- Diegetic text — a sign, a carved message — is fine outside that strip, and it must read the`,
      `  right way round.`,
    ];
  }
  return [
    ...shared,
    `- **Keep the bottom of the frame clear.** Nothing that has to be read, and no face, may sit below`,
    `  y=${band.top}: no signs, labels, cards, titles or lettering, and no character's head placed`,
    `  down there. Scenery, ground, bodies, gradients and glow may run through it — only things that`,
    `  must be read, and faces, may not. A caption across a character's mouth is the one thing every`,
    `  viewer notices. The band is that tall for two reasons: the words themselves, and the phone.`,
    `  On TikTok the post's caption, the username, the music ticker and the row of buttons cover the`,
    `  bottom ${PHONE_UI.bottom} px of the video whatever is underneath them, so the words sit just above that`,
    `  line and the picture sits above the words.`,
    `- Diegetic text — a sign, a carved message — is fine above that line, and it must read the right`,
    `  way round.`,
  ];
}

/** ffmpeg filter arguments treat ':' and '\\' as syntax, even inside a path. */
const filterPath = (file: string) =>
  file.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");

/**
 * The captions, whatever route the film took to being encoded.
 *
 * `finish.sh` burns them in during the one encode that makes the film and
 * leaves `work/captions.burned` behind to say it did. That is the cheap path
 * and the one the brief asks for — but the model holds the shell in that
 * stage, and a film it encoded by hand, or in a project set up before this
 * existed, would come back silently without them after an hour of drawing.
 * So the marker is checked, and if it is missing the words go on in a pass of
 * their own: a minute or two of CPU and one generation of h264, against
 * losing the thing that was asked for.
 */
async function ensureCaptions(
  work: string,
  film: string,
  request: CartoonRequest,
  log: Log,
  signal?: AbortSignal,
): Promise<void> {
  if (request.captions === false) return;
  const ass = path.join(work, "work", "captions.ass");
  if (!existsSync(ass)) return;
  if (existsSync(path.join(work, "work", "captions.burned"))) return;

  log("The encode did not take the captions in; burning them on now.");
  const burned = film.replace(/\.mp4$/, "") + "-captioned.mp4";
  await ffmpeg(
    [
      "-i", film,
      "-vf", `ass=filename=${filterPath(ass)}:fontsdir=${filterPath(FONT_DIR)}`,
      "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p",
      "-profile:v", "high", "-level", "4.2",
      "-c:a", "copy", "-movflags", "+faststart",
      burned,
    ],
    "burn the captions in",
    signal,
    30 * 60_000,
  );
  await rename(burned, film);
}

/**
 * Where the CLI keeps the conversation for a folder.
 *
 * Checked before a resumed run asks to carry one on, because `--resume` with
 * an id the CLI has never heard of fails the whole run — and the fallback is
 * perfectly good: the folder holds the work whether or not the reasoning
 * that made it survived. The CLI names the folder after the path with the
 * slashes turned into dashes.
 */
function sessionOnDisk(work: string, session?: string): boolean {
  if (!session) return false;
  if (!process.env.HOME) return false;
  return existsSync(path.join(transcriptFolder(work), `${session}.jsonl`));
}

/**
 * The voiceover, read back off the folder instead of spoken again.
 *
 * Speaking is minutes of GPU and, more to the point, every line would come
 * back a shade different — and the frames that are already drawn were cut to
 * the old ones. So a resumed film either uses exactly the voice it was drawn
 * to or it is not resumable at all.
 */
async function spokenAlready(state: Unfinished): Promise<Spoken> {
  const work = workFolder(state.id);
  const here = path.join(work, "voice.wav");
  // After the drawing stage the voiceover has moved into the library.
  const moved = path.join(CARTOON_DIR, `${state.id}-voice.wav`);
  const file = existsSync(here) ? here : moved;
  if (!existsSync(file)) {
    throw new Error("The voiceover this film was drawn to is gone, so there is nothing to carry on from.");
  }
  const timing = await readJson<{ duration: number; phrases: Timed[] }>(
    path.join(work, "work", "phrases.json"),
  );
  if (!timing?.phrases?.length) {
    throw new Error("The measured timings are gone, so the picture could not be cut to the voice again.");
  }
  return { file, seconds: timing.duration, phrases: timing.phrases };
}

/** The film this one already drew, read back from the library. */
async function drawnBefore(state: Unfinished): Promise<CartoonResult> {
  const saved = await readJson<CartoonResult>(path.join(CARTOON_DIR, `${state.id}.json`));
  if (saved?.file) return saved;
  // The meta file is gone but the film is not: enough of it can be measured.
  const file = path.join(CARTOON_DIR, state.outName);
  const { size } = await stat(file);
  return {
    id: state.id,
    title: state.title,
    file: state.outName,
    seconds: await duration(file).catch(() => state.seconds),
    bytes: size,
    created: Date.now(),
    script: state.script,
    language: state.language,
    set: state.extras.length ? state.id : undefined,
  };
}

/**
 * The finished film in a work folder, if there is one.
 *
 * Asked twice: after the skill runs, and — on a resumed film — before it is
 * asked to run at all. The second one matters more than it looks. A render
 * whose engine restarted under it leaves the model still drawing as an
 * orphan, and half an hour later there is a finished film in `out/` that
 * nothing is coming to collect. Without this check, resuming that would pay
 * a second time for a film that is already made.
 */
async function madeFilm(work: string, outName: string): Promise<string> {
  const named = path.join(work, "out", outName);
  if (existsSync(named)) return named;
  const dir = path.join(work, "out");
  if (!existsSync(dir)) return "";
  const any = (await readdir(dir)).find((name) => name.endsWith(".mp4"));
  return any ? path.join(dir, any) : "";
}

/**
 * Is something still writing to this folder?
 *
 * An orphaned renderer carries on drawing after the engine that started it
 * has gone, and a second one started into the same folder would fight it
 * frame by frame. Two minutes is comfortably longer than the gap between
 * frames — a frame takes a second or two — and comfortably shorter than
 * anybody's patience.
 */
export async function stillBusy(work: string): Promise<boolean> {
  const fresh = async (dir: string) => {
    try {
      const names = await readdir(dir);
      const times = await Promise.all(
        names.slice(-40).map((name) => stat(path.join(dir, name)).then((f) => f.mtimeMs).catch(() => 0)),
      );
      return Math.max(0, ...times);
    } catch {
      return 0;
    }
  };
  const last = Math.max(await fresh(path.join(work, "frames")), await fresh(path.join(work, "out")));
  return last > 0 && Date.now() - last < 120_000;
}

/** What to ask the skill for, which depends on what it has already done. */
export function animationPrompt(
  state: Unfinished,
  how: { carryingOn: boolean; inSession: boolean; drawn: number },
): string {
  const { outName, frames } = state;
  if (how.carryingOn && how.inSession) {
    // The conversation came back, so it remembers its own plan, its world and
    // why it made every choice. Saying it all again would only argue with it.
    return [
      `You were cut off part way through this film — the run ended on its own, not because`,
      `anything you did was wrong. The folder is exactly as you left it and you are back in it now.`,
      ``,
      how.drawn
        ? `${how.drawn} of ${frames} frames are already rendered in frames/.`
        : `No frames are rendered yet.`,
      `RESUME=1 is set in the environment, so tools/render.mjs skips any frame whose jpeg is already`,
      `on disk — run it over the whole range and it will only draw what is missing.`,
      ``,
      `Carry on from where you stopped. Do not start the world again and do not re-do the voice or`,
      `the timings. The finished video must be out/${outName}.`,
      ``,
      `When it is done, say DONE and the one-line title of the film.`,
    ].join("\n");
  }

  const carryOn = how.carryingOn
    ? [
        ``,
        `This film was started before and cut off part way through. You are not beginning from nothing:`,
        `look at what is in the folder before you decide anything.`,
        how.drawn
          ? `- frames/ already holds ${how.drawn} of the ${frames} frames. RESUME=1 is set, so`
          : `- frames/ is empty, so nothing has been rendered yet.`,
        how.drawn
          ? `  tools/render.mjs skips frames that are already on disk: run it over the whole range and`
          : `- web/ may already hold a part-built world — read it before you write over it.`,
        how.drawn
          ? `  it will only draw the ones that are missing. Those frames were drawn from the world in`
          : `- work/PLAN.md, if it is there, is the shot plan you wrote last time. Follow it.`,
        how.drawn
          ? `  web/ as it stands, so do not change the world now unless you delete the frames it drew.`
          : `- stills/ may hold look checks you already took.`,
        `- Carry on from there rather than starting over; the drawing is what this costs.`,
      ]
    : [];

  return [
    `Use the cartoon-audio-short skill to animate the voiceover in this folder.`,
    ``,
    `The brief is in BRIEF.md. Read it first; it says what is already done and what is left.`,
    ...carryOn,
    ``,
    `You are running headless: there is nobody to answer questions, so make every decision`,
    `yourself and keep going to the finished file.`,
    ``,
    `Notes for this machine:`,
    `- The render kit is already set up in this folder and its packages are linked. Install nothing,`,
    `  download nothing, and do not run the skill's Stage 4.0 — it is done.`,
    `- ffmpeg, python3 (with numpy and scipy) and Playwright's Chromium are all here and working.`,
    `  Do not go looking for a different ffmpeg: the one you find first is the working one.`,
    `- Stage 4.1 is done as well. work/phrases.json holds measured times; trust it over any re-alignment.`,
    `- The finished video must be out/${outName} in this folder.`,
    ``,
    `When it is done, say DONE and the one-line title of the film.`,
  ].join("\n");
}

/** When an allowance comes back, in the words a person would use. */
const backAt = (ms: number) => {
  const when = new Date(ms);
  const sameDay = when.toDateString() === new Date().toDateString();
  const time = when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? `at ${time}` : `${when.toLocaleDateString([], { weekday: "long" })} at ${time}`;
};

/**
 * The expensive stage: a world, a plan and every frame of it.
 *
 * Everything this writes lands in the work folder as it goes, which is what
 * makes the stage resumable at all. The note is the only thing that is not
 * already there — it says which conversation was doing the drawing and what
 * the film was for.
 */
async function animate(
  state: Unfinished,
  said: Spoken,
  log: Log,
  signal: AbortSignal | undefined,
  carryingOn: boolean,
): Promise<CartoonResult> {
  const { id, request, outName, frames } = state;
  const work = workFolder(id);

  /*
   * It may already be made.
   *
   * A render whose engine restarted under it leaves the model drawing as an
   * orphan with nobody to hand the film to. Half an hour later `out/` holds
   * a finished video and the library holds nothing. Looking first costs a
   * directory listing; not looking costs the whole hour again.
   */
  const standing = carryingOn ? await madeFilm(work, outName) : "";
  if (standing) {
    log(`The film is already encoded here: out/${path.basename(standing)}.`);
    log("  nothing left to draw — collecting it.");
    return collect(state, standing, said, state.title, log, signal);
  }

  log("");
  await setUpKit(work, log);
  const drawnBefore = await bringHero(work, request.appearance, request.cast);
  // A film being carried on still has its drawing when the list no longer does.
  const appearance = (await lookFor(request.appearance, request.cast)) || (drawnBefore ? AS_DRAWN : "");
  if (drawnBefore) log("Using the same drawing of the main character as before.");
  await writeFile(
    path.join(work, "BRIEF.md"),
    brief({ ...request, appearance }, state.title, state.script, state.seconds, frames, outName, drawnBefore),
  );

  const drawn = await drawnFrames(id);
  const inSession = carryingOn && sessionOnDisk(work, state.session);
  if (carryingOn) {
    log(
      drawn
        ? `Carrying on: ${drawn} of ${frames} frames are already drawn and will not be drawn again.`
        : `Carrying on: the voice and the timings are done; the drawing had not got to a frame yet.`,
    );
    log(
      inSession
        ? `  back inside the conversation that was drawing it, so it still knows its own plan`
        : `  that conversation is no longer on disk, so it reads the folder instead`,
    );
  }

  log(`Animating ${frames} frames to the voice — this is the long part.`);
  log(`  working in ${path.relative(ROOT, work)}`);
  const { code, announced, said: printed, trouble, limited, spent } = await runSkill({
    work,
    session: state.session,
    resume: inSession,
    setting: {
      ...cartoonSetting(request),
      // tools/render.mjs skips a frame whose jpeg is already on disk when
      // this is set. On a first run it changes nothing — frames/ is empty —
      // and on a resumed one it is the whole saving.
      ...(carryingOn ? { RESUME: "1" } : {}),
    },
    prompt: animationPrompt(state, { carryingOn, inSession, drawn }),
    log,
    signal,
    doing: (name, what) => {
      if (name === "Write" && /PLAN\.md$/.test(what)) return "planning the shots";
      if (name === "Write" && /(world|story|cast)\.ts$/.test(what)) return "building the world";
      if (name === "Bash" && /render\.mjs frames/.test(what)) return "rendering frames";
      if (name === "Bash" && /render\.mjs stills/.test(what)) return "taking test stills";
      if (name === "Bash" && /sheet\.sh/.test(what)) return "looking at its own stills";
      if (name === "Bash" && /audio\.py|mix\.py/.test(what)) return "making the sound";
      if (name === "Bash" && /finish\.sh/.test(what)) return "encoding the film";
      if (name === "Bash" && /bundle/.test(what)) return "bundling the page";
      if (name === "Read" || name === "Skill") return "reading the skill";
      if (name === "Edit") return "fixing what it found";
      return undefined;
    },
  });

  if (signal?.aborted) {
    /*
     * Stopped on purpose, part way through the expensive stage.
     *
     * Every frame drawn so far is on disk and `RESUME=1` will skip all of
     * them, so this costs nothing but the minute it was in the middle of.
     * The note is what turns that from "an abandoned folder" into a Resume
     * button, and the reason on it is what keeps the allowance clock's hands
     * off a film somebody deliberately put down.
     */
    const kept = await drawnFrames(id);
    const paused = wasPaused(signal);
    await note({
      ...state,
      stage: "animation",
      stopped: {
        why: paused ? "paused" : "other",
        at: Date.now(),
        said: paused ? "you paused it" : "it was stopped",
      },
      spent: spent ? plus(state.spent, spent) : state.spent,
    });
    if (paused) {
      log("");
      log(`Paused. ${kept ? `${kept} drawn frames are` : "The voice and the timings are"} saved.`);
      log(`  press Resume whenever you like — it carries on from here and redraws nothing`);
      throw new Error(
        `Paused${kept ? ` with ${kept} of ${frames} frames drawn` : ` before the first frame`}. ` +
          `Nothing is lost — press Resume whenever you want it to carry on.`,
      );
    }
    throw new Error("Cancelled.");
  }

  const found = await madeFilm(work, outName);
  if (!found) {
    /*
     * Nothing came out — so write down where it got to before saying so.
     *
     * This is the moment the whole file exists for. An hour of drawing ends
     * here whenever the allowance runs out, and until there was a note to
     * come back to, the only way on was to pay for that hour again.
     */
    const why =
      limited?.said ??
      (trouble.trim().split("\n").slice(-2).join(" ") || printed.trim().slice(-400)).slice(0, 200);
    await note({
      ...state,
      stage: "animation",
      stopped: { why: limited ? "limit" : "other", at: Date.now(), resets: limited?.resets, said: why },
      /*
       * Meeting the limit again is not a failed attempt.
       *
       * cartoonWatch.ts stops offering a film after a few automatic attempts
       * that went wrong, which is right for a film that is broken and wrong
       * for one that is only waiting: a five-hour window can easily close on
       * the same film twice. So the limit puts the count back to nought and
       * everything else leaves it where the watcher set it.
       */
      auto: limited ? { ...state.auto, tries: 0 } : state.auto,
      // An hour that produced nothing still spent an hour's allowance, and a
      // film resumed three times cost all three — so the running total is
      // kept on the note, not worked out from the last attempt.
      spent: spent ? plus(state.spent, spent) : state.spent,
    });
    const kept = await drawnFrames(id);
    const safe =
      `Nothing is lost: the script, the voice, the timings` +
      (kept ? ` and ${kept} drawn frames` : ``) +
      ` are saved — press Resume to carry on from here.`;
    if (limited) {
      // Typed, so a list of cartoons can tell "wait for the window" apart
      // from "this one is broken" without reading the sentence below.
      throw new LimitReached(
        `The usage limit stopped it while it was drawing` +
          (limited.resets ? `. It comes back ${backAt(limited.resets)}` : ``) +
          `. ${safe}`,
        limited.resets,
      );
    }
    throw new Error(
      (code === 0
        ? `The skill finished without producing a film. It said: ${why.slice(0, 300)}`
        : `Claude Code exited ${code}: ${why.slice(0, 300)}`) + ` ${safe}`,
    );
  }

  return collect(state, found, said, announced || state.title, log, signal, spent ?? undefined);
}

/**
 * A finished video in a work folder becomes a film in the library.
 *
 * Its own function because there are two ways to arrive here — the skill just
 * made it, or it was made by a run that nothing was left to receive it — and
 * the second must not be a lesser path. Captions, the voiceover, the person's
 * own copy and the meta file are all the same either way.
 */
async function collect(
  state: Unfinished,
  found: string,
  said: Spoken,
  title: string,
  log: Log,
  signal: AbortSignal | undefined,
  /** What the run that produced it cost, when a run produced it. */
  spent?: Spent,
): Promise<CartoonResult> {
  const { id, request, outName } = state;
  const work = workFolder(id);

  await ensureCaptions(work, found, request, log, signal);
  // The first film to draw a described character sets how they look from now
  // on. Never worth losing a finished film over.
  if (await keepHero(work, request.appearance, request.character, request.cast).catch(() => false))
    log("Kept the main character's drawing, so the next film with this appearance matches.");

  await rename(found, path.join(CARTOON_DIR, outName));
  const voiceName = `${id}-voice.wav`;
  await rename(said.file, path.join(CARTOON_DIR, voiceName)).catch(() => {});

  const file = path.join(CARTOON_DIR, outName);
  const { size } = await stat(file);
  const got = await duration(file).catch(() => said.seconds);
  if (Math.abs(got - said.seconds) > 1) {
    log(`The film is ${got.toFixed(1)}s and the voice is ${said.seconds.toFixed(1)}s — they should match.`);
  }

  // Everything that went into it, this run and any earlier attempt, and which
  // step it went on. The film is not worth losing over the second half.
  const total = spent ? plus(state.spent, spent) : state.spent;
  const where = total && (await costFrom(work).catch(() => null));

  const result: CartoonResult = {
    id,
    title,
    file: outName,
    seconds: got,
    bytes: size,
    created: Date.now(),
    script: state.script,
    voice: existsSync(path.join(CARTOON_DIR, voiceName)) ? voiceName : undefined,
    language: state.language,
    // What ties this film's languages together on disk, so opening one of
    // them later finds the rest. Only when there are others.
    set: state.extras.length ? id : undefined,
    spent: total && where ? withSteps(total, where) : total,
  };
  // A copy where the person asked for it, in a folder with this film's own
  // title on it — the Khmer title for a Khmer film. It cannot fail the render
  // whatever is wrong with the folder; see deliver.ts. Before the meta file,
  // so the library remembers where the copy went.
  if (request.saveTo?.trim()) {
    result.saved = await deliver(request.saveTo, CARTOON_DIR, { title: result.title, file: outName }, log);
  }
  await writeFile(path.join(CARTOON_DIR, `${id}.json`), JSON.stringify({ ...result, request }, null, 2));
  log(`Done: ${outName}`);
  // What the film cost, in one line, in the same words the page uses.
  const bill = costSaid(result.spent);
  if (bill) log(`  it cost ${bill}`);
  return result;
}

/**
 * Everything after the voice: the drawing, then the other languages.
 *
 * One function for both a first attempt and a resumed one, because they
 * differ only in what is already on disk — and deciding that by looking is
 * the only way a resumed film cannot be told a comfortable lie about what it
 * still has.
 */
async function finish(
  state: Unfinished,
  said: Spoken,
  log: Log,
  signal: AbortSignal | undefined,
  carryingOn: boolean,
): Promise<CartoonResult> {
  const { id, request } = state;
  const work = workFolder(id);

  // 3. the animation — unless it is already drawn and saved.
  const alreadyDrawn = existsSync(path.join(CARTOON_DIR, state.outName));
  const result = alreadyDrawn
    ? await drawnBefore(state)
    : await animate(state, said, log, signal, carryingOn);
  if (alreadyDrawn) {
    log(`The ${state.language} film is already drawn and saved; going straight to the other languages.`);
  }

  const left = state.extras.filter((name) => !state.done.includes(name));
  if (!left.length) {
    await drop(id);
    return result;
  }
  // Drawn and saved: from here on nothing expensive is at risk, but a
  // language is still twenty minutes and still worth not repeating.
  await note({ ...state, stage: "languages", stopped: undefined });

  /*
   * 4. the other languages.
   *
   * This is the cheap part and it must not be able to spoil the expensive
   * one. The film that was drawn is already finished, saved and returned
   * below whatever happens here, so a translation the model refuses or a
   * voice that drops out costs that language and nothing else — the same way
   * a batch treats one bad idea.
   */
  const also: CartoonResult[] = [];
  // The ones made on an earlier attempt are still in the library.
  for (const name of state.done) {
    const was = await readJson<CartoonResult>(
      path.join(CARTOON_DIR, `${id}-${state.extras.indexOf(name) + 2}.json`),
    );
    if (was?.file) also.push(was);
  }
  const done = [...state.done];

  let putDown = false;
  for (const name of left) {
    if (signal?.aborted) {
      putDown = true;
      break;
    }
    const part = `${id}-${state.extras.indexOf(name) + 2}`;
    log("");
    log(`── ${name}: the same film, spoken again (${done.length + 1} of ${state.extras.length})`);
    try {
      const again = await makeInLanguage(
        {
          work,
          was: said.phrases,
          sourceFrames: state.frames,
          spokenIn: state.language,
          language: name,
          title: result.title,
          voice: request.voice,
          id: part,
          character: request.character ?? DEFAULT_CHARACTER,
          captions: request.captions !== false,
          captionsAt: request.captionsAt ?? "bottom",
          setting: cartoonSetting(request),
        },
        log,
        signal,
      );
      const version: CartoonResult = {
        id: part,
        // Its own title, in its own language: that is what the copy is named,
        // and two videos of the same film should not arrive as one name twice.
        title: again.title,
        file: again.file,
        seconds: again.seconds,
        bytes: again.bytes,
        created: Date.now(),
        script: again.script,
        voice: again.voice,
        language: name,
        set: id,
      };
      if (request.saveTo?.trim()) {
        version.saved = await deliver(
          request.saveTo,
          CARTOON_DIR,
          { title: version.title, file: version.file },
          log,
        );
      }
      await writeFile(
        path.join(CARTOON_DIR, `${part}.json`),
        JSON.stringify({ ...version, request: { ...request, language: name } }, null, 2),
      );
      also.push(version);
      done.push(name);
      // Written after every language, not at the end: this is the record
      // that stops a resumed film making the same one twice.
      await note({ ...state, stage: "languages", done });
    } catch (e) {
      if (signal?.aborted) {
        putDown = true;
        break;
      }
      log(`  the ${name} one did not come out: ${(e as Error).message}`);
      log(`  the ${state.language} film is finished and saved; carrying on`);
      await note({
        ...state,
        stage: "languages",
        done,
        stopped: { why: "other", at: Date.now(), said: `${name}: ${(e as Error).message}`.slice(0, 200) },
      });
    }
  }

  /*
   * Paused while re-speaking the other languages.
   *
   * The film itself is drawn, saved and returned below — that is a finished
   * thing and saying otherwise would be wrong — so this is not an error. It
   * only has to be written down, so the card offers the languages that are
   * left rather than the page quietly forgetting them.
   */
  if (putDown && done.length < state.extras.length) {
    const paused = wasPaused(signal);
    await note({
      ...state,
      stage: "languages",
      done,
      stopped: {
        why: paused ? "paused" : "other",
        at: Date.now(),
        said: paused ? "you paused it" : "it was stopped",
      },
    });
    log("");
    log(
      `Paused. The ${state.language} film is finished and saved; ` +
        `${state.extras.filter((n) => !done.includes(n)).join(", ")} still to speak.`,
    );
  }

  // Only a film with every language made is finished; one that is missing a
  // language stays on the list so it can be tried again without redrawing.
  if (done.length === state.extras.length) await drop(id);

  return { ...result, also };
}

export async function runCartoon(
  request: CartoonRequest,
  id: string,
  log: Log = () => {},
  signal?: AbortSignal,
): Promise<CartoonResult> {
  const work = workFolder(id);
  await mkdir(work, { recursive: true });
  await mkdir(CARTOON_DIR, { recursive: true });

  /*
   * The languages, settled before a second is spent on any of them.
   *
   * The film is drawn in the one the script is written in, always — that is
   * the voice the picture is cut to, and a drawn film is far too expensive to
   * throw away because it was not on the list. Everything else is re-spoken
   * over those frames afterwards.
   */
  const spoken = spokenIn(request);
  const extras = pickLanguages(request.languages, spoken).filter(
    (name) => !sameLanguage(name, spoken),
  );
  if (extras.length) {
    log(
      `${extras.length + 1} languages: ${[spoken, ...extras].join(", ")}. ` +
        `The cartoon is drawn once, in ${spoken}, and the rest are spoken over it.`,
    );
  }

  // 1. the script
  let title = request.title?.trim() ?? "";
  let script = request.script?.trim() ?? "";
  if (!script) {
    const written = await writeScript(request, log);
    title = title || written.title;
    script = written.script;
  }
  title = title || request.idea.trim().split("\n")[0].slice(0, 60);
  await writeFile(path.join(work, "script.txt"), script + "\n");

  // 2. the voice
  log("");
  const said = await speakScript(script, request.voice, `cartoon-${id}`, work, log, signal);
  const frames = await writePhrases(work, said);
  if (request.captions !== false) {
    const cues = await writeCaptions(work, said, { position: request.captionsAt ?? "bottom" });
    log(`  ${cues} caption cues, one word at a time — burned in as the film is encoded.`);
  }

  /*
   * From here on the film is worth coming back to.
   *
   * Everything above is minutes; everything below is the hour. The note is
   * written before the drawing starts rather than when it fails, because the
   * failures worth surviving are the ones that take the whole process with
   * them — a usage limit, a machine that sleeps, an engine that restarts —
   * and none of those stop to write anything down.
   */
  /*
   * Paused during the script or the voice.
   *
   * There is no note yet and nothing worth one: both stages are minutes, and
   * neither leaves anything a later run could use — the frames the voice is
   * measured for do not exist yet. So this says what it is rather than
   * leaving a Resume button that would quietly start from the top.
   */
  if (signal?.aborted && wasPaused(signal)) {
    throw new Error(
      "Paused before the drawing started. Nothing expensive had begun, so there is " +
        "nothing to carry on from — make it again when you are ready.",
    );
  }

  const state: Unfinished = {
    id,
    title,
    stage: "animation",
    request,
    script,
    seconds: said.seconds,
    frames,
    outName: `${id}.mp4`,
    // Ours rather than the CLI's, so there is something to resume even if the
    // run dies before it prints an id of its own.
    session: randomUUID(),
    language: spoken,
    extras,
    done: [],
    created: Date.now(),
    updated: Date.now(),
  };
  await note(state);

  return finish(state, said, log, signal, false);
}

/**
 * Carry on a cartoon that was cut off.
 *
 * It takes an id and nothing else: every choice the film was made from is in
 * the note, so nothing has to be filled in again and nothing can be filled in
 * differently — a film half drawn to one voice cannot be finished to another.
 */
export async function resumeCartoon(
  id: string,
  log: Log = () => {},
  signal?: AbortSignal,
): Promise<CartoonResult> {
  const state = await readNote(id);
  if (!state) throw new Error("There is nothing saved for that cartoon to carry on from.");
  await mkdir(CARTOON_DIR, { recursive: true });

  /*
   * Refuse while something is still drawing it.
   *
   * The case this exists for: a render whose engine restarted under it is
   * still going as an orphan, and the page quite reasonably offers to resume
   * it. Two renderers in one folder is the one way to lose work that was
   * otherwise safe.
   */
  if (await stillBusy(workFolder(id))) {
    throw new Error(
      "Something is still drawing this cartoon — frames were written in the last couple of minutes. " +
        "Leave it be and resume once it has stopped; nothing it draws is lost in the meantime.",
    );
  }

  const said = await spokenAlready(state);
  const left = state.extras.filter((name) => !state.done.includes(name));
  log(`Carrying on "${state.title}".`);
  log(
    `  ${state.seconds.toFixed(1)}s of voice over ${said.phrases.length} lines, already spoken and measured — none of it is spoken again.`,
  );
  if (state.stopped) {
    log(
      state.stopped.why === "limit"
        ? `  it stopped on the usage limit ${backAt(state.stopped.at)}`
        : `  it stopped ${backAt(state.stopped.at)}: ${state.stopped.said}`,
    );
  }
  if (left.length) log(`  still to make: ${left.join(", ")}`);

  return finish({ ...state, stopped: undefined }, said, log, signal, true);
}

/** Every saved cartoon, each language its own entry, newest first. */
async function saved(): Promise<CartoonResult[]> {
  let names: string[];
  try {
    names = await readdir(CARTOON_DIR);
  } catch {
    return [];
  }
  const items: CartoonResult[] = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    try {
      const item = JSON.parse(await readFile(path.join(CARTOON_DIR, name), "utf8")) as CartoonResult & {
        request?: { language?: string };
      };
      // Films made before a cartoon recorded its language still know it: the
      // request it was made from is saved beside it.
      if (!item.language && item.request?.language) item.language = item.request.language;
      if (item?.file) items.push(item);
    } catch {
      /* a half-written meta file is skipped */
    }
  }
  return items.sort((a, b) => b.created - a.created);
}

/** One at a time: two pages asking at once must not write the same file. */
let fillingIn: Promise<void> | null = null;

/**
 * Put the steps on films made before they were recorded.
 *
 * Written back to the film's meta because the CLI clears old conversations
 * away, and after that there is nothing left to work it out from. Each film
 * is done once; one whose conversation is already gone is left as it was.
 */
async function fillInSteps(): Promise<void> {
  for (const item of await saved()) {
    if (!item.spent || item.spent.steps) continue;
    try {
      const where = await costFrom(workFolder(item.id));
      if (!where) continue;
      const file = path.join(CARTOON_DIR, `${item.id}.json`);
      const meta = await readJson<CartoonResult>(file);
      if (!meta?.spent) continue;
      await writeJson(file, { ...meta, spent: withSteps(meta.spent, where) });
    } catch {
      /* the list matters more than what one film in it cost */
    }
  }
}

/**
 * Finished cartoons, newest first, one entry per film.
 *
 * A film made in three languages is three videos but one thing the person
 * made, with one title. Listing them flat puts three identical titles in a
 * row and gives no way to tell which is which, so the languages after the
 * first are gathered under the one that was drawn.
 */
export async function list(): Promise<CartoonResult[]> {
  await (fillingIn ??= fillInSteps().finally(() => (fillingIn = null)));
  const items = await saved();
  const under = new Map<string, CartoonResult[]>();
  for (const item of items) {
    if (item.set && item.set !== item.id) {
      const group = under.get(item.set) ?? [];
      group.push(item);
      under.set(item.set, group);
    }
  }
  const top = items.filter((item) => !item.set || item.set === item.id);
  return top
    .map((item) => {
      const rest = under.get(item.id);
      return rest?.length ? { ...item, also: rest.sort((a, b) => a.id.localeCompare(b.id)) } : item;
    })
    .slice(0, 200);
}

/**
 * Throw a finished cartoon away, with its voice and its meta.
 *
 * Deleting the film that was drawn takes its other languages with it: they
 * are the same film and the page shows them as one, so leaving them behind
 * would put videos in the library with nothing to say what they belong to.
 */
export async function remove(id: string): Promise<void> {
  const safe = /^[A-Za-z0-9_-]+$/.test(id);
  if (!safe) throw new Error("That is not a cartoon id.");
  const family = (await saved())
    .filter((item) => item.set === id && item.id !== id)
    .map((item) => item.id);
  for (const one of [id, ...family]) {
    for (const name of [`${one}.mp4`, `${one}-voice.wav`, `${one}.json`]) {
      await rm(path.join(CARTOON_DIR, name), { force: true });
    }
  }
}
