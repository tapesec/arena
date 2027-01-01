import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { refreshWorld } from "./bones";
import { createCrouch, turnBone } from "./crouch";
import type { Side } from "./heldItems";
import { FistAim, playingClip, type Aim, type FollowsClips } from "./pairedBlades";
import { mixed, pickPose, type PickPose } from "./pickSwing";

// What the two Marksmen carry, moved in code (2026-12-30): the sling the Mirage whirls for as long as she moves, which
// swings a little before it hangs still; her sails and her vials; the Nightrunner's guns, which point where he shoots.

export const SLING = "TwilightRift/Fronde_Verre";
export const GUNS: Partial<Record<Side, string>> = { r: "TwilightRift/Tromblon_Lune", l: "TwilightRift/Arbalete_Lune" };
// Things worn whose parts sway, by the names of their nodes (see scripts/assemble-marksman-gear.mjs and assemble-digger-gear.mjs).
export const SWAYING = new Set(["TwilightRift/Voiles_Dos", "TwilightRift/Fioles_Ambre", "TwilightRift/Voiles_Mineur"]);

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
const CONE = 0.36;

export type SlingState = "whirls" | "slows" | "hangs" | "throws";
// Led by the throw: how fast it gets there (a second), and how many times faster her fist turns.
const LED = 40;
const LED_WHIRL = 120;
const FIST = 5;
// The next bead is in the cup this long after the last one left (s; the designer, 2026-12-30).
const RELOAD = 0.5;

export interface Sling extends FollowsClips {
  // She throws, for this long (s). whip: where the sling points meanwhile (world), when the gesture leads it;
  // whirls: round and round, very fast; leaves: when its (last) bead is gone from the cup (s).
  throws(seconds: number, whip?: () => Vector3 | null, whirls?: boolean, leaves?: number): void;
  // The throw is cut short.
  rests(): void;
  // Its bead is drawn by something else (BeadFx.charge), until it rests.
  empty: boolean;
  // Where its bead is (world).
  cup(out: Vector3): Vector3;
  // She hides: it does not turn as she runs.
  quiet: boolean;
  readonly state: SlingState;
}

