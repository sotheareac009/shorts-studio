/**
 * The people who speak in a cartoon, and which voice is whose.
 *
 * A script with speakers in it is still a script: plain lines, read and edited
 * by hand. A line that starts with a name in square brackets is said by that
 * person, and any other line is the narrator's:
 *
 *     ពូម៉ៅដាំស្រូវក្នុងទឹកប្រៃ។
 *     [ក្មួយ, surprised] ពូ! ស្រូវនេះងាប់ហើយ!
 *
 * The word after the name is how it is said. It may be left out. A line that
 * ends in a dash is cut off by the next one, and one that starts with … comes
 * after a silence. Neither mark is read out.
 */

import { existsSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_CHARACTER, lookIn, nameIn } from "./cartoonCast.ts";
import { heroOf, readEntry } from "./castStore.ts";
import { sentences, type CartoonVoice } from "./cartoonVoice.ts";
import { isKhmer } from "./prompts.ts";

/** `main`, or the key of one of the people in the formula. */
export type Role = string;

/** Somebody besides the main character who talks in a formula. */
export interface Person {
  key: Role;
  /** What they are called between the brackets, in Khmer and in anything else. */
  khmer: string;
  other: string;
  /** Other ways of writing that. */
  also: string[];
  /** Who they are in the story, and how they look unless somebody already drawn plays them. */
  is: string;
  looks: string;
  acts: string;
}
export type People = Person[];

/** Whose voice a role has. `sex` is what the voice sounds like, when that is known. */
export interface RoleVoice {
  key: string;
  sex?: "man" | "woman";
  /**
   * Which drawing plays this person: an id from the list of them, or `usual`
   * for the channel's own man. Without one they are designed for the story.
   * Not for `main`, who is the request's own `character` and `cast`.
   */
  cast?: string;
}
export type RoleVoices = { [who: Role]: RoleVoice | undefined } & {
  /** The narrator's in this formula. Absent is the voice the whole app uses. */
  narrator?: { key: string };
};

/** Who tells the story: this formula's own narrator, or the app's voice. */
export const tellerOf = (voice: CartoonVoice, voices: RoleVoices | undefined): CartoonVoice =>
  voices?.narrator?.key ? { ...voice, key: voices.narrator.key } : voice;

/** Somebody already drawn, playing one of the others. */
export interface Player {
  name: string;
  look: string;
  /** What the animator imports. */
  code: { constant: string; line: string };
}
export type Players = Partial<Record<Role, Player>>;

const fileFor = (role: Role) => `cast_${role}`;
const importFor = (role: Role, cast: string): Player["code"] =>
  cast === "usual"
    ? { constant: "PU_MAO", line: `import { PU_MAO } from "./toon";` }
    : {
        constant: role.toUpperCase(),
        line: `import { HERO as ${role.toUpperCase()} } from "./${fileFor(role)}";`,
      };

const USUAL_LOOK = "a warm Cambodian man in his fifties: palm-leaf hat, red krama round his neck, blue buttoned shirt";

/**
 * Who plays the others, for the ones somebody was picked for.
 *
 * With a film's folder their drawings are put in it as well, and one already
 * there is kept: a film being carried on does not change its people, even if
 * they have been deleted from the list since. One deleted before the film
 * began is left out, and that person is designed for the story instead.
 */
export async function playersFor(voices: RoleVoices | undefined, work?: string, people: People = USUAL_PEOPLE): Promise<Players> {
  const out: Players = {};
  for (const { key: role } of people) {
    const cast = voices?.[role]?.cast;
    if (!cast) continue;
    const code = importFor(role, cast);
    if (cast === "usual") {
      out[role] = { name: DEFAULT_CHARACTER, look: USUAL_LOOK, code };
      continue;
    }
    const entry = await readEntry(cast);
    const file = work && path.join(work, "web", `${fileFor(role)}.ts`);
    const there = !!file && existsSync(file);
    if (!entry && !there) continue;
    if (file && !there) await copyFile(heroOf(cast), file);
    out[role] = { name: entry?.name ?? "", look: lookIn(entry?.appearance), code };
  }
  return out;
}

/** Who talks in the `test` formula. */
export const USUAL_PEOPLE: People = [
  {
    key: "nephew", khmer: "ក្មួយ", other: "Nephew", also: ["ក្មួយមកពីភ្នំពេញ", "niece"],
    is: "the main character's young relative from Phnom Penh", looks: "city clothes, a phone, ", acts: "sure that new things are better",
  },
  {
    key: "chief", khmer: "មេភូមិ", other: "Village chief", also: ["chief"],
    is: "the village chief", looks: "older, ", acts: "proper, worried about how the village looks",
  },
  {
    key: "villager", khmer: "អ្នកស្រុក", other: "Villager", also: ["អ្នកភូមិ", "villagers"],
    is: "one villager who speaks for the neighbours", looks: "", acts: "loud, funny, quick to laugh",
  },
];

