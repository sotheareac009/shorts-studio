import { useCallback, useEffect, useRef, useState } from "react";
import {
  estimateSeconds,
  getConfig,
  getLibrary,
  previewVoice,
  removeVideo,
  research,
  startRender,
  writeScript,
  type AppConfig,
  type LibraryItem,
  type Niche,
  type Scene,
  type Script,
  type Voice,
} from "./api";

const PLATFORMS = ["TikTok", "YouTube Shorts", "Instagram Reels"];
const LENGTHS = [30, 45, 60];
const LANGUAGES = ["Khmer", "English", "Thai", "Vietnamese", "French", "Chinese"];
const TONES = [
  "Curious and punchy",
  "Calm and documentary",
  "Warm and friendly",
  "Dramatic and cinematic",
  "Funny and light",
];
const IMAGE_STYLES = [
  { key: "cinematic documentary photography, warm light", label: "Documentary" },
  { key: "cinematic film still, shallow depth of field, dramatic light", label: "Cinematic" },
  { key: "anime illustration, vivid colours, detailed background", label: "Anime" },
  { key: "3D render, soft studio light, octane", label: "3D" },
  { key: "photorealistic photograph, natural light, 50mm", label: "Photo" },
  { key: "minimal flat illustration, two colours, lots of negative space", label: "Minimal" },
];
const CAPTION_STYLES = [
  { key: "pop", label: "Pop + highlight" },
  { key: "minimal", label: "Minimal" },
  { key: "boxed", label: "Boxed" },
] as const;

type Stage = "idle" | "running" | "done" | "error";

