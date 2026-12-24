import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { LEGS, gallopShare, mountPose, strideRate } from "./mountGait";
import { MOUNT_FILES } from "./spinningPropFiles";
import { mountItemGlow, refreshUp, stepLit, type ItemGlow, type WornFire } from "./wornFlames";

// A character that rides (decided on 2026-12-24 for the Dawn Priest, an old hermit side-saddle on a donkey made of the
// night sky). Only its looks: it goes as fast, and is hit as easily, as on foot. The rider and its mount are two
// models: the rider's clips play above the waist only (see "rides" in modelMotion.ts), the mount is moved here in code, from how
// fast the character really goes over the ground. The rider's root hangs from a seat that follows the mount's back.
export interface MountDef {
  file: string;
  // Where the rider's own ground is, from the mount's (meters of the model): up, and ahead, and to its right.
  seat: [number, number, number];
  // How far the rider sits turned to its right (radians; side-saddle: to its left). Its chest and head come back towards
  // the front (see LOOK_UPS): turned in the model itself, the beard and the robe were wrung.
  turn?: number;
  // A unicorn's horn on its forehead (from its head's joint: its foot, the way it points, its length and radius), and
  // its eyes: both light up while the rider's Smite gathers there (see starHorn.ts).
  horn?: { at: [number, number, number]; way: [number, number, number]; length: number; radius: number; color: string };
  eyes?: { at: [number, number, number][]; radius: number };
  // A halo of cloud behind the rider's head, turning: its middle from the bone (the rider at rest: to its left, up,
  // ahead), its radius.
  ring?: { bone: string; at: [number, number, number]; radius: number; color: string };
}

// By full model (key of CUSTOM_MODELS).
export const MOUNTS: Record<string, MountDef> = {
  Nuee_Pretre: {
    file: MOUNT_FILES.Nuee_Pretre,
    seat: [-0.08, 0.47, 0.13],
    turn: -0.65,
    horn: { at: [0.05, 0.05, 0.22], way: [0.2, 0.85, 0.62], length: 0.58, radius: 0.06, color: "#ffd257" },
    // (Its head is a little turned: see the two depths.)
    eyes: { at: [[-0.084, -0.073, 0.292], [0.16, -0.073, 0.198]], radius: 0.035 },
    ring: { bone: "Head", at: [0, 0.17, -0.17], radius: 0.31, color: "#fff1f4" },
  },
};

// It turns its body towards where it goes when the rider looks elsewhere, up to this (radians): the rest is a side step.
const TURN = 0.6;
// Faster than this between two images, it was carried there (a respawn, a leap), it did not walk (m/s).
const CARRIED = 14;
// Dead, it lies down: how far its body goes down (meters of the model).
const LIES = 0.42;
// How far the halo is turned from flat, towards the front (radians).
const HALO_TILT = 1.0;
// How far its head goes down to point the horn ahead (radians).
const AIM = 0.42;

export interface Mounted extends WornFire {
  meshes: AbstractMesh[];
  horn?: MountHorn;
}

export interface MountHorn {
  // The tip of the horn, now.
  tip(out: Vector3): Vector3;
  // How much of a spell is in it (0 to 1): it lights up with the eyes, and the head goes down to aim it.
  power(value: number): void;
}

