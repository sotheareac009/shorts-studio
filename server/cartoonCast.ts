/**
 * The channel's standing character.
 *
 * Every cartoon this engine makes is an episode of the same show, which means
 * two things that a one-off film never has to care about. The story has to be
 * *his* story — he is named, he is doubted, he turns out to be right — and the
 * man on screen has to be the same man as last week, drawn by a model that
 * has never seen last week's film.
 *
 * The second is the harder half, and it is why the look below is not written
 * out here at all. The whole man is one exported constant in the render kit —
 * `PU_MAO` in kit/cartoon/web/toon.ts — and what this file tells the animator
 * is to import him. A wardrobe re-typed from a paragraph is a different man
 * every episode however carefully the paragraph is written; an import cannot
 * drift. The hex codes below are repeated only so the brief reads as a
 * description of somebody, and they are marked as the kit's.
 *
 * The name is the person's to choose, and so, if they say so, is the look. A
 * described character is held to the same promise by the same means: whoever
 * draws them first writes them down as one constant in `web/hero.ts`, that
 * file is kept, and the next film given the same words is handed the file
 * instead of the words. Nothing described means PU_MAO, exactly as before.
 */

import { existsSync } from "node:fs";
import { copyFile, readFile } from "node:fs/promises";
import path from "node:path";
import { addCast, findCast, heroOf } from "./castStore.ts";
import { isKhmer } from "./prompts.ts";

/** What the character is called when nobody has said otherwise. */
export const DEFAULT_CHARACTER = "Pu Mao (ពូម៉ៅ)";

/**
 * The name to speak, in the language being spoken.
 *
 * A name given as "Pu Mao (ពូម៉ៅ)" is one character with two spellings, not a
 * name with a bracket in it — and a Khmer narrator saying "Pu Mao" in the
 * middle of a Khmer sentence is the sort of thing that is only ever noticed
 * by the people the film is for.
 */
export function nameIn(character: string, language: string): string {
  const given = character.trim();
  if (!given) return nameIn(DEFAULT_CHARACTER, language);
  const parts = [...given.matchAll(/[^()]+/g)].map((m) => m[0].trim()).filter(Boolean);
  if (parts.length < 2) return given;
  const khmer = parts.find((part) => /[\u1780-\u17ff]/.test(part));
  const other = parts.find((part) => !/[\u1780-\u17ff]/.test(part));
  return (isKhmer(language) ? khmer ?? other : other ?? khmer) ?? given;
}

/**
 * How a story is told.
 *
 * `character`: this channel's own. One recurring character, doubted by
 * everybody and quietly proved right. `skill`: the cartoon skill as it comes,
 * with nobody carried over from the last film and no rule about how they act.
 * `test`: a copy of the first to try changes on; see cartoonFormulaTest.ts.
 * `own`: one somebody wrote, which comes with the request; see cartoonOwn.ts.
 * `voiced`: `character` with a voice picked for somebody in it. A name of its
 * own because every older `character` request carries voices nobody picked.
 */
export type Formula = "character" | "skill" | "test" | "own" | "voiced";

/** Anything not known is the channel's own, as every older film was. */
export const formulaOf = (request: { formula?: unknown; own?: unknown }): Formula =>
  request.formula === "skill" || request.formula === "test" || request.formula === "voiced" || (request.formula === "own" && request.own)
    ? (request.formula as Formula)
    : "character";

/** What the skill asks of the people in a story, in place of `storyRules`. */
export function skillStoryRules(): string[] {
  return [
    `- Whoever the story needs, and nobody else: one clear, ordinary person to follow, and stakes that grow.`,
    `- If the idea is a legend or cannot be confirmed, say so in the telling ("they say…"). Never state it as fact.`,
    `- Nothing graphic and nothing political.`,
  ];
}

/** The same for the animator, in place of `lookRules`. */
export function skillLookRules(): string[] {
  return [
    `## The cast`,
    ``,
    `Nobody here is carried over from another film. Read the narration and design whoever it needs, as the`,
    `skill's 4.4 describes: their age, clothes and setting come from this story. The kit also holds`,
    `\`PU_MAO\`, who belongs to other films; leave him out of this one.`,
    ``,
    `- Give the main person one strong silhouette and one strong colour, the same in every shot, and make`,
    `  everybody else look plainly different from them.`,
    `- How they behave and what their faces do comes from the story.`,
  ];
}

/** The longest description worth reading; past this it is a story, not a look. */
const LOOK_MAX = 4000;

