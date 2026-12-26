/**
 * The API. Everything heavy happens on this machine; nothing leaves it except
 * the script prompt (to your own Claude account) and the image prompts.
 */

import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyMultipart from "@fastify/multipart";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env, readConfig, CARTOON_DIR, EXPLAINER_DIR, MOTION_DIR, PICTURE_DIR, PROMO_DIR, VIDEO_DIR, WORK_DIR } from "./config.ts";
import { whyNotUsable, wasMade, whereIs } from "./deliver.ts";
import { askJson } from "./llm.ts";
import { NicheSchema, researchPrompt, type Script } from "./prompts.ts";
import { listVoices, speak } from "./voiceStudio.ts";
import * as queue from "./jobs.ts";
import * as library from "./library.ts";
import * as films from "./motion/library.ts";
import * as social from "./social/plan.ts";
import * as browser from "./social/browser.ts";
import * as socialRun from "./social/run.ts";
import * as post from "./social/post.ts";
import * as socialShots from "./social/steps.ts";
import * as filmStyles from "./motion/styles.ts";
import * as explainers from "./explainer/run.ts";
import * as cartoons from "./cartoon.ts";
import { allowanceNow } from "./skill.ts";
import { usageNow } from "./usage.ts";
import { batchesIn, pageOf, sameList, sameShort } from "./paging.ts";
import { framesSoFar, spentSoFar } from "./cartoonCost.ts";
import * as runs from "./runs.ts";
import { fillInCosts } from "./shortCost.ts";
import * as unfinishedCartoons from "./cartoonResume.ts";
import * as cartoonLists from "./cartoonBatch.ts";
import { coverFilm } from "./cover.ts";
import * as cartoonPreview from "./cartoonPreview.ts";
import { canDrawWide, makeWide } from "./cartoonWide.ts";
import { revoice, voicesNow, type RevoiceAsk, type VoicesNow } from "./cartoonRevoice.ts";
import { formulaUses } from "./cartoonInUse.ts";
import { ownList, removeOwn, saveOwn, picturesIn, suggestOwn, withOwn, withSaved, type SuggestAsk } from "./cartoonOwn.ts";
import { forgetVideo, placeForVideo, thinkOfIdeas, type IdeasAsk } from "./cartoonIdeas.ts";
import { checkShortIdeas, shortIdeasMade, thinkOfShorts, type ShortIdeasAsk } from "./shortIdeas.ts";
import { castList, castMatches, removeCast, renameCast, searchCast } from "./castStore.ts";
import { DEFAULT_CHARACTER } from "./cartoonCast.ts";
import { keepPicture } from "./cartoonPromo.ts";
import { SCRIPT_TYPES } from "./scriptType.ts";
import { styleOf } from "./cutoutLook.ts";
import * as waitingOnTheLimit from "./cartoonWatch.ts";
import { narrate, type VoiceRequest } from "./explainer/voice.ts";
import { retime } from "./explainer/retime.ts";
import { renderMotion, type MotionRenderRequest } from "./motion/render.ts";
import * as work from "./work.ts";
import { type RenderRequest } from "./render.ts";
import { pickIdeas, readPrepared, type BatchRequest } from "./batch.ts";
import { pickLanguages } from "./languages.ts";
import { retell } from "./retell.ts";
import { dub, type DubRequest } from "./dub.ts";
import * as pictures from "./picture.ts";
import { write as writeScript } from "./script.ts";
import * as scenes from "./scenes.ts";
import { localReady } from "./images.ts";
import { createWriteStream, existsSync, statSync } from "node:fs";
import { pipeline as streamTo } from "node:stream/promises";

const app = Fastify({ logger: false, bodyLimit: 2 << 20 });

/**
 * Allow the desktop app's webview to call this.
 *
 * Voice Studio's window is served from `tauri://localhost`, which is a
 * different origin from `http://127.0.0.1:8787` however local both are, so
 * every request from it — including the EventSource that follows a render —
 * needs these headers. The voice engine allows the same for the same reason.
 * Nothing here listens on anything but the loopback address.
 */
app.addHook("onRequest", async (request, reply) => {
  reply.header("access-control-allow-origin", "*");
  reply.header("access-control-allow-headers", "content-type");
  reply.header("access-control-allow-methods", "GET,POST,DELETE,OPTIONS");
  if (request.method === "OPTIONS") return reply.code(204).send();
});

await mkdir(VIDEO_DIR, { recursive: true });
await mkdir(WORK_DIR, { recursive: true });
await mkdir(PICTURE_DIR, { recursive: true });
await mkdir(MOTION_DIR, { recursive: true });
await mkdir(EXPLAINER_DIR, { recursive: true });
await mkdir(CARTOON_DIR, { recursive: true });

// Finished videos are served straight from where they were written.
await app.register(fastifyStatic, { root: VIDEO_DIR, prefix: "/videos/" });
// Pictures drawn on this machine, served from where they were written.
await app.register(fastifyStatic, {
  root: scenes.SCENE_DIR,
  prefix: "/scenes/",
  decorateReply: false,
});
await app.register(fastifyStatic, {
  root: PICTURE_DIR,
  prefix: "/pictures/",
  decorateReply: false, // the first static plugin already added sendFile
});
// Motion films, in their own folder for their own reasons — see config.
await app.register(fastifyStatic, {
  root: MOTION_DIR,
  prefix: "/motion/",
  decorateReply: false,
});
// Explainers the skill wrote, and the pages they were rendered from.
await app.register(fastifyStatic, {
  root: EXPLAINER_DIR,
  prefix: "/explainers/",
  decorateReply: false,
});
// Pictures of what cartoons promote.
await mkdir(PROMO_DIR, { recursive: true });
await app.register(fastifyStatic, {
  root: PROMO_DIR,
  prefix: "/promo/",
  decorateReply: false,
});
// Cartoon shorts, and the voiceover each one was cut to.
await app.register(fastifyStatic, {
  root: CARTOON_DIR,
  prefix: "/cartoons/",
  decorateReply: false,
});
// A picture of the page where a posting run stopped, so what went wrong can
// be seen rather than guessed at. Written only by the social module.
await mkdir(socialShots.SHOT_DIR, { recursive: true });
await app.register(fastifyStatic, {
  root: socialShots.SHOT_DIR,
  prefix: "/social-shots/",
  decorateReply: false,
});
// A video to dub arrives as an upload; 600 MB is more than any short needs.
await app.register(fastifyMultipart, { limits: { fileSize: 600 * 1024 * 1024, files: 1 } });

/** A platform name that is really one of ours. */
const isPlatform = (name: unknown): name is social.Platform =>
  name === "facebook" || name === "tiktok";

/** Turn any thrown thing into one sentence a person can act on. */
function problem(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return message.replace(/\s+/g, " ").slice(0, 600);
}

// `batchScripts`: this engine makes a batch from scripts the page has already shown.
app.get("/api/config", async () => ({ ...(await readConfig()), batchScripts: true }));

app.get("/api/voices", async (request, reply) => {
  const { q } = request.query as { q?: unknown };
  try {
    const all = await listVoices();
    if (typeof q !== "string" || !q.trim()) return all;
    // By name first, then by group and what the voice is like.
    const about = all.map((voice) => ({ voice, name: voice.label, appearance: `${voice.group} ${voice.blurb ?? ""}` }));
    return { items: searchCast(about, q.slice(0, 200)).map(({ voice }) => voice) };
  } catch (e) {
    return reply.code(503).send({ error: problem(e) });
  }
});

