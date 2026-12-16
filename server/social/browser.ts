/**
 * The browser these posts are made in.
 *
 * Not a hidden one. The window is on screen the whole time, because this is
 * the person's own account being posted to and they should be able to watch
 * it, stop it, and — the point of the whole design — switch to the page or
 * account they want before anything goes out.
 *
 * One profile folder per platform, kept between runs, so signing in happens
 * once rather than every time. Nothing about those folders is this app's
 * business: they are Chrome's own, they hold the session cookies, and they
 * are never read here, only handed back to Chrome.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { ACCOUNT_DIR, WORK_DIR } from "../config.ts";
import type { Platform } from "./plan.ts";

/**
 * Where each platform's signed-in profile lives.
 *
 * Under `data/accounts`, not `data/work`: see ACCOUNT_DIR. Signing in is
 * meant to happen once, and a session kept in a scratch folder is a session
 * somebody loses to a tidy-up.
 */
export const profileDir = (platform: Platform) => path.join(ACCOUNT_DIR, platform);

/** Where the first version of this kept them, so an early sign-in survives. */
const oldProfileDir = (platform: Platform) => path.join(WORK_DIR, "social", platform);

/**
 * Which browser a profile was made with, kept beside it.
 *
 * A profile made in the real Chrome and later opened in Playwright's own
 * Chromium is a different browser as far as Facebook and TikTok are
 * concerned, and the usual answer to that is being signed out. So the choice
 * is made once, written down, and kept — and if that browser has since gone,
 * this says so rather than quietly signing somebody out.
 */
const browserNote = (platform: Platform) => path.join(profileDir(platform), "..", `${platform}.browser`);

/**
 * The cookie that only exists once somebody has really signed in.
 *
 * A profile folder is made the first time the window opens, so its existence
 * says nothing — the panel would have claimed "signed in" for a browser
 * sitting on a login page. The session cookie is the thing that is actually
 * true, and reading it costs nothing.
 */
const SESSION_COOKIE: Record<Platform, { name: string; host: string }> = {
  facebook: { name: "c_user", host: "facebook.com" },
  tiktok: { name: "sessionid", host: "tiktok.com" },
};

/** Where the last known answer is kept, for when the window is shut. */
const markerFile = (platform: Platform) => path.join(ACCOUNT_DIR, `${platform}.signed-in`);

/**
 * Whether this platform is signed in.
 *
 * Read from the live browser when one is open, which is the only way to be
 * sure, and remembered in a marker file for when it is not. So the answer is
 * right while the window is up and the last true thing once it is down.
 */
export async function signedIn(platform: Platform): Promise<boolean> {
  const context = open.get(platform);
  if (!context) return existsSync(markerFile(platform));

  try {
    const { name, host } = SESSION_COOKIE[platform];
    const cookies = await context.cookies();
    const has = cookies.some(
      (one) => one.name === name && one.domain.endsWith(host) && !!one.value,
    );
    await mkdir(path.dirname(markerFile(platform)), { recursive: true });
    if (has) await writeFile(markerFile(platform), "", "utf8");
    else await rm(markerFile(platform), { force: true });
    return has;
  } catch {
    // A window closing mid-read is not an answer either way; the last one
    // stands rather than the panel flickering to "signed out".
    return existsSync(markerFile(platform));
  }
}

/** Forget a platform: the profile folder goes, and with it the session. */
export async function signOut(platform: Platform): Promise<void> {
  await close(platform);
  await rm(profileDir(platform), { recursive: true, force: true });
  await rm(markerFile(platform), { force: true });
  await rm(browserNote(platform), { force: true });
}

/**
 * The windows currently open, one per platform.
 *
 * A profile folder can only be used by one Chrome at a time — the second
 * attempt fails on the lock file — so the open one is kept and reused rather
 * than opened again.
 */
const open = new Map<Platform, BrowserContext>();

/**
 * Open the browser for a platform, or hand back the one already open.
 *
 * Chrome itself when this machine has it, and Playwright's own Chromium when
 * it does not. The real Chrome is the better choice where it exists: it is
 * the browser these sites are built and tested against, and a sign-in that
 * works in it is a sign-in that works.
 */
