> Engineering notes: why things work the way they do. To run the engine, start with the [README](../README.md). "Voice Studio" is the old name of the Throughline app.

# Shorts Studio

An idea becomes a vertical faceless short: 1080×1920 H.264 with burned-in
captions, a voiceover and a music bed. It works in Khmer as well as English.

Everything expensive happens on this machine. The only things that leave it are
the prompt sent to your own Claude Code account and the image prompts sent to
Pollinations. No audio, no video and no finished file is uploaded anywhere.

```
idea ──► Claude Code CLI ──► script + captions
                              │
                              ├─► Voice Studio (VoxCPM2) ──► narration
                              ├─► Pollinations ──────────► one picture per scene
                              └─► ffmpeg ────────────────► Ken Burns, captions,
                                                            ducked music, MP4
```

## What does which job

| Job | What it uses |
|---|---|
| Niches and scripts | **Claude Code CLI**, headless (`claude -p`). Uses the account you are already signed in to — there is no API key anywhere in this app. |
| Voiceover | **Your Voice Studio engine** on `127.0.0.1:8008`. Every voice it has, including ones you cloned, appears in the picker. |
| Scene images | **Pollinations**, `microsoft/mai-image-2.6-flash` by default at 1088×1920, cropped to 1080×1920. |
| Everything after that | **ffmpeg**, locally. |

## Setup

**1. ffmpeg with libass.** Not any ffmpeg: Homebrew's current `ffmpeg` formula
is built *without* libass, so it cannot burn subtitles at all. Install one that
can — it is keg-only and will not disturb the ffmpeg you already have:

```bash
brew install ffmpeg@7
```

The app finds it by itself, and says so plainly at startup if it cannot.

**2. Claude Code, signed in.**

```bash
claude --version     # must print a version
claude               # once, to sign in, if you never have
```

**3. Voice Studio running.** Open the Voice Studio app and wait for *Engine
ready*, or run its engine directly:

```bash
cd ../voice-clone-tts/python && .venv-voxcpm/bin/python server.py
```

**4. Keys.** Copy `.env.example` to `.env` and fill in what you have:

```
POLLINATIONS_API_KEY=sk_...        # without one, images are 576×1024 and upscaled
POLLINATIONS_MODEL=microsoft/mai-image-2.6-flash
VOICE_STUDIO_URL=http://127.0.0.1:8008
CLAUDE_MODEL=sonnet
PORT=8787
```

## What images cost

A Pollinations key spends **Pollen** from your wallet, about **0.03 per
image** at 1088×1920 (measured against a live balance, not the gateway's own
estimate), so a ten-scene video is roughly 0.3 Pollen. The **Images** line at
the top of the page reads your live balance and says how many images it buys —
check it before a render rather than after.

Three things worth knowing:

* **An empty wallet does not ruin a render.** Scenes fall back to the free
  endpoint, which still returns a real photograph — but at 576×1024, upscaled,
  with a `pollinations.ai` watermark in the corner. Top up to remove both.
* **Re-rendering the same script is free.** Pollinations caches by prompt,
  seed and model, so a second render of an unchanged scene is served from
  cache at full size and costs nothing. Editing the image prompt is what makes
  it a new image.
* **Pictures are made before the voice**, on purpose. The voice is minutes of
  work on your GPU; the pictures are seconds of waiting on a server. If no
  picture can be made at all, the render stops there and says so, instead of
  spending the voice and handing you a video of flat colour.

**5. Run it.**

```bash
npm install
npm run dev          # web on http://localhost:5173, API on 8787
```

## Using it

1. **Find a niche** (optional) — broad interest, platform, and "live web
   research" if you want Claude to go and look rather than remember. Click any
   idea to drop it into step 2.
2. **Write the script** — idea, length, tone, language. Everything that comes
   back is editable: title, each scene's narration and image prompt, order,
   caption, hashtags, music mood.
3. **Voice, visuals & captions** — which of your voices reads it, how it is
   directed, image style, caption style and position, music volume.
4. **Render** — a live log, then the video, the MP4 and the .srt. Past renders
   are listed underneath; "Load script" puts an old script back in the editor.

## Several languages at once

A render takes a `languages` list beside the script's own `language`. The
script is written once and *retold* in each of the others — same scenes, same
order, same pictures — so the run produces one video per language, each with
its own narration, captions, title, caption and hashtags.

