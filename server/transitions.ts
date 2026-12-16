/**
 * What happens between two scenes.
 *
 * A hard cut is right for a video whose scenes are an argument — each picture
 * arrives as a new fact. It is wrong for one whose scenes are a mood, where a
 * cut every four seconds reads as a slideshow. Which of those a video is, is
 * not something the engine can know, so it is a setting.
 *
 * The timeline must not move. Captions are timed from the voice, scene by
 * scene, before a single frame is drawn, and a transition that ate half a
 * second at every cut would slide every caption out of step with the words by
 * the end of the video. So each clip but the last is extended by the length of
 * the transition — a held frame, no audio — and the transition is played over
 * that held tail. Scene 5 still starts at exactly the second scene 5 starts
 * at, with or without transitions, at any length.
 */

/** A look, and the ffmpeg transition that makes it. */
interface Look {
  label: string;
  /**
   * The `xfade` transition to use. Empty means a straight cut, which is not
   * an effect at all: the clips are concatenated without re-encoding.
   */
  xfade: string;
  /**
   * Extra zoom on the arriving picture, settling to its normal size over the
   * length of the transition. `xfade` has a zoom-in but no zoom-out, so this
   * is how a picture pulls back as it arrives.
   */
  settle?: number;
}

/**
 * The transitions on offer, in the order the picker shows them.
 *
 * These are chosen, not listed: ffmpeg has 57 of them and most are wrong for
 * a vertical short — squeezes, pixel dissolves and slices that read as a 2004
 * screensaver. What is left is what a video editor would actually reach for.
 */
export const TRANSITIONS = {
  cut: { label: "Cut", xfade: "" },
  dissolve: { label: "Dissolve", xfade: "fade" },
  black: { label: "Dip to black", xfade: "fadeblack" },
  flash: { label: "Flash", xfade: "fadewhite" },
  zoomin: { label: "Zoom in", xfade: "zoomin" },
  zoomout: { label: "Zoom out", xfade: "fade", settle: 0.18 },
  slide: { label: "Slide up", xfade: "coverup" },
  across: { label: "Slide across", xfade: "slideleft" },
  wipe: { label: "Soft wipe", xfade: "smoothleft" },
  iris: { label: "Iris", xfade: "circleopen" },
  whip: { label: "Whip", xfade: "hblur" },
} as const;

export type TransitionName = keyof typeof TRANSITIONS;

/** What the page asks for. */
export interface TransitionRequest {
  name?: string;
  /** How long one transition lasts. Clamped to something a scene can hold. */
  seconds?: number;
}

/** What the render uses: a name it recognises and a length it can play. */
export interface Transition {
  name: TransitionName;
  label: string;
  xfade: string;
  settle: number;
  seconds: number;
}

const DEFAULT_SECONDS = 0.4;

/**
 * Read the request, and make it safe.
 *
 * The name indexes the catalogue above and is never used as text: it ends up
 * inside an ffmpeg filter graph, where a string from a web request has no
 * business being. The length is clamped to the scenes it has to fit inside —
 * a one-second dissolve across a 0.8-second scene is not a slow transition,
 * it is a failed render.
 */
export function readTransition(want: TransitionRequest | undefined, lengths: number[]): Transition {
  const name: TransitionName =
    want?.name && Object.hasOwn(TRANSITIONS, want.name) ? (want.name as TransitionName) : "cut";
  const look: Look = TRANSITIONS[name];

  const asked = Number(want?.seconds);
  let seconds = Number.isFinite(asked) && asked > 0 ? asked : DEFAULT_SECONDS;
  seconds = Math.min(1.2, Math.max(0.15, seconds));
  // No transition may be longer than a scene it runs across can spare.
  const shortest = lengths.length ? Math.min(...lengths) : seconds;
  seconds = Math.min(seconds, shortest * 0.6);

  if (!look.xfade || lengths.length < 2 || seconds < 0.1) {
    return { name: "cut", label: TRANSITIONS.cut.label, xfade: "", settle: 0, seconds: 0 };
  }
  return { name, label: look.label, xfade: look.xfade, settle: look.settle ?? 0, seconds };
}

/**
 * The arguments that stitch the clips together with the transition on.
 *
 * Every clip is an input, and every clip grows a tail of held frames (`tpad`)
 * for the transition to be played over. Each transition is centred on the cut
 * — it starts half a transition before the next line begins and finishes half
 * a transition after — which is where an editor would put it: the new picture
 * is fully there just as the new line gets going, rather than still arriving.
 *
 * The arithmetic is what keeps the timeline still. Scene k is placed at its
 * own start time less half a transition, so the lead is the same at every cut
 * and never accumulates, and the last clip's tail is half a transition rather
 * than a whole one, which makes the finished body exactly as long as the
 * captions expect.
 *
 * The audio is simply laid end to end: the voice is not crossfaded, because
 * two people talking over each other is not a transition.
 */
export function stitchWith(
  clips: string[],
  lengths: number[],
  transition: Transition,
  out: string,
  fps: number,
): string[] {
  const span = transition.seconds;
  const half = span / 2;
  const d = span.toFixed(3);
  const parts: string[] = [];

  clips.forEach((_, i) => {
    // A whole transition of tail on every clip but the last, which needs only
    // the half that runs past the end of the video's last line.
    const tail = i < clips.length - 1 ? span : half;
    parts.push(`[${i}:v]tpad=stop_mode=clone:stop_duration=${tail.toFixed(3)}[p${i}]`);
  });

  let chain = "[p0]";
  let start = 0;
  for (let i = 1; i < clips.length; i++) {
    start += lengths[i - 1];
    const label = `[x${i}]`;
    parts.push(
      `${chain}[p${i}]xfade=transition=${transition.xfade}` +
        `:duration=${d}:offset=${Math.max(0, start - half).toFixed(3)}${label}`,
    );
    chain = label;
  }

  parts.push(`${clips.map((_, i) => `[${i}:a]`).join("")}concat=n=${clips.length}:v=0:a=1[a]`);

  return [
    ...clips.flatMap((clip) => ["-i", clip]),
    "-filter_complex", parts.join(";"),
    "-map", chain,
    "-map", "[a]",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
    "-r", String(fps),
    out,
  ];
}
