import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { CharacterInstance } from "./characterAssets";
import { liveBonePosition } from "./shotGesture";

// The moment a foot touches the ground, read on the animated bones: the dust of a step, the thud of the golem's.

// The foot is down within this height above its lowest, up again beyond the other (m).
const FOOT_DOWN = 0.05;
const FOOT_UP = 0.12;

export interface Foot {
  bone: TransformNode;
  // Lowest height of the foot lately (above the feet's root), and whether it is down now.
  low: number;
  down: boolean;
}

// Its two feet; null without bones for them.
export function feetOf(character: CharacterInstance | null): Foot[] | null {
  const left = character?.bones.get("foot_l");
  const right = character?.bones.get("foot_r");
  return left && right ? [left, right].map((bone) => ({ bone, low: Infinity, down: true })) : null;
}

// Where the foot has just come down (at the height of the root), or null. To call each frame.
export function footfall(foot: Foot, rootY: number, dt: number): Vector3 | null {
  if (foot.bone.isDisposed()) return null;
  const at = liveBonePosition(foot.bone);
  const height = at.y - rootY;
  // The lowest lately: it rises slowly back (another animation, a slope).
  foot.low = Math.min(foot.low + dt * 0.2, height);
  if (foot.down && height > foot.low + FOOT_UP) foot.down = false;
  else if (!foot.down && height < foot.low + FOOT_DOWN) {
    foot.down = true;
    at.y = rootY;
    return at;
  }
  return null;
}