/** A described look, tidied to one line. Empty means the channel's own man. */
export const lookIn = (appearance?: string): string =>
  (typeof appearance === "string" ? appearance : "")
    .replace(/[`\s]+/g, " ")
    .trim()
    .slice(0, LOOK_MAX)
    .trim();

/** Said in place of the words for a drawing whose words were never kept. */
export const AS_DRAWN = "as already drawn; the drawing is the description";

/**
 * The look to brief a film with: the words, or for a character picked from
 * the list whose words are not in the request, the ones kept with them.
 */
export async function lookFor(appearance?: string, cast?: string): Promise<string> {
  const look = lookIn(appearance);
  if (look || !cast) return look;
  const picked = await findCast("", cast);
  return picked ? lookIn(picked.appearance) || AS_DRAWN : "";
}

const heroIn = (work: string) => path.join(work, "web", "hero.ts");

/**
 * Put a character who has been drawn before into this film's folder.
 *
 * Returns whether the folder now has one, which is also true of a film being
 * carried on that had already designed its own: that one is never replaced.
 */
export async function bringHero(work: string, appearance?: string, cast?: string): Promise<boolean> {
  const look = lookIn(appearance);
  if (!look && !cast) return false;
  if (existsSync(heroIn(work))) return true;
  const drawn = await findCast(look, cast);
  if (!drawn) return false;
  await copyFile(heroOf(drawn.id), heroIn(work));
  return true;
}

/**
 * Keep the character a finished film designed for itself, the first time only.
 *
 * Not for a film whose character was picked from the list: if they are gone
 * from it now, somebody deleted them, and a film finishing is no reason to
 * bring them back.
 */
export async function keepHero(work: string, appearance?: string, name?: string, cast?: string): Promise<boolean> {
  const look = lookIn(appearance);
  if (!look || cast || !existsSync(heroIn(work)) || (await findCast(look))) return false;
  const hero = await readFile(heroIn(work), "utf8");
  if (!/export const HERO\b/.test(hero)) return false;
  await addCast(hero, { name, appearance: look });
  return true;
}

/** Both spellings, for a brief that has to name him in either. */
export const bothNames = (character: string): string => (character.trim() || DEFAULT_CHARACTER).trim();

/**
 * What the script writer is told.
 *
 * The shape of these rules comes from the character rather than from the
 * format: a man who never argues cannot be given a story where he wins the
 * argument, so the escalation has to be other people doubting him and the
 * ending has to prove him right without him having claimed anything.
 */
export function storyRules(character: string, language: string, appearance?: string): string[] {
  const name = nameIn(character, language);
  const look = lookIn(appearance);
  if (look)
    return [
      ``,
      `The character this film is about:`,
      `- ${name} is the main character and the only one who needs a name. Every film on this channel is theirs.`,
      `- What ${name} looks like, in the words of the person who runs the channel: "${look}"`,
      `  Take age, gender and the right pronoun from that. Where it does not say, choose what the name suggests.`,
      `  It is for the picture: do not describe the clothes or the face in the narration.`,
      `- Name the character in the first sentence — "${name}", not a pronoun and not a description. After that,`,
      `  use the name often enough that somebody arriving halfway through still learns it.`,
      `- ${name} is calm, patient and quietly confident, and never argues or defends the idea.`,
      `- So the escalation is other people — neighbours, a visiting relative, the village — doubting ${name},`,
      `  laughing or saying it is wrong. ${name} smiles and carries on.`,
      `- The twist proves ${name} right. Nobody announces it or says "I told you so"; the thing simply works,`,
      `  and the last line lets the viewer notice first.`,
    ];
  return [
    ``,
    `The character this film is about:`,
    `- ${name} is the main character and the only one who needs a name. Every film on this channel is his.`,
    `- Name him in the first sentence — "${name}", not "he", not "a man", not "an old farmer". After that,`,
    `  use his name often enough that somebody arriving halfway through still learns it.`,
    `- He is in his fifties or sixties: weathered, warm, and quietly amused by what is going on.`,
    `- He is calm, patient and quietly confident. He never argues and he never defends himself.`,
    `- So the escalation is other people — neighbours, a visiting relative, the village — doubting him,`,
    `  laughing at him or telling him he is wrong. ${name} smiles and carries on working.`,
    `- The twist proves him right. He does not announce it, explain it or say he told them so; the thing`,
    `  he built simply works, and the last line lets the viewer notice before he does.`,
  ];
}

/**
 * What the animator is told, and the one part of this file that is a
 * specification rather than a direction.
 */
export function lookRules(
  character: string,
  appearance?: string,
  drawnBefore = false,
  /** The constants of anybody else already drawn; see `playersFor`. */
  others: string[] = [],
): string[] {
  const name = bothNames(character);
  const look = lookIn(appearance);
  if (look) return describedRules(name, look, drawnBefore, others);
  return [
    `## ${name} — the standing character (import him; do not re-draw him)`,
    ``,
    `This channel has one recurring character and this is him. He has been drawn before and he will be`,
    `drawn again, and a viewer who has seen one of these films must recognise him in the first frame of`,
    `the next one. So he is not described to you as a wardrobe to copy out — he is already in the kit:`,
    ``,
    "```ts",
    `import { PU_MAO } from "./toon";`,
    ``,
    `const HERO = PU_MAO;   // exactly as he is, in every shot, in every film`,
    "```",
    ``,
    `This is what \`PU_MAO\` draws, so that you know who you are staging — not so that you can type it`,
    `out again. Re-typing it is how he drifts:`,
    ``,
    `- **A palm-leaf field hat.** A wide flat brim, wider than his head, with a low rounded crown and the`,
    `  woven rings showing. The brim is the silhouette: it is what the audience recognises before his`,
    `  face is readable, so he wears it in every shot, including from behind and in the distance.`,
    `- **The flag of Cambodia on the front of the hat**, small. The kit draws it, right in every detail: never cover it,`,
    `  recolour it or draw another over it.`,
    `- **The krama round his neck**, not on his head: red cloth with the white thread through it, wound`,
    `  once with one end hanging down his chest. Hat and krama together are the character.`,
    `- **A blue buttoned shirt** \`#4a7cc0\`, dark loose trousers, and the limbs the kit inks down from`,
    `  them. Nothing else: no pattern, no logo, no jacket, no second hat, no glasses, no watch.`,
    `- Black hair showing under the brim, a short black moustache, and a weathered tan \`#c98a5c\`.`,
    `- He is in his fifties or sixties and reads it in the face, not in a stoop.`,
    ``,
    `- Posture: relaxed. Shoulders down, never braced, never pointing. He is the stillest thing on screen`,
    `  and everyone else moves more than he does — that contrast is the character.`,
    `- Face: a small closed-mouth smile is his resting expression (\`expr: "neutral"\` with \`"grin"\` when`,
    `  something pleases him). He does not scowl, shout or gape, even when everything around him does.`,
    `  Give the shock, the outrage and the arm-waving to the people doubting him.`,
    `- Everyone else in the film${except(others)} is new each time and should look plainly different from him: no second`,
    `  straw hat, no second krama, and no second man in blue. \`townsfolk()\` and \`soldier()\` are there`,
    others.includes("PU_MAO")
      ? `  for the crowd.`
      : `  for the crowd, and \`{ ...PU_MAO, ... }\` is only ever ${name} himself.`,
  ];
}

