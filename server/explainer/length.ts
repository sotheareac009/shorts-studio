/**
 * Making the video the length it was asked for.
 *
 * You pick two minutes and a one-minute video comes back. It is the most
 * expensive way this feature goes wrong, because the long render and the long
 * turn are both spent on the wrong video.
 *
 * Why it happens: the teaching skill ends its budget table with a way out —
 * "if the subject does not have that much in it, make the shorter video and
 * say so". That is good advice to a person *choosing* a length and a disaster
 * once the length has been chosen. Asked for two minutes on "what is a
 * network?", a subject any model will judge thin, it takes the escape.
 *
 * And nothing answered it: `longerThanUsual` in run.ts carries the "make the
 * length you were asked for" rule, but only for the product demo past ninety
 * seconds. The skill wins that argument, and on the evidence it has it is
 * right to. These two sections are the brief's answer.
 *
 * The second half of the first section is the cheap half. The page declares
 * its own length as `window.VIDEO.duration` and the renderer believes that
 * number, so a page that says sixty renders sixty seconds whatever the brief
 * said. Reading that one value before drawing a frame turns a twenty-minute
 * mistake into a five-second one.
 */

import { paceWord } from "./pace.ts";
import type { StyleName } from "./run.ts";

/**
 * How far over the asked length a film may run.
 *
 * It used to be a few per cent either way, which made the length a wall, and
 * a lesson cut to a hard 180 seconds lurched. That much still holds: a film
 * with no slack in it has to buy every long take out of the next pause, and
 * the pauses come out ragged.
 *
 * What the slack is *for* has been corrected. It was first written to pay
 * for a second of silence between lines, on the reasoning that the lurching
 * came from gaps of 0.42s being too short. Measuring the reference
 * voiceover killed that: its gaps are 0.40s and it is the steadiest reading
 * in the room. The lurch came from the voice itself running 10.0 to 17.9
 * characters a second, which no amount of padding fixes.
 *
 * So the fifth stays, and it buys the holds, the question gaps, and enough
 * room that no take ever has to be played fast to fit. It does not buy
 * longer pauses — see the gap rule in voice.ts, which now asks for four
 * tenths of a second and the same four tenths every time.
 */
export const HEADROOM = 0.2;

/** The longest a film asked for `seconds` may be without being wrong. */
export const ceilingFor = (seconds: number) => Math.round(seconds * (1 + HEADROOM));

/** The brief's answer to "you may make a shorter video instead". */
export function lengthFloor(style: StyleName, seconds: number): string[] {
  const ceiling = ceilingFor(seconds);
  const deeper =
    style === "explainer-teaching"
      ? "another step, the worked example again with different numbers, the " +
        "mistake learners actually make, where the idea stops working, or " +
        "where it turns up in real life."
      : "another flow shown end to end, what the thing you just did produces, " +
        "the state before and after, or the step that is usually skipped.";
  return [
    ``,
    `## The length: ${seconds} seconds at least, ${ceiling} at most`,
    ``,
    `Your skill may tell you that a subject with less in it than the budget can`,
    `be made as a shorter video instead. **That does not apply here.** ${seconds}`,
    `seconds was chosen deliberately, and a video that comes back at half of it`,
    `has failed the job however good the half is.`,
    ``,
    `If the subject looks thinner than ${seconds} seconds, go deeper rather than`,
    `stopping early: ${deeper}`,
    ``,
    `**${seconds} is a floor, not a wall.** Anything from ${seconds} to ${ceiling}`,
    `seconds is right, and nearer ${ceiling} is better than cramming the content`,
    `into ${seconds}. A voice is laid over this film afterwards, line by line,`,
    `and every take has to fit the room the picture leaves it without being`,
    `played fast — a sped-up line is the one thing a listener hears straight`,
    `away. The extra seconds are that room. Do not spend them on more steps,`,
    `and do not spend them on longer pauses: spend them on the holds and the`,
    `question gaps the step count already asks for.`,
    ``,
    `**Check the length before you render.** The page says how long it is in`,
    `\`window.VIDEO.duration\` and the renderer believes that number, so a page`,
    `saying 60 renders a sixty-second video whatever this brief says. Before`,
    `drawing a frame, load the page, read that value, and make sure it is`,
    `between ${seconds} and ${ceiling}. If it is short, extend the holds and the`,
    `beat sheet until it is, and only then render. Rendering the wrong length`,
    `costs twenty minutes and produces the wrong video.`,
  ];
}

/**
 * A lesson's budget, in the teaching skill's own numbers.
 *
 * The demo gets `longerThanUsual` because it is asked for lengths its table
 * does not cover. A lesson is the opposite case: its table covers 45 to 180
 * exactly, so the job here is not to invent a budget but to name the row. A
 * two-minute lesson quietly made at the ninety-second default is the same
 * failure from the other direction, and naming the row makes it visible.
 */