/** What a role is called between the brackets. */
export function tagFor(role: Role, character: string, language: string, people: People = USUAL_PEOPLE): string {
  if (role === "main") return nameIn(character, language);
  const one = people.find((other) => other.key === role);
  return (isKhmer(language) ? one?.khmer : one?.other) ?? role;
}

const same = (text: string) => text.normalize("NFC").replace(/[\s\u200b]+/g, "").toLowerCase();

function roleOf(tag: string, character: string, people: People): Role | undefined {
  const said = same(tag);
  const names = [character, nameIn(character, "Khmer"), nameIn(character, "English"), "main"];
  if (names.some((name) => same(name) === said)) return "main";
  return people.find((one) => [one.khmer, one.other, ...one.also].some((name) => same(name) === said))?.key;
}

/**
 * How a line can be said, and the read that gets there.
 *
 * The narrator's own settings are a story being told, and people given them
 * sound like four narrators taking turns. These are somebody talking.
 */
export const MOODS = {
  plain: { style: "friendly", energy: 3, pace: "natural" },
  calm: { style: "testimonial", energy: 2, pace: "natural" },
  teasing: { style: "funny", energy: 4, pace: "natural" },
  surprised: { style: "friendly", energy: 5, pace: "fast" },
  worried: { style: "heartfelt", energy: 3, pace: "natural" },
  annoyed: { style: "friendly", energy: 4, pace: "fast" },
} as const;
export type Mood = keyof typeof MOODS;
const isMood = (word: string): word is Mood => Object.hasOwn(MOODS, word);

/** Who a name in brackets is, and how they say it. The whole of it is tried first: a name can have a comma of its own. */
function speakerOf(tag: string, character: string, people: People): { who?: Role; mood?: Mood } {
  const whole = roleOf(tag, character, people);
  if (whole) return { who: whole };
  const cut = tag.lastIndexOf(",");
  if (cut < 0) return {};
  const who = roleOf(tag.slice(0, cut), character, people);
  const mood = tag.slice(cut + 1).trim().toLowerCase();
  return who && isMood(mood) ? { who, mood } : { who };
}

/** Fewer letters than this is a call or a gasp, not a sentence. */
const TOO_SHORT = 8;

/**
 * "Uncle!" together with what is said after it.
 *
 * On its own a word that short comes back from the voice as one word and two
 * seconds of nothing or, worse, of something. It is also one breath: nobody
 * calls a name, stops for a shot of its own, and then goes on.
 */
export function joined(parts: string[]): string[] {
  const out: string[] = [];
  for (const part of parts) {
    const last = out.at(-1);
    const letters = (text: string) => text.replace(/[^\p{L}\p{M}]/gu, "").length;
    if (last !== undefined && (letters(last) < TOO_SHORT || letters(part) < TOO_SHORT)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out;
}

export interface SaidLine {
  text: string;
  /** Nobody is the narrator. */
  who?: Role;
  /** How they say it, when the script says. */
  mood?: Mood;
  /** The next person cuts in before this is finished. */
  cut?: true;
  /** A silence before it, for the look on somebody's face. */
  beat?: true;
  /** The storyteller leading in the next line: "and she asked". */
  leads?: true;
}

/**
 * Up to this many letters, what one person says at once is one take.
 *
 * "He's lying. Look at his feet!" spoken as two takes is two people reading a
 * line each: the voice starts again from nothing in the middle of a thought.
 */
export const ONE_BREATH = 60;

/**
 * The script as lines to speak, one shot each, and who says each one.
 *
 * A name in brackets holds to the end of its line, or to the next name. One
 * that is nobody's is dropped and its line given to the narrator: a voice
 * reading a bracket out loud is the one result nobody could want.
 */
export function saidLines(script: string, character: string, people: People = USUAL_PEOPLE): SaidLine[] {
  const out: SaidLine[] = [];
  for (const row of script.split(/\n+/)) {
    const parts = row.split(/\[([^\]\n]{1,60})\]\s*[:៖]?\s*/);
    for (let i = 0; i < parts.length; i += 2) {
      const by = i ? speakerOf(parts[i - 1], character, people) : {};
      let all = parts[i].replace(/\s+/g, " ").trim();
      const beat = !!by.who && /^(?:…|\.{3})/.test(all);
      const cut = !!by.who && /[—–-]$/.test(all);
      if (beat) all = all.replace(/^[….\s]+/, "");
      if (cut) all = all.replace(/[—–\s-]+$/, "");
      const whole = by.who && all && all.replace(/[^\p{L}\p{M}]/gu, "").length <= ONE_BREATH;
      const said = whole ? [all] : joined(sentences(all));
      for (const [n, text] of said.entries())
        out.push({
          text,
          ...by,
          ...(beat && !n ? { beat } : {}),
          ...(cut && n === said.length - 1 ? { cut } : {}),
        });
    }
  }
  return out;
}

/** The other way: lines back into a script somebody can read and edit. */
export const scriptOf = (lines: SaidLine[], character: string, language: string, people: People = USUAL_PEOPLE): string =>
  lines.some((line) => line.who)
    ? lines
        .map((line) => (line.who ? `[${tagFor(line.who, character, language, people)}${line.mood ? `, ${line.mood}` : ""}] ${line.beat ? "… " : ""}${line.text}${line.cut ? " —" : ""}` : line.text))
        .join("\n")
    : lines.map((line) => line.text).join(" ");

/** The words without the names, for counting them. */
export const withoutTags = (script: string): string => script.replace(/\[[^\]\n]{1,60}\]\s*[:៖]?\s*/g, "");

