---
name: explainer-teaching
description: Make a 45–180 second lesson video that teaches one idea, rendered from code to MP4 with music. A board built up a piece at a time — each part drawn as it is named, an arrow to the next, a worked example with real values, the common mistake, and a recap of the whole thing at once. Use when someone wants to teach or explain a concept, a process, a formula or a piece of history — a lesson, tutorial, course or school video rather than a product demo.
---

# Teaching explainer

A lesson, not a demo. Nothing is being sold here: by the end the viewer has to **understand** something they did not understand at the start, and that is a different job from making a product look good. The whole trick is that the picture is *built* rather than shown — a diagram assembles a piece at a time, each piece arriving as it is named, so the viewer's eye is walked through the idea in the order the idea is built.

The other difference from the demo styles is **stillness**. A demo can move continuously because the viewer only has to be impressed. A learner has to read, and nobody reads a moving frame. Every step here ends in a hold where nothing moves at all, and those holds are the most important seconds in the video.

You write it as one HTML page that renders any frame from a time value, then render it to MP4 with motion blur and a soundtrack.

## Step 1: Get the brief (one message, then go)

Ask everything in **one** message, then work on your own. Only the subject is required; for anything left blank, decide yourself and say what you chose.

1. **Subject**: what is being taught, in a few sentences. A URL, a textbook page or a document is even better.
2. **What the viewer should be able to do** by the end, in one sentence (e.g. "work out compound interest on their own savings"). This is the spine of the whole video — everything that does not serve it is cut.
3. **Who is watching**, and what they already know: complete beginner, knows the basics, or already works with this. This decides what may be assumed and what must be built from nothing.
4. **Brand**: colours, fonts, logo file, or "none". If none, use the default palette below.
5. **Format**: 16:9 (1920×1080) or 9:16 (1080×1920). Default 16:9.
6. **Length**: default is given below for this style.
7. **Music**: their own track (a file path), or let you synthesise one. Default: synthesise.
8. **Direction** (optional): the examples or numbers to use, a curriculum to match, anything to avoid.

If they gave a URL or a document, read it before writing anything, and teach from it rather than from memory.

**Never invent facts — and here that is stricter than in any other style.** A product demo with a made-up number is marketing; a lesson with a made-up number teaches somebody something false, and a confidently drawn wrong diagram is worse than no video. Dates, formulas, mechanisms, causes, quantities and definitions come from the brief or the source, or they do not appear. Worked examples may use invented *inputs* (a savings amount, a sentence to parse) as long as the working done on them is real. If you are unsure of a step, teach the part you are sure of and say in your delivery note what you left out.

Also ask for (optional): the **3–7 steps** the idea breaks into, and the one mistake learners usually make. If they gave a source, take these from it.

Default length for this style: **90 seconds**. Range 45–180. Budget by length (drop optional sections first):

| Length | Steps | What fits |
|---|---|---|
| 45 s | 2–3, about 12 s each | one idea and one example |
| 60 s | 3, about 13 s each | the idea built up, one example |
| 90 s | 4, about 15 s each | the idea, a worked example, a recap |
| 120 s | 5, about 17 s each | adds the common mistake, or a second example |
| 180 s | 6–7, about 20 s each | adds why it works, and where it stops working |

A lesson does not get longer by holding things longer. It gets longer by **teaching more of the idea**: another step, the worked example done a second time with different numbers, the mistake, the edge case, where this is actually used. If the subject does not have that much in it, make the shorter video and say so.

## Step 2: Write the lesson, then build

### The structure

Write the script and beat sheet first: every line of on-screen text, which part of the board it builds, and its time; add the times up against the budget above. On-screen text is the only "voice", so it has to teach by itself.

**How the board and the camera fit together:** unlike the demo styles, scenes do **not** dissolve away. There is one board — the canvas the diagram is built on — and it persists for the whole video. The camera moves across it, pushing in on the piece being built and pulling back to show where that piece sits. The viewer builds a mental map by position, which is most of what makes a lesson stick.

