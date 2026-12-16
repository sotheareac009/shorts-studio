/**
 * The lesson's own sounds.
 *
 * ── Why these are made rather than fetched ─────────────────────────────────
 *
 * Every other part of this mode is drawn by the engine, and the sound is the
 * same: there is no sample pack here, nothing downloaded, nothing to license
 * and nothing to go missing on another machine. Each cue is a few hundred
 * milliseconds of sine and filtered noise, built by ffmpeg from a formula.
 * Six formulas is the whole library.
 *
 * ── Why they are in the film and not in the voice pass ─────────────────────
 *
 * A lesson is rendered with a silent audio track purely so the voiceover
 * filter graph has a `[0:a]` to mix against. Putting the cues *there* means
 * the pass that already exists does the right thing with them for free: the
 * narration ducks them by `under` dB while it speaks, so a tick under a
 * sentence sits politely beneath it, and a tick in the question's thinking
 * silence comes through at its own level. Nothing in voice.ts had to learn
 * about sound effects.
 *
 * ── Where they land ────────────────────────────────────────────────────────
 *
 * On the frame, because page.ts draws from the same numbers. The answer
 * reveal is the clearest case: the page starts turning the right option green
 * at 0.95s into the card and the voice now waits until 1.5 (see `REVEAL`), so
 * the chime has that gap to itself — which is the point of it. The countdown
 * ticks are placed on the integer seconds the on-screen number changes at,
 * and only in the last few, where the voice has stopped and the viewer is
 * deciding.
 */
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { ffmpeg } from "../../ffmpeg.ts";
import { QUIET, type Plan } from "./plan.ts";

/** A sound, and how loud it sits in the finished film. */
interface Cue {
  /** Which formula makes it. */
  kind: CueKind;
  /** Seconds from the start of the film. */
  at: number;
}

export type CueKind = "card" | "ask" | "tick" | "last" | "right" | "step" | "end";

/**
 * The formulas.
 *
 * `make` is an ffmpeg filter chain producing one mono stream named `[a]`, at
 * 48 kHz. Levels are in the chain rather than applied later, so a cue is one
 * file and the mix is nothing but delays.
 *
 * The levels matter more than the timbres. These are a lesson's sounds, not a
 * game's: a viewer should finish the video without having noticed any of them
 * except the one on the answer, which is the only one asked to pull the eye.
 *
 * Each `volume` is set from a measurement of the file it makes, not from the
 * arithmetic, because the arithmetic is wrong in a way that is easy to miss:
 * ffmpeg's `sine` is not a full-scale source — a bare one measures -18 dBFS —
 * so a chain that reads as ending at -15 dB ends at -30. The peak each recipe
 * really comes out at is written above it. The noise sources are seeded for
 * the same reason every frame is a function of time: the same lesson has to
 * render to the same file twice.
 */