/** The voice for a line: that person's own, talking, or the narrator's. */
export const voiceOf = (narrator: CartoonVoice, voices: RoleVoices | undefined, who?: Role, mood?: Mood): CartoonVoice =>
  who ? { ...narrator, ...MOODS[mood ?? "plain"], key: voices?.[who]?.key || narrator.key } : narrator;

/**
 * The silence after a line, for a script where people answer each other.
 *
 * One length for all of them is somebody reading a list. An answer comes
 * quickly, and the one worth waiting for is the main character's quiet one.
 */
export function pauseAfter(line: SaidLine, next: SaidLine | undefined): number | undefined {
  if (!next || (!line.who && !next.who)) return undefined;
  if (next.beat) return 0.65;
  if (line.cut) return 0;
  // One sentence in two voices, so no longer than the breath inside it.
  if (line.leads && next.who) return 0.15;
  if (!line.who || !next.who) return 0.3;
  if (next.who === "main" && next.mood === "calm" && line.who !== "main") return 0.35;
  if (next.mood === "surprised" || next.mood === "annoyed") return 0.08;
  return 0.12;
}

/**
 * The longest stretch in which two people answer each other, turn and turn about.
 *
 * What makes talk funny is two people at it. Four people with a remark each
 * is a queue.
 */
export function longestExchange(lines: SaidLine[]): number {
  let best = 0;
  let run: Role[] = [];
  let last: Role | undefined;
  for (const { who } of lines) {
    if (who && who === last) continue;
    last = who;
    if (!who) run = [];
    else if (run.length < 2 || who === run.at(-2)) run.push(who);
    else run = [run.at(-1)!, who];
    best = Math.max(best, run.length);
  }
  return best;
}

/** Everything `speakLines` needs to know about who says what. */
export const castOf = (lines: SaidLine[], narrator: CartoonVoice, voices: RoleVoices | undefined) =>
  lines.map((line, i) => ({
    who: line.who,
    mood: line.mood,
    ...(line.cut ? { cut: line.cut } : {}),
    ...(line.beat ? { beat: line.beat } : {}),
    voice: voiceOf(narrator, voices, line.who, line.mood),
    pause: pauseAfter(line, lines[i + 1]),
  }));

/** Who these people are, for whoever writes them and whoever draws them. */
export function peopleRules(
  character: string, language: string, voices: RoleVoices = {}, players: Players = {}, people: People = USUAL_PEOPLE,
): string[] {
  const person = ({ key: role, is, looks, acts }: Person): string => {
    const sex = voices[role]?.sex;
    const player = players[role];
    const start = `- [${tagFor(role, character, language, people)}] ${is ? `${is}: ` : ""}`;
    // The drawing says who they are, whatever the voice sounds like.
    if (!player) return `${start}${looks}${acts}.${sex ? ` The voice is a ${sex}'s, so this is a ${sex}.` : ""}`;
    const name = player.name && nameIn(player.name, language);
    return (
      `${start}${acts}.` +
      (name ? ` Played by ${name}: others may call them that, but the name in brackets stays as it is here.` : "") +
      (player.look ? ` They look like this: "${player.look.slice(0, 600)}"` : "")
    );
  };
  return [`- [${tagFor("main", character, language)}] the main character.`, ...people.map(person)];
}

