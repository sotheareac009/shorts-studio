// The words in the picture, in the film's own language or in another one. `work/words.json` holds what each becomes when the
// film is spoken again in another language; it is empty for the first.
import told from "../work/words.json";

const other = told as Record<string, string>;
/** Everything painted onto a thing: signs, sacks, labels. */
export const PAINTED = new Set<string>();
export const tr = (text: string): string => other[text] ?? text;
