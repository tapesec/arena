import type { Cue } from "./codeSounds";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Material } from "@babylonjs/core/Materials/material";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { assetUrl } from "../assets";
import type { BoltFx } from "./boltFx";
import { classClips, type CharacterAssets, type CharacterInstance, type PlacedProp } from "./characterAssets";
import { gameCharacter } from "./gameAppearances";
import { GroundCracks } from "./groundCracks";
import type { IceWallShown } from "./iceWallFx";
import type { SpellLight } from "./spellLights";

// What the Builder and the Necromancer put in the way (2026-12-30), as the server has it:
// - a pillar bursts out of the sand; brought down, its shadow marks the ground for a second, it leans, then crashes along
//   it and lies there;
// - a stick of dynamite on the ground, its fuse burning, a ring as wide as its blast;
// - the net, stretched between two skeletons who walk: a retiarius and a murmillo.

// In public/models/ (the first two made by scripts/build-digger-gear.py; all copied there by scripts/assemble-digger-gear.mjs).
export const PILLAR_FILE = "summons/pillar.glb";
export const DYNAMITE_FILE = "summons/dynamite.glb";
export const NET_FILE = "summons/net.webp";

// What a class brings into the match, loaded with it, before its first use.
export function preloadWorks(assets: CharacterAssets, classId: string) {
  const files = classId === "batisseur" ? [PILLAR_FILE, DYNAMITE_FILE] : [];
  if (classId === "necromancien") {
    for (const name of ["golem", "retiaire", "mirmillon"]) {
      const character = gameCharacter(name, 1);
      if (character) files.push(...(character.body ? [character.body] : []), ...character.items.map((item) => item.file));
    }
  }
  for (const file of files) void assets.prop(file);
}

type HeightAt = (x: number, z: number) => number;
type Shown = Map<string, IceWallShown> | undefined;
export interface DynamiteShown {
  x: number;
  z: number;
  duration: number;
  team: number;
  owner: string;
}
// Dust or smoke thrown from a point, towards a direction.
export type Puffs = (at: Vector3, towards: Vector3, puffs: number, scale: number) => void;

const PILLAR_HEIGHT = 4.35;
const RISE = 0.4;
const SINK = 0.45;
// It leans slowly, then goes all at once: lying when its shadow has run out.
const LEAN = 3.2;

interface Pillar {
  root: TransformNode;
  body: TransformNode;
  model: PlacedProp | null;
  cracks: GroundCracks | null;
  shadow: Mesh | null;
  foot: Vector3;
  // Turned that way, standing.
  angle: number;
  half: number;
  age: number;
  // Towards where it falls, how long its shadow is, since when and in how long.
  fall: { angle: number; length: number; age: number; delay: number } | null;
  landed: boolean;
  leftFor: number;
}

interface Dynamite {
  root: TransformNode;
  model: PlacedProp | null;
  ring: Mesh;
  at: Vector3;
  owner: string;
  age: number;
  duration: number;
  fuse: { stop(): void } | null;
}

const FUSE_SOUND = "jeu:dynamiteMeche";
const NET_COLUMNS = 16;
const NET_ROWS = 5;
// Between its top and the ground, and one cell of its picture (two meshes wide), in meters.
const NET_TOP = 1.55;
const NET_CELL = 1.1;
const WALK = "Jog_Fwd_Loop";
const DROP = 0.5;

interface Net {
  root: TransformNode;
  mesh: Mesh;
  // The ends as shown: they follow the server's.
  ends: [Vector3, Vector3];
  goal: [Vector3, Vector3];
  bearers: { node: TransformNode; body: CharacterInstance | null }[];
  facing: number;
  age: number;
  leftFor: number;
}

export class WorksFx {
  private readonly pillars = new Map<string, Pillar>();
  private readonly dynamites = new Map<string, Dynamite>();
  private readonly nets = new Map<string, Net>();
  private readonly shade: StandardMaterial;
  private readonly rope: StandardMaterial;
  private readonly rings: StandardMaterial[];
  private time = 0;
  private disposed = false;

