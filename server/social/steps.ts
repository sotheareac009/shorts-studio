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
import { CONFIRM_WORDS, DISMISS_WORDS } from "./plan.ts";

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
 * Put text into a box that is not an `<input>` — by pasting it, never typing.
 *
 * Typing was wrong, and quietly so. Both of these use a rich-text editor —
 * Draft.js on TikTok, Lexical on Facebook — and typing sends one key event
 * per character. Khmer is not one character per letter: a syllable is a
 * consonant with subscripts stacked under it and vowel signs around it, and
 * an editor handed those as separate keystrokes, with no composition around
 * them, drops and reorders them. A caption went out reading
 * "អនកកលឿនបំផុត" where it should have read "អ្នកកំពុងហោះលឿនបំផុត" — the same
 * sentence with its subscripts and vowels missing. Nothing in the log said
 * so, because as far as the run was concerned the caption had been written.
 *
 * Pasting is what a person would do, and it is one event carrying the whole
 * string, so there is nothing to drop. Three ways, closest to a real paste
 * first — and whichever is used, the box is read back afterwards. A caption
 * that silently lost half its letters is worse than a run that stops.
 */
/**
 * What the page has that this side does not.
 *
 * The server is compiled without the browser's types, which is right —
 * nothing here has a `navigator` — so the few things the snippets below
 * reach for are named once, here. The type is erased before the function is
 * sent to the page, so this costs the page nothing.
 */
interface PageWindow {
  DataTransfer: new () => { setData(kind: string, what: string): void };
  ClipboardEvent: new (kind: string, init: Record<string, unknown>) => unknown;
  navigator: { clipboard: { writeText(what: string): Promise<void> } };
}