// holder: the node at the grip, its +y along the handle; the glass hangs from its node "swing", modelled along +y.
export function mountSling(scene: Scene, holder: TransformNode, body: TransformNode): Sling | null {
  const swing = holder.getDescendants(false).find((node): node is TransformNode => node.name === "swing");
  if (!swing) return null;
  // The bead in its cup: the part of the model lit by itself (see scripts/build-marksman-gear.py).
  const bead = swing.getChildMeshes(false).filter((mesh) => mesh.material?.name.startsWith("glow"));
  // Until the bead leaves (s, below 0 once it has).
  let leaving = -Infinity;
  const fist = new FistAim(holder, body);
  const motion = new Motion(body);
  const reach = lengthOf(swing);
  const cupAt = new Vector3(0, reach, 0);
  // (FistAim counts outwards, from the body.)
  const outwards = Math.sign(Vector3.TransformCoordinates(refreshWorld(holder).getTranslation(), Matrix.Invert(refreshWorld(body))).x) || 1;
  swing.rotationQuaternion = Quaternion.Identity();
  let clips: ReadonlyMap<string, AnimationGroup>[] = [];
  let state: SlingState = "hangs";
  let alive = true;
  let throwing = 0;
  let whip: (() => Vector3 | null) | undefined;
  let whirls = false;
  let quiet = false;
  let empty = false;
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
    leaving -= dt;
    const loaded = !empty && (leaving > 0 || leaving <= -RELOAD);
    for (const mesh of bead) if (mesh.isEnabled(false) !== loaded) mesh.setEnabled(loaded);
    const clip = playingClip(clips);
    const going = motion.velocity.length();
    const held = alive && fist.inHand;
    const led = held && throwing > 0 ? whip?.() : null;
    if (led) state = "throws";
    // (From where the throw leaves it, with the speed it has.)
    else if (state === "throws") state = "hangs";
    const moves = !led && held && ((throwing > 0 && !whip) || (!quiet && going > (state === "whirls" ? STOPS : MOVES)));
    if (moves && state !== "whirls") {
      const { up, across } = plane();
      // From where it hangs.
      if (state === "hangs") angle = Math.atan2(Vector3.Dot(way, across), Vector3.Dot(way, up));
      sense = Vector3.Dot(across, Vector3.TransformNormal(Vector3.Forward(), body.getWorldMatrix())) >= 0 ? 1 : -1;
      state = "whirls";
    } else if (!led && !moves && state === "whirls") state = held ? "slows" : "hangs";

    if (led) {
      // Its handle goes with the bands.
      const own = Vector3.TransformNormal(led, Matrix.Invert(refreshWorld(body))).normalize();
      fist.turn([own.x * outwards, own.y, own.z], dt, FIST);
    } else fist.turn(clip && AS_POSED.test(clip.name) ? null : state === "hangs" ? SLING_REST : SLING_WHIRL, dt);
    const frame = refreshWorld(swing.parent as TransformNode);
    Vector3.TransformCoordinatesToRef(swing.position, frame, pivot);
    const length = reach * Vector3.TransformNormal(Vector3.UpReadOnly, frame).length();
    if (motion.carried) lastPivot.copyFrom(pivot);

    if (led) {
      const before = way.scale(length);
      Vector3.LerpToRef(way, led, 1 - Math.exp(-(whirls ? LED_WHIRL : LED) * dt), way);
      way.normalize();
      way.scaleToRef(length, speed).subtractInPlace(before).scaleInPlace(1 / dt);
      if (speed.length() > LET_GO) speed.normalize().scaleInPlace(LET_GO);
    } else if (state !== "hangs") {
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
    throws: (seconds, leads, round = false, leaves = -Infinity) => {
      leaving = leaves;
      whirls = round;
      throwing = Math.max(throwing, seconds);
      whip = leads;
    },
    cup: (out) => Vector3.TransformCoordinatesToRef(cupAt, refreshWorld(swing), out),
    rests: () => {
      throwing = 0;
      leaving = -Infinity;
      empty = false;
    },
    get empty() {
      return empty;
    },
    set empty(drawn) {
      empty = drawn;
    },
    get quiet() {
      return quiet;
    },
    set quiet(hides) {
      quiet = hides;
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
// How far along its barrel each gun shoots from (its own units: its model's y).
const MUZZLE: Record<Side, number> = { r: 1.05, l: 0.36 };
// Where the other hand holds the blunderbuss, by its wooden fore-end (its model's frame: x up from the barrel to the grip).
const FORE_END = new Vector3(-0.03, 0.43, 0);
const GUN_REST: Aim = [0.16, -0.22, 0.96];
const TURNS = 4;

export interface Guns extends FollowsClips {
  // This hand's gun points there (world; null: straight ahead) for this long (s).
  // drawn: for the gun that hangs at the belt, when it is in the hand (s); whip: where it points meanwhile, when the
  // gesture leads it; bothHands: the other hand holds its barrel.
  point(side: Side, at: () => Vector3 | null, seconds: number, gesture?: { drawn?: readonly [number, number]; whip?(): Vector3 | null; bothHands?: boolean }): void;
  // The shot is cut short.
  rest(): void;
  // His arms are left to something else: thrown through the air they beat (fallGesture.ts), the lab retouches them.
  oneHanded: boolean;
  // Where this hand's gun shoots from now (world); null: it has none.
  muzzle(side: Side, out: Vector3): Vector3 | null;
}

// The pistol crossbow hangs at his belt, and is in his hand for the shot only (the designer, 2026-12-30). Where, from the
// pelvis (m: outwards, up, ahead), and which way it points; its bow lies flat along the hip, its grip outwards.
const BELT = { at: [0.325, -0.05, -0.03], points: [0.16, -0.92, -0.36] } as const;
// From the belt to the hand and back (s).
const SLIDE = 0.07;

interface Place {
  parent: TransformNode;
  position: Vector3;
  rotation: Quaternion;
  scaling: Vector3;
}
const placeOf = (node: TransformNode): Place => ({ parent: node.parent as TransformNode, position: node.position.clone(), rotation: node.rotationQuaternion!.clone(), scaling: node.scaling.clone() });

class Holster {
  private readonly hand: Place;
  private readonly belt: Place;
  private readonly from = new Vector3();
  private sliding = 0;
  private place: Place;
  // The Placement tab moves it in the hand.
  kept = false;

  // out: which side of the body its hand is on. (Made at rest, the gun in the hand.)
  constructor(private readonly node: TransformNode, pelvis: TransformNode, body: TransformNode, out: number) {
    this.hand = this.place = placeOf(node);
    const held = refreshWorld(node);
    const [size, spin, here] = [new Vector3(), new Quaternion(), new Vector3()];
    held.decompose(size, spin, here);
    const frame = refreshWorld(body);
    const hips = Vector3.TransformCoordinates(refreshWorld(pelvis).getTranslation(), Matrix.Invert(frame));
    const toWorld = (x: number, y: number, z: number) => Vector3.TransformNormal(new Vector3(x * out, y, z), frame).normalize();
    const along = toWorld(...BELT.points);
    const outwards = toWorld(1, 0, 0);
    const across = Vector3.Cross(along, outwards).normalize();
    const face = Vector3.Cross(across, along).normalize();
    // (Mirrored as it is in the hand: its two sides are alike.)
    if (held.determinant() < 0) across.scaleInPlace(-1);
    const [x, y, z] = [across.scale(Math.abs(size.x)), along.scale(Math.abs(size.y)), face.scale(Math.abs(size.z))];
    const at = Vector3.TransformCoordinates(hips.add(new Vector3(BELT.at[0] * out, BELT.at[1], BELT.at[2])), frame);
    const worn = Matrix.FromValues(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, at.x, at.y, at.z, 1).multiply(Matrix.Invert(refreshWorld(pelvis)));
    this.belt = { parent: pelvis, position: new Vector3(), rotation: new Quaternion(), scaling: new Vector3() };
    worn.decompose(this.belt.scaling, this.belt.rotation, this.belt.position);
    this.wear(true, true);
  }

  get worn() {
    return this.place === this.belt;
  }

  wear(worn: boolean, atOnce = false) {
    const next = worn ? this.belt : this.hand;
    // (Knocked out of the hand, it is moved by DisarmFx until it is back there.)
    if (next === this.place || this.node.parent !== this.place.parent) return;
    const here = refreshWorld(this.node).getTranslation().clone();
    this.place = next;
    this.node.parent = next.parent;
    this.node.rotationQuaternion!.copyFrom(next.rotation);
    this.node.scaling.copyFrom(next.scaling);
    this.node.position.copyFrom(next.position);
    // (Told to the character check.)
    this.node.metadata = { ...this.node.metadata, stowed: worn };
    Vector3.TransformCoordinatesToRef(here, Matrix.Invert(refreshWorld(next.parent)), this.from);
    this.sliding = atOnce ? 0 : SLIDE;
  }

  update(dt: number) {
    if (this.sliding <= 0 || this.node.parent !== this.place.parent) return;
    this.sliding = Math.max(0, this.sliding - dt);
    Vector3.LerpToRef(this.place.position, this.from, this.sliding / SLIDE, this.node.position);
  }
}

export function mountGuns(scene: Scene, holders: Partial<Record<Side, TransformNode>>, body: TransformNode, pelvis: TransformNode | null = null, bones?: ReadonlyMap<string, TransformNode>): Guns {
  const held = (["l", "r"] as const).flatMap((side) => {
    const holder = holders[side];
    return holder ? [{ side, holder, fist: new FistAim(holder, body), at: null as (() => Vector3 | null) | null, left: 0, age: 0, gesture: undefined as Parameters<Guns["point"]>[3] }] : [];
  });
  const out = { l: 0, r: 0 };
  for (const { side, holder } of held) out[side] = Math.sign(Vector3.TransformCoordinates(refreshWorld(holder).getTranslation(), Matrix.Invert(refreshWorld(body))).x) || 1;
  const holster = holders.l && pelvis ? new Holster(holders.l, pelvis, body, out.l) : null;
  if (holster) holders.l!.metadata = { ...holders.l!.metadata, keepInHand: () => { holster.wear(false, true); holster.kept = true; } };
  const support = bones ? supportArm(scene, bones, "l", body) : null;
  const carrier = bones && support ? carryArm(scene, bones, "r", body) : null;
  let clips: ReadonlyMap<string, AnimationGroup>[] = [];
  let alive = true;
  let oneHanded = false;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = frameTime(scene);
    const clip = playingClip(clips);
    const back = Matrix.Invert(refreshWorld(body));
    const blunderbuss = held.find((one) => one.side === "r");
    // On his feet, no shot under way (or the end of the blunderbuss's own: it goes back to his chest).
    const carried = !!carrier && !!blunderbuss && alive && !oneHanded && blunderbuss.fist.inHand && !!clip && CARRIES.test(clip.name) && held.every((one) => one.left - dt <= (one.gesture?.bothHands ? CARRY_IN : 0));
    const across = blunderbuss && !blunderbuss.holder.isDisposed() ? carrier?.carry(carried, blunderbuss.holder, dt) : null;
    for (const gun of held) {
      gun.left = Math.max(0, gun.left - dt);
      gun.age += dt;
      if (gun.side === "l" && holster && !holster.kept) {
        const [from, to] = gun.gesture?.drawn ?? [0, Infinity];
        // (Shot again before it is hung back: it stays in the hand.)
        const shooting = alive && gun.left > 0 && gun.age < to;
        if (!shooting) holster.wear(true);
        else if (gun.age >= from && holster.worn) {
          holster.wear(false);
          // (Or it would take the end of the last shot for its place in the fist.)
          if (!holster.worn) gun.fist.reset();
        }
        holster.update(dt);
        if (holster.worn) continue;
      }
      if (!alive || (clip && AS_POSED.test(clip.name))) {
        gun.fist.turn(null, dt);
        continue;
      }
      if (carried && across && gun === blunderbuss) {
        gun.fist.turn(across, dt, 3);
        continue;
      }
      if (gun.left <= 0) {
        gun.fist.turn(GUN_REST, dt);
        continue;
      }
      const led = gun.gesture?.whip?.();
      if (led) {
        const own = Vector3.TransformNormal(led, back).normalize();
        gun.fist.turn([own.x * out[gun.side], own.y, own.z], dt, FIST);
        continue;
      }
      const target = gun.at?.();
      const way = target ? target.subtract(refreshWorld(gun.holder).getTranslation()) : null;
      if (way) way.y = 0;
      const own = way && way.lengthSquared() > 0.01 ? Vector3.TransformNormal(way, back).normalize() : Vector3.Forward();
      // (FistAim counts outwards, from the body.)
      gun.fist.turn([own.x * out[gun.side], 0.04, own.z], dt, TURNS);
    }
    if (!support || !blunderbuss) return;
    const fires = alive && !!blunderbuss.gesture?.bothHands && blunderbuss.left > FREED && blunderbuss.fist.inHand && !(clip && AS_POSED.test(clip.name));
    support.hold(carried || fires ? blunderbuss.holder : null, dt, fires ? TAKES_HOLD : CARRY_IN);
  });
  return {
    get oneHanded() {
      return oneHanded;
    },
    set oneHanded(on) {
      oneHanded = on;
    },
    point: (side, at, seconds, gesture) => {
      const gun = held.find((one) => one.side === side);
      // (The other arm makes way too.)
      for (const other of held) if (other !== gun) other.left = 0;
      if (gun) Object.assign(gun, { at, left: seconds, age: 0, gesture });
    },
    rest: () => {
      for (const gun of held) gun.left = 0;
    },
    muzzle: (side, out) => {
      const gun = held.find((one) => one.side === side);
      if (!gun || gun.holder.isDisposed()) return null;
      return Vector3.TransformCoordinatesFromFloatsToRef(0, MUZZLE[side], 0, refreshWorld(gun.holder), out);
    },
    follow: (animations, originals) => {
      clips = originals ? [animations, originals] : [animations];
    },
    setLit: (lit) => {
      alive = lit;
    },
    dispose: () => {
      observer.remove();
      support?.dispose();
      carrier?.dispose();
    },
  };
}

// ---- The other hand on the barrel.

// How fast it takes hold and lets go (s); it lets go this long before the gesture is over.
const TAKES_HOLD = 0.06;
const LETS_GO = 0.16;
const FREED = 0.1;

// An arm laid over whatever the clip does with it: the elbow bends as it must to bring the hand somewhere.
// fingers: laid by the caller, given back with the rest.
export function layArm(scene: Scene, bones: ReadonlyMap<string, TransformNode>, side: Side, body: TransformNode, fingers: readonly TransformNode[] = []) {
  const [upper, fore, hand, index, pinky, middle] = ["upperarm", "lowerarm", "hand", "index_01", "pinky_01", "middle_01"].map((name) => bones.get(`${name}_${side}`));
  if (!upper || !fore || !hand || !index || !pinky || !middle) return null;
  const chain = [upper, fore, hand];
  // Which side of the body it is on: known at rest (his chest may turn past a quarter as he steps aside).
  const out = Math.sign(Vector3.TransformCoordinates(refreshWorld(upper).getTranslation(), Matrix.Invert(refreshWorld(body))).x) || 1;
  const laid = [...chain, ...fingers];
  const kept = laid.map(() => new Quaternion());
  let written = false;
  // Put back before the clips play (a bone that the next clip leaves alone would keep it).
  let before: Observer<Scene> | null = null;
  const restore = () => {
    if (written) laid.forEach((bone, i) => bone.rotationQuaternion!.copyFrom(kept[i]));
    written = false;
  };
  const placed = (bone: TransformNode) => refreshWorld(bone).getTranslation();
  const swing = (bone: TransformNode, from: Vector3, to: Vector3) => turnBone(bone, Quaternion.FromUnitVectorsToRef(from.normalizeToNew(), to.normalizeToNew(), new Quaternion()));
  return {
    upper, hand, index, pinky, middle, placed, out,
    // From the shoulder to the wrist (world).
    length: () => Vector3.Distance(placed(upper), placed(fore)) + Vector3.Distance(placed(fore), placed(hand)),
    // What was laid at the last image is taken off, and this one's pose kept.
    begin() {
      // (Added last, it is the first to put back: the other gestures then find what the clip and they had left.)
      before ??= scene.onBeforeAnimationsObservable.add(restore, undefined, true);
      // (No clip has played since the last image.)
      restore();
      laid.forEach((bone, i) => kept[i].copyFrom((bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation))));
      written = true;
    },
    // The wrist goes to goal, w of the way; the elbow down, and that much outwards.
    reach(goal: Vector3, w: number, outwards: number) {
      const [shoulder, elbow, wrist] = chain.map(placed);
      const [a, b] = [Vector3.Distance(shoulder, elbow), Vector3.Distance(elbow, wrist)];
      const way = Vector3.Lerp(wrist, goal, w).subtractInPlace(shoulder);
      const reach = Math.max(Math.abs(a - b) + 1e-3, Math.min((a + b) * 0.995, way.length()));
      way.normalize();
      const low = Vector3.TransformNormal(new Vector3(out * outwards, -1, 0), refreshWorld(body)).normalize();
      const bend = Vector3.Lerp(elbow.subtract(shoulder).normalize(), low, w);
      bend.subtractInPlace(way.scale(Vector3.Dot(bend, way)));
      if (bend.lengthSquared() < 1e-6) bend.copyFrom(low);
      bend.normalize();
      const along = (a * a - b * b + reach * reach) / (2 * reach);
      const joint = shoulder.add(way.scale(along)).addInPlace(bend.scale(Math.sqrt(Math.max(0, a * a - along * along))));
      const end = shoulder.add(way.scale(reach));
      swing(upper, elbow.subtract(shoulder), joint.subtract(shoulder));
      swing(fore, placed(hand).subtract(placed(fore)), end.subtract(placed(fore)));
    },
    turnHand(turn: Quaternion, w: number) {
      turnBone(hand, Quaternion.Slerp(Quaternion.Identity(), turn, w));
      refreshWorld(hand);
    },
    dispose() {
      before?.remove();
      restore();
    },
  };
}
const eased = (weight: number) => weight * weight * (3 - 2 * weight);

