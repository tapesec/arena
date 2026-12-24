import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { IAnimationKey } from "@babylonjs/core/Animations/animationKey";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// Left-handed characters (decided on 2026-12-24 for the Shadow Priest, its staff in the left hand): the clips of the
// spells throw with the left hand, the staff being in the right one. Theirs are turned left to right, so that they
// throw with the right hand: every bone takes the movement of the one across from it, seen in a mirror.

// By full model (key of CUSTOM_MODELS).
export const LEFT_HANDED = new Set(["Ombre_Pretre_Lune"]);
// The clips turned round: the gestures of the spells and of the basic attack.
export const MIRRORED_CLIPS = /^(Spell_|Mixamo_Cast|Mixamo_Idle_03)/;

const SAMPLES_PER_SECOND = 30;
const across = (name: string) => name.replace(/_(l|r)$/, (_, side: string) => (side === "l" ? "_r" : "_l"));

// The clips already turned, by first track of the clip then model (shared by the characters of a model).
interface Track {
  bone: string;
  animation: Animation;
}
const made = new WeakMap<Animation, Map<string, Track[]>>();

// Replaces the clips named by which in animations, the character at rest (no clip has played yet).
export function mirrorClips(scene: Scene, animations: Map<string, AnimationGroup>, bones: ReadonlyMap<string, TransformNode>, model: string, which: RegExp = MIRRORED_CLIPS) {
  const pelvis = bones.get("pelvis");
  const [left, right] = [bones.get("thigh_l"), bones.get("thigh_r")];
  if (!pelvis || !left || !right) return;
  // Its bones from the pelvis down, parents first, turned within the frame of what carries the pelvis.
  const chain = [pelvis, ...pelvis.getDescendants(false).filter((node): node is TransformNode => bones.get(node.name) === node)];
  const place = new Map(chain.map((bone, i) => [bone, i]));
  const rest = chain.map((bone) => (bone.rotationQuaternion ?? Quaternion.FromEulerVector(bone.rotation)).clone());
  const parents = chain.map((bone) => place.get(bone.parent as TransformNode) ?? -1);
  const others = chain.map((bone) => place.get(bones.get(across(bone.name)) as TransformNode) ?? place.get(bone)!);
  const turned = (own: Quaternion[]): Quaternion[] => {
    const out: Quaternion[] = [];
    own.forEach((q, i) => out.push(parents[i] < 0 ? q.clone() : out[parents[i]].multiply(q)));
    return out;
  };
  const restTurned = turned(rest);
  // From one hip to the other, in that frame: what the mirror stands across.
  const side = right.position.subtract(left.position).applyRotationQuaternion(restTurned[0]).normalize();
  const mirrored = (v: Vector3) => v.subtract(side.scale(2 * Vector3.Dot(v, side)));

  const turn = (source: AnimationGroup): Track[] => {
    const rotations = new Map<TransformNode, Animation>();
    let moves: Animation | null = null;
    for (const { animation, target } of source.targetedAnimations) {
      if (animation.targetProperty === "rotationQuaternion") rotations.set(target as TransformNode, animation);
      else if (animation.targetProperty === "position" && target === pelvis) moves = animation;
    }
    const fps = source.targetedAnimations[0].animation.framePerSecond;
    const count = Math.max(1, Math.ceil(((source.to - source.from) / fps) * SAMPLES_PER_SECOND));
    const keys: IAnimationKey[][] = chain.map(() => []);
    const places: IAnimationKey[] = [];
    for (let k = 0; k <= count; k++) {
      const frame = source.from + ((source.to - source.from) * k) / count;
      const posed = turned(chain.map((bone, i) => (rotations.get(bone)?.evaluate(frame) as Quaternion | undefined) ?? rest[i]));
      // How far each bone has turned from its rest, given to the one across from it.
      const next = chain.map((_, i) => {
        const from = others[i];
        const moved = posed[from].multiply(Quaternion.Inverse(restTurned[from]));
        const axis = mirrored(new Vector3(moved.x, moved.y, moved.z)).scaleInPlace(-1);
        return new Quaternion(axis.x, axis.y, axis.z, moved.w).multiply(restTurned[i]);
      });
      next.forEach((value, i) => {
        const own = parents[i] < 0 ? value : Quaternion.Inverse(next[parents[i]]).multiply(value);
        own.normalize();
        const before = keys[i].at(-1)?.value as Quaternion | undefined;
        if (before && Quaternion.Dot(before, own) < 0) own.scaleInPlace(-1);
        keys[i].push({ frame, value: own });
      });
      if (moves) {
        const moved = (moves.evaluate(frame) as Vector3).subtract(pelvis.position);
        places.push({ frame, value: pelvis.position.add(mirrored(moved)) });
      }
    }
    const loop = source.targetedAnimations[0].animation.loopMode;
    const track = (bone: TransformNode, property: string, type: number, list: IAnimationKey[]): Track => {
      const animation = new Animation(`${bone.name}-mirrored`, property, fps, type, loop);
      animation.setKeys(list);
      return { bone: bone.name, animation };
    };
    const out = chain.flatMap((bone, i) => (rotations.has(chain[others[i]]) || rotations.has(bone) ? [track(bone, "rotationQuaternion", Animation.ANIMATIONTYPE_QUATERNION, keys[i])] : []));
    if (moves) out.push(track(pelvis, "position", Animation.ANIMATIONTYPE_VECTOR3, places));
    return out;
  };

  for (const [name, source] of animations) {
    if (!which.test(name) || !source.targetedAnimations.length || source.to <= source.from) continue;
    const key = source.targetedAnimations[0].animation;
    let known = made.get(key);
    if (!known) made.set(key, (known = new Map()));
    let tracks = known.get(model);
    if (!tracks) known.set(model, (tracks = turn(source)));
    const next = new AnimationGroup(source.name, scene);
    for (const { bone, animation } of tracks) next.addTargetedAnimation(animation, bones.get(bone));
    // The tracks of what is not under the pelvis go on as they were.
    for (const { animation, target } of source.targetedAnimations) if (!place.has(target as TransformNode)) next.addTargetedAnimation(animation, target);
    source.stop();
    source.dispose();
    animations.set(name, next);
  }
}
