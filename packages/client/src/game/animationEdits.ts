import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { IAnimationKey } from "@babylonjs/core/Animations/animationKey";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import data from "./animationEdits.json";

// Touch-ups of the animations, by model (decided on 2026-12-22): on top of a clip played by a model, a bone turns by
// an extra angle that changes along the clip. Made in the « Retouche » tab of animation-lab.html, kept in
// animationEdits.json (by hand too: plain bone names, seconds and degrees), applied when a character is created.
//
// A point of change: at t seconds from the start of the clip (as the model plays it, see riding.ts, mirrorClips.ts,
// lookUp.ts and staffCarry.ts), the bone is turned by r degrees about its own axes (x, y, z), on top of the clip's rotation.
// Between two points the turn goes smoothly from one to the other; before the first and after the last it holds,
// except on a looping clip, where the last goes round to the first.
// p (optional, the body controller): the bone moved by that much too, in the units of its parent's space (those of
// its position track), on top of the clip's position; a point without p moves it by nothing.
export interface EditKey {
  t: number;
  r: [number, number, number];
  p?: [number, number, number];
}

export interface ClipEdit {
  bones: Record<string, EditKey[]>;
}

// By model (Appearance.model, e.g. « custom:Nuee_Gardien »), then by clip.
export interface AnimationEditFile {
  models: Record<string, Record<string, ClipEdit>>;
}

export const ANIMATION_EDITS = data as unknown as AnimationEditFile;

// Saving the file from the « Retouche » tab must not reload the page (the tab keeps its clip and bone; it holds the
// touch-ups itself): this module takes the new file in place of a full reload.
import.meta.hot?.accept();

// The clips of the characters that loop (the others play once): the relaxed ones and the stances.
const LOOPING = /_Loop$|Idle|Loop/;

export function isLoopingClip(name: string): boolean {
  return LOOPING.test(name);
}

const DEG = Math.PI / 180;

// The turn of the bone at time t (seconds) of a clip lasting length, its points sorted by time.
function editTurnAt(keys: readonly EditKey[], t: number, length: number, loop: boolean, out = new Quaternion()): Quaternion {
  const [x, y, z] = editAnglesAt(keys, t, length, loop);
  return Quaternion.FromEulerAnglesToRef(x * DEG, y * DEG, z * DEG, out);
}

// The angles of the turn (degrees) at time t: those of the points, blended between two of them (the angles, not the
// rotations: what the sliders show, and a turn of more than half a lap goes the way it was set).
export function editAnglesAt(keys: readonly EditKey[], t: number, length: number, loop: boolean): [number, number, number] {
  return blendAt(keys, t, length, loop, (key) => key.r);
}

// The move of the bone at time t (see EditKey.p), blended between the points like the angles.
export function editOffsetAt(keys: readonly EditKey[], t: number, length: number, loop: boolean): [number, number, number] {
  return blendAt(keys, t, length, loop, (key) => key.p ?? [0, 0, 0]);
}

// Whether some point of the bone moves it (not only turns it).
export function movesBone(keys: readonly EditKey[] | undefined): boolean {
  return !!keys?.some((key) => key.p && key.p.some((v) => v !== 0));
}

function blendAt(keys: readonly EditKey[], t: number, length: number, loop: boolean, value: (key: EditKey) => readonly number[]): [number, number, number] {
  if (!keys.length) return [0, 0, 0];
  const turn = (key: EditKey): [number, number, number] => [value(key)[0], value(key)[1], value(key)[2]];
  if (keys.length === 1) return turn(keys[0]);
  let before: EditKey | undefined;
  let after: EditKey | undefined;
  let span = 0;
  let since = 0;
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (t < first.t || t >= last.t) {
    if (!loop || length <= 0) return turn(t < first.t ? first : last);
    // Round the end of the loop: from the last point to the first, a lap later.
    before = last;
    after = first;
    span = first.t + length - last.t;
    since = t >= last.t ? t - last.t : t + length - last.t;
  } else {
    for (let i = 0; i < keys.length - 1; i++) {
      if (t >= keys[i].t && t < keys[i + 1].t) {
        before = keys[i];
        after = keys[i + 1];
        break;
      }
    }
    if (!before || !after) return turn(last);
    span = after.t - before.t;
    since = t - before.t;
  }
  // Two points at the same moment (the last one at the very end of a loop and the first at its start): the one
  // reached.
  if (span <= 1e-6) return turn(before);
  const u = Math.min(1, Math.max(0, since / span));
  // Eased: the bone leaves a point and comes to the next without a jolt.
  const eased = u * u * (3 - 2 * u);
  const [from, to] = [value(before), value(after)];
  return [0, 1, 2].map((i) => from[i] + (to[i] - from[i]) * eased) as [number, number, number];
}

// Length of a clip in seconds, and its frames per second.
export function clipTiming(group: AnimationGroup): { fps: number; length: number } {
  const fps = group.targetedAnimations[0]?.animation.framePerSecond || 30;
  return { fps, length: Math.max(0, (group.to - group.from) / fps) };
}

// Rotations of the bones at rest, taken when the character is created (before any clip plays).
export type RestRotations = ReadonlyMap<string, Quaternion>;

