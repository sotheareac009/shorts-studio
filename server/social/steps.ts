/**
 * Driving a page somebody else owns.
 *
 * Facebook and TikTok rewrite their uploaders whenever they like, and neither
 * publishes a stable hook for any of it — the class names are generated and
 * change between deploys. So nothing here is written as one selector that
 * must work. Every move is a *hunt*: a plain name for the thing being looked
 * for, and a list of ways to find it, tried in order. Accessible roles and
 * visible words come first because those are what the site has to keep for
 * its own users; generated class names come last, or not at all.
 *
 * When a hunt fails it fails loudly and usefully — the step's name, every
 * way that was tried, and a screenshot of what was actually on screen — and
 * the browser is left open at that point. That is the difference between "it
 * broke" and a one-line fix.
 */

import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Locator, Page } from "playwright";
import { WORK_DIR } from "../config.ts";
import { CONFIRM_WORDS } from "./plan.ts";

/** Where the picture of a failure is written. */
export const SHOT_DIR = path.join(WORK_DIR, "social", "shots");

/** A step that could not be completed, with everything needed to fix it. */
export class StepFailed extends Error {
  constructor(
    readonly step: string,
    readonly what: string,
    readonly tried: string[],
    readonly shot?: string,
  ) {
    super(`Could not find ${what} — the page is not the one this expects.`);
    this.name = "StepFailed";
  }
}

/** A picture of the page as it is now, for working out what changed. */
export async function shoot(page: Page, name: string): Promise<string | undefined> {
  try {
    await mkdir(SHOT_DIR, { recursive: true });
    const file = `${Date.now()}-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`;
    await page.screenshot({ path: path.join(SHOT_DIR, file), fullPage: false });
    return file;
  } catch {
    // A screenshot failing must never be what fails a run.
    return undefined;
  }
}

/**
 * Find one thing, several ways.
 *
 * Each way is an ordinary Playwright selector — `getByRole` written as a
 * string, a visible phrase, or CSS. The first that is actually on the page
 * and visible wins. Waiting is shared across the whole list rather than
 * spent on each, so a hunt of six ways does not take six times as long.
 */
export async function find(
  page: Page,
  step: string,
  what: string,
  tries: string[],
  { timeout = 20_000, needVisible = true }: { timeout?: number; needVisible?: boolean } = {},
): Promise<Locator> {
  const until = Date.now() + timeout;
  for (;;) {
    for (const how of tries) {
      const found = page.locator(how).first();
      try {
        const there = needVisible
          ? await found.isVisible({ timeout: 250 })
          : (await found.count()) > 0;
        if (there) return found;
      } catch {
        // A selector that is not valid on this page is simply not the one.
      }
    }
    if (Date.now() >= until) {
      throw new StepFailed(step, what, tries, await shoot(page, step));
    }
    await page.waitForTimeout(400);
  }
}

/** The same, but a miss is an answer rather than a failure. */
export async function maybe(
  page: Page,
  tries: string[],
  timeout = 3_000,
): Promise<Locator | null> {
  const until = Date.now() + timeout;
  for (;;) {
    for (const how of tries) {
      const found = page.locator(how).first();
      try {
        if (await found.isVisible({ timeout: 200 })) return found;
      } catch {
        /* not this one */
      }
    }
    if (Date.now() >= until) return null;
    await page.waitForTimeout(300);
  }
}

/**
 * Type into a box that is not an `<input>`.
 *
 * Both of these use a rich-text editor — a `contenteditable` div — and
 * setting its text outright does nothing: the editor keeps its own copy of
 * the content and only updates it from real key events. So the text is
 * typed, and the first click is what tells the editor it has focus.
 *
 * Typed with no delay between keys: a caption can be two thousand characters
 * and a human-ish delay would spend two minutes on it.
 */
export async function writeInto(box: Locator, text: string): Promise<void> {
  await box.click();
  await box.press("ControlOrMeta+a").catch(() => {});
  await box.press("Delete").catch(() => {});
  await box.type(text, { delay: 0 });
}

/**
 * Wait for a page to stop moving.
 *
 * `networkidle` alone is no good on either of these — both hold long-polling
 * connections open and so are never idle — so this waits for the DOM and
 * then gives the page a moment to finish drawing.
 */
export async function settle(page: Page, pause = 1_200): Promise<void> {
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  await page.waitForTimeout(pause);
}

/**
 * Whether the page is asking to be signed in to.
 *
 * Used before anything is filled in, so "it posted nothing" is never the
 * first sign that a session expired.
 */
export async function looksSignedOut(page: Page): Promise<boolean> {
  const signIn = await maybe(
    page,
    [
      'input[type="password"]',
      'form[action*="login"]',
      '[data-e2e="top-login-button"]',
      'role=button[name=/^(log in|sign up|log in with)/i]',
    ],
    1_500,
  );
  return signIn !== null;
}

/**
 * Where a confirmation lives.
 *
 * Looked at newest first. A confirmation is drawn on top of whatever asked
 * for it, and on Facebook the composer is itself a dialog — so the last one
 * on the page is the question, and the composer underneath is only reached if
 * nothing above it matched.
 */
const BOXES = 'div[role="dialog"]:visible, div[role="alertdialog"]:visible, [class*="TUXModal"]:visible';

/**
 * Answer a box that stands between the press and the post.
 *
 * Which buttons may be pressed is decided in `plan.ts` and nowhere else; this
 * only finds them. The question and the answer are both returned as they were
 * written on screen, so the log says what was agreed to on the person's
 * behalf rather than just “clicked a thing”.
 */
export async function answerDialog(page: Page): Promise<string | null> {
  const boxes = page.locator(BOXES);
  const many = await boxes.count().catch(() => 0);
  // Four is plenty — anything deeper than that is not a confirmation, it is
  // a page this does not understand, and those are left alone.
  for (let i = many - 1; i >= Math.max(0, many - 4); i -= 1) {
    const box = boxes.nth(i);
    for (const words of CONFIRM_WORDS) {
      const button = box.getByRole("button", { name: words }).first();
      if (!(await button.isVisible({ timeout: 200 }).catch(() => false))) continue;
      const said = (((await button.innerText().catch(() => "")) || "yes").trim().split("\n")[0] ?? "")
        .trim();
      const asked = ((await box.innerText().catch(() => "")) || "")
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line.length > 0);
      await button.click({ timeout: 10_000 }).catch(() => {});
      return asked ? `It asked “${asked}” — answered “${said}”.` : `Answered “${said}”.`;
    }
  }
  return null;
}

/**
 * Wait for the site to say it worked, answering whatever it asks on the way.
 *
 * `landed` is the surest signal of the three: both of these leave the
 * composer for a list of posts when one goes through, and a page that has
 * moved on has moved on whatever words it is showing. The waiting starts
 * again each time a question is answered, because the upload itself only
 * really begins once the question is out of the way.
 */
export async function waitForPosted(
  page: Page,
  done: string[],
  {
    timeout = 120_000,
    landed,
    say,
    signal,
  }: { timeout?: number; landed?: RegExp; say: (line: string) => void; signal?: AbortSignal },
): Promise<boolean> {
  let until = Date.now() + timeout;
  for (;;) {
    if (signal?.aborted) throw new Error("Stopped.");
    if (landed?.test(page.url())) return true;
    if (await maybe(page, done, 2_000)) return true;

    const answered = await answerDialog(page);
    if (answered) {
      say(answered);
      until = Math.max(until, Date.now() + 90_000);
    }
    if (Date.now() >= until) return false;
  }
}
