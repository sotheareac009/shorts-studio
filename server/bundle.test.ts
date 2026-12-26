/** Putting a page together, and saying plainly why it cannot be. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bundle, BundleError } from "./bundle.ts";
import { drawLook3d, PU_MAO_3D } from "./look3d.ts";

const dir = await mkdtemp(path.join(tmpdir(), "bundle test ខ្មែរ-"));
try {
  const page = path.join(dir, "page.ts"), out = path.join(dir, "out.js");
  await writeFile(page, `import { Vector3 } from "three";\nconst n: number = new Vector3(1, 2, 3).length();\nconsole.log(n);`);
  await bundle(page, out);
  assert.match(await readFile(out, "utf8"), /^(?:"use strict";\s*)?\(\(\) => \{/, "a plain script");
  await bundle(page, out, { esm: true });
  assert.ok((await readFile(out, "utf8")).includes("Vector3"));
  await writeFile(page, `const x = ;`);
  await assert.rejects(bundle(page, out), (e: Error) => e instanceof BundleError && /page\.ts:1: Unexpected/.test(e.message));
  await assert.rejects(bundle(page, out, { kit: dir }), (e: Error) => !(e instanceof BundleError) && /Settings, Video engine/.test(e.message));
  // Whole, with nothing on PATH: no program is looked for by name.
  process.env.PATH = "";
  assert.ok((await drawLook3d(PU_MAO_3D)).startsWith("data:image/png;base64,"));
  console.log("  ok   a page is put together without starting anything by name");
} finally {
  await rm(dir, { recursive: true, force: true });
}
