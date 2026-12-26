# Shorts Studio

The video engine behind [Throughline](https://github.com/sotheareac009/text-to-speech-voice-generate). It turns an idea into a finished vertical video: shorts, batches, cartoons and explainers, in Khmer, English and other languages.

It runs on your own computer and uses:

| For | It uses |
|---|---|
| Scripts and animation | **Claude Code**, signed in with your own account. No API key. |
| Voice | The Throughline voice engine, on port 8008 |
| Pictures | Pollinations (your own key), or a local model |
| Final video | ffmpeg |

Your prompts go to Claude, and picture prompts go to Pollinations. Voices and finished videos stay on your computer unless you publish them.

## What you need

- A Mac with Apple Silicon and [Homebrew](https://brew.sh). It has not been tested on Windows.
- Throughline (`voice-clone-tts`), set up in the folder **next to** this one
- A Claude plan that includes Claude Code

## Install

```bash
brew install node ffmpeg@7
npm install -g @anthropic-ai/claude-code

git clone -b shorts-engine git@github.com:sotheareac009/shorts-studio.git
cd shorts-studio
npm install
cp .env.example .env
```

It must be `ffmpeg@7`: Homebrew's normal `ffmpeg` cannot draw captions.

Or skip `npm install` and the drawing kit below: in Throughline, open **Settings**, **Video engine**, and press **Install**. It gets the newest version, installs both and starts the engine. It needs Git, and installs Node when it is missing if the computer has winget (Windows) or Homebrew (Mac).

### Sign in to Claude

```bash
claude auth status
```

If it does not show your account, run `claude` once and sign in. If you already signed in with the Claude Code extension in VS Code, that sign-in is normally shared, but the `claude` command must still be installed.

### For cartoons

1. Install the drawing kit:

   ```bash
   cd kit/cartoon
   npm install
   npx playwright install chromium
   cd ../..
   ```

2. Add the skill. Ask the project owner for the `cartoon-audio-short` `SKILL.md`, and save it as:

   ```
   ~/.claude/skills/cartoon-audio-short/SKILL.md
   ```

3. Check that `python3` can make the sound:

   ```bash
   python3 -c "import numpy, scipy" && echo ready
   ```

   If it does not say `ready`, run `python3 -m pip install numpy scipy`. If that says *externally-managed-environment*, add `--break-system-packages` to the end.

## Run

1. Open Throughline and wait for **Engine ready**.
2. Start this engine:

   ```bash
   npm run dev
   ```

3. Go back to Throughline and open Shorts, Batch, Cartoon or Explainer.

The engine is at `http://127.0.0.1:8787`. The same command also opens a small web page at `http://localhost:5173`; you don't need it when you use Throughline.

> **Don't save files in `server/` while a video is being made.** `npm run dev` restarts the engine on every save, and that stops the video.

## Settings (`.env`)

| Name | What it is |
|---|---|
| `POLLINATIONS_API_KEY` | Your key for full-size pictures. Without it, pictures are small and enlarged. |
| `POLLINATIONS_MODEL` | Which picture model to buy from |
| `CLAUDE_MODEL` | Which Claude model does the work, for example `sonnet` |
| `VOICE_STUDIO_URL` | Where the voice engine is. Normally leave it. |
| `PORT` | Leave it at `8787`: Throughline looks for the engine there. |

Never commit or share `.env`.

## Check your changes

```bash
npm run check
```

This needs `voice-clone-tts` next to this folder, with its Python set up.

## Where things are

| Path | What |
|---|---|
| `server/` | The engine |
| `kit/cartoon/` | The cartoon drawing and sound kit |
| `kit/cutout/` | The 2D animation drawing kit. It sets itself up the first time; it needs `brew install cairo pkgconf` |
| `data/videos`, `data/cartoons`, `data/explainers` | Finished videos |
| `data/cast/`, `data/cast-2d/` | Your cartoon characters, and your 2D ones |
| `data/accounts/` | Signed-in Facebook and TikTok browsers. **Private: never share.** |
| `data/work/` | Unfinished work. Resume needs it, and so does remaking a cartoon in another language. |

`data/` is never sent to GitHub.

## More

- [How it works](docs/HOW-IT-WORKS.md): engineering notes
- The full user guide is in the Throughline project: `docs/GUIDE.md`
