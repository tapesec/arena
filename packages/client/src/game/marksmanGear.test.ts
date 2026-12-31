import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { SailsOut, mountGuns, mountSling, mountSway } from "./marksmanGear";
import { SLING_THROW, readSweep, sweepPose } from "./slingThrow";

const FRAME = 1 / 60;

// A body turned a quarter, something in each hand; run() moves it and gives what is measured on each image.
function bearer() {
  const engine = new NullEngine();
  engine.getDeltaTime = () => FRAME * 1000;
  const scene = new Scene(engine);
  new FreeCamera("camera", new Vector3(0, 1, -5), scene);
  const body = new TransformNode("body", scene);
  body.rotation.y = Math.PI / 2;
  // (Imported models are mirrored.)
  const model = new TransformNode("__root__", scene);
  model.parent = body;
  model.scaling.z = -1;
  const holder = (side: "l" | "r") => {
    const hand = new TransformNode(`hand_${side}`, scene);
    hand.parent = model;
    hand.position.set(side === "l" ? -0.4 : 0.4, 1, 0);
    hand.rotation.set(0.4, 0.3, -0.7);
    const node = new TransformNode(`holder-${side}`, scene);
    node.parent = hand;
    return node;
  };
  const holders = { l: holder("l"), r: holder("r") };
  const run = <T>(seconds: number, speed: number, measure: () => T): T[] =>
    Array.from({ length: Math.round(seconds / FRAME) }, () => {
      body.position.x += speed * FRAME;
      scene.render();
      return measure();
    });
  return { scene, body, holders, run };
}

// Between two poses (radians).
const angle = (a: Quaternion, b: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(Quaternion.Dot(a, b))));

// Which way a node's +y goes, in the world.
const wayOf = (node: TransformNode) => Vector3.TransformNormal(Vector3.UpReadOnly, refreshWorld(node)).normalize();

function slinger() {
  const { scene, body, holders, run } = bearer();
  const hand = holders.r.parent as TransformNode;
  const swing = new TransformNode("swing", scene);
  swing.parent = holders.r;
  swing.position.y = 0.12;
  const bead = new Mesh("bead", scene);
  bead.material = new StandardMaterial("glow", scene);
  bead.parent = swing;
  const sling = mountSling(scene, holders.r, body)!;
  // How far from hanging straight down (degrees).
  const off = () => (Math.acos(Math.max(-1, Math.min(1, -wayOf(swing).y))) * 180) / Math.PI;
  // How low its far end is, above her feet (m): without a mesh, the glass is taken as 0.35 m to its middle.
  const end = () => refreshWorld(swing).getTranslation().y + (wayOf(swing).y * 0.35) / 0.85;
  return { sling, off, run, hand, end, bead };
}

describe("the sling of the Mirage", () => {
  it("hangs still while she stands", () => {
    const { sling, off, run } = slinger();
    run(3, 0, off);
    assert.ok(Math.max(...run(0.5, 0, off)) < 3);
    assert.equal(sling.state, "hangs");
  });

  it("hangs still though her breath sways her hand", () => {
    const { off, run, hand } = slinger();
    let time = 0;
    const breathes = () => {
      time += FRAME;
      hand.position.x = 0.4 + 0.025 * Math.sin(time * 5);
      return off();
    };
    run(3, 0, breathes);
    assert.ok(Math.max(...run(2, 0, breathes)) < 2.5);
  });

  it("lies on the ground when she falls, not through it", () => {
    const { sling, run, hand, end } = slinger();
    run(1, 0, () => 0);
    sling.setLit?.(false);
    hand.position.y = 0.1;
    run(0.5, 0, () => 0);
    assert.ok(Math.min(...run(1, 0, end)) > 0);
  });

  it("whirls for as long as she moves, more than two turns a second", () => {
    const { sling, off, run } = slinger();
    run(1, 5.5, off);
    const turning = run(2, 5.5, off);
    assert.equal(sling.state, "whirls");
    const tops = turning.filter((v, i) => i > 0 && i < turning.length - 1 && v > turning[i - 1] && v >= turning[i + 1]).length;
    assert.ok(tops >= 4, `${tops} turns in two seconds`);
  });

  it("swings a little when she stops, less and less, then is still", () => {
    const { sling, off, run } = slinger();
    run(2, 5.5, off);
    run(0.8, 0, off);
    assert.equal(sling.state, "hangs");
    const swinging = Math.max(...run(0.6, 0, off));
    const later = Math.max(...run(0.6, 0, off));
    assert.ok(swinging > 8 && swinging < 80, `swings by ${swinging.toFixed(0)} degrees`);
    assert.ok(later < swinging, `${later.toFixed(0)} after ${swinging.toFixed(0)}`);
    run(1.5, 0, off);
    assert.ok(Math.max(...run(0.5, 0, off)) < 4);
  });

  it("whirls while she throws, even standing", () => {
    const { sling, off, run } = slinger();
    run(1, 0, off);
    sling.throws(0.6);
    run(0.3, 0, off);
    assert.equal(sling.state, "whirls");
    run(2, 0, off);
    assert.equal(sling.state, "hangs");
  });

  it("does not whirl because she is somewhere else at once (Passage)", () => {
    const { sling, off, run } = slinger();
    run(1, 0, off);
    run(FRAME, 12 / FRAME, off);
    run(0.1, 0, off);
    assert.equal(sling.state, "hangs");
  });
});

