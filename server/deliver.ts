/**
 * A folder per video, named after the video, wherever the person wants it.
 *
 * The library is flat and named for the machine: `slug()` keeps only ASCII, so
 * every Khmer title collapses to the same word and a batch of three arrives as
 * `short_01512cb9-1.mp4`, `-2` and `-3`. That is fine for a folder the app
 * reads back by its `.json` files and useless for a person with three videos
 * to post, who has to open each one to find out which is which.
 *
 * So this is the other half: the app keeps its own copy, named its own way, as
 * the library and the preview and a re-render all depend on it — and a video
 * is delivered to a folder of the person's choosing, one folder per video, with
 * the video's own title on it.
 *
 * The video itself is moved there, not copied: twice over they fill a laptop.
 * What stays in the library is a link to it under the old name, so everything
 * that plays, posts or re-speaks a film finds it as before. The subtitles and
 * the pictures are small and are copied. With no folder chosen nothing moves.
 *
 * Two rules it exists to keep:
 *
 * * **A delivery can never fail a render.** Twenty minutes of work must not be
 *   lost to a destination that has been unplugged or renamed, so everything
 *   below reports and returns rather than throwing. The route checks the
 *   destination up front, where a mistake costs nothing.
 * * **It never writes over a video that is already there.** A second video of
 *   the same name gets `(2)`, because the folder it would otherwise replace is
 *   something the person made and may already have posted.
 */