`language` and `languages` are separate questions: the first says what the
script in hand is written in, the second says which videos are wanted. A
Khmer script asked for in English alone makes one English video and no Khmer
one. When the script's own language *is* in the list it goes first, because
it needs no retelling and therefore draws the pictures the rest borrow.

Duplicates are dropped, "Khmer" and "ខ្មែរ" count as the same language, and
six is the most one run will make. A language that fails is recorded and the
rest carry on. See `server/retell.ts` and `server/languages.ts`.

A render also takes `scripts`, a script per language. When one is there for a
language it is used as it stands, because it has already been read and
possibly edited on the page; retelling here is the fallback for a caller that
sends only one, such as a batch. `POST /api/retell` ( `{script, from, to}` )
is the same retelling on its own, which is how the page has every language to
show before a render starts.

Each line is given the seconds its original occupies and a budget for that
many seconds at the target language's rate (`speakingRate` in `prompts.ts`),
so a retold video comes out about as long as the original. The budget is
guidance: a scene holds its picture for as long as its line takes, so going
over costs length, never sync.

`/api/batch` takes the same list, and runs every idea in every language — ten
ideas in two languages is twenty videos, with the pictures still drawn once
per idea.

## How long it takes

A 45-second Khmer video is a few minutes on an M-series Mac. The voice is the
slow part and runs one line at a time, because the engine is a single model on
one GPU; images are fetched four at a time while it works. The first line of a
session is much slower than the rest — that is the model warming up.

An extra language does not double that. Drawing is most of a render and
happens once, so each language after the first costs a retelling (one Claude
call) plus its own narration — roughly a quarter of the first video's time.

## Posting to Facebook and TikTok

YouTube lets somebody upload to their own channel on the strength of their own
sign-in, so Voice Studio does that with an API call. Neither of these two
will: both gate uploading behind an app review with a business verification
behind it, which is a project rather than a button. So the engine opens a real
browser window and drives the page a person would use.

The window is visible on purpose. It is the account's owner watching their own
account being posted to, they can stop it at any point, and — the part that
matters — **switching to the right Page or account happens in that window, by
hand.** Nothing here chooses it.

```
POST /api/social/open      open a window to sign in, or to switch account
POST /api/social/publish   { posts, platforms, times?, aiLabel? } -> { runId }
GET  /api/social/run       how it is going, asked for about once a second
POST /api/social/stop      stop at the next moment it can
POST /api/social/forget    delete the browser profile, session and all
```

**Signing in happens once.** One browser profile per platform under
`data/accounts/`, kept between runs — deliberately not under `data/work`,
which is scratch that every render writes to and deletes, and which anyone
tidying up would reasonably empty. A profile left in there is a session
somebody loses for no reason they can see. (A profile from before the folder
moved is carried over the first time that platform is used.)

Three things protect that session:

- **The same browser every time.** The real Chrome where this machine has one,
  Playwright's own Chromium where it does not — and whichever it was is
  written down beside the profile and kept. A profile signed in under Chrome
  and later opened under Chromium is a different browser as far as these sites
  are concerned, and the usual result is being signed out. If the browser it
  was made with has since gone, that is said plainly rather than quietly
  signing somebody out.
- **Stale locks are cleared.** Chrome keeps a singleton lock in the profile so
  two copies cannot share it, and a Chrome that was killed rather than closed
  leaves it behind. The next launch then fails with "profile appears to be in
  use", which looks exactly like being signed out. The engine tracks every
  window it opens, so a lock with no window is always stale and is removed.
- **"Signed in" means it.** Read from the platform's own session cookie while
  a window is open, not from the folder existing — the folder is made the
  first time a window opens, and claiming "signed in" for a browser sitting on
  a login page would be a lie. The last true answer is remembered for when the
  window is shut.

The only thing that deletes a session is **Forget** on the panel.

**Captions are pasted, never typed.** Both uploaders use a rich-text editor,
and typing sends one key event per character. Khmer is not one character per
letter — a syllable is a consonant with subscripts stacked under it and vowel
signs around it — and an editor handed those as separate keystrokes drops and
reorders them. A caption went out reading `អនកកលឿនបំផុត` where it should have
read `អ្នកកំពុងហោះលឿនបំផុត`, and nothing in the log said so, because as far as
the run was concerned the caption had been written. A paste is one event
carrying the whole string, so there is nothing to drop; the clipboard first, a
paste event handed straight to the editor second, typing last. Whichever is
used, the box is read back and compared with the whitespace ignored, and a
caption that lost letters stops the post instead of going out broken.

