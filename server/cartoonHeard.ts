/**
 * Who says what, in a script that names nobody in brackets.
 *
 * The script is plain narration, the way it is read aloud:
 *
 *     ស្រីលក្ខណ៍សើច ហើយសួរថា បាំងឆ័ត្រធ្វើអីទៅ។
 *
 * The storyteller says everything up to ថា, and the rest of that paragraph is
 * hers. In a language without ថា, what somebody says is between quotation
 * marks. Nothing is kept beside the script, so one edited or pasted by hand
 * works the same. When it is not certain who is speaking, it is the storyteller.
 */

import { nameIn } from "./cartoonCast.ts";
import { ONE_BREATH, joined, saidLines, withoutTags, type Mood, type People, type Role, type SaidLine } from "./cartoonRoles.ts";
import { sentences } from "./cartoonVoice.ts";

interface Name {
  role: Role;
  name: string;
}

/** Every way of writing everybody, the longest first so that one name inside another is not taken for it. */
const namesOf = (character: string, people: People): Name[] =>
  [
    ...[character, nameIn(character, "Khmer"), nameIn(character, "English")].map((name) => ({ role: "main", name })),
    ...people.flatMap(({ key, khmer, other, also }) => [khmer, other, ...also].map((name) => ({ role: key, name }))),
  ]
    .map(({ role, name }) => ({ role, name: name.normalize("NFC").replace(/\u200b/g, "").trim().toLowerCase() }))
    .filter(({ name }) => name)
    .sort((a, b) => b.name.length - a.name.length);

/** Whether the text goes on with this name, and not with a longer word that starts the same. */
const startsWith = (text: string, name: string) =>
  text.startsWith(name) && !/^\p{M}/u.test(text.slice(name.length)) && !(/[a-z]$/.test(name) && /^\p{L}/u.test(text.slice(name.length)));

/**
 * Who a sentence is about: the last clause that opens with a name.
 *
 * Khmer says who once and leaves it out of the clauses after, so in "Mey came
 * up, Srey turned round and asked" it is Srey, and somebody spoken *to* is
 * never at the front.
 */
