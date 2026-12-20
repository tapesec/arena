import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { terrainHeight } from "@arena/shared";
import { TALL } from "../flames";
import { easedProgress, type BoltFx } from "./boltFx";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import { PROJECTILE_TRAVEL_TIME } from "./spellFx";
import type { SpellLight } from "./spellLights";

// The Arcanist's Fireball (ability "firebolt", 2026-12-20), drawn in the style of the casters' bolt
// (direction-artistique-sorts.md) out of its bricks (BoltFx: head, flame, halo, ribbon, star and puffs), a big ball of
// fire where the basic attack is a small spiral bolt:
// - the charge: during the 2 s cast a ball of fire swells between the hands, a flame rising out of it and tongues
//   churning around it, sparks flying off; it draws in just before the release; its light is on the caster;
// - the release: tongues of fire and a star burst forward out of the hands, and the head leaves drawn out along its
//   flight, fast at first; a small flame stays in the hands until it lands;
// - the flight: a round head (pale heart, golden rim, a wide halo), a big comet flame and four red tongues licking
//   backwards from it, a thick fiery ribbon back to the hands, embers dropping off;
// - the impact, in front of the target: a big star and puffs, a bloom of flames bursting out, a flash of halo, a ring
//   on the ground, embers thrown out, and a strong short light.
// The server applies the damage at the end of the cast; the ball flies PROJECTILE_TRAVEL_TIME, so it lands when the
// damage number shows.

// The spells this module draws whole (SpellEffects.play leaves them out), and the casts whose hand glow is its own.
export const FIREBALL_SPELLS = new Set(["firebolt"]);
export const FIREBALL_CASTS = FIREBALL_SPELLS;

// Its colors (keys of BoltFx's palettes): orange for the body and the ribbon, red for the tongues licking back, gold
// for the head (its heart is near white).
export const FIREBALL_PALETTES: Record<string, Color3> = {
  feu: new Color3(1, 0.5, 0.12),
  feuRouge: new Color3(1, 0.24, 0.05),
  feuCoeur: new Color3(1, 0.78, 0.32),
};
const BODY = "feu";
const RED = "feuRouge";
const CORE = "feuCoeur";

// What it needs of a character (PlayerVisual; HolyActor has it all).
export interface FireballActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  // castSeq: number of the cast (one more at each cast started).
  state: { castAbility: string; castElapsed: number; castDuration: number; castSeq: number };
  // A hand: the free one, or the one that holds the staff.
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
}

// The charge between the hands. Size 1: a ball CORE_SIZE wide. It grows to CHARGE_PEAK of the cast, draws in to
// CHARGE_KEPT for the release, and once thrown a small flame (HELD) stays until the ball lands, out in HAND_OUT.
const CORE_SIZE = 0.6;
const CHARGE_PEAK = 0.82;
const CHARGE_KEPT = 0.82;
const CHARGE_FORWARD = 0.3;
const CHARGE_FLAME = { width: 0.5, length: 1.05 };
const CHARGE_HALO = 2;
// Tongues churning around the ball: how many, how fast they turn (rad/s), their width and length.
const LICKS = 3;
const CHURN = 7;
const LICK = { width: 0.28, length: 0.75 };
const HELD = 0.42;
const HAND_OUT = 0.25;
// Sparks off the charge: one every SPARK_EVERY seconds at full size.
const SPARK_EVERY = 0.07;
// The flight: its momentum (see easedProgress), the head (m) and its halo, drawn out STRETCH times at the release and
// round again after STRETCH_TIME; the comet flame behind it and the tongues licking back; the ribbon (width, length).
const EASE = 0.75;
const HEAD_SIZE = 0.85;
const HEAD_HALO = 3.2;
const STRETCH = 2.6;
const STRETCH_TIME = 0.1;
const COMET = { width: 0.8, length: 2.6 };
const TAIL_LICKS = 4;
const TAIL_LICK = { width: 0.42, length: 1.5, spin: 9, out: 0.55 };
const RIBBON = { width: 1.6, length: 7, fade: 0.22 };
const EMBER_EVERY = 0.035;
// The impact: how far in front of the target, the bolt's star and puffs (scale), the bloom of flames (count, length,
// width, seconds), the halo's flash (size, seconds), the ring on the ground (size, seconds), the embers thrown.
const IMPACT_FRONT = 0.6;
const BURST = 2.1;
const BLOOM = { count: 9, length: 1.7, width: 0.6, time: 0.38 };
const FLASH_HALO = { size: 5, time: 0.3 };
const RING = { size: 5.5, life: 0.5 };
const IMPACT_EMBERS = 8;
const MARK_LIFT = 0.04;
// Embers: size (m), seconds, fall (m/s²).
const EMBER = { size: 0.11, life: 0.45, gravity: 6 };

