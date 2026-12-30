import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import type { Side } from "./heldItems";
import { FistAim, playingClip, type Aim, type FollowsClips } from "./pairedBlades";

// What the two Marksmen carry, moved in code (2026-12-30): the sling the Mirage whirls for as long as she moves, which
// swings a little before it hangs still; her sails and her vials; the Nightrunner's guns, which point where he shoots.

export const SLING = "TwilightRift/Fronde_Verre";
export const GUNS: Partial<Record<Side, string>> = { r: "TwilightRift/Tromblon_Lune", l: "TwilightRift/Arbalete_Lune" };
// Things worn whose parts sway, by the names of their nodes (see scripts/assemble-marksman-gear.mjs).
export const SWAYING = new Set(["TwilightRift/Voiles_Dos", "TwilightRift/Fioles_Ambre"]);

// Faster than a charge: a teleport (Passage), a new round.
const LEAP = 60;
const RUN = 5.5;
// A gesture that takes the whole body: the hands as the clip has them.
const AS_POSED = /^(Death01|Roll|Hit_Knockback)$/;

// How fast what the game moves goes (m/s, smoothed), told each frame.
class Motion {
  readonly velocity = new Vector3();
  // Its change since the last frame.
  readonly change = new Vector3();
  // Moved at once somewhere else, or seen for the first time.
  carried = true;
  private readonly last = new Vector3();
  private readonly before = new Vector3();
  private known = false;

  constructor(private readonly body: TransformNode) {}

  update(dt: number) {
    const here = refreshWorld(this.body).getTranslation();
    const move = here.subtract(this.last);
    this.last.copyFrom(here);
    this.carried = !this.known || !this.body.isEnabled() || move.length() / dt > LEAP;
    this.known = this.body.isEnabled();
    this.before.copyFrom(this.velocity);
    if (!this.carried) Vector3.LerpToRef(this.velocity, move.scaleInPlace(1 / dt), 1 - Math.exp(-14 * dt), this.velocity);
    this.velocity.subtractToRef(this.before, this.change);
  }
}

const frameTime = (scene: Scene) => Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);

// ---- The sling.

// Where its handle points: at rest, whirling (aside, so that the glass turns clear of her arm).
const SLING_REST: Aim = [0.5, -0.05, 0.86];
const SLING_WHIRL: Aim = [0.8, 0.42, 0.42];
// Turns a second, and while she throws.
const WHIRL = 2.3;
const WHIRL_THROW = 4;
// Moving from this speed, stopped below that one (m/s).
const MOVES = 0.9;
const STOPS = 0.5;
// She stops: the glass goes on to the bottom of its turn, no faster than this (m/s), and swings from there.
const LET_GO = 2.2;
const DAMPING = 1.9;
const GRAVITY = 9.8;
const STEP = 1 / 120;
// Standing, her breath sways her hand: the glass feels this much of it (share), or it would never hang still.
const BREATH = 0.08;
// The glass lies on the ground rather than goes through it (m above it).
const LIES = 0.04;
// How far the turning glass leans outwards (share of its length).
const CONE = 0.18;

export type SlingState = "whirls" | "slows" | "hangs";

export interface Sling extends FollowsClips {
  // She throws, for this long (s).
  throws(seconds: number): void;
  readonly state: SlingState;
}

