// THE FILM. This one is an example that works: two neighbours, a basket of rice, and a fright. Replace it with yours.
import type { Film } from "./film";
import { add, at, bamboo, basket, chicken, E, END, group, LAST_WORD, LINES, perform, PU_MAO, S, shot, stick, stiltHouse, tree, village, type Look } from "./stage";

const AUNT: Look = { sex: "woman", skin: "#d39a6b", hair: "bun", hairColour: "#2a1c22", top: "#e0567f", bottom: "#6b3fa0", bottomKind: "sampot", pattern: "#f1c550", flower: "#ffffff" };

export function build(): Film {
  const root = group();
  root.add(village({ paved: false, wires: false })); add(root, stiltHouse(), -4, 0, -9.5); add(root, tree(1.1), 5, 0, -8); add(root, bamboo(), 1.6, 0, 1.2); add(root, basket(), 0.55, 0, 2.5);
  const hen = add(root, chicken(), -1.2, 0, 3.2);
  // When things happen: read off the lines, never typed in. Fewer lines still work, because the last one stands in.
  const mid = Math.min(1, LINES.length - 1), here = at(0, 0.6), fright = at(mid, 0.55), end = at(-1, 0.3);

  const man = perform(PU_MAO, {
    walk: [{ t: 0, at: [-2.6, 2.3] }, { t: here, at: [0, 2.3] }],
    face: [[0, 0], [S(mid), [0.55, 2.5]], [fright, 0]],
    acts: [{ from: here + 0.2, to: S(mid) - 0.05, do: "wave" }, { from: S(mid), to: fright, do: "stir" }, { from: fright, to: E(mid) + 0.3, do: "shock" }, { from: end, to: LAST_WORD + 1, do: "laugh" }],
    voice: "main", tells: [[at(0, 0.2), E(0)]],
  });
  const aunt = perform(AUNT, {
    walk: [{ t: 0, at: [1.6, 1.62] }], face: [[0, 0]], look: [[0, man], [end, null]], mood: [[0, "calm"], [fright, "sly"]],
    acts: [{ from: 0, do: "sit", high: 0.45 }, { from: fright - 0.4, to: E(mid), do: "point", at: [0.2, 0.6, 3.4] }, { from: end + 0.2, to: LAST_WORD + 1, do: "laugh" }], voice: "villager",
  });
  root.add(man.root, aunt.root);
  const spoon = man.man.hold(stick(0.7));

  const pose = (t: number) => { man.play(t); aunt.play(t); hen.peck(t); spoon.visible = t >= S(mid) && t < fright; };
  return { scenes: [
    // A glide: no cut for two lines. It comes round to them as he arrives, then goes in on the basket just before the fright.
    { from: 0, to: fright, root, pose, camera: [
      shot(0, [-1.9, 2.3], "wide", { side: 0.6, up: 0.15 }), shot(here, [0.6, 2.1], "full", { apart: 1.5, side: 0.2 }),
      shot((here + fright) / 2, [0.7, 2.1], "full", { apart: 1.4, side: -0.2, up: 0.4 }), shot(fright, [0.3, 2.3], "full", { side: 0.15, up: 0.5, close: 0.9 })] },
    // And cuts, for the face and for the laugh.
    { from: fright, to: end, root, pose, camera: [shot(fright, man, "half", { side: 0 }), shot(end, man, "half", { side: 0, close: 0.85 })] },
    { from: end, to: END, root, pose, camera: [shot(end, [0.8, 2], "full", { apart: 1.5, side: -0.1 }), shot(END, [0.8, 2], "wide", { side: -0.25, up: 0.4 })] },
  ] };
}
