/**
 * How Khmer narration has to be written when an AI voice will read it.
 *
 * The voice reads every character it is given. A "?" becomes an odd rise or a
 * stumble, "សុខ៖" is read out as a label, Khmer digits and "20ឆ្នាំ" are read
 * unreliably, and a bracketed "(យំ)" is spoken as a word. The listener never
 * sees the text, so the narration has to carry everything — who speaks, who
 * acts, where and when — in full, flowing spoken Khmer.
 *
 * The guide below is put into the prompt. `tidyKhmer` is the safety net
 * afterwards: anything purely mechanical the model still gets wrong is fixed
 * here rather than failing a whole script over one stray symbol.
 */

export const KHMER_NARRATION_GUIDE = `
=== KHMER NARRATION FOR AN AI VOICE ===
Every "text" field goes straight into a Khmer text-to-speech voice, which reads it word
for word. The audience only hears it and never sees it. Write like a skilled, warm Khmer
storyteller speaking naturally, never like a robot reading notes.

FORMAT (the voice must never stumble):
- Plain spoken Khmer only. No speaker labels like "សុខ៖". None of these symbols:
  : ៖ ; " ' “ ” ( ) [ ] - * # … ! ?
- No stage directions, sound effects or music cues such as [ផ្គរលាន់] or (យំ). Show them in
  the narration itself: "ផ្គររន្ទះលាន់ឮពេញមេឃ", "នាងនិយាយទាំងយំថា".
- Never use "?". A question ends with "។" and is shaped by words like ឬ, ទេ, មែនទេ, ណា.
  This includes the hook: "តើអ្នកដឹងទេថា ..." ends with "។".
- Dialogue is introduced by narration, then "ថា", then the words spoken.
  Bad: សុខ៖ ខ្ញុំសន្យា?   Good: សុខឆ្លើយទាំងមាំថា ខ្ញុំសន្យា លោកគ្រូ។
- Numbers use English digits 0-9, never ០-៩, with a space before and after:
  "អាយុ 20 ឆ្នាំ", "3 ថ្ងៃ 3 យប់". Ordinals attach directly: "ទី1", "ទី9".
- Punctuation is the voice's breathing. A space between phrases is a short pause; "។" is a
  long pause and a breath. Place spaces where a storyteller would pause, and end every
  complete thought with "។".
- Prayers, chants and fixed phrases are written exactly as given, never changed.
- Titles belong only in "title". Never put a title or a heading in the narration.

SENTENCES (most important):
A. No choppy fragments. Join short pieces into one flowing sentence with connectors:
   គឺ ហើយ ដែល ក៏ រួច ទើប ព្រោះ ដោយ ទាំង ចំណែក…វិញ លុះ ប៉ុន្តែ.
B. Full spoken grammar. Say clearly who owns and does what (របស់គេ របស់នាង របស់គាត់ ពួកគេ),
   use counters (ទឹកធ្លាក់មួយ, បុរសម្នាក់), and direction words after verbs
   (ចុះ ឡើង មក ទៅ ចេញ ចូល វិញ: លុតជង្គង់ចុះ, ក្រោកឡើង, ដើរចូលមក, ដួលសន្លប់ទៅ).
C. Vivid, complete actions: effort (ព្យាយាមក្រោកឡើង), speed (ភ្លាម ប្រញាប់ យ៉ាងលឿន ស្រាប់តែ),
   manner (យឺតៗ តិចៗ យ៉ាងណែន ថ្នមៗ), feeling before action ("ភ័យខ្លាំង ក៏រត់…"), and the whole
   action chain (យក X មក…, លូកដៃទៅ…, ងាកមកមើល…).
D. Introduce people with ដែល and គឺ: "ស្រីពៅ ដែលមានអាយុទើបតែ 8 ឆ្នាំ…", "ឈ្មោះរបស់គេគឺ ឧត្តម".
E. Link events in time: ពេលនោះ, មួយសន្ទុះក្រោយមក, លុះ…ឡើង, និយាយចប់ … ក៏….
F. Keep sentences breathable: usually 1 to 3 clauses. Never repeat the same connector twice
   in one sentence.
G. Each scene's text must make sense heard on its own and also flow on from the scene before.
   When time or place changes, open that scene with a short transition such as
   "លុះព្រឹកស្អែកឡើង ..." or "3 ថ្ងៃក្រោយមក ...".
H. If the idea already contains a story or script, keep what happens. Improve how it sounds,
   not the events.

BEFORE AND AFTER:
Bad: ឈ្មោះគេ ឧត្តម។ អាយុ 20ឆ្នាំ មុខស្អាត ភ្នែកមុតដូចកាំបិត។
Good: ឈ្មោះរបស់គេគឺ ឧត្តម អាយុ 20 ឆ្នាំ មុខមាត់ស្អាតបាត ហើយបើមើលភ្នែករបស់គេវិញ គឺមុតដូចកាំបិត។
Bad: ពេជ្ររត់ចេញពីឃ្លាំងឱ្យលឿនបំផុត។
Good: ពេជ្រភ័យខ្លាំង ក៏រត់ចេញពីឃ្លាំងឱ្យលឿនបំផុត។
Bad: គ្រូម៉ៅដួលលុតជង្គង់ ដៃក្តាប់ទ្រូង។
Good: គ្រូម៉ៅដួលលុតជង្គង់ចុះ ទាំងដៃក្តាប់ទ្រូងជាប់។
Bad: តើលោកគ្រូដឹងដោយរបៀបណា?
Good: សុខភ្ញាក់ខ្លួន ហើយសួរថា លោកគ្រូដឹងដោយរបៀបណា។
Bad: ចង្កៀងរលត់។ 1 ឆ្នាំក្រោយមក។
Good: រួចចង្កៀងក៏រលត់ទៅ។ 1 ឆ្នាំក្រោយមក។

REFERENCE (the quality to match):
ឆ្នាំ 1968 នៅក្នុងភូមិតូចមួយ នៃខេត្តតាកែវ។ យប់នោះ ភ្លៀងធ្លាក់មកយ៉ាងខ្លាំង ហើយផ្គររន្ទះក៏លាន់ឮពេញមេឃ ហាក់ដូចជាមេឃកំពុងតែយំ។
ស្រីពៅ ដែលមានអាយុទើបតែ 8 ឆ្នាំ បានដេកក្តៅខ្លួនជិត 3 ថ្ងៃមកហើយ។ ចំណែកបងប្រុសរបស់នាង ដែលមានឈ្មោះថា សុខ អាយុ 18 ឆ្នាំ បានអង្គុយយកក្រណាត់ជូតថ្ងាសឱ្យប្អូនស្រីរបស់គេ ដោយមិនព្រមដេកសោះ។
ស្រាប់តែស្រីពៅក្រោកអង្គុយឡើងភ្លាម ហើយភ្នែករបស់នាងបើកឡើងសស្លេក។ នាងនិយាយចេញមកជាសំឡេងបុរសចាស់ម្នាក់ ដែលស្អក និងត្រជាក់ថា ឪពុកឯងមិនព្រមលក់ដីឱ្យអញទេ ដូច្នេះអញនឹងយកកូនរបស់វាជំនួសវិញ។
លុះនិយាយចប់ នាងក៏ដួលផ្ងារចុះទៅលើកន្ទេលវិញ។ ម្តាយរបស់សុខយំទាំងភ័យញ័រ ហើយនិយាយថា ព្រះអើយ នេះច្បាស់ជាអំពើរបស់គ្រូផាតហើយ។
What makes it good: a clear time and place, people introduced with ដែល, every action complete
with its direction word, feelings shown, dialogue introduced by narration, smooth connectors.

SELF-CHECK before answering. Read each "text" as the voice would say it:
1. Anything choppy or list-like? Join it.  2. Clear who acts? Add the name or របស់គេ/ពួកគេ.
3. Direction or effort words present?  4. Any ? : ៖ quote, bracket or label? Remove it.
5. Numbers in English digits with spaces, ordinals attached?  6. Transitions where time or
place changes?  7. Chants unchanged?  8. As natural as the reference? If not, rewrite.
`.trim();

