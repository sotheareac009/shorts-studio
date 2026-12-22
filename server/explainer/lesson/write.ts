/**
 * What the lesson says, as data rather than as a page.
 *
 * The rest of the explainer tab hands Claude Code a brief and a folder and
 * gets a whole animation back — a different film every time, which is the
 * point of it. A course is the opposite job. A learner watching the fourth
 * video of a series should recognise the furniture instantly: the same rail
 * along the top, the same card, the same four beats in the same order, the
 * same place the question always appears. Then the only thing they have to
 * learn is the subject.
 *
 * So the model here is not asked to design anything. It is asked for the
 * content of a lesson in a fixed shape — a handful of steps, each with
 * something explained, something shown, something asked and something
 * answered — and `page.ts` draws it. Nothing the model returns is code, and
 * nothing it returns reaches a shell.
 */

import { z } from "zod";
import { askJson } from "../../llm.ts";

/**
 * The boards a step can be drawn on.
 *
 * Five, deliberately. Every one of them was in the reference this style
 * copies, every one of them teaches something a sentence cannot, and a model
 * choosing between five kinds picks the right one far more reliably than one
 * choosing between fifteen. If a sixth is ever needed it should be because a
 * real lesson could not be taught without it.
 */
/**
 * One box in a flow, written either way round.
 *
 * The note is optional, so a bare string carries everything a box needs, and
 * a model asked for "two to four boxes with arrows between them" returns a
 * list of names about as often as it returns a list of objects. Rejecting
 * the plain list threw away a whole lesson at the last moment: "what is a
 * network?" came back with four flow boards written as
 * `["Device", "Router", "ISP", "Website"]` and the run died on fourteen
 * validation errors without rendering a frame. The shape the page wants is
 * the shape it gets either way.
 */
const FlowNode = z.preprocess(
  (node) => (typeof node === "string" ? { name: node } : node),
  z.object({
    name: z.string().min(1).max(22),
    note: z.string().max(28).optional(),
  }),
);

/**
 * Two cells, written as two cells or as one line with a divider in it.
 *
 * A table's heading is a pair — "Port" and "Service" — and a model told only
 * that a board is "a two-column table" writes the heading as "Port | Service"
 * about as readily as it writes `["Port", "Service"]`. Both say the same
 * thing, and refusing one of them threw away a whole lesson on
 * `steps.0.example.board.head: Expected array, received string`.
 *
 * Only a clean split counts. One divider, two sides, both with something on
 * them: "Port | Service" and "Code, meaning" are a pair, "Ports and what
 * they are for" is one heading that happens to contain the word "and" and is
 * left alone to fail honestly, because guessing where to cut it would invent
 * a column the lesson never had.
 */
const twoOf = (cell: string): string[] | string => {
  for (const divider of [" | ", "|", " / ", " vs ", " versus ", ", ", ","]) {
    const parts = cell.split(divider);
    if (parts.length === 2 && parts.every((one) => one.trim())) {
      return parts.map((one) => one.trim());
    }
  }
  return cell;
};

const pair = (left: number, right: number) =>
  z.preprocess(
    (cell) => (typeof cell === "string" ? twoOf(cell) : cell),
    z.tuple([z.string().max(left), z.string().max(right)]),
  );

export const Board = z.discriminatedUnion("kind", [
  /** Up to three short lines. The fallback, and the right answer surprisingly often. */
  z.object({
    kind: z.literal("points"),
    points: z.array(z.string().min(1).max(84)).min(1).max(3),
  }),
  /** Two things side by side. The strongest board there is for a definition. */
  z.object({
    kind: z.literal("compare"),
    left: z.object({
      name: z.string().min(1).max(28),
      items: z.array(z.string().min(1).max(44)).min(1).max(3),
    }),
    right: z.object({
      name: z.string().min(1).max(28),
      items: z.array(z.string().min(1).max(44)).min(1).max(3),
    }),
  }),
  /** Two to four boxes with arrows between them, lighting up in order. */
  z.object({
    kind: z.literal("flow"),
    nodes: z.array(FlowNode).min(2).max(4),
  }),
  /** A string broken into monospace tiles: an address, a port, a packet. */
  z.object({
    kind: z.literal("tiles"),
    label: z.string().max(40).optional(),
    tiles: z.array(z.string().min(1).max(8)).min(2).max(12),
    note: z.string().max(60).optional(),
  }),
  /** A small table, two columns, rows arriving one at a time. */
  z.object({
    kind: z.literal("rows"),
    head: pair(22, 22),
    rows: z.array(pair(26, 30)).min(2).max(4),
  }),
]);

