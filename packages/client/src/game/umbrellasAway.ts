import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Rehearsal } from "./rehearsal";
import type { Scene } from "@babylonjs/core/scene";
import { boomerangOf, flyUmbrella, getAbility, shelterEntry, type Position, type UmbrellaFlight, type UmbrellaThrown } from "@arena/shared";
import type { DawnActor } from "./dawnFx";
import { GroundCracks } from "./groundCracks";
import { SawTrail } from "./sawTrail";
import type { SpellLight } from "./spellLights";
import { Umbrella } from "./umbrella";
import { UMBRELLA } from "./umbrellaShape";

// The Dawn Blade's umbrellas away from her hands (2026-12-30), the very ones she holds, bigger:
// - thrown: without its pole, whirling flat like a circular saw, its painted paper to the sky; it weaves a little and
//   rolls into each bend, a light wake behind it (sawTrail.ts); a faint wheel of light under it is as wide as what it
//   strikes. It flies as on the server (shared/umbrellas.ts: only the picture weaves), and is gone from her hand;
// - planted: it drops into the ground, cracks it and snaps open, in the middle of the ground it shelters; a wheel of
//   light, ribbed like it, covers that ground and flares with each projectile stopped at its rim.

// As in the state of the match (ShelterState).
export interface ShelterShown extends Position {
  radius: number;
  duration: number;
  team: number;
}

// What it draws with, given by DawnFx.
export interface DawnBrush {
  // A wheel of light on the ground; size: its diameter to the rim.
  wheel(x: number, z: number, size: number, alpha: number, heat: number, turn: number): void;
  star(at: Vector3): void;
}

const THROW = boomerangOf(getAbility("thrownParasol"))!;
// Size (1: see UMBRELLA), height of the disc above the ground (m), how far it leans ahead (radians), turns a second; how
// far it weaves to each side (m) and over what length (m), how far it rolls (radians), and over what length it settles
// as it leaves the hand and comes back (m).
const FLYING = { scale: 1.75, height: 1.05, lean: 0.08, turns: 4.5, weave: 0.4, wave: 6.5, roll: 0.42, settle: 1.5, trail: 1.7 };
// Planted: size, how far its cracks run (m) and how many, the drop and the opening (s), turns a second.
const PLANTED = { scale: 1.9, cracks: 1.25, arms: 6, fall: 0.14, from: 2.4, close: 0.3, turns: 0.12 };
// A little more than open.
const FLAT = 1.08;
const FLARE = 0.35;
const LIGHT = { radius: 4.5, intensity: 0.28 };
const CHEST = 1.1;

interface Thrown {
  caster: DawnActor;
  flight: UmbrellaFlight;
  umbrella: Umbrella;
  y: number;
  spin: number;
  // How far it has flown (m).
  gone: number;
  trail: SawTrail;
}

interface Planted {
  shown: ShelterShown;
  umbrella: Umbrella;
  cracks: GroundCracks | null;
  y: number;
  age: number;
  leftAt: number;
  stoppedAt: number;
}

export class UmbrellasAway {
  private thrown: Thrown[] = [];
  private planted = new Map<string, Planted>();
  private time = 0;
  private readonly lean = new Quaternion();
  private readonly turn = new Quaternion();
  private readonly roll = new Quaternion();
  private readonly axis = new Vector3();
  private readonly disc = new Vector3();
  private readonly pole = new Vector3();
  // The cracks of those that are gone.
  private fading: GroundCracks[] = [];

  constructor(
    private scene: Scene,
    private heightAt: (x: number, z: number) => number,
    private brush: DawnBrush,
  ) {}

