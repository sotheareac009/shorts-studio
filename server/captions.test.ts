/**
 * Where the words land, and who has to keep out of their way.
 *
 * This file exists because of a real post: the captions were burned at the
 * height they were measured at — the reference video's own line, 419 px off
 * the bottom of a 1080×1920 frame — and TikTok drew its caption, its username
 * and its row of buttons straight over them. The video was unreadable in the
 * app and perfect in the file, which is the kind of fault no render check
 * catches.
 *
 * What is pinned here is not the look. It is the agreement between three
 * things that are written in three different places and must not drift:
 * where the line is drawn, what a picture is told to keep clear, and what the
 * phone covers.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  CAPTION_BAND,
  PHONE_UI,
  POP_MIDDLE_Y,
  POP_SAFE_Y,
  captionBandFor,
  piecesFor,
  popInk,
  popLine,
  timeChunks,
  toAss,
  type Cue,
} from "./captions.ts";
import { writeCaptions } from "./cartoonVoice.ts";
import { ENDING, endingRules } from "./cartoonEnd.ts";
import { briefFor } from "./explainer/run.ts";

let failed = 0;
function check(what: string, run: () => void | Promise<void>) {
  const done = (e?: unknown) => {
    if (!e) return console.log(`  ok   ${what}`);
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  };
  try {
    const out = run();
    if (out instanceof Promise) return out.then(() => done()).catch(done);
    done();
  } catch (e) {
    done(e);
  }
  return Promise.resolve();
}

const line = (text: string, at: number, seconds: number): Cue[] =>
  timeChunks(piecesFor(text, undefined), at, seconds);

const KHMER = "អង្គរវត្តមិនដែលបាត់ទេ ហើយគ្មាននរណាម្នាក់ភ្លេចវាឡើយ។";

console.log("captions: where the words land");

await check("the pop line is drawn where the shorts say it is", () => {
  const ass = toAss(line(KHMER, 0, 4), { style: "pop", position: "bottom", uppercase: false });
  const places = [...ass.matchAll(/\\pos\((\d+),(\d+)\)/g)].map((m) => Number(m[2]));
  assert.ok(places.length > 1, "no caption lines were written at all");
  assert.deepEqual([...new Set(places)], [POP_SAFE_Y], "the burned line is not POP_SAFE_Y");
});

await check("nothing the line draws reaches the phone's own interface", () => {
  // The whole point. 1440 and 1440, not 1440 and 1441.
  assert.ok(
    popInk().bottom <= 1920 - PHONE_UI.bottom,
    `the words reach ${popInk().bottom} and the interface starts at ${1920 - PHONE_UI.bottom}`,
  );
  // And not so cautious that they have climbed into the middle of the frame.
  assert.ok(popInk().top > 1920 * 0.6, "the captions have drifted up out of the lower third");
});

await check("the reference's own height is no longer the one that is burned", () => {
  // 1509 is the measured line and it is kept in POP for a reason; what must
  // never come back is 1509 as the *default*.
  const ass = toAss(line(KHMER, 0, 4), { style: "pop", position: "bottom", uppercase: false });
  assert.ok(!ass.includes(",1509)"), "the captions are back on the reference's line");
  assert.ok(POP_SAFE_Y < 1509, "POP_SAFE_Y should be above the reference's line, not below it");
});

await check("Middle and Bottom are two different pictures", () => {
  // They were one picture. The pop style ignored the position entirely and
  // the pages offered the switch anyway, so a sheet reading "Middle" sat over
  // a video captioned along the bottom.
  const place = (position: "middle" | "bottom") =>
    /\\pos\(\d+,(\d+)\)/.exec(
      toAss(line(KHMER, 0, 4), { style: "pop", position, uppercase: false }),
    )?.[1];
  assert.notEqual(place("middle"), place("bottom"), "the position still changes nothing");
  assert.equal(place("bottom"), String(POP_SAFE_Y));
  assert.equal(place("middle"), String(POP_MIDDLE_Y));
});

await check("Middle puts the ink on the middle of the frame, not the box", () => {
  // `\pos` sits 8 px under the glyphs, so a line positioned at 960 hangs low.
  const ink = popInk(popLine("middle"));
  assert.equal((ink.top + ink.bottom) / 2, 1920 / 2 + 2, "the drawn words are not centred");
});

await check("the band a picture is told to keep clear follows the position", () => {
  for (const position of ["middle", "bottom"] as const) {
    const band = captionBandFor(position);
    const ink = popInk(popLine(position));
    assert.ok(band.top <= ink.top, `${position}: the band starts below the words`);
    assert.ok(band.bottom >= ink.bottom, `${position}: the band ends above the words`);
    assert.ok(band.bottom - band.top < 130, `${position}: the band is wider than the words need`);
  }
});

await check("a group is never wider than the frame less the button rail", () => {
  assert.equal(popInk().width, 1080 - 2 * PHONE_UI.side);
});

await check("the keep-clear band covers every pixel the line draws", () => {
  assert.ok(
    CAPTION_BAND <= popInk().top,
    `the band starts at ${CAPTION_BAND} and the words start at ${popInk().top}`,
  );
  // Not so far above that a picture is asked to give up half the frame.
  assert.ok(popInk().top - CAPTION_BAND < 20, "the band is further up than the captions need");
});

await check("the explainer's brief claims the band the captions actually need", () => {
  // The number the skill reads and the number libass is given are written in
  // two files. They used to be two numbers, and this is what kept them one.
  const brief = briefFor(
    { idea: "how a river works", seconds: 120, captionBand: true, format: "9:16" },
    "explainer-teaching",
    "x.mp4",
  );
  assert.match(brief, new RegExp(`centred at y≈${POP_SAFE_Y} of 1920`));
  assert.match(brief, new RegExp(`Nothing may be placed below y=${CAPTION_BAND}`));
  assert.match(brief, new RegExp(`bottom ${PHONE_UI.bottom} px`));
});

await check("a cartoon's captions stop when the speaking stops", async () => {
  // A line re-spoken in another language may be holding its shot: the span
  // runs on in silence after the voice has finished. The words must not.
  const into = await mkdtemp(path.join(tmpdir(), "captions-"));
  const said = {
    file: "voice.wav",
    seconds: 6,
    phrases: [
      { i: 0, text: KHMER, start: 0, end: 3, spoken: 3, f0: 0, f1: 89, ends_sentence: true },
      // Spoken for a second and a half, holding its shot for another second.
      { i: 1, text: "ពីរដងទៀតផង។", start: 3.32, end: 5.82, spoken: 1.5, f0: 99, f1: 174, ends_sentence: true },
    ],
  };
  const cues = await writeCaptions(into, said);
  assert.ok(cues > 2, `only ${cues} cues for two lines`);
  const ass = readFileSync(path.join(into, "work", "captions.ass"), "utf8");
  const ends = [...ass.matchAll(/^Dialogue: 0,[^,]+,(\d):(\d\d):(\d\d)\.(\d\d),/gm)].map(
    (m) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100,
  );
  const last = Math.max(...ends);
  assert.ok(
    Math.abs(last - 4.82) < 0.02,
    `the last word ends at ${last}s; the speaking ends at 4.82s and the shot at 5.82s`,
  );
});

await check("a film closes after its last word, in its own language", async () => {
  const phrases = [{ i: 0, text: KHMER, start: 0, end: 4, spoken: 4, f0: 0, f1: 119, ends_sentence: true }];
  const read = async (seconds: number, look: Parameters<typeof writeCaptions>[2]) => {
    const into = await mkdtemp(path.join(tmpdir(), "captions-"));
    await writeCaptions(into, { file: "", seconds, phrases }, look);
    const file = path.join(into, "work", "captions.ass");
    return existsSync(file) ? readFileSync(file, "utf8") : "";
  };
  const ass = await read(4 + ENDING, { language: "Khmer" });
  assert.ok(ass.includes("}ចប់") && ass.includes("Style: End,") && ass.includes("Style: Pop,"));
  const times = [...ass.matchAll(/^Dialogue: [56],\d:\d\d:(\d\d\.\d\d)/gm)].map((m) => Number(m[1]));
  assert.ok(Math.min(...times) > 5, "the picture is left alone for a while first");
  const bare = await read(4 + ENDING, { language: "English", words: false, shape: "wide" });
  assert.ok(bare.includes("}The End") && !/^Dialogue: 0,/m.test(bare), "without captions there is only the ending");
  assert.ok(!(await read(4, {})).includes("Style: End"), "a film from before there was one is left as it was");
  assert.equal(await read(4, { words: false }), "");
  assert.ok(endingRules(300, 102).join().includes("frame 198") && !endingRules(300, 0).length);
});

await check("every line's words are inside that line", async () => {
  const into = await mkdtemp(path.join(tmpdir(), "captions-"));
  const said = {
    file: "voice.wav",
    seconds: 8,
    phrases: [
      { i: 0, text: KHMER, start: 0, end: 4, spoken: 4, f0: 0, f1: 119, ends_sentence: true },
      { i: 1, text: KHMER, start: 4.32, end: 8, spoken: 3.68, f0: 129, f1: 239, ends_sentence: true },
    ],
  };
  await writeCaptions(into, said);
  const ass = readFileSync(path.join(into, "work", "captions.ass"), "utf8");
  const spans = [...ass.matchAll(/^Dialogue: 0,(\d):(\d\d):(\d\d)\.(\d\d),(\d):(\d\d):(\d\d)\.(\d\d),/gm)].map(
    (m) => ({
      start: Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100,
      end: Number(m[6]) * 60 + Number(m[7]) + Number(m[8]) / 100,
    }),
  );
  for (const span of spans) {
    const inFirst = span.start >= -0.01 && span.end <= 4.01;
    const inSecond = span.start >= 4.31 && span.end <= 8.01;
    assert.ok(inFirst || inSecond, `a cue runs ${span.start}–${span.end}, across the breath`);
  }
});

console.log(failed ? `${failed} failed` : "all good");
process.exit(failed ? 1 : 0);
