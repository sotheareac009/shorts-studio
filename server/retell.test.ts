/**
 * One short in several languages: what gets picked, and what gets asked for.
 *
 * The expensive half of this feature is a model call, so what is checked
 * here is everything around it — which languages a list turns into, that the
 * script's own language leads (the one whose pictures all the others borrow),
 * and that the prompt carries the per-line budgets that keep a retold video
 * roughly as long as the original. A retelling that silently rendered the
 * same language twice, or asked for lines with no budget at all, would look
 * fine in the log and wrong in the library.
 */
import assert from "node:assert/strict";
import { pickLanguages, MOST_LANGUAGES } from "./languages.ts";
import { budgetFor, lineSeconds, retellPrompt, sameLanguage } from "./retell.ts";
import type { Script } from "./prompts.ts";

let failed = 0;
function check(what: string, run: () => void) {
  try {
    run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}

console.log("one short, several languages");

/* ── which languages ──────────────────────────────────────────────────── */

check("the script's own language leads, whatever order the page sent", () => {
  assert.deepEqual(pickLanguages(["English", "Khmer"], "Khmer"), ["Khmer", "English"]);
});

check("a Khmer script wanted only in English makes only the English one", () => {
  // The script in hand and the videos wanted are different questions: this
  // is a Khmer script retold into English, with no Khmer video asked for.
  assert.deepEqual(pickLanguages(["English"], "Khmer"), ["English"]);
});

check("nothing asked for is the one language the script is in", () => {
  assert.deepEqual(pickLanguages(undefined, "Khmer"), ["Khmer"]);
  assert.deepEqual(pickLanguages([], "English"), ["English"]);
});

check("the same language twice is one video, not two", () => {
  assert.deepEqual(pickLanguages(["Khmer", "Khmer", "English"], "Khmer"), ["Khmer", "English"]);
});

check("ខ្មែរ and Khmer are the same language", () => {
  // Spelled the way the script's own language is spelled, so the label, the
  // log and the file all say one thing.
  assert.deepEqual(pickLanguages(["ខ្មែរ", "English"], "Khmer"), ["Khmer", "English"]);
  assert.ok(sameLanguage("Khmer", "ខ្មែរ"));
  assert.ok(!sameLanguage("Khmer", "Thai"));
  assert.ok(!sameLanguage("", "Khmer"));
});

check("blanks and whitespace are not languages", () => {
  assert.deepEqual(pickLanguages(["  ", "", " English ", "Khmer"], "Khmer"), ["Khmer", "English"]);
});

check("an empty script language still renders something", () => {
  assert.deepEqual(pickLanguages([], ""), ["English"]);
});

check("a silly list is cut, not rendered", () => {
  const many = ["Khmer", "English", "Thai", "Vietnamese", "French", "Chinese", "Japanese", "Lao"];
  const picked = pickLanguages(many, "Khmer");
  assert.equal(picked.length, MOST_LANGUAGES);
  assert.equal(picked[0], "Khmer");
});

check("the script's own language leads only when it is one of the ones wanted", () => {
  // It leads because it needs no retelling, so it draws the pictures the
  // rest borrow. Not wanted, it is simply not made.
  assert.deepEqual(pickLanguages(["Thai", "Khmer", "English"], "Khmer"), [
    "Khmer",
    "Thai",
    "English",
  ]);
  assert.deepEqual(pickLanguages(["Thai", "English"], "Khmer"), ["Thai", "English"]);
});

/* ── how long a line is allowed to be ─────────────────────────────────── */

check("Khmer is measured in letters and English in words", () => {
  // 52 Khmer letters at 13 a second is about four seconds.
  const khmer = "អ្នកកំពុងអង្គុយស្ងៀមតែផែនដីកំពុងនាំអ្នកធ្វើដំណើរ";
  assert.ok(lineSeconds(khmer, "Khmer") > 2, `got ${lineSeconds(khmer, "Khmer")}`);
  // Ten words at 2.5 a second is four seconds.
  const english = "you are sitting still but the earth is carrying you along";
  assert.equal(lineSeconds(english, "English"), 11 / 2.5);
});

check("a four-second line gets ten English words or fifty-two Khmer letters", () => {
  assert.equal(budgetFor(4, "English"), 10);
  assert.equal(budgetFor(4, "Khmer"), 52);
});

check("a very short line still gets a budget worth writing in", () => {
  assert.equal(budgetFor(0.1, "English"), 4);
});

/* ── what the model is asked ──────────────────────────────────────────── */

const script: Script = {
  title: "ល្បឿនពិតរបស់ផែនដី",
  caption: "ផែនដីកំពុងផ្លាស់ទី",
  hashtags: ["#វិទ្យាសាស្ត្រ", "#អវកាស", "#Khmer"],
  musicMood: "mysterious",
  scenes: [
    {
      text: "អ្នកកំពុងអង្គុយស្ងៀម",
      imagePrompt: "a person sitting by a window at night, vertical",
      chunks: ["អ្នកកំពុង", "អង្គុយស្ងៀម"],
    },
    {
      text: "តែផែនដីកំពុងបង្វិលអ្នក",
      imagePrompt: "the earth seen from orbit, vertical",
      chunks: ["តែផែនដី", "កំពុងបង្វិលអ្នក"],
    },
    {
      text: "តាមដានដើម្បីដឹងបន្ថែម",
      imagePrompt: "a night sky full of stars, vertical",
      chunks: ["តាមដាន", "ដើម្បីដឹងបន្ថែម"],
    },
  ],
};

const prompt = retellPrompt(script, "Khmer", "English");

check("every line is numbered, so nothing can be dropped unnoticed", () => {
  assert.match(prompt, /^1\. \[/m);
  assert.match(prompt, /^2\. \[/m);
  assert.match(prompt, /^3\. \[/m);
  assert.match(prompt, /all 3 of them/);
});

check("each line carries its seconds and a budget in the target's unit", () => {
  assert.match(prompt, /\[\d+\.\ds, about \d+ words\]/);
  assert.ok(!prompt.includes("about 0 words"), "a line was given nothing to say");
});

check("a Khmer target is budgeted in characters instead", () => {
  const back = retellPrompt({ ...script, scenes: script.scenes }, "English", "Khmer");
  assert.match(back, /\[\d+\.\ds, about \d+ characters\]/);
});

check("the hook and the call to action are named, not left to luck", () => {
  assert.match(prompt, /Line 1 is the hook/);
  assert.match(prompt, /last line is the call to action/);
});

check("the Khmer writing guide rides along only when Khmer is the target", () => {
  assert.ok(!prompt.includes("ឧទាហរណ៍"), "the Khmer guide leaked into an English retelling");
  const toKhmer = retellPrompt(script, "English", "Khmer");
  assert.ok(toKhmer.length > prompt.length, "the Khmer guide was not attached");
});

check("the picture prompts are never sent — they are not being retold", () => {
  assert.ok(!prompt.includes("a person sitting by a window"));
});

check("the title goes along, so the retelling knows what the video is", () => {
  assert.ok(prompt.includes(script.title));
});

console.log(failed ? `\n${failed} failed` : "\nall ok");
process.exit(failed ? 1 : 0);
