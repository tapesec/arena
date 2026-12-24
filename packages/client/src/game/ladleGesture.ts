import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshChain } from "./shotGesture";
import type { FireTint, WornFire } from "./wornFlames";

// The Dusk Priest's own way of casting (decided on 2026-12-23): a walking jar, it dips its ladle into its own mouth,
// stirs, takes the ladle out full and throws what is in it. What is in the jar takes the color of the spell as the ladle
// goes in, the ladle once it has dipped, and both go back to the green of the wisp afterwards.
//
// Laid over the class's gesture after it is computed (as shotGesture.ts): only the right arm is taken, placed by the
// ladle's bowl (where it is and where the haft points), the elbow following. The arm is too short to reach over the lip:
// it stretches, and the hand slides along the haft.

type Point = [number, number, number];
// A pose: the bowl's middle, the direction of the haft from the hand to the bowl and where the bowl opens (the model's own
// space at rest, as in its file: its right is -x, forward +z, 1.7 m tall; up unless told), and how far from the hand the
// bowl is. The bowl's rim is level when the haft goes down to it by some 16 degrees: full, it is held that way.
interface Pose {
  bowl: Point;
  haft: Point;
  open?: Point;
  grip: number;
}
const POSES: Record<"over" | "dipped" | "full" | "drawn" | "thrown" | "after", Pose> = {
  // Over the lip, lying across it; in the liquid; out of it, carried full in front; drawn back; flung over, the bowl
  // opening forward; after the throw.
  over: { bowl: [-0.08, 1.92, 0.04], haft: [1, -0.3, 0.05], grip: 0.44 },
  dipped: { bowl: [0, 1.62, 0], haft: [0.62, -0.78, 0], grip: 0.44 },
  full: { bowl: [-0.38, 1.8, 0.42], haft: [0.38, -0.26, 0.8], grip: 0.44 },
  drawn: { bowl: [-0.62, 1.98, -0.32], haft: [-0.15, 0.35, -0.9], grip: 0.5 },
  thrown: { bowl: [-0.22, 1.5, 0.95], haft: [0.15, 0.3, 1], open: [0, -0.35, 1], grip: 0.55 },
  after: { bowl: [-0.1, 1.0, 0.85], haft: [0.35, -0.35, 0.9], open: [0, 0.3, 1], grip: 0.55 },
};
type PoseName = keyof typeof POSES;
const UPWARD: Point = [0, 1, 0];

// The poses along a cast (share of its length), then after the release (seconds), and those of an instant spell
// (seconds, its effects already gone: a quick scoop).
const CASTING: [number, PoseName][] = [[0.17, "over"], [0.32, "dipped"], [0.64, "dipped"], [0.78, "full"], [0.97, "drawn"]];
const RELEASE: [number, PoseName][] = [[0, "drawn"], [0.13, "thrown"], [0.34, "after"]];
const QUICK: [number, PoseName][] = [[0.09, "over"], [0.19, "dipped"], [0.24, "dipped"], [0.33, "full"], [0.46, "thrown"], [0.6, "after"]];
const RELEASE_END = 0.7;
const QUICK_END = 0.9;
// The stirring while dipped: turns per second and radius.
const STIR_TURNS = 1.6;
const STIR_RADIUS = 0.05;
// How fast the arm is taken (per cast: by its first pose) and given back when the cast is broken (s), and how long a cast
// over may wait for its release.
const TAKE = 0.18;
const BROKEN = 0.25;
const RELEASE_GRACE = 0.35;
// How long without news of the cast before the gesture stands still, and how fast it catches up with the server (per s).
const FROZEN_AFTER = 0.25;
const CATCH_UP = 8;
// The most the arm stretches.
const MOST_STRETCH = 1.5;
// Seconds the color stays after the throw, and how long the ladle stays empty.
const COLOR_STAYS = 0.6;
const EMPTY = 0.5;
// Middle of the bowl in the ladle's own space: up its haft (+Y), and aside of it (+Z: where the bowl opens).
const BOWL = 0.52;
const BOWL_SIDE = 0.03;

