import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { autoShotFlight, canSee, terrainHeight, type WallLine } from "@arena/shared";
import { TALL } from "../flames";
import { campPalette, easedProgress, type BoltFx } from "./boltFx";
import { CAMP_EDGES } from "./meleeFx";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import { IceShards } from "./iceShards";
import type { SpellLight } from "./spellLights";
import { twin, type Rehearsal } from "./rehearsal";

// The Arcanist's Fireball (ability "firebolt", 2026-12-20), drawn in the style of the casters' bolt
// (direction-artistique-sorts.md) out of its bricks (BoltFx: head, flame, halo, ribbon, star and puffs), a big ball of
// fire where the basic attack is a small spiral bolt:
// - the charge: during the 1.5 s cast a white ball swells in the right hand in a gold halo, fine glowing sparks flung
//   out of it; it draws in just before the release; its light is on the caster;
// - the release: tongues of fire and a star burst forward out of the hands, and the head leaves drawn out along its
//   flight, fast at first; a small white ball stays in the hands until it lands;
// - the flight (redrawn after Candellum's fireball, 2026-12-20): a teardrop of flame, a pale yellow head drawn out into
//   a gold flame and an orange one behind it, a long snaking ribbon back to the hands that lingers a moment, and round
//   glowing motes left along the way, drifting;
// - the impact, in front of the target: a big shell of fire (orange, its rim bright) swelling around the point of
//   impact, flat flakes of flame flung out of it and tumbling, a small star, a ring on the ground, and a strong short
//   light.
// The ball flies as long as on the server (AbilityDef.bolt, 30 m/s): it lands as the damage comes.
//
// The Frost Bolt (2026-12-30) flies the same way (HURLED.frostbolt): a lance of ice forms in the same hand, with the
// same gesture (the designer, 2026-12-30), spins as it flies on a thin winding ribbon of frost, and breaks on its
// target: spikes, splinters that bounce on the ground, a cloud of frost (iceShards.ts).

// The spells this module draws whole (SpellEffects.play leaves them out), and the casts whose hand glow is its own.
export const FIREBALL_SPELLS = new Set(["firebolt", "frostbolt"]);

// Its colors (keys of BoltFx's palettes): orange for the body and the ribbon, red for the tongues licking back, gold
// for the head (its heart is near white).
export const FIREBALL_PALETTES: Record<string, Color3> = {
  feu: new Color3(1, 0.5, 0.12),
  feuRouge: new Color3(1, 0.24, 0.05),
  feuCoeur: new Color3(1, 0.78, 0.32),
  // The charge in the hands: a white ball, barely warm.
  feuBlanc: new Color3(1, 0.93, 0.8),
  // The Frost Bolt: its ribbon and light, its deep edge, its heart.
  givre: new Color3(0.32, 0.72, 1),
  givreProfond: new Color3(0.12, 0.38, 1),
  givreCoeur: new Color3(0.72, 0.93, 1),
};

// What sets a hurled spell apart. body, deep, core, white: its palettes. ice: a lance of ice in place of the ball of fire.
interface Hurled {
  spell: string;
  ice: boolean;
  body: string;
  deep: string;
  core: string;
  white: string;
  // Sizes against the Fireball's: the charge, the halo of the head, its flames.
  charge: number;
  halo: number;
  flame: number;
  // The small ball kept in the hand until it lands (0: none).
  held: number;
  ribbon: { width: number; length: number; hold: number; fade: number };
  wave: { width: number; step: number; speed: number };
  // Times the Fireball's light.
  light: number;
  ring: number;
}

// What it needs of a character (PlayerVisual; HolyActor has it all).
export interface FireballActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  hasEffect?(kind: "parasol" | "batSwarm"): boolean;
  // 0: Dawn, 1: Dusk (the edges of its fire, see campPalette).
  camp: number;
  // castSeq: number of the cast (one more at each cast started).
  state: { castAbility: string; castElapsed: number; castDuration: number; castSeq: number };
  // A hand: the free one, or the one that holds the staff.
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
}

