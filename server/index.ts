/**
 * The API. Everything heavy happens on this machine; nothing leaves it except
 * the script prompt (to your own Claude account) and the image prompts.
 */

import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { env, readConfig, VIDEO_DIR, WORK_DIR } from "./config.ts";
import { askJson, LlmError } from "./llm.ts";
import { NicheSchema, researchPrompt, ScriptSchema, scriptPrompt } from "./prompts.ts";
import { listVoices, speak } from "./voiceStudio.ts";
import * as queue from "./jobs.ts";
import * as library from "./library.ts";
import type { RenderRequest } from "./render.ts";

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

// Finished videos are served straight from where they were written.
await app.register(fastifyStatic, { root: VIDEO_DIR, prefix: "/videos/" });

/** Turn any thrown thing into one sentence a person can act on. */
function problem(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return message.replace(/\s+/g, " ").slice(0, 600);
}

app.get("/api/config", async () => readConfig());

app.get("/api/voices", async (_request, reply) => {
  try {
    return await listVoices();
  } catch (e) {
    return reply.code(503).send({ error: problem(e) });
  }
});

app.post("/api/research", async (request, reply) => {
  const body = request.body as { interest?: string; platform?: string; web?: boolean };
  try {
    const result = await askJson(
      researchPrompt(body.interest ?? "", body.platform ?? "TikTok", !!body.web),
      NicheSchema,
      { web: !!body.web, timeoutMs: body.web ? 420_000 : 180_000 },
    );
    return result;
  } catch (e) {
    return reply.code(e instanceof LlmError ? 502 : 500).send({ error: problem(e) });
  }
});

app.post("/api/script", async (request, reply) => {
  const body = request.body as {
    idea?: string;
    seconds?: number;
    tone?: string;
    language?: string;
  };
  if (!body.idea?.trim()) return reply.code(400).send({ error: "No idea to write about." });
  try {
    return await askJson(
      scriptPrompt({
        idea: body.idea.trim(),
        seconds: Math.min(90, Math.max(15, Number(body.seconds) || 45)),
        tone: body.tone?.trim() || "Clear and confident",
        language: body.language?.trim() || "English",
      }),
      ScriptSchema,
      { timeoutMs: 300_000 },
    );
  } catch (e) {
    return reply.code(e instanceof LlmError ? 502 : 500).send({ error: problem(e) });
  }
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
  const body = request.body as RenderRequest;
  if (!body?.script?.scenes?.length) return reply.code(400).send({ error: "No script to render." });
  const config = await readConfig();
  if (!config.ffmpeg.ok) return reply.code(503).send({ error: config.ffmpeg.detail });
  if (!config.voice.ok) return reply.code(503).send({ error: config.voice.detail });
  const job = queue.create(body);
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

app.get("/api/jobs", async () => library.list());

app.delete("/api/jobs/:id", async (request) => {
  const { id } = request.params as { id: string };
  queue.cancel(id);
  const removed = await library.remove(id);
  return { removed };
});

const address = await app.listen({ port: env.port, host: "127.0.0.1" });
const config = await readConfig();
console.log(`shorts-studio ready at ${address}`);
console.log(`  ffmpeg : ${config.ffmpeg.ok ? "ok" : "NO"} — ${config.ffmpeg.detail}`);
console.log(`  claude : ${config.claude.ok ? "ok" : "NO"} — ${config.claude.detail}`);
console.log(`  voice  : ${config.voice.ok ? "ok" : "NO"} — ${config.voice.detail}`);
console.log(`  images : ${config.images.detail}`);