  // Where its sounds go (the game's audio), a cue and its place. A cue by track can be stopped.
  sounds: ((cue: Cue, at: Vector3) => { stop(): void } | null) | null = null;

  constructor(private scene: Scene, private bolts: BoltFx, private assets: CharacterAssets, private puffs: Puffs) {
    this.shade = flat(scene, "pillar-shadow", new Color3(0.05, 0.02, 0.06), 0.62);
    this.rings = [flat(scene, "dynamite-ring-ours", new Color3(1, 0.72, 0.25), 0.5), flat(scene, "dynamite-ring-theirs", new Color3(1, 0.22, 0.12), 0.7)];
    this.rope = new StandardMaterial("net", scene);
    this.rope.useAlphaFromDiffuseTexture = false;
    this.rope.transparencyMode = Material.MATERIAL_ALPHATEST;
    this.rope.alphaCutOff = 0.45;
    this.rope.backFaceCulling = false;
    this.rope.specularColor = Color3.Black();
    // (Read at night too.)
    this.rope.emissiveColor = new Color3(0.32, 0.29, 0.26);
  }

  // (Asked for with the first net: most matches have none.)
  private weave() {
    if (this.rope.diffuseTexture) return;
    const picture = new Texture(assetUrl(`models/${NET_FILE}`), this.scene);
    picture.hasAlpha = true;
    this.rope.diffuseTexture = picture;
  }

  sync(walls: Shown, dynamites: Map<string, DynamiteShown> | undefined, team: number, heightAt: HeightAt) {
    const seen = new Set<string>();
    const brought = new Set<string>();
    walls?.forEach((wall, id) => {
      if (wall.kind === "net") this.syncNet(id, wall, heightAt);
      // The same pillar all along, by its number: standing, about to fall (its shadow starts at its foot), lying.
      const upright = wall.kind === "pillar";
      if (!upright && wall.kind !== "shadow" && wall.kind !== "fallen") return;
      const [x, z] = upright ? [(wall.x1 + wall.x2) / 2, (wall.z1 + wall.z2) / 2] : [wall.x1, wall.z1];
      const key = upright ? id : String(wall.pillar);
      seen.add(key);
      if (!upright) brought.add(key);
      const pillar = this.pillars.get(key) ?? this.raise(key, x, z, upright ? Math.atan2(wall.x2 - wall.x1, wall.z2 - wall.z1) : 0, wall.half, heightAt);
      pillar.leftFor = -1;
      if (upright) return;
      const [dx, dz] = [wall.x2 - wall.x1, wall.z2 - wall.z1];
      pillar.fall ??= { angle: Math.atan2(dx, dz), length: Math.hypot(dx, dz), age: 0, delay: wall.kind === "shadow" ? wall.duration : 0.12 };
      if (wall.kind === "fallen") pillar.fall.age = Math.max(pillar.fall.age, pillar.fall.delay - 0.06);
      else if (!pillar.shadow && !pillar.landed) pillar.shadow = this.shadowOf(pillar, heightAt);
    });
    for (const [key, pillar] of this.pillars) {
      // (Its fall called off, whoever brought it down is dead: it stands again.)
      if (pillar.fall && !pillar.landed && seen.has(key) && !brought.has(key)) {
        this.callOff(pillar);
        pillar.fall = null;
        pillar.body.scaling.y = 1;
        pillar.body.rotationQuaternion = null;
        pillar.body.rotation.set(0, pillar.angle, 0);
      }
      if (seen.has(key) || pillar.leftFor >= 0) continue;
      pillar.leftFor = 0;
      this.callOff(pillar);
      this.puffs(pillar.foot.add(new Vector3(0, 0.6, 0)), Vector3.Up(), 8, 1.3);
    }
    dynamites?.forEach((shown, id) => {
      const known = this.dynamites.get(id);
      if (!known) return void this.dynamites.set(id, this.lay(shown, team, heightAt));
      // (Pushed aside by a pillar.)
      if (known.at.x === shown.x && known.at.z === shown.z) return;
      known.at.set(shown.x, heightAt(shown.x, shown.z), shown.z);
      known.root.position.copyFrom(known.at);
      known.ring.position.set(known.at.x, known.at.y + 0.05, known.at.z);
    });
    for (const [id, dynamite] of this.dynamites) {
      if (dynamites?.has(id)) continue;
      this.dynamites.delete(id);
      this.lift(dynamite);
    }
    for (const [id, net] of this.nets) if (net.leftFor < 0 && !walls?.has(id)) this.dropNet(net);
  }