const RECIPES: Record<CueKind, { seconds: number; make: string; why: string }> = {
  // A card arrives. Barely there — felt, not heard. Nineteen of these play in
  // a two-minute lesson, so anything with a tone in it would become a tune.
  // Measures -38 dBFS peak — felt, not heard.
  card: {
    seconds: 0.18,
    why: "a card arrives",
    make:
      "anoisesrc=color=brown:amplitude=0.6:seed=4201:duration=0.18,highpass=f=300,lowpass=f=1800," +
      "afade=t=out:st=0:d=0.16:curve=exp,volume=-17dB[a]",
  },
  // The question appears: two notes going up, which is what a question does
  // to a voice. Says "you are being asked something" before a word is spoken.
  // Measures -26 dBFS peak — clear, but it is not the event.
  ask: {
    seconds: 0.44,
    why: "a question appears",
    make:
      "sine=frequency=587.33:duration=0.2,afade=t=out:st=0.02:d=0.18:curve=exp[a0];" +
      "sine=frequency=880:duration=0.34,adelay=140:all=1,afade=t=out:st=0.16:d=0.2:curve=exp[a1];" +
      "[a0][a1]amix=inputs=2:normalize=0,volume=-8dB[a]",
  },
  // The clock. Dry and wooden, no pitch to speak of, so a run of them reads
  // as time passing rather than as music.
  // Measures -28 dBFS peak — under the thinking, not over it.
  tick: {
    seconds: 0.09,
    why: "a second goes by in the question",
    make:
      "anoisesrc=color=white:amplitude=0.8:seed=7703:duration=0.09,bandpass=f=1700:width_type=h:w=900," +
      "afade=t=out:st=0:d=0.085:curve=exp,volume=-11dB[a]",
  },
  // The last tick before the answer, a little brighter and a little louder —
  // the one that says "now".
  // Measures -25 dBFS peak — a shade louder: this is the one that says now.
  last: {
    seconds: 0.11,
    why: "the last second before the answer",
    make:
      "anoisesrc=color=white:amplitude=0.9:seed=9311:duration=0.11,bandpass=f=2300:width_type=h:w=1100," +
      "afade=t=out:st=0:d=0.1:curve=exp,volume=-13dB[a]",
  },
  // The answer. The one sound in the lesson allowed to be a sound: a tick
  // mark, as a rising fifth with a little ring on it, landing with the green.
  // Measures -12 dBFS peak — the loudest thing in the lesson, on purpose.
  right: {
    seconds: 0.72,
    why: "the right answer lights up",
    make:
      "sine=frequency=880:duration=0.26,afade=t=out:st=0.03:d=0.22:curve=exp[r0];" +
      "sine=frequency=1318.51:duration=0.6,adelay=90:all=1," +
      "afade=t=out:st=0.14:d=0.45:curve=exp[r1];" +
      "sine=frequency=1760:duration=0.5,adelay=90:all=1," +
      "afade=t=out:st=0.1:d=0.38:curve=exp,volume=-9dB[r2];" +
      "[r0][r1][r2]amix=inputs=3:normalize=0,volume=3dB[a]",
  },
  // A step finished and its dot became a check. A small step up, quiet.
  // Measures -30 dBFS peak — a small reward, almost subliminal.
  step: {
    seconds: 0.3,
    why: "a step is done",
    make:
      "sine=frequency=1046.5:duration=0.28,afade=t=out:st=0.02:d=0.24:curve=exp," +
      "volume=-12dB[a]",
  },
  // The sign-off. One low note under the last card so it does not just stop.
  // Measures -24 dBFS peak — a resolve, not a fanfare.
  end: {
    seconds: 1.2,
    why: "the lesson ends",
    make:
      "sine=frequency=293.66:duration=1.1,afade=t=out:st=0.1:d=0.95:curve=exp[e0];" +
      "sine=frequency=440:duration=1.2,afade=t=out:st=0.12:d=1:curve=exp,volume=-6dB[e1];" +
      "[e0][e1]amix=inputs=2:normalize=0,volume=-9dB[a]",
  },
};

/**
 * Every sound in the film, in order, from the timeline it was drawn to.
 *
 * Pure arithmetic over the plan, so it can be checked without ffmpeg — see
 * sound.test.ts.
 */
export function cuesFor(plan: Plan): Cue[] {
  const cues: Cue[] = [];
  const at = (kind: CueKind, when: number) => {
    if (when >= 0 && when < plan.seconds) cues.push({ kind, at: Number(when.toFixed(3)) });
  };
  for (const [i, beat] of plan.beats.entries()) {
    // Every card gets its arrival, except the first — a film should not open
    // on a click — and except the answer, which has its own, bigger moment
    // 0.95s later and does not want a knock in front of it.
    if (i > 0 && beat.kind !== "answer") at("card", beat.at);

    if (beat.kind === "quiz") {
      at("ask", beat.at + 0.12);
      // The on-screen number changes on the whole seconds remaining. Ticking
      // the whole card would talk over the question being read out, so only
      // the last few get one: the ones in the silence, where the viewer is
      // actually choosing. See `QUIET`.
      const ticks = Math.min(3, Math.floor(QUIET));
      for (let n = ticks; n >= 1; n--) {
        at(n === 1 ? "last" : "tick", beat.at + beat.length - n);
      }
    }

    if (beat.kind === "answer") {
      // page.ts starts the reveal at 0.95 and the tick mark appears a few
      // frames into it. The sound leads the picture very slightly, which is
      // how the two are heard as one event rather than as two.
      at("right", beat.at + 0.9);
      // The rail's dot becomes a check over the first four fifths of this
      // card; this is where it arrives.
      at("step", beat.at + beat.length * 0.8);
    }

    if (beat.kind === "close") at("end", beat.at + 0.1);
  }
  return cues.sort((one, two) => one.at - two.at);
}

