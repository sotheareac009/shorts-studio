// Acting. Say where somebody goes, what they do and whose lines are theirs, and `perform` works out every joint at any
// moment: the walk with its feet planted, turning, breathing, blinking, lips that follow the voice, and the change from
// one thing to the next. Places are metres on the ground, [x, z]; the camera usually looks from +z. Times are seconds,
// read from the lines with at(), S() and E().
import * as THREE from "three";
import said from "../work/phrases.json";
import voice from "../work/voice.json";
import { clamp, ease, END, lerp, rnd, type CamKey, type V3 } from "./time";
import { actor, PU_MAO, type Actor, type Brows, type Eyes, type Look, type Mouth, type Pose } from "./who";

export type Spot = [number, number];
type H = [number, number, number];
/** Somebody or something to look at or point to: [x, z], [x, y, z], or somebody. */
export type Target = Spot | V3 | Player | ((t: number) => Spot | V3);
export type Mood = "calm" | "happy" | "sad" | "angry" | "worried" | "shocked" | "sly" | "asleep";

/** What somebody can do. Each blends in and out by itself, and several can be on at once (sit and eat, walk and wave). */
export type Doing =
  // with the arms
  | "wave" | "point" | "think" | "cheer" | "greet" | "shrug" | "hips" | "crossed" | "cover" | "facepalm" | "beckon" | "stop"
  | "hold" | "carry" | "push" | "pull" | "hit" | "dig" | "stir" | "eat" | "drink" | "phone" | "call" | "scratch" | "clap" | "drive"
  // with the whole body
  | "jump" | "laugh" | "cry" | "shock" | "shake" | "bow" | "pant" | "dance" | "sneak"
  | "sit" | "floor" | "squat" | "lie" | "fall"
  // with the head only
  | "nod" | "no" | "lookup" | "lookdown";
export interface Act {
  from: number;
  /** To the end of the film if unsaid. */
  to?: number;
  do: Doing;
  /** What to point at, wave to or reach for. */
  at?: Target;
  /** One hand only: "left" or "right" is their own. */
  hand?: "left" | "right";
  /** "sit": how high the seat is, in metres (a chair is 0.45, the edge of a stilt house more). "lie": how high the bed is. */
  high?: number;
  /** "jump": how high, 0.35 if unsaid. "shake" and others: how strong, 1 if unsaid. */
  much?: number;
  /** "hit", "dig", "jump", "clap": seconds for each go. The blow lands at from + every * (n + 0.62). */
  every?: number;
}
export interface Part {
  /** Where they are, and when. Between two different places they walk, or run when it is far for the time. One place is enough for standing still. `y` lifts them, on to a step or a floor. */
  walk: { t: number; at: Spot; y?: number }[];
  /**
   * Which way they face while not walking, from each time on. A place or somebody: they turn to them the way actors on a
   * stage do, the body half to us and the head further, so that the face is always seen. An angle is exact: 0 is the
   * camera, 1.57 is +x, 3.14 is their back. Unsaid, they turn to the camera.
   */
  face?: [number, Target | number][];
  /** Where only the head turns. `null` is straight on. */
  look?: [number, Target | null][];
  mood?: [number, Mood][];
  acts?: Act[];
  /** Whose lines these are, as `who` in work/phrases.json: "main", or one of the others. Their mouth follows the voice then. */
  voice?: string;
  /** Other times when their mouth follows the voice, for a storyteller giving their words. */
  tells?: [number, number][];
  /** The last word on any frame, for what is not here: change `p`, in the body's own units (3 high). */
  touch?: (t: number, p: Pose) => void;
}
/** Somebody in the film: `root` goes into the scene, `at(t)` is where they stand. */
export interface Player { root: THREE.Object3D; man: Actor; play: (t: number) => void; at: (t: number) => V3; /** How far they have walked, in metres. */ gone: (t: number) => number }