  // ---- The pillars.

  private raise(key: string, x: number, z: number, angle: number, half: number, heightAt: HeightAt): Pillar {
    const root = new TransformNode("pillar", this.scene);
    root.position.set(x, heightAt(x, z), z);
    this.sounds?.({ sound: "pilierSurgit" }, root.position);
    const body = new TransformNode("pillar-body", this.scene);
    body.parent = root;
    // (Turned like its line, which runs across the way he aimed.)
    body.rotation.y = angle;
    const pillar: Pillar = { root, body, model: null, cracks: null, shadow: null, foot: root.position.clone(), angle, half, age: 0, fall: null, landed: false, leftFor: -1 };
    body.position.y = -PILLAR_HEIGHT;
    void this.assets.prop(PILLAR_FILE).then((prop) => {
      if (prop && !this.disposed && this.pillars.get(key) === pillar) pillar.model = prop.place(body, PILLAR_HEIGHT);
    });
    pillar.cracks = new GroundCracks(this.scene, x, z, half * 2.1, 9, heightAt);
    for (let i = 0; i < 4; i++) {
      const way = new Vector3(Math.sin((i * Math.PI) / 2), 0.7, Math.cos((i * Math.PI) / 2));
      this.puffs(pillar.foot.add(new Vector3(way.x * half, 0.2, way.z * half)), way, 4, 1.2);
    }
    this.pillars.set(key, pillar);
    return pillar;
  }

  private shadowOf(pillar: Pillar, heightAt: HeightAt): Mesh {
    const { angle, length } = pillar.fall!;
    const mesh = CreateGround("pillar-shadow", { width: pillar.half * 2, height: length, subdivisions: 8, updatable: true }, this.scene);
    mesh.position.set(pillar.foot.x + (Math.sin(angle) * length) / 2, 0, pillar.foot.z + (Math.cos(angle) * length) / 2);
    mesh.rotation.y = angle;
    // It follows the ground.
    const at = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    for (let i = 0; i < at.length; i += 3) at[i + 1] = heightAt(mesh.position.x + at[i] * cos + at[i + 2] * sin, mesh.position.z - at[i] * sin + at[i + 2] * cos) + 0.05;
    mesh.updateVerticesData(VertexBuffer.PositionKind, at);
    mesh.material = this.shade;
    mesh.isPickable = false;
    mesh.visibility = 0;
    return mesh;
  }

  // Its shadow goes; it falls no further.
  private callOff(pillar: Pillar) {
    pillar.shadow?.dispose();
    pillar.shadow = null;
  }

  private updatePillar(key: string, pillar: Pillar, dt: number) {
    pillar.age += dt;
    const { body, fall } = pillar;
    const s = Math.min(1, pillar.age / RISE) - 1;
    // Past its height, then settled.
    const up = 1 + 2.2 * s * s * s + 1.2 * s * s;
    let y = -PILLAR_HEIGHT * (1 - up);
    let tilt = 0;
    if (fall) {
      if (pillar.landed || pillar.leftFor < 0) fall.age += dt;
      const t = Math.min(1, fall.age / Math.max(1e-3, fall.delay));
      tilt = (Math.PI / 2) * (0.05 * Math.min(1, t * 6) * (1 - t) + t ** LEAN * (0.35 + 0.65 * t ** 4));
      if (pillar.shadow) pillar.shadow.visibility = Math.min(1, 0.45 + t);
      if (t >= 1 && !pillar.landed && pillar.leftFor < 0) this.land(pillar);
      // Lying: on its side, as long as its shadow.
      y = pillar.half * Math.sin(tilt) + Math.min(0, y);
      body.scaling.y = 1 + (fall.length / PILLAR_HEIGHT - 1) * Math.sin(tilt);
      const axis = new Vector3(Math.cos(fall.angle), 0, -Math.sin(fall.angle));
      const turned = (body.rotationQuaternion ??= Quaternion.Identity());
      // (Square to its fall: it lies flat on a side.)
      Quaternion.RotationAxis(axis, tilt).multiplyToRef(Quaternion.RotationAxis(Vector3.UpReadOnly, fall.angle), turned);
    }
    if (pillar.leftFor >= 0) {
      pillar.leftFor += dt;
      y -= (PILLAR_HEIGHT * Math.cos(tilt) + pillar.half * 2.2 * Math.sin(tilt)) * Math.min(1, pillar.leftFor / SINK) ** 2;
      pillar.cracks?.leave();
    }
    body.position.y = y;
    const cracked = pillar.cracks?.update(dt) ?? false;
    if (pillar.leftFor > SINK && !cracked) {
      this.removePillar(pillar);
      this.pillars.delete(key);
    }
  }