app.post("/api/research", async (request) => {
  const body = request.body as { interest?: string; platform?: string; web?: boolean };
  return {
    workId: work.start(() =>
      askJson(
        researchPrompt(body.interest ?? "", body.platform ?? "TikTok", !!body.web),
        NicheSchema,
        { web: !!body.web, timeoutMs: body.web ? 900_000 : 300_000 },
      ),
    ),
  };
});

app.post("/api/script", async (request, reply) => {
  const body = request.body as {
    idea?: string;
    seconds?: number;
    tone?: string;
    language?: string;
  };
  if (!body.idea?.trim()) return reply.code(400).send({ error: "No idea to write about." });
  const ask = {
    idea: body.idea.trim(),
    // Up to five minutes. Past ninety seconds the script is written in
    // parts rather than in one reply — see script.ts.
    seconds: Math.min(300, Math.max(15, Number(body.seconds) || 45)),
    tone: body.tone?.trim() || "Clear and confident",
    language: body.language?.trim() || "English",
  };
  return {
    workId: work.start(() => writeScript(ask)),
  };
});

/** Ideas to choose a short from. A video to get them from is sent where the cartoons' are. See shortIdeas.ts. */
app.post("/api/shorts/ideas", async (request, reply) => {
  let ask: ShortIdeasAsk;
  try {
    ask = checkShortIdeas(request.body);
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  return { workId: work.start(() => thinkOfShorts(ask)) };
});

app.get("/api/shorts/made", async () => ({ ideas: await shortIdeasMade() }));

/**
 * The same script, said in another language — see retell.ts.
 *
 * Its own route rather than only a step inside a render, because the page
 * shows every language's script before anything is rendered: a retelling you
 * cannot read is a retelling you cannot fix, and fixing it afterwards means
 * rendering twice.
 */
app.post("/api/retell", async (request, reply) => {
  const body = request.body as { script?: Script; from?: string; to?: string };
  if (!body?.script?.scenes?.length) return reply.code(400).send({ error: "No script to say again." });
  const to = body.to?.trim();
  if (!to) return reply.code(400).send({ error: "No language to say it in." });
  const { script } = body;
  return {
    workId: work.start(() => retell(script, body.from?.trim() || "English", to)),
  };
});

/** How a slow call is collected. See `work.ts`. */
app.get("/api/work/:id", async (request, reply) => {
  const { id } = request.params as { id: string };
  const found = work.get(id);
  if (!found) return reply.code(404).send({ error: "That request is no longer being tracked." });
  if (found.status === "error") return reply.code(502).send({ error: found.error });
  return { status: found.status, result: found.result };
});

/** Put a slow call down, take it up again, or stop it for good. */
app.post("/api/work/:id/pause", async (request, reply) => {
  const found = work.pause((request.params as { id: string }).id);
  if (!found) return reply.code(404).send({ error: "That request is no longer being tracked." });
  return { status: found.status };
});
app.post("/api/work/:id/resume", async (request, reply) => {
  const found = work.resume((request.params as { id: string }).id);
  if (!found) return reply.code(404).send({ error: "That request is no longer being tracked." });
  return { status: found.status };
});
app.delete("/api/work/:id", async (request) => {
  work.drop((request.params as { id: string }).id);
  return { ok: true };
});

/** A couple of seconds of a voice, so one can be chosen by ear. */
app.post("/api/voice-preview", async (request, reply) => {
  const body = request.body as { voice?: string; text?: string; style?: string; pace?: string };
  const file = path.join(WORK_DIR, `preview-${Date.now()}.wav`);
  try {
    await speak(body.text?.slice(0, 220) || "This is how this voice sounds.", file, {
      voice: body.voice || "female",
      style: body.style ?? "",
      pace: body.pace ?? "natural",
      mastering: "broadcast",
    });
    return reply.type("audio/wav").send(await (await import("node:fs/promises")).readFile(file));
  } catch (e) {
    return reply.code(503).send({ error: problem(e) });
  }
});

app.post("/api/render", async (request, reply) => {
  const body = request.body as RenderRequest & {
    languages?: string[];
    scripts?: { language: string; script: Script }[];
  };
  if (!body?.script?.scenes?.length) return reply.code(400).send({ error: "No script to render." });
  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  // Names from the page become paths here, checked, or not at all.
  let images: (string | undefined)[] | undefined;
  if (body.images?.length) {
    if (body.images.length !== body.script.scenes.length) {
      return reply.code(400).send({
        error: "The pictures do not match the script — draw the images again.",
      });
    }
    try {
      // Checked here and handed on by name: a path is no use to a note that
      // outlives this request.
      await scenes.resolve(body.images);
      images = body.images;
    } catch (e) {
      return reply.code(400).send({ error: problem(e) });
    }
  }
  // A destination is checked here, not when the render ends: a mistyped folder
  // found twenty minutes later is twenty minutes of GPU spent on a video that
  // did not land where it was asked to go.
  if (body.saveTo?.trim()) {
    const why = await whyNotUsable(body.saveTo);
    if (why) return reply.code(400).send({ error: why });
  }
  // One language or several, the same handler and the same job: with one
  // the runner is a thin wrapper around the render this route always did,
  // and with several it renders the script again per language over the same
  // pictures. See languages.ts.
  const languages = pickLanguages(body.languages, body.language ?? "");
  const { images: _names, ...ask } = body;
  const job = runs.launch(runs.shortRun({ ...ask, languages }, images));
  return { jobId: job.id, languages: languages.length };
});

/**
 * Dub an uploaded video into another language.
 *
 * The file is streamed to disk rather than held in memory: a minute of 1080p
 * is tens of megabytes, and the pipeline wants a path anyway.
 */
/**
 * A list of ideas, a video each — see batch.ts.
 *
 * Separate from `/api/render` rather than a flag on it: that route renders a
 * script the page has already written and is holding, and this one is given
 * no scripts at all. Sharing them would mean one handler where half the body
 * is meaningless whichever way it is called.
 */
app.post("/api/batch", { bodyLimit: 12 << 20 }, async (request, reply) => {
  const { prepared, ...body } = (request.body ?? {}) as Partial<BatchRequest> & { prepared?: unknown };
  const ideas = pickIdeas(body.ideas);
  if (!ideas.length) return reply.code(400).send({ error: "No ideas to make videos from." });
  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  const ask = {
    ...body,
    ideas,
    // The same bounds the one-video route holds a length to.
    seconds: Math.min(300, Math.max(15, Number(body.seconds) || 45)),
    tone: body.tone?.trim() || "Clear and confident",
    language: body.language?.trim() || "English",
    languages: pickLanguages(body.languages, body.language?.trim() || "English"),
  } as BatchRequest;
  // Worth even more here than on one video: a bad folder would cost the whole
  // list rather than one render. See the same check on /api/render.
  if (ask.saveTo?.trim()) {
    const why = await whyNotUsable(ask.saveTo);
    if (why) return reply.code(400).send({ error: why });
  }
  let ready: Awaited<ReturnType<typeof readPrepared>>;
  try {
    ready = await readPrepared(prepared, ideas.length);
  } catch (e) {
    return reply.code(400).send({ error: problem(e) });
  }
  const wanted = ideas.length * ask.languages!.length;
  const job = runs.launch(runs.batchRun(ask, `${wanted} video${wanted > 1 ? "s" : ""}`, ready));
  return { jobId: job.id, ideas: ideas.length, languages: ask.languages!.length };
});

/* ── Shorts and batches put down part way ──────────────────────────────── */

app.get("/api/runs", async (request) => ({
  items: await runs.waiting((request.query as { kind?: string }).kind),
}));

/** Carry on. Answers with what it was, so the page can put it back on screen. */
app.post("/api/runs/:id/resume", async (request, reply) => {
  const run = await runs.read((request.params as { id: string }).id);
  if (!run) return reply.code(404).send({ error: "There is nothing left to carry on with." });
  if (runs.isActive(run.id)) return reply.code(409).send({ error: "It is already being made." });
  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  if (run.request.saveTo?.trim()) {
    const why = await whyNotUsable(run.request.saveTo);
    if (why) return reply.code(400).send({ error: why });
  }
  // Asked twice at once, the second is told so: nothing waits after this.
  if (runs.isActive(run.id)) return reply.code(409).send({ error: "It is already being made." });
  const job = runs.launch(run);
  return { jobId: job.id, run };
});

/** Throw the rest away. The videos it finished stay in the library. */
app.delete("/api/runs/:id", async (request, reply) => {
  try {
    await runs.discard((request.params as { id: string }).id);
    return { ok: true };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.post("/api/dub", async (request, reply) => {
  const upload = await request.file();
  if (!upload) return reply.code(400).send({ error: "No video was uploaded." });

  const fields = upload.fields as Record<string, { value?: string } | undefined>;
  const field = (name: string, fallback: string) =>
    (fields[name]?.value ?? fallback).toString();

  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });

  await mkdir(path.join(WORK_DIR, "uploads"), { recursive: true });
  const safe = upload.filename.replace(/[^\w.\- ]+/g, "_").slice(-80) || "upload.mp4";
  const source = path.join(WORK_DIR, "uploads", `${Date.now()}-${safe}`);
  await streamTo(upload.file, createWriteStream(source));
  if (upload.file.truncated) {
    return reply.code(413).send({ error: "That video is larger than 600 MB." });
  }

  const body: DubRequest = {
    source,
    spokenIn: field("source", "auto"),
    language: field("language", "Khmer"),
    voice: {
      key: field("voice", "male"),
      style: field("style", ""),
      pace: field("pace", "natural"),
      mastering: field("mastering", "broadcast"),
    },
    keepMusic: field("keepMusic", "true") !== "false",
    model: field("model", "openai/whisper-small.en"),
  };

  const job = queue.create(safe.replace(/\.[^.]+$/, ""), (id, log, signal) =>
    dub(body, id, log, signal),
  );
  return { jobId: job.id };
});

/**
 * The live log, as Server-Sent Events.
 *
 * Whatever the job has already said is replayed first, so opening this halfway
 * through a render shows the whole story and not just the end of it.
 */
app.get("/api/jobs/:id/events", async (request, reply) => {
  const { id } = request.params as { id: string };
  const job = queue.get(id);
  if (!job) return reply.code(404).send({ error: "No such job." });

  // The CORS headers are repeated here on purpose. `reply.raw.writeHead` goes
  // straight to the socket and knows nothing about the headers Fastify is
  // holding for this reply, so the ones set in the onRequest hook never reach
  // the wire for this route. Without them a cross-origin EventSource — which
  // is exactly what the desktop app is — is blocked by the browser, the render
  // runs to completion on this side, and the window waits for a stream that
  // was never allowed to open.
  reply.raw.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "access-control-allow-origin": "*",
  });

  const send = (event: string, data: unknown) => {
    reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  for (const line of job.lines) send("log", { line, progress: job.progress });
  send("status", { status: job.status });
  if (job.status === "done" && job.result) send("done", job.result);
  if (job.status === "error") send("error", { error: job.error });

  const unsubscribe = queue.subscribe(id, send);
  // Proxies and browsers drop a stream that says nothing for a minute; a long
  // image fetch can easily be that quiet.
  const beat = setInterval(() => reply.raw.write(": beat\n\n"), 20_000);
  request.raw.on("close", () => {
    clearInterval(beat);
    unsubscribe();
  });
  return reply;
});

/** What a film has taken so far, step by step, for the log of one being made. */
app.get("/api/spent", async (request) => {
  const { work } = request.query as { work?: string };
  const [spent, frames] = await Promise.all([spentSoFar(String(work ?? "")), framesSoFar(String(work ?? ""))]);
  return { ...(spent ?? { steps: [] }), frames };
});

/** The page asked for, or everything when none was. */
const paged = <T,>(all: T[], query: unknown) => pageOf(all, query) ?? { items: all };

app.get("/api/jobs", async (request) => {
  const all = await library.list();
  await fillInCosts(VIDEO_DIR, all).catch(() => undefined);
  const page = pageOf(all, request.query);
  if (!page) return all;
  // With its other languages, which may well be on another page.
  return { ...page, items: page.items.map((item) => ({ ...item, sisters: sameShort(item, all) })) };
});

/** The batches that were made, newest first: enough of each to list it. */
app.get("/api/batches", async (request) => {
  const all = batchesIn(await library.list()).map(({ id, created, videos }) => ({
    id,
    created,
    videos: videos.map((one) => ({
      id: one.id, file: one.file, title: one.title, language: one.language, seconds: one.seconds, idea: one.request?.idea,
    })),
  }));
  return paged(all, request.query);
});

/** One of them with everything in it, to open it again. */
app.get("/api/batches/:id", async (request, reply) => {
  const { id } = request.params as { id: string };
  const all = await library.list();
  const one = batchesIn(all).find((batch) => batch.id === id);
  if (!one) return reply.code(404).send({ error: "The videos of that batch are no longer in the library." });
  await fillInCosts(VIDEO_DIR, one.videos).catch(() => undefined);
  return one;
});

/**
 * Where a finished file actually is on disk.
 *
 * The desktop app needs this because a webview cannot be asked to download a
 * file: WKWebView ignores the `download` attribute, so an anchor pointing at a
 * 15 MB video navigates the app's own window to it instead. With the path, the
 * app can show the file in Finder, which is what a person wants anyway.
 */
app.get("/api/videos/:file/path", async (request, reply) => {
  const { file } = request.params as { file: string };
  // Only ever a plain filename inside the videos directory.
  if (file.includes("/") || file.includes("..")) {
    return reply.code(400).send({ error: "Bad filename." });
  }
  const full = path.join(VIDEO_DIR, file);
  if (!existsSync(full)) return reply.code(404).send({ error: wasMade(full) ? "This video was moved or renamed in your folder, so the app cannot find it." : "No such file." });
  return { path: await whereIs(full) };
});


/* ── Pictures ────────────────────────────────────────────────────────────
 *
 * One picture from one line of text. It is a job rather than a plain request
 * because a picture takes about forty seconds and WKWebView gives up on a
 * request at sixty, and because it has to queue behind a render using the
 * same GPU.
 */
app.get("/api/pictures", async (request) => ({
  sizes: Object.entries(pictures.SIZES).map(([key, s]) => ({
    key,
    label: s.label,
    width: s.w,
    height: s.h,
  })),
  model: env.imageModel,
  steps: env.imageSteps,
  // Whether the model is actually installed, not merely configured.
  ready: localReady(),
  ...paged(await pictures.list(), request.query),
}));

app.post("/api/picture", async (request, reply) => {
  const body = request.body as pictures.PictureRequest;
  if (!body?.prompt?.trim()) return reply.code(400).send({ error: "Type what you want drawn." });
  const job = queue.create(
    body.prompt.trim().slice(0, 70),
    (_id, log, signal) => pictures.draw(body, log, signal),
  );
  return { jobId: job.id };
});


/**
 * A poster: real type at an exact size, the model used only for a background.
 */
app.post("/api/poster", async (request, reply) => {
  const body = request.body as Parameters<typeof pictures.drawPoster>[0];
  if (!body?.heading?.trim()) return reply.code(400).send({ error: "A poster needs a heading." });
  const job = queue.create(
    body.heading.trim().slice(0, 70),
    (_id, log, signal) => pictures.drawPoster(body, log, signal),
  );
  return { jobId: job.id };
});


/**
 * A picture to put on a poster — a product shot, a screenshot, a logo.
 *
 * Kept in the work folder rather than the gallery: it is an ingredient, not
 * something made here. The name it is given is ours, never the uploaded one,
 * so a crafted filename cannot reach outside the folder.
 */
app.post("/api/upload", async (request, reply) => {
  const upload = await request.file();
  if (!upload) return reply.code(400).send({ error: "No file was uploaded." });
  const kind = (upload.mimetype || "").toLowerCase();
  const sound = kind.startsWith("audio/") || kind === "application/ogg";
  if (!kind.startsWith("image/") && !sound) {
    return reply.code(400).send({ error: "That is neither a picture nor a sound file." });
  }
  const ext = sound
    ? kind.includes("mpeg") || kind.includes("mp3")
      ? "mp3"
      : kind.includes("wav")
        ? "wav"
        : kind.includes("aac") || kind.includes("mp4") || kind.includes("m4a")
          ? "m4a"
          : "ogg"
    : kind.includes("png")
      ? "png"
      : kind.includes("webp")
        ? "webp"
        : "jpg";
  const dir = path.join(WORK_DIR, "uploads");
  await mkdir(dir, { recursive: true });
  const full = path.join(dir, `${randomUUID().replace(/-/g, "").slice(0, 16)}.${ext}`);
  await streamTo(upload.file, createWriteStream(full));
  if (upload.file.truncated) {
    return reply.code(413).send({ error: "That image is too large." });
  }
  return { path: full };
});


/* ── Scene pictures, made before the video ───────────────────────────────
 *
 * The three steps of making a video are now three requests: write the
 * script, draw its pictures, then render. The middle one exists so a picture
 * that disappoints can be redrawn on its own, instead of being discovered in
 * a finished video that took half an hour.
 */
app.post("/api/scene-images", async (request, reply) => {
  const body = request.body as { script?: Script; style?: string; project?: string };
  if (!body?.script?.scenes?.length) return reply.code(400).send({ error: "No script yet." });
  const config = await readConfig();
  if (!config.images.ok) return reply.code(503).send({ error: config.images.detail });
  const project = /^[0-9a-f]{16}$/.test(body.project ?? "") ? body.project! : scenes.newProject();
  const job = queue.create(
    `Pictures for ${body.script.title}`.slice(0, 70),
    async (_id, log, signal, step) => {
      const shots = await scenes.drawAll(project, body.script!, body.style ?? "", log, signal, step);
      return { project, shots };
    },
  );
  return { jobId: job.id, project };
});

/** One scene again, with a different seed or a changed description. */
app.post("/api/scene-image", async (request, reply) => {
  const body = request.body as {
    project?: string;
    index?: number;
    prompt?: string;
    style?: string;
    seed?: number;
  };
  if (!/^[0-9a-f]{16}$/.test(body?.project ?? "")) {
    return reply.code(400).send({ error: "Draw the images first." });
  }
  if (!body?.prompt?.trim()) return reply.code(400).send({ error: "That scene has no description." });
  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0 || index > 199) {
    return reply.code(400).send({ error: "No such scene." });
  }
  const job = queue.create(`Scene ${index + 1} again`, (_id, log, signal) =>
    scenes.drawOne(
      body.project!,
      index,
      body.prompt!.trim(),
      body.style ?? "",
      body.seed,
      log,
      signal,
    ),
  );
  return { jobId: job.id };
});