// The rider at rest, its world matrices up to date; root: its model's root, below parent (on the ground, turned as the
// character). unit: the scale of the characters.
export function mountRider(scene: Scene, def: MountDef, asset: AssetContainer, nodes: ReadonlyMap<string, TransformNode>, root: TransformNode, parent: TransformNode, unit: number): Mounted {
  const ground = new TransformNode("mount", scene);
  ground.parent = parent;
  const instance = asset.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
  const beast = instance.rootNodes[0] as TransformNode;
  beast.parent = ground;
  beast.scaling.scaleInPlace(unit);
  const joints = new Map<string, TransformNode>();
  for (const node of beast.getDescendants(false)) if (node instanceof TransformNode) joints.set(node.name, node);
  const meshes = beast.getChildMeshes(false);
  const home = new Map<string, { position: Vector3; rotation: Quaternion }>();
  for (const [name, joint] of joints) home.set(name, { position: joint.position.clone(), rotation: joint.rotationQuaternion?.clone() ?? Quaternion.Identity() });
  const about = new Quaternion();
  // Turns a joint from its rest: about the axis across it, then up, then along it.
  const bend = (name: string, across: number, up = 0, along = 0) => {
    const joint = joints.get(name);
    if (!joint) return;
    Quaternion.RotationYawPitchRollToRef(up, across, along, about);
    joint.rotationQuaternion ??= new Quaternion();
    home.get(name)!.rotation.multiplyToRef(about, joint.rotationQuaternion);
  };

  const seat = new TransformNode("mount-seat", scene);
  seat.parent = parent;
  const aside = new TransformNode("mount-aside", scene);
  aside.parent = seat;
  aside.rotation.y = def.turn ?? 0;
  root.parent = aside;
  const place = new Vector3(...def.seat).scaleInPlace(unit);
  seat.position.copyFrom(place);
  for (const node of [seat, aside, root, ...root.getDescendants(false)]) (node as TransformNode).computeWorldMatrix?.(true);

  const own: (() => void)[] = [];
  // How much of a spell the horn holds, and how far the head is down to aim it.
  let power = 0;
  let aim = 0;
  let hornMaterial: PBRMaterial | undefined;
  let horn: MountHorn | undefined;
  // The light that fills its eyes, growing out of them.
  const pupils: Mesh[] = [];
  const glows: { glow: ItemGlow; from: number }[] = [];
  const hornColor = Color3.FromHexString(def.horn?.color ?? "#ffffff");
  const hornLight = hornColor.toLinearSpace();
  const head = joints.get("head");
  if (def.horn && head) {
    const mesh = spiralHorn(scene, def.horn.length, def.horn.radius);
    mesh.parent = head;
    mesh.position.set(...def.horn.at);
    const way = new Vector3(...def.horn.way).normalize();
    mesh.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, way, new Quaternion());
    hornMaterial = new PBRMaterial("mount-horn", scene);
    hornMaterial.albedoColor = Color3.White();
    hornMaterial.metallic = 0;
    hornMaterial.roughness = 0.55;
    mesh.material = hornMaterial;
    meshes.push(mesh);
    const tip = new TransformNode("mount-horn-tip", scene);
    tip.parent = head;
    tip.position.copyFrom(mesh.position).addInPlace(way.scale(def.horn.length));
    // Its light: at the tip and along it, and in the eyes.
    glows.push({ glow: mountItemGlow(scene, { at: [0, 0, 0], radius: 0.05, size: 0.8, depth: 0.08, color: hornColor }, tip), from: 0.12 });
    const pupilMaterial = new StandardMaterial("mount-pupil", scene);
    pupilMaterial.disableLighting = true;
    pupilMaterial.emissiveColor = Color3.Lerp(hornColor, Color3.White(), 0.45);
    for (const at of def.eyes?.at ?? []) {
      const eye = new TransformNode("mount-eye", scene);
      eye.parent = head;
      eye.position.set(...at);
      const pupil = CreateSphere("mount-pupil", { diameter: def.eyes!.radius * 2.3, segments: 8 }, scene);
      pupil.parent = eye;
      pupil.material = pupilMaterial;
      pupil.isPickable = false;
      pupils.push(pupil);
      glows.push({ glow: mountItemGlow(scene, { at: [0, 0, 0], radius: def.eyes!.radius, size: def.eyes!.radius * 9, depth: 0.1, color: hornColor }, eye), from: 0 });
    }
    horn = {
      tip: (out) => {
        refreshUp(tip);
        return out.copyFrom(tip.getAbsolutePosition());
      },
      power: (value) => {
        power = value;
      },
    };
    own.push(() => {
      for (const { glow } of glows) glow.dispose();
      hornMaterial!.dispose();
      pupilMaterial.dispose();
    });
  }
  let ring: Mesh | undefined;
  let ringAnchor: TransformNode | undefined;
  const ringRest = new Quaternion();
  const ringLean = new Quaternion();
  const ringBone = def.ring && nodes.get(def.ring.bone);
  if (def.ring && ringBone) {
    const anchor = new TransformNode("mount-ring", scene);
    // Upright as the rider at rest, then rigid on the bone.
    anchor.parent = root;
    anchor.setAbsolutePosition(ringBone.getAbsolutePosition().add(Vector3.TransformNormal(new Vector3(...def.ring.at), root.getWorldMatrix())));
    // Stood up like a saint's, leaning back: seen from above too, it leaves the head bare.
    anchor.rotationQuaternion = Quaternion.RotationAxis(Vector3.RightReadOnly, HALO_TILT);
    anchor.computeWorldMatrix(true);
    anchor.setParent(ringBone);
    ringAnchor = anchor;
    ringRest.copyFrom(anchor.rotationQuaternion!);
    ring = cloudRing(scene, def.ring.radius);
    ring.parent = anchor;
    const material = new PBRMaterial("mount-ring", scene);
    material.albedoColor = Color3.FromHexString(def.ring.color).toLinearSpace();
    material.metallic = 0;
    material.roughness = 1;
    material.emissiveColor = material.albedoColor.scale(0.25);
    ring.material = material;
    meshes.push(ring);
    own.push(() => {
      material.dispose();
      anchor.dispose();
    });
  }
  for (const mesh of meshes) mesh.isPickable = false;

  // Each donkey at its own moment.
  let time = Math.random() * 60;
  let stride = 0, speed = 0, moves = 0, turn = 0, down = 0;
  let lit = true, alight = 1, told = false;
  const last = new Vector3();
  let known = false;
  const now = new Vector3();
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    if (!(dt > 0)) return;
    if (!parent.isEnabled()) {
      known = false;
      return;
    }
    time += dt;
    parent.computeWorldMatrix(true);
    now.copyFrom(parent.getAbsolutePosition());
    if (!known) last.copyFrom(now);
    known = true;
    const dx = (now.x - last.x) / dt, dz = (now.z - last.z) / dt;
    last.copyFrom(now);
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    let pace = Math.hypot(dx, dz);
    if (pace > CARRIED || !lit) pace = 0;
    // Where it goes, from where the character looks: ahead or backwards, its body turned that way as far as it can.
    const facing = parent.absoluteRotationQuaternion.toEulerAngles().y;
    let way = pace > 0.2 ? Math.atan2(dx, dz) - facing : 0;
    way = Math.atan2(Math.sin(way), Math.cos(way));
    const backwards = Math.abs(way) > Math.PI * 0.6;
    if (backwards) way -= Math.sign(way) * Math.PI;
    turn += (Math.max(-TURN, Math.min(TURN, way)) - turn) * ease(8);
    speed += ((backwards ? -pace : pace) - speed) * ease(12);
    moves += ((pace > 0.2 ? 1 : 0) - moves) * ease(10);
    down += ((lit ? 0 : 1) - down) * ease(4);
    stride = (stride + strideRate(speed) * dt) % 1;
    const gallop = backwards ? 0 : gallopShare(speed);

    aim += ((lit ? Math.min(1, power * 1.6) : 0) - aim) * ease(7);
    const pose = mountPose(stride, moves, gallop);
    const still = (1 - moves) * (1 - down);
    // At rest: it breathes, looks around a little, flicks an ear, sweeps its tail.
    const breath = Math.sin(time * 1.7);
    const look = (1 - aim) * still * 0.22 * Math.sin(time * 0.43) * Math.max(0, Math.sin(time * 0.19));
    const flick = (offset: number) => Math.max(0, Math.sin(time * 0.9 + offset) - 0.93) * 9 * Math.sin(time * 26) * (1 - down);
    ground.rotation.y = turn;
    const body = joints.get("body");
    const lift = pose.lift + still * 0.006 * breath - LIES * down;
    if (body) body.position.y = home.get("body")!.position.y + lift;
    bend("body", pose.pitch);
    for (const leg of LEGS) {
      const { thigh, shin, hoof } = pose.legs[leg];
      // Lying, the legs are folded under it.
      const front = leg.startsWith("front");
      bend(`${leg}_1`, thigh - pose.pitch - down * (front ? 1.25 : 1.15));
      bend(`${leg}_2`, shin + down * (front ? 2.5 : 2.35));
      bend(`${leg}_3`, hoof + down * 0.3);
    }
    bend("neck", pose.neck + still * 0.03 * breath + down * 0.75, look);
    bend("head", -pose.neck * 0.6 + still * 0.04 * Math.sin(time * 1.1) + down * 0.2 + AIM * aim, look);
    // The ears go back at a gallop, and with each bound.
    const back = -gallop * moves * (0.4 + 0.18 * Math.sin(stride * Math.PI * 2)) - down * 0.9;
    bend("ear_l", back + flick(0), 0, -down * 0.4);
    bend("ear_r", back + flick(2.4), 0, down * 0.4);
    bend("ear_l_tip", back * 0.5);
    bend("ear_r_tip", back * 0.5);
    for (let i = 1; i <= 4; i++) {
      const wave = still * 0.12 * Math.sin(time * 1.6 - i * 0.7) + moves * (0.1 + 0.05 * gallop) * Math.sin(stride * Math.PI * 2 - i * 0.8);
      // It streams behind at a gallop.
      bend(`tail_${i}`, moves * gallop * (i === 1 ? 0.12 : 0.2) + moves * gallop * 0.1 * Math.sin(stride * Math.PI * 2 - i), wave);
    }

    // The rider goes with its back, softened.
    seat.position.copyFrom(place);
    seat.position.y += lift * unit;
    seat.rotation.x = pose.pitch * 0.5 + down * 0.12;

    alight = stepLit(alight, lit, dt);
    if (hornMaterial) {
      const pulse = power * (0.9 + 0.1 * Math.sin(time * 31));
      hornLight.scaleToRef((0.06 + 0.9 * pulse) * alight, hornMaterial.emissiveColor);
      const open = Math.min(1, power * 1.3) * alight;
      for (const pupil of pupils) {
        pupil.setEnabled(open > 0.05);
        pupil.scaling.setAll(Math.max(0.01, open));
      }
      for (const { glow, from } of glows) glow.strength(from + (1 - from) * pulse);
    }
    if (ring) {
      ring.rotation.y = -time * 0.35;
      ring.scaling.setAll(Math.max(0.01, alight) * (1 + 0.025 * Math.sin(time * 1.4)));
      // A cloud: it floats behind the moves, and never quite still.
      Quaternion.RotationAxisToRef(Vector3.RightReadOnly, -0.3 * Math.max(-1, Math.min(1, speed / 5.5)) + 0.05 * Math.sin(time * 1.1), ringLean);
      ringRest.multiplyToRef(ringLean, ringAnchor!.rotationQuaternion!);
      ring.setEnabled(alight > 0.02);
    }
  });

  return {
    meshes,
    horn,
    shadowCasters: [],
    setNight: (night) => glows.forEach(({ glow }) => glow.setNight(night)),
    setLit: (value) => {
      lit = value;
      // Made dead: it lies at once.
      if (!told && !value) {
        down = 1;
        alight = 0;
      }
      told = true;
      for (const { glow } of glows) glow.setLit(value);
    },
    lights: () => {},
    dispose: () => {
      observer.remove();
      for (const free of own) free();
      // (The rider is freed by its owner.)
      if (root.parent === aside) root.parent = parent;
      seat.dispose();
      ground.dispose(false, false);
      for (const skeleton of instance.skeletons) skeleton.dispose();
    },
  };
}

