/**
 * The run itself: open the browser, post each video, say what happened.
 *
 * Sequential on purpose. Two of these at once would be two Chrome windows
 * fighting over one profile folder, and more to the point the person is meant
 * to be watching — one window doing one thing is something you can follow and
 * stop. A run of six posts is six minutes of watching a browser work, not an
 * afternoon.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { VIDEO_DIR } from "../config.ts";
import { browserFor, pageFor } from "./browser.ts";
import { postToFacebook } from "./facebook.ts";
import { captionFrom, WHERE, type Platform } from "./plan.ts";
import * as run from "./run.ts";
import { StepFailed } from "./steps.ts";
import { postToTikTok } from "./tiktok.ts";

export interface Ask {
  /** One video, and what it should say. */
  posts: {
    file: string;
    title: string;
    description: string;
  }[];
  platforms: Platform[];
  /** Epoch milliseconds per post index, or nothing to post them now. */
  times?: number[];
  /** Declare the video as AI-made where the platform asks. */
  aiLabel?: boolean;
}

/** A filename that is really a file in the library, and nothing else. */
function videoPath(file: string): string {
  if (!file || file.includes("/") || file.includes("..")) {
    throw new Error(`Not a filename: ${file}`);
  }
  const full = path.join(VIDEO_DIR, file);
  if (!existsSync(full)) throw new Error(`There is no ${file} in the library any more.`);
  return full;
}

/**
 * Open a platform's window so the person can sign in or switch account.
 *
 * Nothing is typed, clicked or read here. The window opens on the platform's
 * own home page and that is all — what happens in it is theirs.
 */
export async function openFor(platform: Platform): Promise<void> {
  const page = await pageFor(platform);
  await page.goto(WHERE[platform].home, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.bringToFront().catch(() => {});
}

export function startRun(ask: Ask): string {
  const targets = ask.posts.flatMap((post, index) =>
    ask.platforms.map((platform) => ({
      file: post.file,
      platform,
      caption: captionFrom(post.title, post.description, WHERE[platform].captionMax),
      at: ask.times?.[index],
    })),
  );

  const live = run.begin(targets);
  // Deliberately not awaited: the page gets the id now and watches the rest.
  void carryOut(ask, live.stop.signal).finally(() => run.finish());
  return live.id;
}

async function carryOut(ask: Ask, signal: AbortSignal): Promise<void> {
  const seen = run.current();
  if (!seen) return;

  run.say(
    `${seen.targets.length} to post, in a browser window. ` +
      `Leave it alone while it works — you can stop it any time.`,
  );

  // Platform by platform, not video by video: a window that is already on
  // TikTok posting its third video is a window that does not have to be
  // opened, signed in and navigated again.
  for (const platform of ask.platforms) {
    if (signal.aborted) break;
    const mine = seen.targets.filter((one) => one.platform === platform);
    if (!mine.length) continue;

    run.say(`── ${WHERE[platform].label} ──`);
    try {
      await browserFor(platform);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      run.say(`Could not open a browser for ${WHERE[platform].label}: ${why}`);
      for (const target of mine) {
        run.mark(target.file, platform, { state: "failed", why, step: "opening the browser" });
      }
      continue;
    }

    for (const target of mine) {
      if (signal.aborted) break;
      run.mark(target.file, platform, { state: "going", step: "starting" });

      const say = (line: string) => run.say(`  ${line}`);
      const step = (where: string) => run.mark(target.file, platform, { step: where });

      try {
        const filePath = videoPath(target.file);
        const page = await pageFor(platform);
        await page.bringToFront().catch(() => {});

        const done =
          platform === "tiktok"
            ? await postToTikTok({
                page,
                filePath,
                caption: target.caption,
                at: target.at,
                aiLabel: ask.aiLabel ?? true,
                say,
                step,
                signal,
              })
            : await postToFacebook({
                page,
                filePath,
                caption: target.caption,
                at: target.at,
                say,
                step,
                signal,
              });

        run.mark(target.file, platform, {
          state: done.sure ? "done" : "unsure",
          step: done.sure ? "done" : "no confirmation",
          why: done.note,
        });
        run.say(`  ${done.note}`);
      } catch (e) {
        if (signal.aborted) {
          run.mark(target.file, platform, { state: "stopped", step: "stopped" });
          break;
        }
        const failed = e instanceof StepFailed;
        const why = e instanceof Error ? e.message : String(e);
        run.mark(target.file, platform, {
          state: "failed",
          why,
          shot: failed ? (e as StepFailed).shot : undefined,
          tried: failed ? (e as StepFailed).tried : undefined,
        });
        run.say(`  Stopped at “${failed ? (e as StepFailed).step : "posting"}”: ${why}`);
        run.say("  The browser is left open where it stopped, so you can finish it by hand.");
      }
    }
  }

  run.say(signal.aborted ? "Stopped." : "Finished.");
}