export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [theme, setTheme] = useState(() => localStorage.getItem("shorts-theme") || "system");

  // 1 — niches
  const [interest, setInterest] = useState("");
  const [platform, setPlatform] = useState(PLATFORMS[0]);
  const [web, setWeb] = useState(false);
  const [niches, setNiches] = useState<Niche[]>([]);
  const [researching, setResearching] = useState(false);

  // 2 — script
  const [idea, setIdea] = useState("");
  const [seconds, setSeconds] = useState(45);
  const [tone, setTone] = useState(TONES[0]);
  const [language, setLanguage] = useState(LANGUAGES[0]);
  const [script, setScript] = useState<Script | null>(null);
  const [writing, setWriting] = useState(false);

  // 3 — voice, visuals, captions
  const [voice, setVoice] = useState("female");
  const [voiceStyle, setVoiceStyle] = useState("narrative");
  const [pace, setPace] = useState("natural");
  const [speed, setSpeed] = useState(1);
  const [previewing, setPreviewing] = useState(false);
  const [imageStyle, setImageStyle] = useState(IMAGE_STYLES[0].key);
  const [capStyle, setCapStyle] = useState<"pop" | "minimal" | "boxed">("pop");
  const [capPosition, setCapPosition] = useState<"middle" | "bottom">("middle");
  const [capUpper, setCapUpper] = useState(false);
  const [capOn, setCapOn] = useState(true);
  const [musicOn, setMusicOn] = useState(true);
  const [musicVolume, setMusicVolume] = useState(0.15);

  // 4 — render
  const [stage, setStage] = useState<Stage>("idle");
  const [lines, setLines] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [video, setVideo] = useState<LibraryItem | null>(null);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [error, setError] = useState("");
  const logRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const resolved =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;
    document.documentElement.dataset.theme = resolved;
    localStorage.setItem("shorts-theme", theme);
  }, [theme]);

  const refreshLibrary = useCallback(() => {
    getLibrary().then(setLibrary).catch(() => undefined);
  }, []);

  useEffect(() => {
    getConfig().then(setConfig).catch(() => undefined);
    refreshLibrary();
  }, [refreshLibrary]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [lines]);

  const voices = config?.voice.voices ?? [];
  const blocked = config ? !config.ffmpeg.ok || !config.voice.ok || !config.claude.ok : false;

  async function onResearch() {
    setError("");
    setResearching(true);
    try {
      setNiches((await research(interest, platform, web)).niches);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setResearching(false);
    }
  }

  async function onWrite() {
    setError("");
    setWriting(true);
    try {
      setScript(await writeScript(idea, seconds, tone, language));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setWriting(false);
    }
  }

  async function onPreview() {
    setError("");
    setPreviewing(true);
    try {
      const sample =
        script?.scenes[0]?.text ||
        (language === "Khmer" ? "សួស្តី នេះគឺជាសំឡេងសាកល្បង។" : "This is how this voice sounds.");
      new Audio(await previewVoice(voice, sample, voiceStyle, pace)).play();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setPreviewing(false);
    }
  }

  function patchScene(index: number, patch: Partial<Scene>) {
    if (!script) return;
    const scenes = script.scenes.map((s, i) => (i === index ? { ...s, ...patch } : s));
    setScript({ ...script, scenes });
  }

  function moveScene(index: number, by: number) {
    if (!script) return;
    const target = index + by;
    if (target < 0 || target >= script.scenes.length) return;
    const scenes = [...script.scenes];
    [scenes[index], scenes[target]] = [scenes[target], scenes[index]];
    setScript({ ...script, scenes });
  }

  /**
   * Start a render and follow its log.
   *
   * The whole log is replayed by the server when this connects, so a reload
   * mid-render picks the story up from the beginning rather than from now.
   */
  async function onRender() {
    if (!script) return;
    setError("");
    setLines([]);
    setProgress(0);
    setVideo(null);
    setStage("running");
    try {
      const { jobId } = await startRender({
        script,
        voice: { key: voice, style: voiceStyle, energy: 3, pace, mastering: "broadcast", speed },
        visuals: { style: imageStyle },
        captions: { on: capOn, style: capStyle, position: capPosition, uppercase: capUpper },
        music: { on: musicOn, volume: musicVolume },
      });

      const source = new EventSource(`/api/jobs/${jobId}/events`);
      source.addEventListener("log", (e) => {
        const data = JSON.parse((e as MessageEvent).data) as { line: string; progress: number };
        setLines((prev) => [...prev, data.line]);
        setProgress(data.progress);
      });
      source.addEventListener("done", (e) => {
        setVideo(JSON.parse((e as MessageEvent).data) as LibraryItem);
        setStage("done");
        setProgress(1);
        source.close();
        refreshLibrary();
      });
      source.addEventListener("error", (e) => {
        const raw = (e as MessageEvent).data;
        if (raw) {
          setError((JSON.parse(raw) as { error: string }).error);
          setStage("error");
          source.close();
        }
      });
    } catch (e) {
      setError(messageOf(e));
      setStage("error");
    }
  }

  async function onDelete(item: LibraryItem) {
    await removeVideo(item.id).catch(() => undefined);
    if (video?.id === item.id) setVideo(null);
    refreshLibrary();
  }

  const runtime = script ? estimateSeconds(script) : 0;
  const words = script
    ? script.scenes.map((s) => s.text).join(" ").split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <div className="page">
      <header className="masthead">
        <div>
          <h1>Shorts Studio</h1>
          <p>
            An idea becomes a vertical short — written by Claude, spoken by your own voice
            engine, pictured by Pollinations, and rendered here on this Mac.
          </p>
        </div>
        <button
          className="icon-btn"
          title="Day or night"
          onClick={() => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")}
        >
          ◐
        </button>
      </header>

      {config && (
        <div className="status-row">
          {([
            ["Claude", config.claude],
            ["Voice", config.voice],
            ["ffmpeg", config.ffmpeg],
            ["Images", config.images],
          ] as const).map(([label, capability]) => (
            <span key={label} className={capability.ok ? "pill ok" : "pill bad"} title={capability.detail}>
              <i /> {label}
            </span>
          ))}
        </div>
      )}
      {blocked && config && (
        <div className="alert">
          {[config.claude, config.voice, config.ffmpeg].filter((c) => !c.ok).map((c) => (
            <p key={c.detail}>{c.detail}</p>
          ))}
        </div>
      )}
      {error && <div className="alert">{error}</div>}

      {/* ── 1 ─────────────────────────────────────────────────────────── */}
      <Step n={1} title="Find a niche" note="Optional. Skip straight to the script if you already know the idea.">
        <div className="row">
          <label className="field grow">
            <span>Broad interest</span>
            <input value={interest} onChange={(e) => setInterest(e.target.value)} placeholder="Khmer food, history, money…" />
          </label>
          <label className="field">
            <span>Platform</span>
            <select value={platform} onChange={(e) => setPlatform(e.target.value)}>
              {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
        </div>
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} />
            <span>Live web research (slower)</span>
          </label>
          <button className="btn" onClick={onResearch} disabled={researching}>
            {researching ? "Researching…" : "Research niches"}
          </button>
        </div>

        {niches.length > 0 && (
          <div className="cards">
            {niches.map((niche) => (
              <div className="card" key={niche.name}>
                <h3>{niche.name}</h3>
                <p className="muted">{niche.why}</p>
                <p className="tiny">For: {niche.audience}</p>
                <ul>
                  {niche.ideas.map((text) => (
                    <li key={text}>
                      <button className="linkish" onClick={() => setIdea(text)}>{text}</button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Step>

      {/* ── 2 ─────────────────────────────────────────────────────────── */}
      <Step n={2} title="Write the script" note="Everything here is editable — the model writes a first draft, not the final word.">
        <label className="field">
          <span>Video idea</span>
          <textarea rows={2} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Three things tourists get wrong about Khmer coffee" />
        </label>
        <div className="row">
          <label className="field">
            <span>Length</span>
            <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
              {LENGTHS.map((s) => <option key={s} value={s}>~{s} seconds</option>)}
            </select>
          </label>
          <label className="field grow">
            <span>Tone</span>
            <select value={tone} onChange={(e) => setTone(e.target.value)}>
              {TONES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Language</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
            </select>
          </label>
          <button className="btn primary" onClick={onWrite} disabled={writing || !idea.trim()}>
            {writing ? "Writing…" : script ? "Rewrite" : "Write script"}
          </button>
        </div>

        {script && (
          <>
            <label className="field">
              <span>Title</span>
              <input value={script.title} onChange={(e) => setScript({ ...script, title: e.target.value })} />
            </label>

            <p className="counter">
              {script.scenes.length} scenes · {words} words · ~{runtime.toFixed(0)}s
            </p>

            {script.scenes.map((scene, i) => (
              <div className="scene" key={i}>
                <div className="scene-head">
                  <strong>Scene {i + 1}</strong>
                  <div className="scene-tools">
                    <button onClick={() => moveScene(i, -1)} disabled={i === 0} title="Move up">↑</button>
                    <button onClick={() => moveScene(i, 1)} disabled={i === script.scenes.length - 1} title="Move down">↓</button>
                    <button
                      onClick={() => setScript({ ...script, scenes: script.scenes.filter((_, j) => j !== i) })}
                      disabled={script.scenes.length <= 1}
                      title="Delete scene"
                    >✕</button>
                  </div>
                </div>
                <textarea
                  rows={2}
                  className="narration"
                  value={scene.text}
                  onChange={(e) => patchScene(i, { text: e.target.value, chunks: [] })}
                />
                <input
                  className="prompt"
                  value={scene.imagePrompt}
                  onChange={(e) => patchScene(i, { imagePrompt: e.target.value })}
                />
              </div>
            ))}

            <button
              className="btn ghost"
              onClick={() =>
                setScript({
                  ...script,
                  scenes: [...script.scenes, { text: "", imagePrompt: "", chunks: [] }],
                })
              }
            >
              Add scene
            </button>

            <div className="row">
              <label className="field grow">
                <span>Post caption</span>
                <textarea rows={2} value={script.caption} onChange={(e) => setScript({ ...script, caption: e.target.value })} />
              </label>
              <label className="field">
                <span>Music mood</span>
                <select value={script.musicMood} onChange={(e) => setScript({ ...script, musicMood: e.target.value as Script["musicMood"] })}>
                  {["upbeat", "calm", "dramatic", "mysterious", "inspiring"].map((m) => <option key={m}>{m}</option>)}
                </select>
              </label>
            </div>
            <div className="row">
              <p className="tags">{script.hashtags.join(" ")}</p>
              <button
                className="btn ghost"
                onClick={() => navigator.clipboard.writeText(`${script.caption}\n\n${script.hashtags.join(" ")}`)}
              >
                Copy caption + tags
              </button>
            </div>
          </>
        )}
      </Step>

      {/* ── 3 ─────────────────────────────────────────────────────────── */}
      <Step n={3} title="Voice, visuals & captions">
        <h4>Voiceover</h4>
        <div className="row">
          <label className="field grow">
            <span>Voice — from your Voice Studio</span>
            <select value={voice} onChange={(e) => setVoice(e.target.value)}>
              {groupVoices(voices).map(([group, items]) => (
                <optgroup key={group} label={group}>
                  {items.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Read as</span>
            <select value={voiceStyle} onChange={(e) => setVoiceStyle(e.target.value)}>
              <option value="">Undirected</option>
              {["narrative", "promo", "friendly", "premium", "announcer", "heartfelt", "testimonial"].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Pace</span>
            <select value={pace} onChange={(e) => setPace(e.target.value)}>
              {["slow", "natural", "fast"].map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Speed · {speed.toFixed(2)}×</span>
            <input type="range" min={0.75} max={1.5} step={0.05} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
          </label>
          <button className="btn ghost" onClick={onPreview} disabled={previewing}>
            {previewing ? "Speaking…" : "Preview voice"}
          </button>
        </div>

        <h4>Visuals</h4>
        <div className="row">
          <label className="field grow">
            <span>Image style — added to every scene's prompt</span>
            <select value={imageStyle} onChange={(e) => setImageStyle(e.target.value)}>
              {IMAGE_STYLES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
        </div>

        <h4>Captions</h4>
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={capOn} onChange={(e) => setCapOn(e.target.checked)} />
            <span>Burn captions in</span>
          </label>
          <label className="field">
            <span>Style</span>
            <select value={capStyle} onChange={(e) => setCapStyle(e.target.value as typeof capStyle)}>
              {CAPTION_STYLES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Position</span>
            <select value={capPosition} onChange={(e) => setCapPosition(e.target.value as "middle" | "bottom")}>
              <option value="middle">Middle</option>
              <option value="bottom">Bottom</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={capUpper} onChange={(e) => setCapUpper(e.target.checked)} />
            <span>UPPERCASE (Latin only)</span>
          </label>
        </div>

        <h4>Background music</h4>
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={musicOn} onChange={(e) => setMusicOn(e.target.checked)} />
            <span>Ambient bed, made here</span>
          </label>
          <label className="field grow">
            <span>Volume · {Math.round(musicVolume * 100)}%</span>
            <input type="range" min={0} max={0.5} step={0.01} value={musicVolume} onChange={(e) => setMusicVolume(Number(e.target.value))} disabled={!musicOn} />
          </label>
        </div>
      </Step>

      {/* ── 4 ─────────────────────────────────────────────────────────── */}
      <Step n={4} title="Render & download">
        <div className="row">
          <button className="btn primary big" onClick={onRender} disabled={!script || stage === "running" || blocked}>
            {stage === "running" ? "Rendering…" : "Render"}
          </button>
          {stage === "running" && (
            <div className="bar"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          )}
        </div>

        {lines.length > 0 && <pre className="log" ref={logRef}>{lines.join("\n")}</pre>}

        {video && (
          <div className="result">
            <video src={`/videos/${video.file}`} controls playsInline />
            <div className="result-side">
              <h3>{video.title}</h3>
              <p className="muted">
                {video.seconds.toFixed(1)}s · {(video.bytes / 1e6).toFixed(1)} MB · 1080×1920
              </p>
              <a className="btn" href={`/videos/${video.file}`} download>Download MP4</a>
              <a className="btn ghost" href={`/videos/${video.srt}`} download>Download .srt</a>
              <button className="btn ghost" onClick={() => { setVideo(null); setLines([]); setStage("idle"); }}>
                Render a new video
              </button>
            </div>
          </div>
        )}

        <h4>Library</h4>
        {library.length === 0 ? (
          <p className="muted">Nothing rendered yet.</p>
        ) : (
          <table className="library">
            <tbody>
              {library.map((item) => (
                <tr key={item.id}>
                  <td className="title">{item.title}</td>
                  <td className="muted tiny">
                    {item.seconds.toFixed(0)}s · {(item.bytes / 1e6).toFixed(1)} MB ·{" "}
                    {new Date(item.created).toLocaleString()}
                  </td>
                  <td className="tools">
                    <button onClick={() => setVideo(item)}>Play</button>
                    <a href={`/videos/${item.file}`} download>Download</a>
                    {item.request?.script && (
                      <button onClick={() => { setScript(item.request!.script); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                        Load script
                      </button>
                    )}
                    <button className="danger" onClick={() => onDelete(item)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Step>
    </div>
  );
}

function Step({ n, title, note, children }: { n: number; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="step">
      <div className="step-head">
        <span className="step-no">{n}</span>
        <div>
          <h2>{title}</h2>
          {note && <p className="muted">{note}</p>}
        </div>
      </div>
      <div className="step-body">{children}</div>
    </section>
  );
}

function groupVoices(voices: Voice[]): [string, Voice[]][] {
  const groups = new Map<string, Voice[]>();
  for (const voice of voices) {
    const list = groups.get(voice.group) ?? [];
    list.push(voice);
    groups.set(voice.group, list);
  }
  return [...groups.entries()];
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
