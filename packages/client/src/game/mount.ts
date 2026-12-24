import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { LEGS, gallopShare, mountPose, strideRate } from "./mountGait";
import { MOUNT_FILES } from "./spinningPropFiles";
import { mountItemGlow, stepLit, type WornFire } from "./wornFlames";

// A character that rides (decided on 2026-12-24 for the Dawn Priest, an old hermit side-saddle on a donkey made of the
// night sky). Only its looks: it goes as fast, and is hit as easily, as on foot. The rider and its mount are two
// models: the rider's clips play above the waist only (see "rides" in modelMotion.ts), the mount is moved here in code, from how
// fast the character really goes over the ground. The rider's root hangs from a seat that follows the mount's back.
export interface MountDef {
  file: string;
  // Where the rider's own ground is, from the mount's (meters of the model): up, and ahead, and to its right.
  seat: [number, number, number];
  // Something floating between its ears (from its head's joint), turning: a little sun.
  sun?: { at: [number, number, number]; radius: number; color: string };
  // A halo of cloud behind the rider's head, turning: its middle from the bone (the rider at rest: to its left, up,
  // ahead), its radius.
  ring?: { bone: string; at: [number, number, number]; radius: number; color: string };
}

// By full model (key of CUSTOM_MODELS).
export const MOUNTS: Record<string, MountDef> = {
  Nuee_Pretre: {
    file: MOUNT_FILES.Nuee_Pretre,
    seat: [-0.08, 0.47, 0.13],
    sun: { at: [0, 0.4, 0.13], radius: 0.085, color: "#ffc63d" },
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

export interface Mounted extends WornFire {
  meshes: AbstractMesh[];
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
  root.parent = seat;
  const place = new Vector3(...def.seat).scaleInPlace(unit);
  seat.position.copyFrom(place);
  for (const node of [seat, root, ...root.getDescendants(false)]) (node as TransformNode).computeWorldMatrix?.(true);

  const own: (() => void)[] = [];
  let sun: TransformNode | undefined;
  let glow: WornFire | undefined;
  let sunMaterial: StandardMaterial | undefined;
  const sunColor = Color3.FromHexString(def.sun?.color ?? "#ffffff");
  const head = joints.get("head");
  if (def.sun && head) {
    sun = new TransformNode("mount-sun", scene);
    sun.parent = head;
    sun.position.set(...def.sun.at);
    const ball = littleSun(scene, def.sun.radius);
    ball.parent = sun;
    sunMaterial = new StandardMaterial("mount-sun", scene);
    sunMaterial.disableLighting = true;
    sunMaterial.emissiveColor = sunColor;
    ball.material = sunMaterial;
    glow = mountItemGlow(scene, { at: [0, 0, 0], radius: def.sun.radius, size: def.sun.radius * 7, depth: def.sun.radius * 1.2, color: sunColor }, sun);
    own.push(() => {
      glow!.dispose();
      sunMaterial!.dispose();
      sun!.dispose();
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

    const pose = mountPose(stride, moves, gallop);
    const still = (1 - moves) * (1 - down);
    // At rest: it breathes, looks around a little, flicks an ear, sweeps its tail.
    const breath = Math.sin(time * 1.7);
    const look = still * 0.22 * Math.sin(time * 0.43) * Math.max(0, Math.sin(time * 0.19));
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
    bend("head", -pose.neck * 0.6 + still * 0.04 * Math.sin(time * 1.1) + down * 0.2, look);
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
    if (sun) {
      sun.position.y = def.sun!.at[1] + 0.025 * Math.sin(time * 2.1) - 0.25 * (1 - alight);
      sun.rotation.y = time * 1.3;
      sun.setEnabled(alight > 0.02);
      sun.scaling.setAll(Math.max(0.02, alight));
      sunMaterial!.emissiveColor = sunColor.scale(0.4 + 0.6 * alight);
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
    shadowCasters: [],
    setNight: (night) => glow?.setNight(night),
    setLit: (value) => {
      lit = value;
      // Made dead: it lies at once.
      if (!told && !value) {
        down = 1;
        alight = 0;
      }
      told = true;
      glow?.setLit(value);
    },
    lights: (out) => glow?.lights(out),
    dispose: () => {
      observer.remove();
      for (const free of own) free();
      // (The rider is freed by its owner.)
      if (root.parent === seat) root.parent = parent;
      seat.dispose();
      ground.dispose(false, false);
      for (const skeleton of instance.skeletons) skeleton.dispose();
    },
  };
}

// A ball with rays all around, in one mesh.
function littleSun(scene: Scene, radius: number): Mesh {
  const parts: Mesh[] = [CreateSphere("mount-sun", { diameter: radius * 2, segments: 8 }, scene)];
  const ways: Vector3[] = [new Vector3(0, 1, 0), new Vector3(0, -1, 0)];
  for (let i = 0; i < 6; i++) ways.push(new Vector3(Math.cos((i * Math.PI) / 3), 0, Math.sin((i * Math.PI) / 3)));
  for (let i = 0; i < 6; i++) ways.push(new Vector3(Math.cos(((i + 0.5) * Math.PI) / 3), i % 2 ? 0.9 : -0.9, Math.sin(((i + 0.5) * Math.PI) / 3)).normalize());
  for (const way of ways) {
    const ray = CreateCylinder("mount-sun", { height: radius * 0.75, diameterTop: 0, diameterBottom: radius * 0.62, tessellation: 6 }, scene);
    ray.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, way, new Quaternion());
    ray.position = way.scale(radius * 1.25);
    parts.push(ray);
  }
  return merged(parts, "mount-sun");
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
