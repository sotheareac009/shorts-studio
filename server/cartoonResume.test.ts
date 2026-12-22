/**
 * What a cut-off cartoon is allowed to promise.
 *
 * A cartoon is an hour of drawing against an allowance that runs out, and
 * until there was something to come back to, running out meant paying for the
 * whole hour again. These tests pin down the two ways that promise could be
 * broken: offering to carry on a film whose work is no longer there, and
 * carrying one on in a way that draws it all over again anyway.
 */
import assert from "node:assert/strict";
import { mkdir, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { CARTOON_DIR } from "./config.ts";
import { limitedBy } from "./skill.ts";
import { animationPrompt, stillBusy } from "./cartoon.ts";
import {
  drawnFrames,
  drop,
  note,
  readNote,
  unfinished,
  weight,
  workFolder,
  type Unfinished,
} from "./cartoonResume.ts";

let failed = 0;
const ok = (what: string) => console.log(`  ok   ${what}`);
async function check(what: string, run: () => Promise<void>) {
  try {
    await run();
    ok(what);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${what}\n       ${(e as Error).message.split("\n")[0]}`);
  }
}

/*
 * The real work folder, under ids nothing else will ever use.
 *
 * WORK_DIR is a constant of the repository rather than a setting, so a test
 * of what the engine finds on disk has to look where the engine looks. Every
 * id here is swept up at the end.
 */
const ids = [
  "zzTestResumeDrawing",
  "zzTestResumeGone",
  "zzTestResumeDone",
  "zzTestResumeLeft",
  "zzTestResumeMoved",
];
const sweep = async () => {
  for (const id of ids) {
    await rm(workFolder(id), { recursive: true, force: true });
    for (const name of [`${id}.mp4`, `${id}.json`, `${id}-voice.wav`]) {
      await rm(path.join(CARTOON_DIR, name), { force: true });
    }
  }
};

const sample = (id: string, over: Partial<Unfinished> = {}): Unfinished => ({
  id,
  title: "The House With No Walls",
  stage: "animation",
  request: {
    idea: "why some Khmer houses have no walls",
    language: "Khmer",
    voice: { key: "abc", style: "narrative", energy: 3, pace: "natural", mastering: "broadcast" },
  },
  script: "ផ្ទះខ្មែរខ្លះគ្មានជញ្ជាំងសោះ។",
  seconds: 80.058,
  frames: 2402,
  outName: `${id}.mp4`,
  session: "6f1d1f6e-0000-4000-8000-000000000001",
  language: "Khmer",
  extras: ["English"],
  done: [],
  created: Date.now(),
  updated: Date.now(),
  ...over,
});

/** A work folder as a real one looks at the moment the allowance runs out. */
async function halfDrawn(id: string, frames: number): Promise<void> {
  const work = workFolder(id);
  await mkdir(path.join(work, "frames"), { recursive: true });
  await mkdir(path.join(work, "work"), { recursive: true });
  await writeFile(path.join(work, "voice.wav"), "not really a wav");
  await writeFile(path.join(work, "work", "phrases.json"), JSON.stringify({ duration: 80, phrases: [] }));
  for (let f = 0; f < frames; f++) {
    await writeFile(path.join(work, "frames", `f${String(f).padStart(4, "0")}.jpg`), "x");
  }
}

await sweep();
console.log("what a cut-off cartoon promises");

try {
  await check("a note survives being written and read back", async () => {
    await halfDrawn("zzTestResumeDrawing", 3);
    await note(sample("zzTestResumeDrawing"));
    const back = await readNote("zzTestResumeDrawing");
    assert.equal(back?.title, "The House With No Walls");
    assert.equal(back?.frames, 2402, "the frame count the film is aimed at");
    assert.equal(back?.script, "ផ្ទះខ្មែរខ្លះគ្មានជញ្ជាំងសោះ។", "Khmer survives the round trip");
    assert.equal(back?.request.voice.key, "abc", "the voice it was drawn to, exactly");
  });

  await check("a half-written note reads as nothing, not as a crash", async () => {
    const file = path.join(workFolder("zzTestResumeDrawing"), "RESUME.json");
    await writeFile(file, '{\n  "id": "zzTestResumeDrawing",\n  "ti');
    assert.equal(await readNote("zzTestResumeDrawing"), null);
    // And put it back for the tests below.
    await note(sample("zzTestResumeDrawing"));
  });

  await check("an unfinished cartoon is offered, with its drawing counted", async () => {
    const open = await unfinished();
    const one = open.find((item) => item.id === "zzTestResumeDrawing");
    assert.ok(one, "the half-drawn film is on the list");
    assert.equal(one?.stage, "animation", "it is still at the stage that costs");
    assert.equal(await drawnFrames("zzTestResumeDrawing"), 3, "three frames survived");
  });

  await check("a note whose work folder is gone is not offered", async () => {
    // Exactly what clearing the work away leaves: a note and nothing under it.
    const work = workFolder("zzTestResumeGone");
    await mkdir(work, { recursive: true });
    await note(sample("zzTestResumeGone"));
    const open = await unfinished();
    assert.ok(
      !open.some((item) => item.id === "zzTestResumeGone"),
      "a Resume button for a film with no voice left would fail the moment it was pressed",
    );
  });

  await check("a film that finished after all is dropped rather than offered", async () => {
    await halfDrawn("zzTestResumeDone", 1);
    await note(sample("zzTestResumeDone", { extras: ["English"], done: ["English"] }));
    await writeFile(path.join(CARTOON_DIR, "zzTestResumeDone.mp4"), "a film");
    const open = await unfinished();
    assert.ok(!open.some((item) => item.id === "zzTestResumeDone"), "nothing is left to do");
    assert.equal(await readNote("zzTestResumeDone"), null, "and the note was cleaned up");
  });

  await check("a drawn film with a language left is offered at the cheap stage", async () => {
    await halfDrawn("zzTestResumeLeft", 1);
    await note(sample("zzTestResumeLeft", { extras: ["English", "Thai"], done: ["English"] }));
    await writeFile(path.join(CARTOON_DIR, "zzTestResumeLeft.mp4"), "a film");
    const open = await unfinished();
    const one = open.find((item) => item.id === "zzTestResumeLeft");
    assert.equal(one?.stage, "languages", "the drawing is done; only Thai is left");
    assert.deepEqual(one?.done, ["English"], "and English is not made twice");
  });

  await check("a drawn film is still offered once its voiceover has moved to the library", async () => {
    /*
     * The shape of a real bug, which these tests had been passing over.
     *
     * Collecting a finished film *moves* its voiceover out of the work folder
     * and into the library beside the film. So a film that was drawn and
     * saved, and then lost a language, has a note, a film, 2,400 frames — and
     * nothing at all in work/voice.wav. Checking only the work folder read
     * that as "somebody cleared the work away" and quietly refused to offer
     * the one case this whole file was written for.
     */
    await halfDrawn("zzTestResumeMoved", 1);
    await rm(path.join(workFolder("zzTestResumeMoved"), "voice.wav"), { force: true });
    await writeFile(path.join(CARTOON_DIR, "zzTestResumeMoved-voice.wav"), "the voice it was drawn to");
    await writeFile(path.join(CARTOON_DIR, "zzTestResumeMoved.mp4"), "a film");
    await note(sample("zzTestResumeMoved", { extras: ["English"], done: [], stage: "languages" }));

    const open = await unfinished();
    const one = open.find((item) => item.id === "zzTestResumeMoved");
    assert.ok(one, "the film with English still to speak is offered");
    assert.equal(one?.stage, "languages", "and at the stage that is minutes rather than an hour");
  });

  await check("what the watcher has tried is kept with the note, not in memory", async () => {
    // The thing it guards against is the engine not being there: a machine
    // that slept, an app that was quit. A counter that started again on every
    // boot would turn one unlucky film into an endless retry.
    await note(sample("zzTestResumeDrawing", { auto: { tries: 2, at: 1_800_000_000_000 } }));
    const back = await readNote("zzTestResumeDrawing");
    assert.equal(back?.auto?.tries, 2);
    assert.equal(back?.auto?.at, 1_800_000_000_000);
  });

  await check("the packages the kit lends a project are not counted as its weight", async () => {
    // node_modules is a symlink to one shared copy. Following it would report
    // a 40 MB film as half a gigabyte and offer to delete somebody else's.
    const size = await weight("zzTestResumeDrawing");
    assert.ok(size > 0, "the folder has something in it");
    assert.ok(size < 5_000_000, `followed the symlink: ${size} bytes`);
  });

  await check("forgetting a note leaves the drawing alone", async () => {
    await drop("zzTestResumeDrawing");
    assert.equal(await readNote("zzTestResumeDrawing"), null);
    assert.equal(await drawnFrames("zzTestResumeDrawing"), 3, "the frames are still there");
  });
} finally {
  await sweep();
}

await check("a folder something is still drawing is not offered to a second renderer", async () => {
  /*
   * The case: an engine that restarted leaves the model drawing as an orphan,
   * and the page quite reasonably offers to resume the film it is drawing.
   * Two renderers in one folder is the one way to lose work that was safe.
   */
  const id = "zzTestResumeBusy";
  const work = workFolder(id);
  await mkdir(path.join(work, "frames"), { recursive: true });
  const frame = path.join(work, "frames", "f0000.jpg");
  await writeFile(frame, "x");
  assert.equal(await stillBusy(work), true, "a frame written a moment ago means something is working");

  const quiet = new Date(Date.now() - 10 * 60_000);
  await utimes(frame, quiet, quiet);
  assert.equal(await stillBusy(work), false, "ten minutes of silence is a stopped render");

  await rm(work, { recursive: true, force: true });
});

await check("a folder with nothing drawn yet does not read as busy", async () => {
  const id = "zzTestResumeEmpty";
  await mkdir(path.join(workFolder(id), "frames"), { recursive: true });
  assert.equal(await stillBusy(workFolder(id)), false);
  await rm(workFolder(id), { recursive: true, force: true });
});

console.log("telling a usage limit from a bad run");

await check("the CLI's own wording is recognised", async () => {
  assert.ok(limitedBy("Claude AI usage limit reached|1766142000"));
  assert.ok(limitedBy("You've hit your 5-hour limit. It resets at 6pm."));
  assert.ok(limitedBy("Error: weekly limit reached"));
});

await check("when the allowance comes back is read off it", async () => {
  const hit = limitedBy("Claude AI usage limit reached|1766142000");
  assert.equal(hit?.resets, 1766142000000, "seconds, turned into ms");
});

await check("a run with no limit in it is not called a limit", async () => {
  assert.equal(limitedBy(""), null);
  assert.equal(limitedBy("The skill finished without producing a film."), null);
  assert.equal(limitedBy("DONE — The River That Runs Backwards"), null);
  assert.equal(
    limitedBy("I kept the camera inside the limit of the set."),
    null,
    "the word on its own is not a verdict",
  );
});

console.log("what a resumed run is told");

const half = sample("zzTestPrompt");

await check("a first run is told nothing about carrying on", async () => {
  const asked = animationPrompt(half, { carryingOn: false, inSession: false, drawn: 0 });
  assert.ok(asked.includes("Use the cartoon-audio-short skill"));
  assert.ok(!/carry on|cut off|RESUME=1/i.test(asked), "there is nothing to carry on from");
});

await check("a resumed run in its own conversation is told what not to redo", async () => {
  const asked = animationPrompt(half, { carryingOn: true, inSession: true, drawn: 1787 });
  assert.ok(asked.includes("1787 of 2402 frames"), "it is told what survived");
  assert.ok(asked.includes("RESUME=1"), "and that the renderer will skip them");
  assert.ok(/Do not start the world again/.test(asked));
  assert.ok(!asked.includes("Read it first"), "its own plan is better than the brief it has read");
});

await check("a resumed run that lost its conversation is told to read the folder", async () => {
  const asked = animationPrompt(half, { carryingOn: true, inSession: false, drawn: 1787 });
  assert.ok(asked.includes("BRIEF.md"), "cold, so it starts from the brief");
  assert.ok(asked.includes("1787 of the 2402 frames"));
  assert.ok(/do not change the world now unless you delete the frames/.test(asked));
});

await check("a resumed run with no frames yet is not told to keep any", async () => {
  const asked = animationPrompt(half, { carryingOn: true, inSession: false, drawn: 0 });
  assert.ok(asked.includes("frames/ is empty"));
  assert.ok(!asked.includes("RESUME=1"), "nothing to skip, so nothing to explain");
});

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
