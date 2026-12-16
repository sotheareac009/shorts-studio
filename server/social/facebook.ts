/**
 * Posting a reel to Facebook, through the page a person would use.
 *
 * The Graph API can publish video, but only for an app that has been through
 * App Review for `pages_manage_posts` and friends, with a business
 * verification behind it. That is a project, not a button, and it is why this
 * drives Meta Business Suite's own reel composer instead — the one with a
 * scheduler in it.
 *
 * Which Page it posts as is whatever the signed-in browser has selected.
 * That is deliberate: the account is switched by hand, in the window, by the
 * person whose account it is.
 */

import type { Locator, Page } from "playwright";
import { clockParts, roundMinute, WHERE } from "./plan.ts";
import {
  buttonSaying,
  find,
  looksSignedOut,
  settle,
  shoot,
  StepFailed,
  pasteInto,
  waitForPosted,
} from "./steps.ts";

/** Business Suite's time field accepts any minute, so nothing is rounded away. */
export const MINUTE_STEP = 1;

export interface Posting {
  page: Page;
  filePath: string;
  caption: string;
  at?: number;
  say: (line: string) => void;
  step: (where: string) => void;
  signal: AbortSignal;
}

const stopped = (signal: AbortSignal) => {
  if (signal.aborted) throw new Error("Stopped.");
};

export async function postToFacebook(job: Posting): Promise<{ note: string; sure: boolean }> {
  const { page, say, step, signal } = job;

  step("opening Facebook");
  await page.goto(WHERE.facebook.composer, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await settle(page, 3_000);
  stopped(signal);

  if (await looksSignedOut(page)) {
    throw new Error(
      "Facebook is asking you to sign in. Use “Open Facebook” on the panel, sign in and " +
        "switch to the Page you want, then try again.",
    );
  }

  // Whose Page this is about to post as. Not changed here — only read, and
  // said out loud, so it is in the log if it was ever the wrong one.
  const name = await postingAs(page);
  if (name) say(`Posting as ${name}.`);

  step("attaching the video");
  say("Attaching the video…");
  await attachVideo(page, job.filePath);

  step("waiting for Facebook to take the file");
  say("Waiting for Facebook to take the file…");
  // Next staying greyed out *is* the upload: the composer will not let the
  // step be left until the file is in. So that is what gets waited on, and
  // it is the same wait whether the file is 8 MB or 80.
  const next = await buttonSaying(page, "waiting for Facebook to take the file", NEXT, {
    timeout: 60_000,
  });
  await untilOn(page, next, 300_000);
  stopped(signal);

  step("writing the description");
  say("Writing the description…");
  const caption = await find(
    page,
    "writing the description",
    "the description box",
    [
      '[aria-label*="escription"] div[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"]',
    ],
    { timeout: 30_000 },
  );
  await pasteInto(page, caption, job.caption, say);
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(600);
  stopped(signal);

  // Create → Edit → Share. The description and the Page are on the first
  // step; scheduling and the button that actually publishes are on the last.
  step("going on to the last step");
  await toTheEnd(page, say, signal);
  stopped(signal);

  if (job.at) {
    step("setting the schedule");
    await schedule(page, job.at, say);
  }

  stopped(signal);
  step("publishing");
  say(job.at ? "Scheduling it…" : "Publishing it…");

  // Looked for now, after any scheduling, because that renames it; taken
  // from the footer rather than the settings above it; and waited on until
  // it can actually be pressed. A greyed-out Share swallows a click without
  // a word, which is indistinguishable from having posted.
  const publish = await buttonSaying(page, "publishing", PUBLISH, {
    timeout: 20_000,
    prefer: "last",
  });
  await untilOn(page, publish, 120_000);
  const before = await shape(page);
  await publish.click();

  // Ten seconds of a page that has not changed by one character means the
  // press did nothing. Saying so here is worth more than two minutes of
  // waiting and a shrug.
  for (let waited = 0; waited < 10; waited += 1) {
    await page.waitForTimeout(1_000);
    if ((await shape(page)) !== before) break;
    if (waited === 9) {
      throw new StepFailed(
        "publishing",
        "a publish button that does something when pressed",
        [...PUBLISH, "it was pressed and the page did not change at all"],
        await shoot(page, "facebook-dead-publish"),
      );
    }
  }

  // Business Suite interrupts publishing with its own boxes — a music or
  // copyright warning, a "publish anyway?" — and an unanswered one looks
  // exactly like a finished post from here. They are answered, going ahead;
  // CONFIRM_WORDS in plan.ts is the whole list of what may be pressed.
  step("waiting for Facebook to confirm");
  const ok = await waitForPosted(
    page,
    [
      "text=/your reel is being published|reel scheduled|your reel will be published/i",
      "text=/published|scheduled/i",
    ],
    {
      timeout: 120_000,
      landed: /\/latest\/(reels|posts|content)(?!_composer)/,
      say,
      signal,
    },
  );
  if (!ok) {
    const shot = await shoot(page, "facebook-after-publish");
    return {
      sure: false,
      note: shot
        ? "Pressed publish, but Facebook never confirmed it — check the Page, and the picture below."
        : "Pressed publish, but Facebook never confirmed it — check the Page.",
    };
  }
  return { sure: true, note: job.at ? "Scheduled on Facebook." : "Published to Facebook." };
}

/**
 * Which Page the composer is set to post as — read, never set.
 *
 * Several things on this page answer to "Post to" and most of them are
 * empty wrappers, so an answer is only taken if it says something: a log
 * line reading "Posting as ." is worse than no line at all, because it
 * looks like the Page name is blank rather than unread.
 */
async function postingAs(page: Page): Promise<string> {
  for (const how of [
    '[aria-label*="Post to" i]',
    'div:has-text("Post to") >> [role="combobox"]',
    '[role="banner"] [role="button"] span',
    "header span",
  ]) {
    const said = ((await page.locator(how).first().innerText().catch(() => "")) || "")
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0);
    if (said) return said;
  }
  return "";
}

