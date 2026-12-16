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
  find,
  maybe,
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
  const who = await maybe(
    page,
    [
      'div:has-text("Post to") >> [role="combobox"]',
      '[aria-label*="Post to" i]',
      '[role="banner"] [role="button"] span',
      "header span",
    ],
    3_000,
  );
  const name = (await who?.innerText().catch(() => ""))?.trim();
  if (name) say(`Posting as ${name.split("\n")[0]}.`);

  step("attaching the video");
  say("Attaching the video…");
  await attachVideo(page, job.filePath);

  step("waiting for Facebook to take the file");
  say("Waiting for Facebook to take the file…");
  // Next staying greyed out *is* the upload: the composer will not let the
  // step be left until the file is in. So that is what gets waited on, and
  // it is the same wait whether the file is 8 MB or 80.
  await untilOn(page, await onward(page), 300_000);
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
  const publish = await toTheEnd(page, say, signal);
  stopped(signal);

  if (job.at) {
    step("setting the schedule");
    await schedule(page, job.at, say);
  }

  stopped(signal);
  step("publishing");
  say(job.at ? "Scheduling it…" : "Publishing it…");
  await publish.click();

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

/**
 * The button that leaves the step being looked at.
 *
 * By its *visible word*, not its accessible name — and that distinction is
 * the whole of this list. The Thumbnail card has a pair of arrows for
 * walking through suggested frames, and they are called "Next" and
 * "Previous" too, by `aria-label`, with no text in them. They come first in
 * the page. So a hunt by name pressed a thumbnail arrow four times, said
 * "Next…" four times, and never left the first step.
 *
 * An icon has no text, so `:text-is` cannot match one; and the footer button
 * says Next in so many words, because people have to read it.
 */
const NEXT = [
  'div[role="button"]:text-is("Next")',
  '[role="button"]:text-is("Next")',
  'button:text-is("Next")',
  // Last, and tied to the other button in the footer, so a bare aria-label
  // somewhere up the page cannot win it.
  '[role="button"][aria-label="Next"]:near(:text-is("Cancel"))',
];

async function onward(page: Page) {
  return find(page, "going on to the last step", "the Next button", NEXT);
}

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
async function untilOn(page: Page, button: Locator, timeout: number): Promise<void> {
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

/** The button that actually posts, once there is nowhere further to go. */
const PUBLISH = [
  // Visible words first, for the reason given on NEXT.
  '[role="button"]:text-is("Publish")',
  '[role="button"]:text-is("Schedule reel")',
  '[role="button"]:text-is("Schedule")',
  '[role="button"]:text-is("Share now")',
  'button:text-is("Publish")',
  'div[role="button"]:has-text("Schedule reel")',
  "role=button[name=/^(publish|share now|schedule( reel| post)?)$/i]",
];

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
): Promise<Locator> {
  for (let step = 0; step < 4; step += 1) {
    if (signal.aborted) throw new Error("Stopped.");
    const there = await maybe(page, PUBLISH, 2_500);
    if (there) return there;

    const next = await maybe(page, NEXT, 2_500);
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
        "going on to the last step",
        "a Next button that moves the composer on",
        [...NEXT, "it was pressed and the page did not change — probably the wrong Next"],
        await shoot(page, "facebook-stuck"),
      );
    }
  }

  // One last look, with real waiting this time, so the failure names the
  // publish button rather than whichever step it gave up on.
  return find(page, "going on to the last step", "the Publish button", PUBLISH, {
    timeout: 20_000,
  });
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

  // The scheduling controls are behind a switch or a disclosure on every
  // version of this composer, and what it is called keeps changing.
  const opener = await find(page, "setting the schedule", "Facebook's scheduling option", [
    'div[role="button"]:has-text("Schedule options")',
    'div[role="button"]:has-text("Scheduling options")',
    'role=switch[name=/schedule/i]',
    'span:has-text("Schedule reel")',
    "text=/schedul/i",
  ]);
  await opener.click().catch(() => {});
  await page.waitForTimeout(1_200);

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
