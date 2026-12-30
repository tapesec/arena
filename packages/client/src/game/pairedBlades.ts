import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import type { Side } from "./heldItems";
import { mirrorClips } from "./mirrorClips";
import type { WornLight } from "./wornLights";

// A long blade in each hand (the two Blades, 2026-12-24): the clips were made for one short sword.

// Full models (keys of CUSTOM_MODELS) that hold a pair of long blades, and its key among the items.
export const PAIRED_BLADES: Record<string, string> = {
  Ombre_Lame: "TwilightRift/Sabre_Ombre",
};

// Where a blade points: outwards from the body, up, forward.
export type Aim = readonly [number, number, number];
// Along the arm of the clips, made for short swords, long blades went through a wide hat or the legs: out of the stances and strikes,
// they turn in the fist to point ahead, low, a little apart.
// (Only a little: the further apart, the more their other end goes into the hips.)
const AHEAD: Aim = [0.24, 0.16, 0.95];
// Its fists before its chin, under the hat.
const UNDER_HAT: Aim = [0.45, -0.25, 0.85];
// The clips whose own direction is kept: every weapon's, then the right hand's only (it strikes, the left one follows).
const AS_POSED = /^(Sword_Idle|Sword_Heavy_C|MonsterTransformation)$/;
const STRIKES = /^Sword_Regular/;

// How fast they turn in the hand (per second), and at most (radians a second): faster, their tip would leave the trail
// of a strike (see SPEED_MIN in meleeFx).
const AIM_EASE = 9;
const AIM_SPEED = 3.5;

// Where this hand's blade points in this clip (null: as the hand holds it).
export function aimOf(clip: string, side: Side): Aim | null {
  if (clip === "Kick") return UNDER_HAT;
  return AS_POSED.test(clip) || (side === "r" && STRIKES.test(clip)) ? null : AHEAD;
}

// The clips hold one sword: the left hand takes the fist of the right one, seen in a mirror, in the clip at rest
// (which holdItems gives to the others).
export function closeLeftHand(scene: Scene, animations: Map<string, AnimationGroup>, bones: ReadonlyMap<string, TransformNode>, model: string, idle: string) {
  const source = animations.get(idle);
  if (!source) return;
  const turned = new Map([[idle, source.clone(idle, (target) => target)]]);
  mirrorClips(scene, turned, bones, model, /./);
  const finger = /^(thumb|index|middle|ring|pinky)_.*_l$/;
  const next = new AnimationGroup(source.name, scene);
  for (const [group, wanted] of [[source, false], [turned.get(idle)!, true]] as const)
    for (const { animation, target } of group.targetedAnimations) if (finger.test((target as TransformNode).name) === wanted) next.addTargetedAnimation(animation, target);
  turned.get(idle)!.dispose();
  source.stop();
  source.dispose();
  animations.set(idle, next);
}

// A blade turned in the fist, by the shortest way, to point where the clip wants it.
// holder: the node at the grip, its +y along the blade; body: turned as the character, its face towards +z, at rest.
export class FistAim {
  private readonly hand: TransformNode;
  private readonly home: Quaternion;
  private readonly own = new Vector3();
  // As last turned here: anything else was set by hand (the Placement tab), and is its new place in the fist.
  private readonly set = new Quaternion();
  // Which way is outwards, for this hand.
  private readonly out: number;
  private readonly aim = Quaternion.Identity();
  private readonly goal = new Quaternion();
  private readonly way = new Vector3();
  private readonly back = new Matrix();

  constructor(private readonly holder: TransformNode, private readonly body: TransformNode) {
    this.hand = holder.parent as TransformNode;
    this.home = Quaternion.FromEulerVector(holder.rotation);
    holder.rotationQuaternion = this.home.clone();
    this.set.copyFrom(this.home);
    // Its place in the fist without the aim, for the Placement tab to save.
    holder.metadata = { ...holder.metadata, unaimed: () => Quaternion.Inverse(this.aim).multiply(holder.rotationQuaternion!) };
    Vector3.Up().rotateByQuaternionToRef(this.home, this.own);
    this.out = Math.sign(Vector3.TransformCoordinates(refreshWorld(holder).getTranslation(), Matrix.Invert(refreshWorld(body))).x) || 1;
  }

  // Put back in the hand as it is held at rest: the next turn starts from there.
  reset() {
    this.aim.copyFromFloats(0, 0, 0, 1);
    this.set.copyFrom(this.home);
    this.holder.rotationQuaternion!.copyFrom(this.home);
  }

  // Knocked out of the hand, it is moved by DisarmFx.
  get inHand() {
    return this.holder.parent === this.hand;
  }

  // swift: as many times faster (a pose that must be there at once: outside of a strike, no trail shows, see meleeFx.ts).
  turn(wanted: Aim | null, dt: number, swift = 1) {
    if (!this.inHand) return;
    const { way, back, goal, aim } = this;
    const shown = this.holder.rotationQuaternion!;
    if (!shown.equalsWithEpsilon(this.set, 1e-5)) {
      Quaternion.Inverse(aim).multiplyToRef(shown, this.home);
      Vector3.Up().rotateByQuaternionToRef(this.home, this.own);
    }
    if (wanted) {
      Vector3.TransformNormalFromFloatsToRef(wanted[0] * this.out, wanted[1], wanted[2], this.body.getWorldMatrix(), way);
      refreshWorld(this.hand).invertToRef(back);
      Vector3.TransformNormalToRef(way, back, way);
      Quaternion.FromUnitVectorsToRef(this.own, way.normalize(), goal);
    } else goal.copyFromFloats(0, 0, 0, 1);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(Quaternion.Dot(aim, goal))));
    if (angle > 1e-4) Quaternion.SlerpToRef(aim, goal, Math.min(1 - Math.exp(-AIM_EASE * swift * dt), (AIM_SPEED * swift * dt) / angle), aim);
    else aim.copyFrom(goal);
    aim.multiplyToRef(this.home, shown);
    this.set.copyFrom(shown);
  }
}

type Clips = ReadonlyMap<string, AnimationGroup>;

// The clip that plays, among those of a character (the editing pages replace some of them, or play their originals).
export function playingClip(clips: readonly Clips[]): AnimationGroup | undefined {
  for (const map of clips) for (const group of map.values()) if (group.isStarted) return group;
  return undefined;
}

export interface FollowsClips extends WornLight {
  // Its clips, once they are made.
  follow(animations: Clips, originals?: Clips): void;
}

// The blades of a pair made of two items.
export function aimPair(scene: Scene, holders: Record<Side, TransformNode>, body: TransformNode): FollowsClips {
  const held = (["l", "r"] as const).map((side) => ({ side, fist: new FistAim(holders[side], body) }));
  let clips: Clips[] = [];
  const observer = scene.onBeforeRenderObservable.add(() => {
    const clip = playingClip(clips);
    if (clip) for (const { side, fist } of held) fist.turn(aimOf(clip.name, side), Math.min(0.1, scene.getEngine().getDeltaTime() / 1000));
  });
  return {
    follow: (animations, originals) => {
      clips = originals ? [animations, originals] : [animations];
    },
    setLit: () => {},
    dispose: () => observer.remove(),
  };
}
