import { Engine } from "@babylonjs/core/Engines/engine";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Ray } from "@babylonjs/core/Culling/ray";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { getClass } from "@arena/shared";
import { refreshWorld } from "./game/bones";
import { CAST_LOOP, CharacterAnimator, playedAnimations, relaxedAnimations } from "./game/CharacterAnimator";
import { GAME_CAMERA } from "./game/CameraController";
import { CLASS_ANIMATIONS, CharacterAssets, INSTRUMENT_ANIMATIONS, type CharacterInstance } from "./game/characterAssets";
import { gameCharacter } from "./game/gameAppearances";
import { GAME_LIGHTING, applyLighting } from "./game/gameLighting";
import { MODEL_SHOTS, SHOT_CLIP, createShots, type ShotGesture } from "./game/shotGesture";
import { shootsBolts } from "./game/spellFx";
import { TUNING } from "./game/tuning";

// Development page driven by scripts/check-character.mjs: poses a character of the game in every clip its class plays,
// measures how deep its weapons and its forearms go into its body, and draws the contact sheets. See
// recette-personnages.md, § 7 and 8.

// Characters are shown larger than their model (see CHARACTER_SCALE in characterAssets.ts): depths are given at the
// model's scale, as the measures of the recipe.
const SCALE = 1.2;
const SAMPLES = 10;
// As in PlayerVisual: no light (and the mount lies down) once dead.
const DEATH = "Death01";
const WEAPON_POINTS = 220;
const ARM_POINTS = 90;

// at: the deepest point (world).
type Hit = { depth: number; where: string; at: Vector3 };
type Finding = Hit & { what: string };
interface PoseReport {
  clip: string;
  uses: string[];
  // Seldom on screen: slowed walks, roll, hits taken, stun, death.
  rare: boolean;
  strains: string[];
  findings: { what: string; where: string; depth: number }[];
}

const canvas = document.getElementById("scene") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0.72, 0.62, 0.45, 1);
applyLighting(new HemisphericLight("sky", Vector3.Up(), scene), new DirectionalLight("sun", Vector3.Down(), scene), GAME_LIGHTING);
const camera = new FreeCamera("camera", new Vector3(0, 1, 8), scene);
camera.minZ = 0.05;

// ---- The shape of the character, as posed.

// Skinned meshes of the body (and of its mount), with the bone that moves each vertex the most.
interface Skin {
  mesh: Mesh;
  bone: string[];
  indices: ArrayLike<number>;
  mount: boolean;
}

function skins(instance: CharacterInstance, held: Set<AbstractMesh>): Skin[] {
  const own = new Set(instance.bones.values());
  return instance.meshes.flatMap((mesh) => {
    const skeleton = mesh.skeleton;
    const joints = mesh.getVerticesData("matricesIndices");
    const weights = mesh.getVerticesData("matricesWeights");
    const indices = mesh.getIndices();
    if (held.has(mesh) || !skeleton || !joints || !weights || !indices) return [];
    const bone: string[] = [];
    for (let i = 0; i < joints.length; i += 4) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (weights[i + k] > weights[i + best]) best = k;
      bone.push(skeleton.bones[joints[i + best]]?.name ?? "");
    }
    return [{ mesh: mesh as Mesh, bone, indices, mount: !skeleton.bones.some((b) => own.has(b.getTransformNode()!)) }];
  });
}

const side = (bone: string) => (/_l$/i.test(bone) ? "l" : /_r$/i.test(bone) ? "r" : "");
const isForearm = (bone: string) => /^(lowerarm|hand|thumb|index|middle|ring|pinky)/i.test(bone);
const isArm = (bone: string) => /^(clavicle|upperarm)/i.test(bone) || isForearm(bone);

function region(bone: string, mount: boolean): string {
  if (mount) return "sa monture";
  if (isArm(bone)) return "l'autre bras";
  if (/head|neck/i.test(bone)) return "la tête ou le cou";
  if (/thigh|calf|foot|ball/i.test(bone)) return "les jambes ou le bas du vêtement";
  if (/pelvis|spine/i.test(bone)) return "le buste";
  return "les cheveux ou la barbe";
}

interface Solid {
  // Corners of its triangles, nine numbers each.
  triangles: Float64Array;
  // Its vertices and what each belongs to.
  points: Float64Array;
  names: string[];
  min: number[];
  max: number[];
  // Its triangles by small cubes of space.
  cells: Cell[];
}

interface Cell {
  // Where each of its triangles starts in the list above.
  triangles: number[];
  center: Vector3;
  radius: number;
  // Sum of its triangles' areas, each along its normal.
  area: Vector3;
}
const CELL = 0.12;
// Beyond this many times its radius, a cell counts as one small flat piece.
const FAR = 3;

