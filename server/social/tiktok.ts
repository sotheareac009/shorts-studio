/**
 * Posting to TikTok, through the page a person would use.
 *
 * TikTok's Content Posting API exists but is shut to an individual: it needs
 * an approved developer app, and unaudited apps can only post to private
 * drafts. So this is the web uploader in TikTok Studio, driven.
 *
 * Every selector below is a guess that was right once. They are written as
 * lists for that reason — see `steps.ts` — with the accessible name or the
 * visible word first, because that is the part TikTok cannot change without
 * changing what its own users see.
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
  dismissNotice,
  pasteInto,
  pressFirmly,
  waitForPosted,
} from "./steps.ts";

/** TikTok's time picker offers minutes in fives, and nothing between. */
export const MINUTE_STEP = 5;

export interface Posting {
  page: Page;
  /** The video, as an absolute path on this machine. */
  filePath: string;
  caption: string;
  /** When it should go out, or absent to post it now. */
  at?: number;
  /** Declare it as AI-generated, the way the YouTube panel does. */
  aiLabel: boolean;
  say: (line: string) => void;
  step: (where: string) => void;
  signal: AbortSignal;
}

const stopped = (signal: AbortSignal) => {
  if (signal.aborted) throw new Error("Stopped.");
};

export async function postToTikTok(job: Posting): Promise<{ note: string; sure: boolean }> {
  const { page, say, step, signal } = job;

  step("opening TikTok");
  await page.goto(WHERE.tiktok.composer, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await settle(page, 2_500);
  stopped(signal);

  if (await looksSignedOut(page)) {
    throw new Error(
      "TikTok is asking you to sign in. Use “Open TikTok” on the panel, sign in and " +
        "switch to the account you want, then try again.",
    );
  }

  // The uploader lives in an iframe on some builds and not on others, so the
  // file input is looked for in both the page and any frame it has.
  step("attaching the video");
  say("Attaching the video…");
  const chooser = await fileInput(page);
  await chooser.setInputFiles(job.filePath);

  step("waiting for TikTok to take the file");
  say("Waiting for TikTok to take the file…");
  // The caption box only appears once the file is accepted, so its arrival is
  // the signal — a progress bar would be read too early or not at all.
  const caption = await find(
    page,
    "waiting for TikTok to take the file",
    "the caption box",
    [
      'div[contenteditable="true"][role="combobox"]',
      ".public-DraftEditor-content",
      'div[contenteditable="true"]',
      '[data-e2e="video_caption"] div[contenteditable="true"]',
    ],
    { timeout: 300_000 },
  );
  stopped(signal);

  step("writing the caption");
  say("Writing the caption…");
  await pasteInto(page, caption, job.caption, say);
  // The editor turns a typed "#tag" into a chip and opens a suggestion list
  // over the buttons underneath; clicking away closes it.
  await page.keyboard.press("Escape").catch(() => {});
  await page.mouse.click(12, 12).catch(() => {});
  await page.waitForTimeout(600);

  step("letting everyone see it");
  await makePublic(page, say);

  if (job.aiLabel) {
    step("labelling it as AI-made");
    await declareAi(page, say);
  }

  stopped(signal);

  if (job.at) {
    step("setting the schedule");
    await schedule(page, job.at, say);
  }

  stopped(signal);
  step("posting");
  say(job.at ? "Scheduling it…" : "Posting it…");
  const post = await find(page, "posting", "the Post button", [
    '[data-e2e="post_video_button"]',
    'button:has-text("Schedule")',
    'button:has-text("Post")',
    'role=button[name=/^(post|schedule)$/i]',
  ]);
  // The same firm press Facebook needed: a click that lands and does
  // nothing looks exactly like having posted.
  await pressFirmly(page, post, "posting", say);

  // Pressing Post is often not the last press: TikTok's content check runs
  // for about ten minutes after an upload, and pressing Post while it is
  // still going puts up "Continue to post?". That question is answered here,
  // going ahead — see CONFIRM_WORDS in plan.ts for what may be pressed.
  // TikTok's word for it, not the person's — nobody is being asked anything.
  step("waiting for TikTok to say it posted");
  const ok = await waitForPosted(
    page,
    [
      'text=/your video is being uploaded/i',
      'text=/videos? (is|are) being uploaded/i',
      'text=/video scheduled/i',
      'text=/posted|uploaded successfully|manage your posts/i',
      'text=/upload another/i',
      '[data-e2e="upload-success"]',
    ],
    { timeout: 120_000, landed: /\/tiktokstudio\/(content|posts)/, say, signal },
  );
  if (!ok) {
    // Not proof of failure — TikTok sometimes just navigates away — so this
    // is reported rather than thrown, with a picture to settle it. It is not
    // reported as done either: the run that said "done" over an unanswered
    // question is the reason this is a state of its own.
    const shot = await shoot(page, "tiktok-after-post");
    await dismissNotice(page, say);
    return {
      sure: false,
      note: shot
        ? "It took the press, but TikTok never said the video went up — check the account, and the picture below."
        : "It took the press, but TikTok never said the video went up — check the account.",
    };
  }
  // Whatever it put up to say so, shut — the next video in the run opens
  // the uploader behind anything left on screen.
  await dismissNotice(page, say);
  return { sure: true, note: job.at ? "Scheduled on TikTok." : "Posted to TikTok." };
}

/** The hidden `<input type=file>`, in the page or in whichever frame holds it. */
async function fileInput(page: Page) {
  const tries = ['input[type="file"][accept*="video"]', 'input[type="file"]'];
  // A hidden input is still usable by `setInputFiles`, so visibility is not
  // required here the way it is everywhere else.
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
  throw new StepFailed("attaching the video", "the file box", tries, await shoot(page, "tiktok-file"));
}

/**
 * "Who can see this post" — set to everyone.
 *
 * TikTok does not always open on Everyone. It remembers the last choice, and
 * it quietly picks "Only me" for accounts it is still making its mind up
 * about — which is how a video that posted perfectly well ended up visible
 * to nobody. Posting is the point, so this says so rather than leaving it to
 * whatever the box happened to be showing.
 *
 * Not fatal if the control has moved: a post that is up and private can be
 * made public in two clicks, and a run that refused to post at all cannot.
 */
async function makePublic(page: Page, say: (line: string) => void): Promise<void> {
  const box = await maybe(
    page,
    // Every one of these is tied to the words next to the control. A loose
    // `[role="combobox"]` would match the caption box, which is one too —
    // and clicking into the caption looking for a privacy menu is how a
    // caption gets mangled by something meant to help.
    [
      '[data-e2e="privacy_dropdown"]',
      'div:has-text("Who can see this post") >> select',
      'div:has-text("Who can see this post") >> [role="combobox"]:not([contenteditable="true"])',
      'div:has-text("Who can see this post") >> button',
      'select:near(:text("Who can see this post"))',
    ],
    4_000,
  );
  if (!box) {
    say("Could not find TikTok's “who can see this” box — left as it was.");
    return;
  }

  // A real `<select>` is set outright; TikTok's own dropdown has to be
  // opened and its option clicked, like any other menu on the page.
  const tag = await box.evaluate((node) => node.tagName.toLowerCase()).catch(() => "");
  if (tag === "select") {
    const set = await box.selectOption({ label: "Everyone" }).catch(() => null);
    say(set ? "Set it so everyone can see it." : "Left “who can see this” as it was.");
    return;
  }

  const already = ((await box.innerText().catch(() => "")) || "").toLowerCase();
  if (already.includes("everyone")) {
    say("Everyone can see it already.");
    return;
  }
  await box.click().catch(() => {});
  await page.waitForTimeout(500);
  const everyone = await maybe(
    page,
    ['[role="option"]:has-text("Everyone")', 'li:has-text("Everyone")', 'text=/^everyone$/i'],
    3_000,
  );
  if (!everyone) {
    await page.keyboard.press("Escape").catch(() => {});
    say("Could not find “Everyone” in TikTok's privacy list — left as it was.");
    return;
  }
  await everyone.click().catch(() => {});
  await page.waitForTimeout(400);
  say("Set it so everyone can see it.");
}

/**
 * The "AI-generated content" declaration.
 *
 * TikTok requires AI-made content to be labelled, and this app's videos are
 * drawn and narrated by models — the same declaration the YouTube panel
 * makes. Missing is not fatal: the control moves around and is sometimes
 * behind "Show more", and a post without it is better than no post, so this
 * says what happened and carries on.
 */
async function declareAi(page: Page, say: (line: string) => void): Promise<void> {
  const more = await maybe(page, ['button:has-text("Show more")', 'text=/^show more$/i'], 1_500);
  if (more) await more.click().catch(() => {});

  const toggle = await maybe(
    page,
    [
      '[data-e2e="ai_content_switch"]',
      'div:has-text("AI-generated content") >> input[type="checkbox"]',
      'role=switch[name=/ai-generated/i]',
      'text=/ai-generated content/i >> xpath=following::input[@type="checkbox"][1]',
    ],
    4_000,
  );
  if (!toggle) {
    say("Could not find TikTok's AI-generated switch — posting without it.");
    return;
  }
  const already = await toggle.isChecked().catch(() => false);
  if (!already) await toggle.click({ force: true }).catch(() => {});
  say("Declared it as AI-generated.");
}

/**
 * Turn on scheduling and set the moment.
 *
 * TikTok's picker is a date box and a time box, both opening their own small
 * panels, in the browser's time zone — which is this machine's, which is the
 * one the panel asked the question in. Minutes come in fives, so the moment
 * is rounded down to one the list actually holds; a time that is not in the
 * list selects nothing at all and the post would go out now.
 */
async function schedule(page: Page, at: number, say: (line: string) => void): Promise<void> {
  const when = clockParts(roundMinute(at, MINUTE_STEP));
  say(`Setting it to go out at ${when.time} on ${when.date}…`);

  const toggle = await find(page, "setting the schedule", "TikTok's Schedule switch", [
    '[data-e2e="schedule_switch"]',
    'role=radio[name=/schedule/i]',
    'div:has-text("Schedule") >> input[type="checkbox"]',
    'text=/^schedule$/i',
  ]);
  if (!(await toggle.isChecked().catch(() => false))) {
    await toggle.click({ force: true }).catch(() => {});
  }
  await page.waitForTimeout(900);

  // Time first, then date: picking a date can reset the time back to its
  // default, and never the other way round.
  await pickTime(page, when.hour, when.minute);
  await pickDate(page, when.year, when.month, when.day);
  say(`Scheduled for ${when.date} at ${when.time}.`);
}

/** The time panel: two columns, hours and minutes, chosen by their text. */
async function pickTime(page: Page, hour: number, minute: number): Promise<void> {
  const pad = (n: number) => String(n).padStart(2, "0");
  const box = await find(page, "setting the schedule", "TikTok's time box", [
    '[data-e2e="schedule_time"]',
    'input[placeholder*=":"]',
    '.TUXTextInputCore-input[value*=":"]',
    'div:has-text("Time") >> input',
  ]);
  await box.click();
  await page.waitForTimeout(600);

  // The columns are lists of plain numbers. Exact text, or 09 would also
  // match 09 inside a date somewhere else on the page.
  for (const [what, value] of [
    ["the hour", pad(hour)],
    ["the minute", pad(minute)],
  ] as const) {
    const option = await find(page, "setting the schedule", `${what} in TikTok's time list`, [
      `[data-e2e="schedule_time"] >> text="${value}"`,
      `div[class*="TimePicker"] >> text="${value}"`,
      `span:text-is("${value}")`,
      `text="${value}"`,
    ]);
    await option.click();
    await page.waitForTimeout(400);
  }
  await page.keyboard.press("Escape").catch(() => {});
}

/** The date panel: a month grid, with arrows if the month has to change. */
async function pickDate(page: Page, year: number, month: number, day: number): Promise<void> {
  const box = await find(page, "setting the schedule", "TikTok's date box", [
    '[data-e2e="schedule_date"]',
    'input[placeholder*="-"]',
    'div:has-text("Date") >> input',
  ]);
  await box.click();
  await page.waitForTimeout(600);

  const wanted = new Date(year, month - 1, day);
  // Step forward a month at a time until the grid is showing the right one.
  // Twelve is more than the ten days TikTok allows could ever need, and is
  // there only so a heading this cannot read never becomes a loop.
  for (let tries = 0; tries < 12; tries += 1) {
    const heading = await page
      .locator('[class*="Calendar"] [class*="Header"], [class*="calendar"] [class*="header"]')
      .first()
      .innerText()
      .catch(() => "");
    if (!heading || sameMonth(heading, wanted)) break;
    const next = await maybe(
      page,
      ['[class*="Calendar"] [class*="arrow"]:right-of(:text("")) ', 'role=button[name=/next/i]', '[class*="ArrowRight"]'],
      1_500,
    );
    if (!next) break;
    await next.click().catch(() => {});
    await page.waitForTimeout(400);
  }

  const cell = await find(page, "setting the schedule", `${day} in TikTok's calendar`, [
    `[class*="Calendar"] >> span:text-is("${day}")`,
    `[class*="calendar"] >> div:text-is("${day}")`,
    `span:text-is("${day}")`,
  ]);
  await cell.click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape").catch(() => {});
}

/** Whether a calendar's heading is the month wanted, in any language. */
function sameMonth(heading: string, wanted: Date): boolean {
  const year = String(wanted.getFullYear());
  if (!heading.includes(year)) return false;
  const name = wanted.toLocaleDateString("en-US", { month: "long" }).toLowerCase();
  const short = name.slice(0, 3);
  const low = heading.toLowerCase();
  return low.includes(short) || low.includes(`-${String(wanted.getMonth() + 1).padStart(2, "0")}`);
}