export function teachingBudget(
  style: StyleName,
  seconds: number,
  pace?: string | number,
): string[] {
  if (style !== "explainer-teaching") return [];
  const { row, per, steps, moved } = lessonBudget(seconds, pace);
  return [
    ``,
    `**${seconds} seconds is the ${row.at}-second row of your own budget table**${moved}:`,
    `about **${steps} steps of ${per} seconds each**, plus the question, the line`,
    `about what they will be able to do, the worked example, the recap and the`,
    `end card. At that length the table also includes ${row.adds}.`,
    ``,
    `This count is the brief's only one. Nothing below changes it — the rest`,
    `says how each step is drawn and held, not how many there are.`,
    ``,
    `Write the beat sheet first and add the times up. If they come to less than`,
    `${seconds} seconds the lesson is not finished — add the next thing from the row`,
    `rather than lengthening the holds, which teaches nothing extra.`,
    ``,
    // The headroom, said where the step count is decided, because that is
    // where it would otherwise be spent: told a film may run to 216 seconds,
    // the obvious reading is "so fit another step in", which buys back the
    // crowding the headroom exists to undo.
    `Once those ${steps} steps are there, the seconds between ${seconds} and`,
    `${ceilingFor(seconds)} are **not for another step**. Spend them inside the steps`,
    `you have: the quiz hold, the hold at the end of each beat, and the space`,
    `either side of the worked example. That is where the narration finds room`,
    `to breathe, and it is the difference between a lesson and a reading.`,
  ];
}

type Row = { at: number; steps: string; per: number; adds: string };

/**
 * The row, the seconds a step gets, and the number of steps.
 *
 * Pulled out of `teachingBudget` because `lessonShape` needs the same `per` to
 * divide a step into its four beats. Worked out twice, the two would drift and
 * the brief would carry a card whose parts did not add up to its own step.
 */
function lessonBudget(seconds: number, asked?: string | number) {
  // The skill's table has three columns, so the dial is read as the nearest
  // of its three words. See explainer/pace.ts.
  const pace = asked === undefined || asked === null || asked === "" ? undefined : paceWord(asked);
  // The table in the skill, verbatim, so the brief can never contradict it.
  const table: Row[] = [
    { at: 45, steps: "2-3", per: 12, adds: "one idea and one example" },
    { at: 60, steps: "3", per: 13, adds: "the idea built up, one example" },
    { at: 90, steps: "4", per: 15, adds: "the idea, a worked example, a recap" },
    { at: 120, steps: "5", per: 17, adds: "the common mistake, or a second worked example" },
    { at: 180, steps: "6-7", per: 20, adds: "why it works, and where it stops working" },
  ];
  const row = table.reduce((best, one) =>
    Math.abs(one.at - seconds) < Math.abs(best.at - seconds) ? one : best,
  );
  /*
   * What the pace dial actually buys.
   *
   * The dial is the one control that is supposed to change how much gets
   * taught in a fixed length, and the only way it can is by changing the
   * seconds a step is given: shorter steps, more of them, more of the idea
   * covered. A dial that moved nothing but the adjectives would be a dial
   * that lets a 2-minute lesson say no more than a 90-second one.
   */
  const per = pace === "fast" ? 13 : pace === "slow" ? 24 : row.per;
  // Every length the page offers is one of those rows; a hand-edited request
  // in between gets the nearest row's rhythm and a count worked from it. Once
  // the dial has moved `per`, the row's own count no longer applies and the
  // count is worked out either way.
  const exact = Math.abs(row.at - seconds) <= 5;
  const steps =
    per === row.per && exact ? row.steps : String(Math.max(2, Math.round((seconds - 18) / per)));
  /*
   * One count, in one place.
   *
   * There used to be two. This section named the row's count and `paceNotes`
   * named a different one worked from the dial, both in the same brief — so a
   * 2-minute lesson set to fast was told "about 5 steps of 17 seconds" and
   * "about 8 steps of 13 seconds" a few paragraphs apart. Given a table
   * introduced as its own budget and a contradiction after it, the model kept
   * the table, and the dial did nothing. The count now comes from here only.
   */
  const moved =
    per === row.per
      ? ``
      : pace === "fast"
        ? `, and the pace dial is set to brisk — so more steps than the row's` +
          ` usual ${row.steps}, not the same ${row.steps} stretched out`
        : `, and the pace dial is set to slow — so fewer steps than the row's` +
          ` usual ${row.steps}, each given longer, not the same ${row.steps} rushed`;
  return { row, per, steps, moved };
}

/**
 * The shape of a step: explain, example, quiz, answer.
 *
 * A lesson that only explains is a lecture, and a lecture is what the teaching
 * style produced — correct, well drawn, and impossible to tell apart from
 * every other explainer. What makes it a lesson is that the viewer is asked
 * something and has to answer it before being told.
 *
 * The quiz is the part that will be got wrong, in a specific way: the question
 * will be asked and answered in the same breath, which is a rhetorical
 * question and teaches nothing. The gap between them is the whole mechanism —
 * a viewer who has committed to an answer remembers being right or wrong, and
 * a viewer who was told remembers neither. So the hold is given a floor in
 * seconds here, and the narration is told to stop talking across it.
 *
 * This does not change the step count; it says what one step contains.
 */