export type Board = z.infer<typeof Board>;

const Step = z.object({
  /**
   * The rail label. It has to fit under a dot, so it is short or it is cut:
   * with six steps there are 160 pixels of a phone screen for it.
   */
  title: z.string().min(1).max(22),
  explain: z.object({
    head: z.string().min(1).max(72),
    board: Board,
  }),
  example: z.object({
    head: z.string().min(1).max(72),
    board: Board,
  }),
  quiz: z.object({
    ask: z.string().min(1).max(96),
    options: z.array(z.string().min(1).max(48)).min(2).max(3),
    /** Which option is right, counting from zero. */
    correct: z.number().int().min(0).max(2),
  }),
  answer: z.object({
    head: z.string().min(1).max(72),
    why: z.string().min(1).max(130),
  }),
});

export type Step = z.infer<typeof Step>;

/**
 * The words on the furniture.
 *
 * The rail, the four pills and the countdown are part of the page, not part
 * of the lesson — but a Khmer lesson with "Explain / Example / Quiz / Answer"
 * across the top is a Khmer lesson with an English chrome, which is exactly
 * the half-translated look that makes a channel feel borrowed. They cost six
 * short strings, and asking the model for them covers every language rather
 * than the three somebody thought of.
 */
const Words = z.object({
  explain: z.string().min(1).max(18),
  example: z.string().min(1).max(18),
  quiz: z.string().min(1).max(18),
  answer: z.string().min(1).max(18),
  /** Under the countdown while the viewer is choosing. */
  think: z.string().min(1).max(16),
  recap: z.string().min(1).max(18),
});

export type Words = z.infer<typeof Words>;

const LessonSchema = z.object({
  title: z.string().min(1).max(52),
  words: Words,
  /** What the viewer will be able to do at the end. Said once, at the start. */
  promise: z.string().min(1).max(88),
  steps: z.array(Step),
  recap: z.array(z.string().min(1).max(64)).min(1).max(4),
  close: z.string().min(1).max(64),
});

export type Lesson = z.infer<typeof LessonSchema> & { steps: Step[] };

export interface LessonBrief {
  idea: string;
  /** How many steps the timeline has room for. */
  steps: number;
  /** The language of the words on screen. */
  language: string;
  takeaway?: string;
  notes?: string;
  brand?: string;
  /** A page to read for the real wording. */
  url?: string;
}

/**
 * The example, written out, because a schema is not a brief.
 *
 * A discriminated union described in prose comes back with invented kinds and
 * missing tags about one time in three; the same union shown once as real
 * JSON comes back right. It costs a few hundred tokens and saves a retry.
 */
const SHAPE = `{
  "title": "How a packet finds its way",
  "promise": "You will be able to read an IP address and say where it is going",
  "words": { "explain": "Explain", "example": "Example", "quiz": "Quiz",
             "answer": "Answer", "think": "Think", "recap": "Recap" },
  "steps": [
    {
      "title": "IP address",
      "explain": {
        "head": "Every device has a number",
        "board": { "kind": "tiles", "label": "An IPv4 address", "tiles": ["192","168","1","24"], "note": "Four numbers, 0 to 255" }
      },
      "example": {
        "head": "Your phone on home wifi",
        "board": { "kind": "compare",
          "left":  { "name": "Private", "items": ["192.168.1.24", "Inside your house"] },
          "right": { "name": "Public",  "items": ["203.0.113.8", "What the internet sees"] } }
      },
      "quiz": {
        "ask": "Which one can the internet reach directly?",
        "options": ["192.168.1.24", "203.0.113.8"],
        "correct": 1
      },
      "answer": {
        "head": "203.0.113.8",
        "why": "Private addresses stop at your router. Only the public one is routable."
      }
    }
  ],
  "recap": ["Private stays inside", "Public is what the world sees"],
  "close": "Next: how the router swaps one for the other"
}`;

