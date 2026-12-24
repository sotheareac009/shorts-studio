/** Which Claude calls made which short. Run it with:  tsx server/shortCost.test.ts */
import assert from "node:assert/strict";
import { callsFor, readCall, spentOn, type Call } from "./shortCost.ts";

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

const chat = (prompt: string, answer: string, at: number, out = 10): Call =>
  readCall(
    [
      JSON.stringify({ type: "user", message: { content: prompt } }),
      JSON.stringify({
        type: "assistant",
        message: {
          id: `m${at}`,
          usage: { input_tokens: 5, cache_read_input_tokens: 100, output_tokens: out },
          content: [{ type: "text", text: answer }],
        },
      }),
    ].join("\n"),
    at,
  )!;
const ASK = "Write the script for a 45-second vertical faceless short.\nIdea: x";
const lines = ["The sea is old.", "It was here first.", "Nobody owns it.", "Follow for more."];
const video = { lines, created: 100 };

check("anything that is not about a short is left out", () => {
  assert.equal(chat("say OK", "OK", 1), null);
});
check("the call that wrote it is found, tidied punctuation and all", () => {
  const wrote = chat(ASK, "The sea is old! It was here first? Nobody owns it - Follow for more", 1);
  assert.deepEqual(callsFor(video, [wrote]), [wrote]);
});
check("one shared line is not a match", () => {
  assert.equal(callsFor(video, [chat(ASK, "Something else. Follow for more.", 1)]).length, 0);
});
check("a draft that was not used is not charged", () => {
  const used = chat(ASK, lines.join(" "), 2);
  const draft = chat(ASK, lines.slice(0, 3).join(" "), 1);
  assert.deepEqual(callsFor(video, [draft, used]), [used]);
});
check("nothing asked after the video was made can have made it", () => {
  assert.equal(callsFor(video, [chat(ASK, lines.join(" "), 101)]).length, 0);
});
check("a script in parts brings every part and its outline", () => {
  const part = (n: number, answer: string, at: number) =>
    chat(`Write part ${n} of 3 of a English video script.\nThe whole video: Old Sea — x`, answer, at);
  const calls = [
    chat("Plan a 180-second vertical video — about 3 minutes.", '{"title":"Old Sea"}', 1),
    chat("Plan a 180-second vertical video — about 3 minutes.", '{"title":"New Sky"}', 2),
    part(1, "The sea is old. It was here first.", 3),
    part(2, "Edited out since.", 4),
    part(3, "Nobody owns it. Follow for more.", 5),
  ];
  const got = spentOn(callsFor(video, calls))!;
  assert.deepEqual(got.steps!.map((s) => [s.key, s.turns]), [["outline", 1], ["script", 3]]);
  assert.equal(got.inTokens, 4 * 105);
  assert.equal(got.reread, 400);
});
check("an answer that was turned down is charged too", () => {
  const first = chat(ASK, "not json", 1);
  const again = chat(`${ASK}\n\nYour previous answer was rejected: no`, lines.join(" "), 2);
  assert.equal(callsFor(video, [first, again]).length, 2);
});

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