  throwOne(message: UmbrellaThrown, caster: DawnActor) {
    const umbrella = new Umbrella(this.scene, "umbrella-thrown", true);
    // (As flat as it goes.)
    umbrella.hold(FLAT);
    umbrella.root.scaling.setAll(FLYING.scale);
    umbrella.root.rotationQuaternion = new Quaternion();
    caster.character?.umbrellas?.setAway("r", true);
    const flight = { x: message.x, z: message.z, angle: message.angle, left: message.reach, back: false };
    const thrown = { caster, flight, umbrella, y: this.heightAt(message.x, message.z), spin: 0, gone: 0, trail: new SawTrail(this.scene, FLYING.trail) };
    this.thrown.push(thrown);
    this.place(thrown);
  }

  // The umbrella she throws, its trail, and the sand it cracks.
  rehearse(): Rehearsal {
    const umbrella = new Umbrella(this.scene, "umbrella-rehearsal");
    for (const mesh of umbrella.meshes) mesh.alwaysSelectAsActiveMesh = true;
    const trail = new SawTrail(this.scene, 1);
    const cracks = new GroundCracks(this.scene, 0, 0, 1, 3, () => -60);
    return {
      meshes: [...umbrella.meshes, ...trail.meshes, ...cracks.meshes],
      done: () => {
        umbrella.dispose();
        trail.dispose();
        cracks.dispose();
      },
    };
  }

  // The umbrellas standing, as the server says.
  sync(shelters: ReadonlyMap<string, ShelterShown> | undefined) {
    if (shelters) for (const [id, shown] of shelters) if (!this.planted.has(id)) this.plant(id, shown);
    for (const [id, one] of this.planted) if (one.leftAt < 0 && !shelters?.has(id)) one.leftAt = one.age;
  }

  // A projectile from there to there is lost on an enemy umbrella: where (at chest height).
  stop(team: number, from: Vector3, to: Vector3): Vector3 {
    let first: Planted | undefined;
    let share = 1;
    for (const one of this.planted.values()) {
      const entry = one.shown.team === team ? null : shelterEntry(from, to, one.shown);
      if (entry === null || entry > share) continue;
      share = entry;
      first = one;
    }
    // (The one who shot has moved since, or the umbrella is not known yet.)
    const at = Vector3.Lerp(from, to, first ? share : 0.5);
    at.y += CHEST;
    if (first) first.stoppedAt = this.time;
    this.brush.star(at);
    return at;
  }