/** One scene spoken on its own, so it can be heard before the whole render. */
app.post("/api/scene-voice", async (request, reply) => {
  const body = request.body as {
    project?: string;
    index?: number;
    text?: string;
    voice?: scenes.VoiceSettings;
  };
  // A project is made here when there is not one yet. Speaking a line must
  // not require having drawn pictures first: they are two independent stages
  // and either can be done on its own, or neither.
  const project = /^[0-9a-f]{16}$/.test(body?.project ?? "")
    ? body.project!
    : scenes.newProject();
  if (!body?.text?.trim()) return reply.code(400).send({ error: "That scene has no words." });
  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0 || index > 199) {
    return reply.code(400).send({ error: "No such scene." });
  }
  const config = await readConfig();
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  const v = body.voice;
  const job = queue.create(`Scene ${index + 1} spoken`, (_id, log) =>
    scenes.speakOne(project, index, body.text!.trim(), {
      key: v?.key || "male",
      style: v?.style ?? "",
      energy: Number(v?.energy ?? 3),
      pace: v?.pace || "natural",
      mastering: v?.mastering || "broadcast",
      speed: Number(v?.speed ?? 1),
    }, log),
  );
  return { jobId: job.id, project };
});

/** Where a picture is on disk, so the app can show it in Finder. */
app.get("/api/pictures/:file/path", async (request, reply) => {
  const { file } = request.params as { file: string };
  if (file.includes("/") || file.includes("..")) {
    return reply.code(400).send({ error: "Bad filename." });
  }
  const full = path.join(PICTURE_DIR, file);
  if (!existsSync(full)) return reply.code(404).send({ error: "No such file." });
  return { path: full };
});

