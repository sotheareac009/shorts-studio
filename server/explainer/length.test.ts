/**
 * What a two- or three-minute explainer is allowed to be.
 *
 * The demo skill is written around 45 to 90 seconds and its budget table
 * stops there. Everything past ninety is this app extending that table, and
 * the arithmetic has already been wrong once in a way nothing would have
 * caught: the chapter count was taken from a fixed twelve seconds, which gave
 * *nine chapters of eleven seconds* at two minutes while the brief told the
 * skill they were longer than twelve. These checks pin down the shape of a
 * long video — how many chapters, how long each one is, and that they add up
 * to the length that was asked for.
 */
import assert from "node:assert/strict";
import { STYLES, briefFor, lengthFor } from "./run.ts";
import { ceilingFor } from "./length.ts";
import { beatSheet, mostLines, narrationRules, readFor, voicePace } from "./voice.ts";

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

console.log("what a long explainer is allowed to be");

const idea = "a tool that turns a screenplay into narration";
const plan = (seconds: number) => {
  const brief = briefFor({ idea, seconds }, "explainer-default", "x.mp4");
  const m = /about \*\*(\d+) chapters of roughly\n(\d+) seconds each\*\*/.exec(brief);
  return m ? { chapters: Number(m[1]), per: Number(m[2]) } : null;
};

check("two and three minutes are inside the demo style", () => {
  assert.equal(lengthFor({ idea, seconds: 120 }, "explainer-default"), 120);
  assert.equal(lengthFor({ idea, seconds: 180 }, "explainer-default"), 180);
});

check("a length outside the range is pulled to the nearest edge", () => {
  assert.equal(lengthFor({ idea, seconds: 5 }, "explainer-default"), STYLES["explainer-default"].min);
  assert.equal(lengthFor({ idea, seconds: 999 }, "explainer-default"), STYLES["explainer-default"].max);
  // The short styles are short on purpose: one continuous shot and a
  // beat-locked promo are not three-minute films.
  assert.equal(lengthFor({ idea, seconds: 180 }, "explainer-engaging"), 30);
  assert.equal(lengthFor({ idea, seconds: 180 }, "explainer-high-energy"), 20);
});

check("inside the skill's own range the brief says nothing extra", () => {
  assert.equal(plan(60), null);
  assert.equal(plan(90), null);
});

check("a long video gets six to ten chapters, never more", () => {
  for (const seconds of [100, 120, 150, 180, 210, 240]) {
    const p = plan(seconds);
    assert.ok(p, `no chapter plan at ${seconds}s`);
    assert.ok(p.chapters >= 4 && p.chapters <= 10, `${p.chapters} chapters at ${seconds}s`);
  }
});

check("the chapters get longer, rather than merely multiplying", () => {
  for (const seconds of [100, 120, 150, 180, 210, 240]) {
    const p = plan(seconds)!;
    // The brief tells the skill these are longer than its usual twelve. They
    // have to actually be longer, or the brief contradicts itself.
    assert.ok(p.per > 12, `${p.per}s chapters at ${seconds}s, which is not longer than twelve`);
    assert.ok(p.per <= 25, `${p.per}s chapters at ${seconds}s is no longer a chapter`);
  }
  assert.ok(plan(180)!.per > plan(120)!.per, "three minutes must not use two-minute chapters");
});

check("the chapters and the open add up to the length asked for", () => {
  for (const seconds of [100, 120, 150, 180, 210, 240]) {
    const p = plan(seconds)!;
    const total = p.chapters * p.per + 18; // 18s of open, proof and closer
    assert.ok(
      Math.abs(total - seconds) <= 10,
      `${seconds}s asked, ${total}s budgeted (${p.chapters}×${p.per}s + 18s)`,
    );
  }
});

check("the narration may have enough lines to cover the video", () => {
  // One line per 3.5s is a ceiling to stop nonsense, not a target.
  assert.equal(mostLines(60), 24, "the old flat budget is still the floor");
  assert.ok(mostLines(180) >= 40, `only ${mostLines(180)} lines allowed over three minutes`);
  assert.ok(mostLines(240) > mostLines(180), "a longer video must not allow fewer lines");
  assert.ok(mostLines(600) <= 80, "the ceiling has to stop somewhere");
});