/** Which of them are drawn already, for the animator. */
function drawnRules(character: string, language: string, players: Players, people: People): string[] {
  const all = people.flatMap(({ key: role }) => (players[role] ? [{ role, ...players[role].code }] : []));
  if (!all.length) return [];
  return [
    `**These people have already been drawn. Use the drawings exactly as they are:**`,
    ``,
    "```ts",
    ...new Set(all.map((one) => one.line)),
    "```",
    ``,
    ...all.map((one) => `- [${tagFor(one.role, character, language, people)}] is \`${one.constant}\`, in every shot, close and far.`),
    `- Do not redesign, recolour or tidy them. Edit a file only if it does not compile, and then change nothing`,
    `  that can be seen. Their words above are for how they act; the drawing decides how they look.`,
    ``,
  ];
}

/** What the animator is told when one voice tells it all, and the people only act it. */
export function actingRules(
  character: string, language: string, players: Players = {}, people: People = USUAL_PEOPLE,
): string[] {
  return [
    `## Who is in it`,
    ``,
    `One storyteller, who is never seen, reads the whole narration, what people say included. These are the people`,
    `in the story. The brackets are only for this list:`,
    ``,
    ...peopleRules(character, language, {}, players, people),
    ``,
    ...drawnRules(character, language, players, people),
    `- While the storyteller gives somebody's words, that person is on screen with their face clear and acts them:`,
    `  the mouth moves lightly, and the face and body show the feeling the sentence names. The others listen and react.`,
    `- While the storyteller only describes, nobody's mouth moves as if speaking.`,
    `- Each of these people looks the same in every shot, and plainly different from the others.`,
    ``,
  ];
}

const MOUTHS = [
  `- While somebody's line plays, they are on screen with their face clear, and they are the one talking:`,
  `  from \`start\` for \`spoken\` seconds, change their mouth every three or four frames between an open and a`,
  `  closed expression that suit the line (\`grin\` and \`smile_closed\`, \`shock\` and \`stern\`), with a small nod`,
  `  or a hand. The mouth closes when the line ends.`,
];

/** What the animator is told about a film whose people speak. */
export function speakingRules(
  character: string, language: string, voices: RoleVoices = {}, players: Players = {}, people: People = USUAL_PEOPLE,
  /** The script is plain narration, with nobody's name in brackets. */
  plain = false,
  /** How a mouth is made to talk, where the kit does it in another way. */
  mouths: string[] = MOUTHS,
): string[] {
  const keys = ["main", ...people.map((one) => one.key)].map((key) => `\`${key}\``);
  return [
    `## Who is speaking`,
    ``,
    ...(plain
      ? [
          `A storyteller leads people in ("and she asked"), and what they say is in their own voice. The narration does`,
          `not mark whose words are whose; \`work/phrases.json\` does. A line somebody says has a \`who\`:`,
        ]
      : [
          `People in this film talk, each in their own voice. In the narration a line that starts with a name in`,
          `brackets is said by that person, and in \`work/phrases.json\` the same line has a \`who\`:`,
        ]),
    `${keys.length > 1 ? `${keys.slice(0, -1).join(", ")} or ${keys.at(-1)}` : keys[0]}, in the order below. A line with no \`who\` is the narrator,`,
    `who is never seen.`,
    ...(plain
      ? [
          `The storyteller's line that leads somebody in and the words that follow it are one shot, with that person in it.`,
          `The brackets are only for this list:`,
        ]
      : []),
    ``,
    ...peopleRules(character, language, voices, players, people),
    ``,
    ...drawnRules(character, language, players, people),
    ...mouths,
    `- A line may also have a \`mood\` (${Object.keys(MOODS).join(", ")}): how the voice says it. The face and the`,
    `  body show the same thing.`,
    `- \`cut: true\` on a line means the next person talks over the end of it: they are already moving, mouth open,`,
    `  before it stops. \`beat: true\` means a silence came first: hold on the faces, nobody moves, maybe one blink.`,
    `- While two people answer each other, keep both in the picture or cut between their faces on every turn.`,
    `- Nobody else's mouth moves during that line. They listen, and react with their eyes and brows.`,
    `- During the narrator's lines nobody's mouth moves as if speaking. Laughing out loud is still fine.`,
    `- A quick exchange can stay on one shot of the two people, so the viewer sees who is answering whom.`,
    `- Each of these people looks the same in every shot, and plainly different from the others.`,
    `- Never write the bracketed names on screen.`,
  ];
}
