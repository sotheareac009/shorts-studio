/**
 * The "Test" formula: a copy of the main character's, to change freely.
 *
 * The whole script prompt is written out again here on purpose, the five
 * steps and the character's rules both, so that nothing changed in this file
 * can reach the other two formulas. It began word for word the same, and the
 * change since is that it is a scene: the people in it talk to each other,
 * each in a voice of their own, and the narrator only opens and closes it.
 */
import { lookIn, nameIn } from "./cartoonCast.ts";
import { MOODS, peopleRules, tagFor, type Players, type RoleVoices } from "./cartoonRoles.ts";
import { promoRules, promoStep, type Promo } from "./cartoonPromo.ts";
import { isKhmer } from "./prompts.ts";

export function testPrompt(ask: {
  idea: string;
  seconds: number;
  /** About how many words that is. */
  target: number;
  /** How many moments the escalation gets, in words. */
  moments: string;
  language: string;
  character: string;
  appearance: string;
  voices?: RoleVoices;
  /** Who plays the others, when somebody already drawn does. */
  players?: Players;
  /** Something to promote inside the story. */
  promo?: Promo;
}): string {
  const { idea, seconds, target, moments, language, character, appearance, voices, players, promo } = ask;
  const khmer = isKhmer(language);
  return [
    `Write the script of a ${seconds}-second animated cartoon short: a funny little scene of people talking.`,
    ``,
    `The idea, in the film-maker's own words:`,
    idea.trim(),
    ``,
    `Shape it like this, in order:`,
    `1. Hook. The narrator, one sentence, no setup: the surprising fact, stated flat. Then straight into the talking;`,
    `   what they say tells us where we are.`,
    `2. The clash. Two people, and they want opposite things: one wants an answer, or wants it stopped, and the`,
    `   other cannot see the problem. They go at it, line against line.`,
    `3. Escalation: ${moments}. Every answer makes it worse. Somebody else bursts in and takes the wrong side.`,
    `4. The pivot. Something happens in front of them, or somebody notices something, and one of them blurts it out.`,
    `   The real reason comes out by accident, in their own words, through an everyday comparison.`,
    ...(promo ? [`5. ${promoStep(promo)[0]}`, ...promoStep(promo).slice(1)] : []),
    `${promo ? 6 : 5}. The twist. Short, ironic, and the last words of the film: best of all when it is something said earlier,`,
    `   coming back from the wrong person's mouth. The narrator only if nobody in the scene can say it.`,
    ``,
    `Rules:`,
    `- Only words that are spoken, and the names in brackets. No stage directions and no scene headings.`,
    `- About ${target} words at the very most; people talking leave gaps, so fewer is better.`,
    `- Numbers written as words.`,
    `- Never describe what the viewer can already see.`,
    `- Something happens while they talk, so that every line can be *shown*.`,
    `- The characters and the story are original. No real living people, ${promo ? `and no brand but ${promo.name}` : "no brands, no logos"}.`,
    ...storyRules(character, language, appearance),
    ...talkRules(character, language, seconds, voices, players),
    ...(promo ? promoRules(promo) : []),
    khmer
      ? `- Write it in Khmer, in natural spoken Khmer, ending each sentence with ។`
      : `- Write it in plain spoken ${language}.`,
    ``,
    `Answer as JSON: {"title": "five to eight words, curiosity-driven", "script": "the narration"}`,
  ].join("\n");
}

/**
 * How much there is room to say, with a breath after every line.
 *
 * Counted in lines and, for Khmer, in letters. Khmer has no spaces to count
 * words by, and talk is many short lines: told only "about 111 words", the
 * first story written this way came to forty-five seconds instead of thirty.
 */
export const roomFor = (seconds: number) => ({
  lines: Math.max(6, Math.round(seconds / 2.3)),
  letters: Math.round(seconds * 13.5),
});

/** How many people have to speak: a film with room for two people to get going has room for little more. */
export const leastSpeakers = (seconds: number) => (seconds < 25 ? 2 : seconds < 45 ? 3 : 4);
/** How many turns in a row two of them have to answer each other. */
export const leastExchange = (seconds: number) => (seconds < 25 ? 4 : seconds < 45 ? 5 : 6);