// The arm that holds up the blunderbuss: the fist closes round the barrel.
function supportArm(scene: Scene, bones: ReadonlyMap<string, TransformNode>, side: Side, body: TransformNode, foreEnd: Vector3 = FORE_END) {
  const arm = layArm(scene, bones, side, body);
  if (!arm) return null;
  const { upper, hand, index, pinky, middle, placed } = arm;
  // The barrel as it was last held, from the body: what he lets go of may have been knocked away.
  const [lastGrip, lastBarrel] = [new Vector3(), new Vector3()];
  let weight = 0;
  return {
    // Null: it lets go. takes: how long it takes to get there (s).
    hold(next: TransformNode | null, dt: number, takes = TAKES_HOLD, held = foreEnd) {
      weight = Math.max(0, Math.min(1, weight + (next ? dt / takes : -dt / LETS_GO)));
      if (!(weight > 0)) return;
      arm.begin();
      const w = eased(weight);
      const own = refreshWorld(body);
      if (next) {
        const [frame, back] = [refreshWorld(next), Matrix.Invert(own)];
        Vector3.TransformCoordinatesToRef(Vector3.TransformCoordinates(held, frame), back, lastGrip);
        Vector3.TransformNormalToRef(Vector3.TransformNormal(Vector3.UpReadOnly, frame), back, lastBarrel);
      }
      const grip = Vector3.TransformCoordinates(lastGrip, own);
      const barrel = Vector3.TransformNormal(lastBarrel, own).normalize();
      const palm = Vector3.Distance(placed(hand), placed(middle));
      // The hand comes from the shoulder's side and from under the barrel, square to it.
      const across = grip.subtract(placed(upper)).normalize();
      across.y = Math.max(across.y, 0) + 0.5;
      across.subtractInPlace(barrel.scale(Vector3.Dot(across, barrel))).normalize();
      arm.reach(grip.subtract(across.scale(palm * 0.85)), w, 0.55);
      // The fist: its knuckles across, the barrel through it from the little finger to the index.
      arm.turnHand(between(placed(middle).subtract(placed(hand)), placed(index).subtract(placed(pinky)), across, barrel), w);
    },
    dispose: arm.dispose,
  };
}