/**
 * Build the sounds and mix them into one track as long as the film.
 *
 * Each distinct cue is rendered once and then used as many times as it
 * occurs: ffmpeg is given the same file as several inputs, each delayed to
 * its own second, which is the same shape as the narration mix in voice.ts.
 *
 * @returns The wav, or "" if the sound could not be built — in which case the
 *          caller falls back to silence and the film is simply quiet.
 */
export async function soundtrack(
  plan: Plan,
  work: string,
  log: (line: string) => void = () => {},
  signal?: AbortSignal,
): Promise<string> {
  const cues = cuesFor(plan);
  if (!cues.length) return "";
  const dir = path.join(work, "sound");
  await mkdir(dir, { recursive: true });

  try {
    // One file per kind of sound, however many times it is heard.
    const kinds = [...new Set(cues.map((cue) => cue.kind))];
    const files = new Map<CueKind, string>();
    for (const kind of kinds) {
      const recipe = RECIPES[kind];
      const file = path.join(dir, `${kind}.wav`);
      if (!existsSync(file)) {
        await ffmpeg(
          [
            "-filter_complex", recipe.make,
            "-map", "[a]",
            "-t", recipe.seconds.toFixed(3),
            "-ac", "1", "-ar", "48000",
            file,
          ],
          `the sound for when ${recipe.why}`,
          signal,
        );
      }
      files.set(kind, file);
    }

    const out = path.join(dir, "track.wav");
    const inputs = cues.flatMap((cue) => ["-i", files.get(cue.kind)!]);
    const graph =
      cues.map((cue, i) => `[${i}:a]adelay=${Math.round(cue.at * 1000)}:all=1[c${i}]`).join(";") +
      `;${cues.map((_, i) => `[c${i}]`).join("")}` +
      `amix=inputs=${cues.length}:normalize=0:dropout_transition=0[mix];` +
      // Padded to the film's length rather than padded and trimmed: `apad`
      // on its own never ends. Stereo, because the voice pass mixes against
      // a stereo bed.
      `[mix]apad=whole_dur=${plan.seconds.toFixed(2)},aresample=48000,` +
      `pan=stereo|c0=c0|c1=c0[out]`;
    await ffmpeg(
      [
        ...inputs,
        "-filter_complex", graph,
        "-map", "[out]",
        "-t", plan.seconds.toFixed(2),
        "-ac", "2", "-ar", "48000",
        out,
      ],
      "the lesson's sounds",
      signal,
      4 * 60_000,
    );
    const counted = new Map<CueKind, number>();
    for (const cue of cues) counted.set(cue.kind, (counted.get(cue.kind) ?? 0) + 1);
    log(
      `  ${cues.length} sounds: ` +
        [...counted].map(([kind, n]) => `${n}× ${RECIPES[kind].why}`).join(", "),
    );
    return out;
  } catch (e) {
    // A lesson with no sound effects is a lesson; a lesson that failed to
    // render because a filter string was wrong is not. This is the one part
    // of the film that is allowed to be missing.
    if (signal?.aborted) throw e;
    log(`  no sound effects this time: ${(e as Error).message.slice(0, 120)}`);
    return "";
  }
}
