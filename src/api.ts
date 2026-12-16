/** Types shared with the server, and the fetch calls that use them. */

export interface Capability { ok: boolean; detail: string }
export interface Voice { key: string; label: string; group: string; blurb?: string }
export interface AppConfig {
  ffmpeg: Capability;
  claude: Capability;
  voice: Capability & { voices: Voice[] };
  images: Capability;
}

export interface Niche {
  name: string;
  why: string;
  audience: string;
  ideas: string[];
}

export interface Scene {
  text: string;
  imagePrompt: string;
  chunks: string[];
}

export interface Script {
  title: string;
  scenes: Scene[];
  caption: string;
  hashtags: string[];
  musicMood: "upbeat" | "calm" | "dramatic" | "mysterious" | "inspiring";
}

export interface LibraryItem {
  id: string;
  file: string;
  srt: string;
  /** The cover picture. Absent on videos rendered before covers existed. */
  thumb?: string;
  title: string;
  /** The folder your own copy went into, if you asked for one. */
  saved?: string;
  seconds: number;
  bytes: number;
  created: number;
  request?: { script: Script };
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error((detail as { error?: string }).error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const getConfig = () => fetch("/api/config").then((r) => r.json() as Promise<AppConfig>);
export const getLibrary = () => fetch("/api/jobs").then((r) => r.json() as Promise<LibraryItem[]>);

/**
 * Start a slow call and poll for its answer.
 *
 * Browsers abort a request long before a model like opus has finished writing
 * a script, so nothing here waits on an open connection — see `server/work.ts`.
 */
async function waitFor<T>(path: string, body: unknown): Promise<T> {
  const { workId } = await post<{ workId: string }>(path, body);
  const until = Date.now() + 20 * 60_000;
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await fetch(`/api/work/${workId}`);
    if (res.status === 404) throw new Error("The engine forgot this request — try again.");
    const data = (await res.json()) as { status?: string; result?: T; error?: string };
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (data.status === "done") return data.result as T;
    if (Date.now() > until) throw new Error("Gave up waiting for the engine.");
  }
}

export const research = (interest: string, platform: string, web: boolean) =>
  waitFor<{ niches: Niche[] }>("/api/research", { interest, platform, web });

export const writeScript = (idea: string, seconds: number, tone: string, language: string) =>
  waitFor<Script>("/api/script", { idea, seconds, tone, language });

export const startRender = (request: unknown) =>
  post<{ jobId: string }>("/api/render", request);

export const removeVideo = (id: string) =>
  fetch(`/api/jobs/${id}`, { method: "DELETE" }).then((r) => r.json());

/** A couple of seconds of a voice, as a blob URL ready for an <audio>. */
export async function previewVoice(voice: string, text: string, style: string, pace: string) {
  const res = await fetch("/api/voice-preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ voice, text, style, pace }),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(detail.error || `HTTP ${res.status}`);
  }
  return URL.createObjectURL(await res.blob());
}

/** How long a script will run, by the same rule the script prompt was given. */
export function estimateSeconds(script: Script): number {
  const text = script.scenes.map((s) => s.text).join(" ");
  const khmer = /[ក-៿]/.test(text);
  if (khmer) return [...text.replace(/\s/g, "")].length / 16;
  return text.split(/\s+/).filter(Boolean).length / 2.5;
}
