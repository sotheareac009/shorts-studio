# Cartoon kit

Everything needed to turn a voiceover and its script into a vertical animated cartoon short: flat bean-head
characters drawn on canvas cards, standing in a 3D world with ink outlines, painted textures, depth of field and
gliding cameras. 1080x1920, 30 fps, exactly as long as the voice.

## Why this exists

The `cartoon-audio-short` skill installed on this machine describes a `kit/` folder that ships inside the skill —
`setup.sh`, `timing.py`, `render.mjs`, `audio.py`, `mix.py`, `finish.sh`, a vendored three.js and the character
library. **That folder is not in the installed plugin**; only `SKILL.md` is. So the skill's Stage 4 could not run.

This kit replaces it. The engine is the real one: the MIT-licensed source of *The Bridge That Fell for a Song*
from [mromidev/claude-animated-shorts](https://github.com/mromidev/claude-animated-shorts) — the world, the cast,
the ink pass, the lens blur, the grade, the synthesis library. That project renders through Remotion; the host
here (`web/main.ts`) does the same job in a plain page, so a frame costs one function call in a headless browser
instead of a React render inside a bundler, and the tools around it are written to the contract `SKILL.md` sets
out. `LICENSE.upstream` is the upstream MIT licence.

## What is upstream and what is not

| Path | Where it comes from |
|---|---|
| `web/{build,cardshade,cast,grade,ink,lensblur,lights,paint,shade,story,toon,world}.ts` | upstream, unchanged except one line in `world.ts`: Remotion's `staticFile` is now a path under `web/assets` |
| `audio/{dsp,instruments,sfx_gen}.py` | upstream: the synthesis library (`write_wav` turns a hot stem down instead of clipping it) |
| `audio/key_sfx.py`, `audio/laughs/` | written here: laughs, slapstick and weather, and the `Cues` table that keeps story effects apart from background ones |
| `audio/example/` | upstream: the bridge short's own score, effects and mix, kept as a worked example |
| `STYLE_BIBLE.md` | upstream: the script and visual formula measured from 20 reference shorts |
| `web/{main.ts,index.html}` | written here: the host that replaces Remotion |
| `tools/*` and `audio/{audio,mix}.py` | written here, to the contract in `SKILL.md` |

The 26 Kenney prop models the bridge world decorates itself with are not in the upstream repository and are not
here. The world catches each missing one and leaves that prop out; the renderer says how many were missing and
carries on. A story that needs props puts its own `.glb` files in `web/assets/`.

## Making a short

```bash
bash tools/setup.sh ~/shorts/my-short        # copy the kit into a project; links three.js and Playwright
cd ~/shorts/my-short
python3 tools/timing.py voice.mp3 script.txt --out work     # when each line is spoken -> work/phrases.json
# write work/PLAN.md, then the story in web/story.ts and the world in web/world.ts
npm run bundle
node tools/render.mjs stills/a 5,40,120 --scale 0.5         # look check first, never render blind
bash tools/sheet.sh stills/a stills/sheet_a.jpg
python3 audio/audio.py --work work --out .                  # music.wav + hits.wav + sfx.wav
python3 audio/mix.py voice.mp3 music.wav sfx.wav            # levels them under the voice; finds hits.wav itself
node tools/render.mjs frames 0-$((N-1))                     # RESUME=1 to continue an interrupted render
bash tools/finish.sh "My Short"                             # encode, loudness, freeze/black QA
```

About 3 s a frame at 540x960 and 10-12 s at 1080x1920, on CPU WebGL. A 25 s short is roughly two hours.

## Requirements

Node 22+, Python 3 with numpy and scipy, and an ffmpeg that runs. The tools find ffmpeg themselves and ignore a
broken one, since a broken Homebrew build aborts in the dynamic linker rather than failing politely. three.js,
`postprocessing`, esbuild and Playwright are installed in this folder; `setup.sh` links them into a project, so
making a short needs no network.