  private land(pillar: Pillar) {
    pillar.landed = true;
    this.sounds?.({ sound: "pilierTombe", volume: 1.2 }, pillar.foot);
    pillar.shadow?.dispose();
    pillar.shadow = null;
    const { angle, length } = pillar.fall!;
    const ahead = new Vector3(Math.sin(angle), 0, Math.cos(angle));
    const aside = new Vector3(ahead.z, 0.45, -ahead.x);
    for (let d = 1; d <= length; d += 1.6) {
      const at = pillar.foot.add(ahead.scale(d)).addInPlaceFromFloats(0, 0.25, 0);
      this.puffs(at, aside, 3, 1.4);
      this.puffs(at, new Vector3(-aside.x, aside.y, -aside.z), 3, 1.4);
    }
    this.bolts.burst("ambre", pillar.foot.add(ahead.scale(length * 0.7)).addInPlaceFromFloats(0, 0.5, 0), Vector3.Up(), 1.1, false);
  }

  private removePillar(pillar: Pillar) {
    pillar.model?.dispose();
    pillar.cracks?.dispose();
    pillar.shadow?.dispose();
    pillar.root.dispose();
  }

  // ---- The dynamite.

  private lay(shown: DynamiteShown, team: number, heightAt: HeightAt): Dynamite {
    const root = new TransformNode("dynamite", this.scene);
    root.position.set(shown.x, heightAt(shown.x, shown.z), shown.z);
    const fuse = this.sounds?.({ track: FUSE_SOUND, volume: 0.6 }, root.position) ?? null;
    const ring = CreateTorus("dynamite-ring", { diameter: 8, thickness: 0.07, tessellation: 48 }, this.scene);
    ring.position.set(shown.x, root.position.y + 0.05, shown.z);
    ring.scaling.y = 0.2;
    ring.material = this.rings[shown.team === team ? 0 : 1];
    ring.isPickable = false;
    const dynamite: Dynamite = { root, model: null, ring, at: root.position.clone(), owner: shown.owner, age: 0, duration: shown.duration, fuse };
    void this.assets.prop(DYNAMITE_FILE).then((prop) => {
      if (prop && !root.isDisposed()) dynamite.model = prop.place(root, 0.9);
    });
    return dynamite;
  }

  private lift(dynamite: Dynamite) {
    dynamite.fuse?.stop();
    dynamite.model?.dispose();
    dynamite.ring.dispose();
    dynamite.root.dispose();
  }

  // Set off (the server may have taken it away already: its place is kept a moment by its owner).
  blast(owner: string) {
    const at = [...this.dynamites.values()].find((d) => d.owner === owner)?.at ?? this.lastSeen.get(owner);
    if (!at) return;
    const middle = at.add(new Vector3(0, 0.7, 0));
    this.sounds?.({ sound: "dynamiteExplose", volume: 1.3 }, middle);
    this.bolts.burst("flamme", middle, Vector3.Up(), 3);
    for (let i = 0; i < 6; i++) {
      const way = new Vector3(Math.sin((i * Math.PI) / 3), 0.6, Math.cos((i * Math.PI) / 3));
      this.bolts.tonguesAt("flamme", middle, way);
      this.puffs(at.add(new Vector3(way.x * 1.5, 0.5, way.z * 1.5)), way, 4, 2.2);
    }
    this.flash = { at: middle, age: 0 };
  }
  private readonly lastSeen = new Map<string, Vector3>();
  private flash: { at: Vector3; age: number } | null = null;