/**
 * The five boards, each with the fields it is made of.
 *
 * The fields are here because leaving them out cost two whole lessons. The
 * example below shows `tiles` and `compare` as real JSON, and for those two
 * the model is never wrong; for the other three it was guessing, and it
 * guessed `nodes: ["Device", "Router"]` on one run and `head: "Port |
 * Service"` on another. Both guesses are now read anyway — see `FlowNode`
 * and `pair` — but a model that is told the shape does not have to be
 * forgiven for it.
 */
const BOARDS = [
  `- "points": one to three short lines. Use it when the idea is a statement, not a picture.`,
  `  {"kind": "points", "points": ["One line", "Another"]}`,
  `- "compare": two named sides with up to three items each. The best board for a definition,`,
  `  a "this versus that", or a before and after.`,
  `  {"kind": "compare", "left": {"name": "Private", "items": ["Inside"]},`,
  `                      "right": {"name": "Public", "items": ["Outside"]}}`,
  `- "flow": two to four boxes with arrows drawn between them, lighting up one at a time.`,
  `  Use it for anything that happens in an order: a request, a handshake, a lookup.`,
  `  {"kind": "flow", "nodes": [{"name": "Phone"}, {"name": "Router", "note": "optional"}]}`,
  `- "tiles": a short string broken into monospace tiles — an address, a port number, a`,
  `  packet's fields, a binary byte. Use it whenever the thing being taught is a piece of`,
  `  notation the learner has to be able to read.`,
  `  {"kind": "tiles", "label": "optional", "tiles": ["192", "168"], "note": "optional"}`,
  `- "rows": a two-column table of two to four rows. Use it for a small set of pairs:`,
  `  port and service, code and meaning, layer and job. The heading is a pair as well.`,
  `  {"kind": "rows", "head": ["Port", "Service"], "rows": [["80", "HTTP"], ["443", "HTTPS"]]}`,
];

/**
 * Ask for the lesson.
 *
 * The step count is not a suggestion: the timeline is built from it and every
 * beat's length is divided out of the video's length, so a lesson that comes
 * back with two steps when five were asked for is five beats of twenty
 * seconds each with nothing happening in them.
 */