// Light: the charge (reach and strength at full size), the head in flight, the impact's flash.
const CHARGE_LIGHT = { radius: 4.5, intensity: 1.3 };
const HEAD_LIGHT = { radius: 6, intensity: 1.6 };
const IMPACT_LIGHT = { radius: 8.5, intensity: 3, time: 0.45 };

const UP = Vector3.UpReadOnly;
const FORWARD = new Vector3(0, 0, 1);

interface Charge {
  actor: FireballActor;
  castSeq: number;
  core: Mesh;
  flame: Mesh;
  halo: Mesh;
  licks: Mesh[];
  size: number;
  at: Vector3;
  // The ball left (null: still charging); the shot it waits for (its flame stays until it lands).
  thrown: Shot | null;
  // Seconds since it started going out.
  out: number;
  spark: number;
  dropped: boolean;
}

interface Shot {
  caster: FireballActor;
  target: FireballActor;
  age: number;
  from: Vector3;
  to: Vector3;
  direction: Vector3;
  head: Mesh;
  halo: Mesh;
  comet: Mesh;
  licks: Mesh[];
  ember: number;
  landed: boolean;
}

interface Ember {
  mesh: Mesh;
  velocity: Vector3;
  age: number;
  life: number;
  size: number;
}

interface Bloom {
  age: number;
  flames: { mesh: Mesh; length: number }[];
  halo: Mesh;
  center: Vector3;
}

interface Ring {
  mark: FxMark;
  age: number;
}

interface Flash {
  at: Vector3;
  age: number;
}

export class FireballFx {
  private charges = new Map<string, Charge>();
  // The casts already thrown, by caster (the "ability" message comes before the patch that ends the cast).
  private thrown = new Map<string, number>();
  private shots: Shot[] = [];
  private embers: Ember[] = [];
  private blooms: Bloom[] = [];
  private rings: Ring[] = [];
  private flashes: Flash[] = [];
  private time = 0;
  private readonly point = new Vector3();
  private readonly other = new Vector3();
  private readonly side = new Vector3();
  private readonly lift = new Vector3();
  private readonly aim = new Vector3();
  private readonly back = new Vector3();

