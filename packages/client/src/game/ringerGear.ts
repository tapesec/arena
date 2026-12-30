import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { CARRIES, between, layArm, levelled } from "./marksmanGear";
import { mountItemGlow, type WornLight } from "./wornLights";
import { FistAim, playingClip, type Aim, type FollowsClips } from "./pairedBlades";

// What Tolla the Necromancer holds, moved in code (the designer, 2026-12-30): her grimoire lies open on her left hand, palm up,
// at rest, on the move and as she casts; her wand points ahead, clear of the bell on her head, and where she shoots.

export const GRIMOIRE = "TwilightRift/Grimoire";
export const WAND = "TwilightRift/Baguette_Os";

const frameTime = (scene: Scene) => Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);

// ---- The grimoire.

// Where her wrist is, from the middle of her shoulders (share of the length of her arm: outwards, up, ahead), where her fingers
// point, and the way her palm faces (the pages lean towards her face).
const BOOK = { at: [0.62, -0.52, 0.68] as Aim, fingers: [0.02, 0.1, 0.99] as Aim, palm: [0.05, 0.93, -0.36] as Aim, follows: 0.35, settles: 2.5 };
// The middle of the book on her hand: along her fingers, above her palm (m, on a hand of her size).
const LIES_AT = { along: 0.1, above: 0.045 };
// Smaller than drawn: whole, it went into her chin.
const SIZE = 0.74;
// The gestures of her wand hand alone: she keeps her book open.
const READS = /^(Mixamo_Cast_1H|Mixamo_2H_Magic_Attack_04|Spell_)/;
const OPENS = 0.2;
const CLOSES = 0.14;
const eased = (weight: number) => weight * weight * (3 - 2 * weight);

// holder: the node of the book, in her left hand: the pages along its +z, the top along its +y. Called at rest: the fingers of
// the model are straight then.
export function mountGrimoire(scene: Scene, holder: TransformNode, body: TransformNode, bones: ReadonlyMap<string, TransformNode>): FollowsClips | null {
  const fingers = [...bones].filter(([name]) => /^(thumb|index|middle|ring|pinky)_.*_l$/.test(name)).map(([, bone]) => bone);
  const arm = layArm(scene, bones, "l", body, fingers);
  const other = bones.get("upperarm_r");
  if (!arm || !other) return null;
  const straight = fingers.map((bone) => (bone.rotationQuaternion ?? Quaternion.FromEulerVector(bone.rotation)).clone());
  // Her palm, in the frame of her hand: at rest it faces the ground, or her body.
  const frame = refreshWorld(arm.hand);
  const back = Matrix.Invert(frame);
  const wrist = arm.placed(arm.hand);
  const along = arm.placed(arm.middle).subtract(wrist).normalize();
  const palm = Vector3.Cross(arm.placed(arm.index).subtract(arm.placed(arm.pinky)), along).normalize();
  const inwards = refreshWorld(body).getTranslation().subtract(wrist);
  inwards.y = -0.6;
  if (Vector3.Dot(palm, inwards) < 0) palm.scaleInPlace(-1);
  const ownAlong = Vector3.TransformNormal(along, back).normalize();
  const ownPalm = Vector3.TransformNormal(palm, back).normalize();
  // The book lies on it.
  holder.rotationQuaternion = Quaternion.RotationQuaternionFromAxis(Vector3.Cross(ownAlong, ownPalm).normalize(), ownAlong, ownPalm);
  holder.rotationQuaternion.normalize();
  holder.scaling.scaleInPlace(SIZE);
  holder.position.copyFrom(ownAlong.scale(LIES_AT.along)).addInPlace(ownPalm.scale(LIES_AT.above));

  const level = levelled(arm, other, body, BOOK);
  let clips: ReadonlyMap<string, AnimationGroup>[] = [];
  let alive = true;
  let weight = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = frameTime(scene);
    const clip = playingClip(clips);
    // (Struck out of her hand by a disarm: nothing to hold.)
    const reads = alive && holder.parent === arm.hand && !!clip && (CARRIES.test(clip.name) || READS.test(clip.name));
    const first = weight <= 0;
    weight = Math.max(0, Math.min(1, weight + (reads ? dt / OPENS : -dt / CLOSES)));
    if (!(weight > 0)) return;
    arm.begin();
    const w = eased(weight);
    const { middle, aim } = level(dt, first);
    arm.reach(middle.add(aim(...BOOK.at).scaleInPlace(arm.length())), w, 0.5);
    const hand = refreshWorld(arm.hand);
    const now = (own: Vector3) => Vector3.TransformNormal(own, hand).normalize();
    arm.turnHand(between(now(ownPalm), now(ownAlong), aim(...BOOK.palm).normalize(), aim(...BOOK.fingers).normalize()), w);
    fingers.forEach((bone, i) => Quaternion.SlerpToRef(bone.rotationQuaternion!, straight[i], w, bone.rotationQuaternion!));
  });
  return {
    follow: (animations, originals) => {
      clips = originals ? [animations, originals] : [animations];
    },
    setLit: (lit) => {
      alive = lit;
    },
    dispose: () => {
      observer.remove();
      arm.dispose();
    },
  };
}