// The charge in the right hand (decided 2026-12-20: no pointed flames, a white ball and fine sparks). Size 1: a ball
// CORE_SIZE wide. It grows to CHARGE_PEAK of the cast, draws in to CHARGE_KEPT for the release, and once thrown a small
// ball (HELD) stays until the ball lands, out in HAND_OUT.
const CORE_SIZE = 0.6;
const CHARGE_PEAK = 0.82;
const CHARGE_KEPT = 0.82;
const CHARGE_FORWARD = 0.12;
const CHARGE_HALO = 1.8;
const HELD = 0.42;
const HAND_OUT = 0.25;
// Sparks off the charge: one every SPARK_EVERY seconds at full size, a fine glowing line flung SPARK.reach meters out
// of the ball in SPARK.run seconds, SPARK.width wide.
const SPARK_EVERY = 0.06;
const SPARK = { reach: 0.75, run: 0.16, width: 0.05, fade: 0.08 };
// The flight: its momentum (see easedProgress), the head (m) and its halo, drawn out STRETCH times at the release and
// round again after STRETCH_TIME; the flames behind it; the ribbon (width, length).
const EASE = 0.75;
// The head is a teardrop: HEAD_SIZE across, HEAD_LONG times longer along its flight.
const HEAD_SIZE = 0.6;
const HEAD_LONG = 1.6;
const HEAD_HALO = 2.4;
const STRETCH = 2.2;
const STRETCH_TIME = 0.1;
// Its flame: gold out of the head, orange around it and longer.
const COMET = { width: 0.62, length: 1.9 };
const OUTER = { width: 0.85, length: 2.7 };
// The snaking ribbon: width at the head, how far back it reaches, how long it lingers then fades, its sway.
const RIBBON = { width: 1.25, length: 14, hold: 0.12, fade: 0.38 };
const RIBBON_WAVE = { width: 0.5, step: 3.4, speed: 10 };
// (Frost: shorter, livelier curls than the fire's.)
const FROST_WAVE = { width: 0.42, step: 2.6, speed: 13 };
// Motes left along the way: one every MOTE_EVERY seconds, drifting up, glowing, then going out.
const MOTE_EVERY = 0.022;
const MOTE = { size: 0.17, life: 0.75, rise: 0.6 };
const MOTE_KIND = { size: MOTE.size, life: MOTE.life, gravity: -0.4, drag: 1.5 };
// The impact: how far in front of the target, the bolt's star (scale), the shell of fire and its flakes (below), the
// halo's flash (size, seconds), the ring on the ground (size, seconds).
const IMPACT_FRONT = 0.6;
// How far in front of the Dawn Blade her open umbrellas stand (m).
const UMBRELLA_FRONT = 0.95;
// A ball that reaches her open umbrellas waits there this long at most (s) for the server to say that they stop it.
const UMBRELLA_WAIT = 0.15;
// One that looks lost as it arrives waits this long (s) before it goes out: the server may say just after that it hit.
const LOST_WAIT = 0.1;
const BURST = 1.3;
// The shell: its diameter (m) when swollen, how long it takes to swell, then to fade while growing a little more.
const SHELL = { size: 2.8, swell: 0.1, fade: 0.34, grow: 1.18 };
// The flakes: how many, their size (m), speed (m/s), spin (rad/s), seconds.
const FLAKES = { count: 16, size: 0.42, speed: 6, spin: 9, life: 0.6 };
const FLASH_HALO = { size: 4.2, time: 0.22 };
const RING = { size: 5.5, life: 0.5 };
const MARK_LIFT = 0.04;
// Embers: size (m), seconds, fall (m/s²).
const EMBER: EmberKind = { size: 0.11, life: 0.45, gravity: 6, drag: 2.5 };
type EmberKind = { size: number; life: number; gravity: number; drag: number };

// Light: the charge (reach and strength at full size), the head in flight, the impact's flash.
const CHARGE_LIGHT = { radius: 4.5, intensity: 1.3 };
const HEAD_LIGHT = { radius: 6, intensity: 1.6 };
const IMPACT_LIGHT = { radius: 8.5, intensity: 3, time: 0.45 };

const HURLED: Hurled[] = [
  { spell: "firebolt", ice: false, body: "feu", deep: "feuRouge", core: "feuCoeur", white: "feuBlanc", charge: 1, halo: 1, flame: 1, held: HELD, ribbon: RIBBON, wave: RIBBON_WAVE, light: 1, ring: RING.size },
  { spell: "frostbolt", ice: true, body: "givre", deep: "givreProfond", core: "givreCoeur", white: "givreCoeur", charge: 0.85, halo: 0.85, flame: 0.6, held: 0, ribbon: { width: 0.8, length: 9, hold: 0.1, fade: 0.35 }, wave: FROST_WAVE, light: 0.3, ring: 4 },
];
// The lance of ice: its length (m) and thickness against its length, how fast it spins (rad/s).
// ahead, up: where it forms from the hand (m), clear of the hat seen from above.
const LANCE = { length: 1.7, thick: 1.15, spin: 14, ahead: 0.75, up: 0.15 };

const UP = Vector3.UpReadOnly;
const FORWARD = new Vector3(0, 0, 1);

interface Charge {
  actor: FireballActor;
  castSeq: number;
  core: Mesh;
  halo: Mesh;
  size: number;
  at: Vector3;
  // The ball left (null: still charging); the shot it waits for (a small ball stays in the hands until it lands).
  thrown: Shot | null;
  // Seconds since it started going out.
  out: number;
  spark: number;
  dropped: boolean;
}

interface Shot {
  caster: FireballActor;
  // Its trail, to cut it short.
  ribbon?: ReturnType<BoltFx["streak"]>;
  target: FireballActor;
  // Seconds it flies.
  flight: number;
  age: number;
  from: Vector3;
  to: Vector3;
  direction: Vector3;
  head: Mesh;
  halo: Mesh;
  comet: Mesh;
  outer: Mesh;
  mote: number;
  landed: boolean;
  // The server says that it hit: nothing holds it any more.
  through: boolean;
  // Told as it bursts on its target (not when it is lost, or stopped by umbrellas).
  onLand: (() => void) | null;
}

interface Ember {
  mesh: Mesh;
  velocity: Vector3;
  age: number;
  life: number;
  size: number;
  // Falls (a spark), or drifts (a mote, after Candellum: it hangs in the air and goes out).
  gravity: number;
  drag: number;
}

// The shell of fire of an impact, its flash of halo, and its flakes.
interface Bloom {
  age: number;
  // (None for the ice.)
  shell: Mesh | null;
  halo: Mesh;
  center: Vector3;
}

interface Flake {
  mesh: Mesh;
  velocity: Vector3;
  axis: Vector3;
  age: number;
  life: number;
  size: number;
}

interface Ring {
  mark: FxMark;
  age: number;
}

interface Flash {
  at: Vector3;
  age: number;
}

// All of them, driven as one.
export class FireballFx {
  private spells: HurledFx[];

  constructor(scene: Scene, bolts: BoltFx, marks: FxMarks, heightAt: (x: number, z: number) => number = terrainHeight) {
    this.spells = HURLED.map((look) => new HurledFx(scene, bolts, marks, look, heightAt));
  }

  rehearsals(): (() => Rehearsal)[] {
    return this.spells.map((spell) => () => spell.rehearse());
  }

  // The Builder's pillars standing: they cut the sight.
  set pillars(read: () => readonly WallLine[]) {
    for (const spell of this.spells) spell.pillars = read;
  }

  // Slow motion (the animation lab's ×4).
  set timeScale(scale: number) {
    for (const spell of this.spells) spell.timeScale = scale;
  }