// holder: the node at the grip, its +y along the handle; the glass hangs from its node "swing", modelled along +y.
export function mountSling(scene: Scene, holder: TransformNode, body: TransformNode): Sling | null {
  const swing = holder.getDescendants(false).find((node): node is TransformNode => node.name === "swing");
  if (!swing) return null;
  const fist = new FistAim(holder, body);
  const motion = new Motion(body);
  const reach = lengthOf(swing);
  swing.rotationQuaternion = Quaternion.Identity();
  let clips: ReadonlyMap<string, AnimationGroup>[] = [];
  let state: SlingState = "hangs";
  let alive = true;
  let throwing = 0;
  // Around the handle, from the top; its pace (radians a second), and which way takes the top forwards.
  let angle = Math.PI;
  let pace = 0;
  let sense = 1;
  // Where the glass is from its pivot (a unit), and how fast it goes (m/s, in the world).
  const way = Vector3.Down();
  const speed = new Vector3();
  const pivot = new Vector3();
  const lastPivot = new Vector3();

  // The plane it turns in: from the handle, upwards, and across.
  const plane = () => {
    const axis = Vector3.TransformNormal(Vector3.UpReadOnly, refreshWorld(holder)).normalize();
    const up = Vector3.Up().subtractInPlace(axis.scale(axis.y));
    if (up.lengthSquared() < 1e-4) up.copyFrom(Vector3.TransformNormal(Vector3.Forward(), body.getWorldMatrix()));
    up.normalize();
    return { axis, up, across: Vector3.Cross(axis, up) };
  };

  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = frameTime(scene);
    if (!(dt > 0) || swing.isDisposed()) return;
    motion.update(dt);
    throwing = Math.max(0, throwing - dt);
    const clip = playingClip(clips);
    const going = motion.velocity.length();
    const held = alive && fist.inHand;
    const moves = held && (throwing > 0 || going > (state === "whirls" ? STOPS : MOVES));
    if (moves && state !== "whirls") {
      const { up, across } = plane();
      // From where it hangs.
      if (state === "hangs") angle = Math.atan2(Vector3.Dot(way, across), Vector3.Dot(way, up));
      sense = Vector3.Dot(across, Vector3.TransformNormal(Vector3.Forward(), body.getWorldMatrix())) >= 0 ? 1 : -1;
      state = "whirls";
    } else if (!moves && state === "whirls") state = held ? "slows" : "hangs";

    fist.turn(clip && AS_POSED.test(clip.name) ? null : state === "hangs" ? SLING_REST : SLING_WHIRL, dt);
    const frame = refreshWorld(swing.parent as TransformNode);
    Vector3.TransformCoordinatesToRef(swing.position, frame, pivot);
    const length = reach * Vector3.TransformNormal(Vector3.UpReadOnly, frame).length();
    if (motion.carried) lastPivot.copyFrom(pivot);

    if (state !== "hangs") {
      const wanted = state === "slows" ? LET_GO / length : (throwing > 0 ? WHIRL_THROW : WHIRL) * Math.PI * 2;
      pace += (wanted - pace) * (1 - Math.exp(-(state === "slows" ? 9 : 5) * dt));
      const before = fromBottom(angle, sense);
      angle += sense * pace * dt;
      const { axis, up, across } = plane();
      const lean = Vector3.Dot(way, axis);
      const cone = lean + (CONE - lean) * (1 - Math.exp(-8 * dt));
      const flat = Math.sqrt(Math.max(0, 1 - cone * cone));
      way.copyFrom(up).scaleInPlace(Math.cos(angle) * flat).addInPlace(across.scale(Math.sin(angle) * flat)).addInPlace(axis.scale(cone)).normalize();
      // Its speed as it turns: what is left of it once let go.
      across.scaleToRef(Math.cos(angle), speed).subtractInPlace(up.scale(Math.sin(angle))).scaleInPlace(sense * pace * length);
      // At the bottom of its turn, it is let go.
      if (state === "slows" && before < 0 && fromBottom(angle, sense) >= 0) {
        state = "hangs";
        if (speed.length() > LET_GO) speed.normalize().scaleInPlace(LET_GO);
      }
    } else {
      pace = 0;
      const felt = held && !motion.carried ? BREATH + (1 - BREATH) * Math.min(1, going / STOPS) : 1;
      hang(way, speed, length, pivot, Vector3.Lerp(pivot, lastPivot, felt), dt);
    }
    keepAbove(way, speed, pivot.y - body.getWorldMatrix().getTranslation().y - LIES, length / MIDDLE);
    lastPivot.copyFrom(pivot);
    const own = Vector3.TransformNormal(way, Matrix.Invert(frame)).normalize();
    Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, own, swing.rotationQuaternion!);
  });
  return {
    get state() {
      return state;
    },
    throws: (seconds) => {
      throwing = Math.max(throwing, seconds);
    },
    follow: (animations, originals) => {
      clips = originals ? [animations, originals] : [animations];
    },
    // (Dead: it falls with her hand.)
    setLit: (lit) => {
      alive = lit;
    },
    dispose: () => observer.remove(),
  };
}

