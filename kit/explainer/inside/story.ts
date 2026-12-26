// THE FILM. This one is an example that works: what makes a motorbike run. Replace it with yours.
import * as THREE from "three";
import type { Film } from "./film";
import { add, at, BORE, cloud, cutCylinder, E, ease, END, engineCase, group, halo, LAST_WORD, lerp, motorbike, piston, push, rnd, ring, glow, GREEN, S, spark, spring, streaks, studio, xray } from "./parts";

export function build(): Film {
  // 1. The whole motorbike.
  const one = group(); add(one, studio()); add(one, halo(), 0, 0.01, 0); const bike = add(one, motorbike());
  // 2. Its engine, which turns to glass.
  const two = group(); add(two, studio(-1.5)); const works = add(two, piston()), shell = add(two, engineCase()), fade = xray(shell), rims = [1.02, 3.08].map((y) => { const r = add(two, ring(0.53, 0.014, glow(GREEN, 1.8)), 0, y, 0); r.rotation.x = Math.PI / 2; return r; });
  const T = { xray: at(1, 0.3), spark: at(2, 0.05), push: at(2, 0.45) };
  // 3. Inside the cylinder: petrol mist, a spark, fire, and the piston driven down.
  let crown = 2; const three = group(), inner = add(three, piston()), gas = cloud(three, 700), flash = spark(three), fire = new THREE.PointLight("#ff9a3c", 0, 7); three.add(cutCylinder(), fire); const down = [-0.24, 0.24].map(() => add(three, push()));
  // 4. Back out, running.
  const four = group(), ground = add(four, studio()), rider = add(four, motorbike()), wind = streaks(four), far = (t: number) => (t - S(3)) * 11;
  return {
    scenes: [
      { from: 0, to: S(1) - 0.1, root: one, label: "ម៉ូតូ", pose: (t) => bike.heart(ease(at(0, 0.4), E(0), t)), camera: [
        { t: 0, from: [10.6, 3.9, 6.6], to: [0.1, 1.5, 0] }, { t: at(0, 0.6), from: [7, 2.8, 10.2], to: [0.05, 1.45, 0] }, { t: S(1) - 0.1, from: [0.3, 1.5, 3.4], to: [0.15, 1.05, 0] } ] },
      { from: S(1) - 0.1, to: S(2) - 0.8, root: two, label: "ម៉ាស៊ីន", pose: (t) => { const x = ease(T.xray, T.xray + 1, t); works.turn((t - S(1)) * 5); fade(1 - x * 0.92); shell.head.position.y = x * 0.5; rims.forEach((r) => r.scale.setScalar(Math.max(0.01, spring(T.xray + 0.5, t)))); }, camera: [
        { t: S(1) - 0.1, from: [-6.8, 4.2, 7.1], to: [-0.2, 1.4, 0] }, { t: at(1, 0.4), from: [-2, 3, 9], to: [-0.2, 1.5, 0] }, { t: E(1), from: [2.4, 2.7, 7], to: [0, 1.7, 0] }, { t: S(2) - 0.8, from: [0.3, 2.6, 3], to: [0, 2.3, 0] } ] },
      { from: S(2) - 0.8, to: S(3) - 0.1, root: three, label: "ស៊ីឡាំង", pose: (t) => {
        const s = t - T.spark, a = s < 0 ? lerp(-3, 0, ease(S(2) - 0.8, T.spark, t)) : lerp(0, Math.PI, ease(T.spark + 0.1, E(2), t)), heat = s < 0 ? 0 : Math.min(1, s / 0.12) * Math.exp(-s / 1.5), burst = s < 0 ? 0 : Math.exp(-s / 0.2), top = (crown = inner.turn(a, heat * 0.6));
        flash.position.set(0, BORE.roof - 0.1, 0.05); flash.crackle(t, s > -0.2 && s < 0.3 ? 1 : 0); fire.position.set(0, (top + BORE.roof) / 2, 0.35); fire.intensity = heat * 6 + burst * 6;
        gas.fill(t, top + 0.02, BORE.roof - 0.03, 0.46, (i, h) => { const lit = s >= 0 && s > (1 - h) * 0.2; return lit ? { size: (1.5 + rnd(i + 5) * 2.2) * (0.3 + 0.7 * Math.exp(-s / 1.6)), color: [1 + 2 * Math.exp(-s / 0.8), 0.4 + 1.1 * Math.exp(-s / 0.5) * rnd(i + 7), 0.07 + 0.4 * burst] } : { size: 0.55, color: [0.25, 1.1, 0.95] }; });
        down.forEach((d, i) => { const k = spring(T.push, t, 0.35); d.visible = k > 0.01; d.scale.setScalar(Math.max(0.01, k)); d.position.set(i ? 0.24 : -0.24, top - 1.1 - 0.08 * Math.sin(t * 9), 0.75); });
      }, camera: [
        { t: S(2) - 0.8, from: [-2.2, 3.6, 4], to: [0, 2.3, 0] }, { t: T.spark, from: [-0.4, 3, 3.3], to: [0, 2.65, 0] }, { t: at(2, 0.35), from: [0.6, 2.7, 4.2], to: [0, 2.2, 0] }, { t: at(2, 0.9), from: [2.5, 2.2, 5.6], to: [0, 1.6, 0] }, { t: S(3) - 0.1, from: [1.5, 1.8, 4.8], to: [0, 1.6, 0] } ] },
      { from: S(3) - 0.1, to: END, root: four, pose: (t) => { const x = far(t); ground.position.x = -(x % 2); rider.roll(x); rider.heart(0.5 + Math.exp(-((t * 4) % 1) * 3)); rider.position.y = Math.sin(t * 23) * 0.012; wind.rush(x); }, camera: [
        { t: S(3) - 0.1, from: [0.6, 1.4, 4.5], to: [0.1, 1.2, 0] }, { t: at(3, 0.35), from: [6.3, 2.2, 10.3], to: [0, 1.6, 0] }, { t: LAST_WORD, from: [10.6, 2.6, 7.6], to: [0.2, 1.7, 0] }, { t: END, from: [13, 3.6, 8.4], to: [0.2, 1.8, 0] } ] },
    ],
    counts: [{ value: 3000, from: at(3, 0.1), to: at(3, 0.75), label: "ផ្ទុះ ក្នុងមួយនាទី" }],
    tags: [{ text: "ពីស្តុង", from: T.push, to: E(2), at: () => [0.3, crown - 0.35, 0.38], dx: 170, dy: 330 }],
  };
}
