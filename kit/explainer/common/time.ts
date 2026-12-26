// When things happen. The voice is finished before anything is drawn, so every moment is read off its lines and
// never typed in as a second: the same film spoken again in another language then still fits.
import timing from "../work/phrases.json";

export interface Line { text: string; start: number; end: number }
const said = timing as unknown as { duration: number; frames: number; phrases: Line[] };

export const FPS = 30;
export const LINES = said.phrases;
export const TOTAL = said.frames;
/** The end of the film. The last word is over a few seconds before it. */
export const END = TOTAL / FPS;
export const LAST_WORD = LINES[LINES.length - 1].end;
const line = (i: number) => LINES[Math.max(0, Math.min(LINES.length - 1, i < 0 ? LINES.length + i : i))];
/** When line `i` starts and ends, in seconds. Counted from nought, and from the back with a minus. */
export const S = (i: number) => line(i).start;
export const E = (i: number) => line(i).end;
/** Part of the way through line `i`: 0 is its first word, 1 is its last. */
export const at = (i: number, part = 0) => S(i) + (E(i) - S(i)) * part;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** 0 before `a`, 1 after `b`, and smooth between. */
export const ease = (a: number, b: number, t: number) => { const x = clamp((t - a) / Math.max(1e-6, b - a)); return x * x * (3 - 2 * x); };
/** 0 before `a`, then up to 1 with a bounce past it. For things that pop in or land. */
export const spring = (a: number, t: number, takes = 0.5) => { const x = (t - a) / takes; return x <= 0 ? 0 : x >= 2.2 ? 1 : 1 - Math.exp(-4.2 * x) * Math.cos(9 * x); };
/** 1 between two moments and 0 outside them, with soft edges. */
export const during = (a: number, b: number, t: number, soft = 0.25) => ease(a, a + soft, t) * (1 - ease(b - soft, b, t));
/** The same numbers every time: never Math.random(), or two frames would not match. */
export const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
export const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export type V3 = [number, number, number];
export interface CamKey { t: number; from: V3; to: V3; fov?: number }
/** A smooth path through the camera's keys, with no overshoot. */
export function camAt(keys: CamKey[], t: number): { from: V3; to: V3; fov: number } {
  const K = keys.map((k) => [k.t, ...k.from, ...k.to, k.fov ?? 42]);
  const out = (v: number[]) => ({ from: v.slice(0, 3) as V3, to: v.slice(3, 6) as V3, fov: v[6] });
  if (K.length === 1 || t <= K[0][0]) return out(K[0].slice(1));
  if (t >= K[K.length - 1][0]) return out(K[K.length - 1].slice(1));
  let i = 0;
  while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)], h = c[0] - b[0] || 1e-6, u = clamp((t - b[0]) / h), u2 = u * u, u3 = u2 * u;
  return out(b.slice(1).map((_, j) => {
    const n = j + 1, m0 = ((c[n] - a[n]) / Math.max(0.2, c[0] - a[0])) * h * 0.55, m1 = ((d[n] - b[n]) / Math.max(0.2, d[0] - b[0])) * h * 0.55;
    return (2 * u3 - 3 * u2 + 1) * b[n] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * c[n] + (u3 - u2) * m1;
  }));
}