const tint = (color: string, tip: string, light: Point): FireTint => ({ color: Color3.FromHexString(color), tip: Color3.FromHexString(tip), light: new Color3(...light) });
const HEALING = tint("#56f08a", "#14875a", [0.35, 1, 0.55]);
const HOLY = tint("#ffd23c", "#e0901a", [1, 0.78, 0.3]);
const RADIANT = tint("#fff0b8", "#ffb52e", [1, 0.9, 0.6]);
const SKY = tint("#9fdcff", "#3f86ff", [0.5, 0.78, 1]);
const LIFE = tint("#ff8a94", "#d42f52", [1, 0.42, 0.45]);
const MIGHT = tint("#ff9d5a", "#d8451c", [1, 0.5, 0.22]);
const DREAM = tint("#cbb0ff", "#7a4be0", [0.7, 0.5, 1]);

// What each spell turns the liquid into (a spell not listed: HOLY, the class's own light).
const SPELL_TINTS: Record<string, FireTint> = {
  heal: HEALING, renew: HEALING, instantHeal: HEALING, groupHeal: HEALING,
  smite: HOLY, lightPillar: HOLY, blind: RADIANT, holyShockwave: RADIANT, resurrect: RADIANT, divineIntervention: RADIANT,
  lightStep: SKY, divineShield: SKY, faithCall: SKY,
  buffHp: LIFE, buffStrength: MIGHT, wordOfRest: DREAM,
};
export const spellTint = (abilityId: string): FireTint => SPELL_TINTS[abilityId] ?? HOLY;
// Spells whose own movement leaves no time for the ladle: the color alone.
const COLOR_ONLY = new Set(["lightStep"]);

export interface LadleGesture {
  // Each frame: the spell being cast ("" for none), the number of this cast, how far it is and its length (seconds).
  update(ability: string, seq: number, elapsed: number, duration: number): void;
  // The spell leaves.
  release(ability: string, instant: boolean): void;
  // Broken by a stun, death...: the arm is given back.
  cancel(): void;
  // Where the ladle's bowl is now, while it casts (null otherwise).
  bowlPosition(out: Vector3): Vector3 | null;
  dispose(): void;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.max(0, Math.min(1, t));

// The character at rest, its world matrices up to date. ladle: the attachment node of the ladle; jar, spoon: their fires.
export function createLadleGesture(scene: Scene, root: TransformNode, bones: Map<string, TransformNode>, ladle: TransformNode, jar: WornFire | undefined, spoon: WornFire | undefined): LadleGesture | null {
  const upper = bones.get("upperarm_r");
  const lower = bones.get("lowerarm_r");
  const hand = bones.get("hand_r");
  const frame = bones.get("spine_05") ?? bones.get("spine_03");
  if (!upper || !lower || !hand || !frame) return null;
  const arm = [upper, lower, hand];
  for (const bone of arm) bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation);
  // Below each part of the arm, what moves away as it stretches (its twist bones too).
  const stretched = [...upper.getChildTransformNodes(true), ...lower.getChildTransformNodes(true)];
  const toFrame = root.getWorldMatrix().multiply(frame.getWorldMatrix().clone().invert());
  const poses = Object.fromEntries(
    Object.entries(POSES).map(([name, pose]) => [
      name,
      { bowl: Vector3.TransformCoordinates(new Vector3(...pose.bowl), toFrame), haft: Vector3.TransformNormal(new Vector3(...pose.haft), toFrame).normalize(), open: Vector3.TransformNormal(new Vector3(...(pose.open ?? UPWARD)), toFrame).normalize(), grip: pose.grip },
    ]),
  ) as Record<PoseName, { bowl: Vector3; haft: Vector3; open: Vector3; grip: number }>;
  const inFrame = (v: Point) => Vector3.TransformNormal(new Vector3(...v), toFrame);
  const stirX = inFrame([STIR_RADIUS, 0, 0]);
  const stirZ = inFrame([0, 0, STIR_RADIUS]);
  // The elbow goes out, a little down and back.
  const elbowOut = inFrame([-1, -0.35, -0.3]);