export async function writeLesson(brief: LessonBrief, log: (line: string) => void = () => {}): Promise<Lesson> {
  const { steps, language } = brief;
  const schema = LessonSchema.extend({
    steps: z.array(Step).min(Math.max(2, steps - 1)).max(steps + 1),
  });

  const prompt = [
    `Write the content of a teaching video. You are not writing code or designing`,
    `anything: an animation already exists and will draw whatever you return here.`,
    ``,
    `The subject: ${brief.idea}`,
    brief.takeaway ? `The one thing a viewer must remember: ${brief.takeaway}` : "",
    brief.notes ? `Also: ${brief.notes}` : "",
    brief.brand ? `The channel: ${brief.brand}` : "",
    brief.url ? `Read ${brief.url} first and use its real wording and real numbers.` : "",
    ``,
    `## The shape`,
    ``,
    `Exactly ${steps} steps. Each step is four beats, drawn in this order and always`,
    `in this order:`,
    ``,
    `1. **explain** — what is true. One headline and one board.`,
    `2. **example** — the same thing as a concrete case, with real names, real`,
    `   numbers, real addresses. Never a second explanation.`,
    `3. **quiz** — one question the viewer can answer *from the two beats they have`,
    `   just watched*, with two or three options.`,
    `4. **answer** — which one was right, and one sentence saying why.`,
    ``,
    `## One new thing at a time`,
    ``,
    `A step teaches **one** idea. The viewer gets about ${Math.round(90 / steps)}`,
    `seconds of it, once, at full speed, and cannot rewind on a feed.`,
    ``,
    `- Name at most one new technical term per step, and never two in one`,
    `  sentence. "HTTP asks for the page, TCP carries it on port 80, and IP finds`,
    `  203.0.113.8" is four new things in one breath: a learner who did not`,
    `  already know them learns none of them.`,
    `- A step may only lean on what the steps before it taught. Step 1 cannot use`,
    `  an IP address as if the viewer reads them; step 4 can, if step 3 taught it.`,
    `- The example makes the explain concrete with the *same* idea, not a harder`,
    `  one. New notation in the example is the commonest way a lesson loses the`,
    `  viewer, because it arrives exactly where they expected relief.`,
    `- Order the steps so each one is answerable from the one before, and say the`,
    `  idea in the step's own title: a viewer who reads only the rail along the`,
    `  top should still get the lesson's outline.`,
    ``,
    `## The boards`,
    ``,
    `Every explain and example beat picks one board. The kinds are:`,
    ...BOARDS,
    ``,
    `Vary them. A lesson where every board is "points" is a slideshow of sentences,`,
    `and the viewer stops looking at the screen.`,
    ``,
    `## The quiz is the part that goes wrong`,
    ``,
    `- The question must have a single defensible answer, and the answer must be`,
    `  recoverable from what was just shown. Never ask for a fact the video has not`,
    `  given.`,
    `- The wrong options must be *plausible* — the mistake a learner actually makes.`,
    `  "192.168.1.24" against "a banana" teaches nothing; "192.168.1.24" against`,
    `  "203.0.113.8" teaches the whole point.`,
    `- Options are short. They sit side by side on a phone.`,
    `- Never ask and answer in the same breath: the question beat contains no hint`,
    `  of which one is right.`,
    ``,
    `## The words`,
    ``,
    `- Everything on screen is in ${language}, **except** technical names, which stay`,
    `  exactly as they are written in the industry: IP, TCP, DNS, HTTPS, router,`,
    `  packet, port, API. A learner who cannot recognise the English term cannot`,
    `  search for it afterwards.`,
    `- Short. This is a phone screen and the text is large. A headline is a few`,
    `  words, not a sentence; a board item is a label, not a clause.`,
    `- Plain. If a nine-year-old could not follow the sentence, rewrite it.`,
    `- No marketing, no "in today's digital world", no exclamation marks.`,
    `- **"words"** are the labels the page itself puts on screen — the four beats`,
    `  along the top, the word under the countdown, and the recap card. Write them`,
    `  in ${language}, as short as the language allows, the way a teacher would`,
    `  label them. In English they are simply Explain, Example, Quiz, Answer,`,
    `  Think and Recap.`,
    ``,
    `## Return`,
    ``,
    `ONLY JSON of exactly this shape — this is a real example, not a template to`,
    `copy the words from:`,
    ``,
    SHAPE,
    ``,
    `Stay inside the lengths shown: a "title" of 22 characters, a "head" of 72, a`,
    `"why" of 130. Anything longer is cut off on screen.`,
    ``,
    `A step's "title" is the word under its dot on the rail at the top — one or`,
    `two words naming the thing taught ("IP address", "DNS", "Ports"), not a`,
    `sentence about it.`,
  ]
    .filter(Boolean)
    .join("\n");

  log(`Writing a ${steps}-step lesson in ${language}…`);
  const lesson = await askJson(prompt, schema, {
    web: Boolean(brief.url),
    timeoutMs: 8 * 60_000,
  });
  log(`"${lesson.title}" — ${lesson.steps.length} steps`);
  return lesson as Lesson;
}