// How far past the bottom of its turn (radians, below 0 before it), the way it goes.
function fromBottom(angle: number, sense: number): number {
  const past = sense * (angle - Math.PI);
  return Math.atan2(Math.sin(past), Math.cos(past));
}

// Dead or without her sling, her hand is too near the ground for it to hang: laid down instead. room: from the ground to its
// pivot; whole: from the pivot to its far end (m).
function keepAbove(way: Vector3, speed: Vector3, room: number, whole: number) {
  const lowest = -Math.max(-1, Math.min(1, room / whole));
  if (way.y >= lowest) return;
  const flat = Math.hypot(way.x, way.z);
  const [x, z] = flat > 1e-3 ? [way.x / flat, way.z / flat] : [1, 0];
  const across = Math.sqrt(Math.max(0, 1 - lowest * lowest));
  way.set(x * across, lowest, z * across);
  speed.scaleInPlace(0.8);
  speed.y = Math.max(0, speed.y);
}

// The middle of the glass, where its weight is (share of the way to its far end).
const MIDDLE = 0.85;

// The glass at the end of its bands: from the pivot to the middle of its far end.
function lengthOf(swing: TransformNode): number {
  let top = 0;
  for (const mesh of swing.getChildMeshes(false).concat("getBoundingInfo" in swing ? [swing as never] : [])) top = Math.max(top, mesh.getBoundingInfo().boundingBox.maximum.y);
  return top > 0 ? top * MIDDLE : 0.35;
}

// A weight at the end of a rod, its foot moving from one place to another during the frame.
export function hang(way: Vector3, speed: Vector3, length: number, pivot: Vector3, lastPivot: Vector3, frame: number) {
  const steps = Math.max(1, Math.ceil(frame / STEP - 1e-6));
  const dt = frame / steps;
  const foot = lastPivot.clone();
  const move = pivot.subtract(lastPivot).scaleInPlace(1 / steps);
  const at = foot.add(way.scale(length));
  const last = new Vector3();
  for (let i = 0; i < steps; i++) {
    speed.y -= GRAVITY * dt;
    speed.scaleInPlace(Math.exp(-DAMPING * dt));
    last.copyFrom(at);
    at.addInPlace(speed.scale(dt));
    foot.addInPlace(move);
    at.subtractToRef(foot, way);
    if (way.lengthSquared() < 1e-8) way.set(0, -1, 0);
    way.normalize();
    at.copyFrom(foot).addInPlace(way.scale(length));
    at.subtractToRef(last, speed).scaleInPlace(1 / dt);
  }
}

// ---- The guns.

// Lowered, ahead of him.
const GUN_REST: Aim = [0.16, -0.22, 0.96];
const TURNS = 4;

export interface Guns extends FollowsClips {
  // This hand's gun points there (world; null: straight ahead) for this long (s).
  point(side: Side, at: () => Vector3 | null, seconds: number): void;
}