// ---- The wand.

const HELD: Aim = [0.3, 0.42, 0.86];
// Its far end, from the grip (m).
const TIP = 0.6;

export interface Wand extends FollowsClips {
  // She shoots, for this long (s). whip: where it points meanwhile (world).
  throws(seconds: number, whip?: () => Vector3 | null): void;
  // Where the magic leaves from. Null: it is not in her hand.
  tip(out: Vector3): Vector3 | null;
}

// holder: the node at the grip, its +y along the wand.
export function mountWand(scene: Scene, holder: TransformNode, body: TransformNode): Wand {
  const fist = new FistAim(holder, body);
  const end = new TransformNode("wand-tip", scene);
  end.parent = holder;
  end.position.y = TIP;
  const outwards = Math.sign(Vector3.TransformCoordinates(refreshWorld(holder).getTranslation(), Matrix.Invert(refreshWorld(body))).x) || 1;
  let clips: ReadonlyMap<string, AnimationGroup>[] = [];
  let whip: (() => Vector3 | null) | undefined;
  let throwing = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    if (holder.isDisposed()) return;
    const dt = frameTime(scene);
    throwing = Math.max(0, throwing - dt);
    const led = throwing > 0 ? whip?.() : null;
    if (led) {
      const own = Vector3.TransformNormal(led, Matrix.Invert(refreshWorld(body))).normalize();
      return fist.turn([own.x * outwards, own.y, own.z], dt, 5);
    }
    const clip = playingClip(clips);
    fist.turn(clip && CARRIES.test(clip.name) ? HELD : null, dt);
  });
  return {
    throws: (seconds, leads) => {
      throwing = seconds;
      whip = leads;
    },
    tip: (out) => (fist.inHand && !end.isDisposed() ? out.copyFrom(refreshWorld(end).getTranslation()) : null),
    follow: (animations, originals) => {
      clips = originals ? [animations, originals] : [animations];
    },
    setLit: () => {},
    dispose: () => observer.remove(),
  };
}

// ---- Her eyes.

// By model: in the space of the bone of the head (m; found on the model, where its painted eyes shine the most).
export const LIT_EYES: Record<string, { at: [number, number, number][]; color: string }> = {
  Ombre_Necromancien: { at: [[-0.061, 0.063, 0.193], [0.058, 0.063, 0.193]], color: "#ffe98a" },
};

// (depth: in front of her glasses.)
// They glow (the designer, 2026-12-30: the light painted on them hardly showed from the camera), more as she casts.
export function mountLitEyes(scene: Scene, def: { at: [number, number, number][]; color: string }, head: TransformNode): WornLight {
  const color = Color3.FromHexString(def.color);
  const holder = new TransformNode("lit-eyes", scene);
  holder.parent = head;
  const glows = def.at.map((at) => mountItemGlow(scene, { at, radius: 0.003, size: 0.34, depth: 0.09, color }, holder));
  let casting = false;
  // Seen face to face (the lobby, the portraits), where nothing hides them, the halos would burn her forehead: weaker the lower
  // the camera looks from (sine of its height: 0.2 and below, 0.4 and above: all over the screen in the arena, where it is 0.4 in its top corners).
  const observer = scene.onBeforeRenderObservable.add(() => {
    const camera = scene.activeCamera;
    if (!camera) return;
    const [eye, from] = [holder.getAbsolutePosition(), camera.globalPosition];
    const height = (from.y - eye.y) / (Vector3.Distance(from, eye) || 1);
    const above = Math.min(1, Math.max(0, (height - 0.2) / 0.2));
    for (const glow of glows) glow.strength((casting ? 2 : 1.6) * (0.22 + 0.78 * above));
  });
  return {
    setNight: (night) => glows.forEach((glow) => glow.setNight!(night)),
    setLit: (lit) => glows.forEach((glow) => glow.setLit(lit)),
    setCasting: (value) => {
      casting = value;
      glows.forEach((glow) => glow.tint(color, value ? 0.7 : 0));
    },
    dispose: () => {
      observer.remove();
      glows.forEach((glow) => glow.dispose());
      holder.dispose();
    },
  };
}
