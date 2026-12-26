/**
 * A folder per video, and what it may be called.
 *
 * Three of these are about not losing work. A folder name is the only thing
 * standing between ten Khmer videos and ten identically named folders, a
 * title with a slash in it would be read as a path and write outside the
 * destination, and a second video of the same title must never land on top of
 * the first — which the person may already have posted.
 *
 * The rest check the destination is judged before a render rather than after
 * it: twenty minutes of GPU is the cost of finding a typo late.
 */

import assert from "node:assert/strict";
import { lstat, mkdtemp, readFile, rename, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deliver, wasMade, whereIs, expandHome, folderName, whyNotUsable } from "./deliver.ts";

let failed = 0;
const checks: { name: string; run: () => void | Promise<void> }[] = [];
const check = (name: string, run: () => void | Promise<void>) => checks.push({ name, run });

check("a Khmer title keeps its own letters", () => {
  // The whole reason this file exists: `slug()` in render.ts keeps only ASCII,
  // so every one of these became "short" and a batch of ten was
  // short_<id>-1 … -10. These are real titles from the library.
  // The "?" goes, because Windows will not take one — a title's own letters
  // are what has to survive, not its punctuation.
  assert.equal(folderName("តើបណ្តាញ (Network) ជាអ្វី?"), "តើបណ្តាញ (Network) ជាអ្វី");
  // The Khmer sign ៖ is not the ASCII colon and is left where it is.
  assert.equal(folderName("ដើមត្នោត៖ ដើមឈើជាតិនៃកម្ពុជា"), "ដើមត្នោត៖ ដើមឈើជាតិនៃកម្ពុជា");
  // And two different titles must not come out as the same folder.
  assert.notEqual(
    folderName("ឈូក៖ រុក្ខជាតិមួយ ប្រើបានគ្រប់ផ្នែក"),
    folderName("ស្លឹកចេក៖ ការវេចខ្ចប់ដើមរបស់ខ្មែរ"),
  );
});

