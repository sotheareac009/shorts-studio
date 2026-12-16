/**
 * What to post, where, and when — worked out before a browser is opened.
 *
 * Facebook and TikTok have no upload API worth having: both gate it behind an
 * app review that an individual cannot pass, so the only way in is the page a
 * person would use. That is done in `facebook.ts` and `tiktok.ts`, driving a
 * real browser. This file is the part that has nothing to do with browsers —
 * which caption, which moment — kept separate so it can be tested, because
 * the parts that touch a web page cannot be.
 */

export type Platform = "facebook" | "tiktok";

export interface Where {
  key: Platform;
  label: string;
  /** Where the browser goes to sign in, and where the person switches account. */
  home: string;
  /** The page that uploads. */
  composer: string;
  /** How much caption the platform keeps. */
  captionMax: number;
  /**
   * What each platform's own scheduler is generally said to allow.
   *
   * Advice, not a rule. Published limits disagree with each other and change
   * — TikTok is widely described as 15 minutes to 10 days, Facebook as 20
   * minutes to somewhere between a month and 75 days — so nothing here
   * refuses a time. The platform's own date picker is the authority; this
   * only warns, so a schedule it will not take is expected rather than a
   * surprise halfway through a run.
   */
  soonest: number;
  furthest: number;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const WHERE: Record<Platform, Where> = {
  facebook: {
    key: "facebook",
    label: "Facebook",
    home: "https://www.facebook.com/",
    // The reel composer inside Business Suite, which is the one with a
    // scheduler. Which page it posts as is whatever the signed-in browser
    // has selected — chosen there, by hand, not by this app.
    composer: "https://business.facebook.com/latest/reels_composer",
    captionMax: 2200,
    soonest: 20 * MINUTE,
    furthest: 29 * DAY,
  },
  tiktok: {
    key: "tiktok",
    label: "TikTok",
    home: "https://www.tiktok.com/",
    composer: "https://www.tiktok.com/tiktokstudio/upload",
    captionMax: 2200,
    soonest: 15 * MINUTE,
    furthest: 10 * DAY,
  },
};

export const PLATFORMS = Object.values(WHERE);

/**
 * A title and a description as one caption.
 *
 * Neither platform has a title: there is one box, and the first line is what
 * people read in the feed. So the title becomes that first line and the rest
 * follows it, which is how these captions are written by hand anyway.
 */
export function captionFrom(title: string, description: string, max: number): string {
  const head = title.trim();
  const body = description.trim();
  const whole = head && body ? `${head}\n\n${body}` : head || body;
  return fitCaption(whole, max);
}

/**
 * A caption cut to fit, without cutting a word or losing the hashtags.
 *
 * The hashtags are the last thing in every caption this app writes and the
 * first thing worth keeping, so when the text is too long the middle goes
 * rather than the end.
 */
export function fitCaption(text: string, max: number): string {
  const whole = text.trim();
  if (whole.length <= max) return whole;

  // The trailing run of hashtag lines, if there is one.
  const lines = whole.split("\n");
  let tagsAt = lines.length;
  while (tagsAt > 0 && /^\s*(#\S+\s*)+$/.test(lines[tagsAt - 1] ?? "")) tagsAt -= 1;
  const tags = lines.slice(tagsAt).join("\n").trim();
  const body = lines.slice(0, tagsAt).join("\n").trim();

  // No room for the tags and anything else: the words win.
  if (!tags || tags.length + 2 >= max) return cutWords(whole, max);

  const room = max - tags.length - 2;
  const kept = cutWords(body, room);
  return kept ? `${kept}\n\n${tags}` : tags;
}

/** Cut to a length on a word boundary, with an ellipsis if anything went. */
function cutWords(text: string, max: number): string {
  const whole = text.trim();
  if (whole.length <= max) return whole;
  if (max <= 1) return whole.slice(0, Math.max(0, max));
  const cut = whole.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  // Khmer is written without spaces between words, so a line of it has no
  // space to cut at. Falling back to the hard cut is right there, and only
  // there — `lastIndexOf` returning -1 is exactly that case.
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * When each post of a run goes out.
 *
 * The same rule the YouTube panel uses: the first at the moment chosen, each
 * one after it a fixed gap later. Counted over the posts actually going, so
 * dropping one closes the gap rather than leaving a hole.
 */
export function timesFor(count: number, startMillis: number, gapHours: number): number[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => startMillis + i * gapHours * 3_600_000);
}

/** Why this moment will not do, or "" if it will. */
export function whyNot(at: number, now: number, where: Where): string {
  if (!Number.isFinite(at)) return "Pick a date and time for it to go out.";
  if (at <= now) return "That time has already passed — pick one in the future.";
  if (at - now < where.soonest) {
    const minutes = Math.round(where.soonest / MINUTE);
    return `${where.label} will not usually schedule anything less than ${minutes} minutes ahead.`;
  }
  if (at - now > where.furthest) {
    const days = Math.round(where.furthest / DAY);
    return `${where.label} will not usually schedule more than about ${days} days ahead.`;
  }
  return "";
}

/**
 * The same, over a whole run, as one sentence or none.
 *
 * Only the first and the last can be out of bounds — everything between them
 * is between two moments that are fine — so those are the two that are
 * checked, and the message names which end went wrong.
 */
export function checkRun(times: number[], now: number, where: Where): string {
  if (!times.length) return "";
  const first = whyNot(times[0], now, where);
  if (first) return times.length > 1 ? `The first one: ${lower(first)}` : first;
  const last = whyNot(times[times.length - 1], now, where);
  if (last) return `The last one: ${lower(last)}`;
  return "";
}

const lower = (sentence: string) => sentence.charAt(0).toLowerCase() + sentence.slice(1);

/**
 * A moment as the parts a date field wants, in local wall-clock time.
 *
 * Both platforms' schedulers are a date box and a time box in the browser's
 * own time zone, which is this machine's. Typing an instant into them means
 * breaking it into the parts a person would type.
 */
export function clockParts(at: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** As TikTok's own boxes want them: `2026-12-16` and `09:30`, 24-hour. */
  date: string;
  time: string;
} {
  const when = new Date(at);
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = when.getFullYear();
  const month = when.getMonth() + 1;
  const day = when.getDate();
  const hour = when.getHours();
  const minute = when.getMinutes();
  return {
    year,
    month,
    day,
    hour,
    minute,
    date: `${year}-${pad(month)}-${pad(day)}`,
    time: `${pad(hour)}:${pad(minute)}`,
  };
}

/**
 * A minute rounded down to the step a scheduler offers.
 *
 * Both of these pick minutes from a list rather than letting one be typed —
 * TikTok in fives — so a time of 09:07 has to become one the list holds or
 * nothing is selected at all. Down rather than up, because a post is allowed
 * to be a moment early and a run spread an hour apart keeps its spacing
 * either way.
 */
export function roundMinute(at: number, step: number): number {
  const when = new Date(at);
  when.setSeconds(0, 0);
  when.setMinutes(Math.floor(when.getMinutes() / step) * step);
  return when.getTime();
}

/**
 * The only words this will ever press in a box that asks a question.
 *
 * Pressing Post is not always the last press. TikTok runs a copyright and
 * content check that takes about ten minutes, and pressing Post while it is
 * still going puts up “Continue to post?” — Cancel, or Post now. Facebook has
 * its own versions. Left unanswered the post never happens, and nothing on
 * the page that pressed the button says so: that is how a run once reported
 * “done” with the question still sitting on screen behind it.
 *
 * So the question is answered, going ahead, because that is what was asked
 * for: post it, without coming back to ask.
 *
 * The list lives here rather than beside the clicking because *which button
 * gets pressed* is the one decision in the browser half that can do real
 * damage — “Discard”, “Delete” and “Cancel” live in boxes shaped exactly like
 * this one — and it is the one part of that half which can be checked without
 * somebody's real account. Anything not matched here is left alone.
 */
export const CONFIRM_WORDS: RegExp[] = [
  /^post now$/i,
  /^publish now$/i,
  /^(post|publish|share|schedule) anyway$/i,
  /^continue( posting| to post)?$/i,
  /^schedule now$/i,
  /^confirm$/i,
  /^yes,? (post|publish|share|schedule|continue)\b.*$/i,
];

/**
 * Whether a button with this label is one of them.
 *
 * Ordered: the clicking tries the words in the order above, so a box holding
 * both “Post now” and a bare “Continue” gets the explicit one.
 */
export function wouldPress(label: string): boolean {
  const word = label.trim().replace(/\s+/g, " ");
  return CONFIRM_WORDS.some((words) => words.test(word));
}

/**
 * The words on a button that only closes a notice.
 *
 * Kept apart from CONFIRM_WORDS because the two are asked different
 * questions. A confirmation stands between a press and the post, and
 * pressing it agrees to something. These come *after*: Facebook ends a
 * successful upload with "Reel processing — once your reel finishes
 * processing, it will be published", and a Done button that does nothing
 * but shut the box. Nothing is agreed to by pressing one.
 *
 * It still matters that it gets pressed. A notice left open sits over the
 * composer, and the next video in the same run opens behind it.
 */
export const DISMISS_WORDS: RegExp[] = [
  /^done$/i,
  /^ok(ay)?$/i,
  /^got it$/i,
  /^close$/i,
  /^dismiss$/i,
  /^continue to (post|page)$/i,
];

/** Whether a button with this label is one of them. */
export function wouldDismiss(label: string): boolean {
  const word = label.trim().replace(/\s+/g, " ");
  return DISMISS_WORDS.some((words) => words.test(word));
}