// ---- The blunderbuss carried in both hands.

// Across his chest (the designer, 2026-12-30): where the wrist of the hand at the grip is, from the middle of his shoulders
// (m: outwards, up, ahead), and where the barrel points. Both turn with his shoulders (aside when he steps aside), but only
// so much at each stride, or the barrel would sweep from side to side; settles: how fast their mean is known (a second).
interface Carry {
  at: Aim;
  points: Aim;
  follows: number;
  settles: number;
}
const CARRY: Carry = { at: [0.3, -0.4, 0.4], points: [-0.85, 0.3, 0.45], follows: 0.5, settles: 2.5 };
const CARRY_IN = 0.2;
const CARRY_OUT = 0.1;
// Standing as well as running, slowed, stunned or hit; not in the gestures of the whole body, nor in an emote.
export const CARRIES = /^(Idle_Loop$|Idle_No_Loop$|Jog|Walk|Sprint|Zombie_(Idle|Walk|Run)|Hit_(Chest|Head)$|Sword_Block$)/;

// A frame at the middle of the shoulders, that turns with their mean and with only a share of each sway. arm: of the side
// that counts as outwards; other: the other upper arm. The function it gives: once a frame, first: when it begins again.
export function levelled(arm: { upper: TransformNode; out: number; placed(bone: TransformNode): Vector3 }, other: TransformNode, body: TransformNode, how: { follows: number; settles: number }) {
  // Which way the shoulders go, on average (from the body).
  const mean = new Vector3();
  return (dt: number, first: boolean) => {
    const own = refreshWorld(body);
    const shoulder = arm.placed(arm.upper);
    const middle = Vector3.Lerp(shoulder, arm.placed(other), 0.5);
    const back = Matrix.Invert(own);
    const shoulders = shoulder.subtract(middle);
    shoulders.y = 0;
    const now = Vector3.TransformNormal(shoulders.normalize(), back).normalize();
    if (first) mean.copyFrom(now);
    else Vector3.LerpToRef(mean, now, 1 - Math.exp(-how.settles * dt), mean);
    const outwards = Vector3.TransformNormal(Vector3.Lerp(mean, now, how.follows), own).normalize();
    const front = Vector3.Cross(outwards, Vector3.UpReadOnly).scaleInPlace(arm.out);
    return { middle, back, aim: (x: number, y: number, z: number) => outwards.scale(x).addInPlaceFromFloats(0, y, 0).addInPlace(front.scale(z)) };
  };
}