describe("the throw of the sling", () => {
  it("goes from the arm stretched behind her to the arm stretched ahead as the glass leaves, over her head", () => {
    const at = (time: number) => readSweep(SLING_THROW, time, sweepPose());
    // Where the hand is from the shoulder, for an arm of two equal halves of 1.
    const hand = (time: number) => at(time).upper.add(at(time).fore);
    assert.ok(hand(0.1).z < -1.5);
    assert.ok(hand(0.3).z > 1.6);
    assert.ok(Math.max(...Array.from({ length: 30 }, (_, i) => hand(i / 100).y)) > 1.5);
    // The sling trails behind the hand until then.
    assert.ok(at(0.2).sling.z < -0.8 && at(0.3).sling.z > 0);
  });

  it("leads the sling, which then hangs or whirls again", () => {
    const { sling, off, run } = slinger();
    run(1, 0, off);
    sling.throws(0.5, () => new Vector3(0, 1, 0));
    run(0.3, 0, off);
    assert.equal(sling.state, "throws");
    assert.ok(off() > 170);
    run(5, 0, off);
    assert.equal(sling.state, "hangs");
    assert.ok(off() < 4);
  });
});

describe("the bead in the cup of the sling", () => {
  it("is gone once thrown, and there again half a second later", () => {
    const { sling, run, bead } = slinger();
    const there = () => bead.isEnabled(false);
    assert.ok(run(0.5, 0, there).every(Boolean));
    sling.throws(0.76, () => new Vector3(0, 1, 0), false, 0.3);
    const seen = run(1.2, 0, there);
    const at = (time: number) => seen[Math.round(time / FRAME)];
    assert.deepEqual([0.2, 0.4, 0.7, 0.9].map(at), [true, false, false, true]);
  });
});

describe("the sails of the Mirage", () => {
  it("leave her back one by one with her mirrors, and come back", () => {
    const { scene, body, run } = bearer();
    const holder = new TransformNode("sails", scene);
    holder.parent = body;
    // (As Babylon loads them: a mesh for each material under its node.)
    const meshes = ["l", "r"].map((side) => {
      const sail = new TransformNode(`sail_${side}`, scene);
      sail.parent = holder;
      const mesh = new TransformNode(`sail_${side}_primitive0`, scene);
      mesh.parent = sail;
      return mesh;
    });
    const { sails } = mountSway(scene, holder, body);
    assert.ok(sails);
    const out = new SailsOut();
    const shown = (...mirrors: string[]) => {
      out.update(mirrors, sails);
      run(0.5, 0, () => 0);
      return [sails.size("l"), sails.size("r")];
    };
    assert.deepEqual(shown(), [1, 1]);
    assert.deepEqual(shown("a"), [0, 1]);
    assert.deepEqual(shown("a", "b"), [0, 0]);
    // The first is broken: its own sail comes back, the other stays on the ground.
    assert.deepEqual(shown("b"), [1, 0]);
    assert.deepEqual(meshes.map((mesh) => mesh.isEnabled()), [true, false]);
    assert.deepEqual(shown("b", "c"), [0, 0]);
    assert.deepEqual(shown(), [1, 1]);
  });
});

// The bones of his two arms. (The model is mirrored: ahead is -z in it.) His right hand close to him, the left arm hanging.
function armsOf(scene: Scene, holders: { l: TransformNode; r: TransformNode }) {
  const parent = holders.l.parent!.parent as TransformNode;
  const bones = new Map<string, TransformNode>();
  const bone = (name: string, on: TransformNode, x: number, y: number, z = 0) => {
    const node = new TransformNode(name, scene);
    node.parent = on;
    node.position.set(x, y, z);
    bones.set(name, node);
    return node;
  };
  const arm = (side: "l" | "r", x: number, z: number) => {
    const upper = bone(`upperarm_${side}`, parent, x, 1.4, z);
    const hand = bone(`hand_${side}`, bone(`lowerarm_${side}`, upper, 0, -0.32), 0, -0.3);
    bone(`middle_01_${side}`, hand, 0, -0.1);
    bone(`index_01_${side}`, hand, 0, -0.1, -0.03);
    bone(`pinky_01_${side}`, hand, 0, -0.1, 0.03);
    return { upper, hand };
  };
  (holders.r.parent as TransformNode).position.set(0.15, 1.1, -0.1);
  return { bones, right: arm("r", 0.22, -0.1).hand, ...arm("l", -0.22, -0.15) };
}

