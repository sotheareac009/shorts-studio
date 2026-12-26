// What a film is made of. `story.ts` fills one of these in and `main.ts` plays it.
import type * as THREE from "three";
import type { CamKey, V3 } from "./time";

/** One place. Its cameras move smoothly between their keys; a new scene is a cut. */
export interface Scene {
  from: number;
  /** Up to the next scene. The last one runs to END. */
  to: number;
  /** Everything in it. Shown only while the scene is on. */
  root: THREE.Object3D;
  camera: CamKey[];
  /** Added to every camera key, to ride along with something that travels. */
  follow?: (t: number) => V3;
  /** Move things to where they are at `t`. Only ever from `t`: frames are drawn in any order. */
  pose?: (t: number) => void;
  /** A few words in the corner: where we are. Only the "inside" look shows it. */
  label?: string;
  /** Another sky for this scene. */
  sky?: Sky;
}
/** The colour behind everything, and the haze that far things fade into (none without `near`). `SKY` in the bright look's parts has some ready. */
export interface Sky { color: string; haze?: string; near?: number; far?: number }
/** Big words over the picture: the name of the thing just shown. Two or three words, a few times in a film. */
export interface Title { text: string; from: number; to: number; /** 0 is the top, 1 the bottom. 0.24 if unsaid. */ y?: number; size?: number; color?: string }
/** A number that counts up. Only a true one. */
export interface Count { value: number; from: number; to: number; /** What is being counted. */ label: string; unit?: string; decimals?: number; y?: number }
/** A name with a line to a thing in the picture. `at` gives the thing's place in the world at `t`. */
export interface Tag { text: string; from: number; to: number; at: (t: number) => V3; /** Where the words stand from it, in pixels of a 1080-wide picture. */ dx?: number; dy?: number }
export interface Film { scenes: Scene[]; titles?: Title[]; counts?: Count[]; tags?: Tag[]; sky?: Sky }
