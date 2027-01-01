import type { Cue } from "./codeSounds";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { digs } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import { type CharacterAssets, type PlacedProp } from "./characterAssets";
import { gameCharacter } from "./gameAppearances";
import { type Fuse, Fuses } from "./fuse";
import { GroundCracks } from "./groundCracks";
import type { IceWallShown } from "./iceWallFx";
import { BALLISTA_FILE, MINECART_FILE } from "./siegeFx";
import { TRAP_FILES } from "./trapFx";
import { NetFx, type NetActor } from "./netFx";
import type { SpellLight } from "./spellLights";
import type { Rehearsal } from "./rehearsal";

// What the Builder and the Necromancer put in the way (2026-12-30), as the server has it:
// - a pillar bursts out of the sand; brought down, its shadow marks the ground for a second, it leans, then crashes along
//   it and lies there;
// - the Tunnel: earth flying from where he digs, then from where he comes out;
// - a pile of dynamite on the ground, its long fuse burning down to the blast (see fuse.ts), a ring as wide as it;
// - the net and its two skeletons: see netFx.ts.

// In public/models/ (the first two made by scripts/build-digger-gear.py; all copied there by scripts/assemble-digger-gear.mjs).
export const PILLAR_FILE = "summons/pillar.glb";
export const DYNAMITE_FILE = "summons/dynamite.glb";

// What a class brings into the match, loaded with it, before its first use.
export function preloadWorks(assets: CharacterAssets, classId: string, camp = 0) {
  const files = classId === "batisseur" ? [PILLAR_FILE, DYNAMITE_FILE, BALLISTA_FILE, MINECART_FILE] : [];
  if (classId === "tireur" && camp === 1) files.push(...TRAP_FILES);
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
  // When it was laid (ms, the server's time).
  laidAt: number;
}
// Dust or smoke thrown from a point, towards a direction.
export type Puffs = (at: Vector3, towards: Vector3, puffs: number, scale: number) => void;

const PILLAR_HEIGHT = 4.35;
const RISE = 0.4;
const SINK = 0.45;
// It leans slowly, then goes all at once: lying when its shadow has run out.
const LEAN = 3.2;
// The Tunnel: time between two blows of the pickaxe, and how long a hole is seen once he has left it (s).
const DIG_BLOW = 0.2;
const HOLE_STAYS = 2.5;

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
  fuse: Fuse;
  hiss: { stop(): void } | null;
}

// The pile of sticks (m).
const PILE_HEIGHT = 0.88;
const FUSE_SOUND = "jeu:dynamiteMeche";
const FUSE_SOUND_EVERY = 1.7;
// Its fuse follows the server's time past this gap (s).
const FUSE_DRIFT = 0.35;
type Cues = ((cue: Cue, at: Vector3) => { stop(): void } | null) | null;

export class WorksFx {
  private readonly pillars = new Map<string, Pillar>();
  private readonly dynamites = new Map<string, Dynamite>();
  private readonly nets: NetFx;
  private readonly fuses: Fuses;
  private readonly shade: StandardMaterial;
  private readonly rings: StandardMaterial[];
  private time = 0;
  private disposed = false;

  // Where its sounds go (the game's audio), a cue and its place. A cue by track can be stopped.
  get sounds() {
    return this.cues;
  }
  set sounds(cues: Cues) {
    this.cues = this.nets.sounds = cues;
  }
  private cues: Cues = null;

  constructor(private scene: Scene, private bolts: BoltFx, private assets: CharacterAssets, private puffs: Puffs) {
    this.shade = flat(scene, "pillar-shadow", new Color3(0.05, 0.02, 0.06), 0.62);
    this.rings = [flat(scene, "dynamite-ring-ours", new Color3(1, 0.72, 0.25), 0.5), flat(scene, "dynamite-ring-theirs", new Color3(1, 0.22, 0.12), 0.7)];
    this.fuses = new Fuses(scene);
    this.nets = new NetFx(scene, bolts, assets, puffs);
  }

  rehearse(): Rehearsal {
    return this.nets.rehearse();
  }