describe("the guns of the Nightrunner", () => {
  it("point where he shoots, then ahead again", () => {
    const { scene, body, holders, run } = bearer();
    const guns = mountGuns(scene, holders, body);
    const ahead = () => Vector3.TransformNormal(wayOf(holders.r), Matrix.Invert(refreshWorld(body)));
    run(1, 0, () => 0);
    assert.ok(ahead().z > 0.9);
    // To his right, then to his left: the same hand.
    for (const side of [1, -1]) {
      const target = Vector3.TransformCoordinates(new Vector3(9 * side, 1, 0), refreshWorld(body));
      guns.point("r", () => target, 1);
      run(0.5, 0, () => 0);
      assert.ok(ahead().x * side > 0.9, `${side}: ${ahead().x}`);
      run(1.5, 0, () => 0);
      assert.ok(ahead().z > 0.9);
    }
  });

  it("the other hand holds the barrel for the blunderbuss, then the arm is given back", () => {
    const { scene, body, holders, run } = bearer();
    const { bones, upper, hand } = armsOf(scene, holders);
    const guns = mountGuns(scene, holders, body, null, bones);
    run(0.5, 0, () => 0);
    const rest = upper.rotationQuaternion?.clone() ?? Quaternion.Identity();
    const target = () => Vector3.TransformCoordinates(new Vector3(0, 1.1, 9), refreshWorld(body));
    // From the palm to the barrel, along which the hand sits.
    const off = () => {
      const palm = Vector3.Lerp(refreshWorld(hand).getTranslation(), refreshWorld(bones.get("middle_01_l")!).getTranslation(), 0.85);
      return Vector3.Distance(palm, Vector3.TransformCoordinates(new Vector3(-0.03, 0.43, 0), refreshWorld(holders.r)));
    };
    const held = () => {
      guns.point("r", target, 0.6, { bothHands: true });
      return Math.max(...run(0.45, 0, off).slice(-5));
    };
    assert.ok(held() < 0.02, `${held()} m from the barrel`);
    run(1, 0, () => 0);
    assert.ok(off() > 0.2);
    assert.ok(upper.rotationQuaternion!.equalsWithEpsilon(rest, 1e-4));
    // Not for a shot of one hand.
    guns.point("r", target, 0.6);
    run(0.4, 0, () => 0);
    assert.ok(off() > 0.2);
  });

  it("is carried in both hands, standing or running, but for a shot of the other hand or a gesture of the whole body", () => {
    const { scene, body, holders, run } = bearer();
    const { bones, hand, right } = armsOf(scene, holders);
    // (The gun is in the hand of that arm.)
    (holders.r.parent as TransformNode).parent = right;
    (holders.r.parent as TransformNode).position.set(0, -0.08, 0);
    const guns = mountGuns(scene, holders, body, null, bones);
    let clip = "Idle_Loop";
    guns.follow(new Map([["clip", { get name() { return clip; }, isStarted: true } as never]]));
    const off = () => {
      const palm = Vector3.Lerp(refreshWorld(hand).getTranslation(), refreshWorld(bones.get("middle_01_l")!).getTranslation(), 0.85);
      return Vector3.Distance(palm, Vector3.TransformCoordinates(new Vector3(-0.03, 0.43, 0), refreshWorld(holders.r)));
    };
    const ahead = () => Vector3.TransformNormal(wayOf(holders.r), Matrix.Invert(refreshWorld(body)));
    run(1, 0, () => 0);
    assert.ok(off() < 0.03 && ahead().x < -0.6);
    clip = "Jog_Fwd_Loop";
    run(0.6, 5.5, () => 0);
    assert.ok(Math.max(...run(0.5, 5.5, off)) < 0.03, `${off()} m from the barrel`);
    // Across his chest, its muzzle up.
    assert.ok(ahead().x < -0.6 && ahead().y > 0.2, `${ahead()}`);
    // The crossbow frees the other hand, then he takes hold again.
    guns.point("l", () => null, 0.6);
    run(0.4, 5.5, () => 0);
    assert.ok(off() > 0.2);
    run(1, 5.5, () => 0);
    assert.ok(off() < 0.03);
    // The blunderbuss fires, then goes back across his chest.
    guns.point("r", () => Vector3.TransformCoordinates(new Vector3(0, 1.1, 9), refreshWorld(body)), 0.6, { bothHands: true });
    run(1.2, 5.5, () => 0);
    assert.ok(off() < 0.03 && ahead().x < -0.6);
    for (const [name, both] of [["Idle_Loop", true], ["Roll", false], ["Hit_Chest", true], ["Death01", false], ["Zombie_Walk_Fwd_Loop", true]] as const) {
      clip = name;
      run(1, 0, () => 0);
      assert.equal(off() < 0.03, both, name);
    }
  });

  it("frees both arms when he is thrown, and his hand stays quiet when the gun is knocked out of it", () => {
    const { scene, body, holders, run } = bearer();
    const { bones, hand, right } = armsOf(scene, holders);
    (holders.r.parent as TransformNode).parent = right;
    (holders.r.parent as TransformNode).position.set(0, -0.08, 0);
    const guns = mountGuns(scene, holders, body, null, bones);
    guns.follow(new Map([["clip", { name: "Idle_Loop", isStarted: true } as never]]));
    const wrists = () => [hand, right].map((node) => node.rotationQuaternion?.clone() ?? Quaternion.Identity());
    const rest = wrists();
    run(1, 0, () => 0);
    assert.ok(!wrists()[1].equalsWithEpsilon(rest[1], 0.05));
    guns.oneHanded = true;
    run(0.5, 0, () => 0);
    wrists().forEach((turn, i) => assert.ok(turn.equalsWithEpsilon(rest[i], 1e-4)));
    guns.oneHanded = false;
    run(1, 0, () => 0);
    // Knocked away, spinning: the wrist only goes back to where the clip has it.
    const from = right.rotationQuaternion!.clone();
    const whole = angle(from, rest[1]);
    holders.r.setParent(null);
    let last = from;
    let spin = 0;
    const steps = run(0.2, 0, () => {
      holders.r.rotationQuaternion = Quaternion.RotationAxis(Vector3.Right(), (spin += 2));
      const now = right.rotationQuaternion!.clone();
      const step = angle(last, now);
      last = now;
      return step;
    });
    assert.ok(steps.reduce((sum, step) => sum + step, 0) < whole * 1.6 + 0.1, `${steps} / ${whole}`);
  });

  it("the crossbow hangs at his belt, comes to his hand for the shot, and goes back", () => {
    const { scene, body, holders, run } = bearer();
    const pelvis = new TransformNode("pelvis", scene);
    pelvis.parent = holders.l.parent!.parent;
    pelvis.position.y = 1;
    const hand = holders.l.parent;
    const guns = mountGuns(scene, holders, body, pelvis);
    const held = () => holders.l.parent === hand;
    assert.equal(held(), false);
    // On the side of his left hand, pointing down.
    const hip = Vector3.TransformCoordinates(refreshWorld(holders.l).getTranslation(), Matrix.Invert(refreshWorld(body)));
    assert.ok(hip.x < -0.2 && hip.y > 0.8 && hip.y < 1, `${hip}`);
    assert.ok(wayOf(holders.l).y < -0.9);
    const target = () => new Vector3(0, 1, 9);
    // The blunderbuss leaves it there.
    guns.point("r", target, 0.6);
    run(0.5, 0, () => 0);
    assert.equal(held(), false);
    const shoot = () => guns.point("l", target, 0.8, { drawn: [0.1, 0.62] });
    shoot();
    assert.ok(run(0.05, 0, held).every((yes) => !yes));
    run(0.1, 0, held);
    assert.ok(run(0.4, 0, held).every(Boolean));
    assert.ok(holders.l.position.length() < 1e-6);
    run(0.15, 0, held);
    assert.equal(held(), false);
    // Held the same way at each shot.
    const atRelease = [1, 2, 3].map(() => {
      guns.point("l", target, 0.8, { drawn: [0.1, 0.62], whip: () => new Vector3(0, 0.3, 1).normalize() });
      run(0.3, 0, held);
      const pose = refreshWorld(holders.l).asArray().slice(0, 11);
      run(0.6, 0, held);
      return pose;
    });
    for (const pose of atRelease.slice(1)) pose.forEach((v, i) => assert.ok(Math.abs(v - atRelease[0][i]) < 1e-3, `${pose} / ${atRelease[0]}`));
    // An ability of the other hand: back at once.
    shoot();
    run(0.3, 0, held);
    guns.point("r", target, 0.6);
    run(0.05, 0, held);
    assert.equal(held(), false);
    // Cut short.
    shoot();
    run(0.3, 0, held);
    assert.equal(held(), true);
    guns.rest();
    run(0.1, 0, held);
    assert.equal(held(), false);
    // Knocked out of his hand: it is not taken back from where it lies.
    shoot();
    run(0.3, 0, held);
    holders.l.setParent(null);
    run(0.6, 0, held);
    assert.equal(holders.l.parent, null);
    holders.l.parent = hand;
    run(0.1, 0, held);
    assert.equal(held(), false);
  });
});