import { copyFile, lstat, mkdir, realpath, rename, rm, stat, symlink } from "node:fs/promises";
import { existsSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/**
 * Characters a folder name cannot hold.
 *
 * The separators and the control range are the real constraints; `* ? " < > |`
 * and `:` are Windows' and are kept out too, because these folders are
 * exactly the ones a person copies to a USB stick or a shared drive, and a
 * name that cannot be written there is a name that fails at the worst moment.
 */
const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

/**
 * As much of a name as a filesystem will take, counted in bytes.
 *
 * The limit on macOS and Linux is 255 *bytes*, not characters, and Khmer is
 * three bytes a character — so a 90-character Khmer title is already over it
 * while looking half the length of an English one. 150 leaves room for the
 * ` (2)` a repeat gets and for the longest name inside the folder.
 */
const MOST_BYTES = 150;

function cap(name: string): string {
  if (Buffer.byteLength(name) <= MOST_BYTES) return name;
  // Cut by character and measure in bytes, so a multi-byte character is never
  // split in half — which would leave an invalid sequence in a filename.
  let out = name;
  while (out.length > 0 && Buffer.byteLength(out) > MOST_BYTES) out = out.slice(0, -1);
  return out.trimEnd();
}

/**
 * A title as a folder name: the title itself, less what a path cannot hold.
 *
 * Deliberately *not* `slug()`. A slug is for a filename the app generates and
 * reads back; this name is for a person to recognise, and for a Khmer title a
 * slug throws the whole thing away. Khmer, Thai, accents and spaces are all
 * fine in a folder name — only the characters above are not.
 */
export function folderName(title: string): string {
  const clean = cap(
    String(title ?? "")
      .replace(ILLEGAL, " ")
      .replace(/\s+/g, " ")
      .trim()
      // A leading dot hides the folder on macOS and Linux; a trailing dot or
      // space is silently dropped by Windows, which turns two names into one.
      .replace(/^[.\s]+/, "")
      .replace(/[.\s]+$/, ""),
  );
  return clean || "Video";
}

/** `~/Movies/Shorts` as the absolute path it means. */
export function expandHome(dir: string): string {
  const trimmed = String(dir ?? "").trim();
  if (trimmed === "~") return homedir();
  if (trimmed.startsWith("~/")) return path.join(homedir(), trimmed.slice(2));
  return trimmed;
}

/**
 * Why a destination cannot be used, in a sentence, or null if it can.
 *
 * Checked before a render starts rather than after it finishes. The parent has
 * to exist: a recursive `mkdir` would happily create `~/Movis/Shorts` from a
 * typo and the person would go looking in `~/Movies` for a video that is not
 * there, while the destination itself may be absent because making it is the
 * point.
 */
export async function whyNotUsable(dir: string): Promise<string | null> {
  const full = expandHome(dir);
  if (!full) return "No folder given.";
  if (!path.isAbsolute(full)) {
    return `"${dir}" is not a full path — it needs to start at / or ~.`;
  }
  const here = await stat(full).catch(() => null);
  if (here) return here.isDirectory() ? null : `${full} is a file, not a folder.`;
  // Not there yet, which is fine — making it is often the point — as long as
  // it would be made somewhere real.
  const parent = path.dirname(full);
  const above = await stat(parent).catch(() => null);
  if (!above) return `There is no folder ${parent}, so ${full} cannot be made.`;
  if (!above.isDirectory()) return `${parent} is a file, not a folder.`;
  return null;
}

/** The first name in `into` that is not taken: "Title", then "Title (2)". */
function freeFolder(into: string, name: string): string {
  for (let n = 1; n <= 99; n++) {
    const full = path.join(into, n === 1 ? name : `${name} (${n})`);
    if (!existsSync(full)) return full;
  }
  // Ninety-nine of the same title is not a case worth a clever answer, but it
  // is still not a case worth overwriting one of them.
  return path.join(into, `${name} (${Date.now()})`);
}

/**
 * Whether a video was made, wherever it is now.
 *
 * Not `existsSync`, which says no once the person has moved or renamed the
 * video in their own folder. That must never read as "not made yet": it would
 * be drawn all over again.
 */
export const wasMade = (file: string): boolean => !!lstatSync(file, { throwIfNoEntry: false });

/** Where a library file really is, for showing it or handing it to another program. */
export const whereIs = (file: string): Promise<string> => realpath(file).catch(() => file);

/** Move a video out of the library and leave a link to it there. */
async function moveOut(at: string, to: string): Promise<void> {
  // One that was moved out before is somebody's own copy, and stays where it is.
  if ((await lstat(at)).isSymbolicLink()) return copyFile(at, to);
  try {
    await rename(at, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    // Another disk. The one here goes only when the one there is whole.
    await copyFile(at, to);
    if ((await stat(at)).size !== (await stat(to)).size) {
      await rm(to, { force: true });
      throw new Error("the video did not copy across whole, so it is still in the library");
    }
    await rm(at);
  }
  // Where a link is not allowed (Windows, without the right to), the library keeps a file as it used to.
  await symlink(to, at).catch(() => copyFile(to, at));
}

export interface Delivery {
  /** The title, the file, and the pieces that sit beside it in the library. */
  title: string;
  file: string;
  srt?: string;
  thumb?: string;
}

/**
 * Put one finished video in a folder of its own under `into`.
 *
 * Returns the folder it wrote, or undefined if it could not — in which case it
 * has already said why in the log. The caller carries on either way: see the
 * note at the top of this file.
 */
export async function deliver(
  into: string,
  from: string,
  video: Delivery,
  log: (line: string) => void = () => {},
): Promise<string | undefined> {
  try {
    const dest = expandHome(into);
    const why = await whyNotUsable(dest);
    if (why) {
      log(`Not saved to your folder: ${why}`);
      return undefined;
    }
    // What there is to copy, before anything is created. Finding out
    // afterwards would leave an empty folder with a video's name on it, which
    // reads exactly like a delivery that worked.
    const pieces = ([
      [video.file, ".mp4"],
      [video.srt, ".srt"],
      [video.thumb, ".jpg"],
    ] as const)
      .filter(([source]) => source && existsSync(path.join(from, source)))
      .map(([source, extension]) => [path.join(from, source as string), extension] as const);
    if (!pieces.length) {
      log(`Not saved to your folder: the finished files were not where they should be.`);
      return undefined;
    }

    await mkdir(dest, { recursive: true });
    const folder = freeFolder(dest, folderName(video.title));
    await mkdir(folder, { recursive: true });

    // Everything is renamed to the folder's own name, so the file reads the
    // same as the folder it is in and a person can tell two videos apart
    // without opening either.
    const made: string[] = [];
    for (const [at, extension] of pieces) {
      const to = path.join(folder, `${path.basename(folder)}${extension}`);
      await (extension === ".mp4" ? moveOut(at, to) : copyFile(at, to));
      made.push(extension.slice(1));
    }
    log(`Saved to ${folder} (${made.join(", ")})`);
    return folder;
  } catch (e) {
    // A render is twenty minutes and a copy is a second; the copy does not get
    // to lose the render.
    log(`Not saved to your folder: ${(e as Error).message}`);
    return undefined;
  }
}
