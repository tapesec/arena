import assert from "node:assert/strict";
import { test } from "node:test";
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { CLASS_ANIMATIONS, type CharacterInstance } from "./characterAssets";
import { playedAnimations } from "./CharacterAnimator";
import { DisarmFx } from "./disarmFx";
import { FxMarks } from "./fxMarks";
import { OPENINGS, mountUmbrellas, openingAt } from "./heldUmbrellas";
import { TUNING } from "./tuning";

test("the umbrellas open in gestures the Blade plays", () => {
  const played = playedAnimations(CLASS_ANIMATIONS.lame, { tuning: TUNING.lame }).flatMap((theme) => theme.clips.map((c) => c.clip));
  for (const clip of Object.keys(OPENINGS)) assert.ok(played.includes(clip), clip);
});

test("they are closed outside of those gestures, and by their end", () => {
  assert.equal(openingAt("Sword_Idle", 0.5, "l").open, false);
  assert.equal(openingAt("Sword_Block", 0.4, "l").open, true);
  assert.equal(openingAt("Sword_Block", 0.4, "r").open, false);
  for (const clip of Object.keys(OPENINGS)) assert.equal(openingAt(clip, 1, "l").open || openingAt(clip, 1, "r").open, false, clip);
});

// Just enough of a canvas for the picture on the paper.
const pen: object = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as Record<string, unknown>).OffscreenCanvas = class {
  constructor(public width: number, public height: number) {}
  getContext() { return pen; }
};

// A body turned a quarter, a hand on each side, running.
function bearer() {
  const engine = new NullEngine();
  engine.getDeltaTime = () => 16;
  const scene = new Scene(engine);
  new FreeCamera("camera", new Vector3(0, 1, -5), scene);
  const body = new TransformNode("body", scene);
  body.rotation.y = Math.PI / 2;
  const holder = (side: "l" | "r") => {
    const hand = new TransformNode(`hand_${side}`, scene);
    hand.parent = body;
    hand.position.set(side === "l" ? 0.5 : -0.5, 1, 0);
    hand.rotation.set(0.4, 0.3, -0.7);
    const node = new TransformNode(`holder-${side}`, scene);
    node.parent = hand;
    return node;
  };
  const holders = { l: holder("l"), r: holder("r") };
  const umbrellas = mountUmbrellas(scene, holders, body);
  const run = new AnimationGroup("Jog_Fwd_Loop", scene);
  const still = new Animation("still", "position.y", 30, Animation.ANIMATIONTYPE_FLOAT);
  still.setKeys([{ frame: 0, value: 0 }, { frame: 30, value: 0 }]);
  run.addTargetedAnimation(still, body);
  run.start(true);
  umbrellas.follow(new Map([[run.name, run]]));
  const pointing = (side: "l" | "r") => {
    const world = Vector3.TransformNormal(Vector3.Up(), holders[side].computeWorldMatrix(true));
    return Vector3.TransformNormal(world, Matrix.Invert(body.computeWorldMatrix(true)));
  };
  const frames = (count: number) => { for (let i = 0; i < count; i++) scene.render(); };
  return { body, holders, umbrellas, pointing, frames };
}

test("running, both point ahead, each a little to its own side, and get there without a swing", () => {
  const { holders, pointing, frames } = bearer();
  let last = pointing("l");
  for (let i = 0; i < 120; i++) {
    frames(1);
    const now = pointing("l");
    // (Radians a second; the tip is a little over a meter away: under the 5 m/s of a strike.)
    assert.ok(Math.acos(Math.min(1, Vector3.Dot(last, now))) / 0.016 < 4);
    last = now;
  }
  const left = pointing("l"), right = pointing("r");
  assert.ok(left.z > 0.9 && right.z > 0.9, `${left} ${right}`);
  assert.ok(left.x > 0.1 && right.x < -0.1, `${left} ${right}`);
  // What the Placement tab saves is the place in the fist, not where it points now.
  assert.ok(Math.abs(holders.l.metadata.unaimed().w) > 0.9999);
});

test("knocked out of the hands, they are left to their fall, then aim again", () => {
  const { body, holders, pointing, frames } = bearer();
  frames(60);
  const character = { root: body, weapons: [holders.l, holders.r] } as unknown as CharacterInstance;
  const disarm = new DisarmFx(body.getScene(), new FxMarks(body.getScene()), () => 0);
  disarm.knockAway(character, { x: 1, z: 0 }, 2, 5);
  disarm.update(0.2);
  const falling = holders.l.rotationQuaternion!.clone();
  frames(1);
  assert.ok(holders.l.rotationQuaternion!.equals(falling));
  disarm.restore(character);
  frames(60);
  assert.ok(pointing("l").z > 0.9);
});

test("sheltered, one umbrella is before her and the other at her back", () => {
  const { umbrellas, pointing, frames } = bearer();
  frames(60);
  umbrellas.setPose("shelter");
  // (In place within a quarter of a second: it lasts 1.5 s.)
  frames(16);
  assert.ok(pointing("r").z > 0.9 && pointing("l").z < -0.9, `${pointing("l")} ${pointing("r")}`);
  umbrellas.setPose(null);
  frames(90);
  assert.ok(pointing("l").z > 0.9);
});