  sync(walls: Shown, dynamites: Map<string, DynamiteShown> | undefined, team: number, heightAt: HeightAt, now: number) {
    this.heightAt = heightAt;
    const seen = new Set<string>();
    const brought = new Set<string>();
    walls?.forEach((wall, id) => {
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
      const burnt = Math.max(0, now - shown.laidAt) / 1000;
      if (!known) return void this.dynamites.set(id, this.lay(shown, team, heightAt, burnt > FUSE_DRIFT ? burnt : 0));
      // (The page was hidden, or stuttered.)
      if (Math.abs(known.age - burnt) > FUSE_DRIFT) known.age = burnt;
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
    this.nets.sync(walls, heightAt);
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

  private lay(shown: DynamiteShown, team: number, heightAt: HeightAt, age: number): Dynamite {
    const root = new TransformNode("dynamite", this.scene);
    root.position.set(shown.x, heightAt(shown.x, shown.z), shown.z);
    // (Never twice the same way, always much of its side to see.)
    root.rotation.y = 0.5 * Math.sin(shown.x * 12.9 + shown.z * 78.2);
    const hiss = this.sounds?.({ track: FUSE_SOUND, volume: 0.6 }, root.position) ?? null;
    const ring = CreateTorus("dynamite-ring", { diameter: 8, thickness: 0.07, tessellation: 48 }, this.scene);
    ring.position.set(shown.x, root.position.y + 0.05, shown.z);
    ring.scaling.y = 0.2;
    ring.material = this.rings[shown.team === team ? 0 : 1];
    ring.isPickable = false;
    const dynamite: Dynamite = { root, model: null, ring, at: root.position.clone(), owner: shown.owner, age, duration: shown.duration, fuse: this.fuses.light(root), hiss };
    void this.assets.prop(DYNAMITE_FILE).then((prop) => {
      if (prop && !root.isDisposed()) dynamite.model = prop.place(root, PILE_HEIGHT);
    });
    return dynamite;
  }

  private lift(dynamite: Dynamite) {
    dynamite.hiss?.stop();
    dynamite.fuse.dispose();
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

  // ----

  // ---- The tunnels.

  private dig(id: string, actor: NetActor, dt: number) {
    const digging = actor.isAlive && digs(actor.state.castAbility);
    let hole = this.holes.get(id);
    if (digging && (!hole || hole.overFor >= 0)) {
      hole?.cracks.dispose();
      // (Where the server has him: what is shown may still be gliding there.)
      const { x, z } = actor.state;
      const at = new Vector3(x, this.heightAt(x, z), z);
      this.holes.set(id, (hole = { at, cracks: new GroundCracks(this.scene, x, z, 1.7, 8, this.heightAt), age: 0, blows: 0, overFor: -1, through: false, out: false }));
      this.sounds?.({ sound: "tunnelCreuse", volume: 1.1 }, at);
    }
    if (!hole) return;
    if (digging) {
      // A handful of earth at each blow, on one side then the other, more and more of it.
      hole.age += dt;
      if (hole.age < hole.blows * DIG_BLOW) return;
      const blow = hole.blows++;
      const side = blow * 2.4;
      const way = new Vector3(Math.sin(side), 1.1, Math.cos(side));
      this.puffs(hole.at.add(new Vector3(way.x * 0.5, 0.2, way.z * 0.5)), way, 4, 1 + 0.12 * blow);
      return;
    }
    if (hole.overFor < 0) hole.overFor = 0;
    hole.overFor += dt;
    // Dug through: he is elsewhere (stopped, nothing bursts, wherever he is thrown).
    const { x, z } = actor.state;
    if (hole.through && !hole.out && actor.isAlive && hole.overFor < 0.5 && Math.hypot(x - hole.at.x, z - hole.at.z) > 2) {
      hole.out = true;
      this.surface(id, new Vector3(x, this.heightAt(x, z), z));
    }
  }

  // The server says his tunnel is dug (it may say so just before he is moved).
  dugThrough(id: string) {
    const hole = this.holes.get(id);
    if (hole) hole.through = true;
  }

  private surface(id: string, at: Vector3) {
    this.sounds?.({ sound: "tunnelSort", volume: 1.2 }, at);
    for (let i = 0; i < 6; i++) {
      const way = new Vector3(Math.sin((i * Math.PI) / 3), 1, Math.cos((i * Math.PI) / 3));
      this.puffs(at.add(new Vector3(way.x * 0.6, 0.2, way.z * 0.6)), way, 4, 1.5);
    }
    this.bolts.burst("ambre", at.add(new Vector3(0, 0.4, 0)), Vector3.Up(), 0.9, false);
    this.holes.get(`${id}:out`)?.cracks.dispose();
    this.holes.set(`${id}:out`, { at, cracks: new GroundCracks(this.scene, at.x, at.z, 2.2, 9, this.heightAt), age: 0, blows: 0, overFor: 0, through: true, out: true });
  }

  private updateHoles(dt: number, actors: Iterable<NetActor>) {
    const seen = new Set<string>();
    for (const actor of actors) {
      if (actor.state.classId !== "batisseur") continue;
      seen.add(actor.sessionId);
      this.dig(actor.sessionId, actor, dt);
    }
    for (const [id, hole] of this.holes) {
      // (Those of the ways out, or of someone gone: nobody else counts their time.)
      if (!seen.has(id)) hole.overFor = Math.max(0, hole.overFor) + dt;
      if (hole.overFor > HOLE_STAYS) hole.cracks.leave();
      if (hole.cracks.update(dt) || hole.overFor <= HOLE_STAYS) continue;
      hole.cracks.dispose();
      this.holes.delete(id);
    }
  }
  private readonly holes = new Map<string, { at: Vector3; cracks: GroundCracks; age: number; blows: number; overFor: number; through: boolean; out: boolean }>();
  private heightAt: HeightAt = () => 0;

  update(dt: number, players: Iterable<NetActor>) {
    const actors = [...players];
    this.time += dt;
    this.updateHoles(dt, actors);
    for (const [key, pillar] of this.pillars) this.updatePillar(key, pillar, dt);
    for (const dynamite of this.dynamites.values()) {
      dynamite.age += Math.min(dt, 0.1);
      // (Its recording is shorter than the fuse: again and again until it blows, a little sharper each time.)
      const times = Math.floor(dynamite.age / FUSE_SOUND_EVERY);
      if (times > Math.floor((dynamite.age - dt) / FUSE_SOUND_EVERY) && dynamite.age < dynamite.duration - 0.2) {
        dynamite.hiss?.stop();
        dynamite.hiss = this.sounds?.({ track: FUSE_SOUND, volume: 0.6 + 0.05 * times, rate: 1 + 0.06 * times }, dynamite.at) ?? null;
      }
      this.lastSeen.set(dynamite.owner, dynamite.at);
      // It drops in, bounces, then trembles more and more as its fuse runs out.
      const drop = Math.max(0, 1 - dynamite.age / 0.25);
      const late = Math.max(0, 1 - (dynamite.duration - dynamite.age) / 1.5);
      dynamite.root.position.y = dynamite.at.y + 1.4 * drop * drop;
      dynamite.root.rotation.z = 0.04 * late * Math.sin(this.time * 40);
      dynamite.ring.visibility = 0.7 + 0.3 * Math.sin(this.time * (5 + 15 * late));
      dynamite.fuse.burn(dynamite.age, dynamite.duration, dt);
    }
    this.fuses.update(dt);
    this.nets.update(dt, actors);
    if (this.flash && (this.flash.age += dt) > 0.6) this.flash = null;
  }

  lights(out: SpellLight[]) {
    this.nets.lights(out);
    for (const { fuse: { flame }, age } of this.dynamites.values()) out.push({ x: flame.x, y: flame.y, z: flame.z, radius: 2.5, intensity: 0.45 + 0.2 * Math.sin(age * 23) * Math.sin(age * 17), color: FUSE });
    if (this.flash) out.push({ x: this.flash.at.x, y: this.flash.at.y + 1, z: this.flash.at.z, radius: 9, intensity: 2.2 * (1 - this.flash.age / 0.6), color: FUSE });
  }

  clear() {
    for (const pillar of this.pillars.values()) this.removePillar(pillar);
    for (const dynamite of this.dynamites.values()) this.lift(dynamite);
    for (const hole of this.holes.values()) hole.cracks.dispose();
    this.holes.clear();
    this.pillars.clear();
    this.dynamites.clear();
    this.nets.clear();
    this.fuses.clear();
    this.lastSeen.clear();
    this.flash = null;
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.nets.dispose();
    this.fuses.dispose();
    this.shade.dispose();
    for (const ring of this.rings) ring.dispose();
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