/** Every way an `<input type=file>` has been reachable in this composer. */
const INPUTS = ['input[type="file"][accept*="video"]', 'input[type="file"]'];

/** And the button for when it is not — see `attachVideo`. */
const ADD_VIDEO = [
  "role=button[name=/^add video$/i]",
  'div[role="button"]:has-text("Add Video")',
  "role=button[name=/add (a )?video|upload video|select (a )?video|add media/i]",
  'div[role="button"]:has-text("Select video")',
];

/**
 * Put the file into the composer.
 *
 * There was an `<input type=file>` to set, and then there was not. The reel
 * composer's Media card has an **Add Video** button and nothing behind it:
 * the input is made when the button is pressed, and pressing it opens the
 * computer's own file dialog. A hunt for an input that is not there fails at
 * "attaching the video" with a screenshot of a page that looks perfectly
 * fine, which is exactly what happened.
 *
 * So: the input where there is one, and where there is not, press the button
 * and answer the dialog it opens. Playwright takes that dialog over, so
 * nothing appears on screen and nothing is left waiting for a person.
 */
export async function attachVideo(page: Page, filePath: string): Promise<void> {
  const direct = await find(page, "attaching the video", "the file box", INPUTS, {
    timeout: 6_000,
    needVisible: false,
  }).catch(() => null);
  if (direct) {
    await direct.setInputFiles(filePath);
    return;
  }

  for (const frame of page.frames()) {
    for (const how of INPUTS) {
      const found = frame.locator(how).first();
      if ((await found.count().catch(() => 0)) > 0) {
        await found.setInputFiles(filePath);
        return;
      }
    }
  }

  const button = await find(page, "attaching the video", "the Add Video button", ADD_VIDEO, {
    timeout: 25_000,
  });
  try {
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser", { timeout: 30_000 }),
      button.click(),
    ]);
    await chooser.setFiles(filePath);
  } catch {
    throw new StepFailed(
      "attaching the video",
      "a file dialog after pressing Add Video",
      [...INPUTS, ...ADD_VIDEO],
      await shoot(page, "facebook-file"),
    );
  }
}

/** The word on the button that leaves a step, and the one that posts. */
const NEXT = ["Next"];

/**
 * The words the button that posts has worn, and the two that are not it.
 *
 * "Share now" and "Save as draft" are *not* here, and that is the point.
 * The Share step opens with a Scheduling options strip offering "Share now",
 * "Schedule" and "Save as draft", and the thing that actually posts is in
 * the footer below all of it. Having "Share now" in this list meant pressing
 * a choice that was already chosen: nothing happened, nothing said so, and
 * the run reported that it had pressed publish.
 *
 * "Schedule" stays, because the footer button says that once a time is set —
 * and the footer is reached by preferring the last match, not the first.
 */
const PUBLISH = ["Publish", "Share", "Schedule reel", "Schedule"];

/**
 * Enough of the page to tell whether pressing something changed anything.
 *
 * Used one way only: if this is *identical* after a press, the press did
 * nothing, which is certain. A difference proves nothing in particular, and
 * is not treated as though it did.
 */
async function shape(page: Page): Promise<string> {
  const text = await page.locator("body").innerText().catch(() => "");
  return `${text.length}:${text.slice(0, 400)}`;
}

/**
 * Wait for a button to be pressable, not merely on screen.
 *
 * Facebook draws a step's Next greyed out until that step is finished, as a
 * `div` with `aria-disabled` — which is visible, and which `isEnabled` says
 * nothing about, since it is not a `<button>`. Pressing it does nothing at
 * all, silently. So the attribute is what gets watched, and watching it is
 * also how the upload is waited on: Next comes alive when the file is in.
 */