1. **The question (0–6 s).** A lesson does not open with "Introducing". It opens on the thing the viewer cannot do yet: one short question (`Why does the same loan cost more over ten years?`), or a wrong answer shown plainly, or a result with no explanation under it. Plain canvas, small centred type, the camera easing in.
2. **What you will be able to do (≈4 s).** One line, in the viewer's words, not the subject's jargon. Then the camera pulls back to reveal the empty board — the shape of what is about to be built, as faint outlines or nothing at all.
3. **The steps (3–7, about 12–20 s each).** Each one is three parts, in this order, always:
   - **The claim.** One short sentence, small (about 32 px at 1080p), on the canvas. It fades in word by word. The camera pushes in until it spans about 70% of the frame, and the **one term being introduced gets a highlight**: a soft accent box sweeping left to right behind it.
   - **The build.** The board gains this step's piece, and it is *drawn*, not revealed: a box strokes itself in, its label arrives with it, an arrow draws from the piece before it to this one, a quantity counts up into its slot, a curve plots left to right. Everything that appears is named at the moment it appears. The camera rides the drawing, close enough that the new piece fills most of the frame.
   - **The hold.** Everything stops. No camera move, no drift, no shimmer, nothing animating anywhere, for **1.5–2 s**, with the finished piece in frame and its label readable. This is where the learning happens and it is the part every instinct will tell you to cut. Do not cut it.
4. **The worked example (always, from 60 s).** The same board, run with real values: the inputs land in their slots, the arrows light one at a time in the order the working goes, each intermediate value appears where it is produced, and the answer lands last and holds. Nothing new is introduced here — this is the idea already taught, moving.
5. **The common mistake (optional, from 120 s).** The wrong version of the board, in the "wrong" colour, held long enough to read, then corrected in place: the wrong piece slides out, the right one slides in, and the difference is what holds on screen. Never leave the wrong version as the last thing seen.
6. **The recap (always).** The camera pulls all the way back and, for the first time, the whole board is in frame at once. Each piece lights in the order it was taught, fast — about 0.4 s apart — while the line from step 2 comes back under it. This single shot is what the viewer will remember a week later.
7. **End card (3 s).** The one sentence they should leave with, in the centre; the subject name and any source small below.

### Rules that make it teach

- **Nothing appears unnamed, and nothing is named before it appears.** The shape and its label arrive together, in the same movement. A diagram that assembles and gets labelled afterwards makes the viewer read it twice.
- **The board persists.** No hard cuts, no dissolves between scenes, nothing wiped away. If the board must be cleared for a new section, pull back and show it being cleared, so the viewer knows it is gone on purpose.
- **Hold still while anything must be read for the first time.** No camera move, no motion anywhere in frame, while a new label, formula or number is being read. A moving frame is an unreadable frame, and this is the single rule that most separates a lesson from a demo.
- **One new idea per step.** If a step needs two, it is two steps. If that makes more steps than the budget allows, the video is too short for the subject — say so rather than doubling up.
- **Colour means something, or it is not used.** Choose at most two meanings and keep them for the whole video: typically accent = what the viewer gives, ink = what the idea does, and the second accent **only** for wrong / before / don't. Never colour something decoratively.
- **The viewer's words first.** A technical term appears once, in full, with the plain-language version beside it, and after that the plain one is used. `Compound interest — interest on the interest.`
- **Numbers are shown being made.** A result that simply appears is a claim; a result that counts up out of the two numbers above it is an explanation.
- **Type:** larger and plainer than the demo styles — a lesson is read, not skimmed. Title lines about 32 px at 1080p, labels about 24 px, nothing below 20 px. The brand font if known, otherwise Inter or Geist. Regular weight; bold only on the term being introduced.
- **Default palette:** warm paper `#FBF8F2`, ink `#1A1A1F`, secondary `#6E6E78`, rules and box borders `#DCD7CC`, accent `#2E6BFF`, highlight box = accent at 15–20% opacity, and `#E5484D` reserved for wrong / before. Drawn strokes look better slightly uneven: a 2–3 px round-cap line with a very small wobble reads as explained rather than printed.
- **Pacing:** the claim holds about 1 s after it lands, the build runs at a speed the eye can follow (an arrow draws over about 0.5 s, a count-up over about 0.8 s), and every step ends in its 1.5–2 s hold. A lesson that never stops moving teaches nothing.
- **Banned:** two new ideas on screen at once, text arriving while the camera moves, decorative motion during a hold, a diagram that is complete before it is explained, invented facts or numbers, emoji, bouncy easing, stock-photo backgrounds behind the board.