**Facebook's composer is a three-step wizard with no file input.** Create →
Edit → Share. The Media card has an **Add Video** button and nothing behind
it: the input is made when the button is pressed, and pressing it opens the
computer's own file dialog, which Playwright takes over. Next stays greyed out
as a `div` with `aria-disabled` until the upload finishes — which is both the
trap (it is visible, and `isEnabled` says nothing about a div) and the signal
worth waiting on. The description and the Page are on the first step;
scheduling and the button that publishes are on the last, so the composer is
walked forward until a publish button appears rather than to a counted number
of steps.

Buttons people read are hunted by **the word they show** — `buttonSaying` —
and the Next button took three goes to get right, each failure worth keeping
in view:

- By accessible name: two matches, and the first was the Thumbnail card's
  carousel arrow, labelled "Next" and showing nothing. It was pressed four
  times and the composer never left the first step.
- By CSS `:text-is("Next")`: no matches at all. That pseudo-class matches the
  *smallest* element holding the text, and the word is not on the button —
  it is on a span three levels inside it. So the span matched and the button
  never did.
- By what the button shows, taking the *first* match: on the Share step that
  is a choice in the Scheduling options strip — "Share now", "Schedule",
  "Save as draft" — and not the footer action underneath it. Pressing a
  choice that is already chosen does nothing, says nothing, and reads as
  having published.
- By what the button shows, taking the one **lowest on the screen**, and
  waiting for it to be pressable: the footer. The thing that finishes a form
  sits at the foot of the page; the same word above it is a label or a
  setting. Order in the markup does not tell them apart and neither does
  anything else the page says — only position does.

Arrival at the last step is **the absence of a Next button**, never the
appearance of a word like "Share". The step strip reads "Create · Edit ·
Share" on every step, so looking for that word meant deciding, on the first
step, that there was nowhere left to go — and then pressing a step label
three different ways. Next means exactly one thing: there is a step after
this one. An icon shows nothing and is out; a wrapper
  around the word is still the button.

A press that changes nothing on the page is also treated as a failure there
and then, rather than repeated — the first run blamed the publish button for
a Next that was never the right Next.

**A press is not finished until something moves.** A click that lands on the
right element and does nothing is the worst failure here: from the outside it
is identical to success — the run says it pressed publish, the site says
nothing, and the reel is still in the composer. So `pressFirmly` clicks, and
if nothing has moved it presses Enter, then Space: a `div` with `role=button`
is activated by those too, and sites bind them separately from a click. Each
way gets a long look first, so a slow publish is never pressed twice.
"Something moved" means gone, greyed out, a new dialog or a new address —
generous on purpose, since none of those happen on their own. Three dead
presses is a failure with a picture, not a shrug.

**A notice is closed, not left.** Facebook ends a successful upload with a
"Reel processing" box whose Done button does nothing but shut it. Harmless
to leave, until the next video in the same run opens the composer behind it.
`DISMISS_WORDS` is kept apart from `CONFIRM_WORDS` because the two answer
different questions — a confirmation agrees to something, a notice agrees to
nothing — and both lists are tested in each direction.

Nothing waits on the person. "Waiting for Facebook to say it posted" is the
site being watched, not a confirmation being asked for.

**Pressing Post is not always the last press.** TikTok runs a copyright and
content check for about ten minutes after an upload, and pressing Post while
it is still going puts up "Continue to post?" — Cancel, or Post now. Facebook
has its own versions. An unanswered question posts nothing, and nothing on the
page that pressed the button says so: a run once reported *done* with the
question still on screen behind it. So the question is answered, going ahead,
without coming back to ask.

Which buttons may be pressed is a short list of exact words in `plan.ts` —
`CONFIRM_WORDS`, tested both ways — because "Discard", "Delete" and "Cancel"
live in boxes the same shape, sitting right next to the button that is wanted,
and being wrong there costs the video rather than a retry. Anything the list
does not match is left alone. When several boxes are open the newest is
answered first: a confirmation is drawn on top of whatever asked for it, and
Facebook's composer is itself a dialog with its own Publish button in it.

**A post is only *done* when the site says so.** Waiting takes the strongest
signal available — the composer being left for a list of posts, the site's own
words, in that order — and if neither arrives the target ends as `unsure`
rather than `done`, with a screenshot and "check the account" on the panel in
amber. Pressing the button is not the same as having posted, and a panel that
cannot tell the difference should say which one it means.