app.delete("/api/pictures/:id", async (request) => {
  const { id } = request.params as { id: string };
  return { removed: await pictures.remove(id) };
});

/**
 * Stop something that is running.
 *
 * Separate from DELETE on purpose: that one also removes the finished video,
 * which is the last thing anyone wants from a button pressed a moment after
 * the render finished.
 */
app.post("/api/jobs/:id/cancel", async (request) => {
  const { id } = request.params as { id: string };
  return { cancelled: queue.cancel(id) };
});

/**
 * Put something down for now.
 *
 * The same stop underneath — the work is killed either way and everything
 * already on disk survives either way — but the pipeline writes down where it
 * got to and why, so the page can offer it back instead of reporting an hour
 * of drawing as a failure. Cartoons, shorts and batches do; for anything else
 * it behaves as a cancel with a kinder word on it.
 */
app.post("/api/jobs/:id/pause", async (request) => {
  const { id } = request.params as { id: string };
  return { paused: queue.cancel(id, "pause") };
});

app.delete("/api/jobs/:id", async (request) => {
  const { id } = request.params as { id: string };
  queue.cancel(id);
  const removed = await library.remove(id);
  return { removed };
});

/* ── Motion films ─────────────────────────────────────────────────────────
 *
 * The other kind of video: no pictures, no image model, no GPU — a page in a
 * headless browser, photographed frame by frame. It keeps its own folder and
 * its own list, so nothing here can reach the Shorts library.
 */
app.get("/api/motion/videos", async () => films.list());

app.post("/api/motion", async (request, reply) => {
  const body = request.body as MotionRenderRequest;
  if (!body?.script?.scenes?.length && !body?.idea?.trim()) {
    return reply.code(400).send({ error: "Type what the video is about." });
  }
  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  const name = body.script?.title ?? body.idea?.trim().slice(0, 70) ?? "motion";
  const job = queue.create(name, (id, log, signal) => renderMotion(body, id, log, signal));
  return { jobId: job.id };
});

