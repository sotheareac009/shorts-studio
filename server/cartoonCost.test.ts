/**
 * Where a film's tokens went. Run it with:  tsx server/cartoonCost.test.ts
 *
 * What matters is that the steps add up to the total: a breakdown that does
 * not is worse than none.
 */
import assert from "node:assert/strict";
import { framesSaid, framesSoFar, spentSoFar, stepOf, tally, withSteps } from "./cartoonCost.ts";
import { create } from "./jobs.ts";
import { jobLog, saidCost } from "./llm.ts";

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

const said = (id: string, usage: [number, number, number], name?: string, input: object = {}) =>
  JSON.stringify({
    type: "assistant",
    message: {
      id,
      usage: { input_tokens: usage[0], cache_read_input_tokens: usage[1], output_tokens: usage[2] },
      content: [name ? { type: "tool_use", name, input } : { type: "text", text: "waiting" }],
    },
  });

console.log("which step a call belongs to");
const bash = (what: string) => stepOf({ name: "Bash", what });
check("each kind of work has its own", () => {
  assert.equal(stepOf({ name: "Write", what: "/w/work/PLAN.md" }), "plan");
  assert.equal(stepOf({ name: "Write", what: "/w/web/world.ts" }), "build");
  assert.equal(stepOf({ name: "Write", what: "/w/audio/audio.py" }), "sound");
  assert.equal(bash("node tools/render.mjs stills/a 20,60"), "check");
  assert.equal(stepOf({ name: "Read", what: "/w/stills/sheet_a.jpg" }), "check");
  assert.equal(bash("node tools/render.mjs frames 0-706 > work/render.log"), "frames");
  assert.equal(stepOf({ name: "Monitor", what: "tail -f work/render.log" }), "frames");
  assert.equal(bash('ls frames | wc -l && bash tools/finish.sh "title"'), "finish");
});
check("reading a file says nothing by itself", () => {
  assert.equal(bash("cat web/story.ts"), undefined);
  assert.equal(stepOf({ name: "Read", what: "/w/web/world.ts" }), undefined);
});
check("a fix that also takes stills is the fix", () => {
  assert.equal(bash("sed -i '' 's/a/b/' web/world.ts && node tools/render.mjs stills/b 1"), "build");
});

console.log("adding it up");
const film = [
  said("a", [10, 100, 5], "Read", { file_path: "/w/BRIEF.md" }),
  said("b", [10, 200, 50], "Write", { file_path: "/w/web/cast.ts" }),
  said("b", [10, 200, 50], "Bash", { command: "ls" }),
  said("c", [1, 300, 2], "Bash", { command: "node tools/render.mjs frames 0-9" }),
  said("d", [1, 300, 2]),
  '{"type":"assistant","mess',
].join("\n");
check("a reply in several blocks is counted once, and waiting stays with its step", () => {
  const got = tally([film])!;
  assert.deepEqual(got.steps, [
    { key: "plan", inTokens: 110, outTokens: 5, turns: 1 },
    { key: "build", inTokens: 210, outTokens: 50, turns: 1 },
    { key: "frames", inTokens: 602, outTokens: 4, turns: 2 },
  ]);
  assert.equal(got.inTokens, 922);
  assert.equal(got.reread, 900);
});
check("looking at an earlier film before starting is planning", () => {
  const got = tally([
    [
      said("a", [1, 0, 1], "Read", { file_path: "/w/out/qa_sheet.jpg" }),
      said("b", [1, 0, 1], "Bash", { command: "cat audio/audio.py" }),
      said("c", [1, 0, 1], "Write", { file_path: "/w/web/cast.ts" }),
      said("d", [1, 0, 1], "Bash", { command: "tail -2 work/render.log; cat audio/audio.py" }),
      said("e", [1, 0, 1], "Read", { file_path: "/w/out/qa_sheet.jpg" }),
    ].join("\n"),
  ])!;
  assert.deepEqual(got.steps.map((s) => [s.key, s.turns]), [["plan", 2], ["build", 1], ["sound", 1], ["finish", 1]]);
});
check("the same reply in two files is one reply", () => {
  assert.equal(tally([film, film])!.inTokens, 922);
});
check("an explainer's page, stills and render", () => {
  assert.equal(stepOf({ name: "Write", what: "/w/a1.html" }), "build");
  assert.equal(bash("node render.mjs a1.html --stills 1,2"), "check");
  assert.equal(bash("node render.mjs a1.html a1.mp4 30 1 8"), "frames");
});
for (const bad of ["", "data/work/cartoon", "data/work/cartoon/..", "../data/work/cartoon/a", "data/work/cartoon/a/../../b", "/etc", "data/work/other/a"]) {
  const got = await spentSoFar(bad);
  assert.equal(await framesSoFar(bad), 0);
  check(`"${bad}" is not a film's folder`, () => assert.equal(got, null));
}
check("frames are said only while some are still to draw", () => {
  assert.equal(framesSaid(182, 2433), "rendering frames: 182 of 2433 done, 2251 left");
  assert.equal(framesSaid(0, 2433), undefined);
  assert.equal(framesSaid(2433, 2433), undefined);
});
const job = create("t", async () => jobLog.getStore()?.(saidCost({ input_tokens: 5, cache_read_input_tokens: 10, output_tokens: 7 })!));
while (job.status !== "done" && job.status !== "error") await new Promise((r) => setTimeout(r, 5));
check("a question asked in a job says its cost in that job's log", () => {
  assert.match(job.lines[0], /^\[\d\d:\d\d:\d\d\]   Claude took 15 tokens in, 7 out$/);
  assert.equal(saidCost(undefined), null);
});
check("nothing to read is no breakdown", () => assert.equal(tally([""]), null));
check("a total that recorded too little is put right, keeping the measured share", () => {
  const got = withSteps({ inTokens: 301, outTokens: 2, turns: 1, percent: 23 }, tally([film])!);
  assert.equal(got.inTokens, 922);
  assert.equal(got.percent, 23);
  assert.equal(got.steps!.length, 3);
});
check("tokens with no conversation left are named, and it still adds up", () => {
  const got = withSteps({ inTokens: 2000, outTokens: 100, turns: 9 }, tally([film])!);
  assert.equal(got.steps!.at(-1)!.key, "other");
  assert.equal(got.steps!.reduce((n, s) => n + s.inTokens + s.outTokens, 0), 2100);
});

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
