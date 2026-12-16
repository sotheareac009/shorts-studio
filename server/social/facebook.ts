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

import type { Page } from "playwright";
import { clockParts, roundMinute, WHERE } from "./plan.ts";
import {
  find,
  maybe,
  looksSignedOut,
  settle,
  shoot,
  StepFailed,
  waitForPosted,
  writeInto,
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
  const who = await maybe(page, ['[role="banner"] [role="button"] span', 'header span'], 2_500);
  const name = (await who?.innerText().catch(() => ""))?.trim();
  if (name) say(`Posting as ${name.split("\n")[0]}.`);

  step("attaching the video");
  say("Attaching the video…");
  const chooser = await fileInput(page);
  await chooser.setInputFiles(job.filePath);

  step("waiting for Facebook to take the file");
  say("Waiting for Facebook to take the file…");
  const caption = await find(
    page,
    "waiting for Facebook to take the file",
    "the description box",
    [
      'div[contenteditable="true"][role="textbox"]',
      '[aria-label*="escription"] div[contenteditable="true"]',
      'div[contenteditable="true"]',
    ],
    { timeout: 300_000 },
  );
  stopped(signal);

  step("writing the description");
  say("Writing the description…");
  await writeInto(caption, job.caption);
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(600);
  stopped(signal);

  if (job.at) {
    step("setting the schedule");
    await schedule(page, job.at, say);
  }

  stopped(signal);
  step("publishing");
  say(job.at ? "Scheduling it…" : "Publishing it…");
  const publish = await find(page, "publishing", "the Publish button", [
    'div[role="button"]:has-text("Schedule reel")',
    'div[role="button"]:has-text("Publish")',
    'role=button[name=/^(publish|schedule)/i]',
    'button:has-text("Publish")',
  ]);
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

/** The hidden file input, in the page or in whichever frame holds the composer. */
async function fileInput(page: Page) {
  const tries = ['input[type="file"][accept*="video"]', 'input[type="file"]'];
  const inPage = await find(page, "attaching the video", "the file box", tries, {
    timeout: 8_000,
    needVisible: false,
  }).catch(() => null);
  if (inPage) return inPage;

  for (const frame of page.frames()) {
    for (const how of tries) {
      const found = frame.locator(how).first();
      if ((await found.count().catch(() => 0)) > 0) return found;
    }
  }
  throw new StepFailed(
    "attaching the video",
    "the file box",
    tries,
    await shoot(page, "facebook-file"),
  );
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