export function lessonShape(
  style: StyleName,
  seconds: number,
  pace?: string | number,
): string[] {
  if (style !== "explainer-teaching") return [];
  const { per } = lessonBudget(seconds, pace);
  const explain = Math.max(3, Math.round(per * 0.34));
  const example = Math.max(3, Math.round(per * 0.26));
  // Never under two seconds however brisk the dial: under that nobody has
  // answered anything, and the question becomes decoration.
  const quiz = Math.max(2, Math.round(per * 0.2));
  const answer = Math.max(2, per - explain - example - quiz);
  return [
    ``,
    `## Every step is a card: explain, example, quiz, answer`,
    ``,
    `A step is not a paragraph about the idea. It is four beats in this order:`,
    ``,
    `1. **The card's title** — the thing being taught, as a contrast or a`,
    `   question where there is one: *Public IP vs private IP*, not *About IPs*.`,
    `2. **Explain (~${explain}s)** — what is true, in the plainest words that are still`,
    `   correct. One or two short sentences. Every term is defined the first`,
    `   time it appears, in the sentence that uses it, not in a glossary later.`,
    `3. **Example (~${example}s)** — one concrete case with real values, drawn on the`,
    `   board. Not a restatement of the explanation with "for example" in front`,
    `   of it: something the viewer could picture happening.`,
    `4. **Quiz (~${quiz}s)** — a question with one short right answer, about the thing`,
    `   just taught, answerable from it alone. Never a yes/no the viewer can`,
    `   guess at even odds, and never one that needs the next card.`,
    `5. **Answer (~${answer}s)** — the answer first, in one word or one phrase, then`,
    `   the rule it came from, stated generally so it carries to the next case.`,
    ``,
    `The shape, with nothing of any particular subject in it:`,
    ``,
    `> **⟨the contrast, or the question, being taught⟩**`,
    `> **Explain**: ⟨what is true, in the plainest words that are still correct⟩`,
    `> **Example**: ⟨one concrete case, with real values, from this subject⟩`,
    `> **Quiz**: ⟨a question with one short right answer⟩`,
    `> **Answer**: ⟨the answer, then the rule it came from, stated generally⟩`,
    ``,
    `### A card is still a board being built, not a slide of bullets`,
    ``,
    `That shape is the teaching order, not a layout. Everything your skill says`,
    `about how a lesson looks still holds, and the card must not flatten it:`,
    `the diagram is **drawn** — boxes stroke themselves in, arrows draw from`,
    `one piece to the next, values count into their slots — the camera pushes`,
    `in on the piece being built and pulls back to place it, and each beat ends`,
    `in a hold where nothing moves. Four labelled lines of text appearing one`,
    `after another is the failure, however correct the words are.`,
    ``,
    `So: the **explanation** is one short line of type while its piece of the`,
    `board is drawn beneath it. The **example** is that same piece running with`,
    `real values, not a second block of text. The **quiz** is a question over`,
    `the board you have just built, with the board still there to think`,
    `against. The **answer** lights the part of the board that proves it.`,
    ``,
    `Mark the four beats the way the design already marks things — a small tag,`,
    `a change of colour, a number in the corner — not as four headings down the`,
    `middle of the frame. The viewer should know which beat they are in without`,
    `the frame turning into a list.`,
    ``,
    `### The cards come out of the subject, not out of this brief`,
    ``,
    `Read the subject at the top and pull out the terms it actually names —`,
    `the words a learner would have to know to follow it. Those are the cards,`,
    `one each, in the order the subject introduces them. If the subject names`,
    `more than the step count allows, teach the ones the rest depend on and`,
    `say in your note which you left out.`,
    ``,
    `Use the subject's own vocabulary, spelled its way, including any example,`,
    `number, name or value it gives you — those are there because they are the`,
    `ones wanted. Where it gives none, invent an example a learner of *this*`,
    `subject would recognise. Never reach for a generic stand-in: a card about`,
    `widgets and gadgets teaches nothing, and neither does one borrowed from`,
    `whatever subject this brief happened to be written around.`,
    ``,
    `### The quiz hold is silent, and it is not optional`,
    ``,
    `Between the question appearing and the answer appearing, **nothing moves`,
    `and nothing is said for at least ${quiz} seconds**: no camera drift, no`,
    `animation anywhere on the board, and no narration. The question stays on`,
    `screen by itself.`,
    ``,
    `A question answered in the same breath is a rhetorical question, and a`,
    `viewer who was told the answer remembers neither the question nor it. The`,
    `gap is what makes the card work — it is the only part of the video where`,
    `the viewer does something. Every instinct will say the silence is dead air.`,
    `It is the opposite: it is the only part that teaches.`,
    ``,
    `Put the answer's reveal on its own beat in the beat sheet, at least ${quiz}`,
    `seconds after the question's, so the gap survives the timing pass.`,
  ];
}
