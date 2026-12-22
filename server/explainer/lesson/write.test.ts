/**
 * The shape a lesson comes back in.
 *
 * The model is told what the five boards are for, not what their fields are
 * called, and it has only been *shown* two of the five. So the schema is the
 * place that has to be forgiving about the ways a board can reasonably be
 * written down — and unforgiving about everything the page cannot draw.
 *
 * This file exists because it was not. "What is a network?" came back with
 * four perfectly good flow boards whose boxes were written as plain strings,
 * and the whole three-minute lesson was thrown away on fourteen validation
 * errors before a single frame was rendered.
 */

import assert from "node:assert/strict";
import { Board } from "./write.ts";

let failed = 0;
function check(what: string, run: () => void) {
  try {
    run();
    console.log(`  ok   ${what}`);
  } catch (e) {
    failed += 1;
    console.log(`  FAIL ${what}`);
    console.log(`       ${e instanceof Error ? e.message : String(e)}`);
  }
}

console.log("\nthe lesson's boards\n");

check("a flow whose boxes are plain strings is read, not rejected", () => {
  const parsed = Board.safeParse({
    kind: "flow",
    nodes: ["Device", "Router", "ISP", "Website"],
  });
  assert.ok(parsed.success, parsed.success ? "" : parsed.error.issues.map((i) => i.message).join("; "));
  assert.deepEqual(parsed.data, {
    kind: "flow",
    nodes: [{ name: "Device" }, { name: "Router" }, { name: "ISP" }, { name: "Website" }],
  });
});

check("a flow written out in full still carries its notes", () => {
  const parsed = Board.safeParse({
    kind: "flow",
    nodes: [{ name: "Browser", note: "asks" }, { name: "DNS" }],
  });
  assert.ok(parsed.success);
  assert.equal(parsed.data.kind === "flow" ? parsed.data.nodes[0].note : undefined, "asks");
  assert.equal(parsed.data.kind === "flow" ? parsed.data.nodes[1].note : "set", undefined);
});

check("the two ways of writing a box can be mixed in one flow", () => {
  const parsed = Board.safeParse({
    kind: "flow",
    nodes: ["Browser", { name: "DNS", note: "answers" }],
  });
  assert.ok(parsed.success);
  assert.deepEqual(parsed.data, {
    kind: "flow",
    nodes: [{ name: "Browser" }, { name: "DNS", note: "answers" }],
  });
});

check("a box the page cannot draw is still refused", () => {
  // Forgiving about the shape is not forgiving about the size: a name that
  // overflows its box is a broken frame, and a flow of one is not a flow.
  assert.equal(Board.safeParse({ kind: "flow", nodes: ["x".repeat(23)] }).success, false, "an over-long name passed");
  assert.equal(Board.safeParse({ kind: "flow", nodes: ["Only one"] }).success, false, "a flow of one passed");
  assert.equal(Board.safeParse({ kind: "flow", nodes: ["a", "b", "c", "d", "e"] }).success, false, "five boxes passed");
  assert.equal(Board.safeParse({ kind: "flow", nodes: [""] }).success, false, "an empty name passed");
  assert.equal(Board.safeParse({ kind: "flow", nodes: [42] }).success, false, "a number passed as a box");
});

check("the other four boards are untouched by the leniency", () => {
  assert.equal(Board.safeParse({ kind: "points", points: ["One line"] }).success, true);
  assert.equal(Board.safeParse({ kind: "tiles", tiles: ["192", "168"] }).success, true);
  assert.equal(
    Board.safeParse({ kind: "rows", head: ["Port", "Service"], rows: [["80", "HTTP"], ["443", "HTTPS"]] }).success,
    true,
  );
  assert.equal(
    Board.safeParse({
      kind: "compare",
      left: { name: "Private", items: ["Inside"] },
      right: { name: "Public", items: ["Outside"] },
    }).success,
    true,
  );
  // A string where an object is genuinely needed is still an error.
  assert.equal(Board.safeParse({ kind: "compare", left: "Private", right: "Public" }).success, false);
});

check("a table heading written as one line is read as two columns", () => {
  // The second shape the model guessed, and the second lesson thrown away:
  // steps.0.example.board.head: Expected array, received string.
  for (const head of ["Port | Service", "Port|Service", "Port / Service", "Port, Service", "Port vs Service"]) {
    const parsed = Board.safeParse({ kind: "rows", head, rows: [["80", "HTTP"], ["443", "HTTPS"]] });
    assert.ok(parsed.success, `"${head}" was refused`);
    assert.deepEqual(parsed.data.kind === "rows" ? parsed.data.head : null, ["Port", "Service"]);
  }
  // And the rows themselves, the same way.
  const parsed = Board.safeParse({ kind: "rows", head: ["Code", "Meaning"], rows: ["404 | Not found", "500 | Server error"] });
  assert.ok(parsed.success);
  assert.deepEqual(parsed.data.kind === "rows" ? parsed.data.rows[0] : null, ["404", "Not found"]);
});

check("a heading that is one heading is not cut in half", () => {
  // The guess that must not be made. "Ports and what they are for" contains
  // the word "and"; cutting there would invent a column the lesson never had,
  // so it fails honestly instead.
  for (const head of ["Ports and what they are for", "Service", "A | B | C", "Port |", "| Service"]) {
    assert.equal(
      Board.safeParse({ kind: "rows", head, rows: [["80", "HTTP"], ["443", "HTTPS"]] }).success,
      false,
      `"${head}" was cut into two columns`,
    );
  }
  // A pair written as a pair is still untouched, dividers and all.
  const parsed = Board.safeParse({
    kind: "rows",
    head: ["Port", "Service"],
    rows: [["80", "HTTP, plain"], ["443", "HTTPS"]],
  });
  assert.ok(parsed.success, "a real pair was mangled");
  assert.deepEqual(parsed.data.kind === "rows" ? parsed.data.rows[0] : null, ["80", "HTTP, plain"]);
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