/* Saved styles: a film that came out right, kept as the house style. */
app.get("/api/motion/styles", async () => filmStyles.list());

app.post("/api/motion/styles", async (request, reply) => {
  const body = request.body as { name?: string; look?: string; design?: unknown };
  if (!body?.name?.trim()) return reply.code(400).send({ error: "Give the style a name." });
  if (!body.look || !body.design) return reply.code(400).send({ error: "Nothing to save yet." });
  try {
    return await filmStyles.save(body as Parameters<typeof filmStyles.save>[0]);
  } catch (e) {
    return reply.code(400).send({ error: problem(e) });
  }
});

app.delete("/api/motion/styles/:name", async (request) => {
  const { name } = request.params as { name: string };
  return filmStyles.remove(decodeURIComponent(name));
});

app.get("/api/motion/videos/:file/path", async (request, reply) => {
  const { file } = request.params as { file: string };
  if (file.includes("/") || file.includes("..")) {
    return reply.code(400).send({ error: "Bad filename." });
  }
  const full = path.join(MOTION_DIR, file);
  if (!existsSync(full)) return reply.code(404).send({ error: "No such file." });
  return { path: full };
});

app.delete("/api/motion/videos/:id", async (request, reply) => {
  const { id } = request.params as { id: string };
  return (await films.remove(id)) ? { ok: true } : reply.code(404).send({ error: "No such film." });
});

/* ── Explainers ───────────────────────────────────────────────────────────
 *
 * The one part of this engine that does not draw anything: Claude Code is
 * given the brief, a folder and the motion-graphics skills, and writes the
 * animation itself. See server/explainer/run.ts for what it is allowed to do.
 */
app.get("/api/explainers", async (request) => ({
  styles: Object.entries(explainers.STYLES).map(([key, s]) => ({ key, ...s })),
  ...paged(await explainers.list(), request.query),
}));

app.post("/api/explainer", async (request, reply) => {
  const body = request.body as explainers.ExplainerRequest;
  if (!body?.idea?.trim()) return reply.code(400).send({ error: "Say what the video is about." });
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  const job = queue.create(body.idea.trim().slice(0, 70), async (id, log, signal) => {
    const made = await explainers.runExplainer(body, id, log, signal);
    // The voice, in the same job, so one button gives a finished video.
    if (!body.voiceover?.voice?.key) return made;
    // A lesson has already spoken it, and drew its picture to the voice
    // rather than the other way round — see lesson/render.ts. Everything else
    // is drawn first and spoken after, which is what follows.
    if (body.style === "explainer-lesson") return made;
    log("");
    log(`Now the ${body.voiceover.language} voice…`);
    return narrate({ ...body.voiceover, id: made.id }, id, log, signal);
  });
  return { jobId: job.id };
});

app.post("/api/explainer/brief", async (request, reply) => {
  const body = request.body as { idea?: string; format?: string };
  if (!body?.idea?.trim()) return reply.code(400).send({ error: "Type the idea first." });
  const { idea } = body;
  return { workId: work.start(() => explainers.suggest(idea, body.format ?? "9:16")) };
});

/**
 * A voice over an explainer that is already finished.
 *
 * The frames do not change — this writes a narration against the beat sheet
 * the video was built from, speaks it in one of your voices, and mixes it
 * over the sound the video already has.
 */
app.post("/api/explainer/:id/voice", async (request, reply) => {
  const { id } = request.params as { id: string };
  const body = request.body as Partial<VoiceRequest>;
  if (!body?.voice?.key) return reply.code(400).send({ error: "Pick a voice first." });
  const config = await readConfig();
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  const job = queue.create(`voice: ${id}`, (jobId, log, signal) =>
    narrate({ ...body, id, voice: body.voice! } as VoiceRequest, jobId, log, signal),
  );
  return { jobId: job.id };
});

/**
 * The same film at a different speed.
 *
 * Not a re-write: the page it was drawn from is kept, and every frame of it
 * is a function of time, so the animation is simply sampled on a different
 * clock. No model is involved.
 */
app.post("/api/explainer/:id/retime", async (request, reply) => {
  const { id } = request.params as { id: string };
  const body = request.body as { speed?: number };
  const speed = Number(body?.speed);
  if (!Number.isFinite(speed) || speed <= 0) {
    return reply.code(400).send({ error: "Say how much faster or slower." });
  }
  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  const job = queue.create(`${speed}x: ${id}`, (jobId, log, signal) =>
    retime({ id, speed }, jobId, log, signal),
  );
  return { jobId: job.id };
});

/** The narration a voiced explainer was made from, for editing. */
app.get("/api/explainer/:id/narration", async (request, reply) => {
  const { id } = request.params as { id: string };
  if (id.includes("/") || id.includes("..")) {
    return reply.code(400).send({ error: "Bad name." });
  }
  const file = path.join(EXPLAINER_DIR, `${id}.json`);
  if (!existsSync(file)) return reply.code(404).send({ error: "No such explainer." });
  try {
    const saved = JSON.parse(await (await import("node:fs/promises")).readFile(file, "utf8")) as {
      narration?: { at: number; say: string }[];
    };
    return { lines: saved.narration ?? [] };
  } catch {
    return { lines: [] };
  }
});

app.get("/api/explainers/:file/path", async (request, reply) => {
  const { file } = request.params as { file: string };
  if (file.includes("/") || file.includes("..")) {
    return reply.code(400).send({ error: "Bad filename." });
  }
  const full = path.join(EXPLAINER_DIR, file);
  if (!existsSync(full)) return reply.code(404).send({ error: "No such file." });
  return { path: full };
});

/* ── Cartoons ─────────────────────────────────────────────────────────────
 *
 * An idea, a script, a voice, and a 3D toon world animated to that voice.
 * The script and the voice happen here; the animation is handed to the
 * cartoon-audio-short skill, working in the render kit under kit/cartoon.
 * See server/cartoon.ts.
 */

/*
 * How much of the five-hour allowance is gone.
 *
 * Read rather than estimated: the CLI reports the live window inside every
 * run, so this is the last reading anything on this engine saw, or the last
 * time /api/usage below asked for one. See server/allowance.ts.
 */
/** The plan's own limits, for the whole account. Free to ask; see server/usage.ts. */
app.get("/api/usage", async () => usageNow());

app.get("/api/allowance", async () => {
  const now = await allowanceNow();
  return now
    ? { used: now.used, resets: now.resets, at: now.at }
    : { used: null, resets: null, at: null };
});

app.get("/api/cartoons", async (request) => {
  // The two kinds of film have a page each. Unasked, it is the cartoons.
  const style = styleOf(request.query as { style?: string });
  const all = (await cartoons.list()).filter((one) => styleOf(one) === style);
  const { with: open } = request.query as { with?: string };
  return {
    // So the page can tell this from an engine that knows only the older kinds.
    style,
    shortest: cartoons.SHORTEST,
    longest: cartoons.longestFor({ style }),
    ...paged(all, request.query),
    // Two things the page needs from the whole library, not the ten on show:
    // what the newest measured film cost, and the rest of the open one's list.
    lastSpent: all.find((one) => one.spent?.percent !== undefined && !one.spent.spannedReset)?.spent,
    sameList: open ? sameList(open, all) : undefined,
  };
});

app.get("/api/cartoons/made", async (request) => ({
  ideas: await cartoons.ideasMade(styleOf(request.query as { style?: string })),
}));

/** The types of script there are. The page asks, because an engine from before them would ignore the choice. */
app.get("/api/cartoon/script-types", async () => ({ types: SCRIPT_TYPES }));