  const ladleHome = ladle.position.clone();
  const ladleUp = new Vector3();
  const ladleOpen = new Vector3();
  // The haft, and where the bowl opens, in the hand's frame.
  const ladleTurn = ladle.rotationQuaternion ?? ladle.rotation.toQuaternion();
  Vector3.UpReadOnly.rotateByQuaternionToRef(ladleTurn, ladleUp);
  new Vector3(0, 0, 1).rotateByQuaternionToRef(ladleTurn, ladleOpen);

  // What the animation gave, put back before the next one.
  const givenRotations = arm.map((bone) => bone.rotationQuaternion!.clone());
  const givenPositions = stretched.map((node) => node.position.clone());
  let written = false;

  let ability = "";
  let mode: "none" | "cast" | "release" | "quick" | "broken" = "none";
  let startedAt = 0;
  let length = 1;
  let endedAt = -1;
  let weight = 0;
  let brokenFrom = 0;
  // The cast being shown, and the last one released or broken: the message that ends a cast comes before the state that
  // clears it, which must not start it again.
  let castSeq = -1;
  let shownSeq = -1;
  let overSeq = -1;
  // When the server's clock last moved (it stops during an announcement: the gesture waits with it).
  let movedAt = 0;
  let clockAt = 0;
  let colorUntil = -1;
  let dipped = false;
  let emptyUntil = -1;
  const now = () => performance.now() / 1000;

  const bowl = new Vector3();
  const haft = new Vector3();
  const open = new Vector3();
  let grip: number = BOWL;
  const place = (keys: [number, PoseName][], at: number) => {
    let i = 0;
    while (i < keys.length - 1 && at > keys[i + 1][0]) i++;
    const a = poses[keys[i][1]];
    const b = poses[keys[Math.min(keys.length - 1, i + 1)][1]];
    const span = i < keys.length - 1 ? keys[i + 1][0] - keys[i][0] : 1;
    const t = smooth(clamp((at - keys[i][0]) / span));
    Vector3.LerpToRef(a.bowl, b.bowl, t, bowl);
    Vector3.LerpToRef(a.haft, b.haft, t, haft);
    haft.normalize();
    Vector3.LerpToRef(a.open, b.open, t, open);
    grip = a.grip + (b.grip - a.grip) * t;
  };
  const dip = () => {
    if (dipped) return;
    dipped = true;
    spoon?.setTint?.(SPELL_TINTS[ability] ?? HOLY);
    jar?.splash?.(14);
  };

  const axis = new Vector3();
  const inverse = new Matrix();
  const delta = new Quaternion();
  const [s, e, h, target, from, to, bend, side] = Array.from({ length: 8 }, () => new Vector3());
  // Turns a bone so that the world direction a comes onto b (a mirrored frame turns the other way).
  const turn = (bone: TransformNode, a: Vector3, b: Vector3) => {
    a.normalize();
    b.normalize();
    Vector3.CrossToRef(a, b, axis);
    const angle = Math.atan2(axis.length(), Vector3.Dot(a, b));
    if (axis.lengthSquared() < 1e-10) return;
    const parent = bone.parent as TransformNode;
    const world = parent.getWorldMatrix();
    world.invertToRef(inverse);
    Vector3.TransformNormalToRef(axis, inverse, axis);
    Quaternion.RotationAxisToRef(axis.normalize(), world.determinant() < 0 ? -angle : angle, delta);
    delta.multiplyToRef(bone.rotationQuaternion!, bone.rotationQuaternion!);
    refreshChain(hand);
  };

