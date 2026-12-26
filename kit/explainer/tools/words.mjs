#!/usr/bin/env node
// Every word the picture shows, as JSON: titles, tags, labels and what is painted on things.  node tools/words.mjs <project>
import { readFile } from "node:fs/promises";
import { join, resolve, extname } from "node:path";
import { createRequire } from "node:module";
const dir = resolve(process.argv[2] ?? "."), web = join(dir, "web");
const { chromium } = createRequire(join(dir, "package.json"))("playwright");
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage();
  const TYPES = { ".html": "text/html", ".js": "text/javascript", ".ttf": "font/ttf" };
  await page.route("http://film.local/**", async (r) => {
    const name = new URL(r.request().url()).pathname.slice(1) || "index.html", file = resolve(web, name);
    try { if (!file.startsWith(web)) throw 0; await r.fulfill({ body: await readFile(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" }); } catch { await r.fulfill({ status: 404 }); }
  });
  await page.goto("http://film.local/index.html?scale=0.1");
  await page.waitForFunction("window.ready !== undefined", null, { timeout: 60_000 });
  await page.evaluate("window.ready");
  console.log(JSON.stringify(await page.evaluate("window.WORDS()")));
} finally { await browser.close(); }