  update(dt: number, actors: Iterable<FireballActor>) {
    // (Gone through twice: the game gives an iterator, spent after one.)
    const all = [...actors];
    for (const spell of this.spells) spell.update(dt, all);
  }

  // What to do as the next one thrown bursts on its target (see onAbility).
  whenNextLands(abilityId: string, run: () => void) {
    this.of(abilityId)?.whenNextLands(run);
  }

  onAbility(abilityId: string, caster: FireballActor | undefined, target: FireballActor | undefined) {
    this.of(abilityId)?.onAbility(caster, target);
  }

  onHit(abilityId: string, caster: FireballActor | undefined, target: FireballActor | undefined) {
    this.of(abilityId)?.onHit(caster, target);
  }

  onParried(abilityId: string, caster: FireballActor | undefined, blade: FireballActor | undefined) {
    this.of(abilityId)?.onParried(caster, blade);
  }

  // Lost on a planted umbrella, here.
  onSheltered(abilityId: string, caster: FireballActor | undefined, target: FireballActor | undefined, at: Vector3) {
    this.of(abilityId)?.onSheltered(caster, target, at);
  }

  lights(out: SpellLight[]) {
    for (const spell of this.spells) spell.lights(out);
  }

  clear() {
    for (const spell of this.spells) spell.clear();
  }

  dispose() {
    for (const spell of this.spells) spell.dispose();
  }

  private of(abilityId: string): HurledFx | undefined {
    return this.spells.find((spell) => spell.look.spell === abilityId);
  }
}