// A blow struck with what is carried: its pose, and which way it goes (radians from his facing, to his right).
interface Blow {
  pose: PickPose;
  aside: number;
  // How far his hips are turned already (radians, to his right): his back turns that much less, his neck undoes it.
  hips: number;
}
// The share of the blow's turn and lean each bone of the back takes; the neck gives some of the lean back: he looks at it.
const BACK_BONES = [["spine_01", 0.25], ["spine_02", 0.35], ["spine_03", 0.4]] as const;
const LOOKS = 0.6;

function carryArm(scene: Scene, bones: ReadonlyMap<string, TransformNode>, side: Side, body: TransformNode, how = CARRY, strikes = false) {
  const back = strikes ? BACK_BONES.flatMap(([name, share]) => (bones.has(name) ? [{ bone: bones.get(name)!, share }] : [])) : [];
  const neck = strikes ? bones.get("neck_01") : undefined;
  const arm = layArm(scene, bones, side, body, [...back.map(({ bone }) => bone), ...(neck ? [neck] : [])]);
  const other = bones.get(`upperarm_${side === "r" ? "l" : "r"}`);
  if (!arm || !other) return null;
  const { out } = arm;
  let weight = 0;
  const level = levelled(arm, other, body, how);
  // How the gun sits in the fist: once knocked out of it, it spins on its own.
  const held = new Quaternion();
  return {
    // Before the gun is turned in the fist: gives where it points then (as FistAim counts).
    carry(on: boolean, gun: TransformNode, dt: number, blow: Blow | null = null): Aim | null {
      weight = Math.max(0, Math.min(1, weight + (on ? dt / CARRY_IN : -dt / CARRY_OUT)));
      if (!(weight > 0)) return null;
      arm.begin();
      const w = eased(weight);
      // The way of the blow, and what is to his right as he strikes.
      const [ahead, right] = [new Vector3(), new Vector3()];
      const share = blow ? blow.pose.share : 0;
      if (blow) {
        const own = refreshWorld(body);
        const [sine, cosine] = [Math.sin(blow.aside), Math.cos(blow.aside)];
        Vector3.TransformNormalFromFloatsToRef(sine, 0, cosine, own, ahead);
        Vector3.TransformNormalFromFloatsToRef(cosine, 0, -sine, own, right);
        ahead.normalize();
        right.normalize();
        const lean = ((blow.pose.lean * Math.PI) / 180) * w;
        const coil = (blow.pose.coil * Math.PI) / 180 - blow.hips;
        for (const { bone, share: part } of back) {
          turnBone(bone, Quaternion.RotationAxis(Vector3.UpReadOnly, (blow.aside * share + coil) * part * w));
          turnBone(bone, Quaternion.RotationAxis(right, lean * part));
        }
        // (His eyes stay on the target.)
        if (neck) {
          turnBone(neck, Quaternion.RotationAxis(Vector3.UpReadOnly, -coil * w - blow.hips));
          turnBone(neck, Quaternion.RotationAxis(right, -lean * LOOKS));
        }
      }
      const { middle, back: toBody, aim } = level(dt, weight <= dt / CARRY_IN);
      // (Smaller in the back row of the lobby.)
      const size = Vector3.TransformNormal(Vector3.UpReadOnly, refreshWorld(body)).length();
      const wrist = aim(...how.at);
      if (blow) {
        const angle = (blow.pose.hands * Math.PI) / 180;
        const goal = right.scale(blow.pose.right).addInPlace(ahead.scale(Math.cos(angle) * blow.pose.reach));
        Vector3.LerpToRef(wrist, goal.addInPlaceFromFloats(0, Math.sin(angle) * blow.pose.reach, 0), share, wrist);
      }
      arm.reach(middle.add(wrist.scaleInPlace(size)), w, 0.8);
      // The wrist turns with the gun, held as it is at rest (its x goes from the barrel to the grip: down).
      if (on) held.copyFrom((gun.metadata as { unaimed(): Quaternion }).unaimed());
      const hand = refreshWorld(arm.hand);
      const wayOf = (own: Vector3) => Vector3.TransformNormal(own.applyRotationQuaternion(held), hand).normalize();
      const points = aim(...how.points).normalize();
      const edge = Vector3.Down();
      if (blow) {
        // (The point of the pickaxe leads: down as the haft is level, ahead as it stands.)
        const up = (blow.pose.haft * Math.PI) / 180;
        const [sine, cosine] = [Math.sin(up), Math.cos(up)];
        Vector3.LerpToRef(points, ahead.scale(cosine).addInPlaceFromFloats(0, sine, 0).addInPlace(right.scale(blow.pose.tilt)), share, points);
        Vector3.LerpToRef(edge, ahead.scale(sine).addInPlaceFromFloats(0, -cosine, 0), share, edge);
        points.normalize();
      }
      arm.turnHand(between(wayOf(Vector3.Up()), wayOf(Vector3.Right()), points, edge), w);
      const local = Vector3.TransformNormal(points, toBody).normalize();
      return [local.x * out, local.y, local.z];
    },
    dispose: arm.dispose,
  };
}