  // ---- The net.

  private syncNet(id: string, wall: IceWallShown, heightAt: HeightAt) {
    const ends = [new Vector3(wall.x1, heightAt(wall.x1, wall.z1), wall.z1), new Vector3(wall.x2, heightAt(wall.x2, wall.z2), wall.z2)] as [Vector3, Vector3];
    let net = this.nets.get(id);
    if (!net) {
      this.nets.set(id, (net = this.stretch(ends)));
      this.sounds?.({ sound: "filetTendu" }, Vector3.Center(ends[0], ends[1]));
    }
    net.goal = ends;
  }

  private stretch(ends: [Vector3, Vector3]): Net {
    const root = new TransformNode("net", this.scene);
    const along = ends[0].subtract(ends[1]);
    const length = Math.max(0.1, Math.hypot(along.x, along.z));
    // (The line runs across the way it walks: see netLine.)
    const facing = Math.atan2(along.z, -along.x);
    const rows = Array.from({ length: NET_ROWS + 1 }, () => Array.from({ length: NET_COLUMNS + 1 }, () => new Vector3()));
    const mesh = CreateRibbon("net-mesh", { pathArray: rows, updatable: true }, this.scene);
    const uvs: number[] = [];
    for (let r = 0; r <= NET_ROWS; r++) for (let c = 0; c <= NET_COLUMNS; c++) uvs.push(((c / NET_COLUMNS) * length) / NET_CELL, ((r / NET_ROWS) * NET_TOP) / NET_CELL);
    mesh.setVerticesData(VertexBuffer.UVKind, uvs);
    // Lit like the ground, whatever its waves do. (Computed on the flat start, they would all be zero: a black net.)
    mesh.setVerticesData(VertexBuffer.NormalKind, rows.flat().flatMap(() => [0, 1, 0]));
    this.weave();
    mesh.material = this.rope;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    const net: Net = { root, mesh, ends: [ends[0].clone(), ends[1].clone()], goal: ends, bearers: [], facing, age: 0, leftFor: -1 };
    for (const [i, name] of ["retiaire", "mirmillon"].entries()) {
      const node = new TransformNode(`net-${name}`, this.scene);
      node.parent = root;
      node.position.copyFrom(ends[i]);
      node.rotation.y = facing;
      const bearer: Net["bearers"][number] = { node, body: null };
      net.bearers.push(bearer);
      this.bolts.burst("glace", ends[i].add(new Vector3(0, 0.4, 0)), Vector3.Up(), 0.6, false);
      this.puffs(ends[i].add(new Vector3(0, 0.2, 0)), Vector3.Up(), 4, 1);
      void this.assets.create(name, node, classClips(name), gameCharacter(name, 1)).then((body) => {
        if (!body) return;
        if (root.isDisposed()) return body.dispose();
        bearer.body = body;
        for (const one of body.meshes) one.isPickable = false;
        body.animations.get(WALK)?.start(true, 1);
      }, (error: unknown) => console.error("Net bearer not loaded", error));
    }
    return net;
  }