// A unicorn's horn up its own Y: a cone with one groove winding up it, the groove a deeper gold.
function spiralHorn(scene: Scene, length: number, radius: number): Mesh {
  const [sides, rows, turns] = [14, 34, 5];
  const positions: number[] = [], colors: number[] = [], indices: number[] = [], normals: number[] = [];
  const ridge = Color3.FromHexString("#fff1cf").toLinearSpace(), groove = Color3.FromHexString("#d99a2e").toLinearSpace();
  for (let row = 0; row <= rows; row++) {
    const up = row / rows;
    for (let side = 0; side <= sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const high = Math.pow(Math.abs(Math.sin((angle - up * turns * Math.PI * 2) / 2)), 0.6);
      const r = radius * Math.pow(1 - up, 0.85) * (0.74 + 0.26 * high);
      positions.push(Math.cos(angle) * r, up * length, Math.sin(angle) * r);
      const color = Color3.Lerp(groove, ridge, high);
      colors.push(color.r, color.g, color.b, 1);
      if (row < rows && side < sides) {
        const at = row * (sides + 1) + side;
        const above = at + sides + 1;
        indices.push(at, at + 1, above, at + 1, above + 1, above);
      }
    }
  }
  VertexData.ComputeNormals(positions, indices, normals);
  // Its faces outwards (tested on a point of its foot).
  if (normals[0] * positions[0] + normals[2] * positions[2] < 0) {
    for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    VertexData.ComputeNormals(positions, indices, normals);
  }
  const data = new VertexData();
  Object.assign(data, { positions, colors, indices, normals });
  const mesh = new Mesh("mount-horn", scene);
  data.applyToMesh(mesh);
  return mesh;
}

// Puffs of cloud in a circle, one into the next, not beads.
function cloudRing(scene: Scene, radius: number): Mesh {
  const count = 13;
  const parts = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    const puff = CreateSphere("mount-ring", { diameter: radius * (0.72 + 0.2 * Math.sin(i * 2.3)), segments: 5 }, scene);
    puff.position.set(Math.cos(angle) * radius, radius * 0.14 * Math.sin(i * 1.9), Math.sin(angle) * radius);
    puff.scaling.y = 0.8;
    return puff;
  });
  return merged(parts, "mount-ring");
}

function merged(parts: Mesh[], name: string): Mesh {
  const mesh = Mesh.MergeMeshes(parts, true, true)!;
  mesh.name = name;
  return mesh;
}