/* ── the voice ── */
interface Said { start: number; end: number; who?: string; spoken?: number; mood?: string }
const lines = (said as unknown as { phrases: Said[] }).phrases, loudness = (voice as unknown as { loud?: number[] }).loud ?? [];
/** How loud the voice is at `t`, 0 to 1. */
export const loud = (t: number): number => {
  if (!loudness.length) return lines.some((l) => t >= l.start && t < l.start + (l.spoken ?? l.end - l.start)) ? 0.25 + 0.75 * rnd(Math.floor(t * 9)) : 0;
  const f = t * 30, i = Math.floor(f); return lerp(loudness[i] ?? 0, loudness[i + 1] ?? 0, f - i);
};
const theirLine = (who: string | undefined, t: number) => (who ? lines.find((l) => l.who === who && t >= l.start - 0.03 && t < l.start + (l.spoken ?? l.end - l.start) + 0.05) : undefined);
/** The lips for that loudness, held for two frames so that they can be read. */
const lips = (t: number): Mouth | undefined => { const k = Math.floor(t * 15) / 15, v = Math.max(loud(k), loud(k + 0.034)); return v < 0.14 ? undefined : v < 0.4 ? "small" : v < 0.74 ? (rnd(Math.floor(t * 7)) < 0.25 ? "o" : "mid") : "grin"; };