  constructor(
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {}

  // Each frame: the charges follow the casts, the balls fly.
  update(dt: number, actors: Iterable<FireballActor>) {
    this.time += dt;
    this.updateCharges(dt, actors);
    for (let i = this.shots.length - 1; i >= 0; i--) this.updateShot(this.shots[i], dt);
    for (let i = this.embers.length - 1; i >= 0; i--) this.updateEmber(this.embers[i], dt);
    for (let i = this.blooms.length - 1; i >= 0; i--) this.updateBloom(this.blooms[i], dt);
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

  // A spell went off (the server's "ability" event): the Fireball leaves the caster's hands for its target.
  onAbility(abilityId: string, caster: FireballActor | undefined, target: FireballActor | undefined) {
    if (!FIREBALL_SPELLS.has(abilityId) || !caster) return;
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
    const from = charge.at.clone();
    const to = this.chestOf(target, new Vector3());
    const direction = to.subtract(from);
    if (direction.lengthSquared() < 1e-6) direction.copyFrom(FORWARD);
    direction.normalize();
    const shot: Shot = {
      caster,
      target,
      age: 0,
      from,
      to,
      direction,
      head: this.bolts.takePiece("head", CORE)!,
      halo: this.bolts.takePiece("halo", BODY)!,
      comet: this.bolts.takePiece("flame", BODY)!,
      licks: [],
      ember: 0,
      landed: false,
    };
    for (let i = 0; i < TAIL_LICKS; i++) shot.licks.push(this.bolts.takePiece("flame", RED)!);
    charge.thrown = shot;
    this.shots.push(shot);
    // The push: tongues of fire and a star burst forward out of the hands; the ribbon leaves with the head.
    this.bolts.tonguesAt(BODY, from, direction);
    this.bolts.tonguesAt(RED, from, direction);
    this.bolts.burst(CORE, from.add(direction.scale(0.3)), direction, 0.6, false);
    const distance = Vector3.Distance(from, to);
    this.bolts.streak(BODY, from, to, PROJECTILE_TRAVEL_TIME, {
      width: RIBBON.width,
      tail: Math.min(1, RIBBON.length / Math.max(distance, 0.01)),
      hold: 0.02,
      fade: RIBBON.fade,
      light: false,
      ease: EASE,
      follow: () => (target.root.isDisposed() ? null : this.chestOf(target, this.aim)),
    });
    this.updateShot(shot, 0);
  }

  // The light of the charges, the balls in flight and the impacts.
  lights(out: SpellLight[]) {
    const color = this.bolts.colorOf(BODY);
    if (!color) return;
    for (const charge of this.charges.values()) {
      if (charge.size <= 0.01) continue;
      const s = Math.min(1, charge.size);
      out.push({ x: charge.at.x, y: charge.at.y, z: charge.at.z, radius: CHARGE_LIGHT.radius * (0.6 + 0.4 * s), intensity: CHARGE_LIGHT.intensity * s, color });
    }
    for (const shot of this.shots) {
      if (shot.landed) continue;
      const p = shot.head.position;
      out.push({ x: p.x, y: p.y, z: p.z, radius: HEAD_LIGHT.radius, intensity: HEAD_LIGHT.intensity, color });
    }
    for (const flash of this.flashes) {
      const fade = 1 - flash.age / IMPACT_LIGHT.time;
      out.push({ x: flash.at.x, y: flash.at.y, z: flash.at.z, radius: IMPACT_LIGHT.radius, intensity: IMPACT_LIGHT.intensity * fade * fade, color });
    }
  }

  clear() {
    for (const charge of this.charges.values()) this.dropCharge(charge);
    this.charges.clear();
    this.thrown.clear();
    for (const shot of this.shots) this.dropShot(shot);
    for (const ember of this.embers) this.bolts.givePiece(ember.mesh);
    for (const bloom of this.blooms) this.dropBloom(bloom);
    for (const ring of this.rings) this.marks.give(ring.mark);
    this.shots = [];
    this.embers = [];
    this.blooms = [];
    this.rings = [];
    this.flashes = [];
  }

  dispose() {
    this.clear();
  }

  // --- The charge ---

  private updateCharges(dt: number, actors: Iterable<FireballActor>) {
    for (const actor of actors) {
      const { castAbility, castElapsed, castDuration, castSeq } = actor.state;
      const casting = actor.isAlive && actor.root.isEnabled() && FIREBALL_SPELLS.has(castAbility) && castDuration > 0;
      let charge = this.charges.get(actor.sessionId);
      if (casting && this.thrown.get(actor.sessionId) !== castSeq) {
        // A new cast while the last ball is still out: the old flame goes, the new charge starts (newCharge).
        if (!charge || charge.thrown || charge.castSeq !== castSeq) charge = this.newCharge(actor);
        const share = Math.min(1, castElapsed / castDuration);
        const grow = Math.min(1, share / CHARGE_PEAK);
        charge.size = share < CHARGE_PEAK ? grow * grow * (3 - 2 * grow) : 1 - (1 - CHARGE_KEPT) * ((share - CHARGE_PEAK) / (1 - CHARGE_PEAK));
        charge.out = 0;
      }
    }
    for (const [id, charge] of this.charges) {
      const actor = charge.actor;
      const { castAbility, castSeq } = actor.state;
      const stillCast = actor.isAlive && FIREBALL_SPELLS.has(castAbility) && castSeq === charge.castSeq;
      if (charge.thrown) {
        // Held small, throbbing, until the ball lands; then out.
        const kept = HELD * (1 + 0.15 * Math.sin(this.time * 24));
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
        charge.spark = SPARK_EVERY / charge.size;
        const a = Math.random() * Math.PI * 2;
        this.ember(charge.at, new Vector3(Math.cos(a) * 0.8, 1.4 + Math.random(), Math.sin(a) * 0.8), 0.8);
      }
    }
  }

  private newCharge(actor: FireballActor): Charge {
    const charge: Charge = {
      actor,
      castSeq: actor.state.castSeq,
      core: this.bolts.takePiece("head", CORE)!,
      flame: this.bolts.takePiece("flame", BODY)!,
      halo: this.bolts.takePiece("halo", BODY)!,
      licks: [],
      size: 0,
      at: new Vector3(),
      thrown: null,
      out: 0,
      spark: 0,
      dropped: false,
    };
    for (let i = 0; i < LICKS; i++) charge.licks.push(this.bolts.takePiece("flame", RED)!);
    const old = this.charges.get(actor.sessionId);
    if (old) this.dropCharge(old);
    this.charges.set(actor.sessionId, charge);
    return charge;
  }

  // The ball between the hands, a little in front of them: the gold core, the flame rising out of it, the red tongues
  // churning around it, the halo.
  private placeCharge(charge: Charge) {
    const actor = charge.actor;
    actor.handPosition(this.point, "free");
    actor.handPosition(this.other, "staff");
    charge.at.copyFrom(this.point).addInPlace(this.other).scaleInPlace(0.5);
    actor.root.getDirectionToRef(FORWARD, this.aim);
    this.aim.y = 0;
    if (this.aim.lengthSquared() > 1e-6) charge.at.addInPlace(this.aim.normalize().scaleInPlace(CHARGE_FORWARD * Math.min(1, charge.size)));
    const size = charge.size;
    const throb = 1 + 0.06 * Math.sin(this.time * 19);
    const core = charge.core;
    core.position.copyFrom(charge.at);
    core.scaling.setAll(CORE_SIZE * size * throb);
    this.bolts.placeFlame(charge.flame, charge.halo, charge.at, 1);
    charge.flame.scaling.set(CHARGE_FLAME.width * size, (CHARGE_FLAME.length * size * throb) / TALL, CHARGE_FLAME.width * size);
    charge.halo.scaling.setAll(CHARGE_HALO * size * this.bolts.glow);
    const shown = !charge.thrown;
    for (let i = 0; i < charge.licks.length; i++) {
      const lick = charge.licks[i];
      lick.setEnabled(shown);
      if (!shown) continue;
      const angle = this.time * CHURN + (i / LICKS) * Math.PI * 2;
      // Out of the ball's surface, leaning up (pointed at the camera, a tongue would show as a dark disc).
      this.side.set(Math.cos(angle) * 0.6, 1 + 0.2 * Math.sin(this.time * 11 + i), Math.sin(angle) * 0.6).normalize();
      lick.position.copyFrom(charge.at);
      this.side.scaleAndAddToRef(CORE_SIZE * size * 0.42, lick.position);
      lick.rotationQuaternion ??= new Quaternion();
      Quaternion.FromUnitVectorsToRef(UP, this.side, lick.rotationQuaternion);
      const length = LICK.length * size * (0.75 + 0.25 * Math.sin(this.time * 17 + i * 2.1));
      lick.scaling.set(LICK.width * size, length / TALL, LICK.width * size);
    }
  }

  // Its pieces go back to the pool, once (they may already serve another charge after that).
  private dropCharge(charge: Charge) {
    if (charge.dropped) return;
    charge.dropped = true;
    for (const mesh of [charge.core, charge.flame, charge.halo, ...charge.licks]) this.bolts.givePiece(mesh);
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
    const share = shot.age / PROJECTILE_TRAVEL_TIME;
    if (share >= 1) {
      this.land(shot, distance);
      this.dropShot(shot);
      this.shots.splice(this.shots.indexOf(shot), 1);
      return;
    }
    const ahead = easedProgress(share, EASE);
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
    head.rotationQuaternion ??= new Quaternion();
    Quaternion.FromUnitVectorsToRef(UP, direction, head.rotationQuaternion);
    head.scaling.set(HEAD_SIZE * pulse, HEAD_SIZE * pulse * stretch, HEAD_SIZE * pulse);
    shot.halo.position.copyFrom(head.position);
    shot.halo.scaling.setAll(HEAD_HALO * pulse * this.bolts.glow);
    // The comet flame: its round foot in the head, its tip far behind.
    const comet = shot.comet;
    comet.position.copyFrom(head.position);
    comet.rotationQuaternion ??= new Quaternion();
    Quaternion.FromUnitVectorsToRef(UP, this.back, comet.rotationQuaternion);
    comet.scaling.set(COMET.width * pulse, (COMET.length * stretch) / TALL, COMET.width * pulse);
    // The red tongues licking back around it, turning.
    for (let i = 0; i < shot.licks.length; i++) {
      const lick = shot.licks[i];
      const angle = this.time * TAIL_LICK.spin + (i / TAIL_LICKS) * Math.PI * 2;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      // Out from the line of flight, leaning back.
      this.point.copyFrom(this.side).scaleInPlace(c);
      this.lift.scaleAndAddToRef(s, this.point);
      lick.position.copyFrom(head.position);
      this.point.scaleAndAddToRef(HEAD_SIZE * 0.3, lick.position);
      this.aim.copyFrom(this.back).addInPlace(this.point.scaleInPlace(TAIL_LICK.out)).normalize();
      lick.rotationQuaternion ??= new Quaternion();
      Quaternion.FromUnitVectorsToRef(UP, this.aim, lick.rotationQuaternion);
      const length = TAIL_LICK.length * (0.7 + 0.3 * Math.sin(this.time * 21 + i * 1.7)) * stretch;
      lick.scaling.set(TAIL_LICK.width, length / TALL, TAIL_LICK.width);
    }
    // Embers dropping off behind it.
    shot.ember -= dt;
    while (shot.ember <= 0) {
      shot.ember += EMBER_EVERY;
      this.other.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).scaleInPlace(HEAD_SIZE * 0.4).addInPlace(head.position);
      this.ember(this.other, new Vector3((Math.random() * 2 - 1) * 1.2, 0.5 + Math.random() * 1.5, (Math.random() * 2 - 1) * 1.2), 1);
    }
  }

  // The ball lands, in front of the target on its caster's side.
  private land(shot: Shot, distance: number) {
    shot.landed = true;
    const direction = shot.direction;
    const center = shot.to.subtract(direction.scale(Math.min(IMPACT_FRONT, distance)));
    this.bolts.burst(BODY, center, direction, BURST);
    // The bloom: flames bursting out of the impact, mostly back towards the caster and upwards; a flash of halo.
    const flames: Bloom["flames"] = [];
    for (let i = 0; i < BLOOM.count; i++) {
      const angle = (i / BLOOM.count) * Math.PI * 2 + Math.random() * 0.5;
      const out = new Vector3(Math.cos(angle), 0.2 + Math.random() * 0.9, Math.sin(angle)).addInPlace(direction.scale(-0.8)).normalize();
      const mesh = this.bolts.takePiece("flame", i % 2 ? RED : BODY);
      if (!mesh) continue;
      mesh.position.copyFrom(center);
      mesh.rotationQuaternion ??= new Quaternion();
      Quaternion.FromUnitVectorsToRef(UP, out, mesh.rotationQuaternion);
      mesh.scaling.setAll(0);
      flames.push({ mesh, length: BLOOM.length * (0.7 + Math.random() * 0.5) });
    }
    const halo = this.bolts.takePiece("halo", BODY)!;
    halo.position.copyFrom(center);
    const bloom: Bloom = { age: 0, flames, halo, center };
    this.blooms.push(bloom);
    this.updateBloom(bloom, 0);
    for (let i = 0; i < IMPACT_EMBERS; i++) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = new Vector3(Math.cos(angle) * 3.5, 2 + Math.random() * 3, Math.sin(angle) * 3.5).addInPlace(direction.scale(-2.5));
      this.ember(center, velocity, 1.4);
    }
    // The ring on the ground, and the flash.
    const p = shot.target.root.getAbsolutePosition();
    const ring = this.marks.take("fxRing", this.bolts.colorOf(CORE)!, this.bolts.colorOf(RED)!);
    ring.mesh.position.set(p.x, terrainHeight(p.x, p.z) + MARK_LIFT, p.z);
    ring.mesh.scaling.set(RING.size, 1, RING.size);
    this.rings.push({ mark: ring, age: 0 });
    this.flashes.push({ at: center.clone(), age: 0 });
  }