class HurledFx {
  private ice: IceShards | null;
  private charges = new Map<string, Charge>();
  // The casts already thrown, by caster (the "ability" message comes before the patch that ends the cast).
  private thrown = new Map<string, number>();
  private shots: Shot[] = [];
  private embers: Ember[] = [];
  private blooms: Bloom[] = [];
  private flakes: Flake[] = [];
  // Meshes of the shells and flakes, kept for the next impacts.
  private freeShells: Mesh[] = [];
  private freeFlakes: Mesh[] = [];
  private shellMaterial: ShaderMaterial | null = null;
  private turn = new Quaternion();
  // Torn down: late events and frames do nothing (they would make meshes nothing disposes).
  private disposed = false;
  // The first shell and flake, made (and their shaders compiled) at the first cast: the others are their clones.
  private baseShell: Mesh | null = null;
  private baseFlake: Mesh | null = null;
  private flakeMaterial: ShaderMaterial | null = null;
  private rings: Ring[] = [];
  private flashes: Flash[] = [];
  private time = 0;
  private readonly other = new Vector3();
  private readonly side = new Vector3();
  private readonly lift = new Vector3();
  private readonly aim = new Vector3();
  private readonly back = new Vector3();

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
    readonly look: Hurled,
    heightAt: (x: number, z: number) => number,
  ) {
    this.ice = look.ice ? new IceShards(scene, heightAt) : null;
  }

  timeScale = 1;

  // Each frame: the charges follow the casts, the balls fly.
  update(dt: number, actors: Iterable<FireballActor>) {
    if (this.disposed) return;
    dt *= this.timeScale;
    this.time += dt;
    this.ice?.update(dt);
    this.updateCharges(dt, actors);
    for (let i = this.shots.length - 1; i >= 0; i--) this.updateShot(this.shots[i], dt);
    for (let i = this.embers.length - 1; i >= 0; i--) this.updateEmber(this.embers[i], dt);
    for (let i = this.blooms.length - 1; i >= 0; i--) this.updateBloom(this.blooms[i], dt);
    for (let i = this.flakes.length - 1; i >= 0; i--) this.updateFlake(this.flakes[i], dt);
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.age += dt;
      if (ring.age >= RING.life) {
        this.marks.give(ring.mark);
        this.rings.splice(i, 1);
      } else ring.mark.material.setFloat("life", ring.age / RING.life);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].age += dt;
      if (this.flashes[i].age >= IMPACT_LIGHT.time) this.flashes.splice(i, 1);
    }
  }

  private nextLanding: (() => void) | null = null;
  whenNextLands(run: () => void) {
    this.nextLanding = run;
  }

  // A spell went off (the server's "ability" event): the Fireball leaves the caster's hands for its target.
  onAbility(caster: FireballActor | undefined, target: FireballActor | undefined) {
    const onLand = this.nextLanding;
    this.nextLanding = null;
    if (!caster || this.disposed) return;
    this.prepare();
    this.thrown.set(caster.sessionId, caster.state.castSeq);
    // Its charge, or one made at once (no cast seen).
    let charge = this.charges.get(caster.sessionId);
    if (!charge || charge.thrown) {
      charge = this.newCharge(caster);
      charge.size = CHARGE_KEPT;
      this.placeCharge(charge);
    }
    if (!target || target === caster || target.root.isDisposed()) {
      charge.out = 1e-3;
      return;
    }
    charge.thrown = this.throwBall(caster, target, this.leavingFrom(charge, target));
    charge.thrown.onLand = onLand;
  }

  // The ball hit (its damage came): it bursts now, umbrellas or not (from the side, they stop nothing).
  onHit(caster: FireballActor | undefined, target: FireballActor | undefined) {
    const shot = this.shots.find((s) => s.caster === caster && s.target === target && !s.through);
    if (shot) shot.through = true;
  }

  // A planted umbrella stops it on its way: it bursts there, small, its embers thrown back.
  onSheltered(caster: FireballActor | undefined, target: FireballActor | undefined, at: Vector3) {
    const shot = this.shots.find((s) => s.caster === caster && s.target === target);
    if (this.disposed || !shot) return;
    shot.landed = true;
    this.bolts.endStreak(shot.ribbon, at);
    this.bolts.burst(this.look.core, at, shot.direction, BURST * 0.8, !!this.ice);
    for (let i = 0; i < 9; i++) {
      const drift = shot.direction.scale(-1 - Math.random() * 3).addInPlaceFromFloats((Math.random() * 2 - 1) * 2, Math.random() * 2, (Math.random() * 2 - 1) * 2);
      this.ember(at, drift, 1);
    }
    this.dropShot(shot);
    this.shots.splice(this.shots.indexOf(shot), 1);
  }

  // The umbrellas of its target stop the last ball of this caster: it will fly back.
  onParried(caster: FireballActor | undefined, blade: FireballActor | undefined) {
    if (!caster || !blade) return;
    if (this.disposed || caster.root.isDisposed() || blade.root.isDisposed()) return;
    // The first one thrown: it is the one that arrives. (None: it has already burst on her.)
    const at = this.shots.findIndex((s) => s.caster === caster && s.target === blade);
    if (at >= 0) {
      this.shots[at].landed = true;
      this.dropShot(this.shots[at]);
      this.shots.splice(at, 1);
    }
    const from = this.chestOf(blade, new Vector3());
    const way = this.chestOf(caster, new Vector3()).subtract(from);
    const distance = way.length();
    if (distance > 1e-3) from.addInPlace(way.scaleInPlace(Math.min(UMBRELLA_FRONT, distance) / distance));
    this.throwBall(blade, caster, from);
  }

  // Where it leaves from: the charge; the lance forms further ahead, so against a target at arm's length it is held back
  // on this side of it (it would fly backwards).
  private leavingFrom(charge: Charge, target: FireballActor): Vector3 {
    const from = charge.at.clone();
    if (!this.ice) return from;
    const way = target.root.getAbsolutePosition().subtract(charge.actor.root.getAbsolutePosition());
    way.y = 0;
    const distance = way.length();
    if (distance < 1e-3) return this.chestOf(charge.actor, from);
    way.scaleInPlace(1 / distance);
    const ahead = Vector3.Dot(from.subtract(charge.actor.root.getAbsolutePosition()), way);
    return from.addInPlace(way.scale(Math.min(0, Math.max(0, distance - IMPACT_FRONT) - ahead)));
  }

  // The ball leaves a point for its target, in the colors of whoever throws it.
  private throwBall(caster: FireballActor, target: FireballActor, from: Vector3): Shot {
    const to = this.chestOf(target, new Vector3());
    const direction = to.subtract(from);
    if (direction.lengthSquared() < 1e-6) direction.copyFrom(FORWARD);
    direction.normalize();
    const flight = autoShotFlight(Vector3.Distance(caster.root.getAbsolutePosition(), target.root.getAbsolutePosition()));
    const shot: Shot = {
      caster,
      target,
      flight,
      age: 0,
      from,
      to,
      direction,
      head: this.ice ? this.ice.takeLance() : this.bolts.takePiece("head", this.look.core)!,
      halo: this.bolts.takePiece("halo", campPalette(this.look.body, caster.camp))!,
      comet: this.bolts.takePiece("flame", this.look.core)!,
      outer: this.bolts.takePiece("flame", this.look.body)!,
      mote: 0,
      landed: false,
      through: false,
      onLand: null,
    };
    this.shots.push(shot);
    // The push: tongues of fire and a star burst forward out of the hands; the ribbon leaves with the head.
    this.bolts.tonguesAt(this.look.body, from, direction);
    this.bolts.tonguesAt(this.look.deep, from, direction);
    this.bolts.burst(this.look.core, from.add(direction.scale(0.3)), direction, 0.6, false);
    const distance = Vector3.Distance(from, to);
    shot.ribbon = this.bolts.streak(campPalette(this.look.body, caster.camp), from, to, flight, {
      width: this.look.ribbon.width,
      tail: Math.min(1, this.look.ribbon.length / Math.max(distance, 0.01)),
      hold: this.look.ribbon.hold,
      fade: this.look.ribbon.fade,
      light: false,
      ease: EASE,
      wave: this.look.wave,
      follow: () => (target.root.isDisposed() ? null : this.chestOf(target, this.aim)),
    });
    this.updateShot(shot, 0);
    return shot;
  }

  // The light of the charges, the balls in flight and the impacts.
  lights(out: SpellLight[]) {
    const color = this.bolts.colorOf(this.look.body);
    if (!color) return;
    for (const charge of this.charges.values()) {
      if (charge.size <= 0.01) continue;
      const s = Math.min(1, charge.size);
      out.push({ x: charge.at.x, y: charge.at.y, z: charge.at.z, radius: CHARGE_LIGHT.radius * (0.6 + 0.4 * s), intensity: CHARGE_LIGHT.intensity * this.look.light * s, color });
    }
    for (const shot of this.shots) {
      if (shot.landed) continue;
      const p = shot.head.position;
      out.push({ x: p.x, y: p.y, z: p.z, radius: HEAD_LIGHT.radius, intensity: HEAD_LIGHT.intensity * this.look.light, color });
    }
    for (const flash of this.flashes) {
      const fade = 1 - flash.age / IMPACT_LIGHT.time;
      out.push({ x: flash.at.x, y: flash.at.y, z: flash.at.z, radius: IMPACT_LIGHT.radius, intensity: IMPACT_LIGHT.intensity * this.look.light * fade * fade, color });
    }
  }

  clear() {
    this.ice?.clear();
    for (const charge of this.charges.values()) this.dropCharge(charge);
    this.charges.clear();
    this.thrown.clear();
    for (const shot of this.shots) this.dropShot(shot);
    for (const ember of this.embers) this.bolts.givePiece(ember.mesh);
    for (const bloom of this.blooms) this.dropBloom(bloom);
    for (const flake of this.flakes) this.dropFlake(flake);
    this.flakes = [];
    for (const ring of this.rings) this.marks.give(ring.mark);
    this.shots = [];
    this.embers = [];
    this.blooms = [];
    this.rings = [];
    this.flashes = [];
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.ice?.dispose();
    // Clones share their geometry with the first: dispose them first, the first last.
    for (const mesh of [...this.freeShells, ...this.freeFlakes]) if (mesh !== this.baseShell && mesh !== this.baseFlake) mesh.dispose();
    this.baseShell?.dispose();
    this.baseFlake?.dispose();
    this.baseShell = null;
    this.baseFlake = null;
    this.freeShells = [];
    this.freeFlakes = [];
    this.shellMaterial?.dispose();
    this.flakeMaterial?.dispose();
    this.shellMaterial = null;
    this.flakeMaterial = null;
  }

  // --- The charge ---

  private updateCharges(dt: number, actors: Iterable<FireballActor>) {
    for (const actor of actors) {
      const { castAbility, castElapsed, castDuration, castSeq } = actor.state;
      const casting = actor.isAlive && actor.root.isEnabled() && castAbility === this.look.spell && castDuration > 0;
      let charge = this.charges.get(actor.sessionId);
      if (casting && this.thrown.get(actor.sessionId) !== castSeq) {
        // A new cast while the last ball is still out: the old ball goes, the new charge starts (newCharge).
        if (!charge || charge.thrown || charge.castSeq !== castSeq) {
          this.prepare();
          charge = this.newCharge(actor);
        }
        const share = Math.min(1, castElapsed / castDuration);
        const grow = Math.min(1, share / CHARGE_PEAK);
        charge.size = share < CHARGE_PEAK ? grow * grow * (3 - 2 * grow) : 1 - (1 - CHARGE_KEPT) * ((share - CHARGE_PEAK) / (1 - CHARGE_PEAK));
        charge.out = 0;
      }
    }
    for (const [id, charge] of this.charges) {
      const actor = charge.actor;
      const { castAbility, castSeq } = actor.state;
      const stillCast = actor.isAlive && castAbility === this.look.spell && castSeq === charge.castSeq;
      if (charge.thrown) {
        // Held small, throbbing, until the ball lands; then out.
        const kept = this.look.held * (1 + 0.15 * Math.sin(this.time * 24));
        if (charge.thrown.landed || !this.shots.includes(charge.thrown)) charge.out += dt;
        charge.size = kept * Math.max(0, 1 - charge.out / HAND_OUT);
      } else if (!stillCast || charge.out > 0) {
        // Cut short (interrupted, moved, dead): it goes out.
        charge.out += dt;
        charge.size = Math.max(0, charge.size - (dt / HAND_OUT) * CHARGE_KEPT);
      }
      if (charge.size <= 0 || actor.root.isDisposed()) {
        this.dropCharge(charge);
        this.charges.delete(id);
        continue;
      }
      this.placeCharge(charge);
      if (!charge.thrown && charge.size > 0.3 && (charge.spark -= dt) <= 0) {
        // A fine incandescent spark flung out of the ball, any way but down.
        charge.spark = SPARK_EVERY / charge.size;
        this.side.set(Math.random() * 2 - 1, Math.random() * 1.2 - 0.2, Math.random() * 2 - 1);
        if (this.side.lengthSquared() < 1e-4) this.side.set(0, 1, 0);
        this.side.normalize();
        const from = charge.at.add(this.side.scale(CORE_SIZE * charge.size * 0.45));
        const to = from.add(this.side.scale(SPARK.reach * (0.6 + Math.random() * 0.6)));
        this.bolts.streak(this.look.core, from, to, SPARK.run, { width: SPARK.width, tail: 0.6, fade: SPARK.fade, light: false, ease: 0.6 });
      }
    }
  }

  private newCharge(actor: FireballActor): Charge {
    const charge: Charge = {
      actor,
      castSeq: actor.state.castSeq,
      core: this.ice ? this.ice.takeLance() : this.bolts.takePiece("head", this.look.white)!,
      halo: this.bolts.takePiece("halo", campPalette(this.look.core, actor.camp))!,
      size: 0,
      at: new Vector3(),
      thrown: null,
      out: 0,
      spark: 0,
      dropped: false,
    };
    const old = this.charges.get(actor.sessionId);
    if (old) this.dropCharge(old);
    this.charges.set(actor.sessionId, charge);
    return charge;
  }

  // The ball in the right hand, a little in front of it: a white ball and its warm halo.
  private placeCharge(charge: Charge) {
    const actor = charge.actor;
    // The right hand (the staff's, free: the staff is on the back during the cast), where the ball is made and thrown
    // from (decided 2026-12-20, gesture KI_MagicAttackDirect1H01_R Load then Cast).
    actor.handPosition(charge.at, "staff");
    actor.root.getDirectionToRef(FORWARD, this.aim);
    this.aim.y = 0;
    if (this.aim.lengthSquared() > 1e-6) charge.at.addInPlace(this.aim.normalize().scaleInPlace((this.ice ? LANCE.ahead : CHARGE_FORWARD) * Math.min(1, charge.size)));
    if (this.ice) charge.at.y += LANCE.up * Math.min(1, charge.size);
    const size = charge.size;
    const throb = 1 + 0.06 * Math.sin(this.time * 19);
    const core = charge.core;
    core.position.copyFrom(charge.at);
    if (this.ice) {
      // The lance forms, spinning, already aimed ahead.
      this.spinAlong(core, this.aim.lengthSquared() > 1e-6 ? this.aim.normalize() : FORWARD);
      const long = LANCE.length * 0.75 * size;
      core.scaling.set(long * LANCE.thick, long, long * LANCE.thick);
    } else core.scaling.setAll(CORE_SIZE * size * throb);
    charge.halo.position.copyFrom(charge.at);
    charge.halo.scaling.setAll(CHARGE_HALO * this.look.charge * size * this.bolts.glow);
  }

  // Its pieces go back to the pool, once (they may already serve another charge after that).
  private dropCharge(charge: Charge) {
    if (charge.dropped) return;
    charge.dropped = true;
    this.giveHead(charge.core);
    this.bolts.givePiece(charge.halo);
  }

  // --- The flight ---

  private updateShot(shot: Shot, dt: number) {
    shot.age += dt;
    const target = shot.target;
    if (target.root.isDisposed()) {
      this.dropShot(shot);
      this.shots.splice(this.shots.indexOf(shot), 1);
      return;
    }
    this.chestOf(target, shot.to);
    shot.to.subtractToRef(shot.from, shot.direction);
    const distance = shot.direction.length();
    if (distance < 1e-3) shot.direction.copyFrom(FORWARD);
    else shot.direction.scaleInPlace(1 / distance);
    const share = shot.age / shot.flight;
    // Held on open umbrellas until the server says that it goes back (onParried), or that it went through.
    const sheltered = !shot.through && target.isAlive && !!target.hasEffect?.("parasol") && shot.age < shot.flight + UMBRELLA_WAIT;
    const ahead = Math.min(easedProgress(Math.min(1, share), EASE), sheltered ? Math.max(0, 1 - UMBRELLA_FRONT / Math.max(distance, 1e-3)) : 1);
    const lost = share >= 1 && !sheltered && this.isLost(shot);
    if (share >= 1 && !sheltered && !(lost && shot.age < shot.flight + LOST_WAIT)) {
      if (lost) this.fizzle(shot);
      else {
        this.land(shot, distance);
        shot.onLand?.();
      }
      shot.landed = true;
      this.dropShot(shot);
      this.shots.splice(this.shots.indexOf(shot), 1);
      return;
    }
    const head = shot.head;
    Vector3.LerpToRef(shot.from, shot.to, ahead, head.position);
    // The frame of the flight: its direction, two sides across it.
    const direction = shot.direction;
    Vector3.CrossToRef(direction, UP, this.side);
    if (this.side.lengthSquared() < 1e-4) this.side.set(1, 0, 0);
    this.side.normalize();
    Vector3.CrossToRef(this.side, direction, this.lift);
    direction.scaleToRef(-1, this.back);

    const stretch = 1 + (STRETCH - 1) * Math.max(0, 1 - shot.age / STRETCH_TIME);
    const pulse = 1 + 0.06 * Math.sin(this.time * 32);
    // The teardrop: the head drawn out along its flight, its flames behind it (gold inside, orange around).
    this.spinAlong(head, direction);
    if (this.ice) head.scaling.set(LANCE.length * LANCE.thick, LANCE.length * (1 + (stretch - 1) * 0.4), LANCE.length * LANCE.thick);
    else head.scaling.set(HEAD_SIZE * pulse, HEAD_SIZE * HEAD_LONG * pulse * stretch, HEAD_SIZE * pulse);
    shot.halo.position.copyFrom(head.position);
    shot.halo.scaling.setAll(HEAD_HALO * this.look.halo * pulse * this.bolts.glow);
    const flicker = 0.85 + 0.15 * Math.sin(this.time * 27);
    this.placeTail(shot.comet, head.position, COMET, pulse, stretch * flicker);
    this.placeTail(shot.outer, head.position, OUTER, pulse, stretch * flicker);
    // Motes left along the way: they hang in the air, drift up a little and go out.
    shot.mote -= dt;
    while (shot.mote <= 0) {
      shot.mote += MOTE_EVERY;
      this.other.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).scaleInPlace(HEAD_SIZE * 0.7).addInPlace(head.position);
      const drift = new Vector3((Math.random() * 2 - 1) * 0.5, MOTE.rise * (0.4 + Math.random()), (Math.random() * 2 - 1) * 0.5);
      this.ember(this.other, drift, 1, MOTE_KIND);
    }
  }

  pillars: () => readonly WallLine[] = () => [];

  // Lost as it arrives, like on the server: its caster or its target is dead, its target is a flock of bats or behind cover.
  private isLost(shot: Shot): boolean {
    const { caster, target } = shot;
    if (shot.through) return false;
    if (caster.root.isDisposed() || !caster.isAlive || !target.isAlive || target.hasEffect?.("batSwarm")) return true;
    return !canSee(caster.root.getAbsolutePosition(), target.root.getAbsolutePosition(), this.pillars());
  }

  // It goes out without a burst: a few embers carry on along its way.
  private fizzle(shot: Shot) {
    for (let i = 0; i < 9; i++) {
      const drift = shot.direction.scale(3 + Math.random() * 5).addInPlaceFromFloats((Math.random() * 2 - 1) * 1.4, Math.random() * 1.6, (Math.random() * 2 - 1) * 1.4);
      this.ember(shot.head.position, drift, 1);
    }
  }

  // A flame behind the head, pointing back along its flight.
  private placeTail(flame: Mesh, at: Vector3, size: { width: number; length: number }, pulse: number, long: number) {
    flame.position.copyFrom(at);
    flame.rotationQuaternion ??= new Quaternion();
    Quaternion.FromUnitVectorsToRef(UP, this.back, flame.rotationQuaternion);
    const scale = this.look.flame;
    flame.scaling.set(size.width * scale * pulse, (size.length * scale * long) / TALL, size.width * scale * pulse);
  }

  // Along its flight (its tip is up at rest); a lance of ice spins about itself.
  private spinAlong(mesh: Mesh, direction: Vector3) {
    mesh.rotationQuaternion ??= new Quaternion();
    Quaternion.FromUnitVectorsToRef(UP, direction, mesh.rotationQuaternion);
    if (!this.ice) return;
    Quaternion.RotationAxisToRef(UP, this.time * LANCE.spin, this.turn);
    mesh.rotationQuaternion.multiplyToRef(this.turn, mesh.rotationQuaternion);
  }

  // The ball lands, in front of the target on its caster's side: a shell of fire swells around the point of impact,
  // flakes of flame are flung out of it, a small star; the ring on the ground and the flash.
  private land(shot: Shot, distance: number) {
    shot.landed = true;
    const direction = shot.direction;
    const center = shot.to.subtract(direction.scale(Math.min(IMPACT_FRONT, distance)));
    // (With the ice, a cloud of frost.)
    this.bolts.burst(this.look.core, center, direction, BURST, !!this.ice);
    const halo = this.bolts.takePiece("halo", campPalette(this.look.body, shot.caster.camp))!;
    halo.position.copyFrom(center);
    const shell = this.ice ? null : this.newShell();
    shell?.setEnabled(true);
    shell?.position.copyFrom(center);
    const bloom: Bloom = { age: 0, shell, halo, center };
    this.blooms.push(bloom);
    this.updateBloom(bloom, 0);
    this.ice?.shatter(center, direction);
    for (let i = 0; i < (this.ice ? 0 : FLAKES.count); i++) {
      // All around, a little more upwards and back towards the caster.
      const out = new Vector3(Math.random() * 2 - 1, Math.random() * 1.4 - 0.3, Math.random() * 2 - 1).addInPlace(direction.scale(-0.4));
      if (out.lengthSquared() < 1e-4) out.set(0, 1, 0);
      out.normalize();
      const mesh = this.newFlake();
      mesh.setEnabled(true);
      mesh.position.copyFrom(center).addInPlace(out.scale(SHELL.size * 0.2));
      mesh.rotationQuaternion ??= new Quaternion();
      Quaternion.RotationYawPitchRollToRef(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3, mesh.rotationQuaternion);
      const flake: Flake = {
        mesh,
        velocity: out.scale(FLAKES.speed * (0.6 + Math.random() * 0.7)),
        axis: new Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize(),
        age: 0,
        life: FLAKES.life * (0.7 + Math.random() * 0.6),
        size: FLAKES.size * (0.6 + Math.random() * 0.7),
      };
      this.flakes.push(flake);
      this.updateFlake(flake, 0);
    }
    // The ring on the ground, and the flash.
    const p = shot.target.root.getAbsolutePosition();
    const ring = this.marks.take("fxRing", this.bolts.colorOf(this.look.core)!, CAMP_EDGES[shot.caster.camp] ?? this.bolts.colorOf(this.look.deep)!);
    ring.mesh.position.set(p.x, terrainHeight(p.x, p.z) + MARK_LIFT, p.z);
    ring.mesh.scaling.set(this.look.ring, 1, this.look.ring);
    this.rings.push({ mark: ring, age: 0 });
    // (The ice: the light of the star and its cloud is enough, blue burns the sand white.)
    if (!this.ice) this.flashes.push({ at: center.clone(), age: 0 });
  }

  // The shell swells at once, then fades while growing a little more.
  private updateBloom(bloom: Bloom, dt: number) {
    bloom.age += dt;
    const total = SHELL.swell + SHELL.fade;
    if (bloom.age >= total) {
      this.dropBloom(bloom);
      this.blooms.splice(this.blooms.indexOf(bloom), 1);
      return;
    }
    const swell = Math.min(1, bloom.age / SHELL.swell);
    const fading = Math.max(0, (bloom.age - SHELL.swell) / SHELL.fade);
    const eased = 1 - (1 - swell) * (1 - swell);
    if (bloom.shell) {
      bloom.shell.scaling.setAll(SHELL.size * eased * (1 + (SHELL.grow - 1) * fading));
      bloom.shell.visibility = 1 - fading * fading;
    }
    const flash = Math.max(0, 1 - bloom.age / FLASH_HALO.time);
    bloom.halo.setEnabled(flash > 0);
    bloom.halo.scaling.setAll(FLASH_HALO.size * (this.ice ? 0.55 : 1) * Math.sqrt(flash) * this.bolts.glow);
  }

  private dropBloom(bloom: Bloom) {
    this.bolts.givePiece(bloom.halo);
    if (!bloom.shell) return;
    bloom.shell.setEnabled(false);
    this.freeShells.push(bloom.shell);
  }

  // A flake flies out, slowing, tumbling, and shrinks away.
  private updateFlake(flake: Flake, dt: number) {
    flake.age += dt;
    if (flake.age >= flake.life) {
      this.dropFlake(flake);
      this.flakes.splice(this.flakes.indexOf(flake), 1);
      return;
    }
    flake.velocity.scaleInPlace(Math.max(0, 1 - 3.2 * dt));
    flake.velocity.y -= 2.5 * dt;
    flake.velocity.scaleAndAddToRef(dt, flake.mesh.position);
    Quaternion.RotationAxisToRef(flake.axis, FLAKES.spin * dt, this.turn);
    flake.mesh.rotationQuaternion!.multiplyInPlace(this.turn);
    const share = flake.age / flake.life;
    flake.mesh.scaling.setAll(flake.size * (share < 0.15 ? share / 0.15 : 1 - (share - 0.15) / 0.85));
  }

  private dropFlake(flake: Flake) {
    flake.mesh.setEnabled(false);
    this.freeFlakes.push(flake.mesh);
  }

  private dropShot(shot: Shot) {
    this.giveHead(shot.head);
    for (const mesh of [shot.halo, shot.comet, shot.outer]) this.bolts.givePiece(mesh);
  }

  private giveHead(mesh: Mesh) {
    if (this.ice) this.ice.giveLance(mesh);
    else this.bolts.givePiece(mesh);
  }

  // The meshes of the impact: the first of each is made, and its shader compiled, as soon as a Fireball is cast (see
  // prepare), so the first impact shows whole; the others are clones of it.
  // The same for a match about to begin (see rehearsal.ts).
  rehearse(): Rehearsal {
    if (this.ice) return this.ice.rehearse();
    const meshes = [this.newShell(), this.newFlake()];
    return {
      meshes,
      done: () => {
        for (const mesh of meshes) mesh.setEnabled(false);
        this.freeShells.push(meshes[0]);
        this.freeFlakes.push(meshes[1]);
      },
    };
  }

  private prepare() {
    if (this.disposed) return;
    // (The ice has its own.)
    if (this.ice) return this.ice.prepare();
    if (this.baseShell) return;
    this.shellMaterial = fireMaterial(this.scene, "fireballShell", ["world", "viewProjection", "cameraPosition", "visibility"], true);
    this.flakeMaterial = fireMaterial(this.scene, "fireballFlake", ["world", "viewProjection"], false);
    this.baseShell = CreateSphere("fireball-shell", { diameter: 1, segments: 18 }, this.scene);
    this.baseFlake = CreatePlane("fireball-flake", { size: 1 }, this.scene);
    for (const [mesh, material] of [
      [this.baseShell, this.shellMaterial],
      [this.baseFlake, this.flakeMaterial],
    ] as const) {
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.setEnabled(false);
      material.forceCompilation(mesh);
    }
    this.freeShells.push(this.baseShell);
    this.freeFlakes.push(this.baseFlake);
  }

  private newShell(): Mesh {
    this.prepare();
    return this.freeShells.pop() ?? twin(this.baseShell!, "fireball-shell");
  }

  private newFlake(): Mesh {
    this.prepare();
    return this.freeFlakes.pop() ?? twin(this.baseFlake!, "fireball-flake");
  }

  // --- Embers ---

  // A small bright ember, thrown at velocity, that falls and goes out; scale: its size and life. kind: a mote that
  // drifts instead (its size, life, gravity, drag).
  private ember(at: Vector3, velocity: Vector3, scale: number, kind: EmberKind = EMBER) {
    const mesh = this.bolts.takePiece("head", this.look.core);
    if (!mesh) return;
    mesh.position.copyFrom(at);
    const size = kind.size * scale * (0.6 + Math.random() * 0.6);
    mesh.scaling.setAll(size);
    this.embers.push({ mesh, velocity, age: 0, life: kind.life * scale * (0.7 + Math.random() * 0.6), size, gravity: kind.gravity, drag: kind.drag });
  }

  private updateEmber(ember: Ember, dt: number) {
    ember.age += dt;
    if (ember.age >= ember.life) {
      this.bolts.givePiece(ember.mesh);
      this.embers.splice(this.embers.indexOf(ember), 1);
      return;
    }
    ember.velocity.y -= ember.gravity * dt;
    ember.velocity.scaleInPlace(Math.max(0, 1 - ember.drag * dt));
    ember.velocity.scaleAndAddToRef(dt, ember.mesh.position);
    const share = ember.age / ember.life;
    // Full for most of its life, then out.
    ember.mesh.scaling.setAll(ember.size * Math.min(1, (1 - share) * 2.5));
  }

  // The middle of a character's body.
  private chestOf(actor: FireballActor, out: Vector3): Vector3 {
    return out.copyFrom(actor.root.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0);
  }
}

