import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { boomerangOf, flyUmbrella, getAbility, shelterEntry, type Position, type UmbrellaFlight, type UmbrellaThrown } from "@arena/shared";
import type { DawnActor } from "./dawnFx";
import type { SpellLight } from "./spellLights";
import { Umbrella } from "./umbrella";
import { UMBRELLA } from "./umbrellaShape";

// The Dawn Blade's umbrellas away from her hands (2026-12-30), the very ones she holds, bigger:
// - thrown: open, whirling flat like a disc, its painted paper to the sky; a wheel of light under it is as wide as what
//   it strikes, petals trail behind; it flies as on the server (shared/umbrellas.ts), and is gone from her hand;
// - planted: it drops into the ground and snaps open; a wheel of light, ribbed like it, covers the ground it shelters
//   and flares with each projectile stopped at its rim.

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
  petal(x: number, y: number, z: number): void;
  star(at: Vector3): void;
  // Towards the camera, unit length.
  readonly back: { x: number; z: number };
}

const THROW = boomerangOf(getAbility("thrownParasol"))!;
// Size (1: see UMBRELLA), height of the hand's end above the ground (m), how far it leans ahead (radians), turns a second.
const FLYING = { scale: 1.45, height: 0.1, lean: 0.22, turns: 3.2, petals: 0.07 };
// Planted: size, how far behind her and to her left on the screen (m: she and her name stay in sight), the drop and the opening (s), turns a second.
const PLANTED = { scale: 1.9, behind: 0.9, aside: 1.7, fall: 0.14, from: 2.4, close: 0.3, turns: 0.12 };
const FLARE = 0.35;
const LIGHT = { radius: 4.5, intensity: 0.28 };
const CHEST = 1.1;

interface Thrown {
  caster: DawnActor;
  flight: UmbrellaFlight;
  umbrella: Umbrella;
  y: number;
  spin: number;
  petalAt: number;
}

interface Planted {
  shown: ShelterShown;
  umbrella: Umbrella;
  x: number;
  y: number;
  z: number;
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
  private readonly axis = new Vector3();

  constructor(
    private scene: Scene,
    private heightAt: (x: number, z: number) => number,
    private brush: DawnBrush,
  ) {}

  throwOne(message: UmbrellaThrown, caster: DawnActor) {
    const umbrella = new Umbrella(this.scene, "umbrella-thrown");
    umbrella.hold(1);
    umbrella.root.scaling.setAll(FLYING.scale);
    umbrella.root.rotationQuaternion = new Quaternion();
    caster.character?.umbrellas?.setAway("r", true);
    const flight = { x: message.x, z: message.z, angle: message.angle, left: message.reach, back: false };
    const thrown = { caster, flight, umbrella, y: this.heightAt(message.x, message.z), spin: 0, petalAt: 0 };
    this.thrown.push(thrown);
    this.place(thrown);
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
      const { caster, flight, umbrella } = one;
      const lost = caster.root.isDisposed() || !caster.isAlive;
      if (!lost && !flyUmbrella(flight, THROW.speed * dt, caster.root.position)) {
        one.spin += dt * FLYING.turns * Math.PI * 2;
        this.place(one);
        this.brush.wheel(flight.x, flight.z, THROW.radius * 2, 0.75, 0.35, -one.spin);
        if (this.time >= one.petalAt) {
          one.petalAt = this.time + FLYING.petals;
          this.brush.petal(flight.x, umbrella.root.position.y + UMBRELLA.hinge * FLYING.scale, flight.z);
        }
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
        this.planted.delete(id);
        continue;
      }
      const down = Math.min(1, one.age / PLANTED.fall);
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
  }

  lights(out: SpellLight[], color: SpellLight["color"]) {
    for (const { umbrella } of this.thrown) out.push({ x: umbrella.root.position.x, y: umbrella.root.position.y + 1, z: umbrella.root.position.z, radius: 3, intensity: LIGHT.intensity, color });
    for (const one of this.planted.values()) {
      const flare = Math.max(0, 1 - (this.time - one.stoppedAt) / FLARE);
      if (one.leftAt < 0) out.push({ x: one.shown.x, y: one.y + 1.4, z: one.shown.z, radius: LIGHT.radius, intensity: LIGHT.intensity * (1 + flare), color });
    }
  }

  clear() {
    for (const one of this.thrown) this.drop(one);
    for (const one of this.planted.values()) one.umbrella.dispose();
    this.thrown = [];
    this.planted.clear();
  }

  private plant(id: string, shown: ShelterShown) {
    const { back } = this.brush;
    const far = Math.hypot(back.x, back.z) || 1;
    // (The left of the screen: a quarter turn from the way to the camera.)
    const x = shown.x - (back.x / far) * PLANTED.behind + (back.z / far) * PLANTED.aside;
    const z = shown.z - (back.z / far) * PLANTED.behind - (back.x / far) * PLANTED.aside;
    const y = this.heightAt(x, z) + 0.12;
    const umbrella = new Umbrella(this.scene, "umbrella-planted");
    umbrella.root.scaling.setAll(PLANTED.scale);
    umbrella.root.position.set(x, y + PLANTED.from, z);
    this.planted.set(id, { shown: { x: shown.x, z: shown.z, radius: shown.radius, duration: shown.duration, team: shown.team }, umbrella, x, y, z, age: 0, leftAt: -1, stoppedAt: -10 });
  }

  // Leaning the way it goes, whirling about its pole.
  private place({ caster, flight, umbrella, spin, y }: Thrown) {
    const way = flight.back ? Math.atan2(caster.root.position.x - flight.x, caster.root.position.z - flight.z) : flight.angle;
    this.axis.set(Math.cos(way), 0, -Math.sin(way));
    Quaternion.RotationAxisToRef(this.axis, FLYING.lean, this.lean);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, spin, this.turn);
    this.lean.multiplyToRef(this.turn, umbrella.root.rotationQuaternion!);
    umbrella.root.position.set(flight.x, y + FLYING.height, flight.z);
  }

  private drop({ caster, umbrella }: Thrown) {
    umbrella.dispose();
    // (Another one may still be out: never, its cooldown is longer than its flight.)
    caster.character?.umbrellas?.setAway("r", false);
  }
}