  private updateNet(id: string, net: Net, dt: number) {
    net.age += dt;
    if (net.leftFor >= 0) net.leftFor += dt;
    if (net.leftFor > DROP) {
      this.removeNet(net);
      this.nets.delete(id);
      return;
    }
    const follow = 1 - Math.exp(-14 * dt);
    const fallen = net.leftFor < 0 ? 0 : Math.min(1, net.leftFor / DROP);
    // Out of the ground, then back into it.
    const buried = Math.max(1 - net.age / 0.3, fallen, 0);
    for (const [i, end] of net.ends.entries()) {
      Vector3.LerpToRef(end, net.goal[i], follow, end);
      net.bearers[i].node.position.set(end.x, end.y - 2 * buried * buried, end.z);
    }
    const [a, b] = net.ends;
    const [ahead, positions] = [new Vector3(Math.sin(net.facing), 0, Math.cos(net.facing)), net.mesh.getVerticesData(VertexBuffer.PositionKind)!];
    let v = 0;
    for (let r = 0; r <= NET_ROWS; r++) {
      const up = r / NET_ROWS;
      for (let c = 0; c <= NET_COLUMNS; c++) {
        const u = c / NET_COLUMNS;
        const middle = Math.sin(Math.PI * u);
        // The air of the walk swells it backwards, more at its foot; waves run along it; its top sags.
        const back = middle * (0.55 - 0.3 * up) + middle * (1 - 0.5 * up) * 0.16 * Math.sin(this.time * 7 - u * 9 + up * 2);
        const height = (0.08 + up * (NET_TOP - 0.35 * middle)) * (1 - buried) + middle * 0.05 * Math.sin(this.time * 5 + u * 14);
        positions[v++] = a.x + (b.x - a.x) * u - ahead.x * back;
        positions[v++] = a.y + (b.y - a.y) * u + Math.max(0.05, height);
        positions[v++] = a.z + (b.z - a.z) * u - ahead.z * back;
      }
    }
    net.mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
  }

  private dropNet(net: Net) {
    net.leftFor = 0;
    for (const end of net.ends) this.puffs(end.add(new Vector3(0, 0.5, 0)), Vector3.Up(), 5, 1.1);
  }

  private removeNet(net: Net) {
    for (const { body } of net.bearers) body?.dispose();
    net.mesh.dispose();
    net.root.dispose();
  }

  // ----

  update(dt: number) {
    this.time += dt;
    for (const [key, pillar] of this.pillars) this.updatePillar(key, pillar, dt);
    for (const dynamite of this.dynamites.values()) {
      dynamite.age += dt;
      // (Heard again as it is about to blow.)
      const left = dynamite.duration - dynamite.age;
      if (left < 2 && left + dt >= 2 && dynamite.age > 2) dynamite.fuse = this.sounds?.({ track: FUSE_SOUND, volume: 0.7, rate: 1.15 }, dynamite.at) ?? null;
      this.lastSeen.set(dynamite.owner, dynamite.at);
      // It drops in, bounces, then trembles more and more as its fuse runs out.
      const drop = Math.max(0, 1 - dynamite.age / 0.25);
      const late = Math.max(0, 1 - (dynamite.duration - dynamite.age) / 4);
      dynamite.root.position.y = dynamite.at.y + 1.4 * drop * drop;
      dynamite.root.rotation.z = 0.04 * late * Math.sin(this.time * 40);
      dynamite.ring.visibility = 0.7 + 0.3 * Math.sin(this.time * (3 + 9 * late));
    }
    for (const [id, net] of this.nets) this.updateNet(id, net, dt);
    if (this.flash && (this.flash.age += dt) > 0.6) this.flash = null;
  }

  lights(out: SpellLight[]) {
    for (const { at, age } of this.dynamites.values()) out.push({ x: at.x, y: at.y + 1, z: at.z, radius: 2.5, intensity: 0.45 + 0.2 * Math.sin(age * 23) * Math.sin(age * 17), color: FUSE });
    if (this.flash) out.push({ x: this.flash.at.x, y: this.flash.at.y + 1, z: this.flash.at.z, radius: 9, intensity: 2.2 * (1 - this.flash.age / 0.6), color: FUSE });
  }

  clear() {
    for (const pillar of this.pillars.values()) this.removePillar(pillar);
    for (const dynamite of this.dynamites.values()) this.lift(dynamite);
    for (const net of this.nets.values()) this.removeNet(net);
    this.pillars.clear();
    this.dynamites.clear();
    this.nets.clear();
    this.lastSeen.clear();
    this.flash = null;
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.shade.dispose();
    for (const ring of this.rings) ring.dispose();
    this.rope.dispose(false, true);
  }
}

const FUSE = new Color3(1, 0.6, 0.2);

function flat(scene: Scene, name: string, color: Color3, alpha: number): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.disableLighting = true;
  material.emissiveColor = color;
  material.alpha = alpha;
  material.backFaceCulling = false;
  return material;
}
