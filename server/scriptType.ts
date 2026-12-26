/**
 * What type of script it is: deep, easy to understand, funny, scientific and so on.
 *
 * Laid over whichever formula tells the story. The formula still says what
 * happens in what order and how it is written down; this says what it should
 * leave the viewer with. Several can be chosen, and with none the prompt is
 * word for word what it was before there was a choice.
 */
export const SCRIPT_TYPES = [
  "deep", "easy", "funny", "science", "emotional", "motivation", "lesson", "mystery", "scary", "exciting", "surprise",
] as const;
export type ScriptType = (typeof SCRIPT_TYPES)[number];

const HOW: Record<ScriptType, { name: string; rules: string[] }> = {
  deep: {
    name: "A deep story",
    rules: [
      `Under what happens there is one true thing about people: love, regret, pride, time, what we owe each other. Know what it`,
      `is before you write, and never say it outright; the last line lets the viewer feel it.`,
      `Somebody wants something that matters to them, and it costs them something. Let one quiet moment breathe.`,
      `Small, exact details carry the feeling, not big words. No preaching, no moral at the end.`,
    ],
  },
  easy: {
    name: "Easy to understand",
    rules: [
      `Somebody who hears it once, a child of ten included, can tell it to a friend afterwards.`,
      `One main point and one thread. Say what happened and why in that order, and leave out every side detail.`,
      `Everyday words and short sentences. A hard word is swapped for a plain one, or explained at once by something at home.`,
      `Always clear who is doing what. By the end the main point has plainly landed, in simple words that are easy to remember.`,
    ],
  },
  funny: {
    name: "Funny",
    rules: [
      `It should make people laugh out loud, and more than once: a laugh early, a bigger one in the middle, the biggest last.`,
      `The fun comes from people who are completely serious about something silly, from misunderstandings and from what`,
      `nobody expected. Set something small up early and bring it back at the end. The funny word comes last in its sentence.`,
      `Never explain a joke, and never laugh at how somebody looks or at their poverty.`,
    ],
  },
  science: {
    name: "Science",
    rules: [
      `The heart of it is a real scientific reason: how or why something works, shown as cause and effect, one step at a time.`,
      `It has to be true. Leave out any number, name or claim you are not sure of, and if the idea itself is wrong, tell what is`,
      `really so. The events may be made up; the science may not.`,
      `Start from a question the viewer now wants answered, and make the answer clear with one everyday comparison.`,
      `Use a scientific word only when it helps, and say at once what it means.`,
    ],
  },
  emotional: {
    name: "Emotional",
    rules: [
      `It should touch the heart. Make the viewer care early, through one small kindness, worry or hope they know from their own life.`,
      `Show the feeling in what is done and what is left unsaid; never name it or beg for tears. Build to one moment that moves people,`,
      `and end on something warm to hold on to.`,
    ],
  },
  motivation: {
    name: "Motivation",
    rules: [
      `The viewer should finish it wanting to get up and try. Begin with something hard that feels familiar, and show it honestly.`,
      `What changes things is effort, patience or a new way of seeing, one small step at a time, never luck. No slogans and no`,
      `promises of money or success. The last line is short, strong and worth repeating.`,
    ],
  },
  lesson: {
    name: "Life lesson",
    rules: [
      `It teaches one useful thing about how to live or treat others. A choice is made, and what follows from it shows the lesson.`,
      `Whoever gets it wrong has a reason anybody would understand. Say the lesson once at most, near the end, in one plain`,
      `sentence like a proverb, without scolding the viewer.`,
    ],
  },
  mystery: {
    name: "Mystery",
    rules: [
      `Open with something strange that nobody can explain, and make the viewer need the answer.`,
      `Give clues one at a time. Each answers a little and raises a new question, and one points the wrong way. Do not hint that you`,
      `are hiding something. The answer comes late, is fair, and makes the earlier clues fit.`,
    ],
  },
  scary: {
    name: "Scary",
    rules: [
      `Eerie and tense, never bloody or cruel. Start with something ordinary, then one small thing that is wrong.`,
      `Sounds, silence and what is not seen frighten more than anything shown. Let the tension climb with short sentences and a`,
      `false moment of safety. The last line leaves a chill.`,
    ],
  },
  exciting: {
    name: "Exciting",
    rules: [
      `Start in the middle of the action, with something that matters about to be lost or time running out.`,
      `Every sentence moves it forward and makes it harder. Short, active sentences, and a new problem as soon as one is solved.`,
      `The closest call comes just before the end, and then it is settled.`,
    ],
  },
  surprise: {
    name: "Surprise ending",
    rules: [
      `The end turns everything round. Lead the viewer to be sure of one thing, honestly, then show that something else was true.`,
      `Plant two small details early that seem to mean nothing and make sense only at the end. Give no warning that a surprise is`,
      `coming, keep it for the last sentence or two, and do not explain it afterwards.`,
    ],
  },
};

/** What was sent, made safe to use, in one order whatever order it was clicked in. */
export const readTypes = (sent: unknown): ScriptType[] =>
  Array.isArray(sent) ? SCRIPT_TYPES.filter((one) => sent.includes(one)) : [];

const ANSWER = "\n\nAnswer as JSON:";

/** The writer's instructions with the chosen types in them, just before how to answer. */
export function withTypes(prompt: string, sent: unknown): string {
  const types = readTypes(sent);
  if (!types.length) return prompt;
  const added = [
    ``,
    ``,
    `The film-maker chose the type of script: ${types.map((one) => HOW[one].name).join(" + ")}.`,
    ...types.flatMap((one) => [`${HOW[one].name}:`, ...HOW[one].rules.map((rule) => `  ${rule}`)]),
    ...(types.length > 1 ? [`It is all of these at once, in one story, not one after the other.`] : []),
    `Where this and the tone asked for above disagree, this wins, jokes included. The order of the steps, the people and their`,
    `names, how it is written down, the length and anything that has to be true stay exactly as above.`,
  ].join("\n");
  const at = prompt.lastIndexOf(ANSWER);
  return at < 0 ? prompt + added : prompt.slice(0, at) + added + prompt.slice(at);
}

/** Whether a talked draft is gone over again for laughs. Not when another type was asked for. */
export const wantsLaughs = (sent: unknown): boolean => {
  const types = readTypes(sent);
  return !types.length || types.includes("funny");
};