  private updateBloom(bloom: Bloom, dt: number) {
    bloom.age += dt;
    const share = bloom.age / BLOOM.time;
    if (share >= 1) {
      this.dropBloom(bloom);
      this.blooms.splice(this.blooms.indexOf(bloom), 1);
      return;
    }
    // Out at once, then thinner and shorter until gone.
    const reach = Math.min(1, share * 4);
    const width = BLOOM.width * (share < 0.35 ? 1 : 1 - (share - 0.35) / 0.65);
    for (const { mesh, length } of bloom.flames) mesh.scaling.set(width, (length * reach * (1 - share * 0.4)) / TALL, width);
    const flash = Math.max(0, 1 - bloom.age / FLASH_HALO.time);
    bloom.halo.setEnabled(flash > 0);
    bloom.halo.scaling.setAll(FLASH_HALO.size * Math.sqrt(flash) * this.bolts.glow);
  }

  private dropBloom(bloom: Bloom) {
    for (const { mesh } of bloom.flames) this.bolts.givePiece(mesh);
    this.bolts.givePiece(bloom.halo);
    bloom.flames = [];
  }

  private dropShot(shot: Shot) {
    for (const mesh of [shot.head, shot.halo, shot.comet, ...shot.licks]) this.bolts.givePiece(mesh);
    shot.licks = [];
  }

