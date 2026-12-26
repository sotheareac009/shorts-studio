// THE FILM. This one is an example that works: a remork that lifts its motorbike, and the fix. Replace it with yours.
import * as THREE from "three";
import type { Film } from "./film";
import { add, arrow, at, dust, E, ease, END, LAST_WORD, lerp, motorbike, remork, S, sack, shed, floor, spring, village } from "./parts";

export function build(): Film {
  const root = new THREE.Group();
  root.add(village()); add(root, shed("រោងម៉ាស៊ីនស្រូវ"), -4.5, 0, -10.6); add(root, floor(16, 7), -4.5, -0.02, -7.6);
  const rig = add(root, new THREE.Group()), cart = add(rig, remork()), bike = add(rig, motorbike());
  const sacks = Array.from({ length: 9 }, (_, i) => add(cart.bed, sack("អង្ករ", ["#d8392f", "#2c6fbb", "#2f9250"][i % 3])));
  const down = add(root, arrow()), up = add(root, arrow("#ff6a3d")), smoke = dust(root);
  const { AXLE, DECK, HITCH } = cart;

  // When things happen: read off the lines, never typed in.
  const T = { wheels: at(0, 0.3), bike: at(0, 0.52), load: at(1, 0.12), tip: at(2, 0.1), push: at(3, 0.16), go: at(4, 0.04) };
  const stop = LAST_WORD - 0.2;
  /** How far it has driven: pulls away, then rolls to rest after the last word. */
  const drive = (t: number) => { const x = Math.max(0, Math.min(t, stop) - T.go), run = x < 1.5 ? x * x * 1.35 : 3.04 + (x - 1.5) * 4.05, k = Math.max(0, Math.min(1.6, t - stop)); return run + 4.05 * (k - (k * k) / 3.2); };

  const pose = (t: number) => {
    const x = drive(t), axle = spring(T.wheels, t), here = spring(T.bike, t, 0.6);
    rig.position.x = x; cart.axle.visible = cart.frame.visible = cart.rails.visible = cart.tongue.visible = axle > 0.01; cart.axle.scale.setScalar(Math.max(0.01, axle)); cart.roll(x); bike.roll(x); bike.visible = here > 0.01;
    // The load decides the lean: back, then level again once it moves forward.
    const tipped = spring(T.tip, t, 0.75), fixed = ease(T.push + 0.5, at(3, 0.85), t), lean = tipped * (1 - fixed) * 0.2; cart.tilt.rotation.z = lean;
    // The bike stays on the hitch: turned about its front wheel until the two are level.
    const hx = HITCH * Math.cos(lean) - 0.39 * Math.sin(lean), hy = AXLE + HITCH * Math.sin(lean) + 0.39 * Math.cos(lean) + 0.02; let turn = 0; for (let n = 0; n < 8; n++) turn += (hy - (0.33 + 1.62 * Math.sin(turn) + 0.5 * Math.cos(turn))) / 1.6;
    bike.position.set(hx + 1.62 * Math.cos(turn) - 0.5 * Math.sin(turn) + (1 - here) * 4, 0.33, 0); bike.rotation.z = -turn; if (tipped > 0.5 && fixed < 0.4) bike.back.rotation.z = -(t - T.tip) * 9;
    sacks.forEach((s, i) => {
      const row = i < 4 ? 0 : i < 7 ? 1 : 2, k = i - [0, 4, 7][row], a = T.load + (i / 9) * (E(1) - T.load) * 0.8, f = ease(a, a + 0.34, t), land = spring(a + 0.3, t, 0.3);
      const back = row === 2 ? -1.38 : -1.42 + (k % 2) * 0.2 + (row ? 0.04 : 0) + (k > 1 ? 0.7 : 0), z = row === 0 ? (k % 2 ? 0.36 : -0.36) : row === 1 ? [-0.36, 0.36, 0][k] : k ? 0.3 : -0.3, moved = ease(T.push + i * 0.05, T.push + 0.95 + i * 0.05, t);
      s.visible = f > 0; s.position.set(lerp(back, back + 1.42, moved), DECK + 0.15 + row * 0.255 + (1 - f) * 2.6, z); s.rotation.z = (1 - f) * 0.7; s.scale.set(1 + (1 - land) * 0.12 * f, f < 1 ? 1.1 : 0.8 + 0.2 * land, 1);
    });
    const show = ease(T.tip + 0.25, T.tip + 0.5, t) * (1 - ease(E(2) - 0.2, E(2), t)), bob = Math.sin(t * 7) * 0.07;
    for (const one of [down, up]) { one.visible = show > 0.01; one.scale.setScalar(Math.max(0.01, show * 1.1)); } down.position.set(x - 1.35, 1.62 + bob, 0.2); up.scale.multiplyScalar(Math.max(0.01, 1 - ease(at(2, 0.52), at(2, 0.6), t))); up.position.set(x + 3.05, 2.75 - bob, 0); up.rotation.z = Math.PI;
    smoke.puff(t, T.go, [x - 0.4, 0.1, 1.1]);
  };
  return {
    scenes: [
      { from: 0, to: S(4), root, pose, camera: [
        { t: 0, from: [4.6, 3.3, 6.4], to: [0.2, 0.35, 0], fov: 48 }, { t: T.wheels, from: [3.6, 2.2, 5.4], to: [0.2, 0.15, 0], fov: 48 }, { t: T.bike, from: [5.4, 2.5, 6.6], to: [1.3, 0.25, 0], fov: 52 }, { t: E(0), from: [9.2, 1.9, 6.2], to: [2, 0.45, 0], fov: 54 },
        { t: T.load, from: [1.2, 3.6, 8.2], to: [0.6, 0.45, 0], fov: 54 }, { t: E(1), from: [-3.6, 2.5, 6.6], to: [0.3, 0.45, 0], fov: 54 }, { t: T.tip + 0.5, from: [0.4, 1.7, 12.6], to: [1.25, 0.75, 0], fov: 58 }, { t: at(2, 0.45), from: [1.6, 1.3, 12], to: [1.25, 0.75, 0], fov: 58 },
        { t: at(2, 0.7), from: [3.6, 0.6, 4.6], to: [2.9, 0.45, 0], fov: 54 }, { t: E(2), from: [4.7, 0.5, 3.2], to: [3, 0.4, 0], fov: 54 }, { t: T.push, from: [-2.6, 3.4, 6.4], to: [0, 0.55, 0], fov: 54 }, { t: E(3), from: [1.4, 2.7, 6.8], to: [0.6, 0.45, 0], fov: 54 } ] },
      { from: S(4), to: END, root, pose, follow: (t) => [drive(t), 0, 0], camera: [
        { t: S(4), from: [4.8, 0.75, 4], to: [2.7, 0.25, 0], fov: 57 }, { t: at(4, 0.45), from: [4.4, 1.4, 11.2], to: [1.4, 0.55, 0], fov: 57 }, { t: at(4, 0.7), from: [8.8, 2, 5.4], to: [1.7, 0.7, 0], fov: 57 }, { t: LAST_WORD, from: [9.4, 3, 6.6], to: [1.5, 0.9, 0], fov: 55 }, { t: END, from: [10.4, 4.2, 9.4], to: [1.2, 1, 0], fov: 55 } ] },
    ],
    titles: [{ text: "រ៉ឺម៉ក", from: at(0, 0.78), to: E(0) + 0.2, size: 190 }, { text: "ការបែងចែកទម្ងន់", from: at(4, 0.72), to: LAST_WORD + 0.8 }],
    tags: [{ text: "ធ្ងន់ខាងក្រោយ", from: T.tip + 0.6, to: at(2, 0.55), at: () => [-1.3, 1.4, 0.4], dx: 60, dy: 330 }],
  };
}