/** The one thing this formula has that the main character's has not. */
function talkRules(character: string, language: string, seconds: number, voices?: RoleVoices, players?: Players): string[] {
  const nephew = tagFor("nephew", character, language);
  return [
    ``,
    `A narrator tells the story, and these people talk in it, each in a voice of their own:`,
    ...peopleRules(character, language, voices, players),
    ``,
    `- Each turn is a line of its own. A line somebody says starts with their name in square brackets, exactly as`,
    `  written above, then a comma and how they say it: "[${nephew}, surprised] …". How is one of these words and`,
    `  nothing else, in English: ${Object.keys(MOODS).join(", ")}. A line with no brackets is the narrator's.`,
    `- The narrator has the first line, perhaps the last, and nothing in between.`,
    `- At least ${["", "", "two", "three", "all four"][leastSpeakers(seconds)]} of them speak, but it is a duo's scene: pick the main character and the one person who would`,
    `  mind most, and give those two most of the lines, at least ${leastExchange(seconds)} turns in a row with nobody else between them.`,
    `  The others come in once or twice, only to make it worse.`,
    ``,
    `Write it the way the two people in a good comedy film talk. This matters more than anything else here:`,
    `- Each of the two wants something from the other in every line, and does not get it. Nobody just comments.`,
    `- Every line is caused by the one before it. They pick up each other's words and turn them round. If two lines`,
    `  could swap places, start again.`,
    `- The funny one is completely serious. ${tagFor("main", character, language)} answers exactly what was asked, with a small, sensible`,
    `  logic of his own, and that is what drives the other one mad.`,
    `- Use at least two of these: a question answered with a question; somebody understanding the wrong thing and`,
    `  running with it; an objection that turns into a request for one too; three in a row where the third is absurd;`,
    `  a line planted early that comes back at the end.`,
    `- Uneven lengths, like people: a long excited one, then a very short flat one. Most are three to eight words.`,
    `  Never less than three syllables, never only a laugh: the voice needs something to act with.`,
    `- They interrupt. End a line with — where the next person cuts in, once or twice in a film, on an unfinished`,
    `  sentence. Start a line with … where everybody stares first, once, just before the best answer.`,
    `- Say less than they know. Nobody explains the joke, sums up, or says what we can see.`,
    `- They call each other what such people call each other, but not in every line. Cover the names and you can`,
    `  still tell who it is: the ${nephew} quick and sure, the ${tagFor("chief", character, language)} proper and fussy, the ${tagFor("villager", character, language)} cheeky.`,
    `- The mood follows the fight: it climbs, and calm is for the flat answer that stops everybody.`,
    `- No quotation marks, and the narrator never adds "he said".`,
    ...(isKhmer(language) ? KHMER_TALK : []),
    `- It has to fit ${seconds} seconds: at most ${roomFor(seconds).lines} lines in all${isKhmer(language) ? `, and about ${roomFor(seconds).letters} Khmer characters without spaces` : ""}.`,
    `  Every line costs a breath, so when it is too long drop a line, and keep the narrator's lines short too.`,
    `- Read it aloud in your head before answering. Rewrite any line nobody would really say.`,
  ];
}

/** Khmer is written one way and spoken another, and a voice reads what is written. */
export const KHMER_TALK = [
  `- What they say is spoken Khmer, as in a village, not written Khmer: អត់ or ឯណា for "not", ម៉េច, អី, ហ្នឹង, អញ្ចឹង, ហើយ,`,
  `  and the little words that make it talk: ណា៎, ណា, ហ៎, មែនអត់, ហ្មង. One or two in a line, where they belong, not everywhere.`,
  `- ពូ, ក្មួយ, លោកមេភូមិ, បង and the like instead of "you" and "I" wherever people would. Never លោកអ្នក.`,
  `- Spell every word the usual way, so that the voice reads it right. A question ends with ? and a shout with !`,
  `- This is how it should sound (another story; do not reuse any of it):`,
  `    [ក្មួយ, surprised] ពូ! បាំងឆ័ត្រឲ្យទាធ្វើអី?`,
  `    [ពូ, calm] ភ្លៀង។`,
  `    [ក្មួយ, annoyed] ទាវាហែលទឹករាល់ថ្ងៃហ្នឹងពូ!`,
  `    [ពូ, calm] ហែលទឹក វាចង់ទទឹក។ ភ្លៀង អត់មានអ្នកណាសួរវាទេ។`,
  `    [ក្មួយ, annoyed] ចុះពូសួរវាហើយមែន —`,
  `    [អ្នកស្រុក, surprised] លោកពូ! ឆ័ត្រហ្នឹងមានលេខតូចសម្រាប់មាន់អត់?`,
  `    [ពូ, calm] … មាន់អ្នកឯង វាចូលចិត្តពណ៌អី?`,
];

/**
 * The draft, handed back to be made funnier.
 *
 * A first go gets the story right and the talk polite. Asked to do only the
 * second job, with the first one done, the same writer does it far better.
 */
export function sharpenPrompt(prompt: string, draft: { title: string; script: string }): string {
  return [
    prompt,
    ``,
    `---`,
    ``,
    `That was the task, and this is the first draft:`,
    ``,
    JSON.stringify(draft),
    ``,
    `Now you are the comedy editor. Say every line aloud as that person, then rewrite the draft so that it plays:`,
    `- Find each line that only comments, agrees, explains or repeats, and make it want something, or cut it.`,
    `- Find each answer a listener would have guessed, and give the one they would not.`,
    `- Make the two leads really go at each other. If a third person breaks it up too early, move them later.`,
    `- Shorten. Put the funny word last in its line.`,
    `- Fix anything a Khmer or other native speaker would never say, and anything that does not make sense: the joke`,
    `  has to follow from the story, and somebody hearing it once must get it.`,
    `- Leave what already works. Every rule above still holds, the length and the brackets included.`,
    ``,
    `Answer with the whole script again, as the same JSON.`,
  ].join("\n");
}

function storyRules(character: string, language: string, appearance?: string): string[] {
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
      `- Name the character in the first sentence — "${name}", not a pronoun and not a description.`,
      `- ${name} is calm, patient and quietly confident: never angry, never defending the idea, always with an answer.`,
      `- So the heat comes from other people, a relative, a neighbour, the village, doubting ${name} or trying to`,
      `  stop it. Every calm answer winds them up further.`,
      `- The twist proves ${name} right. Nobody announces it or says "I told you so"; the thing simply works,`,
      `  and the last line lets the viewer notice first.`,
    ];
  return [
    ``,
    `The character this film is about:`,
    `- ${name} is the main character and the only one who needs a name. Every film on this channel is his.`,
    `- Name him in the first sentence — "${name}", not "he", not "a man", not "an old farmer".`,
    `- He is in his fifties or sixties: weathered, warm, and quietly amused by what is going on.`,
    `- He is calm, patient and quietly confident: never angry, never defending himself, always with an answer.`,
    `- So the heat comes from other people, a relative, a neighbour, the village, doubting him or trying to stop`,
    `  him. Every calm answer winds them up further, and he carries on working.`,
    `- The twist proves him right. He does not announce it, explain it or say he told them so; the thing`,
    `  he built simply works, and the last line lets the viewer notice before he does.`,
  ];
}