function cellsOf(t: Float64Array): Cell[] {
  const cells = new Map<string, Cell>();
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < t.length; i += 9) {
    const key = [0, 1, 2].map((k) => Math.floor((t[i + k] + t[i + 3 + k] + t[i + 6 + k]) / 3 / CELL)).join();
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { triangles: [], center: new Vector3(), radius: 0, area: new Vector3() }));
    cell.triangles.push(i);
    a.set(t[i], t[i + 1], t[i + 2]);
    b.set(t[i + 3], t[i + 4], t[i + 5]);
    c.set(t[i + 6], t[i + 7], t[i + 8]);
    cell.center.addInPlace(a).addInPlace(b).addInPlace(c);
    cell.area.addInPlace(Vector3.Cross(b.subtract(a), c.subtract(a)).scaleInPlace(0.5));
  }
  for (const cell of cells.values()) {
    cell.center.scaleInPlace(1 / (3 * cell.triangles.length));
    for (const i of cell.triangles)
      for (let k = 0; k < 9; k += 3) cell.radius = Math.max(cell.radius, Math.hypot(t[i + k] - cell.center.x, t[i + k + 1] - cell.center.y, t[i + k + 2] - cell.center.z));
  }
  return [...cells.values()];
}

function solidOf(points: number[], names: string[], triangles: number[]): Solid {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < triangles.length; i++) {
    min[i % 3] = Math.min(min[i % 3], triangles[i]);
    max[i % 3] = Math.max(max[i % 3], triangles[i]);
  }
  const packed = Float64Array.from(triangles);
  return { points: Float64Array.from(points), names, triangles: packed, min, max, cells: cellsOf(packed) };
}

// The world places of a mesh's vertices, bones applied.
function posed(mesh: Mesh): Float64Array {
  const local = mesh.getPositionData(!!mesh.skeleton, false)!;
  const m = mesh.computeWorldMatrix(true).m;
  const out = new Float64Array(local.length);
  for (let i = 0; i < local.length; i += 3) {
    const [x, y, z] = [local[i], local[i + 1], local[i + 2]];
    for (let r = 0; r < 3; r++) out[i + r] = x * m[r] + y * m[4 + r] + z * m[8 + r] + m[12 + r];
  }
  return out;
}

function bodySolid(body: { skin: Skin; at: Float64Array }[], keep: (bone: string, mount: boolean) => boolean): Solid {
  const points: number[] = [];
  const names: string[] = [];
  const triangles: number[] = [];
  for (const { skin, at } of body) {
    const kept = skin.bone.map((bone) => keep(bone, skin.mount));
    kept.forEach((yes, v) => {
      if (!yes) return;
      points.push(at[v * 3], at[v * 3 + 1], at[v * 3 + 2]);
      names.push(region(skin.bone[v], skin.mount));
    });
    for (let i = 0; i < skin.indices.length; i += 3) {
      const corners = [skin.indices[i], skin.indices[i + 1], skin.indices[i + 2]];
      if (!corners.every((v) => kept[v])) continue;
      for (const v of corners) triangles.push(at[v * 3], at[v * 3 + 1], at[v * 3 + 2]);
    }
  }
  return solidOf(points, names, triangles);
}

// Is this point inside? The winding number: right even where the surface has holes (an arm taken away).
function inside(solid: Solid, x: number, y: number, z: number): boolean {
  const { triangles: t, min, max } = solid;
  if (x < min[0] || y < min[1] || z < min[2] || x > max[0] || y > max[1] || z > max[2]) return false;
  let sum = 0;
  for (const { triangles, center, radius, area } of solid.cells) {
    const [dx, dy, dz] = [center.x - x, center.y - y, center.z - z];
    const d2 = dx * dx + dy * dy + dz * dz;
    // Half its solid angle, as the exact sum below.
    if (d2 > (FAR * radius) ** 2) sum += (area.x * dx + area.y * dy + area.z * dz) / (2 * d2 * Math.sqrt(d2));
    else for (const i of triangles) sum += halfAngle(t, i, x, y, z);
  }
  return Math.abs(sum) > Math.PI;
}

// Half the solid angle of a triangle seen from a point.
function halfAngle(t: Float64Array, i: number, x: number, y: number, z: number): number {
    const ax = t[i] - x, ay = t[i + 1] - y, az = t[i + 2] - z;
    const bx = t[i + 3] - x, by = t[i + 4] - y, bz = t[i + 5] - z;
    const cx = t[i + 6] - x, cy = t[i + 7] - y, cz = t[i + 8] - z;
    const a = Math.sqrt(ax * ax + ay * ay + az * az);
    const b = Math.sqrt(bx * bx + by * by + bz * bz);
    const c = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const volume = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    const scale = a * b * c + (ax * bx + ay * by + az * bz) * c + (bx * cx + by * cy + bz * cz) * a + (cx * ax + cy * ay + cz * az) * b;
    return Math.atan2(volume, scale);
}

// Distance from a point to a triangle (nine numbers from t[i]), the point taken as the origin.
const [ca, cb, cc] = [new Vector3(), new Vector3(), new Vector3()];
const nearest = new Vector3();
function triangleDistance(t: Float64Array, i: number, p: Vector3): number {
  ca.set(t[i], t[i + 1], t[i + 2]);
  cb.set(t[i + 3], t[i + 4], t[i + 5]);
  cc.set(t[i + 6], t[i + 7], t[i + 8]);
  return Vector3.ProjectOnTriangleToRef(p, ca, cb, cc, nearest);
}