/** The script on its own, so it can be read and edited before anything is spoken. */
app.post("/api/cartoon/script", async (request, reply) => {
  const sent = request.body as cartoons.CartoonRequest;
  if (!sent?.idea?.trim()) return reply.code(400).send({ error: "Say what the cartoon is about." });
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  let body: cartoons.CartoonRequest;
  try {
    body = await withSaved(withOwn(sent));
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
  return { workId: work.start(() => cartoons.writeScript(body)) };
});

/** A video to get ideas from. It is only looked at once ideas are asked for. */
app.post("/api/cartoon/ideas/video", async (request, reply) => {
  const upload = await request.file();
  if (!upload) return reply.code(400).send({ error: "No video was sent." });
  const { id, file } = await placeForVideo();
  try {
    await streamTo(upload.file, createWriteStream(file));
  } catch (e) {
    await forgetVideo(id);
    return reply.code(400).send({ error: problem(e) });
  }
  if (upload.file.truncated) {
    await forgetVideo(id);
    return reply.code(413).send({ error: "That video is larger than 600 MB." });
  }
  return { video: id };
});

/** Ideas to choose from, within the chosen formula. See cartoonIdeas.ts. */
app.post("/api/cartoon/ideas", async (request, reply) => {
  const sent = (request.body ?? {}) as IdeasAsk;
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  let body: IdeasAsk;
  try {
    body = await withSaved(withOwn(sent));
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
  return { workId: work.start(() => thinkOfIdeas(body)) };
});

/** The story formulas somebody wrote. */
app.get("/api/formulas", async () => ({ items: await ownList() }));

/** A new one, or with an id the changes to one. */
app.post("/api/formulas", async (request, reply) => {
  try {
    return await saveOwn(request.body);
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

/** One written from an idea, to fill the form with. Nothing is saved. */
app.post("/api/formulas/suggest", { bodyLimit: 12 << 20 }, async (request, reply) => {
  const body = request.body as SuggestAsk;
  try {
    const pictures = picturesIn(body ?? {});
    if (typeof body?.idea !== "string" || (!body.idea.trim() && !pictures.length))
      return reply.code(400).send({ error: "Say what kind of story you want, or add a picture." });
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  // Without the voices the page picks them itself.
  const voices = await listVoices().catch(() => []);
  return { workId: work.start(() => suggestOwn(body, voices)) };
});

/**
 * The formulas of the cartoons asked for since the engine started. One that is
 * only being spoken has no note yet for `formulaUses` to find.
 */
const askedWith = new Map<string, string[]>();
const beingMade = (formula: string) =>
  [...askedWith].flatMap(([job, formulas]) => {
    const one = formulas.includes(formula) ? queue.get(job) : undefined;
    return one && (one.status === "queued" || one.status === "running") ? [one.title] : [];
  });

/** Not while a cartoon that is not finished was asked for with it. */
app.delete("/api/formulas/:id", async (request, reply) => {
  const { id } = request.params as { id: string };
  const uses = [...new Set([...beingMade(id), ...(await formulaUses(id))])];
  if (uses.length)
    return reply.code(409).send({
      error: `A cartoon that is not finished uses this formula: ${uses.slice(0, 3).map((one) => `“${one}”`).join(", ")}${uses.length > 3 ? ` and ${uses.length - 3} more` : ""}. Finish it or throw it away first.`,
    });
  try {
    await removeOwn(id);
    return { ok: true };
  } catch (e) {
    return reply.code(404).send({ error: (e as Error).message });
  }
});

/** Every character that has been drawn, to choose from. The usual man is not in it. */
app.get("/api/cast", async (request) => {
  const { q } = request.query as { q?: unknown };
  const all = await castList(styleOf(request.query as { style?: string }));
  if (typeof q !== "string" || !q.trim()) return { items: all };
  const text = q.slice(0, 200);
  // The usual man is not in the list, so whether he was meant is said apart.
  return {
    items: searchCast(all, text),
    usual: castMatches({ name: DEFAULT_CHARACTER, appearance: "The usual look" }, text),
  };
});

app.get("/api/cast/:id/image", async (request, reply) => {
  const { id } = request.params as { id: string };
  const style = styleOf(request.query as { style?: string });
  const usual = style === "cutout" ? cartoonPreview.usualFlatFrame : style === "toon3d" ? cartoonPreview.usualRoundFrame : cartoonPreview.usualFrame;
  const frame = id === "usual" ? await usual() : await cartoonPreview.castFrame(id).catch(() => null);
  if (!frame) return reply.code(404).send({ error: "There is no picture of that character." });
  return reply.type("image/png").header("cache-control", "no-cache").send(frame);
});

/** Give a character a name, or another one. */
app.post("/api/cast/:id", async (request, reply) => {
  const { id } = request.params as { id: string };
  try {
    return await renameCast(id, ((request.body ?? {}) as { name?: unknown }).name);
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.delete("/api/cast/:id", async (request, reply) => {
  const { id } = request.params as { id: string };
  try {
    await removeCast(id);
    return { ok: true };
  } catch (e) {
    return reply.code(404).send({ error: (e as Error).message });
  }
});

/** The picture for the banner of what a cartoon promotes. See cartoonPromo.ts. */
app.post("/api/cartoon/promo", { bodyLimit: 12 << 20 }, async (request, reply) => {
  try {
    return await keepPicture((request.body as { picture?: unknown } | null)?.picture);
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

/** One frame of the main character, to look at before making a film with them. */
app.post("/api/cartoon/character", { bodyLimit: 12 << 20 }, async (request, reply) => {
  const body = (request.body ?? {}) as cartoonPreview.PreviewRequest;
  try {
    cartoonPreview.pictureIn(body);
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
  if (await cartoonPreview.needsDesign(body)) {
    const config = await readConfig();
    if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  }
  return { workId: work.start(() => cartoonPreview.previewCharacter(body)) };
});

app.post("/api/cartoon", async (request, reply) => {
  const body = request.body as cartoons.CartoonRequest;
  if (!body?.idea?.trim() && !body?.script?.trim()) {
    return reply.code(400).send({ error: "Say what the cartoon is about." });
  }
  if (!body?.voice?.key) return reply.code(400).send({ error: "Pick a voice first." });
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  // Checked now, not at the end: a cartoon is an hour of drawing, and a
  // mistyped folder found afterwards is an hour spent on a film that did not
  // land where it was asked to go. The same check /api/render makes.
  if (body.saveTo?.trim()) {
    const why = await whyNotUsable(body.saveTo);
    if (why) return reply.code(400).send({ error: why });
  }
  let whole: cartoons.CartoonRequest;
  try {
    whole = withOwn(body);
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
  const label = (body.title ?? body.idea ?? "cartoon").trim().slice(0, 70);
  const job = queue.create(label, (id, log, signal) => cartoons.runCartoon(whole, id, log, signal));
  if (whole.formula === "own" && whole.own) askedWith.set(job.id, [whole.own.id]);
  return { jobId: job.id };
});

/*
 * A list of ideas, a cartoon each.
 *
 * Its own route rather than an array on /api/cartoon because of what it has
 * to survive: ten cartoons is twenty hours of drawing across several
 * allowance windows, so the list itself is written down and carried on, which
 * a request that is one film cannot be. See server/cartoonBatch.ts.
 */
app.post("/api/cartoons/batch", async (request, reply) => {
  const body = request.body as cartoonLists.CartoonBatchRequest;
  // Its own picker, not the shorts one: a cartoon's idea may arrive with the
  // script that was written and edited for it already attached.
  let ideas: cartoonLists.CartoonIdea[];
  let whole: cartoonLists.CartoonBatchRequest;
  try {
    ideas = cartoonLists.pickCartoonIdeas(body?.ideas);
    whole = withOwn(body);
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
  if (!ideas.length) return reply.code(400).send({ error: "Say what the cartoons are about, one idea a line." });
  if (!body?.voice?.key) return reply.code(400).send({ error: "Pick a voice first." });
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  // Checked once for the list rather than once a film: twenty hours of
  // drawing should not discover a mistyped folder on the nineteenth.
  if (body.saveTo?.trim()) {
    const why = await whyNotUsable(body.saveTo);
    if (why) return reply.code(400).send({ error: why });
  }
  const job = queue.create(`${ideas.length} cartoons`, (id, log, signal, step, part) =>
    cartoonLists.runCartoonBatch({ ...whole, ideas }, id, log, signal, step, part),
  );
  askedWith.set(job.id, ideas.flatMap((one) => (one.formula ? one : whole).own?.id ?? []));
  return { jobId: job.id };
});

/** Carry a list on. Like resuming a film, it is sent nothing. */
app.post("/api/cartoons/batch/:id/resume", async (request, reply) => {
  const { id } = request.params as { id: string };
  const saved = await cartoonLists.readBatch(id);
  if (!saved) return reply.code(404).send({ error: "There is no such list of cartoons." });
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  const job = queue.create(saved.title, (_id, log, signal, step, part) =>
    cartoonLists.resumeCartoonBatch(id, log, signal, step, part),
  );
  return { jobId: job.id };
});

/** Throw the rest of a list away, with the drawing of any film part way through. */
app.delete("/api/cartoons/batch/:id", async (request, reply) => {
  const { id } = request.params as { id: string };
  try {
    await cartoonLists.discardBatch(id);
    return { ok: true };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

/*
 * Cartoons that were cut off part way through.
 *
 * Offered as a list of their own rather than mixed in with the finished ones:
 * they are not films yet, and the only useful thing to do with one is carry
 * it on. Each says how much of the drawing survived, because that is what
 * decides whether carrying on is worth it.
 */
app.get("/api/cartoons/unfinished", async (request) => {
  const style = styleOf(request.query as { style?: string });
  const items = (await unfinishedCartoons.unfinished()).filter(
    (one) => styleOf(one.request) === style && (!cartoons.beingMade(one.id) || waitingOnTheLimit.started(one.id)),
  );
  const lists = (await cartoonLists.openBatches()).filter((one) => styleOf(one.settings) === style);
  /*
   * When each one will be picked up by itself.
   *
   * Worked out here rather than in the page because it is a policy, not a
   * display: a grace period on a clock that is not ours, a backoff for a
   * refusal that named no time, and a cap on how many times a film that keeps
   * going wrong may be tried. A page that computed its own answer would
   * eventually disagree with the engine about when something is going to
   * happen, which is worse than not saying.
   */
  return {
    // Said back, so a page can tell an engine that knows the style from one that ignored it.
    style,
    auto: await waitingOnTheLimit.autoOn(),
    items: await Promise.all(
      items.map(async (item) => ({
        ...item,
        drawn: await unfinishedCartoons.drawnFrames(item.id),
        bytes: await unfinishedCartoons.weight(item.id),
        resumeAt: waitingOnTheLimit.dueAt(item),
        running: waitingOnTheLimit.started(item.id),
      })),
    ),
    batches: lists.map((list) => ({
      ...list,
      left: cartoonLists.left(list).length,
      made: list.ideas.filter((one) => one.state === "done").length,
      resumeAt: waitingOnTheLimit.dueAt(list),
      running: waitingOnTheLimit.started(list.id),
    })),
  };
});

/*
 * Whether the engine picks stopped cartoons up by itself.
 *
 * A setting the engine keeps rather than the window: what it governs happens
 * while the app is closed, which is the whole point of it.
 */
app.get("/api/cartoons/auto", async () => ({ on: await waitingOnTheLimit.autoOn() }));

app.post("/api/cartoons/auto", async (request) => {
  const { on } = (request.body ?? {}) as { on?: boolean };
  await waitingOnTheLimit.setAuto(on !== false);
  return { on: await waitingOnTheLimit.autoOn() };
});

/** Carry one on. Nothing is sent: every choice it was made from is on disk. */
app.post("/api/cartoon/:id/resume", async (request, reply) => {
  const { id } = request.params as { id: string };
  const saved = await unfinishedCartoons.readNote(id);
  if (!saved) return reply.code(404).send({ error: "There is nothing saved for that cartoon." });
  const config = await readConfig();
  if (!config.claude.ok) return reply.code(503).send({ error: config.claude.detail });
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  // The voice engine is only needed for a language that has not been spoken
  // yet; the drawn one never speaks again. Checked anyway when one is left.
  const left = saved.extras.filter((name) => !saved.done.includes(name));
  if ((left.length || saved.voiced === false) && !config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  const job = queue.create(saved.title, (_id, log, signal) =>
    cartoons.resumeCartoon(id, log, signal),
  );
  return { jobId: job.id };
});

/** A finished film again in 16:9, from the world it was drawn in. Claude is not asked for anything. */
app.post("/api/cartoon/:id/wide", async (request, reply) => {
  const { id } = request.params as { id: string };
  const film = (await cartoons.list()).find((one) => one.id === id);
  if (!film) return reply.code(404).send({ error: "There is no such cartoon in the library." });
  if (!canDrawWide(id)) {
    return reply.code(409).send({ error: "The world this cartoon was drawn from is not on this computer any more, so it cannot be drawn again in 16:9." });
  }
  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  const job = queue.create(`${film.title} (16:9)`.slice(0, 90), (_id, log, signal) =>
    cartoons.whileMaking(id, async () => {
      const made = await makeWide(id, log, signal);
      // One from before there were covers gets them when they are asked for: that takes Claude, and this does not.
      return film.covers ? coverFilm(made, log, signal) : made;
    }));
  return { jobId: job.id };
});

/** New covers for a finished film, and the first ones for a film from before there were any. See cover.ts. */
app.post("/api/cartoon/:id/cover", async (request, reply) => {
  const { id } = request.params as { id: string };
  const film = (await cartoons.list()).find((one) => one.id === id);
  if (!film) return reply.code(404).send({ error: "There is no such film in the library." });
  if (cartoons.beingMade(id)) return reply.code(409).send({ error: "This film is still being worked on. Make its cover when that is done." });
  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  const job = queue.create(`${film.title} (cover)`.slice(0, 90), (_id, log, signal) => cartoons.whileMaking(id, () => coverFilm(film, log, signal, true)));
  return { jobId: job.id };
});

/** Who speaks in a finished film, for choosing somebody else. */
app.get("/api/cartoon/:id/voice", async (request, reply) => {
  try {
    return await voicesNow((request.params as { id: string }).id);
  } catch (e) {
    return reply.code(404).send({ error: (e as Error).message });
  }
});

/** A finished film with another voice, over the pictures it has. Claude is not asked for anything. */
app.post("/api/cartoon/:id/voice", async (request, reply) => {
  const { id } = request.params as { id: string };
  const body = (request.body ?? {}) as RevoiceAsk;
  if (typeof body.voice?.key !== "string" || !body.voice.key) return reply.code(400).send({ error: "Pick a voice first." });
  if (cartoons.beingMade(id)) return reply.code(409).send({ error: "This film is still being worked on. Change its voice when that is done." });
  let now: VoicesNow;
  try {
    now = await voicesNow(id);
  } catch (e) {
    return reply.code(409).send({ error: (e as Error).message });
  }
  if (body.versions?.some((one) => !now.versions.some((other) => other.id === one)))
    return reply.code(400).send({ error: "One of those is not a version of this film." });
  const config = await readConfig();
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  const film = (await cartoons.list()).find((one) => one.id === id);
  const job = queue.create(`${film?.title ?? "cartoon"} (new voice)`.slice(0, 90), (_id, log, signal) => revoice(id, body, log, signal));
  return { jobId: job.id };
});

/** Throw an unfinished one away, frames and all. */
app.delete("/api/cartoon/:id/unfinished", async (request, reply) => {
  const { id } = request.params as { id: string };
  try {
    await unfinishedCartoons.discard(id);
    return { ok: true };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.delete("/api/cartoon/:id", async (request, reply) => {
  const { id } = request.params as { id: string };
  try {
    await cartoons.remove(id);
    return { ok: true };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.get("/api/cartoons/:file/path", async (request, reply) => {
  const { file } = request.params as { file: string };
  if (file.includes("/") || file.includes("..")) {
    return reply.code(400).send({ error: "Bad filename." });
  }
  const full = path.join(CARTOON_DIR, file);
  if (!existsSync(full)) return reply.code(404).send({ error: wasMade(full) ? "This video was moved or renamed in your folder, so the app cannot find it." : "No such file." });
  return { path: await whereIs(full) };
});

/* ── Facebook and TikTok ─────────────────────────────────────────────────
 *
 * Neither will let an individual upload through an API: both gate it behind
 * an app review with a business verification behind it. So these drive the
 * page a person would use, in a browser window that stays visible — which is
 * also how the right Page or account gets chosen, by hand, by whoever owns
 * it. See server/social.
 */

app.get("/api/social/state", async () => ({
  platforms: await Promise.all(
    social.PLATFORMS.map(async (where) => ({
      key: where.key,
      label: where.label,
      captionMax: where.captionMax,
      soonest: where.soonest,
      furthest: where.furthest,
      signedIn: await browser.signedIn(where.key),
      open: browser.isOpen(where.key),
    })),
  ),
  busy: socialRun.busy(),
}));

/** Open a window so somebody can sign in, or switch to another account. */
app.post("/api/social/open", async (request, reply) => {
  const { platform } = request.body as { platform?: string };
  if (!isPlatform(platform)) return reply.code(400).send({ error: "Which platform?" });
  try {
    await post.openFor(platform);
    return { ok: true };
  } catch (e) {
    return reply.code(500).send({ error: problem(e) });
  }
});

/** Shut the window, leaving the session signed in. */
app.post("/api/social/close", async (request, reply) => {
  const { platform } = request.body as { platform?: string };
  if (!isPlatform(platform)) return reply.code(400).send({ error: "Which platform?" });
  await browser.close(platform);
  return { ok: true };
});

/** Forget a platform entirely — the profile folder goes, session and all. */
app.post("/api/social/forget", async (request, reply) => {
  const { platform } = request.body as { platform?: string };
  if (!isPlatform(platform)) return reply.code(400).send({ error: "Which platform?" });
  await browser.signOut(platform);
  return { ok: true };
});

app.post("/api/social/publish", async (request, reply) => {
  const body = request.body as Partial<post.Ask>;
  const posts = Array.isArray(body.posts) ? body.posts : [];
  const platforms = (Array.isArray(body.platforms) ? body.platforms : []).filter(isPlatform);
  if (!posts.length) return reply.code(400).send({ error: "Nothing to post." });
  if (!platforms.length) return reply.code(400).send({ error: "Nowhere to post it." });
  if (socialRun.busy()) {
    return reply.code(409).send({ error: "A posting run is already going." });
  }

  // A schedule each platform will not take is caught here, before a browser
  // is opened — the picker would simply refuse it halfway through otherwise.
  const times = Array.isArray(body.times) ? body.times.map(Number) : undefined;
  if (times?.length) {
    const now = Date.now();
    for (const platform of platforms) {
      const wrong = social.checkRun(times, now, social.WHERE[platform]);
      if (wrong) return reply.code(400).send({ error: wrong });
    }
  }

  try {
    return { runId: post.startRun({ posts, platforms, times, aiLabel: body.aiLabel !== false }) };
  } catch (e) {
    return reply.code(500).send({ error: problem(e) });
  }
});

/** How the run is going. Asked for every second or so while one is on. */
app.get("/api/social/run", async () => socialRun.current() ?? { status: "none" });

app.post("/api/social/stop", async () => ({ stopping: socialRun.askStop() }));

/**
 * Take the browser windows with us.
 *
 * A Chrome holding a profile folder outlives the engine that started it, and
 * the folder is locked while it does — so the next run cannot open the same
 * account and fails on the lock instead. In development the engine restarts
 * on every edit, which would leave a window behind each time.
 */
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void browser.closeAll().finally(() => process.exit(0));
  });
}

const address = await app.listen({ port: env.port, host: "127.0.0.1" });

/*
 * Wait for the allowance on the person's behalf.
 *
 * The engine is the only part of this that is awake at twenty to three in the
 * morning, which is when a five-hour window that closed at ten in the evening
 * comes back. Everything about *when* lives in cartoonWatch.ts; this is only
 * the part that knows how to put a job on the queue, and that the queue runs
 * one thing at a time — so a film picked up by itself waits behind whatever
 * the person is doing rather than competing with it.
 */
waitingOnTheLimit.watch((item, kind) => {
  const job = queue.create(item.title, (_id, log, signal, step, part) => {
    log(`Picked this up by itself: the usage limit it stopped on has come back.`);
    log(`  nothing was typed in again — every choice it was made from is on disk`);
    const work: Promise<unknown> =
      kind === "batch"
        ? cartoonLists.resumeCartoonBatch(item.id, log, signal, step, part)
        : cartoons.resumeCartoon(item.id, log, signal);
    return work.finally(() => waitingOnTheLimit.ended(item.id));
  });
  console.log(`[cartoon] carrying on "${item.title}" by itself — job ${job.id}`);
});
const config = await readConfig();
/**
 * Say whether this is the source or a build, and how old the build is.
 *
 * `npm start` runs the compiled copy in dist, which does not notice edits to
 * the source. An afternoon was lost to that: a caption fix was made, the
 * video was rendered again, and it came back identical — because the engine
 * answering was a build from ten minutes earlier. Nothing in the output said
 * so. Now it does.
 */
const fromBuild = import.meta.url.includes("/dist/");
let how = "from source";
if (fromBuild) {
  const built = statSync(fileURLToPath(import.meta.url)).mtime;
  const minutes = Math.round((Date.now() - built.getTime()) / 60_000);
  how =
    `from the build made ${built.toLocaleTimeString([], { hour12: false })}` +
    (minutes > 2 ? ` — run \`npm run build\` to pick up any edits since` : "");
}
console.log(`shorts-studio ready at ${address} (${how})`);
console.log(`  ffmpeg : ${config.ffmpeg.ok ? "ok" : "NO"} — ${config.ffmpeg.detail}`);
console.log(`  claude : ${config.claude.ok ? "ok" : "NO"} — ${config.claude.detail}`);
console.log(`  voice  : ${config.voice.ok ? "ok" : "NO"} — ${config.voice.detail}`);
console.log(`  images : ${config.images.detail}`);