export function restRotations(bones: ReadonlyMap<string, TransformNode>): Map<string, Quaternion> {
  const rest = new Map<string, Quaternion>();
  for (const [name, node] of bones) rest.set(name, (node.rotationQuaternion ?? Quaternion.FromEulerVector(node.rotation)).clone());
  return rest;
}

// A new clip: the source with the turns of its edit (and the moves, on the position tracks). The tracks of the bones
// not touched are shared with the source (never changed); a touched bone without a rotation track gets one, from its
// rotation at rest (a moved bone without a position track is not moved).
export function editedClip(scene: Scene, source: AnimationGroup, edit: ClipEdit, bones: ReadonlyMap<string, TransformNode>, rest: RestRotations): AnimationGroup {
  const { fps, length } = clipTiming(source);
  const loop = isLoopingClip(source.name);
  const made = new AnimationGroup(source.name, scene);
  const edited = new Set(Object.keys(edit.bones).filter((bone) => edit.bones[bone]?.length));
  const done = new Set<string>();
  for (const { animation, target } of source.targetedAnimations) {
    const bone = (target as { name?: string } | null)?.name ?? "";
    if (target && animation.targetProperty === "position" && movesBone(edit.bones[bone])) {
      made.addTargetedAnimation(moved(animation, sortedKeys(edit.bones[bone]), source.from, fps, length, loop), target);
      continue;
    }
    if (!target || !edited.has(bone) || animation.targetProperty !== "rotationQuaternion") {
      made.addTargetedAnimation(animation, target);
      continue;
    }
    made.addTargetedAnimation(turned(animation, sortedKeys(edit.bones[bone]), source.from, fps, length, loop), target);
    done.add(bone);
  }
  for (const bone of edited) {
    const node = bones.get(bone);
    if (done.has(bone) || !node) continue;
    const atRest = rest.get(bone) ?? Quaternion.Identity();
    const still = new Animation(`${bone}-rest`, "rotationQuaternion", fps, Animation.ANIMATIONTYPE_QUATERNION, Animation.ANIMATIONLOOPMODE_CYCLE);
    still.setKeys([
      { frame: source.from, value: atRest.clone() },
      { frame: source.to, value: atRest.clone() },
    ]);
    made.addTargetedAnimation(turned(still, sortedKeys(edit.bones[bone]), source.from, fps, length, loop), node);
  }
  return made;
}

function sortedKeys(keys: readonly EditKey[]): EditKey[] {
  return [...keys].sort((a, b) => a.t - b.t);
}

// The track with the turns: sampled at its own keys and at the points of change (the turn eases between them, so a
// few more samples in between).
function turned(animation: Animation, keys: EditKey[], from: number, fps: number, length: number, loop: boolean): Animation {
  const turn = new Quaternion();
  return resampled(animation, keys, from, fps, length, (value, t) => {
    editTurnAt(keys, t, length, loop, turn);
    // As TransformNode.rotate in its own space: the clip's rotation, then the turn.
    return (value as Quaternion).multiply(turn);
  });
}

// The position track with the moves: the clip's position, plus the move (in the parent's space, like the track).
function moved(animation: Animation, keys: EditKey[], from: number, fps: number, length: number, loop: boolean): Animation {
  return resampled(animation, keys, from, fps, length, (value, t) => (value as Vector3).add(Vector3.FromArray(editOffsetAt(keys, t, length, loop))));
}

// A track sampled at its own keys and at the points of change, each value changed by change (t: seconds from the start).
function resampled(animation: Animation, keys: EditKey[], from: number, fps: number, length: number, change: (value: unknown, t: number) => unknown): Animation {
  const original = animation.getKeys();
  // Over the whole clip, even where the track has no key (it holds its end there).
  const first = Math.min(original[0]?.frame ?? from, from);
  const last = Math.max(original[original.length - 1]?.frame ?? from, from + length * fps);
  const frames = new Set<number>(original.map((key) => key.frame));
  const toFrame = (t: number) => Math.min(last, Math.max(first, from + t * fps));
  for (const key of keys) frames.add(toFrame(key.t));
  // Enough samples for the easing between the points (at least 30 a second).
  const step = Math.max(1, fps / 30);
  for (let f = first; f < last; f += step) frames.add(f);
  frames.add(last);
  const made = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
  const out: IAnimationKey[] = [];
  for (const frame of [...frames].sort((a, b) => a - b)) out.push({ frame, value: change(animation.evaluate(frame), (frame - from) / fps) });
  made.setKeys(out);
  return made;
}

// Rebuilds the edited clips of a character in place in animations. sources: when given (the editor), the clips as they
// were before their edit are kept there (the editor plays them again as « original » and edits them again).
export function applyAnimationEdits(
  scene: Scene,
  edits: Record<string, ClipEdit> | undefined,
  animations: Map<string, AnimationGroup>,
  bones: ReadonlyMap<string, TransformNode>,
  rest: RestRotations,
  sources?: Map<string, AnimationGroup>,
) {
  if (!edits) return;
  for (const [name, edit] of Object.entries(edits)) {
    const group = animations.get(name);
    if (!group || !Object.values(edit.bones).some((keys) => keys.length)) continue;
    group.stop();
    animations.set(name, editedClip(scene, group, edit, bones, rest));
    if (sources) sources.set(name, group);
    else group.dispose();
  }
}