// How deep these points go into it (to its surface), and where the deepest is.
function deepest(solid: Solid, points: ArrayLike<number>): Hit | null {
  let worst: Hit | null = null;
  const p = new Vector3();
  for (let i = 0; i < points.length; i += 3) {
    p.set(points[i], points[i + 1], points[i + 2]);
    if (!inside(solid, p.x, p.y, p.z)) continue;
    let near = Infinity;
    const byDistance = solid.cells.map((cell) => ({ cell, from: Vector3.Distance(cell.center, p) - cell.radius })).sort((a, b) => a.from - b.from);
    for (const { cell, from } of byDistance) {
      if (from >= near) break;
      for (const t of cell.triangles) near = Math.min(near, triangleDistance(solid.triangles, t, p));
    }
    const depth = (near / SCALE) * 100;
    if (worst && depth <= worst.depth) continue;
    let name = "";
    let close = Infinity;
    for (let v = 0; v < solid.names.length; v++) {
      const d = (solid.points[v * 3] - p.x) ** 2 + (solid.points[v * 3 + 1] - p.y) ** 2 + (solid.points[v * 3 + 2] - p.z) ** 2;
      if (d < close) {
        close = d;
        name = solid.names[v];
      }
    }
    worst = { depth, where: name, at: p.clone() };
  }
  return worst;
}

// ---- Its weapons.

interface Weapon {
  key: string;
  label: string;
  node: TransformNode;
  meshes: Mesh[];
  // The arm that holds it: not a body it may go into.
  hand: "l" | "r";
  // Points spread over its surface, each on a triangle of one of its meshes (a haft has few vertices along it).
  samples: { mesh: Mesh; at: Vector3 }[];
}

function weaponsOf(instance: CharacterInstance): Weapon[] {
  return (instance.attachments ?? []).flatMap(({ key, node }) => {
    const hand = /@right$/.test(key) ? "r" : /@left$/.test(key) ? "l" : null;
    if (!hand) return [];
    const meshes = node.getChildMeshes(false).filter((m) => m.isEnabled() && m.isVisible && m.getTotalVertices() > 0) as Mesh[];
    const triangles: { mesh: Mesh; corners: Vector3[]; area: number }[] = [];
    for (const mesh of meshes) {
      const at = mesh.getVerticesData("position")!;
      const indices = mesh.getIndices() ?? [];
      const world = mesh.computeWorldMatrix(true);
      for (let i = 0; i < indices.length; i += 3) {
        const corners = [0, 1, 2].map((k) => Vector3.FromArray(at, indices[i + k] * 3));
        const [a, b, c] = corners.map((p) => Vector3.TransformCoordinates(p, world));
        triangles.push({ mesh, corners, area: Vector3.Cross(b.subtract(a), c.subtract(a)).length() / 2 });
      }
    }
    const total = triangles.reduce((sum, t) => sum + t.area, 0);
    const samples: Weapon["samples"] = [];
    let passed = 0;
    for (const { mesh, corners, area } of triangles) {
      passed += area;
      // Evenly along the surface, and always the same ones: two runs give the same report.
      while (samples.length < (passed / total) * WEAPON_POINTS) {
        const u = (samples.length * 0.618034) % 1;
        const v = (samples.length * 0.754878) % 1;
        const [s, t] = u + v > 1 ? [1 - u, 1 - v] : [u, v];
        samples.push({ mesh, at: corners[0].add(corners[1].subtract(corners[0]).scale(s)).add(corners[2].subtract(corners[0]).scale(t)) });
      }
    }
    return [{ key, label: key.replace(/@.*$/, "").split("/").pop()!.replaceAll("_", " "), node, meshes, hand, samples }];
  });
}

function weaponSolid(weapon: Weapon): Solid {
  const points: number[] = [];
  const triangles: number[] = [];
  for (const mesh of weapon.meshes) {
    const at = posed(mesh);
    points.push(...at);
    for (const v of mesh.getIndices() ?? []) triangles.push(at[v * 3], at[v * 3 + 1], at[v * 3 + 2]);
  }
  return solidOf(points, new Array<string>(points.length / 3).fill(weapon.label), triangles);
}

// ---- What is measured on one pose.

function measure(body: Skin[], weapons: Weapon[]): Finding[] {
  const now = body.map((skin) => {
    skin.mesh.skeleton!.prepare(true);
    return { skin, at: posed(skin.mesh) };
  });
  const findings: Finding[] = [];
  const add = (what: string, hit: Hit | null) => {
    if (hit) findings.push({ what, ...hit });
  };
  const torso = bodySolid(now, (bone, mount) => mount || !isArm(bone));
  for (const hand of ["l", "r"] as const) {
    const points: number[] = [];
    for (const { skin, at } of now) {
      const own = skin.mount ? [] : skin.bone.flatMap((bone, v) => (isForearm(bone) && side(bone) === hand ? [v] : []));
      const step = Math.max(1, Math.floor(own.length / ARM_POINTS));
      for (let i = 0; i < own.length; i += step) points.push(at[own[i] * 3], at[own[i] * 3 + 1], at[own[i] * 3 + 2]);
    }
    add(hand === "l" ? "Avant-bras gauche" : "Avant-bras droit", deepest(torso, points));
  }
  // Those hidden in the game are left out (playing the lute).
  const shown = weapons.filter((weapon) => weapon.node.isEnabled());
  const solids = shown.map(weaponSolid);
  shown.forEach((weapon, w) => {
    const stowed = weapon.node.metadata?.stowed === true;
    const points = weapon.samples.flatMap(({ mesh, at }) => Vector3.TransformCoordinates(at, mesh.computeWorldMatrix(true)).asArray());
    // On the back, it may meet both arms.
    const around = bodySolid(now, (bone, mount) => mount || stowed || !isArm(bone) || side(bone) !== weapon.hand);
    add(`${weapon.label}${stowed ? " (rangé)" : ""}`, deepest(around, points));
    // Each pair once, the second one's points in the first.
    for (let other = 0; other < w; other++) add(weapon.label, deepest(solids[other], points));
  });
  return findings;
}