// ---- The pickaxe of the Builder: carried the same way, let go of by the other hand for his gestures, which swing it. His
// basic attack swings it in both hands, over his run (pickSwing.ts).

export const PICKAXE = "TwilightRift/Pioche";
const PICK_CARRY: Carry = { at: [0.36, -0.52, 0.52], points: [-0.8, 0.4, 0.42], follows: 0.5, settles: 2.5 };
const PICK_FORE_END = new Vector3(0, 0.62, 0);

// How far aside of his facing he strikes (radians).
const STRIKES_ASIDE = 1.3;
const BEHIND = 2.4;
// How long a blow cut short takes to fade (s): longer than the hands take to let go.
const BLOW_OUT = 0.14;
// How long he takes from one blow into the next (s).
const BLOW_INTO = 0.12;
const STANDS = /Idle/;
// Played over what he was doing: he stands through them if he stood.
const REACTS = /^(Hit_(Chest|Head)|Sword_Block)$/;
// How much of his weight goes into it as he runs.
const RUN_WEIGHT = 0.3;

export interface Pickaxe extends FollowsClips {
  // A blow, towards target (world), as told at each frame; null: straight ahead.
  strike(target: () => Vector3 | null): void;
  // Everything stops for a moment (s), as he is hit by a heavy blow.
  hold(seconds: number): void;
  // Cut short.
  rest(): void;
}