/* ── moving about ── */
const turned = (a: number, b: number, k: number) => a + (((((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI) * k;
const STEP = 1 / 60;
/** A way over the ground with soft starts and stops. */
const way = (keys: Part["walk"]) => {
  const K = [...keys].sort((a, b) => a.t - b.t), v = K.map((k) => [k.at[0], k.y ?? 0, k.at[1]]), still = (i: number) => i < 0 || i >= K.length - 1 || Math.hypot(v[i + 1][0] - v[i][0], v[i + 1][2] - v[i][2]) < 1e-3;
  const speed = v.map((_, i) => (still(i - 1) || still(i) ? [0, 0, 0] : [0, 1, 2].map((n) => (v[i + 1][n] - v[i - 1][n]) / Math.max(1e-3, K[i + 1].t - K[i - 1].t))));
  const at = (t: number): V3 => {
    if (t <= K[0].t || K.length < 2) return v[0] as V3; if (t >= K[K.length - 1].t) return v[K.length - 1] as V3;
    let i = 0; while (t > K[i + 1].t) i++; const h = Math.max(1e-3, K[i + 1].t - K[i].t);
    // Quick to get going and quick to stop, and an even pace between.
    const s0 = speed[i].some(Boolean), s1 = speed[i + 1].some(Boolean), a = s0 ? 0 : Math.min(0.35, h * 0.3), b = s1 ? 0 : Math.min(0.35, h * 0.3), x = t - K[i].t, top = 1 / (h - a / 2 - b / 2);
    if (s0 || s1) { const u = x / h, u2 = u * u, u3 = u2 * u; return [0, 1, 2].map((n) => (2 * u3 - 3 * u2 + 1) * v[i][n] + (u3 - 2 * u2 + u) * h * speed[i][n] + (3 * u2 - 2 * u3) * v[i + 1][n] + (u3 - u2) * h * speed[i + 1][n]) as V3; }
    const k = x < a ? (top * x * x) / (2 * a) : x > h - b ? 1 - (top * (h - x) ** 2) / (2 * b) : top * (x - a / 2);
    return [0, 1, 2].map((n) => lerp(v[i][n], v[i + 1][n], k)) as V3;
  };
  return at;
};
const spotOf = (target: Target, t: number): V3 => { const p = typeof target === "function" ? target(t) : "man" in target ? ((q) => [q[0], q[1] + 1.35, q[2]] as V3)(target.at(t)) : target; return p.length === 2 ? [p[0], 1.35, p[1]] : (p as V3); };
/** The last key that has begun. */
const since = <T,>(keys: [number, T][] | undefined, t: number): [number, T, T | undefined] | undefined => { let got: [number, T, T | undefined] | undefined; for (const [from, what] of keys ?? []) if (t >= from) got = [from, what, got?.[1]]; return got; };

const REST: H = [0.5, 1.12, 0.1], SHOULDER: H = [0.25, 1.74, 0];
const FACES: Record<Mood, { eyes: Eyes; mouth: Mouth; brows: Brows }> = {
  calm: { eyes: "open", mouth: "smile", brows: "none" }, happy: { eyes: "happy", mouth: "grin", brows: "up" }, sad: { eyes: "open", mouth: "sad", brows: "sad" }, angry: { eyes: "open", mouth: "sad", brows: "angry" },
  worried: { eyes: "open", mouth: "flat", brows: "sad" }, shocked: { eyes: "wide", mouth: "o", brows: "up" }, sly: { eyes: "happy", mouth: "smile", brows: "angry" }, asleep: { eyes: "shut", mouth: "flat", brows: "none" },
};
/** Up quickly, down slowly: 0 at 0, 1 at 0.62, 0 again at 1. For blows. */
const blow = (u: number) => (u < 0.45 ? -ease(0, 0.45, u) : u < 0.62 ? lerp(-1, 1, ((u - 0.45) / 0.17) ** 2) : 1 - ease(0.7, 1, u));

let made = 0;
/** Give somebody their part. `who` is a look, or an actor already built. */
export const perform = (who: Look | Actor = PU_MAO, part: Part): Player => {
  const man = "pose" in who ? who : actor(who), root = new THREE.Group(), tilt = new THREE.Group(); root.add(tilt); tilt.add(man.root);
  const place = way(part.walk), acts = part.acts ?? [], seed = ++made * 1.37, unit = man.size;
  // How far they have come and where in the stride that is, for every moment, so that a planted foot stays planted.
  const N = Math.ceil(END / STEP) + 2, far = new Float32Array(N), stride = new Float32Array(N), pace = (t: number) => { const a = place(t - 0.03), b = place(t + 0.03); return Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.06 / unit; };
  const long = (v: number) => (man.look.bottomKind === "sampot" || man.look.bottomKind === "dress" ? 0.7 : 1) * lerp(0.2, 0.44, clamp((v - 0.7) / 3.6));
  for (let i = 1; i < N; i++) { const a = place((i - 1) * STEP), b = place(i * STEP), d = Math.hypot(b[0] - a[0], b[2] - a[2]) / unit; far[i] = far[i - 1] + d; stride[i] = stride[i - 1] + d / (4 * long(pace(i * STEP))); }
  const read = (table: Float32Array, t: number) => { const x = clamp(t / STEP, 0, N - 1.001), i = Math.floor(x); return lerp(table[i], table[i + 1], x - i); };
  const heading = (t: number, keep: number) => { const a = place(t - 0.12), b = place(t + 0.12), dx = b[0] - a[0], dz = b[2] - a[2]; return Math.hypot(dx, dz) < 1e-3 ? keep : Math.atan2(dx, dz); };
  /** Where the body turns, and how much further the head does. */
  const facing = (t: number, p: V3): [number, number] => {
    const angle = (what: Target | number | undefined): [number, number] => { if (what === undefined) return [0, 0]; if (typeof what === "number") return [what, 0]; const q = spotOf(what, t), a = Math.atan2(q[0] - p[0], q[2] - p[2]), body = Math.sign(a) * Math.min(Math.abs(a) * 0.55, 0.78); return [body, clamp(a - body, -0.3, 0.3)]; };
    const got = since(part.face, t); if (!got) return [0, 0]; const a = angle(got[2]), b = angle(got[1]), k = ease(got[0], got[0] + 0.4, t); return [turned(a[0], b[0], k), lerp(a[1], b[1], k)];
  };

  const play = (t: number) => {
    const here = place(t), v = pace(t), walk = ease(0.12, 0.8, v), run = ease(2.6, 4, v), [face, more] = facing(t, here), yaw = turned(face, heading(t, face), walk);
    // How strongly each thing is being done just now.
    const on = acts.map((a) => { const to = a.to ?? END + 9, soft = Math.min(0.28, (to - a.from) / 2.5); return ease(a.from, a.from + soft, t) * (1 - ease(to - soft, to, t)); });
    const doing = (what: Doing) => { let k = 0; acts.forEach((a, i) => { if (a.do === what) k = Math.max(k, on[i]); }); return k; };
    const breath = Math.sin(t * 2.3 + seed), p: Required<Omit<Pose, "eyes" | "mouth" | "brows">> = { left: [-0.5, 1.12, 0.1], right: [...REST], feet: [[-0.155, 0.1, 0], [0.155, 0.1, 0]], pitch: [0, 0], splay: 0.12, turn: 0, tip: 0.02 * Math.sin(t * 0.9 + seed), nod: 0.012 * breath, bob: 0.006 * breath - 0.004, lean: 0, sway: 0.008 * Math.sin(t * 1.1 + seed), twist: 0, squash: 1, tears: 0 };
    let lift = 0, laid = 0, bed = 0, tumble = 0;
    p.turn = more * (1 - walk);
    p.left = [-0.5 - 0.012 * breath, 1.12 + 0.012 * breath, 0.1]; p.right = [0.5 + 0.012 * breath, 1.12 + 0.012 * breath, 0.1];

    if (walk > 0) {
      const step = read(stride, t), reach = long(v), feet: H[] = [[...(p.feet[0] as H)], [...(p.feet[1] as H)]];
      [0, 0.5].forEach((off, i) => { const q = (step + off) % 1, s = q < 0.5 ? 0 : (q - 0.5) * 2, z = q < 0.5 ? reach - reach * 4 * q : -reach + reach * 2 * s * s * (3 - 2 * s); feet[i] = [i ? 0.12 : -0.12, 0.1 + Math.sin(Math.PI * s) * (0.15 + 0.16 * run) * walk, z * walk]; p.pitch[i] = (q < 0.5 ? 0.3 * Math.max(0, 1 - q * 9) : s < 0.5 ? -0.75 * Math.sin(Math.PI * s * 2) : 0.4 * Math.sin((s - 0.5) * Math.PI)) * walk; });
      p.feet = [feet[0], feet[1]]; const beat = Math.cos(step * Math.PI * 2), hop = -Math.cos(step * Math.PI * 4);
      p.bob += (-0.065 - 0.05 * run + (0.03 + 0.05 * run) * hop) * walk; p.lean += (0.06 + 0.2 * run) * walk; p.twist = -0.1 * beat * walk; p.sway += 0.035 * Math.sin(step * Math.PI * 2) * walk; p.tip += -0.03 * Math.sin(step * Math.PI * 2) * walk; p.nod += (-0.04 - 0.1 * run + 0.02 * hop) * walk;
      const swing = (s: number): H => [s * 0.46, 1.18 + 0.1 * Math.abs(beat) + 0.28 * run, 0.08 + 0.14 * run + s * (0.42 + 0.1 * run) * beat]; p.left = mix(p.left as H, swing(-1), walk); p.right = mix(p.right as H, swing(1), walk);
      // On their way they still look a little toward us.
      p.turn += clamp(turned(yaw, 0, 1) - yaw, -0.42, 0.42) * walk;
    }

    const mood = since(part.mood, t)?.[1] ?? "calm", line = theirLine(part.voice, t), telling = part.tells?.some(([a, b]) => t >= a && t < b), speaking = !!line || !!telling;
    const show = { ...FACES[mood] }; if (line?.mood && !part.mood) { const m = ({ laughing: "happy", happy: "happy", angry: "angry", sad: "sad", scared: "shocked", surprised: "shocked", excited: "happy" } as Record<string, Mood>)[line.mood]; if (m) Object.assign(show, FACES[m]); }
    if (speaking) {
      // Nobody talks with still hands and a still head.
      const k = clamp(loud(t) * 1.4), a = t * 2.6 + seed, l = 0.5 + 0.5 * Math.sin(a), r = 0.5 + 0.5 * Math.sin(a + 2.2), up = mood === "angry" ? 0.25 : mood === "sad" ? -0.12 : 0;
      p.nod += 0.05 * Math.sin(t * 8.5) * k; p.tip += 0.05 * Math.sin(t * 2.1 + seed); p.sway += 0.025 * Math.sin(t * 2.6 + seed);
      if (walk < 0.5) { p.left = mix(p.left as H, [-0.46, 1.42 + 0.2 * l + up + 0.05 * Math.sin(t * 9), 0.46], 0.25 + 0.65 * ease(0.35, 0.8, l)); p.right = mix(p.right as H, [0.46, 1.42 + 0.2 * r + up + 0.05 * Math.sin(t * 9 + 1), 0.46], 0.25 + 0.65 * ease(0.35, 0.8, r)); }
    }

    /** The way to a target as they see it: [right, up, forward] in the body's own units, from the ground they stand on. */
    const seen = (target: Target): H => { const q = spotOf(target, t), dx = (q[0] - here[0]) / unit, dz = (q[2] - here[2]) / unit; return [dx * Math.cos(yaw) - dz * Math.sin(yaw), (q[1] - here[1]) / unit, dx * Math.sin(yaw) + dz * Math.cos(yaw)]; };
    const gaze = since(part.look, t); let look = 0, up = 0;
    if (gaze) { const eye = (g: Target | null | undefined): [number, number] => { if (!g) return [0, 0]; const q = seen(g); const a = Math.atan2(q[0], q[2]), most = clamp(1.12 - Math.sign(a) * turned(0, yaw, 1), 0.25, 1.05); return [clamp(a, -most, most), clamp(-(q[1] - 2.3) / Math.max(1, Math.hypot(q[0], q[2])), -0.5, 0.5)]; }, k = ease(gaze[0], gaze[0] + 0.25, t), a = eye(gaze[2]), b = eye(gaze[1]); look = lerp(a[0], b[0], k); up = lerp(a[1], b[1], k); p.turn = lerp(p.turn, look, gaze[1] || k < 1 ? 1 : 0); p.nod += up; }

    acts.forEach((a, i) => {
      const w = on[i]; if (w <= 0) return; const s = t - a.from, much = a.much ?? 1, L = a.hand !== "right", Rt = a.hand !== "left", main = a.hand ?? "right";
      const both = (x: number, y: number, z: number, k = w) => { if (L) p.left = mix(p.left as H, [-x, y, z], k); if (Rt) p.right = mix(p.right as H, [x, y, z], k); };
      const one = (x: number, y: number, z: number, side = main) => { if (side === "left") p.left = mix(p.left as H, [-x, y, z], w); else p.right = mix(p.right as H, [x, y, z], w); };
      const put = (o: Partial<typeof show>) => { if (w > 0.5 && !(o.mouth && speaking)) Object.assign(show, o); else if (w > 0.5) { const { mouth: _, ...rest } = o; Object.assign(show, rest); } };
      const every = a.every ?? 0.9, u = (((s / every) % 1) + 1) % 1, hit = blow(u);
      switch (a.do) {
        case "wave": one(0.7 + 0.13 * Math.sin(s * 15), 2.2, 0.18); p.tip += 0.06 * Math.sin(s * 5) * w; if (mood === "calm") put({ eyes: "happy", mouth: "grin" }); break;
        case "beckon": one(0.42, 1.85 + 0.14 * Math.sin(s * 11), 0.5 - 0.08 * Math.sin(s * 11)); break;
        case "stop": both(0.3, 1.85, 0.6); break;
        case "point": { const q = a.at ? seen(a.at) : ([0.6, 2, 1] as H), side = a.hand ?? (q[0] < 0 ? "left" : "right"), sx = side === "left" ? -1 : 1, d = new THREE.Vector3(q[0] - sx * SHOULDER[0], q[1] - SHOULDER[1], q[2]).normalize().multiplyScalar(0.76), h: H = [sx * SHOULDER[0] + d.x, SHOULDER[1] + d.y + 0.02 * Math.sin(s * 9), d.z]; if (side === "left") p.left = mix(p.left as H, h, w); else p.right = mix(p.right as H, h, w); break; }
        case "think": one(0.13, 1.82, 0.5); one(0.02, 1.4, 0.42, main === "left" ? "right" : "left"); p.tip += 0.12 * w; p.nod -= 0.06 * w; put({ brows: "up", mouth: "flat" }); break;
        case "scratch": one(0.5, 2.55 + 0.05 * Math.sin(s * 22), 0.22); p.tip -= 0.1 * w; put({ mouth: "flat", brows: "sad" }); break;
        case "cheer": both(0.62 + 0.04 * Math.sin(s * 12), 2.68 + 0.08 * Math.sin(s * 12), 0.1); p.nod -= 0.1 * w; put({ eyes: "happy", mouth: "grin" }); break;
        case "clap": both(0.05 + 0.24 * Math.abs(Math.cos((s / (a.every ?? 0.36)) * Math.PI)), 1.62, 0.54); put({ eyes: "happy", mouth: "grin" }); break;
        case "greet": both(0.035, 1.76, 0.52); p.nod += 0.24 * w * ease(0.15, 0.5, s); p.lean += 0.1 * w * ease(0.15, 0.5, s); if (mood === "calm") put({ eyes: "happy" }); break;
        case "bow": both(0.42, 1.15, 0.25); p.lean += 0.6 * w; p.nod += 0.2 * w; break;
        case "shrug": both(0.66, 1.62, 0.34); p.tip += 0.12 * w; p.bob += 0.02 * w; put({ brows: "up", mouth: "flat" }); break;
        case "hips": both(0.4, 1.28, 0.08); break;
        case "crossed": p.left = mix(p.left as H, [0.14, 1.52, 0.43], w); p.right = mix(p.right as H, [-0.14, 1.44, 0.46], w); break;
        case "cover": both(0.16, 2.02, 0.56); break;
        case "facepalm": one(0.1, 2.38, 0.56); p.nod += 0.2 * w; put({ eyes: "shut", mouth: "flat" }); break;
        case "hold": both(0.24, 1.55, 0.58); break;
        case "carry": both(0.27, 1.22, 0.6); p.lean -= 0.07 * w; break;
        case "push": both(0.26, 1.62, 0.7); p.lean += 0.3 * w; break;
        case "pull": both(0.12, 1.42, 0.66); p.lean -= 0.24 * w * (0.8 + 0.2 * Math.sin(s * 6)); break;
        case "drive": both(0.34, 1.62, 0.6); break;
        case "hit": { const h: H = [0.1, 1.86 - 0.72 * hit, 0.46 + 0.16 * hit]; one(h[0] + 0.16, h[1], h[2]); if (!a.hand) one(h[0] - 0.02, h[1] - 0.1, h[2] - 0.02, "left"); p.lean += (0.08 + 0.14 * hit) * w; break; }
        case "dig": { p.right = mix(p.right as H, [0.16, 1.5 - 0.42 * hit, 0.5 + 0.14 * hit], w); p.left = mix(p.left as H, [-0.12, 1.78 - 0.3 * hit, 0.36], w); p.lean += (0.26 + 0.2 * hit) * w; p.bob -= 0.08 * w; break; }
        case "stir": one(0.4 + 0.1 * Math.cos(s * 6.2), 1.66, 0.5 + 0.1 * Math.sin(s * 6.2)); p.nod += 0.14 * w; p.lean += 0.06 * w; break;
        case "eat": { const k = 0.5 - 0.5 * Math.cos(s * 4.4); one(lerp(0.26, 0.09, k), lerp(1.42, 1.9, k), lerp(0.5, 0.57, k)); one(0.16, 1.4, 0.52, main === "left" ? "right" : "left"); p.nod += 0.1 * (1 - k) * w; if (w > 0.5 && !speaking) show.mouth = k > 0.72 ? "mid" : Math.sin(s * 13) > 0 ? "small" : "smile"; break; }
        case "drink": one(0.07, 1.96, 0.58); p.nod -= 0.22 * w; put({ eyes: "shut", mouth: "small" }); break;
        case "phone": one(0.15, 1.66, 0.54); p.nod += 0.17 * w; break;
        case "call": one(0.52, 2.24, 0.14); p.tip += (main === "left" ? 1 : -1) * 0.1 * w; break;
        case "jump": { const e = a.every ?? 0.62, q = (((s / e) % 1) + 1) % 1, air = clamp((q - 0.24) / 0.6), fly = air > 0 && air < 1 ? 4 * air * (1 - air) : 0, down = Math.max(1 - Math.abs(q - 0.12) / 0.12, q > 0.84 ? (q - 0.84) / 0.16 : 0, 0); lift += ((a.much ?? 0.35) / unit) * fly * w; p.bob -= 0.2 * down * w; p.squash = 1 + (0.06 * fly - 0.07 * down) * w; p.feet = p.feet.map((f, n) => [f[0] * (1 + 0.5 * fly * w), f[1] + 0.16 * fly * w, f[2] - n * 0.1 * fly * w]) as [H, H]; break; }
        case "laugh": { const k = Math.abs(Math.sin(s * 10)); if (!acts.some((b, j) => j !== i && on[j] > 0.4 && ["point", "clap", "hold", "carry", "eat"].includes(b.do))) both(0.17, 1.36, 0.45); p.bob += 0.035 * k * w * much; p.nod -= 0.16 * w; p.lean += 0.06 * Math.sin(s * 3) * w; p.tip += 0.07 * Math.sin(s * 3.3) * w; if (w > 0.5) { show.eyes = "happy"; show.brows = "up"; show.mouth = k > 0.35 ? "grin" : "mid"; } break; }
        case "cry": both(0.2, 2.2 + 0.03 * Math.sin(s * 9), 0.55); p.nod += 0.16 * w; p.bob += 0.014 * Math.sin(s * 13) * w; p.tears = w > 0.3 ? (s * 0.45) % 0.98 + 0.01 : 0; put({ eyes: "shut", mouth: "sad", brows: "sad" }); break;
        case "shock": { both(0.62 + 0.022 * Math.sin(t * 60) * (1 - ease(0.6, 1.1, s)), 2.05, 0.32); p.nod -= 0.08 * w; p.lean -= 0.1 * w; const pop = Math.sin(Math.PI * clamp(s / 0.26)); lift += 0.12 * pop * much; if (w > 0.4) Object.assign(show, FACES.shocked, speaking ? { mouth: "small" } : {}); break; }
        case "shake": { const k = 0.02 * Math.sin(t * 58) * w * much; p.sway += k * 0.8; both(0.22 + k, 1.66, 0.42); put({ eyes: "wide", mouth: "flat", brows: "sad" }); break; }
        case "pant": { const k = Math.sin(s * 8); both(0.26, 1.06, 0.42); p.lean += (0.34 + 0.03 * k) * w; p.bob += 0.014 * k * w; put({ eyes: "shut", mouth: k > 0 ? "mid" : "small" }); break; }
        case "dance": { const b = s * 5.2; p.sway += 0.13 * Math.sin(b) * w; p.bob -= 0.05 * Math.abs(Math.sin(b)) * w; p.twist += 0.2 * Math.sin(b) * w; p.left = mix(p.left as H, [-0.55, 1.75 + 0.32 * Math.sin(b), 0.35], w); p.right = mix(p.right as H, [0.55, 1.75 - 0.32 * Math.sin(b), 0.35], w); p.feet[0][1] += 0.1 * Math.max(0, Math.sin(b)) * w; p.feet[1][1] += 0.1 * Math.max(0, -Math.sin(b)) * w; put({ eyes: "happy", mouth: "grin" }); break; }
        case "sneak": both(0.3, 1.56, 0.45); p.bob -= 0.16 * w; p.lean += 0.22 * w; p.nod -= 0.12 * w; break;
        case "sit": { const y = (a.high ?? 0.45) / unit, drop = y - 0.97, foot = Math.max(0.1, y - 0.42); p.bob += drop * w; p.feet = [mix(p.feet[0] as H, [-0.17, foot, 0.62], w), mix(p.feet[1] as H, [0.17, foot, 0.62], w)]; if (!speaking) both(0.2, 1.28, 0.46, w * 0.95); break; }
        case "floor": { p.bob -= 0.96 * w; p.splay = lerp(p.splay, 2.4, w); p.feet = [mix(p.feet[0] as H, [0.2, 0.09, 0.44], w), mix(p.feet[1] as H, [-0.2, 0.09, 0.52], w)]; if (!speaking) both(0.3, 1.3, 0.42, w * 0.95); break; }
        case "squat": p.bob -= 0.62 * w; p.lean += 0.2 * w; p.splay = lerp(p.splay, 0.5, w); p.feet = [mix(p.feet[0] as H, [-0.2, 0.1, 0.08], w), mix(p.feet[1] as H, [0.2, 0.1, 0.08], w)]; if (!speaking) both(0.26, 1.2, 0.5, w * 0.9); break;
        case "lie": laid = Math.max(laid, w); bed = Math.max(bed, ((a.high ?? 0) * w) / unit); both(0.2, 1.4, 0.4); if (!speaking && !part.mood) put({ eyes: "shut", mouth: "flat" }); break;
        case "fall": { const k = clamp(s / 0.45); tumble = Math.max(tumble, k * k * w); const land = Math.sin(Math.PI * clamp((s - 0.45) / 0.25)); lift += 0.12 * land; both(0.72, 1.95, 0.1); put({ eyes: s < 0.6 ? "wide" : "shut", mouth: "o" }); break; }
        case "nod": p.nod += 0.16 * Math.sin(s * 8.5) * w; break;
        case "no": p.turn += 0.34 * Math.sin(s * 9) * w; put({ mouth: "flat" }); break;
        case "lookup": p.nod -= 0.36 * w; break;
        case "lookdown": p.nod += 0.32 * w; break;
      }
    });
    if (gaze && gaze[1] && doing("no") <= 0) p.turn = clamp(p.turn, -1.05, 1.05);
    const mouth = speaking ? lips(t) ?? (show.mouth === "grin" || show.mouth === "o" || show.mouth === "mid" ? "smile" : show.mouth) : show.mouth;
    // A blink every few seconds, never the same moment for two people.
    if (show.eyes === "open" && (t + seed * 1.9) % (2.3 + (seed % 1)) < 0.11) show.eyes = "shut";
    const full: Pose = { ...p, eyes: show.eyes, mouth, brows: show.brows }; part.touch?.(t, full);
    const down = Math.max(laid, tumble);
    root.position.set(here[0], here[1] + (lift + bed + 0.34 * down) * unit, here[2]); root.rotation.y = yaw; tilt.rotation.x = (-Math.PI / 2) * down; man.pose(full);
  };
  return { root, man, play, at: place, gone: (t) => read(far, t) * unit };
};
function mix(a: H, b: H, k: number): H { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }

/** Where somebody's hand is at `t`, in the world: 1 is their right. For a camera on what they hold. */
export const handOf = (who: Player, t: number, side: -1 | 1 = 1): V3 => { who.play(t); const top = who.root.parent ?? who.root; top.updateWorldMatrix(true, true); return who.man.hands[side < 0 ? 0 : 1].getWorldPosition(new THREE.Vector3()).toArray() as V3; };

/* ── the camera ── */
export type Size = "face" | "half" | "full" | "wide" | "far";
const HIGH: Record<Size, number> = { face: 1.45, half: 2.05, full: 2.75, wide: 4.6, far: 9 };
/**
 * A camera key that frames somebody or a place on the ground. `size`: "face", "half" (from the waist), "full" (head to feet), "wide", "far".
 * For somebody sitting give the place as [x, -0.35, z]. For a thing in a hand give `handOf(player, t)`, with `size` "face" and `close` 0.5.
 * Two people need `apart`, the metres between them; the camera steps back until both fit a tall picture. `side` walks it
 * round them (radians, 0 is from +z), `up` lifts it, `close` 0.9 is a little nearer: use it in a second key to move slowly in.
 */
export const shot = (t: number, on: Player | Spot | V3, size: Size = "full", { side = 0.25, up = 0.25, close = 1, apart = 0, fov = 36, tall = 1.7, shift = 0, wide = false } = {}): CamKey => {
  const p = "man" in on ? on.at(t) : on.length === 2 ? ([on[0], 0, on[1]] as V3) : on, k = Math.tan((fov * Math.PI) / 360) * 2, aspect = wide ? 16 / 9 : 9 / 16;
  const high = Math.max(HIGH[size] * (tall / 1.7), apart ? (apart + 1.25) / aspect : 0) * close, d = high / k;
  // The words sit low in the picture, so what matters is kept above them.
  const at = on as number[], held = !("man" in on) && at.length === 3 && at[1] > 0.3;
  const y = held ? p[1] : p[1] + (size === "face" ? tall * 0.84 : size === "half" ? tall * 0.68 : Math.max(tall * 0.46, high * 0.27)) - high * (size === "face" || size === "half" ? 0.06 : 0);
  const a = side, e = Math.atan2(up * high * 0.5, d);
  return { t, from: [p[0] + Math.sin(a) * Math.cos(e) * d + shift, y + Math.sin(e) * d, p[2] + Math.cos(a) * Math.cos(e) * d], to: [p[0] + shift, y, p[2]], fov };
};