// ---- Limbs bent the wrong way, weapons badly held.

// From where it shows (degrees; the clips themselves twist an arm by up to 125 without harm, 2026-12-24), and how far
// the nearest fingertip may be from what it holds (cm).
const LIMITS = { elbow: 32, knee: 30, bend: 100, twist: 140, grip: 6 };

interface Strain {
  what: string;
  // How far past its limit (1: just at it), to keep the worst.
  excess: number;
  at: Vector3;
}

type Rest = Map<string, Quaternion>;
const JOINTS = ["l", "r"].flatMap((s) => [`lowerarm_${s}`, `hand_${s}`]);

function restOf(instance: CharacterInstance): Rest {
  return new Map(JOINTS.flatMap((name) => {
    const bone = instance.bones.get(name);
    return bone ? [[name, (bone.rotationQuaternion ?? Quaternion.FromEulerVector(bone.rotation)).clone()] as const] : [];
  }));
}

function strains(instance: CharacterInstance, body: Skin[], weapons: Weapon[], rest: Rest): Strain[] {
  const out: Strain[] = [];
  const place = (name: string) => {
    const bone = instance.bones.get(name);
    return bone ? refreshWorld(bone).getTranslation() : null;
  };
  // Angle inside a joint: 180 straight, 0 folded flat.
  const folded = (names: string[], limit: number, what: string) => {
    const [a, b, c] = names.map(place);
    if (!a || !b || !c) return;
    const angle = (Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(a.subtract(b).normalize(), c.subtract(b).normalize())))) * 180) / Math.PI;
    if (angle < limit) out.push({ what: `${what} replié à ${Math.round(angle)}°`, excess: limit / Math.max(angle, 1), at: b });
  };
  for (const s of ["l", "r"] as const) {
    const name = s === "l" ? "gauche" : "droit";
    folded([`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`], LIMITS.elbow, `Coude ${name}`);
    folded([`thigh_${s}`, `calf_${s}`, `foot_${s}`], LIMITS.knee, `Genou ${name}`);
    for (const [joint, next, label] of [
      [`lowerarm_${s}`, `hand_${s}`, "Avant-bras"],
      [`hand_${s}`, `middle_01_${s}`, "Poignet"],
    ]) {
      const bone = instance.bones.get(joint);
      const child = instance.bones.get(next);
      const still = rest.get(joint);
      if (!bone || !child || !still) continue;
      // Its turn from the pose of the model, split in two: about its own length (twist), and the rest (bend).
      const turn = Quaternion.Inverse(still).multiply(bone.rotationQuaternion ?? Quaternion.FromEulerVector(bone.rotation));
      const along = child.position.clone().normalize();
      const around = 2 * Math.atan2(turn.x * along.x + turn.y * along.y + turn.z * along.z, turn.w);
      const twist = Math.abs((Math.atan2(Math.sin(around), Math.cos(around)) * 180) / Math.PI);
      const bend = (Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(along, along.applyRotationQuaternion(turn))))) * 180) / Math.PI;
      const at = place(joint)!;
      if (twist > LIMITS.twist) out.push({ what: `${label} ${name} vrillé de ${Math.round(twist)}°`, excess: twist / LIMITS.twist, at });
      // An elbow bends far: see folded.
      if (label === "Poignet" && bend > LIMITS.bend) out.push({ what: `${label} ${name} plié de ${Math.round(bend)}°`, excess: bend / LIMITS.bend, at });
    }
  }
  for (const weapon of weapons) {
    if (!weapon.node.isEnabled() || weapon.node.metadata?.stowed === true) continue;
    const [elbow, wrist] = [place(`lowerarm_${weapon.hand}`), place(`hand_${weapon.hand}`)];
    if (!elbow || !wrist) continue;
    const way = wrist.subtract(elbow);
    const ray = new Ray(elbow, way.normalizeToNew(), way.length() * 0.95);
    if (weapon.meshes.some((mesh) => ray.intersectsMesh(mesh).hit)) out.push({ what: `${weapon.label} (main ${weapon.hand === "l" ? "gauche" : "droite"}) : traversé par le bras qui le tient`, excess: 2, at: wrist });
    // A shield is strapped to the arm: its hand may be open.
    if (SHIELD.test(weapon.key)) continue;
    // The fingertip nearest to it.
    const solid = weaponSolid(weapon);
    let near = Infinity;
    for (const skin of body) {
      if (skin.mount || !skin.bone.some((bone) => FINGERTIP.test(bone))) continue;
      const at = posed(skin.mesh);
      skin.bone.forEach((bone, v) => {
        if (!FINGERTIP.test(bone) || side(bone) !== weapon.hand) return;
        const p = new Vector3(at[v * 3], at[v * 3 + 1], at[v * 3 + 2]);
        for (const cell of solid.cells) {
          if (Vector3.Distance(cell.center, p) - cell.radius >= near) continue;
          for (const t of cell.triangles) near = Math.min(near, triangleDistance(solid.triangles, t, p));
        }
      });
    }
    const gap = (near / SCALE) * 100;
    if (Number.isFinite(gap) && gap > LIMITS.grip) out.push({ what: `${weapon.label} (main ${weapon.hand === "l" ? "gauche" : "droite"}) : doigts à ${gap.toFixed(0)} cm, main ouverte`, excess: gap / LIMITS.grip, at: wrist });
  }
  return out;
}
const SHIELD = /Bouclier|Shield/i;
const FINGERTIP = /^(index|middle|ring|pinky)_03/i;