export function mountPickaxe(scene: Scene, holder: TransformNode, body: TransformNode, bones: ReadonlyMap<string, TransformNode>): Pickaxe | null {
  const carrier = carryArm(scene, bones, "r", body, PICK_CARRY, true);
  const support = supportArm(scene, bones, "l", body, PICK_FORE_END);
  if (!carrier || !support) {
    carrier?.dispose();
    support?.dispose();
    return null;
  }
  const fist = new FistAim(holder, body);
  const crouch = createCrouch(scene, bones);
  let clips: ReadonlyMap<string, AnimationGroup>[] = [];
  let alive = true;
  let time = Infinity;
  let held = 0;
  let ends = false;
  let fades = 1;
  let aside = 0;
  // What he showed as another blow began, and how much of it is left.
  let shown: PickPose | null = null;
  let before: PickPose | null = null;
  let goes = 0;
  let stands = 1;
  let still = true;
  let aim: () => Vector3 | null = () => null;
  const slid = new Vector3();
  const observer = scene.onBeforeRenderObservable.add(() => {
    if (holder.isDisposed()) return;
    const dt = frameTime(scene);
    const clip = playingClip(clips);
    const carried = alive && fist.inHand && !!clip && CARRIES.test(clip.name);
    // (Another gesture, his fall, or a sleep ends it: the pose is held while it fades.)
    if (!carried) ends ||= !!pickPose(time);
    if (ends) fades = Math.max(0, fades - dt / BLOW_OUT);
    else if (held > 0) held -= dt;
    else time += dt;
    if (fades <= 0) time = Infinity;
    goes = Math.max(0, goes - dt / BLOW_INTO);
    const next = pickPose(time);
    const full = next && before && goes > 0 ? mixed(before, next, eased(1 - goes)) : next;
    const left = eased(fades);
    const pose = full && { ...full, share: full.share * left, lean: full.lean * left, coil: full.coil * left, drop: full.drop * left, shift: full.shift * left, sway: full.sway * left, twist: full.twist * left, step: full.step * left, heel: full.heel * left };
    shown = pose;
    const turns = (degrees: number) => (degrees * Math.PI) / 180;
    // Standing, he puts his weight into it; running, a little: his stride goes on.
    if (clip && !REACTS.test(clip.name)) still = STANDS.test(clip.name);
    stands = Math.max(RUN_WEIGHT, Math.min(1, stands + (still ? dt : -dt) / 0.15));
    const target = pose && aim();
    if (target) {
      const to = Vector3.TransformCoordinates(target, Matrix.Invert(refreshWorld(body)));
      const bearing = Math.atan2(to.x, to.z);
      // (Behind him, it stays on the side it was: he would sweep all the way round.)
      const side = Math.abs(bearing) > BEHIND && aside !== 0 ? Math.sign(aside) : Math.sign(bearing);
      const angle = side * Math.min(STRIKES_ASIDE, Math.abs(bearing));
      aside = time <= dt && !before ? angle : aside + (angle - aside) * (1 - Math.exp(-14 * dt));
    }
    crouch?.begin();
    let hips = 0;
    if (pose) {
      const own = refreshWorld(body);
      const ahead = Vector3.TransformNormalFromFloatsToRef(Math.sin(aside), 0, Math.cos(aside), own, new Vector3());
      const size = ahead.length();
      const right = Vector3.TransformNormalFromFloatsToRef(Math.cos(aside), 0, -Math.sin(aside), own, new Vector3());
      // His legs work only as he stands (else his stride has them).
      const planted = (stands - RUN_WEIGHT) / (1 - RUN_WEIGHT);
      const move = ahead.scale(pose.shift * stands).addInPlaceFromFloats(0, -pose.drop * stands * size, 0).addInPlace(right.scale(pose.sway * planted));
      if (crouch) hips = turns(pose.twist * planted);
      const feet = [
        { move: ahead.scale(pose.step * planted).addInPlaceFromFloats(0, pose.lift * planted * size, 0), heel: 0 },
        { move: Vector3.Zero(), heel: turns(pose.heel * planted) },
      ] as const;
      crouch?.lay(move, ahead.scale(1 / size), hips, planted > 0 ? feet : undefined);
    }
    const across = carrier.carry(carried, holder, dt, pose && { pose, aside, hips });
    fist.turn(carried ? across : null, dt, pose ? 12 : 3);
    Vector3.LerpToRef(PICK_FORE_END, slid.set(0, pose?.slide ?? 0, 0), pose?.share ?? 0, slid);
    support.hold(carried ? holder : null, dt, CARRY_IN, slid);
  });
  return {
    strike: (target) => {
      aim = target;
      before = shown;
      goes = before ? 1 : 0;
      time = 0;
      held = 0;
      ends = false;
      fades = 1;
      if (!before) aside = 0;
    },
    rest: () => {
      ends ||= !!pickPose(time);
    },
    hold: (seconds) => {
      if (pickPose(time)) held = seconds;
    },
    follow: (animations, originals) => {
      clips = originals ? [animations, originals] : [animations];
    },
    setLit: (lit) => {
      alive = lit;
    },
    dispose: () => {
      observer.remove();
      support.dispose();
      carrier.dispose();
      crouch?.dispose();
    },
  };
}