  update(dt: number) {
    this.time += dt;
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const one = this.thrown[i];
      const { caster, flight } = one;
      const lost = caster.root.isDisposed() || !caster.isAlive;
      if (!lost && !flyUmbrella(flight, THROW.speed * dt, caster.root.position)) {
        one.spin += dt * FLYING.turns * Math.PI * 2;
        one.gone += dt * THROW.speed;
        this.place(one);
        this.brush.wheel(flight.x, flight.z, THROW.radius * 2, 0.4, 0.1, -one.spin);
        continue;
      }
      this.drop(one);
      this.thrown.splice(i, 1);
    }
    for (const [id, one] of this.planted) {
      one.age += dt;
      const closing = one.leftAt < 0 ? 0 : (one.age - one.leftAt) / PLANTED.close;
      if (closing >= 1) {
        one.umbrella.dispose();
        // (A frame longer than the closing would skip the line below.)
        one.cracks?.leave();
        if (one.cracks) this.fading.push(one.cracks);
        this.planted.delete(id);
        continue;
      }
      const down = Math.min(1, one.age / PLANTED.fall);
      if (down >= 1) one.cracks ??= new GroundCracks(this.scene, one.shown.x, one.shown.z, PLANTED.cracks, PLANTED.arms, this.heightAt);
      if (closing > 0) one.cracks?.leave();
      one.cracks?.update(dt);
      const { root } = one.umbrella;
      root.position.y = one.y + (1 - down * down) * PLANTED.from - Math.max(0, closing) * 0.6;
      root.rotation.y += dt * PLANTED.turns * Math.PI * 2;
      one.umbrella.setOpen(down >= 1 && closing <= 0);
      one.umbrella.update(dt);
      const open = Math.min(1, Math.max(0, (one.age - PLANTED.fall) / 0.2)) * (1 - closing);
      const flare = Math.max(0, 1 - (this.time - one.stoppedAt) / FLARE);
      // (It widens from its foot, and stays put once it says how far it shelters.)
      if (open > 0) this.brush.wheel(one.shown.x, one.shown.z, one.shown.radius * 2 * (1 - (1 - open) ** 2), open, 0.12 + 0.6 * flare, root.rotation.y);
    }
    this.fading = this.fading.filter((cracks) => cracks.update(dt) || cracks.dispose());
  }

  lights(out: SpellLight[], color: SpellLight["color"]) {
    for (const { flight, y } of this.thrown) out.push({ x: flight.x, y: y + FLYING.height, z: flight.z, radius: 3, intensity: LIGHT.intensity, color });
    for (const one of this.planted.values()) {
      const flare = Math.max(0, 1 - (this.time - one.stoppedAt) / FLARE);
      if (one.leftAt < 0) out.push({ x: one.shown.x, y: one.y + 1.4, z: one.shown.z, radius: LIGHT.radius, intensity: LIGHT.intensity * (1 + flare), color });
    }
  }

  clear() {
    for (const one of this.thrown) this.drop(one);
    for (const one of this.planted.values()) {
      one.umbrella.dispose();
      one.cracks?.dispose();
    }
    for (const cracks of this.fading) cracks.dispose();
    this.fading = [];
    this.thrown = [];
    this.planted.clear();
  }

  private plant(id: string, shown: ShelterShown) {
    const { x, z } = shown;
    const y = this.heightAt(x, z) + 0.12;
    const umbrella = new Umbrella(this.scene, "umbrella-planted");
    umbrella.root.scaling.setAll(PLANTED.scale);
    umbrella.root.position.set(x, y + PLANTED.from, z);
    this.planted.set(id, { shown: { x: shown.x, z: shown.z, radius: shown.radius, duration: shown.duration, team: shown.team }, umbrella, cracks: null, y, age: 0, leftAt: -1, stoppedAt: -10 });
  }

  // Flat, weaving along its way and rolling into each bend, whirling about its middle.
  private place({ caster, flight, umbrella, spin, y, gone, trail }: Thrown) {
    const way = flight.back ? Math.atan2(caster.root.position.x - flight.x, caster.root.position.z - flight.z) : flight.angle;
    this.axis.set(Math.cos(way), 0, -Math.sin(way));
    Quaternion.RotationAxisToRef(this.axis, FLYING.lean, this.lean);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, spin, this.turn);
    const hand = flight.back ? Math.hypot(caster.root.position.x - flight.x, caster.root.position.z - flight.z) : Infinity;
    const settled = Math.min(1, gone / FLYING.settle, hand / FLYING.settle);
    const phase = (gone / FLYING.wave) * Math.PI * 2;
    // (Always to the same side of the throw, so that it does not jump as it turns back.)
    const aside = Math.sin(phase) * FLYING.weave * settled;
    this.disc.set(flight.x + Math.cos(flight.angle) * aside, y + FLYING.height, flight.z - Math.sin(flight.angle) * aside);
    this.axis.set(Math.sin(flight.angle), 0, Math.cos(flight.angle));
    Quaternion.RotationAxisToRef(this.axis, Math.sin(phase) * FLYING.roll * settled, this.roll);
    this.roll.multiplyInPlace(this.lean);
    this.roll.multiplyToRef(this.turn, umbrella.root.rotationQuaternion!);
    // (Its root is where the hand would be: a pole's length under the disc.)
    this.pole.set(0, UMBRELLA.hinge * FLYING.scale, 0).rotateByQuaternionToRef(this.roll, this.pole);
    this.disc.subtractToRef(this.pole, umbrella.root.position);
    trail.move(this.disc);
  }

  private drop({ caster, umbrella, trail }: Thrown) {
    umbrella.dispose();
    trail.dispose();
    // (Another one may still be out: never, its cooldown is longer than its flight.)
    caster.character?.umbrellas?.setAway("r", false);
  }
}
