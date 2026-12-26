/**
 * esbuild, asked for by name instead of started as a program.
 *
 * What npm puts in node_modules/.bin is a program on a Mac and a shell script
 * on Windows, which cannot start it: "spawn …\.bin\esbuild ENOENT". The
 * package's own interface finds the right program on either.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { CARTOON_KIT } from "./config.ts";

interface Esbuild {
  build(options: Record<string, unknown>): Promise<unknown>;
}

/** The page itself is wrong: the message is esbuild's own. Anything else that goes wrong is this computer. */
export class BundleError extends Error {}

/** One page put together into one file. `esm` is how a film's page is built; a portrait is a plain script. */
export async function bundle(entry: string, outfile: string, { esm = false, kit = CARTOON_KIT } = {}): Promise<void> {
  const packages = path.join(kit, "node_modules");
  if (!["esbuild", "three"].every((name) => existsSync(path.join(packages, name))))
    throw new Error("Something the cartoons need is not installed. In Throughline, open Settings, Video engine, and press Update: it installs what is missing.");
  const { build } = createRequire(path.join(kit, "package.json"))("esbuild") as Esbuild;
  try {
    await build({
      entryPoints: [entry], outfile, bundle: true, logLevel: "silent", nodePaths: [packages],
      ...(esm && { format: "esm", target: "chrome120" }),
    });
  } catch (e) {
    const { errors } = e as { errors?: { text: string; location?: { file: string; line: number } | null }[] };
    if (!errors?.length) throw e;
    throw new BundleError(errors.map(({ text, location }) => (location ? `${path.basename(location.file)}:${location.line}: ${text}` : text)).join("\n"));
  }
}
