import { Effect } from "@babylonjs/core/Materials/effect";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { MARKSMAN_SHOT_SPEED, autoShotFlight, boltTime, getAbility } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterAssets, PlacedProp } from "./characterAssets";
import { Bits, Later, chestOf, effectOf, frontOf, type CraftActor, type Cues, type HeightAt } from "./fxBits";
import { VENOM } from "./meleeFx";
import type { PowderFx, QuarrelFx } from "./powderFx";
import { FLIGHT, STOOPS, ravenPlace } from "./ravenFlight";
import { SPARK, WISP } from "./soulSprites";
import type { SpellLight } from "./spellLights";
import { SpriteLayer, WarmUp } from "./spriteLayer";

// More tricks of Knave, the Nightrunner (2027-01-01): poison, iron, and a bird.
//
// - Poisoned Bolt: one of his bolts, a thread of venom behind it; its prey drips as long as it is poisoned;
// - Hands Up!: his sight on its chest, a dotted line from his gun; if it moves, the gun goes off;
// - Gun Butt: the brass of the stock, full in the chest;
// - Wolf Trap: iron jaws on the ground; its enemies lose sight of it once it is ready; they snap on a leg;
// - Thieving Raven: a real bird, which circles over its prey and stoops on it at each blow, and flies home with what it stole.

// In public/models/ (made by scripts/build-siege-gear.py).
export const TRAP_FILES = ["summons/trap-base.glb", "summons/trap-jaw.glb"] as const;
export const TRAP_SPELLS = new Set(["poisonBolt", "handsUp", "handsUpShot", "gunButt", "wolfTrap", "wolfTrapSnap", "thievingRaven", "ravenTheft"]);
const JADE = new Color3(0.2, 0.95, 0.62);
const GOLD = new Color3(1, 0.8, 0.35);
// The trap: how tall its foot and its jaws are (m), how far they open and close (radians), how fast they snap (s).
const TRAP = { base: 0.24, jaw: 0.23, open: 0.06, shut: 1.42, snaps: 0.07, sinks: 0.5, stays: 0.5, near: 2.2 };
const RAVEN_SIZE = 1.15;
// How long it takes to fly off, to swoop on a shield it takes (s).
const RAVEN = { leaves: 0.9, takes: 0.2 };

export interface TrapShown {
  x: number;
  z: number;
  team: number;
  owner: string;
  arms: number;
  laidAt?: number;
}