// ---- The pictures.

const THUMB = { width: 300, height: 240 };
type Shot = { from: Vector3; target: Vector3; fov: number };
// A direction seen from: turn around the character (0: its face), height of the look (degrees above the horizon).
function shot(target: Vector3, turn: number, above: number, distance: number, fov = 0.5): Shot {
  const [t, a] = [(turn * Math.PI) / 180, (above * Math.PI) / 180];
  return { target, fov, from: target.add(new Vector3(Math.sin(t) * Math.cos(a), Math.sin(a), Math.cos(t) * Math.cos(a)).scale(distance)) };
}

function photograph(view: Shot): HTMLCanvasElement {
  camera.position.copyFrom(view.from);
  camera.upVector = Math.abs(view.from.x - view.target.x) + Math.abs(view.from.z - view.target.z) < 0.05 ? new Vector3(0, 0, -1) : Vector3.Up();
  camera.setTarget(view.target);
  camera.fov = view.fov;
  scene.render(true, true);
  const picture = document.createElement("canvas");
  picture.width = THUMB.width;
  picture.height = THUMB.height;
  picture.getContext("2d")!.drawImage(canvas, 0, 0, THUMB.width, THUMB.height);
  return picture;
}

interface Tile {
  pictures: HTMLCanvasElement[];
  title: string;
  lines: { text: string; color: string }[];
}
function sheet(tiles: Tile[], columns: number): string {
  const wide = Math.max(...tiles.map((t) => t.pictures.length));
  const [w, h] = [THUMB.width * wide + 8, THUMB.height + 58];
  const page = document.createElement("canvas");
  page.width = w * Math.min(columns, tiles.length);
  page.height = h * Math.ceil(tiles.length / columns);
  const ctx = page.getContext("2d")!;
  ctx.fillStyle = "#17191f";
  ctx.fillRect(0, 0, page.width, page.height);
  tiles.forEach((tile, i) => {
    const [x, y] = [(i % columns) * w, Math.floor(i / columns) * h];
    tile.pictures.forEach((picture, k) => ctx.drawImage(picture, x + 4 + k * THUMB.width, y + 4));
    ctx.font = "bold 15px sans-serif";
    ctx.fillStyle = "#fff";
    ctx.fillText(tile.title, x + 8, y + THUMB.height + 20, w - 16);
    ctx.font = "13px sans-serif";
    tile.lines.slice(0, 2).forEach(({ text, color }, k) => {
      ctx.fillStyle = color;
      ctx.fillText(text, x + 8, y + THUMB.height + 36 + k * 15, w - 16);
    });
  });
  return page.toDataURL("image/jpeg", 0.85);
}

// ---- The whole check.

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Which way the character goes in a gait's clip (m/s, to its right and forward): what it wears or rides follows.
function travel(clip: string): Vector3 {
  if (!/^(Jog|Walk|Sprint|Crouch)/.test(clip)) return Vector3.Zero();
  const speed = clip.startsWith("Walk") ? 1.5 : clip.startsWith("Sprint") ? 8.5 : 5;
  const forward = /Bwd/.test(clip) ? -1 : /^(Jog|Walk)_(Left|Right|L|R)_/.test(clip) ? 0 : 1;
  const right = /_(Left|L)_/.test(clip) ? -1 : /_(Right|R)_/.test(clip) ? 1 : 0;
  return new Vector3(right, 0, forward).normalize().scale(speed);
}

interface Options {
  // What is called a fault (cm).
  look: number;
  fix: number;
}