**The selectors will break.** These are pages the engine does not own, and
both companies rewrite them whenever they like. So no step is written as one
selector that has to work: each is a hunt — a plain name for the thing wanted
and a list of ways to find it, accessible roles and visible words first, which
are what the site has to keep for its own users. When a hunt fails it says
which step, what it wanted, every way it tried and writes a screenshot to
`data/work/social/shots/`, and leaves the browser open where it stopped so the
post can be finished by hand. That is a one-line fix rather than a mystery.

Scheduling uses each platform's own scheduler, so the schedule outlives this
app being open. Their published windows disagree with each other and change —
TikTok is generally described as 15 minutes to 10 days, Facebook as 20 minutes
to somewhere between a month and 75 days — so `plan.ts` holds those as advice
the panel shows and the engine warns about, never as a refusal. The platform's
own date picker is the authority.

Everything that decides *what will be typed* lives in `server/social/plan.ts`
and is tested; `facebook.ts` and `tiktok.ts` only type it. That line is
deliberate: the browser half cannot be tested without somebody's real account.

## How the narration is judged

"The voice sounds inconsistent" is not something anyone can act on, and three
goes at the explainer's narration were each argued from one person's ear.
`server/explainer/measure.ts` ends that:

```
tsx server/explainer/measure.ts data/explainers/<id>.mp4
```

It reports the pauses and compares them against a real voiceover picked out
as the thing to sound like. The surprise was which number mattered:

|                  | reference | ours |
|------------------|-----------|------|
| pause, median    | 0.40s     | 0.47s |
| pause, spread    | **0.11s** | **0.55s** |
| longest pause    | 0.76s     | 1.89s |
| pauses over 0.7s | 1 in 67   | 13 in 29 |
| talking          | 86%       | 70% |

The median was fine. *Every pause being a different length* is what a listener
hears as unsteady. The narration rules had been sent the wrong way by reading
a 0.42s median as too short and asking for "at least a second, and prefer a
second and a half" — a gap nobody counts, which is how one film ended up with
pauses from 0.19s to 1.89s. They now ask for four tenths of a second and the
same four tenths every time.

Speed is deliberately **not** copied from the reference. Transcribed, it is
English read at 19.4 characters a second; this app's English voice reads at
about 14 and its Khmer at about 15, and those numbers are not comparable.
Writing to a stranger's rate would only force takes to be played fast to fit.
What is worth copying is how steady it is — 2.1 characters a second of
variation across 43 phrases — and that is bought in the voice, by rolling a
take again when it comes back off the pace.

## Khmer

- The script model returns each line already cut into caption-sized `chunks`.
  Khmer writes words without spaces, so nothing downstream could do this: a
  space-based splitter would put a whole sentence on screen at once.
- Caption timing is measured in grapheme clusters, not code units, so
  "ខ្មែរ" counts as the one syllable a reader sees rather than five.
- Captions are drawn with **Kantumruy Pro** (OFL, bundled in `assets/fonts`),
  passed to libass with `fontsdir`. Noto Sans Khmer is kept in the same folder
  as a fallback for anything Kantumruy does not cover. The interface uses the
  same face for Khmer, scoped by `unicode-range` so English stays in the
  system font.
- **Pop + highlight** keeps the whole phrase on screen and colours the word
  being spoken, moving along the line — not one word at a time in isolation.
- Scene length is planned at about **16 Khmer characters per second**, measured
  from this voice engine.

## Where things are

```
data/videos/   finished <slug>_<id>.mp4, .srt and .json, newest 300 kept
data/work/     one folder per render, deleted when it succeeds
assets/fonts/  Noto Sans Khmer + its licence
data/accounts/ one signed-in browser profile per platform, kept between runs
data/work/social/shots/  screenshots of a page where a posting run stopped
server/        API, Claude wrapper, voice and image adapters, render pipeline
server/social/ Facebook and TikTok, posted by driving a real browser
src/           the web app
```

## When something is wrong

The status pills at the top are read live from this machine. If one is red,
hover it: the message says what to do, not just what failed.

| Message | What to do |
|---|---|
| `…has no libass, so captions cannot be burned` | `brew install ffmpeg@7` |
| `Nothing is answering at http://127.0.0.1:8008` | Open Voice Studio and wait for *Engine ready* |
| `The Claude Code CLI is not on PATH` | Install it, then run `claude` once to sign in |
| `Voice Studio is still loading its model` | Wait — the first load reads about 5 GB from disk |
| An image scene came out a plain gradient | Pollinations failed three times; the render carried on rather than losing the voice work |