export async function pasteInto(
  page: Page,
  box: Locator,
  text: string,
  say?: (line: string) => void,
): Promise<void> {
  const empty = async () => {
    await box.click();
    await box.press("ControlOrMeta+a").catch(() => {});
    await box.press("Delete").catch(() => {});
    await page.waitForTimeout(200);
  };

  const ways: { how: string; put: () => Promise<void> }[] = [
    {
      how: "pasting it",
      put: async () => {
        await page.evaluate(
          (what) => (globalThis as unknown as PageWindow).navigator.clipboard.writeText(what),
          text,
        );
        await box.press("ControlOrMeta+v");
      },
    },
    {
      // No clipboard involved: the editor is handed a paste event directly,
      // which is the same thing it would get from one, and needs no
      // permission and no focused window.
      how: "handing it a paste",
      put: () =>
        box.evaluate((node, what) => {
          const win = (node as unknown as { ownerDocument: { defaultView: PageWindow } })
            .ownerDocument.defaultView;
          const carried = new win.DataTransfer();
          carried.setData("text/plain", what);
          const editor = node as unknown as {
            focus(): void;
            dispatchEvent(what: unknown): boolean;
          };
          editor.focus();
          editor.dispatchEvent(
            new win.ClipboardEvent("paste", {
              clipboardData: carried,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, text),
    },
    // Last, and only because a caption in English typed correctly for months.
    { how: "typing it", put: () => box.type(text, { delay: 0 }) },
  ];

  for (const [index, { how, put }] of ways.entries()) {
    await empty();
    try {
      await put();
    } catch {
      continue;
    }
    await page.waitForTimeout(800);
    if (await arrivedWhole(box, text)) {
      if (index > 0 && say) say(`Wrote the caption by ${how}.`);
      return;
    }
  }
  throw new Error(
    "The caption would not go into the box with all of its letters — Khmer loses its " +
      "vowels and subscripts in some editors. Nothing was posted with a broken caption; " +
      "the browser is open, so it can be pasted in by hand.",
  );
}

/**
 * Whether what is in the box is the whole text and not a sieve of it.
 *
 * Whitespace is ignored, because an editor is free to turn a blank line into
 * a paragraph or a `#tag` into a chip, and both change the spacing without
 * changing a word. Anything *extra* is allowed through and anything missing
 * is not: this exists to catch dropped letters, which is the fault it was
 * written for, and being strict the other way would fail good captions.
 */
async function arrivedWhole(box: Locator, text: string): Promise<boolean> {
  const bare = (what: string) => what.replace(/\s+/gu, "");
  const got = await box.innerText().catch(() => "");
  return bare(got).includes(bare(text));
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

/**
 * Find a button by the word it shows.
 *
 * Two wrong answers came before this one, and both are worth keeping in
 * view. Hunting by accessible name found Facebook's thumbnail arrows, which
 * are labelled "Next" and "Previous" and show nothing at all. Hunting with
 * CSS `:text-is` then found nothing whatsoever, because that matches the
 * *smallest* element holding the text — and the word is not on the button,
 * it is on a span three levels inside it, so the span matched and the button
 * never did.
 *
 * The question actually being asked is "which button shows this word", so
 * that is what this asks: every button on the page, kept only if what it
 * shows, whitespace tidied, is the word. An icon shows nothing and is out.
 */
/**
 * How to hunt, when the same word is on more than one button.
 *
 * `prefer: "lowest"` means lowest *on the screen*, and it is for a page's
 * bottom bar: the thing that finishes a form sits at the foot of it, while
 * the same word above is a label or a setting. Facebook's composer wears
 * "Share" twice over — once in the step strip at the top, which reads
 * "Create · Edit · Share" on every step, and once on the button in the
 * footer that actually posts. Position tells them apart; order in the page
 * does not, and neither does anything the markup says.
 */
interface Hunt {
  timeout?: number;
  prefer?: "first" | "lowest";
}

export async function buttonSaying(
  page: Page,
  step: string,
  words: string[],
  options?: Hunt & { needed?: true },
): Promise<Locator>;
export async function buttonSaying(
  page: Page,
  step: string,
  words: string[],
  options: Hunt & { needed: false },
): Promise<Locator | null>;
export async function buttonSaying(
  page: Page,
  step: string,
  words: string[],
  { timeout = 20_000, needed = true, prefer = "first" }: Hunt & { needed?: boolean } = {},
): Promise<Locator | null> {
  const until = Date.now() + timeout;
  for (;;) {
    for (const word of words) {
      const plain = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const buttons = page
        .locator('[role="button"], button')
        .filter({ hasText: new RegExp(`^\\s*${plain}\\s*$`, "i") });
      const many = await buttons.count().catch(() => 0);
      let lowest: { one: Locator; y: number } | undefined;
      for (let i = 0; i < many; i += 1) {
        const one = buttons.nth(i);
        if (!(await one.isVisible({ timeout: 200 }).catch(() => false))) continue;
        if (prefer === "first") return one;
        const box = await one.boundingBox().catch(() => null);
        const y = box?.y ?? -1;
        if (!lowest || y > lowest.y) lowest = { one, y };
      }
      if (lowest) return lowest.one;
    }
    if (Date.now() >= until) {
      if (!needed) return null;
      throw new StepFailed(
        step,
        `a button saying ${words.map((word) => `“${word}”`).join(" or ")}`,
        words.map((word) => `a [role=button] or <button> showing exactly “${word}”`),
        await shoot(page, step),
      );
    }
    await page.waitForTimeout(400);
  }
}

/**
 * Press something, and be sure it was actually pressed.
 *
 * A click that lands on the right element and does nothing is the worst
 * failure here, because from the outside it is identical to success: the run
 * says "pressed publish", the site says nothing, and the reel is still
 * sitting in the composer. It happened on Facebook's Share button and cost
 * three rounds of guessing at selectors that were right all along.
 *
 * So pressing is no longer one click and a hope. A `div` with `role=button`
 * is activated with Enter or Space by anyone using a keyboard, and sites
 * bind that separately from a click — when one does nothing, the other is
 * the same button's other half. Each way gets a long look at whether
 * anything moved before the next is tried, so a slow publish is never
 * pressed twice.
 *
 * "Something moved" is deliberately generous: gone, disabled, a new dialog,
 * a new address. Any of those means the site took it, and none of them can
 * happen on their own.
 */
export async function pressFirmly(
  page: Page,
  button: Locator,
  step: string,
  say: (line: string) => void,
): Promise<void> {
  const what = (((await button.innerText().catch(() => "")) || "it").trim().split("\n")[0] ?? "it").trim();
  const dialogs = () =>
    page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').count().catch(() => 0);
  const wereOpen = await dialogs();
  const wasAt = page.url();
  await button.scrollIntoViewIfNeeded().catch(() => {});

  const moved = async (): Promise<string | null> => {
    if (!(await button.isVisible({ timeout: 250 }).catch(() => false))) return "it went away";
    if (page.url() !== wasAt) return "the page moved on";
    if ((await button.getAttribute("aria-disabled").catch(() => null)) === "true") {
      return "it greyed itself out";
    }
    if ((await dialogs()) > wereOpen) return "it asked something";
    return null;
  };

  const ways: { how: string; press: () => Promise<void>; wait: number }[] = [
    { how: "Pressed", press: () => button.click({ timeout: 15_000 }), wait: 20_000 },
    {
      how: "Pressed Enter on",
      press: async () => {
        await button.focus();
        await page.keyboard.press("Enter");
      },
      wait: 12_000,
    },
    {
      how: "Pressed Space on",
      press: async () => {
        await button.focus();
        await page.keyboard.press("Space");
      },
      wait: 12_000,
    },
  ];

  for (const { how, press, wait } of ways) {
    await press().catch(() => {});
    const until = Date.now() + wait;
    for (;;) {
      const sign = await moved();
      if (sign) {
        say(`${how} “${what}” — ${sign}.`);
        return;
      }
      if (Date.now() >= until) break;
      await page.waitForTimeout(500);
    }
    say(`${how} “${what}” and nothing happened.`);
  }

  throw new StepFailed(
    step,
    `a “${what}” button that does anything when pressed`,
    ["clicked it", "pressed Enter on it", "pressed Space on it", "none of the three moved the page"],
    await shoot(page, `${step}-nothing-happened`),
  );
}

/**
 * Close whatever notice the site has left on screen.
 *
 * Facebook ends a successful upload with a "Reel processing" box whose Done
 * button does nothing but shut it. Harmless to leave, until the next video
 * in the same run opens the composer behind it.
 *
 * Only the words in `DISMISS_WORDS` are pressed, and only inside a visible
 * dialog, so a box this does not understand is left alone rather than
 * guessed at — the same rule as answering a question, for the same reason.
 */
export async function dismissNotice(page: Page, say: (line: string) => void): Promise<void> {
  const boxes = page.locator(BOXES);
  const many = await boxes.count().catch(() => 0);
  for (let i = many - 1; i >= Math.max(0, many - 4); i -= 1) {
    const box = boxes.nth(i);
    for (const words of DISMISS_WORDS) {
      const button = box.getByRole("button", { name: words }).first();
      if (!(await button.isVisible({ timeout: 200 }).catch(() => false))) continue;
      const said = (((await button.innerText().catch(() => "")) || "it").trim().split("\n")[0] ?? "")
        .trim();
      await button.click({ timeout: 5_000 }).catch(() => {});
      say(`Closed the notice with “${said}”.`);
      await page.waitForTimeout(600);
      return;
    }
  }
}
