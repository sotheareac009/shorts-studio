/** Cutting a library into pages. Run it with:  tsx server/paging.test.ts */
import assert from "node:assert/strict";
import { batchesIn, pageOf, sameList, sameShort } from "./paging.ts";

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
const all = Array.from({ length: 23 }, (_, i) => i);

check("nobody asking for a page gets none", () => {
  assert.equal(pageOf(all, {}), null);
  assert.equal(pageOf(all, undefined), null);
});
check("pages cover everything once", () => {
  const got = [0, 1, 2].flatMap((page) => pageOf(all, { page: String(page), size: "10" })!.items);
  assert.deepEqual(got, all);
});
check("past the end is the last page", () => {
  const got = pageOf(all, { page: "9", size: "10" })!;
  assert.deepEqual([got.page, got.pages, got.total, got.items.length], [2, 3, 23, 3]);
});
check("an empty library is one empty page", () => {
  assert.deepEqual(pageOf([], { page: "0" }), { items: [], page: 0, pages: 1, total: 0 });
});
check("nonsense does not break it", () => {
  assert.equal(pageOf(all, { page: "x", size: "0" })!.items.length, 10);
  assert.equal(pageOf(all, { page: "-3", size: "1e9" })!.page, 0);
});
check("a short's languages are found, a batch's ideas are not", () => {
  const v = (id: string, language?: string, set?: string) => ({ id, language, set });
  const lib = [v("a-1", "Khmer", "s"), v("z", "English", "s"), v("j-1", "Khmer"), v("j-2", "English"), v("b-1", "Khmer"), v("b-2", "Khmer")];
  assert.deepEqual(sameShort(lib[0], lib).map((x) => x.id), ["a-1", "z"]);
  assert.deepEqual(sameShort(lib[2], lib).map((x) => x.id), ["j-1", "j-2"]);
  assert.deepEqual(sameShort(lib[4], lib).map((x) => x.id), ["b-1"]);
});
check("a list's films are found by any one of them", () => {
  const lib = ["0123456789abcdef-1", "0123456789abcdef-2", "fedcba9876543210"].map((id) => ({ id }));
  assert.equal(sameList(lib[1].id, lib).length, 2);
  assert.equal(sameList(lib[2].id, lib).length, 1);
});
check("the library is put back into its batches", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((x) => x.repeat(16));
  const v = (id: string, created: number, language?: string, set?: string) => ({ id, created, language, set });
  const lib = [
    v(`${a}-10`, 9), v(`${a}-2`, 5), v(`${a}-1`, 4), // one language, from before it was written down
    v(`${b}-2-1`, 22, "Khmer", `${b}-2`), v(`${b}-1-2`, 21, "English", `${b}-1`), v(`${b}-1-1`, 20, "Khmer", `${b}-1`),
    v(`${c}-1`, 30, "Khmer", c), v(`${c}-2`, 31, "English", c), // one short in two languages
    v(`${d}-1`, 32, "Khmer"), v(`${d}-2`, 33, "English"), // the same, before `set`
    v("e".repeat(16), 40, "Khmer"),
  ];
  assert.deepEqual(batchesIn(lib).map((one) => [one.id, one.created, one.videos.map((x) => x.id.slice(17))]), [
    [b, 22, ["1-1", "1-2", "2-1"]],
    [a, 9, ["1", "2", "10"]],
  ]);
  assert.deepEqual(batchesIn([]), []);
});

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