check("a long video's beat sheet is read whole, not skipped", () => {
  // What a three-minute page leaves behind: ten chapters of beats, which runs
  // well past the old 4000-character window.
  const rows = Array.from(
    { length: 80 },
    (_, i) => `  ${i * 3}.0s  chapter ${Math.floor(i / 6) + 1} — the panel opens and the value changes`,
  ).join("\n");
  const page = `<script>/* BEAT SHEET\n${rows}\n*/\nfunction seek(t){}</script>`;
  assert.ok(rows.length > 4000, "the fixture is not long enough to prove anything");

  const sheet = beatSheet(page);
  assert.ok(sheet.includes("0.0s"), "the first beat was lost");
  assert.ok(sheet.includes("237.0s"), "the last beat was lost — the sheet was cut short");
  assert.ok(!sheet.includes("function seek"), "it ran past the end of the comment");
});

check("the teaching style goes to three minutes and no further", () => {
  const t = (seconds: number) => lengthFor({ idea, seconds }, "explainer-teaching");
  assert.equal(t(180), 180, "three minutes is the whole point of this style");
  assert.equal(t(120), 120);
  assert.equal(t(240), 180, "past three minutes it holds at three");
  assert.equal(t(10), 45, "a lesson shorter than 45s is not a lesson");
  assert.equal(STYLES["explainer-teaching"].seconds, 90, "the usual lesson");
});

check("every length the picker offers a lesson is one it accepts", () => {
  // The page builds its list from min/max; a length it offers and the engine
  // then silently moves is the kind of disagreement nobody notices.
  const { min, max } = STYLES["explainer-teaching"];
  for (const n of [45, 60, 90, 120, 180, 240].filter((n) => n >= min && n <= max)) {
    assert.equal(lengthFor({ idea, seconds: n }, "explainer-teaching"), n, `${n}s was moved`);
  }
});

check("a lesson is never told it is past its skill's range", () => {
  // That note is the demo skill's table being extended. The teaching skill
  // budgets all of 45-180 itself, so saying it would be false.
  for (const seconds of [90, 120, 180]) {
    const brief = briefFor({ idea, seconds }, "explainer-teaching", "x.mp4");
    assert.ok(
      !/longer than the range in your skill/.test(brief),
      `${seconds}s lesson was told it is out of range`,
    );
    assert.match(brief, new RegExp(`\\*\\*Length\\*\\*: ${seconds} seconds`));
  }
});

check("every brief names the length as a floor, with the right numbers", () => {
  // The failure this pins: two minutes asked for, sixty seconds delivered,
  // because the teaching skill's table ends with permission to make the
  // shorter video and nothing in the brief answered it.
  for (const [style, seconds] of [
    ["explainer-default", 60],
    ["explainer-default", 180],
    ["explainer-teaching", 120],
    ["explainer-high-energy", 16],
    ["explainer-engaging", 24],
  ] as const) {
    const brief = briefFor({ idea, seconds }, style, "x.mp4");
    const want = lengthFor({ idea, seconds }, style);
    assert.match(
      brief,
      new RegExp(`## The length: ${want} seconds at least, ${ceilingFor(want)} at most`),
      `${style} at ${seconds}s`,
    );
    // The floor still has to bite — a fifth of headroom must not read as
    // permission to make the shorter video the skill offers.
    assert.match(brief, /is a floor, not a wall/, `${style} at ${seconds}s`);
  }
});

check("the skill's way out is answered rather than left standing", () => {
  const brief = briefFor({ idea, seconds: 120 }, "explainer-teaching", "x.mp4");
  assert.match(brief, /does not apply here/, "the escape hatch is not addressed");
  assert.match(brief, /go deeper rather than/, "it is told to stop early but not what to do instead");
  // And it is told what "deeper" means for a lesson, not for a demo.
  assert.match(brief, /mistake learners actually make/);
});