const KHMER_DIGITS = "០១២៣៤៥៦៧៨៩";
const KHMER_CHAR = /[ក-៿]/;

/** Khmer digits to English ones. */
function englishDigits(text: string): string {
  return text.replace(/[០-៩]/g, (d) => String(KHMER_DIGITS.indexOf(d)));
}

/** Symbols the voice would read out or trip on, removed in a way that keeps meaning. */
function dropSymbols(text: string): string {
  return (
    text
      // Stage directions are not spoken: [ផ្គរលាន់], (យំ).
      .replace(/\[[^\]]*\]|\([^)]*\)|（[^）]*）/g, " ")
      // A question or an exclamation still ends a thought.
      .replace(/[?？!！]+/g, "។")
      .replace(/[:៖：;；"“”'‘’«»*#…_~|]/g, " ")
      // A dash between words is a pause, not a word. Keep minus signs on numbers.
      .replace(/(^|[^\d])[-–—]+(?!\d)/g, "$1 ")
  );
}

/**
 * Space a number off from the Khmer around it — "20ឆ្នាំ" → "20 ឆ្នាំ" — except
 * an ordinal, which stays attached: "ទី9".
 */
function spaceNumbers(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const prev = out[out.length - 1] ?? "";
    const isDigit = c >= "0" && c <= "9";
    const prevDigit = prev >= "0" && prev <= "9";
    if (isDigit && KHMER_CHAR.test(prev) && !out.endsWith("ទី")) out += " ";
    if (!isDigit && prevDigit && KHMER_CHAR.test(c)) out += " ";
    out += c;
  }
  return out;
}