  const reach = () => {
    refreshChain(hand);
    const world = frame.getWorldMatrix();
    const unit = Vector3.TransformNormal(Vector3.UpReadOnly, root.getWorldMatrix()).length();
    Vector3.TransformCoordinatesToRef(bowl, world, target);
    Vector3.TransformNormalToRef(haft, world, to);
    to.normalize();
    // Where the bowl opens, square to the haft.
    Vector3.TransformNormalToRef(open, world, side);
    side.subtractInPlace(to.scaleToRef(Vector3.Dot(side, to), from)).normalize();
    // Where the hand goes: down the haft from the bowl.
    target.subtractInPlace(to.scaleToRef(grip * unit, from)).subtractInPlace(side.scaleToRef(BOWL_SIDE * unit, from));
    s.copyFrom(upper.getAbsolutePosition());
    e.copyFrom(lower.getAbsolutePosition());
    h.copyFrom(hand.getAbsolutePosition());
    const l1 = Vector3.Distance(s, e);
    const l2 = Vector3.Distance(e, h);
    const far = Math.max(1e-3, Vector3.Distance(s, target));
    const stretch = Math.max(1, Math.min(MOST_STRETCH, far / ((l1 + l2) * 0.97)));
    if (stretch > 1) for (const node of stretched) node.position.scaleInPlace(1 + (stretch - 1) * weight);
    const a = l1 * stretch;
    const b = l2 * stretch;
    const d = Math.min(far, (a + b) * 0.999);
    // The elbow: on the way to the hand, aside of it.
    target.subtractToRef(s, from);
    from.normalize();
    Vector3.TransformNormalToRef(elbowOut, world, bend);
    bend.subtractInPlace(from.scale(Vector3.Dot(bend, from))).normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    const aside = Math.sqrt(Math.max(0, a * a - along * along));
    const elbow = s.add(from.scale(along)).addInPlace(bend.scaleInPlace(aside));
    turn(upper, e.subtract(s), elbow.subtract(s));
    e.copyFrom(lower.getAbsolutePosition());
    turn(lower, hand.getAbsolutePosition().subtract(e), target.subtract(e));
    // The hand: the haft along its direction.
    Vector3.TransformNormalToRef(haft, world, to);
    turn(hand, Vector3.TransformNormal(ladleUp, hand.getWorldMatrix()), to);
    // Then the bowl turned about it, the way it opens.
    const opening = Vector3.TransformNormal(ladleOpen, hand.getWorldMatrix());
    turn(hand, opening.subtractInPlace(to.scale(Vector3.Dot(opening, to))), side);
    arm.forEach((bone, i) => Quaternion.SlerpToRef(givenRotations[i], bone.rotationQuaternion!, weight, bone.rotationQuaternion!));
    // The hand slides along the haft.
    ladle.position.copyFrom(ladleHome).subtractInPlace(ladleUp.scaleToRef((BOWL - grip) * ladle.scaling.y * weight, from));
  };