async function check(classId: string, camp: number, { look, fix }: Options) {
  const character = gameCharacter(classId, camp);
  const set = CLASS_ANIMATIONS[classId];
  if (!character || !set) throw new Error(`Aucun personnage « ${classId} », camp ${camp + 1}`);
  const parent = new TransformNode("checked", scene);
  const instance = (await new CharacterAssets(scene).create(classId, parent, undefined, character))!;
  const rest = restOf(instance);
  const weapons = weaponsOf(instance);
  const body = skins(instance, new Set(weapons.flatMap((w) => w.meshes)));
  const shots = shootsBolts(classId) ? createShots(scene, parent, instance.bones, instance.animations, instance.model, instance.throwsWith, instance.chestAside) : null;
  const shot3 = shots?.basic ?? null;

  let playing: AnimationGroup | null = null;
  let last = performance.now();
  let speed = Vector3.Zero();
  // The frame shown. It is set once armSpread and shotGesture have given back the animation's own rotations (their
  // observers, added before this one): set sooner, the arms would keep those of the frame before.
  let frame = 0;
  scene.onBeforeAnimationsObservable.add(() => playing?.goToFrame(frame));
  // One image of the game: time goes on for what moves by itself (hair, mount, arms spread).
  const step = (stowed: boolean, clip: string) => {
    const now = performance.now();
    parent.position.addInPlace(speed.scale(Math.min(0.1, (now - last) / 1000)));
    last = now;
    instance.setStowed(stowed);
    instance.setPlaying(INSTRUMENT_ANIMATIONS.has(clip), true);
    instance.setLit(clip !== DEATH);
    // Between the engine's own marks: its clock (arms spread, mount, capes) stands still otherwise.
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  };
  const pose = async (clip: string, stowed: boolean, settle = 350) => {
    playing?.stop();
    playing = instance.animations.get(clip) ?? null;
    if (!playing) return false;
    speed = travel(clip);
    playing.start(true, 1);
    frame = playing.from;
    playing.pause();
    const until = performance.now() + settle;
    while (performance.now() < until) {
      step(stowed, clip);
      await wait(16);
    }
    return true;
  };
  const middle = (height = 1.15) => parent.position.add(new Vector3(0, height, 0));
  // As in a match (from a little closer), then its face, at the height of its chest.
  const above = 90 - (GAME_CAMERA.beta * 180) / Math.PI;
  const views = (at: Vector3 | null, around = false) => {
    const shots = [shot(middle(), 25, above, 7.5), shot(middle(1.3), 0, 8, 7.5)];
    // Close to the fault, from the side of the body it is on.
    if (at) {
      shots.push(shot(at.add(parent.position), (Math.atan2(at.x, around ? at.z : Math.max(at.z, 0.05)) * 180) / Math.PI, 20, 2.6));
    }
    return shots;
  };

  // Its materials are ready only once it has been drawn.
  await pose(set.idle, false);
  await scene.whenReadyAsync();
  await pose(set.idle, false, 800);

  // At rest: all round, then each hand from two sides.
  const turnaround: Tile[] = [
    ["Face", 0, 5],
    ["Trois quarts", 45, 10],
    ["Côté droit", 90, 5],
    ["Dos", 180, 5],
    ["Côté gauche", -90, 5],
    ["De dessus", 0, 90],
    ["Caméra du jeu", 0, above],
  ].map(([title, turn, up]) => ({ title: title as string, lines: [], pictures: [photograph(shot(middle(1.3), turn as number, up as number, 6))] }));
  // At the size it has in a match, on the same picture as the others.
  turnaround.push({ title: "Taille réelle en jeu", lines: [], pictures: [photograph(shot(middle(1), 0, above, GAME_CAMERA.radius, GAME_CAMERA.fov * (THUMB.height / 900)))] });
  for (const clip of [set.idle, "Jog_Fwd_Loop"]) {
    await pose(clip, false);
    for (const hand of ["r", "l"] as const) {
      const at = (instance.bones.get(`middle_01_${hand}`) ?? instance.bones.get(`hand_${hand}`))!;
      const turn = hand === "r" ? 1 : -1;
      const place = Matrix.Identity().copyFrom(at.computeWorldMatrix(true)).getTranslation();
      turnaround.push({
        title: `Main ${hand === "r" ? "droite" : "gauche"}, ${clip === set.idle ? "repos" : "course"} : devant, derrière`,
        lines: [],
        pictures: [photograph(shot(place, 20 * turn, 20, 1.7)), photograph(shot(place, 150 * turn, 20, 1.7))],
      });
    }
  }

  const themes = playedAnimations(set, { classAbilities: getClass(classId)?.abilities, abilityName: (id) => id, tuning: TUNING[classId], shotClip: undefined, allTuning: TUNING });
  // The gestures of the spells: long weapons go on the back (see PlayerVisual). A tuned one may only play a part of its clip.
  const tuned = Object.values(TUNING[classId] ?? {}).flatMap((entry) => entry.clips);
  const spells = new Set([
    ...Object.entries(set.abilities).flatMap(([id, clip]) => (TUNING[classId]?.[id] ? [] : [clip])),
    ...Object.values(set.casts ?? {}),
    ...Object.values(set.castGestures ?? {}).map((gesture) => gesture.animation),
    ...tuned.map((clip) => clip.animation),
    "Roll",
    CAST_LOOP,
  ]);
  const relaxed = relaxedAnimations(set.idle);
  const reports: PoseReport[] = [];
  // Clips its class should play that it does not have.
  const missing: string[] = [];
  const tiles: Tile[] = [];
  const limbs: Tile[] = [];
  const color = (depth: number) => (depth >= fix ? "#ff7b72" : depth >= look ? "#ffd36a" : "#7ee787");
  const record = (clip: string, uses: string[], rare: boolean, worst: Map<string, Finding>, pictures: HTMLCanvasElement[]) => {
    const findings = [...worst.values()].sort((a, b) => b.depth - a.depth);
    reports.push({ clip, uses, rare, strains: [], findings: findings.map(({ what, where, depth }) => ({ what, where, depth })) });
    const seen = findings.filter((f) => f.depth >= look);
    const lines = seen.length ? seen.map((f) => ({ text: `${f.depth.toFixed(1)} cm : ${f.what} dans ${f.where}`, color: color(f.depth) })) : [{ text: "rien à signaler", color: color(0) }];
    tiles.push({ title: `${clip} · ${uses.join(", ")}`, lines, pictures });
  };
  type Strained = Map<string, Strain & { frame: number; pictures: HTMLCanvasElement[] }>;
  // Keeps the worst of each; shoot: its pictures, taken at once for a gesture that cannot be replayed.
  const strain = (kept: Strained, shoot: (at: Vector3) => HTMLCanvasElement[]) => {
    for (const found of strains(instance, body, weapons, rest)) {
      // The same one, whatever its figure.
      const key = found.what.replace(/[0-9]+/g, "");
      if (found.excess <= (kept.get(key)?.excess ?? 0)) continue;
      const at = found.at.subtract(parent.position);
      kept.set(key, { ...found, at, frame, pictures: shoot(at) });
    }
  };
  // Keeps the worst of each pair, and the picture of the worst of all.
  // live: taken at once (a gesture that cannot be replayed); otherwise shoot() once back on the worst frame.
  const collect = (live: boolean) => {
    const worst = new Map<string, Finding>();
    let top = -1;
    let place: Vector3 | null = null;
    let worstFrame = frame;
    let pictures: HTMLCanvasElement[] = [];
    return {
      worst,
      add(findings: Finding[]) {
        let deep = 0;
        let at: Vector3 | null = null;
        for (const f of findings) {
          if (f.depth > deep) {
            deep = f.depth;
            // From the character, which goes on.
            at = f.depth >= look ? f.at.subtract(parent.position) : null;
          }
          const key = `${f.what}|${f.where}`;
          if (f.depth > (worst.get(key)?.depth ?? 0)) worst.set(key, f);
        }
        if (deep <= top) return;
        top = deep;
        place = at;
        worstFrame = frame;
        if (live) pictures = views(at).map(photograph);
      },
      shoot(show: () => void) {
        frame = worstFrame;
        show();
        pictures = views(place).map(photograph);
      },
      pictures: () => pictures,
    };
  };

  for (const { clip, uses, theme } of themes.flatMap(({ theme, clips }) => clips.map((used) => ({ ...used, theme })))) {
    const rare = theme === "Réactions" || theme === "États" || clip.startsWith("Walk_") || clip === "Roll";
    const stowed = spells.has(clip) && !relaxed.has(clip) && !set.attacks.includes(clip);
    // Ranged classes throw by the hand, over the pose: measured below.
    if (shot3 && set.attacks.includes(clip) && !spells.has(clip)) continue;
    if (!(await pose(clip, stowed))) {
      missing.push(clip);
      continue;
    }
    const group = playing! as AnimationGroup;
    const parts = tuned.filter((part) => part.animation === clip);
    const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 30;
    const start = parts.length ? Math.min(...parts.map((p) => p.start ?? 0)) * fps : 0;
    const end = parts.length ? Math.max(...parts.map((p) => (p.end ?? Infinity) * fps)) : Infinity;
    const [from, to] = [group.from + start, Math.min(group.to, group.from + end)];
    const kept = collect(false);
    const strained: Strained = new Map();
    for (let i = 0; i < SAMPLES; i++) {
      frame = from + ((to - from) * i) / (SAMPLES - 1);
      step(stowed, clip);
      kept.add(measure(body, weapons));
      strain(strained, () => []);
      await wait(0);
    }
    kept.shoot(() => step(stowed, clip));
    record(clip, uses, rare, kept.worst, kept.pictures());
    reports[reports.length - 1].strains = [...strained.values()].map((strain) => strain.what);
    for (const strain of strained.values()) {
      // From behind too: what is bent may be hidden from the front.
      frame = strain.frame;
      step(stowed, clip);
      limbs.push({ title: `${clip} · ${uses.join(", ")}`, lines: [{ text: strain.what, color: "#ffd36a" }], pictures: views(strain.at, true).map(photograph) });
    }
  }
  if (shot3) {
    const own = MODEL_SHOTS[instance.model];
    const gestures = [{ name: "attaque de base", gesture: shot3, played: own?.basic.clip ?? SHOT_CLIP }, ...[...shots!.abilities].map(([id, gesture]) => ({ name: id, gesture, played: own.abilities[id].clip }))];
    for (const { clip, use, gesture, played } of gestures.flatMap(({ name, ...one }) => [
      { ...one, clip: set.idle, use: `${name}, immobile` },
      { ...one, clip: "Jog_Fwd_Loop", use: `${name}, en courant` },
    ])) {
      await pose(clip, false);
      const group = playing! as AnimationGroup;
      const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 30;
      const kept = collect(true);
      const strained: Strained = new Map();
      // Thrown at several moments of the stride.
      for (const phase of [0, 0.33, 0.66]) {
        const ahead = () => parent.position.add(new Vector3(0, 0, 8));
        gesture.play(ahead);
        instance.guns?.point(gesture.side, ahead, gesture.length, gesture);
        if (gesture.side === "r") instance.sling?.throws(gesture.length, gesture.whip, gesture.whirls);
        if (gesture.side === "r") instance.wand?.throws(gesture.length, gesture.whip);
        const started = performance.now();
        for (let t = 0; t < Math.max(700, gesture.length * 1000); t = performance.now() - started) {
          frame = group.from + ((phase * (group.to - group.from) + (t / 1000) * fps) % (group.to - group.from));
          step(false, clip);
          kept.add(measure(body, weapons));
          strain(strained, (at) => views(at, true).map(photograph));
          await wait(5);
        }
      }
      record(played, [use], false, kept.worst, kept.pictures());
      reports[reports.length - 1].strains = [...strained.values()].map((s) => s.what);
      for (const s of strained.values()) limbs.push({ title: `${played} · ${use}`, lines: [{ text: s.what, color: "#ffd36a" }], pictures: s.pictures });
    }
  }
  // A hand whose fingers follow no bone of their own cannot be told open from closed.
  const ungauged = weapons.filter((w) => !SHIELD.test(w.key) && !body.some((skin) => !skin.mount && skin.bone.some((bone) => FINGERTIP.test(bone) && side(bone) === w.hand))).map((w) => w.label);
  return { ungauged, model: character.appearance.model.replace(/^custom:/, ""), turnaround: sheet(turnaround, 4), poses: sheet(tiles, 3), limbs: limbs.length ? sheet(limbs, 3) : null, reports, missing };
}