export async function untilOn(page: Page, button: Locator, timeout: number): Promise<void> {
  const until = Date.now() + timeout;
  for (;;) {
    const off =
      (await button.getAttribute("aria-disabled").catch(() => null)) === "true" ||
      !(await button.isEnabled().catch(() => true));
    if (!off) return;
    if (Date.now() >= until) {
      throw new StepFailed(
        "waiting for Facebook to take the file",
        "a Next button that could be pressed",
        ["aria-disabled going away on Next — the upload never finished"],
        await shoot(page, "facebook-waiting"),
      );
    }
    await page.waitForTimeout(1_000);
  }
}

/**
 * Walk the composer to its last step.
 *
 * Create → Edit → Share, and the number of steps is not something to count
 * on: Facebook adds and removes them. So this looks for the button that
 * publishes, and presses Next when it cannot find one, up to four times —
 * enough for any wizard this has seen, and a bound so a page it does not
 * understand stops rather than pressing Next forever.
 */
export async function toTheEnd(
  page: Page,
  say: (line: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const here = "going on to the last step";
  for (let step = 0; step < 4; step += 1) {
    if (signal.aborted) throw new Error("Stopped.");
    const there = await buttonSaying(page, here, PUBLISH, {
      timeout: 2_500,
      needed: false,
      prefer: "last",
    });
    // Found, but deliberately not kept: choosing a schedule renames this
    // button, so it is looked for again after that, not before.
    if (there) return;

    const next = await buttonSaying(page, here, NEXT, { timeout: 2_500, needed: false });
    if (!next) break;
    await untilOn(page, next, 120_000);

    const before = await shape(page);
    await next.click();
    say("Next…");
    await page.waitForTimeout(2_500);
    if ((await shape(page)) === before) {
      // Pressing it did nothing at all. Pressing it three more times will
      // also do nothing, and the failure would then name the wrong step.
      throw new StepFailed(
        here,
        "a Next button that moves the composer on",
        ["it was pressed and the page did not change — probably the wrong Next"],
        await shoot(page, "facebook-stuck"),
      );
    }
  }

  // One last look, with real waiting this time, so the failure names the
  // publish button rather than whichever step it gave up on.
  await buttonSaying(page, here, PUBLISH, { timeout: 20_000, prefer: "last" });
}

/**
 * Switch the composer from "now" to a date and a time.
 *
 * Business Suite's fields are ordinary text boxes — a date and a twelve-hour
 * time — rather than TikTok's two scrolling columns, so these are typed. The
 * boxes are in the browser's own time zone, which is this machine's, which is
 * the one the panel asked the question in.
 */
async function schedule(page: Page, at: number, say: (line: string) => void): Promise<void> {
  const when = clockParts(roundMinute(at, MINUTE_STEP));
  const hour12 = when.hour % 12 === 0 ? 12 : when.hour % 12;
  const half = when.hour >= 12 ? "PM" : "AM";
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(hour12)}:${pad(when.minute)} ${half}`;

  // The Share step opens on a Scheduling options strip — "Share now",
  // "Schedule", "Save as draft" — and the date and time boxes only exist
  // once Schedule is the one chosen. The *first* "Schedule" on the page is
  // that choice; the last one is the footer button that would post it, and
  // pressing that here would publish the reel immediately.
  const choose = await buttonSaying(page, "setting the schedule", ["Schedule"], {
    timeout: 15_000,
    prefer: "first",
  });
  await choose.click().catch(() => {});
  await page.waitForTimeout(1_500);

  const dateBox = await find(page, "setting the schedule", "Facebook's date box", [
    'input[placeholder*="/"]',
    '[aria-label*="date" i] input',
    'input[aria-label*="Date" i]',
  ]);
  // Typed in the order Business Suite shows, which follows the browser's
  // locale: the same `Intl` this machine formats everything else with.
  const shown = new Date(when.year, when.month - 1, when.day).toLocaleDateString();
  await dateBox.click();
  await dateBox.press("ControlOrMeta+a").catch(() => {});
  await dateBox.type(shown, { delay: 25 });
  await page.keyboard.press("Escape").catch(() => {});

  const timeBox = await find(page, "setting the schedule", "Facebook's time box", [
    'input[placeholder*=":"]',
    '[aria-label*="time" i] input',
    'input[aria-label*="Time" i]',
  ]);
  await timeBox.click();
  await timeBox.press("ControlOrMeta+a").catch(() => {});
  await timeBox.type(clock, { delay: 25 });
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(600);

  say(`Scheduled for ${shown} at ${clock}.`);
}