const SIGN = "\u17D7"; // ៗ
const COENG = "\u17D2";
/** Letters, vowels and marks — not ។, not the sign, not the digits. */
const KHMER_WORD = /[\u1780-\u17D3]/;

/**
 * ICU's Khmer dictionary, for finding where the repeated word begins.
 *
 * The sign is U+17D7 and its category is Lm — a modifier letter — so ICU glues
 * it onto the word in front of it, and that word then comes apart: it reads
 * ពិតៗ as ពិ · តៗ and ដំណក់ៗ as ដំ · ណ · ក់ៗ. Segmenting only the text *before*
 * the sign avoids all of that, because whatever is repeated ends exactly where
 * the sign starts. The sign is the one word boundary we get for free.
 */
const khmerWords = new Intl.Segmenter("km", { granularity: "word" });

/**
 * Where ICU is wrong at this one job, measured on 35 real written forms (it is
 * right about 31 of them). It under-joins បន្តិចម្តង — two words to a
 * dictionary, one word to a reader — and it over-joins មនុស្សម្នាក់ and អ្នកណា,
 * where only the last word is the one being repeated. Longest first.
 *
 * The voice engine keeps the full list, python/khmer_repeat.py, as its own net
 * for text that never passes through here — a screenplay, or a line typed
 * straight into the studio.
 */
const REPEATED = [
  "បន្តិចម្តង", "ម្តងម្កាល", "ម្នាក់ឯង", "រៀងខ្លួន", "ញឹកញាប់",
  "ម្នាក់", "ផ្សេង", "គ្រប់", "រៀង", "ខ្លះ", "មួយ", "ម្តង", "ខុស", "ណា",
].sort((a, b) => b.length - a.length);

/** The word a sign at the end of `before` stands in for. */
function baseBefore(before: string): string {
  let end = before.length;
  while (end > 0 && /[\s\u200b]/.test(before[end - 1])) end--;
  let start = end;
  while (start > 0 && KHMER_WORD.test(before[start - 1])) start--;
  const token = before.slice(start, end);
  if (!token) return "";

  for (const word of REPEATED) {
    if (word.length > token.length || !token.endsWith(word)) continue;
    // Never cut inside a stack: the letter before the match must not be a
    // coeng holding it to the one before that.
    if (token[token.length - word.length - 1] !== COENG) return word;
  }

  const pieces = [...khmerWords.segment(token)].map((piece) => piece.segment);
  const last = pieces[pieces.length - 1] ?? "";
  // A one-character tail is a fragment, not a word. Saying the whole token
  // twice is a redundancy a listener follows; saying a fragment is a noise.
  return last.length >= 2 ? last : token;
}

/**
 * The repetition sign written out: បន្តិចម្តងៗ → បន្តិចម្តង បន្តិចម្តង.
 *
 * Khmer marks a repeated word with ៗ instead of writing it twice. The voice
 * cannot read that — the sign has no sound of its own and nothing says what it
 * stands for — so the word comes out once, or the line stumbles there. It is
 * written out here rather than only in the engine because this text is also
 * the caption text: left in, the sign gets a highlighted caption word of its
 * own, and every word after it in the scene drifts by the length of the copy
 * the ear heard and the eye never saw.
 */
export function writeOutRepeats(text: string): string {
  if (!text.includes(SIGN)) return text;
  const run = new RegExp(`[ \\t\\u00a0\\u200b]*${SIGN}(?:[ \\t\\u00a0\\u200b]*${SIGN})*`, "g");
  return text.replace(run, (_sign, at: number, whole: string) => {
    const base = baseBefore(whole.slice(0, at));
    return base ? ` ${base}` : "";
  });
}

/** The narration as the voice should get it. Safe to run more than once. */
export function tidyKhmer(text: string): string {
  return spaceNumbers(writeOutRepeats(dropSymbols(englishDigits(text))))
    .replace(/\s*។(\s*។)+/g, "។") // ។។ after a removed "?" that already had one
    .replace(/[ \t ]+/g, " ")
    .replace(/\s+។/g, "។")
    .replace(/^[\s។]+/, "")
    .trim();
}

/** A caption piece: same fixes, without the sentence-level spacing. */
export function tidyKhmerChunk(chunk: string): string {
  return writeOutRepeats(dropSymbols(englishDigits(chunk))).replace(/\s+/g, " ").trim();
}