  const before = scene.onBeforeAnimationsObservable.add(
    () => {
      if (!written) return;
      written = false;
      arm.forEach((bone, i) => bone.rotationQuaternion!.copyFrom(givenRotations[i]));
      stretched.forEach((node, i) => node.position.copyFrom(givenPositions[i]));
      ladle.position.copyFrom(ladleHome);
    },
    undefined,
    true,
  );
  const after = scene.onAfterAnimationsObservable.add(() => {
    const time = now();
    if (colorUntil >= 0 && time > colorUntil) {
      colorUntil = -1;
      jar?.setTint?.(null);
      spoon?.setTint?.(null);
    }
    if (emptyUntil >= 0 && time > emptyUntil) {
      emptyUntil = -1;
      spoon?.setLevel?.(1);
    }
    if (mode === "none") return;
    let at = time - startedAt;
    if (mode === "cast") {
      if (endedAt >= 0 && time - endedAt > RELEASE_GRACE) return cancel();
      const u = Math.min(1, at / length);
      weight = smooth(clamp(at / Math.min(TAKE * 1.6, CASTING[0][0] * length)));
      place(CASTING, u);
      const [, inAt] = [CASTING[0][0], CASTING[1][0]];
      if (u > inAt - 0.05) dip();
      // Stirring, from the moment it is in to the moment it leaves.
      const stir = smooth(clamp((u - inAt) / 0.05)) * smooth(clamp((CASTING[2][0] - u) / 0.05));
      if (stir > 0) bowl.addInPlace(stirX.scale(Math.cos(at * STIR_TURNS * Math.PI * 2) * stir)).addInPlace(stirZ.scale(Math.sin(at * STIR_TURNS * Math.PI * 2) * stir));
    } else if (mode === "broken") {
      weight = brokenFrom * (1 - smooth(clamp(at / BROKEN)));
    } else {
      const quick = mode === "quick";
      const end = quick ? QUICK_END : RELEASE_END;
      const keys = quick ? QUICK : RELEASE;
      const last = keys[keys.length - 1][0];
      if (quick) weight = Math.min(weight + scene.getEngine().getDeltaTime() / 1000 / QUICK[0][0], 1);
      if (at > last) weight = 1 - smooth(clamp((at - last) / (end - last)));
      place(keys, at);
      if (quick && at > QUICK[1][0] - 0.03) dip();
      const thrownAt = keys.find(([, name]) => name === "thrown")![0];
      if (at >= thrownAt && emptyUntil < 0 && dipped) {
        dipped = false;
        spoon?.splash?.(10);
        spoon?.setLevel?.(0);
        emptyUntil = time + EMPTY;
        colorUntil = time + COLOR_STAYS;
      }
      if (at >= end) weight = 0;
    }
    if (weight <= 0 && (mode === "broken" || mode === "release" || mode === "quick") && at > 0.05) {
      mode = "none";
      // Released before it was ever seen dipping: the jar still gets its own color back.
      if (colorUntil < 0) colorUntil = time;
      return;
    }
    arm.forEach((bone, i) => givenRotations[i].copyFrom(bone.rotationQuaternion!));
    stretched.forEach((node, i) => givenPositions[i].copyFrom(node.position));
    written = true;
    reach();
  });

  const cancel = () => {
    overSeq = castSeq;
    if (mode === "none" || mode === "broken") return;
    mode = "broken";
    startedAt = now();
    brokenFrom = weight;
    ability = "";
    dipped = false;
    colorUntil = startedAt;
  };
  const color = (id: string) => {
    ability = id;
    colorUntil = -1;
    jar?.setTint?.(SPELL_TINTS[id] ?? HOLY);
  };

  let seen = 0;
  return {
    update: (id, seq, elapsed, duration) => {
      const step = Math.min(0.1, now() - clockAt);
      clockAt = now();
      if (!id) {
        if (mode === "cast" && endedAt < 0) endedAt = now();
        return;
      }
      castSeq = seq;
      if (seq === overSeq) return;
      if (elapsed !== seen) movedAt = now();
      seen = elapsed;
      const start = now() - elapsed;
      if (mode !== "cast" || shownSeq !== seq || endedAt >= 0) {
        mode = "cast";
        shownSeq = seq;
        startedAt = start;
        endedAt = -1;
        dipped = false;
        color(id);
      } else if (now() - movedAt > FROZEN_AFTER) startedAt += step;
      // Set back by a hit, or drifted from the server's clock: eased, not at once.
      else if (Math.abs(start - startedAt) > 0.1) startedAt += (start - startedAt) * (1 - Math.exp(-CATCH_UP * step));
      length = Math.max(0.3, duration);
    },
    release: (id, instant) => {
      if (!instant) overSeq = castSeq;
      if (instant || mode !== "cast" || ability !== id) {
        color(id);
        dipped = false;
        if (COLOR_ONLY.has(id)) {
          spoon?.setTint?.(SPELL_TINTS[id] ?? HOLY);
          jar?.splash?.(20);
          colorUntil = now() + COLOR_STAYS * 2;
          return;
        }
        mode = "quick";
      } else mode = "release";
      startedAt = now();
    },
    cancel,
    bowlPosition: (out) => {
      if (mode === "none") return null;
      refreshChain(ladle);
      return Vector3.TransformCoordinatesToRef(new Vector3(0, BOWL, BOWL_SIDE), ladle.getWorldMatrix(), out);
    },
    dispose: () => {
      scene.onBeforeAnimationsObservable.remove(before);
      scene.onAfterAnimationsObservable.remove(after);
    },
  };
}
