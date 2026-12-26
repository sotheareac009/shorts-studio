/**
 * Everything the engine needs on this computer, put in place without being asked.
 *
 * Runs before `npm run dev` and from the Install button in Throughline's
 * Settings, so nobody has to know which folder wants which command. With nothing to do it
 * takes a second. Only what comes with Node is used: it runs before anything
 * has been installed.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NEEDED = { ".": "tsx", "kit/cartoon": "esbuild" };

/** What a folder asks for, and on which kind of computer: installed for a Mac is not installed for Windows. */
const asked = (folder) => {
  const sum = createHash("sha256").update(`${process.platform} ${process.arch}`);
  for (const name of ["package.json", "package-lock.json"]) sum.update(readFileSync(path.join(folder, name)));
  return sum.digest("hex");
};
const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");

function run(what, command, args, cwd, shell = false) {
  console.log(`\n${what}`);
  const { status, error } = spawnSync(command, args, { cwd, stdio: "inherit", shell });
  if (status !== 0) throw new Error(`That did not work${error ? ` (${error.message})` : ""}. Check the internet connection, then start it again.`);
}

export function prepare(root = ROOT) {
  if (Number(process.versions.node.split(".")[0]) < 20) throw new Error(`Node ${process.versions.node} is too old. Install the newest one from https://nodejs.org, then start this again.`);
  for (const [where, one] of Object.entries(NEEDED)) {
    const folder = path.join(root, where), packages = path.join(folder, "node_modules"), done = path.join(packages, ".prepared");
    if (existsSync(path.join(packages, one)) && read(done) === asked(folder)) continue;
    // Through the shell: on Windows npm is a script and not a program.
    run(`Installing what ${where === "." ? "the engine needs" : "the cartoons need"}. The first time takes a few minutes.`, "npm install --no-audit --no-fund", [], folder, true);
    // The browser the pictures are drawn in. Nothing is downloaded when it is there already.
    run("Checking the drawing browser.", process.execPath, [path.join(packages, "playwright", "cli.js"), "install", "chromium"], folder);
    writeFileSync(done, asked(folder));
  }
  const env = path.join(root, ".env");
  if (!existsSync(env) && existsSync(`${env}.example`)) copyFileSync(`${env}.example`, env);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    prepare();
  } catch (e) {
    console.error(`\n${e.message}\n`);
    process.exit(1);
  }
}
