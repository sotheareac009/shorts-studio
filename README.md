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

## How long it takes

A 45-second Khmer video is a few minutes on an M-series Mac. The voice is the
slow part and runs one line at a time, because the engine is a single model on
one GPU; images are fetched four at a time while it works. The first line of a
session is much slower than the rest — that is the model warming up.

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
server/        API, Claude wrapper, voice and image adapters, render pipeline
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
