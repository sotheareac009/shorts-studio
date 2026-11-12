/**
 * Background music, generated here rather than downloaded.
 *
 * A short needs a bed under the voice, and every free music library comes with
 * a licence to read and attribution to carry. Three sine voices tuned to a
 * chord, low-passed so they sit under speech, with a little echo for depth,
 * are indistinguishable from a cheap ambient pad once they are 15 % under a
 * voiceover — and they are unambiguously yours to publish.
 */

import { ffmpeg } from "./ffmpeg.ts";
import type { Script } from "./prompts.ts";

type Mood = Script["musicMood"];

/** Root chords, in Hz. Minor and suspended voicings for the darker moods. */
const CHORDS: Record<Mood, number[][]> = {
  upbeat: [[261.63, 329.63, 392.0], [293.66, 369.99, 440.0]],
  calm: [[220.0, 277.18, 329.63], [196.0, 246.94, 293.66]],
  dramatic: [[164.81, 196.0, 246.94], [146.83, 174.61, 220.0]],
  mysterious: [[174.61, 207.65, 261.63], [155.56, 185.0, 233.08]],
  inspiring: [[261.63, 311.13, 392.0], [233.08, 293.66, 349.23]],
};

/**
 * Write `seconds` of pad to `file`.
 *
 * Each chord is its own eight-second swell; the two alternate for the whole
 * length, so nothing loops audibly. The low-pass at 1.2 kHz is what keeps it
 * out of the voice's way — speech lives above it.
 */
export async function generateMusic(mood: Mood, seconds: number, file: string): Promise<void> {
  const chords = CHORDS[mood] ?? CHORDS.calm;
  const bar = 8;
  const bars = Math.max(2, Math.ceil(seconds / bar));

  const inputs: string[] = [];
  const parts: string[] = [];
  for (let i = 0; i < bars; i++) {
    const chord = chords[i % chords.length];
    chord.forEach((hz, note) => {
      inputs.push("-f", "lavfi", "-i", `sine=frequency=${hz.toFixed(2)}:duration=${bar}`);
      const index = i * chord.length + note;
      // Each note swells in and out so the bar breathes instead of switching.
      // `adelay` is what puts this bar at its own place in time; without it
      // every bar would start at zero and the whole piece would be one chord.
      parts.push(
        `[${index}:a]volume=${(0.22 / chord.length).toFixed(3)},` +
          `afade=t=in:st=0:d=2.2,afade=t=out:st=${bar - 2.4}:d=2.4,` +
          `adelay=${i * bar * 1000}[n${index}]`,
      );
    });
  }

  const noteCount = bars * chords[0].length;
  const mixInputs = Array.from({ length: noteCount }, (_, i) => `[n${i}]`).join("");
  const graph = [
    ...parts,
    // Bars are laid end to end by mixing each one at its own offset.
    `${mixInputs}amix=inputs=${noteCount}:normalize=0[raw]`,
    `[raw]lowpass=f=1200,aecho=0.8:0.85:420|680:0.28|0.18,` +
      `atrim=0:${seconds.toFixed(2)},` +
      `afade=t=in:st=0:d=1.5,afade=t=out:st=${Math.max(0, seconds - 2).toFixed(2)}:d=2[out]`,
  ].join(";");

  await ffmpeg(
    [...inputs, "-filter_complex", graph, "-map", "[out]", "-ac", "2", "-ar", "48000", file],
    "music",
  );
}