### Sound

Quieter and slower than the other styles, because it is competing with somebody thinking. A soft bed at 80–95 BPM — warm piano or rhodes, long notes, no drums at all under the steps — mixed low. Effects are small and only mark events: a light tick as each piece lands, a soft pen stroke as a line draws, a quiet chord when a step completes, a single clear chime at the recap. **During a hold, nothing plays but the bed**, and the bed drops a few dB there. Silence is part of the teaching.

## How the page must be built

One self-contained HTML file (inline CSS and JS; images only if the user supplied them). Draw with DOM + CSS transforms, SVG, or one full-screen canvas, whatever fits.

**The page contract**
- `window.VIDEO = {w, h, duration}` and `window.seek(t)`, a **pure function of time**: it sets every element for time `t` (seconds). No CSS transitions or animations, no `setTimeout`, no state carried from the previous frame. Any frame must render correctly on its own, in any order. Measuring layout inside `seek` (e.g. `offsetLeft`, `measureText`) is fine; it is deterministic.
- Randomness (grain, particles, noise in audio) comes from a seeded generator, never `Math.random`.
- Anything that needs a history (a camera that lags behind a moving object, a simulation) is **baked once at load**: step it from 0 to `duration` at 1/240 s, store the values, and have `seek` read them back with interpolation. For loops, start the simulation from the state the loop begins in (see the style's seam rule).
- **Loops:** `seek(t)` uses `t % duration`; effects that straddle the seam (a landing squash, a sound tail) are drawn or mixed at both ends.
- With `?render` in the URL: no controls, no preview scaling; the stage is exactly `w × h` at the top-left. Without it: the stage is scaled with CSS to fit the window and the preview controls are shown.
- **Fonts: embed them.** Download the woff2 files (Google Fonts or the brand's) and inline them as base64 `@font-face`, so the render never falls back silently. For a weight morph, use a variable font with a range (`wght@100..900`).
- **Layers:** give scene layers transparent backgrounds and let one stage background behind them provide the base colour, so a later layer never hides an earlier one by accident. Absolutely positioned text gets `white-space: nowrap`.
- **Speed:** large CSS `filter: blur()` and big blurred gradients are very slow to screenshot. Draw gradients and glows on a canvas once at load (or as an image) and move that.

**Helpers: paste these and build everything on them**

```js
// damped spring step response 0 -> 1. w = speed (8 slow, 14 normal, 22 snappy), z = damping (1 = no overshoot)
function spring(t, w = 14, z = 0.82) {
  if (t <= 0) return 0;
  if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
}
// a value that changes target many times, springing to each: track(start, [[time, value, w?, z?], ...]) -> f(t)
const track = (v0, keys) => t => { let v = v0, p = v0; for (const [tk, val, w, z] of keys) { v += (val - p) * spring(t - tk, w, z); p = val; } return v; };
// precise eased keyframes (best for camera moves): kf([[t0, v0], [t1, v1, easeFn?], ...]) -> f(t)
const kf = keys => t => { if (t <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) { const [a, va] = keys[i - 1], [b, vb, e = ease] = keys[i]; if (t <= b) return lerp(va, vb, e((t - a) / (b - a))); } return keys[keys.length - 1][1]; };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = x => (x = clamp(x), x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);   // easeInOutCubic
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp((t - a) / (b - a));      // 0..1 progress of t through [a, b]
const rng = s => () => (s = (s + 0x6D2B79F5) | 0, s = Math.imul(s ^ (s >>> 15), 1 | s), s ^= s + Math.imul(s ^ (s >>> 7), 61 | s), ((s ^ (s >>> 14)) >>> 0) / 4294967296);
```

- Typing: the visible string is `full.slice(0, n(t))` with a caret blinking from `t`. Count-ups: format `lerp(a, b, ease(seg(t, …)))`.
- A **camera** is a wrapper element with `transform: translate() scale() rotate()` driven by `kf` or `track`.

**Sound**
- `window.buildAudio(ctx)` schedules the whole soundtrack (music + effects) from time 0 on whatever `AudioContext` or `OfflineAudioContext` it is given, using the same timeline numbers as the visuals. Synthesise with oscillators, filtered noise (from a seeded buffer) and envelopes. If the user gave a music file, load it with `fetch` + `decodeAudioData`, set the beat grid to its tempo (measure it), and add only the effects on top.
- **Preview playback:** on the first play, render the soundtrack once into a buffer, then play from any scrubbed position. The clock drives `seek`:

```js
let buf, ac, src, startAt = 0, offset = 0, playing = false;
async function play() {
  ac ??= new AudioContext();
  if (!buf) { const off = new OfflineAudioContext(2, Math.ceil(48000 * VIDEO.duration), 48000); await buildAudio(off); buf = await off.startRendering(); }
  src = ac.createBufferSource(); src.buffer = buf; src.connect(ac.destination);
  src.start(0, offset % VIDEO.duration); startAt = ac.currentTime; playing = true;
}
function pause() { if (!playing) return; offset += ac.currentTime - startAt; src.stop(); playing = false; }
function now() { return playing ? (offset + ac.currentTime - startAt) % VIDEO.duration : offset; }
(function loop() { seek(now()); requestAnimationFrame(loop); })();   // the scrubber sets offset (pause, set, play)
```

- Put the beat sheet as a comment at the top of the script, opening with the
  words `BEAT SHEET` on its own line: one row per moment with its time, what
  happens, and which sound. Label it — anything reading the page afterwards
  to lay a voiceover over it finds the sheet by that word, and a lesson is
  the style most likely to be narrated.

## Step 3: Check, render, deliver

Setup once in the working folder: `npm i playwright`, then `npx playwright install chromium` if Chromium isn't installed yet; ffmpeg must be on the PATH. Save the script at the bottom of this file as `render.mjs`.

1. **Stills.** `node render.mjs lesson.html check.png --stills 0.5,1.2,…` with one time per row of the beat sheet (the sheet is at readable size, 3 per row). Look at it. Fix anything clipped, overlapping, unreadable, off-brand, badly framed or empty. Check again.
2. **Draft.** `node render.mjs lesson.html draft.mp4 30 1 4` (fast: 30 fps, no motion blur, 4 parallel workers; set the last number to the machine's core count). This is the **review copy**: send it to the user with the HTML and ask for changes before the final.
3. **Final.** `node render.mjs lesson.html lesson.mp4 60 4 8`. Motion blur multiplies render time by the subframe count; a 60 s final can take 20–60 minutes on a laptop, so say so before starting. It writes `lesson.mp4` (audio normalised to about −16 LUFS) and `lesson_silent.mp4`.
4. **Deliver** the HTML (they can scrub it live), the MP4s, and a short note: the beat sheet, what is placeholder, and what to change for a second version. Offer one alternative direction in a sentence.

```js
// render.mjs: turn a seek(t) page into an MP4 with motion blur and its own audio.
//   node render.mjs page.html out.mp4 [fps=60] [subframes=4] [workers=4]
//   node render.mjs page.html sheet.png --stills 0.5,1.2,3   (full-size contact sheet for checking)
// Optional: window.buildAudio(ctx) schedules the soundtrack on any (Offline)AudioContext.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , html, out, a3 = '60', a4 = '4', a5 = '4'] = process.argv;
if (!html || !out) { console.log('usage: node render.mjs page.html out.mp4 [fps] [subframes] [workers]'); process.exit(1); }
const run = (args) => new Promise((res, rej) => { const p = spawn('ffmpeg', args, { stdio: 'inherit' }); p.on('close', c => c ? rej(new Error('ffmpeg ' + c)) : res()); });
const url = pathToFileURL(path.resolve(html)).href + '?render';
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ args: ['--allow-file-access-from-files'], ...(proxy ? { proxy: { server: proxy } } : {}) });

// Read the size first, then open every page at exactly that size (pages that measure themselves on load stay correct).
const probe = await browser.newPage();
await probe.goto(url);
await probe.waitForFunction(() => window.VIDEO && typeof window.seek === 'function');
const V = await probe.evaluate(() => window.VIDEO);
await probe.close();

async function openPage() {
  const page = await browser.newPage({ viewport: { width: V.w, height: V.h }, deviceScaleFactor: 1 });
  await page.goto(url);
  await page.waitForFunction(() => window.VIDEO && typeof window.seek === 'function');
  // load every declared font, even ones only used by scenes hidden at t=0
  const bad = await page.evaluate(async () => {
    await Promise.all([...document.fonts].map(f => f.load().catch(() => {})));
    await document.fonts.ready;
    return [...document.fonts].filter(f => f.status !== 'loaded').map(f => f.family);
  });
  if (bad.length) console.warn('WARNING: fonts did not load (fallback in use):', [...new Set(bad)].join(', '), '- embed them as base64.');
  return page;
}
const shot = async (page, t) => { await page.evaluate(t => window.seek(t), t); return page.screenshot({ type: 'jpeg', quality: 95 }); };

if (a3 === '--stills') {
  const page = await openPage();
  const times = a4.split(',').map(Number), dir = out + '.frames';
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < times.length; i++) writeFileSync(`${dir}/${String(i).padStart(3, '0')}.jpg`, await shot(page, times[i]));
  await browser.close();
  const cols = Math.min(3, times.length), rows = Math.ceil(times.length / cols);
  await run(['-v', 'error', '-y', '-framerate', '1', '-i', `${dir}/%03d.jpg`, '-vf', `scale=${Math.min(960, V.w)}:-1,tile=${cols}x${rows}:padding=6:color=gray`, '-frames:v', '1', out]);
  rmSync(dir, { recursive: true });
  console.log('stills ->', out); process.exit(0);
}

const fps = +a3, sub = Math.max(1, +a4), workers = Math.max(1, +a5), N = Math.round(V.duration * fps);
const base = out.replace(/\.mp4$/, ''), silent = base + '_silent.mp4';
const vf = sub > 1 ? ['-vf', `tmix=frames=${sub},select='eq(mod(n\\,${sub})\\,${sub - 1})',setpts=N/(${fps}*TB)`] : [];
const t0 = Date.now(); let doneFrames = 0;
const per = Math.ceil(N / workers), segs = [];
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  const a = w * per, b = Math.min(N, a + per); if (a >= b) return;
  const seg = `${base}_seg${w}.mp4`; segs[w] = seg;
  const page = await openPage();
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps * sub), '-i', '-', ...vf,
    '-r', String(fps), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-preset', 'medium', seg], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = new Promise(r => ff.on('close', r));
  for (let f = a; f < b; f++) {
    for (let s = 0; s < sub; s++) {             // 180-degree shutter: sub-frames spread over half a frame
      const buf = await shot(page, (f + (sub > 1 ? (s / sub) * 0.5 : 0)) / fps);
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    }
    if (++doneFrames % 30 === 0) process.stdout.write(`\r${doneFrames}/${N} frames  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end(); await closed; await page.close();
}));
const list = base + '_segs.txt';
writeFileSync(list, segs.filter(Boolean).map(s => `file '${path.resolve(s)}'`).join('\n'));
await run(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
segs.filter(Boolean).forEach(s => rmSync(s)); rmSync(list);
console.log(`\nvideo -> ${silent}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

const page = await openPage();
const hasAudio = await page.evaluate(() => typeof window.buildAudio === 'function');
if (hasAudio) {
  const b64 = await page.evaluate(async (dur) => {
    const sr = 48000, ctx = new OfflineAudioContext(2, Math.ceil(sr * dur), sr);
    await window.buildAudio(ctx);
    const b = await ctx.startRendering(), L = b.getChannelData(0), R = b.getChannelData(b.numberOfChannels > 1 ? 1 : 0);
    const i16 = new Int16Array(L.length * 2);
    for (let i = 0; i < L.length; i++) { i16[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; i16[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
    const u8 = new Uint8Array(i16.buffer); let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }, V.duration);
  const pcm = base + '.pcm'; writeFileSync(pcm, Buffer.from(b64, 'base64'));
  await run(['-v', 'error', '-y', '-i', silent, '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pcm,
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', out]);
  rmSync(pcm); console.log('with audio ->', out);
}
await browser.close();
```