  // --- Embers ---

  // A small bright ember, thrown at velocity, that falls and goes out; scale: its size and life.
  private ember(at: Vector3, velocity: Vector3, scale: number) {
    const mesh = this.bolts.takePiece("head", CORE);
    if (!mesh) return;
    mesh.position.copyFrom(at);
    const size = EMBER.size * scale * (0.6 + Math.random() * 0.6);
    mesh.scaling.setAll(size);
    this.embers.push({ mesh, velocity, age: 0, life: EMBER.life * scale * (0.7 + Math.random() * 0.6), size });
  }

  private updateEmber(ember: Ember, dt: number) {
    ember.age += dt;
    if (ember.age >= ember.life) {
      this.bolts.givePiece(ember.mesh);
      this.embers.splice(this.embers.indexOf(ember), 1);
      return;
    }
    ember.velocity.y -= EMBER.gravity * dt;
    ember.velocity.scaleInPlace(Math.max(0, 1 - 2.5 * dt));
    ember.velocity.scaleAndAddToRef(dt, ember.mesh.position);
    ember.mesh.scaling.setAll(ember.size * (1 - ember.age / ember.life));
  }

  // The middle of a character's body.
  private chestOf(actor: FireballActor, out: Vector3): Vector3 {
    return out.copyFrom(actor.root.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0);
  }
}