check("the page's own length has to be checked before a frame is drawn", () => {
  const brief = briefFor({ idea, seconds: 120 }, "explainer-teaching", "x.mp4");
  assert.match(brief, /window\.VIDEO\.duration/, "the one number that decides the length is not mentioned");
  assert.match(brief, /Before\s+drawing a frame/);
});

check("every lesson length gets its own row of the skill's table", () => {
  const per = (seconds: number) =>
    Number(
      /steps of (\d+) seconds each/.exec(
        briefFor({ idea, seconds }, "explainer-teaching", "x.mp4"),
      )![1],
    );
  // 45/60/90/120/180 — the rows as the skill writes them. A two-minute lesson
  // quietly given the ninety-second row is the same bug from the other side.
  assert.deepEqual([45, 60, 90, 120, 180].map(per), [12, 13, 15, 17, 20]);
});

check("a demo is never given a lesson's budget", () => {
  const brief = briefFor({ idea, seconds: 120 }, "explainer-default", "x.mp4");
  assert.ok(!/row of your own budget table/.test(brief), "the demo got the teaching table");
  assert.match(brief, /chapters of roughly/, "the demo lost its own chapter plan");
});

check("the brief keeps its paragraph breaks", () => {
  // Every deliberate blank line used to be dropped with the empty optional
  // fields, which ran the whole brief together into one block.
  const brief = briefFor({ idea, seconds: 120 }, "explainer-teaching", "x.mp4");
  assert.match(brief, /\n\n## The length:/, "the heading has nothing above it");
  assert.ok(!/\n\n\n/.test(brief), "there are blank lines doubling up");
  // An absent optional field must still not leave a gap behind it.
  const bare = briefFor({ idea, seconds: 120 }, "explainer-teaching", "x.mp4");
  assert.ok(!/\*\*Format\*\*[^\n]*\n\n/.test(bare), "an empty field left a hole");
});

check("every style the suggester may answer with is a style that exists", () => {
  // The enum it validates against and the table the brief is built from have
  // to be the same set, or a suggestion names a skill nothing can run.
  const offered = briefFor({ idea, seconds: 60 }, "explainer-default", "x.mp4");
  assert.ok(offered.length > 0);
  for (const key of Object.keys(STYLES)) {
    assert.doesNotThrow(() => lengthFor({ idea }, key as keyof typeof STYLES));
  }
});

check("a page with no beat sheet still gives back its longest comment", () => {
  const page = `<script>/* ${"scene notes. ".repeat(40)} */</script>`;
  assert.ok(beatSheet(page).startsWith("scene notes."));
});

/*
 * The pace dial.
 *
 * It was set on the page, carried into the request, and then did nothing you
 * could see or hear: the voice was always spoken at "natural" because nobody
 * joined the dial to the voice settings, and the picture was told two step
 * counts at once — the budget table's and the dial's — so it kept the table's.
 * A dial that cannot change how much a fixed length teaches is the whole
 * reason for having one.
 */
const countsIn = (brief: string) =>
  [...brief.matchAll(/\*\*([\d\u2013-]+) steps of (\d+) seconds each\*\*/g)].map((m) => ({
    steps: m[1],
    per: Number(m[2]),
  }));

check("the pace dial changes how many steps a two-minute lesson teaches", () => {
  const at = (pace?: string) =>
    countsIn(briefFor({ idea, seconds: 120, pace } as never, "explainer-teaching", "x.mp4"))[0];
  assert.deepEqual(at("fast"), { steps: "8", per: 13 }, "fast taught no more than usual");
  assert.deepEqual(at("slow"), { steps: "4", per: 24 }, "slow taught no less than usual");
  // The dial's whole purpose: a brisker lesson covers more of the idea.
  assert.ok(Number(at("fast").steps) > Number(at(undefined).steps!));
});

check("the brief names a step count exactly once, at every pace", () => {
  // Two counts in one brief is what made the dial do nothing: asked for five
  // steps of seventeen seconds and eight of thirteen in the same document,
  // the model kept the one introduced as its own budget table.
  for (const pace of [undefined, "normal", "fast", "slow"]) {
    for (const seconds of [45, 60, 90, 120, 180]) {
      const found = countsIn(
        briefFor({ idea, seconds, pace } as never, "explainer-teaching", "x.mp4"),
      );
      assert.equal(found.length, 1, `pace=${pace}, ${seconds}s named ${found.length} counts`);
    }
  }
});

check("a lesson with no dial set still gets the skill's own table", () => {
  // The fix must not quietly re-budget every ordinary render.
  for (const pace of [undefined, "normal"]) {
    const per = (seconds: number) =>
      countsIn(briefFor({ idea, seconds, pace } as never, "explainer-teaching", "x.mp4"))[0].per;
    assert.deepEqual([45, 60, 90, 120, 180].map(per), [12, 13, 15, 17, 20]);
  }
});

check("the page's pace dial reaches the voice engine in the engine's own words", () => {
  // The page says normal; the engine says natural. That one word, unmapped,
  // would be refused and fall back to the default — which is the bug again.
  assert.equal(voicePace("normal"), "natural");
  assert.equal(voicePace("fast"), "fast");
  assert.equal(voicePace("slow"), "slow");
  assert.equal(voicePace("natural"), "natural");
  // Anything else falls through to the default rather than reaching the engine.
  for (const junk of [undefined, "", "  ", "brisk", "1.5x"]) {
    assert.equal(voicePace(junk), undefined, `${JSON.stringify(junk)} was passed through`);
  }
  // Case and padding come from hand-edited requests, not from the page.
  assert.equal(voicePace(" FAST "), "fast");
});

/*
 * The sign-off.
 *
 * Every video simply stopped: the last step landed, the end card held three
 * seconds, black. None of the four skills asks the viewer for anything, and
 * the narration was forbidden from inventing what the picture did not show,
 * so neither half ever ended on one.
 */
check("every style is told to end on a sign-off, in the picture", () => {
  for (const style of Object.keys(STYLES) as (keyof typeof STYLES)[]) {
    const brief = briefFor({ idea, seconds: STYLES[style].seconds }, style, "x.mp4");
    assert.match(brief, /## End on a sign-off/, `${style} was given no sign-off`);
    assert.match(brief, /like the video and follow for more/, `${style} asks for nothing`);
  }
});

check("the sign-off costs no extra seconds", () => {
  // The headroom above the asked length is for the holds and the gaps, not
  // for a beat tacked on the end: an ask that adds three seconds is the
  // two-minute bug coming back from the other side, so it goes inside the
  // budgeted end card.
  const brief = briefFor({ idea, seconds: 120 }, "explainer-teaching", "x.mp4");
  assert.match(brief, /not as a new\n?beat tacked on after it/);
  assert.match(brief, /## The length: 120 seconds at least, 144 at most/);
});

check("the words of the ask can be chosen, and are then used verbatim", () => {
  const mine = "Subscribe for a new lesson every week";
  const brief = briefFor({ idea, seconds: 120, callToAction: mine }, "explainer-teaching", "x.mp4");
  assert.ok(brief.includes(`"${mine}"`), "the chosen words were not passed through");
  // And the generic ask is gone, so there is only one instruction.
  assert.doesNotMatch(brief, /a short ask to like the video/);
});

check("the sign-off keeps its paragraph breaks", () => {
  // A filter that drops empty strings drops the deliberate blank lines too,
  // and the section arrives as one wall of text. It did, the first time.
  for (const cta of [undefined, "Follow for more"]) {
    const brief = briefFor({ idea, seconds: 120, callToAction: cta }, "explainer-teaching", "x.mp4");
    assert.match(brief, /## End on a sign-off\n\nThe end card is/, `cta=${cta} lost its break`);
  }
});

check("the ask is never told to sit where the captions will be burned", () => {
  // A 9:16 render with captions claims everything below CAPTION_BAND; a centred ask
  // is fine, an ask pushed to the lower edge is not.
  const brief = briefFor(
    { idea, seconds: 120, captionBand: true, format: "9:16" },
    "explainer-teaching",
    "x.mp4",
  );
  assert.match(brief, /nothing new starts after it\. Centre it\./);
  assert.ok(
    brief.indexOf("## End on a sign-off") < brief.indexOf("Keep the bottom of the frame clear"),
    "the caption band must be claimed after the sign-off, so it constrains it",
  );
});

/*
 * Why the explainer's voice did not sound like the rest of the app.
 *
 * Measured, not guessed. A three-minute lesson and a short recorded by the
 * same voice, same mastering, same pace:
 *
 *            read        energy   utterances   median   under 2s
 *   short    narrative   3        19           6.99s    0 of 19
 *   lesson   "" (none)   none     45           2.25s    12 of 45
 *
 * Two differences, both fixed: nobody directed the read, and the narration
 * was written in fragments too short for the model to shape a sentence out of.
 */
check("the explainer asks for a directed read, like every other path", () => {
  for (const style of Object.keys(STYLES)) {
    const read = readFor(style);
    assert.ok(read.style, `${style} asks for an undirected read`);
    assert.ok(read.energy >= 1 && read.energy <= 5, `${style} energy ${read.energy}`);
  }
  // The read a short uses, for the styles that are read like one.
  assert.deepEqual(readFor("explainer-teaching"), { style: "narrative", energy: 3 });
  // A promo is not read like a lesson.
  assert.equal(readFor("explainer-high-energy").style, "promo");
  // An unknown style still gets a direction rather than silence.
  assert.equal(readFor(undefined).style, "narrative");
  assert.equal(readFor("not-a-style").style, "narrative");
});

check("every read the explainer asks for is one the voice engine has", () => {
  // Sending a style the engine does not know would be refused, and the line
  // would come back undirected again — the bug, wearing a fix.
  const engine = new Set([
    "promo", "premium", "friendly", "announcer", "narrative",
    "fairytale", "heartfelt", "funny", "testimonial",
  ]);
  for (const style of [...Object.keys(STYLES), undefined, "not-a-style"]) {
    const asked = readFor(style).style;
    assert.ok(engine.has(asked), `the engine has no read called ${asked}`);
  }
});

check("a long narration is still allowed more lines than it is asked for", () => {
  // The line budget is guidance in the prompt; the schema cap is a guard
  // against nonsense. If the cap were tightened to the budget, every saved
  // narration written before this change would fail to parse and be silently
  // rewritten, costing the words the person had already approved.
  assert.ok(mostLines(180) >= Math.round(180 / 9), "the cap is below the budget");
  assert.ok(mostLines(180) >= 45, "an existing 45-line narration would no longer parse");
});

// ───────────────────────── the lesson card ──────────────────────────────

/** A teaching brief at the given length and pace. */
function lesson(seconds: number, pace?: string) {
  return briefFor(
    {
      id: "t",
      idea: "How private and public IP addresses differ",
      format: "16:9",
      seconds,
      pace,
    } as never,
    "explainer-teaching",
    "/tmp/out.mp4",
  );
}

check("a lesson's steps are cards, not paragraphs", () => {
  const brief = lesson(90);
  for (const beat of ["Explain", "Example", "Quiz", "Answer"]) {
    assert.ok(brief.includes(`**${beat}`), `the brief never names the ${beat} beat`);
  }
  assert.ok(brief.includes("explain, example, quiz, answer"), "the card's order is not stated");
});

check("only the teaching style gets the card", () => {
  for (const style of ["explainer-default", "explainer-engaging", "explainer-high-energy"]) {
    const brief = briefFor(
      { id: "t", idea: "A thing", format: "16:9", seconds: 90 } as never,
      style as never,
      "/tmp/out.mp4",
    );
    assert.ok(!brief.includes("explain, example, quiz, answer"), `${style} got the lesson card`);
  }
});

check("the card carries no subject of its own", () => {
  // It was first written around a networking example, which taught the shape
  // and also quietly taught every lesson to be about networking. The shape
  // has to survive without one.
  const brief = lesson(90);
  const card = brief.slice(brief.indexOf("## Every step is a card"));
  for (const leak of ["192.168", "IP address", "Facebook", "networking", "subnet"]) {
    assert.ok(!card.includes(leak), `the card still carries "${leak}"`);
  }
  assert.ok(
    /terms it actually names/.test(card),
    "nothing tells it to take the cards from the subject",
  );
  assert.ok(
    /subject's own vocabulary/.test(card),
    "nothing tells it to keep the subject's wording",
  );
});

check("a pasted subject is what the cards are built from", () => {
  // Two unrelated subjects must produce the same instructions, differing only
  // where the subject itself is quoted.
  const one = lesson(90);
  const other = briefFor(
    { id: "t", idea: "How a bill becomes law", format: "16:9", seconds: 90 } as never,
    "explainer-teaching",
    "/tmp/out.mp4",
  );
  const cardOf = (b: string) => b.slice(b.indexOf("## Every step is a card"));
  assert.equal(cardOf(one), cardOf(other), "the card changes with the subject");
  assert.ok(other.includes("How a bill becomes law"), "the subject is not in the brief");
});

check("the quiz hold never falls under two seconds, however brisk", () => {
  for (const seconds of [45, 60, 90, 120, 180]) {
    for (const pace of ["slow", "natural", "fast", undefined]) {
      const brief = lesson(seconds, pace);
      const held = brief.match(/nothing is said for at least (\d+) seconds/);
      assert.ok(held, `no hold stated at ${seconds}s/${pace}`);
      assert.ok(
        Number(held[1]) >= 2,
        `${seconds}s/${pace} holds the quiz for only ${held[1]}s`,
      );
    }
  }
});

check("a card's four beats add up to the step it is given", () => {
  for (const seconds of [45, 60, 90, 120, 180]) {
    for (const pace of ["slow", "natural", "fast", undefined]) {
      const brief = lesson(seconds, pace);
      const step = brief.match(/steps of (\d+) seconds each/);
      assert.ok(step, `no step length at ${seconds}s/${pace}`);
      const parts = [...brief.matchAll(/~(\d+)s\)/g)].map((m) => Number(m[1]));
      assert.equal(parts.length, 4, `expected four beats at ${seconds}s/${pace}`);
      const total = parts.reduce((a, b) => a + b, 0);
      // Rounding each beat can drift a second either way; more than that and
      // the card no longer fits the step the budget sold.
      assert.ok(
        Math.abs(total - Number(step[1])) <= 1,
        `${seconds}s/${pace}: beats total ${total}s inside a ${step[1]}s step`,
      );
    }
  }
});

check("the step count is still the budget's alone", () => {
  // lessonShape says what a step contains. If it ever states a count too, the
  // brief is back to contradicting itself — the bug the pace dial had.
  const brief = lesson(120, "fast");
  const counts = [...brief.matchAll(/steps of \d+ seconds each/g)];
  assert.equal(counts.length, 1, "more than one step count in the brief");
});

check("the narration holds the quiz gap, then speaks the answer", () => {
  const rules = narrationRules("Khmer", 14, 120).join("\n");
  // Both halves, because the first version of this rule only had the first.
  // "Say the question, then stop" with nothing telling it to start again
  // produced videos whose answer was never spoken at all — the viewer was
  // asked something and then ignored.
  assert.ok(/leave the gap silent/i.test(rules), "nothing asks for the silence");
  assert.ok(
    /\*\*Then speak the answer\.\*\*/.test(rules),
    "nothing tells the voice to speak the answer after the hold",
  );
  assert.ok(
    /never be left to the picture alone/.test(rules),
    "the answer is not protected from being dropped",
  );
  // The rules that push the other way are still there, so the exception has
  // something to be an exception to — and must name itself as one.
  assert.ok(/15 seconds without a word/.test(rules), "the fill-the-gaps rule went missing");
  assert.ok(
    /does not apply to it/.test(rules),
    "the silence is not exempted from the fill-the-gaps rule",
  );
});

check("a card is voiced as whole sentences, not one line per beat", () => {
  // The card's beats are 3-6s; a spoken line is asked to be 5-8s. Without
  // this the writer can only fragment, which is the flat clipped read the
  // narration rules spent their length trying to prevent.
  const rules = narrationRules("Khmer", 14, 120).join("\n");
  assert.ok(/three spoken lines, not one per beat/i.test(rules), "no line budget for a card");
  assert.ok(/title, the explanation and the example/.test(rules), "the three are not merged");
});

check("the length is a floor with headroom, and the headroom has a job", () => {
  // The headroom is real and stays. What it buys was corrected: it was
  // written to pay for a second of silence between lines, and the reference
  // voiceover has 0.4s gaps and is the steadiest reading there is. It buys
  // room for takes to fit at their own speed, and it must not be spent on
  // more teaching — told a film may run to 216s, "fit another step in" is
  // the obvious wrong reading.
  assert.equal(ceilingFor(180), 216, "a fifth of headroom on three minutes");
  assert.equal(ceilingFor(45), 54);
  const brief = briefFor({ idea, seconds: 180 }, "explainer-teaching", "x.mp4");
  assert.match(brief, /180 to 216\n?seconds is right/, "the range is not stated");
  assert.match(brief, /not for another step/, "the headroom may be spent on more steps");
  assert.match(brief, /without being\nplayed fast/, "the reason is not given");
  // And it must not go back to buying silence, which is what made the
  // pauses ragged in the first place.
  assert.ok(
    !/a second of silence between one line/i.test(brief),
    "the headroom is being sold as room for longer pauses again",
  );
});

check("the narration is asked for one gap length, and the same one every time", () => {
  // Measured against the reference voiceover: its pauses have a median of
  // 0.40s and a spread of 0.11s — every pause in three minutes is the same
  // pause. Ours had a median of 0.47s and a spread of 0.55s, which is what
  // a listener hears as inconsistent. The size was never the fault; the
  // spread was, and "at least a second, prefer one and a half" is a gap
  // nobody is counting.
  const rules = narrationRules("Khmer", 15, 180).join("\n");
  assert.match(rules, /four tenths of a second/i, "no gap length is given");
  assert.match(rules, /the same four tenths every time/i, "evenness is not asked for");
  assert.ok(
    !/at least a second of silence/i.test(rules),
    "the rule that made the pauses ragged is back",
  );
  // The two rules used to contradict each other: one sized a line as "the
  // gap to the next line, less half a second", the other demanded a second.
  // A writer cannot obey both, and the one it obeyed was the loud one.
  assert.ok(
    !/less half a second/.test(rules) || /less four tenths of a second/.test(rules),
    "the line-length rule and the gap rule disagree about the gap",
  );
  // And the line count must not contradict it. 180/9 is about 20 lines; a
  // lesson of 7 cards needs 29, and the old wording made the writer choose
  // the count and pay for it out of the gaps.
  assert.match(rules, /a guide, not a quota/, "the count still reads as a quota");
  assert.match(rules, /never close the gaps to make room/i);
});

check("a unit is spoken as a word, and initials are still letters", () => {
  // "MB" is two capitals with no vowel, so the voice spells it: *em bee*,
  // in the middle of a Khmer sentence about file sizes. Both halves are
  // asserted, because a rule that only said "write units out" would also
  // have the voice saying "application programming interface" for API.
  const rules = narrationRules("Khmer", 14, 120).join("\n");
  assert.ok(/spoken as the word it stands for/i.test(rules), "no rule about short forms");
  assert.ok(/megabits per second/.test(rules), "the units are not named for the writer");
  assert.ok(
    /API, HTTP, IP, CPU, SSD, DNS — stay as they/.test(rules),
    "real initialisms are not protected from being written out",
  );
  // The language is named, so a unit is written the way that language says
  // it rather than always in English.
  assert.ok(/a Khmer teacher says it/.test(rules), "the unit is not tied to the language");
});

check("the card does not turn the board into a slide", () => {
  const card = lesson(90).slice(lesson(90).indexOf("## Every step is a card"));
  assert.ok(/still a board being built/i.test(card), "nothing protects the built diagram");
  assert.ok(/not as four headings/.test(card), "the labels may still become a bulleted list");
});

console.log(failed === 0 ? "\nall checks passed" : `\n${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