// The turn (of the world) that takes a first way to another, and a second one, square to it, as near as it goes.
export function between(first: Vector3, second: Vector3, toFirst: Vector3, toSecond: Vector3): Quaternion {
  const frameOf = (a: Vector3, b: Vector3) => {
    const x = a.normalizeToNew();
    const y = b.subtract(x.scale(Vector3.Dot(b, x))).normalize();
    const z = Vector3.Cross(x, y);
    return Matrix.FromValues(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, 0, 0, 0, 1);
  };
  return Quaternion.FromRotationMatrix(Matrix.Transpose(frameOf(first, second)).multiply(frameOf(toFirst, toSecond)));
}

// ---- The sails and the vials.

// How far a full run folds the sails back, and how they beat (radians).
const FOLD = 0.42;
const BEAT = 0.05;
// Wide open.
const SPREAD = -0.7;

// Stood on the ground as a mirror, a sail leaves her back; it unfolds there again once the mirror is gone (s).
const TAKEN = 0.12;
const BACK = 0.35;

export interface Sails {
  // Which of them stand on the ground.
  away(l: boolean, r: boolean): void;
  // Thrown wide open (she comes out of her somersault).
  spread: boolean;
  // How much of it shows (0 to 1).
  size(side: Side): number;
}

// Which sail each of her mirrors is: hers for as long as it stands. The left one goes first.
export class SailsOut {
  private readonly held: Record<Side, string> = { l: "", r: "" };

  update(mirrors: readonly string[], sails: Sails) {
    for (const side of ["l", "r"] as const) if (!mirrors.includes(this.held[side])) this.held[side] = "";
    for (const id of mirrors) {
      if (this.held.l === id || this.held.r === id) continue;
      const free = !this.held.l ? "l" : !this.held.r ? "r" : null;
      if (free) this.held[free] = id;
    }
    sails.away(!!this.held.l, !!this.held.r);
  }
}

// A spring for each part: pushed by the changes of speed, shaken by the strides.
export function mountSway(scene: Scene, holder: TransformNode, body: TransformNode) {
  const motion = new Motion(body);
  const parts = holder.getDescendants(false).flatMap((node) => {
    // (Not the meshes under them, "sail_l_primitive0".)
    const kind = /^(?:(sail)_(l|r)|vial_\d+)$/.exec(node.name);
    if (!kind) return [];
    const part = node as TransformNode;
    const rest = part.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(part.rotation);
    part.rotationQuaternion = rest.clone();
    return [{ part, rest, sail: kind[1] === "sail", side: kind[2] === "l" ? 1 : -1, x: 0, z: 0, vx: 0, vz: 0, phase: Math.random() * 6, size: 1, full: part.scaling.clone() }];
  });
  const gone = { l: false, r: false };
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
        const away = one.side > 0 ? gone.l : gone.r;
        const size = away ? Math.max(0, one.size - dt / TAKEN) : Math.min(1, one.size + dt / BACK);
        if (size !== one.size) {
          one.size = size;
          one.part.setEnabled(size > 0);
          // (Opens like a fan: past its width, then settles.)
          const s = size - 1;
          one.part.scaling.copyFrom(one.full).scaleInPlace(Math.max(0.02, away ? size : 1 + 2.7 * s * s * s + 1.7 * s * s));
        }
        // Pushed back by the wind of the run, a little open when she backs away.
        const wanted = sails.spread ? SPREAD : FOLD * Math.max(-0.4, Math.min(1.3, speed.z / RUN)) + BEAT * (0.5 + pace) * Math.sin(phase + (one.side > 0 ? 0 : 0.6));
        // (A long frame would throw a stiff spring off.)
        const step = Math.min(dt, 0.05);
        one.vx += ((wanted - one.x) * (sails.spread ? 260 : 90) - one.vx * (sails.spread ? 20 : 9)) * step;
        one.x += one.vx * step;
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
  const sails: Sails = { spread: false, away: (l, r) => Object.assign(gone, { l, r }), size: (side) => parts.find((one) => one.sail && one.side === (side === "l" ? 1 : -1))?.size ?? 0 };
  return { sails: parts.some((one) => one.sail) ? sails : null, setLit: () => {}, dispose: () => observer.remove() };
}
const turn = new Quaternion();