// ---- A little film of a class that shoots over its run: at rest, off it goes, each of its gestures, then it stops.

const FILM_RATE = 30;
async function film(classId: string, camp: number) {
  const character = gameCharacter(classId, camp);
  const set = CLASS_ANIMATIONS[classId];
  if (!character || !set) throw new Error(`Aucun personnage « ${classId} », camp ${camp + 1}`);
  const parent = new TransformNode("filmed", scene);
  const instance = (await new CharacterAssets(scene).create(classId, parent, undefined, character))!;
  const shots = createShots(scene, parent, instance.bones, instance.animations, instance.model, instance.throwsWith, instance.chestAside);
  const animator = new CharacterAnimator(instance.animations, instance.set, TUNING[classId]);
  scene.render();
  await scene.whenReadyAsync();
  // A clock of its own: every image is worth the same time, however long it takes to draw.
  const real = performance.now.bind(performance);
  let clock = real();
  performance.now = () => clock;
  const frames: string[] = [];
  const gestures = [shots.basic, ...shots.abilities.values()].filter((gesture) => !!gesture);
  // Speed ahead and to its right, seconds, and the gesture it starts with.
  const run = 5.5;
  const acts: [forward: number, right: number, seconds: number, gesture?: ShotGesture][] = [
    [0, 0, 0.8],
    [run, 0, 1.6],
    [0, 0, 2.2],
    ...gestures.map((gesture): [number, number, number, ShotGesture] => [run, 0, 1, gesture]),
    [0, run, 0.8, gestures[0]],
    [0, 0, 1.6],
    [0, 0, 1, gestures[0]],
    [0, 0, 1, gestures[1]],
  ];
  const marks: number[] = [];
  const eyes = [0, 1].map((k) => {
    const eye = new FreeCamera(`eye-${k}`, Vector3.Zero(), scene);
    eye.minZ = camera.minZ;
    eye.viewport = new Viewport(k / 2, 0, 0.5, 1);
    return eye;
  });
  scene.activeCameras = eyes;
  try {
    for (const [forward, right, seconds, gesture] of acts) {
      marks.push(frames.length);
      if (gesture) {
        const ahead = () => parent.position.add(new Vector3(0, 0, 8));
        gesture.play(ahead);
        instance.guns?.point(gesture.side, ahead, gesture.length, gesture);
        if (gesture.side === "r") instance.sling?.throws(gesture.length, gesture.whip, gesture.whirls);
        if (gesture.side === "r") instance.wand?.throws(gesture.length, gesture.whip);
      }
      for (let i = 0; i < seconds * FILM_RATE; i++) {
        clock += 1000 / FILM_RATE;
        parent.position.addInPlaceFromFloats(right / FILM_RATE, 0, forward / FILM_RATE);
        animator.update({ alive: true, castAbility: "", castElapsed: 0, castDuration: 0, castSeq: 0, stunned: false, charging: false, rampart: false, rooted: false, pacified: false, forward, right });
        // From its right, ahead, then as in a match from closer: drawn at once (a second drawing would move what sways twice).
        [shot(parent.position.add(new Vector3(0, 1.2, 0)), 55, 12, 5.5), shot(parent.position.add(new Vector3(0, 1.1, 0)), 160, 90 - (GAME_CAMERA.beta * 180) / Math.PI, 8)].forEach((view, k) => {
          eyes[k].position.copyFrom(view.from);
          eyes[k].setTarget(view.target);
          eyes[k].fov = view.fov;
        });
        engine.beginFrame();
        scene.render();
        engine.endFrame();
        frames.push(canvas.toDataURL("image/jpeg", 0.85));
      }
    }
  } finally {
    scene.activeCameras = [];
    performance.now = real;
  }
  return { frames, marks, rate: FILM_RATE };
}

Object.assign(window, { checkCharacter: check, filmCharacter: film });