// The shell of an impact (a sphere): orange, see-through in its middle, its rim bright and yellow, like the bubble of
// fire of Candellum's fireball; visibility fades it.
Effect.ShadersStore.fireballShellVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying float vFacing;
varying float vUp;
void main() {
  vec4 at = world * vec4(position, 1.0);
  vFacing = abs(dot(normalize(mat3(world) * normal), normalize(cameraPosition - at.xyz)));
  vUp = normal.y;
  gl_Position = viewProjection * at;
}`;
Effect.ShadersStore.fireballShellFragmentShader = `
precision highp float;
varying float vFacing;
varying float vUp;
uniform float visibility;
void main() {
  float rim = 1.0 - vFacing;
  vec3 orange = vec3(1.0, 0.5, 0.1);
  vec3 gold = vec3(1.0, 0.82, 0.35);
  vec3 tone = mix(orange, gold, smoothstep(0.35, 0.75, rim) + vUp * 0.15);
  if (rim > 0.82) tone = mix(gold, vec3(1.0, 0.97, 0.85), 0.7);
  float alpha = (0.28 + 0.72 * smoothstep(0.2, 0.85, rim)) * visibility;
  gl_FragColor = vec4(tone, alpha);
}`;

// A flake of flame (a plane, both faces): a pointed leaf, yellow in its heart, orange to its edge.
Effect.ShadersStore.fireballFlakeVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;
Effect.ShadersStore.fireballFlakeFragmentShader = `
precision highp float;
varying vec2 vUV;
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  // A leaf: wide in its middle, pointed at both ends, a little bent.
  float w = 0.55 * (1.0 - p.y * p.y);
  float x = p.x - 0.18 * (1.0 - p.y * p.y);
  if (abs(x) > w) discard;
  float inner = abs(x) / max(w, 1e-3);
  vec3 tone = inner < 0.55 ? vec3(1.0, 0.86, 0.38) : vec3(1.0, 0.52, 0.12);
  gl_FragColor = vec4(tone, 1.0);
}`;

function fireMaterial(scene: Scene, shader: string, uniforms: string[], blended: boolean): ShaderMaterial {
  const material = new ShaderMaterial(shader, scene, { vertex: shader, fragment: shader }, {
    attributes: blended ? ["position", "normal"] : ["position", "uv"],
    uniforms,
    needAlphaBlending: blended,
  });
  material.backFaceCulling = false;
  if (blended) {
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.disableDepthWrite = true;
    // Each shell fades on its own (the material is shared).
    material.onBind = (mesh) => material.getEffect()?.setFloat("visibility", mesh.visibility);
  }
  return material;
}