export async function browserFor(platform: Platform): Promise<BrowserContext> {
  const alive = open.get(platform);
  if (alive) return alive;

  const dir = profileDir(platform);
  await moveOldProfile(platform);
  await mkdir(dir, { recursive: true });
  await clearStaleLock(dir);

  const settings = {
    headless: false,
    // The window is the viewport: a fixed one would letterbox a maximised
    // window and put the buttons somewhere they are not.
    viewport: null,
    args: [
      "--start-maximized",
      // Without this, Chrome announces itself as automated and both of these
      // sites refuse the sign-in page outright — not the upload, the sign-in.
      // The person is signing in to their own account, by hand, in a window
      // they can see; this only stops the browser volunteering that a script
      // opened it.
      "--disable-blink-features=AutomationControlled",
      // "Chrome didn't shut down correctly. Restore pages?" — a bubble that
      // opens over the top-right of the page, where these uploaders keep
      // their preview and sometimes their buttons. It says nothing worth
      // reading about a profile this reopens by itself.
      "--hide-crash-restore-bubble",
    ],
    // Captions are pasted in, not typed — Khmer loses its vowels and
    // subscripts when it arrives as one key event per character — and a page
    // may not write to the clipboard without being allowed to.
    permissions: ["clipboard-read", "clipboard-write"],
    // Long enough for a slow upload page to settle on a slow connection.
    timeout: 120_000,
  };

  // Whatever this profile was signed in with last time, or Chrome if it is
  // new and this machine has one.
  const noted = await readFile(browserNote(platform), "utf8").catch(() => "");
  const wanted = noted.trim() || "chrome";

  let context: BrowserContext;
  if (wanted === "chromium") {
    context = await chromium.launchPersistentContext(dir, settings);
  } else {
    try {
      context = await chromium.launchPersistentContext(dir, { ...settings, channel: "chrome" });
    } catch (e) {
      if (noted) {
        // Signed in with Chrome once; opening the same profile in a different
        // browser is how somebody finds themselves logged out for no reason.
        throw new Error(
          `This ${platform} sign-in was made in Google Chrome, which this machine no ` +
            `longer has. Install Chrome to keep the session, or use “Forget” on the ` +
            `panel and sign in again. (${e instanceof Error ? e.message : String(e)})`,
        );
      }
      context = await chromium.launchPersistentContext(dir, settings);
      await writeFile(browserNote(platform), "chromium", "utf8").catch(() => {});
    }
  }
  if (!noted) await writeFile(browserNote(platform), wanted, "utf8").catch(() => {});

  open.set(platform, context);
  // Closed by hand — the window has a close button and people use it — is
  // not an error, it just means there is no browser any more.
  context.on("close", () => {
    if (open.get(platform) === context) open.delete(platform);
  });
  return context;
}

/**
 * Bring a profile over from where the first version of this kept it.
 *
 * Only ever runs once, and only if somebody signed in before the folder
 * moved. Silent when there is nothing to move, which is the normal case.
 */
async function moveOldProfile(platform: Platform): Promise<void> {
  const was = oldProfileDir(platform);
  const now = profileDir(platform);
  if (!existsSync(was) || existsSync(now)) return;
  await mkdir(path.dirname(now), { recursive: true });
  await rename(was, now).catch(() => {});
  const oldMarker = path.join(WORK_DIR, "social", `${platform}.signed-in`);
  if (existsSync(oldMarker)) await rename(oldMarker, markerFile(platform)).catch(() => {});
}

/**
 * A lock left behind by a Chrome that was killed rather than closed.
 *
 * Chrome keeps a singleton lock in the profile so two copies cannot share it.
 * It is cleaned up on a normal exit; after a crash, or after the machine is
 * shut down with the window open, it stays and the next launch fails with
 * "profile appears to be in use" — which looks exactly like being signed out.
 * Nothing else here can be using the folder, because the engine tracks every
 * window it opens, so a lock sitting there is always stale.
 */
async function clearStaleLock(dir: string): Promise<void> {
  for (const name of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
    await rm(path.join(dir, name), { force: true, recursive: true }).catch(() => {});
  }
}

/** The first tab, or a new one if every tab has been closed. */
export async function pageFor(platform: Platform): Promise<Page> {
  const context = await browserFor(platform);
  const [first] = context.pages();
  return first ?? (await context.newPage());
}

/** Shut a platform's window, if one is open. */
export async function close(platform: Platform): Promise<void> {
  const context = open.get(platform);
  if (!context) return;
  open.delete(platform);
  await context.close().catch(() => {});
}

/** Shut all of them — when the engine stops, or a run is abandoned. */
export async function closeAll(): Promise<void> {
  await Promise.all([...open.keys()].map((platform) => close(platform)));
}

/** Whether a window is open for this platform right now. */
export const isOpen = (platform: Platform) => open.has(platform);