export function mountGuns(scene: Scene, holders: Partial<Record<Side, TransformNode>>, body: TransformNode): Guns {
  const held = (["l", "r"] as const).flatMap((side) => {
    const holder = holders[side];
    return holder ? [{ side, holder, fist: new FistAim(holder, body), at: null as (() => Vector3 | null) | null, left: 0 }] : [];
  });
  const out = { l: 0, r: 0 };
  for (const { side, holder } of held) out[side] = Math.sign(Vector3.TransformCoordinates(refreshWorld(holder).getTranslation(), Matrix.Invert(refreshWorld(body))).x) || 1;
  let clips: ReadonlyMap<string, AnimationGroup>[] = [];
  let alive = true;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = frameTime(scene);
    const clip = playingClip(clips);
    const back = Matrix.Invert(refreshWorld(body));
    for (const gun of held) {
      gun.left = Math.max(0, gun.left - dt);
      if (!alive || (clip && AS_POSED.test(clip.name))) {
        gun.fist.turn(null, dt);
        continue;
      }
      if (gun.left <= 0) {
        gun.fist.turn(GUN_REST, dt);
        continue;
      }
      const target = gun.at?.();
      const way = target ? target.subtract(refreshWorld(gun.holder).getTranslation()) : null;
      if (way) way.y = 0;
      const own = way && way.lengthSquared() > 0.01 ? Vector3.TransformNormal(way, back).normalize() : Vector3.Forward();
      // (FistAim counts outwards, from the body.)
      gun.fist.turn([own.x * out[gun.side], 0.04, own.z], dt, TURNS);
    }
  });
  return {
    point: (side, at, seconds) => {
      const gun = held.find((one) => one.side === side);
      if (gun) Object.assign(gun, { at, left: seconds });
    },
    follow: (animations, originals) => {
      clips = originals ? [animations, originals] : [animations];
    },
    setLit: (lit) => {
      alive = lit;
    },
    dispose: () => observer.remove(),
  };
}

// ---- The sails and the vials.

// How far a full run folds the sails back, and how they beat (radians).
const FOLD = 0.42;
const BEAT = 0.05;

// A spring for each part: pushed by the changes of speed, shaken by the strides.
export function mountSway(scene: Scene, holder: TransformNode, body: TransformNode) {
  const motion = new Motion(body);
  const parts = holder.getDescendants(false).flatMap((node) => {
    const kind = /^(sail|vial)_(\w+)$/.exec(node.name);
    if (!kind) return [];
    const part = node as TransformNode;
    const rest = part.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(part.rotation);
    part.rotationQuaternion = rest.clone();
    return [{ part, rest, sail: kind[1] === "sail", side: kind[2] === "l" ? 1 : -1, x: 0, z: 0, vx: 0, vz: 0, phase: Math.random() * 6 }];
  });
  let phase = Math.random() * 6;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = frameTime(scene);
    if (!(dt > 0) || holder.isDisposed()) return;
    motion.update(dt);
    const back = Matrix.Invert(refreshWorld(body));
    const speed = Vector3.TransformNormal(motion.velocity, back);
    const change = Vector3.TransformNormal(motion.change, back);
    const pace = Math.min(1.4, motion.velocity.length() / RUN);
    phase += dt * (1.6 + 16 * pace);
    for (const one of parts) {
      if (one.sail) {
        // Pushed back by the wind of the run, a little open when she backs away.
        const wanted = FOLD * Math.max(-0.4, Math.min(1.3, speed.z / RUN)) + BEAT * (0.5 + pace) * Math.sin(phase + (one.side > 0 ? 0 : 0.6));
        one.vx += ((wanted - one.x) * 90 - one.vx * 9) * dt;
        one.x += one.vx * dt;
        turn.copyFrom(Quaternion.RotationAxis(Vector3.UpReadOnly, one.side * one.x));
      } else {
        const shake = 9 * pace * Math.sin(phase + one.phase);
        one.vx += (-one.x * 130 - one.vx * 5 + shake) * dt + change.z * 0.9;
        one.vz += (-one.z * 130 - one.vz * 5 + shake * 0.6) * dt - change.x * 0.9;
        one.x = Math.max(-0.7, Math.min(0.7, one.x + one.vx * dt));
        one.z = Math.max(-0.7, Math.min(0.7, one.z + one.vz * dt));
        turn.copyFrom(Quaternion.RotationYawPitchRoll(0, one.x, one.z));
      }
      turn.multiplyToRef(one.rest, one.part.rotationQuaternion!);
    }
  });
  return { setLit: () => {}, dispose: () => observer.remove() };
}
const turn = new Quaternion();
