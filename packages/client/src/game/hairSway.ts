import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";

// A long ponytail in the wind (the Dusk Blade, 2026-12-24): its bones (scripts/ponytail-bones.mjs) each pull a weight at
// their end. Slowed by the air, the weights trail behind a run and whip around with the head in a strike; a spring brings
// them back to the shape the hair has at rest.
export interface HairSwayDef {
  // The spring back to its shape (per second squared), at its root and at its tip.
  stiffness: readonly [number, number];
  // The hold of the air (per second): the more, the further it trails.
  air: number;
  // How it waves in the wind of a run (meters per second of wind, at full run), and by itself at rest.
  flutter: number;
  breeze: number;
}

// By full model (key of CUSTOM_MODELS).
export const HAIR_SWAYS: Record<string, HairSwayDef> = {
  Ombre_Lame: { stiffness: [110, 45], air: 5.5, flutter: 1.15, breeze: 0.25 },
};

const RUN = 5.5;
// Faster than a charge: a teleport, a new round.
const LEAP = 60;
const STEP = 1 / 120;
// What it goes around: bones and radii (meters, as modelled).
const BODY = [["Head", 0.13], ["spine_05", 0.2]] as const;

// parent: what the game moves. Returns what stops it, or null without the bones.
export function mountHairSway(scene: Scene, def: HairSwayDef, nodes: ReadonlyMap<string, TransformNode>, parent: TransformNode): (() => void) | null {
  const line: TransformNode[] = [];
  for (let i = 1; nodes.has(`hair_${i}`); i++) line.push(nodes.get(`hair_${i}`)!);
  const end = nodes.get("hair_end");
  if (!line.length || !end) return null;

  const chain = line.map((bone, i) => {
    const next = line[i + 1] ?? end;
    const rest = bone.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(bone.rotation);
    bone.rotationQuaternion = rest.clone();
    const share = line.length > 1 ? i / (line.length - 1) : 0;
    return {
      bone,
      rest,
      // From this bone to the next, at rest, in the frame of its parent.
      along: next.position.applyRotationQuaternion(rest),
      stiffness: def.stiffness[0] + (def.stiffness[1] - def.stiffness[0]) * share,
      // The weight at its end, in the world.
      at: refreshWorld(next).getTranslation(),
      speed: new Vector3(),
    };
  });
  // (On a bone: the characters are enlarged below what the game moves.)
  const scale = Vector3.TransformNormal(Vector3.UpReadOnly, refreshWorld(line[0].parent as TransformNode)).length();
  // (No closer than at rest: the hair touches the head it grows from.)
  const body = BODY.flatMap(([name, radius]) => {
    const node = nodes.get(name);
    if (!node) return [];
    const middle = refreshWorld(node).getTranslation();
    return [{ node, middle, radii: chain.map(({ at }) => Math.min(radius * scale, Vector3.Distance(at, middle))) }];
  });

  const last = parent.getAbsolutePosition().clone();
  const [move, foot, wanted, wind, way, turn, inverse] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Quaternion(), new Matrix()];
  const velocity = new Vector3();
  // Of the waves: added up, their pace changes with the wind.
  let phase = Math.random() * 20;
  let known = false;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const frame = scene.getEngine().getDeltaTime() / 1000;
    if (!(frame > 0)) return;
    if (!parent.isEnabled() || line[0].isDisposed()) {
      known = false;
      return;
    }
    const here = parent.getAbsolutePosition();
    here.subtractToRef(last, move);
    last.copyFrom(here);
    // Taken along by a teleport, or out of sight until now.
    const carried = !known || move.length() / frame > LEAP;
    known = true;
    if (carried) move.setAll(0);
    Vector3.LerpToRef(velocity, move.scaleToRef(1 / frame, wind), carried ? 1 : 1 - Math.exp(-14 * frame), velocity);
    // Short steps that take the whole frame: with some left for the next one, the hair would shake.
    const span = Math.min(frame, 0.1);
    const steps = Math.max(1, Math.ceil(span / STEP - 1e-6));
    const step = span / steps;
    const waves = def.breeze + def.flutter * Math.min(1.5, velocity.length() / RUN);
    phase += span * (2 + 1.6 * waves) * 2;
    for (const { node, middle } of body) middle.copyFrom(refreshWorld(node).getTranslation());

    chain.forEach(({ bone, rest, along, stiffness, at, speed }, i) => {
      const world = refreshWorld(bone.parent as TransformNode);
      Vector3.TransformCoordinatesToRef(bone.position, world, foot);
      Vector3.TransformNormalToRef(along, world, wanted);
      const length = wanted.length();
      wanted.addInPlace(foot);
      if (carried) {
        at.copyFrom(wanted);
        speed.setAll(0);
      }
      // Waves that run down the hair, up and down and from side to side.
      const beat = phase - i * 1.1;
      wind.set(Math.sin(beat * 0.83 + 2), 0.8 * Math.sin(beat), Math.cos(beat * 0.71)).scaleInPlace(waves);
      for (let s = 0; s < steps; s++) {
        // (What it comes back to moves along with the character during the frame.)
        const behind = 1 - (s + 1) / steps;
        speed.x += ((wanted.x - move.x * behind - at.x) * stiffness + (wind.x - speed.x) * def.air) * step;
        speed.y += ((wanted.y - move.y * behind - at.y) * stiffness + (wind.y - speed.y) * def.air) * step;
        speed.z += ((wanted.z - move.z * behind - at.z) * stiffness + (wind.z - speed.z) * def.air) * step;
        at.addInPlaceFromFloats(speed.x * step, speed.y * step, speed.z * step);
      }
      way.copyFrom(at);
      for (const { middle, radii } of body) {
        way.subtractInPlace(middle);
        const near = way.length();
        if (near < radii[i] && near > 1e-4) way.scaleInPlace(radii[i] / near);
        way.addInPlace(middle);
      }
      // Held at the length of its bone; what this pulls back is taken off its speed.
      way.subtractInPlace(foot);
      if (way.lengthSquared() < 1e-8) way.copyFrom(wanted).subtractInPlace(foot);
      way.normalize();
      if (Vector3.Dot(at.subtractInPlace(foot), way) > length) {
        const pull = Vector3.Dot(speed, way);
        // (Not below the speed of the character that takes it along.)
        const kept = Math.min(pull, Vector3.Dot(velocity, way));
        speed.addInPlace(way.scale(kept - pull));
      }
      at.copyFrom(way).scaleInPlace(length).addInPlace(foot);
      // The bone turned that way, in the frame of its parent.
      world.invertToRef(inverse);
      Vector3.TransformNormalToRef(way, inverse, way);
      way.normalize();
      along.normalizeToRef(wanted);
      Quaternion.FromUnitVectorsToRef(wanted, way, turn);
      turn.multiplyToRef(rest, bone.rotationQuaternion!);
    });
  });
  return () => observer.remove();
}