const except = (others: string[]) =>
  others.length ? ` but ${[...new Set(others)].map((one) => `\`${one}\``).join(" and ")}, listed above,` : "";

/**
 * The same section for a character somebody described.
 *
 * The first film with these words designs the character in a file of their
 * own; every later one finds that file already in its folder.
 */
function describedRules(name: string, look: string, drawnBefore: boolean, others: string[]): string[] {
  return [
    `## ${name} — the standing character (one constant, in \`web/hero.ts\`)`,
    ``,
    `This channel has one recurring character and this is ${name}. A viewer who has seen one of these films`,
    `must recognise ${name} in the first frame of the next. This is what ${name} looks like, in the words of`,
    `the person who runs the channel:`,
    ``,
    `> ${look}`,
    ``,
    ...(drawnBefore
      ? [
          `**${name} has already been drawn from those words, and \`web/hero.ts\` is that drawing.** Use it exactly`,
          `as it is: \`import { HERO } from "./hero";\`. Do not redesign, recolour or tidy it. Edit it only if it`,
          `does not compile, and then change nothing that can be seen.`,
        ]
      : [
          `Before you build anything else, design ${name} from those words and write the design to \`web/hero.ts\`:`,
          ``,
          "```ts",
          `import { INK, type HeadAt, type Outfit, type Pen } from "./toon";`,
          ``,
          `export const HERO: Outfit = { /* every colour, build, hat, hair */ };`,
          "```",
          ``,
          `- Everything the words name must be visible and must be right: age, build, hair, skin, clothes, colours.`,
          `  Where they say nothing, choose something plain that suits the rest and a story set in Cambodia.`,
          `- Read \`Outfit\` in \`web/toon.ts\` first; most of it is already a field. What is not — long hair, a beard,`,
          `  glasses, another hat, a bag — goes in its \`behind\`, \`front\` and \`over\` functions, inside \`hero.ts\`,`,
          `  measured from \`at\`.`,
          `  Draw it for both views: \`at.side\` is the profile. Keep the eyes and the mouth clear.`,
          `- \`hero.ts\` must import from \`./toon\` and nothing else, and hold the whole character. It is kept, and`,
          `  used for every later film about ${name}. Do not change \`toon.ts\` for ${name}'s sake.`,
          `- Give ${name} one strong silhouette and one strong colour, so a small figure in a wide shot is still ${name}.`,
          `- In the look check, take one still close on ${name} from the front and one in profile, and compare both`,
          `  with the words above, item by item. Fix the design before the long render.`,
          `- If the words name a real person, a brand or somebody else's cartoon character, keep the age, build and`,
          `  kind of clothes and draw an original.`,
        ]),
    ``,
    `- Every shot uses \`HERO\` itself: the same clothes in every scene, close and far. \`PU_MAO\` is a different`,
    others.includes("PU_MAO") ? `  character, and plays the person named above.` : `  character and is not in this film.`,
    `- Posture: relaxed. The stillest one on screen; everyone else moves more, and that contrast is the character.`,
    `- Face: a small closed-mouth smile at rest (\`expr: "neutral"\`, \`"grin"\` when pleased). No scowling, shouting`,
    `  or gaping. Give the shock and the arm-waving to the people doubting ${name}.`,
    `- Everyone else${except(others)} is new each time and must look plainly different: nobody shares ${name}'s hat, hair or main`,
    `  colour. \`townsfolk()\` is there for the crowd.`,
  ];
}