check("a title cannot become a path", () => {
  // A separator in a title would otherwise write outside the folder it was
  // given, or into a subfolder nobody asked for.
  for (const bad of ["a/b", "a\\b", "../../etc", "C:\\x", "a\u0000b"]) {
    const name = folderName(bad);
    assert.ok(!name.includes("/"), `${bad} -> ${name}`);
    assert.ok(!name.includes("\\"), `${bad} -> ${name}`);
    assert.equal(name, path.basename(name), `${bad} -> ${name} is still a path`);
    assert.ok(name !== ".." && name !== ".", `${bad} -> ${name}`);
  }
  // The characters Windows refuses, because these folders get copied to USB
  // sticks and shared drives.
  assert.ok(!/[*?"<>|:]/.test(folderName('why? "this" <that>: a|b*')));
});

check("a name that would be hidden, or dropped, is neither", () => {
  // A leading dot hides the folder on macOS; Windows silently drops a
  // trailing dot or space, which would turn two titles into one folder.
  assert.ok(!folderName(".hidden").startsWith("."));
  assert.ok(!folderName("Trailing...").endsWith("."));
  assert.ok(!folderName("Trailing   ").endsWith(" "));
  // Nothing usable left is still a folder, not an empty name.
  for (const empty of ["", "   ", "...", "///", "\u0000"]) {
    assert.equal(folderName(empty), "Video", `"${empty}" left no name`);
  }
});

check("a long Khmer title is cut by bytes, not by characters", () => {
  // The filesystem limit is 255 bytes and Khmer is three bytes a character,
  // so a title that looks half the length of an English one is already over.
  const long = "ក".repeat(300);
  const name = folderName(long);
  assert.ok(Buffer.byteLength(name) <= 150, `${Buffer.byteLength(name)} bytes`);
  // And never cut mid-character, which would leave an invalid sequence.
  assert.equal(name, Buffer.from(name, "utf8").toString("utf8"));
  assert.ok(name.length > 0 && [...name].every((c) => c === "ក"));
});

check("~ means the home folder", () => {
  assert.equal(expandHome("~"), process.env.HOME);
  assert.equal(expandHome("~/Movies"), path.join(process.env.HOME!, "Movies"));
  // Not a prefix match: a folder that merely starts with a tilde is its own.
  assert.equal(expandHome("/tmp/~x"), "/tmp/~x");
});

check("a destination is judged before the render, not after", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "deliver-"));
  try {
    // There, and a folder: fine.
    assert.equal(await whyNotUsable(home), null);
    // Not there, but its parent is — making it is often the point.
    assert.equal(await whyNotUsable(path.join(home, "Shorts")), null);
    // A typo two levels deep would otherwise be created by a recursive mkdir
    // and the person would go looking in the folder they meant.
    const typo = path.join(home, "Movis", "Shorts");
    assert.match((await whyNotUsable(typo)) ?? "", /There is no folder/);
    // A file is not a folder.
    const file = path.join(home, "note.txt");
    await writeFile(file, "x");
    assert.match((await whyNotUsable(file)) ?? "", /is a file, not a folder/);
    // A relative path has no meaning on the server side.
    assert.match((await whyNotUsable("Movies/Shorts")) ?? "", /not a full path/);
    assert.match((await whyNotUsable("")) ?? "", /No folder given/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

check("three videos are three folders, each with its own video", async () => {
  const from = await mkdtemp(path.join(tmpdir(), "library-"));
  const into = path.join(await mkdtemp(path.join(tmpdir(), "dest-")), "Shorts");
  try {
    const titles = ["ដើមត្នោត៖ ដើមឈើជាតិនៃកម្ពុជា", "ឈូក៖ រុក្ខជាតិមួយ", "Why Khmer names come first"];
    for (const [i] of titles.entries()) {
      await writeFile(path.join(from, `short_x-${i}.mp4`), "video");
      await writeFile(path.join(from, `short_x-${i}.srt`), "subs");
      await writeFile(path.join(from, `short_x-${i}.jpg`), "cover");
    }
    for (const [i, title] of titles.entries()) {
      const folder = await deliver(into, from, {
        title,
        file: `short_x-${i}.mp4`,
        srt: `short_x-${i}.srt`,
        thumb: `short_x-${i}.jpg`,
      });
      assert.ok(folder, `${title} was not delivered`);
      // The file is named after the folder, so the two read the same.
      const inside = (await readdir(folder!)).sort();
      assert.deepEqual(inside, [
        `${folderName(title)}.jpg`,
        `${folderName(title)}.mp4`,
        `${folderName(title)}.srt`,
      ]);
    }
    const made = (await readdir(into)).sort();
    assert.equal(made.length, 3, `got ${made.join(", ")}`);
    assert.deepEqual(made, titles.map(folderName).sort());
  } finally {
    await rm(from, { recursive: true, force: true });
    await rm(path.dirname(into), { recursive: true, force: true });
  }
});

check("the same title twice never overwrites the first", async () => {
  const from = await mkdtemp(path.join(tmpdir(), "library-"));
  const into = await mkdtemp(path.join(tmpdir(), "dest-"));
  try {
    await writeFile(path.join(from, "a.mp4"), "first");
    await writeFile(path.join(from, "b.mp4"), "second");
    const one = await deliver(into, from, { title: "Same title", file: "a.mp4" });
    const two = await deliver(into, from, { title: "Same title", file: "b.mp4" });
    assert.notEqual(one, two, "the second video landed on the first");
    assert.equal(path.basename(two!), "Same title (2)");
    assert.deepEqual((await readdir(into)).sort(), ["Same title", "Same title (2)"]);
  } finally {
    await rm(from, { recursive: true, force: true });
    await rm(into, { recursive: true, force: true });
  }
});

check("the video is moved, not copied, and the library still plays it", async () => {
  const from = await mkdtemp(path.join(tmpdir(), "library-"));
  const into = await mkdtemp(path.join(tmpdir(), "dest-"));
  try {
    const at = path.join(from, "a.mp4");
    await writeFile(at, "video");
    const folder = (await deliver(into, from, { title: "ព្រិល", file: "a.mp4" }))!;
    const to = path.join(folder, "ព្រិល.mp4");
    assert.ok((await lstat(at)).isSymbolicLink(), "the library kept a second copy");
    assert.ok((await lstat(to)).isFile());
    assert.equal(await readFile(at, "utf8"), "video");
    assert.equal(path.basename(await whereIs(at)), "ព្រិល.mp4");
    // Moved on by the person: gone from here, but never "not made yet".
    await rename(to, path.join(into, "elsewhere.mp4"));
    assert.ok(wasMade(at));
    assert.ok(!wasMade(path.join(from, "never.mp4")));
    // Thrown away in the app, the person's own is left alone.
    await rm(at);
    assert.equal(await readFile(path.join(into, "elsewhere.mp4"), "utf8"), "video");
  } finally {
    await rm(from, { recursive: true, force: true });
    await rm(into, { recursive: true, force: true });
  }
});

check("a delivery that cannot happen says so and never throws", async () => {
  const from = await mkdtemp(path.join(tmpdir(), "library-"));
  try {
    await writeFile(path.join(from, "a.mp4"), "video");
    const said: string[] = [];
    const log = (line: string) => said.push(line);
    // A render is twenty minutes; the copy does not get to lose it.
    const nowhere = await deliver("/no/such/place/at/all", from, { title: "T", file: "a.mp4" }, log);
    assert.equal(nowhere, undefined);
    assert.match(said.join("\n"), /Not saved to your folder/);
    assert.ok((await lstat(path.join(from, "a.mp4"))).isFile(), "the only copy left the library");

    // The destination is fine but the finished files are not there.
    const into = await mkdtemp(path.join(tmpdir(), "dest-"));
    said.length = 0;
    const missing = await deliver(into, from, { title: "T", file: "gone.mp4" }, log);
    assert.equal(missing, undefined);
    assert.match(said.join("\n"), /were not where they should be/);
    // And no empty folder with a video's name on it, which would read exactly
    // like a delivery that worked.
    assert.deepEqual(await readdir(into), [], "an empty folder was left behind");
    await rm(into, { recursive: true, force: true });
  } finally {
    await rm(from, { recursive: true, force: true });
  }
});

for (const { name, run } of checks) {
  try {
    await run();
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${(e as Error).message.split("\n")[0]}`);
  }
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