function subjectOf(lead: string, names: Name[]): Role | undefined {
  const clauses = lead.normalize("NFC").replace(/\u200b/g, "").toLowerCase().split(/(?<=[\s,។.!?])/);
  // A name can have a space in it, so each clause is looked at with all that follows.
  for (let i = clauses.length - 1; i >= 0; i -= 1) {
    const rest = clauses.slice(i).join("");
    const found = names.find(({ name }) => startsWith(rest, name));
    if (found) return found.role;
  }
  const all = clauses.join("");
  return names
    .map(({ role, name }) => ({ role, at: all.indexOf(name) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at)[0]?.role;
}

/** How they say it, from how the storyteller says they do. The first that fits. */
const FEELINGS: [Mood, RegExp][] = [
  ["surprised", /ស្រែក|ភ្ញាក់|លាន់មាត់|ឧទាន|shout|scream|yell|cried out|gasp|surprised/i],
  ["annoyed", /ខឹង|ម៉ួម៉ៅ|មួម៉ៅ|គំហក|ស្ដី|ស្តី|angr|annoyed|snapp|scold/i],
  ["worried", /ភ័យ|បារម្ភ|ព្រួយ|ញ័រ|យំ|worr|afraid|nervous|trembl/i],
  ["teasing", /ញោះ|ចំអក|សើច|លេងសើច|កំប្លែង|teas|laugh|grin|mock|jok/i],
  ["calm", /ស្ងប់|ខ្សឹប|តិចៗ|ស្រទន់|យឺតៗ|ថ្នមៗ|calm|quiet|whisper|soft/i],
];
/** A laugh written into somebody's words is read by a voice that is enjoying it, whatever led it in. */
const LAUGH = /(?:ហា){2,}|(?:ហិ){2,}|(?:ហេ){2,}|\b(?:ha){2,}\b/i;
const moodOf = (lead: string, words = ""): Mood | undefined =>
  LAUGH.test(words) ? "teasing" : FEELINGS.find(([, signs]) => signs.test(lead))?.[0];

/** ថា after one of these is what somebody knows or thinks, not what they say. */
const NOT_ALOUD = /(ដឹង|គិត|ស្មាន|ជឿ|យល់|សង្ឃឹម|មានន័យ|ឃើញ|ឮ|ចាំ|ហាក់|ដូច)[^\s]{0,12}$/;
const ALOUD = /(សួរ|ឆ្លើយ|តប|និយាយ|ស្រែក|ហៅ|ខ្សឹប|ប្រាប់|ញោះ|ចំអក|លាន់មាត់|ឧទាន|បន្ថែម|បន្ត|អង្វរ|បញ្ជា|សន្យា|អរគុណ|ស្ដី|ស្តី|រអ៊ូ|គំហក|ពោល|ថ្លែង)[^\s]*$/;

/** Where the storyteller stops and somebody starts, in a Khmer sentence. */
function turnIn(sentence: string): number | undefined {
  for (const { index } of sentence.matchAll(/ថា(?=[\s:៖])/g)) {
    const before = sentence.slice(0, index);
    if (NOT_ALOUD.test(before) && !ALOUD.test(before)) continue;
    return index + "ថា".length;
  }
  return undefined;
}

export interface Heard {
  lines: SaidLine[];
  /** Led in like somebody's words, with nobody's name to go with them. */
  nobody: string[];
}

export function heardLines(script: string, character: string, people: People): Heard {
  const names = namesOf(character, people);
  const lines: SaidLine[] = [];
  const nobody: string[] = [];

  const tell = (text: string, leads = false) => {
    const said = sentences(text);
    said.forEach((one, n) => lines.push({ text: one, ...(leads && n === said.length - 1 ? { leads: true as const } : {}) }));
  };
  const say = (text: string, who: Role, mood?: Mood) => {
    const all = text.replace(/\s+/g, " ").trim();
    const whole = all.replace(/[^\p{L}\p{M}]/gu, "").length <= ONE_BREATH;
    for (const one of whole ? [all] : joined(sentences(all))) lines.push({ text: one, who, ...(mood ? { mood } : {}) });
  };

  for (const row of script.split(/\n+/).map((one) => one.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    // Quotation marks say it outright, in any language.
    const parts = row.split(/["“”«»]/);
    if (parts.length > 2) {
      parts.forEach((part, i) => {
        const text = part.replace(i % 2 ? /,\s*$/ : /^\s*,\s*|[\s,:៖]+$/g, "").trim();
        if (!/\p{L}/u.test(text)) return;
        if (i % 2 === 0) return tell(text, i + 1 < parts.length - 1);
        const before = parts[i - 1];
        const lead = /\p{L}/u.test(before) ? before : parts[i + 1] ?? "";
        const who = subjectOf(lead, names);
        if (who) return say(text, who, moodOf(lead, text));
        nobody.push(text);
        tell(text);
      });
      continue;
    }

    let now: { who: Role; mood?: Mood; words: string[] } | undefined;
    let told = "";
    const done = () => {
      if (now?.words.length) say(now.words.join(" "), now.who, now.mood);
      now = undefined;
    };
    for (const sentence of sentences(row)) {
      const at = turnIn(sentence);
      const lead = at === undefined ? "" : sentence.slice(0, at);
      // Inside somebody's words, only a sentence that opens with a name is the next person's turn.
      const opens = names.some(({ name }) => startsWith(sentence.normalize("NFC").toLowerCase(), name));
      const who = at === undefined || (now && !(opens && ALOUD.test(lead.slice(0, -"ថា".length)))) ? undefined : subjectOf(lead, names) ?? subjectOf(told, names);
      const words = at === undefined ? "" : sentence.slice(at).replace(/^[\s:៖]+/, "");
      if (who && /\p{L}/u.test(words)) {
        done();
        tell(lead, true);
        now = { who, mood: moodOf(lead, words), words: [words] };
      } else if (now && opens && names.some(({ name }) => startsWith(sentence.normalize("NFC").toLowerCase(), `${name}ក៏`))) {
        // "and then she …" is the storyteller again, even without a new paragraph.
        done();
        tell(sentence);
      } else if (now) now.words.push(sentence);
      else {
        if (at !== undefined) nobody.push(sentence);
        tell(sentence);
      }
      told = `${told} ${sentence}`;
    }
    done();
  }
  return { lines, nobody };
}

/** The lines of a script, by the names in brackets when somebody has put any there. */
export const linesHeard = (script: string, character: string, people: People): SaidLine[] =>
  withoutTags(script) === script ? heardLines(script, character, people).lines : saidLines(script, character, people);

/** Lines back into plain narration, a paragraph for each turn. */
export const plainOf = (lines: SaidLine[]): string =>
  lines.map((line, i) => `${i ? (lines[i - 1].who && !line.who ? "\n\n" : " ") : ""}${line.text}`).join("");