// look: shape (0: the sight, 1: the dotted line to it), alpha, heat (how near the shot is), seed.
Effect.ShadersStore.gunSightFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
void main() {
  vec3 tone = mix(color, vec3(1.0, 0.34, 0.26), vLook.z);
  float alpha = 0.0;
  if (vLook.x < 0.5) {
    float r = length(vUV);
    float ring = smoothstep(0.66, 0.69, r) * (1.0 - smoothstep(0.77, 0.8, r));
    vec2 q = abs(vUV);
    float bars = step(min(q.x, q.y), 0.045) * step(0.42, max(q.x, q.y)) * step(max(q.x, q.y), 0.98);
    float dot_ = 1.0 - smoothstep(0.06, 0.09, r);
    alpha = max(max(ring, bars), dot_);
    tone = mix(tone, vec3(1.0), dot_ * 0.7);
  } else {
    float across = abs(vUV.y);
    alpha = step(0.5, fract(vUV.x * 9.0 - time * 3.0)) * (1.0 - smoothstep(0.5, 0.9, across)) * 0.7;
  }
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(tone, alpha * vLook.y);
}`;

interface Trap {
  root: TransformNode;
  jaws: TransformNode[];
  props: PlacedProp[];
  owner: string;
  mine: boolean;
  arms: number;
  age: number;
  // Seconds since it snapped, since the server took it away (below 0: not yet).
  shut: number;
  gone: number;
}

interface Raven {
  root: TransformNode;
  wings: TransformNode[];
  target: CraftActor;
  master: CraftActor | null;
  // Where its prey was last seen.
  prey: Vector3;
  from: Vector3;
  at: Vector3;
  way: Vector3;
  age: number;
  // Seconds since it got there, as the server counts them (below 0: on its way, for `lands` seconds in all). Its blows land on
  // each whole one (see ravenFlight.ts); lasts: the last one; blows: how many it has given.
  clock: number;
  lands: number;
  lasts: number;
  blows: number;
  // The time of its effect as last told by the server, and what the clock still has to catch up (told below 0: not yet).
  told: number;
  behind: number;
  // A shield found: it goes straight for it, from there, in that time (s).
  swoop: { from: Vector3; age: number; time: number } | null;
  // Seconds since it let go (below 0: still at it); loot: it brings a shield home.
  gone: number;
  loot: boolean;
  seed: number;
  // 1: its wings folded back.
  fold: number;
}

const ravenOf = (master: CraftActor, prey: CraftActor) => `${master.sessionId}>${prey.sessionId}`;

export class TrapFx {
  sounds: Cues = null;
  assets: CharacterAssets | null = null;
  private readonly sights: SpriteLayer;
  private readonly venom: SpriteLayer;
  private readonly bits = new Bits(120);
  private readonly later = new Later();
  private readonly traps = new Map<string, Trap>();
  // By master and prey: two of them may be at the same one.
  private readonly ravens = new Map<string, Raven>();
  private readonly byId = new Map<string, CraftActor>();
  private feathers: StandardMaterial | null = null;
  private eye: StandardMaterial | null = null;
  private birds: { body: Mesh; wing: Mesh; eyes: Mesh } | null = null;
  private time = 0;
  // (Its first frames: see SpriteLayer.warm.)
  private readonly warming: WarmUp;
  private disposed = false;

  constructor(private scene: Scene, private bolts: BoltFx, private quarrels: QuarrelFx, private powder: PowderFx, private heightAt: HeightAt) {
    this.warming = new WarmUp(scene);
    this.sights = new SpriteLayer(scene, "fx-gun-sight", "gunSight", JADE, 24);
    this.venom = new SpriteLayer(scene, "fx-venom", "soulSprite", VENOM, 200);
  }

  // The traps of the match. What they are to us: ours stay in sight.
  sync(shown: Map<string, TrapShown> | undefined, team: number, now = 0) {
    shown?.forEach((trap, id) => {
      if (!this.traps.has(id)) this.traps.set(id, this.lay(trap, trap.team === team, Math.max(0, now - (trap.laidAt ?? now))));
    });
    for (const [id, trap] of this.traps) if (trap.gone < 0 && !shown?.has(id)) trap.gone = 0;
  }

  private lay({ x, z, owner, arms }: TrapShown, mine: boolean, age: number): Trap {
    const root = new TransformNode("wolf-trap", this.scene);
    root.position.set(x, this.heightAt(x, z), z);
    root.rotation.y = (x * 7.3 + z * 3.1) % 6.28;
    const trap: Trap = { root, jaws: [], props: [], owner, mine, arms, age, shut: -1, gone: -1 };
    for (const turn of [0, Math.PI]) {
      const side = new TransformNode("trap-side", this.scene);
      side.parent = root;
      side.position.y = 0.07;
      side.rotation.y = turn;
      const jaw = new TransformNode("trap-jaw", this.scene);
      jaw.parent = side;
      trap.jaws.push(jaw);
    }
    if (!this.assets) return trap;
    void Promise.all(TRAP_FILES.map((file) => this.assets!.prop(file))).then(([base, jaw]) => {
      if (this.disposed || root.isDisposed()) return;
      if (base) trap.props.push(base.place(root, TRAP.base));
      if (jaw) for (const node of trap.jaws) trap.props.push(jaw.place(node, TRAP.jaw));
    });
    if (age < 1) this.sounds?.({ sound: "piegePose", volume: mine ? 0.8 : 0.5 }, root.position);
    return trap;
  }

  onAbility(abilityId: string, caster: CraftActor | undefined, target: CraftActor | undefined) {
    if (!caster || !target || !TRAP_SPELLS.has(abilityId)) return;
    const gun = (side: "l" | "r") => () => (caster.root.isDisposed() ? null : (caster.muzzle(side, target.root) ?? caster.handPosition(new Vector3())));
    switch (abilityId) {
      case "poisonBolt": {
        const release = getAbility("poisonBolt")?.bolt?.release ?? 0.12;
        this.quarrels.shoot(gun("l"), target.root, caster.sessionId, release, 0, MARKSMAN_SHOT_SPEED);
        this.later.in(release, () => {
          const from = gun("l")();
          if (!from || target.root.isDisposed()) return;
          const end = () => (target.root.isDisposed() ? null : frontOf(target, from));
          const flight = Math.max(0.05, autoShotFlight(Vector3.Distance(from, chestOf(target)), MARKSMAN_SHOT_SPEED));
          this.bolts.streak("venin", from, end()!, flight, { width: 0.34, tail: 0.5, fade: 0.25, follow: end });
          this.later.in(flight, () => {
            const at = end();
            if (!at) return;
            this.bolts.burst("venin", at, Vector3.Up(), 1.1);
            this.bits.burst(WISP, at, 9, 3, 0.7, 0.5, { gravity: 3 });
          });
        });
        break;
      }
      case "handsUp":
        this.sounds?.({ sound: "chienArme", volume: 1 }, caster.root.position);
        break;
      case "handsUpShot": {
        const from = gun("r")();
        if (!from) return;
        const aim = chestOf(target).subtractInPlace(from);
        const gap = aim.length();
        if (gap > 1e-3) this.powder.blast(from, aim.scaleInPlace(1 / gap), gap, 0.8);
        this.sounds?.({ sound: "tromblon", volume: 1.3 }, from);
        break;
      }
      case "gunButt": {
        // (Where it stood: the blow sends it flying at once.)
        const at = frontOf(target, chestOf(caster));
        const way = at.subtract(chestOf(caster)).normalize();
        this.later.in(0.08, () => {
          this.bolts.burst("acier", at, way, 1.6);
          this.powder.strike(at, way, 8, 4, 1.1);
          this.sounds?.({ sound: "crosse", volume: 1.1 }, at);
        });
        break;
      }
      case "wolfTrapSnap":
        this.snap(caster, target);
        break;
      case "thievingRaven":
        this.release(caster, target);
        break;
      case "ravenTheft": {
        const raven = this.ravens.get(ravenOf(caster, target));
        if (!raven) return;
        raven.master = caster;
        if (raven.swoop) return;
        raven.swoop = { from: raven.at.clone(), age: 0, time: Math.min(0.5, Math.max(RAVEN.takes, Vector3.Distance(raven.at, chestOf(target)) / 25)) };
        // (Even if it was giving up.)
        raven.gone = -1;
        break;
      }
    }
  }

  private snap(owner: CraftActor, caught: CraftActor) {
    const at = caught.root.getAbsolutePosition();
    let nearest: Trap | null = null;
    let gap = TRAP.near;
    for (const trap of this.traps.values()) {
      const far = Math.hypot(trap.root.position.x - at.x, trap.root.position.z - at.z);
      if (trap.owner !== owner.sessionId || trap.shut >= 0 || far > gap) continue;
      nearest = trap;
      gap = far;
    }
    if (nearest) {
      nearest.shut = 0;
      nearest.root.position.set(at.x, this.heightAt(at.x, at.z), at.z);
    }
    const foot = at.add(new Vector3(0, 0.35, 0));
    this.bolts.burst("acier", foot, Vector3.Up(), 1.2);
    this.powder.strike(foot, Vector3.Down(), 10, 3, 1);
    this.sounds?.({ sound: "piegeClaque", volume: 1.2 }, foot);
  }

  private release(master: CraftActor, target: CraftActor) {
    const id = ravenOf(master, target);
    const known = this.ravens.get(id);
    if (known) this.dropRaven(id, known);
    const birds = (this.birds ??= this.makeBird());
    const root = new TransformNode("raven", this.scene);
    root.scaling.setAll(RAVEN_SIZE);
    const copy = (mesh: Mesh, parent: TransformNode) => {
      const one = mesh.createInstance(mesh.name);
      one.parent = parent;
      one.isPickable = false;
    };
    copy(birds.body, root);
    copy(birds.eyes, root);
    const wings = [1, -1].map((side) => {
      const wing = new TransformNode("raven-wing", this.scene);
      wing.parent = root;
      wing.position.set(0.05 * side, 0.03, 0.02);
      wing.scaling.x = side;
      copy(birds.wing, wing);
      return wing;
    });
    const at = chestOf(master).addInPlaceFromFloats(0, 0.7, 0);
    const bolt = getAbility("thievingRaven")?.bolt;
    const lands = bolt ? boltTime(bolt, Vector3.Distance(master.root.getAbsolutePosition(), target.root.getAbsolutePosition())) : 0;
    root.position.copyFrom(at);
    this.ravens.set(id, { root, wings, target, master, prey: target.root.getAbsolutePosition().clone(), from: at.clone(), at, way: target.root.getAbsolutePosition().subtract(at).normalize(), age: 0, clock: -lands, lands, lasts: 6, blows: 0, told: -1, behind: 0, swoop: null, gone: -1, loot: false, seed: Math.random() * 6, fold: 0 });
    this.sounds?.({ sound: "corbeau", volume: 1 }, at);
  }

  // A raven in flat facets: a body like a spindle, a wedge of a beak and of a tail, two wings with ragged fingers.
  private makeBird() {
    const dark = (this.feathers = new StandardMaterial("raven", this.scene));
    dark.diffuseColor = new Color3(0.13, 0.12, 0.2);
    dark.emissiveColor = new Color3(0.05, 0.06, 0.1);
    dark.specularColor = new Color3(0.16, 0.24, 0.3);
    dark.backFaceCulling = false;
    const lit = (this.eye = new StandardMaterial("raven-eye", this.scene));
    lit.disableLighting = true;
    lit.emissiveColor = JADE;
    const make = (name: string, points: number[][], faces: number[][], material: StandardMaterial) => {
      const positions: number[] = [];
      const indices: number[] = [];
      for (const face of faces) for (const corner of face) {
        indices.push(positions.length / 3);
        positions.push(...points[corner]);
      }
      const normals: number[] = [];
      VertexData.ComputeNormals(positions, indices, normals);
      const data = new VertexData();
      Object.assign(data, { positions, indices, normals });
      const mesh = new Mesh(name, this.scene);
      data.applyToMesh(mesh);
      mesh.material = material;
      mesh.isPickable = false;
      // (Only its copies are seen.)
      mesh.isVisible = false;
      return mesh;
    };
    const spindle = [[0, 0.01, 0.62], [0, 0.11, 0.36], [0.085, 0.03, 0.34], [0, -0.06, 0.34], [-0.085, 0.03, 0.34], [0, 0.1, 0.05], [0.13, 0, 0.02], [0, -0.13, 0.02], [-0.13, 0, 0.02], [0, 0.03, -0.34], [0.05, 0, -0.34], [-0.05, 0, -0.34], [0.2, 0.01, -0.72], [0.07, 0.02, -0.8], [-0.07, 0.02, -0.8], [-0.2, 0.01, -0.72]];
    const skin = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [1, 5, 2], [2, 5, 6], [2, 6, 3], [3, 6, 7], [3, 7, 8], [3, 8, 4], [4, 8, 5], [4, 5, 1], [5, 9, 6], [6, 9, 10], [6, 10, 7], [7, 10, 11], [7, 11, 8], [8, 11, 9], [8, 9, 5], [10, 12, 13], [10, 13, 9], [9, 13, 14], [9, 14, 11], [11, 14, 15]];
    const wing = [[0, 0, 0.2], [0, 0, -0.2], [0.42, 0.03, 0.27], [0.4, 0.02, -0.26], [0.86, 0.02, 0.12], [0.95, 0, -0.1], [0.8, 0, -0.28], [0.6, 0, -0.36], [0.62, 0.02, 0.02], [0.22, 0, -0.33]];
    const fan = [[0, 2, 1], [1, 2, 3], [2, 8, 3], [2, 4, 8], [4, 5, 8], [8, 6, 3], [8, 5, 6], [3, 6, 7], [1, 3, 9]];
    const spot = (x: number) => [[x, 0.06, 0.45], [x, 0.03, 0.42], [x, 0.065, 0.4]];
    return { body: make("raven-body", spindle, skin, dark), wing: make("raven-feathers", wing, fan, dark), eyes: make("raven-eyes", [...spot(0.062), ...spot(-0.062)], [[0, 1, 2], [3, 5, 4]], lit) };
  }

  update(dt: number, actors: Iterable<CraftActor>) {
    this.time += dt;
    this.later.update(dt);
    this.sights.begin();
    this.venom.begin();
    this.byId.clear();
    for (const actor of actors) this.byId.set(actor.sessionId, actor);
    for (const actor of this.byId.values()) {
      if (!actor.isAlive) continue;
      if (effectOf(actor, "venom")) this.drip(actor);
      const held = effectOf(actor, "heldUp");
      const gunman = held?.source ? this.byId.get(held.source) : undefined;
      if (held && gunman?.isAlive) this.aimAt(gunman, actor, held);
    }
    for (const [id, trap] of this.traps) this.updateTrap(id, trap, dt);
    for (const [id, raven] of this.ravens) this.fly(id, raven, dt);
    this.bits.draw(dt, this.venom);
    this.venom.flush(this.time);
    if (this.warming.on) this.sights.warm();
    else this.sights.flush(this.time);
  }

  // At gunpoint: the sight closes in on the chest, redder as the time runs out.
  private aimAt(gunman: CraftActor, prey: CraftActor, held: { remaining: number; duration: number }) {
    const from = gunman.muzzle("r", prey.root) ?? gunman.handPosition(new Vector3());
    const at = frontOf(prey, from, 0.6);
    const { back } = this.sights;
    const gone = held.duration > 0 ? 1 - held.remaining / held.duration : 0;
    const closes = Math.max(0, 1 - gone * 8);
    const size = 1.5 + 1.6 * closes + 0.05 * Math.sin(this.time * 9);
    this.sights.along(1, from, at, 0.13, 0.95, 0.3, 0);
    this.sights.facing(0, at.x + back.x * 0.5, at.y + back.y * 0.5, at.z + back.z * 0.5, size, size, closes * 1.6, 1 - 0.5 * closes, 0.3 + 0.7 * gone, 0);
  }

  // Poisoned: sickly vapours rise, drops fall.
  private drip(actor: CraftActor) {
    const at = actor.root.getAbsolutePosition();
    for (let i = 0; i < 6; i++) {
      const t = (this.time * 0.7 + i / 6) % 1;
      const angle = i * 2.4 + this.time * 0.6;
      this.venom.facing(WISP, at.x + Math.sin(angle) * 0.75, at.y + 0.5 + 1.7 * t, at.z + Math.cos(angle) * 0.75, 0.45 + 0.4 * t, 0.45 + 0.4 * t, angle, 0.9 * Math.sin(Math.PI * t), 0, i);
      const drop = (this.time * 1.3 + i * 0.37) % 1;
      this.venom.facing(SPARK, at.x + Math.sin(angle * 1.7) * 0.34, at.y + 1.2 - 1.2 * drop * drop, at.z + Math.cos(angle * 1.7) * 0.34, 0.1, 0.2, 0, 1 - drop, 0.2, i);
    }
  }

  private updateTrap(id: string, trap: Trap, dt: number) {
    trap.age += dt;
    const { root } = trap;
    // (Its enemies lose sight of it once it is ready, unless it has just caught someone.)
    const hides = !trap.mine && trap.shut < 0;
    root.setEnabled(!hides || trap.age < trap.arms);
    let open = 1 - 0.65 * Math.max(0, 1 - trap.age / Math.max(0.1, trap.arms * 0.6));
    if (trap.shut >= 0) {
      trap.shut += dt;
      open = Math.max(0, 1 - trap.shut / TRAP.snaps);
    }
    for (const jaw of trap.jaws) jaw.rotation.x = -(TRAP.open + (TRAP.shut - TRAP.open) * (1 - open));
    if (hides && trap.age < trap.arms) root.position.y = this.heightAt(root.position.x, root.position.z) - 0.28 * (trap.age / trap.arms) ** 3;
    if (trap.gone < 0) return;
    trap.gone += dt;
    const sunk = Math.max(0, (trap.gone - (trap.shut >= 0 ? TRAP.stays + 0.9 : 0)) / TRAP.sinks);
    root.position.y = this.heightAt(root.position.x, root.position.z) - sunk * 0.5;
    if (sunk >= 1) this.dropTrap(id, trap);
  }

  private dropTrap(id: string, trap: Trap) {
    for (const prop of trap.props) prop.dispose();
    trap.root.dispose();
    this.traps.delete(id);
  }

  private fly(id: string, raven: Raven, dt: number) {
    raven.age += dt;
    const { target, at, way, swoop } = raven;
    const before = at.clone();
    if (raven.gone < 0) {
      const lost = target.root.isDisposed();
      const held = lost ? undefined : [...target.state.effects].find((e) => e.kind === "raven" && e.source === raven.master?.sessionId);
      raven.clock += dt;
      if (held) {
        // (On the time of the server, without a jerk.)
        raven.lasts = Math.round(held.duration);
        // (Only what it has just told: between two words of it, late on a bad line, the flight goes on by itself. Just sent,
        // that of the raven before may still be there.)
        const told = held.duration - held.remaining;
        if (told !== raven.told && (raven.told >= 0 || told < raven.clock + 0.6 || raven.clock > 1)) {
          raven.behind = told - raven.clock;
          raven.told = told;
        }
        const caught = raven.behind * (1 - Math.exp(-dt * 4));
        raven.clock += caught;
        raven.behind -= caught;
      }
      // (Hidden, it is looked for where it was last seen.)
      if (!lost && !target.unseen) Vector3.LerpToRef(raven.prey, target.root.getAbsolutePosition(), 1 - Math.exp(-dt * 22), raven.prey);
      // Its effect is over, or its prey dead: it leaves, its stoop ended if it is its last blow or the one that kills.
      const stoops = raven.clock > FLIGHT.arrives && raven.clock % 1 >= STOOPS;
      const over = !held && raven.clock > (raven.told >= 0 ? 0 : 0.9) && !(stoops && raven.clock > raven.lasts - 1);
      if (swoop) {
        swoop.age += dt;
        const t = Math.min(1, swoop.age / swoop.time);
        Vector3.LerpToRef(swoop.from, raven.prey.add(new Vector3(0, FLIGHT.strikes, 0)), t * t, at);
        if (t >= 1) {
          raven.loot = true;
          raven.gone = 0;
          this.bolts.burst("ambre", at.clone(), Vector3.Up(), 1.2);
          this.sounds?.({ sound: "corbeau", volume: 1, rate: 1.15 }, at);
        }
      } else {
        const place = ravenPlace(Math.max(raven.clock, FLIGHT.arrives), raven.seed);
        at.set(raven.prey.x + place.x, raven.prey.y + place.y, raven.prey.z + place.z);
        if (raven.clock < FLIGHT.arrives) {
          const t = Math.max(0, raven.clock + raven.lands) / (raven.lands + FLIGHT.arrives);
          Vector3.LerpToRef(raven.from, at, t * (2 - t), at);
        }
        // (Each blow once, even if the clock is put back a little.)
        if (Math.floor(raven.clock) > raven.blows) {
          raven.blows = Math.floor(raven.clock);
          if (!lost && !target.unseen) this.peck(before, at);
        }
        if (lost || (target.isAlive ? over : !stoops)) raven.gone = 0;
      }
    } else {
      raven.gone += dt;
      const goal = new Vector3();
      const home = raven.loot && raven.master && !raven.master.root.isDisposed() ? raven.master.root.getAbsolutePosition() : null;
      if (home) {
        goal.copyFrom(home).addInPlaceFromFloats(0, 1.7, 0);
        if (Vector3.DistanceSquared(goal, at) < 0.6 || raven.gone > 2) {
          this.bolts.burst("ambre", at.clone(), Vector3.Up(), 1);
          return this.dropRaven(id, raven);
        }
      } else {
        goal.copyFrom(at).addInPlaceFromFloats(way.x * 8, 7, way.z * 8);
        if (raven.gone > RAVEN.leaves) return this.dropRaven(id, raven);
      }
      Vector3.LerpToRef(at, goal, 1 - Math.exp(-dt * (home ? 11 : 4.5)), at);
    }
    const moved = at.subtract(before);
    if (moved.lengthSquared() > 1e-6) Vector3.LerpToRef(way, moved.normalize(), 1 - Math.exp(-dt * 20), way);
    const { root } = raven;
    root.position.copyFrom(at);
    root.rotation.y = Math.atan2(way.x, way.z);
    root.rotation.x = -Math.asin(Math.max(-1, Math.min(1, way.y))) * 0.9;
    const scale = raven.gone >= 0 && !raven.loot ? Math.max(0.05, 1 - raven.gone / RAVEN.leaves) : 1;
    root.scaling.setAll(RAVEN_SIZE * scale);
    // It beats as it climbs, glides as it circles, and folds its wings back to stoop.
    const t = raven.clock % 1;
    const fold = raven.gone < 0 && (swoop || (raven.clock > FLIGHT.arrives && t >= STOOPS)) ? 1 : 0;
    raven.fold += (fold - raven.fold) * (1 - Math.exp(-dt * 25));
    const beat = (Math.sin(raven.age * 21) * 0.85 + 0.15) * (1 - raven.fold) + 0.35 * raven.fold;
    raven.wings[0].rotation.set(0, 1.05 * raven.fold, beat);
    raven.wings[1].rotation.set(0, -1.05 * raven.fold, -beat);
    if (raven.loot && raven.gone >= 0) this.shine(at);
  }

  // Its blow: the air it cut, and a claw's worth of sparks.
  private peck(from: Vector3, at: Vector3) {
    const way = at.subtract(from).normalize();
    this.bolts.streak("acier", at.subtract(way.scale(2.2)), at.clone(), 0.06, { width: 0.3, tail: 1, fade: 0.22, light: false });
    this.bolts.burst("acier", at.clone(), way, 0.9);
    this.sounds?.({ sound: "corbeau", volume: 0.35, rate: 1.25 }, at);
  }

  // What it carries home shines under it.
  private shine(at: Vector3) {
    if (Math.random() < 0.5) this.bolts.streak("ambre", at.clone(), at.add(new Vector3(0, -0.35, 0)), 0.05, { width: 0.3, tail: 1, fade: 0.2, light: false });
  }

  private dropRaven(id: string, raven: Raven) {
    raven.root.dispose();
    if (this.ravens.get(id) === raven) this.ravens.delete(id);
  }

  lights(out: SpellLight[]) {
    for (const raven of this.ravens.values()) if (raven.loot) out.push({ x: raven.at.x, y: raven.at.y, z: raven.at.z, radius: 3, intensity: 0.8, color: GOLD });
    for (const actor of this.byId.values()) {
      if (!actor.isAlive || actor.root.isDisposed()) continue;
      const poisoned = !!effectOf(actor, "venom");
      if (!poisoned && !effectOf(actor, "heldUp")) continue;
      const p = actor.root.getAbsolutePosition();
      out.push({ x: p.x, y: p.y + 1, z: p.z, radius: 2.6, intensity: 0.35, color: poisoned ? VENOM : JADE });
    }
  }

  clear() {
    this.later.clear();
    this.bits.clear();
    this.sights.clear();
    this.venom.clear();
    this.byId.clear();
    for (const [id, trap] of this.traps) this.dropTrap(id, trap);
    for (const [id, raven] of this.ravens) this.dropRaven(id, raven);
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.sights.dispose();
    this.venom.dispose();
    if (this.birds) for (const mesh of Object.values(this.birds)) mesh.dispose();
    this.feathers?.dispose();
    this.eye?.dispose();
  }
}
