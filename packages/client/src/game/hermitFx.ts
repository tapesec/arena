import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { CombatEvent } from "@arena/shared";
import { easedProgress, type BoltFx } from "./boltFx";
import { BODY_CENTER } from "./codeVisuals";
import { HEALING, type MoonActor, type MoonFx } from "./moonFx";
import type { SpellLight } from "./spellLights";

// The spells of the hermit on its donkey (starHorn.ts, decided on 2026-12-24), out of the bricks of the casters' bolt
// (direction-artistique-sorts.md). Heals: a green flame thrown in a high arc by the sun of its crook, which lands on the
// ally (a star, a ring on the ground, its light: those of the moon's heals). Smite: the horn crackles while it is cast,
// then each strike is a bolt of lightning straight from its tip to the target.
//
// A cast heal leaves a little before the end of the cast, to land in step with the server: a cast broken in that last
// moment shows a flame that lands for nothing (as with the moon). An instant one lands that much later.

const HEALS = new Set(["heal", "renew", "instantHeal"]);
const SMITE = "pretre";
// Seconds in the air: by distance, at least and at most. How high the arc goes above its line, likewise.
const SPEED = 38;
const FLIGHT = [0.3, 0.55] as const;
const ARC_SHARE = 0.28;
const ARC = [1.4, 5] as const;
const EASE = 0.3;
const TRAIL = { width: 0.62, tail: 0.5, hold: 0, fade: 0.18, ease: EASE, light: false };
const FLAME = 1.9;
// A throw that old belongs to an earlier spell. Long: a caster hit after the throw has its cast set back, up to a second
// or so, and must not throw again when the spell goes off.
const KEPT = 2.5;
// The crackles around the horn: seconds between two, their reach, width.
const CRACKLE_EVERY = 0.09;
const CRACKLE_REACH = 0.7;
const CRACKLE = { width: 0.14, tail: 1, hold: 0.04, fade: 0.06, jag: 0.12, light: false };
// The bolts from the horn.
const BOLT_RUN = 0.06;
const BOLT = { width: 0.75, tail: 1, hold: 0.12, fade: 0.14, jag: 0.4, light: false };
const BOLT_BACK = { ...BOLT, width: 0.55, jag: 0.3 };
const BOLT_CORE = { width: 0.28, tail: 1, hold: 0.16, fade: 0.1, jag: 0.22, light: false };
const HORN_BURST = 0.55;

const clamp = (value: number, [low, high]: readonly [number, number]) => Math.max(low, Math.min(high, value));

export interface HermitActor extends MoonActor {
  state: MoonActor["state"] & { castTarget: string };
  // Where its spells leave from: the sun of its crook, or its donkey's horn (null: it has none).
  spellSource?(which: "star" | "horn", out: Vector3): Vector3 | null;
}

interface Lob {
  target: HermitActor;
  from: Vector3;
  to: Vector3;
  arc: number;
  age: number;
  flight: number;
  flame: Mesh | null;
  halo: Mesh | null;
}

export class HermitFx {
  private lobs: Lob[] = [];
  // The last heal thrown by each caster: when, for which cast, and whether its spell went off.
  private thrown = new Map<string, { at: number; seq: number; ability: string; spent: boolean }>();
  private time = 0;
  private crackle = 0;
  private readonly from = new Vector3();
  private readonly at = new Vector3();

  constructor(
    private bolts: BoltFx,
    private moon: MoonFx,
  ) {}

  update(dt: number, actors: readonly HermitActor[]) {
    this.time += dt;
    // (First: one thrown below starts with its trail, which moves from the next frame on.)
    for (let i = this.lobs.length - 1; i >= 0; i--) this.updateLob(this.lobs[i], i, dt);
    this.crackle -= dt;
    const crackles = this.crackle <= 0;
    if (crackles) this.crackle = CRACKLE_EVERY;
    for (const actor of actors) {
      const { castAbility, castElapsed, castDuration, castSeq, castTarget } = actor.state;
      if (!castAbility || castDuration <= 0 || !actor.isAlive || !actor.root.isEnabled()) continue;
      if (castAbility === "smite") {
        const tip = crackles ? actor.spellSource?.("horn", this.from) : null;
        // More of them as it fills.
        if (tip && Math.random() < 0.35 + 0.65 * (castElapsed / castDuration)) this.crackleAt(tip);
        continue;
      }
      if (!HEALS.has(castAbility) || this.thrown.get(actor.sessionId)?.seq === castSeq) continue;
      const star = actor.spellSource?.("star", this.from);
      if (!star) continue;
      const target = actors.find((other) => other.sessionId === castTarget) ?? actor;
      if (castElapsed >= castDuration - this.flightTo(star, target)) {
        this.thrown.set(actor.sessionId, { at: this.time, seq: castSeq, ability: castAbility, spent: false });
        this.lob(star, target);
      }
    }
  }

  // A spell went off (the server's "ability" event).
  onAbility(abilityId: string, caster: HermitActor, target: HermitActor | undefined) {
    if (abilityId === "smite") {
      const tip = caster.spellSource?.("horn", this.from);
      if (tip) this.bolts.burst(SMITE, tip, this.towards(tip, target ?? caster), HORN_BURST, false);
      return;
    }
    if (!HEALS.has(abilityId)) return;
    const last = this.thrown.get(caster.sessionId);
    // (The next cast may already show.)
    const same = !!last && (last.seq === caster.state.castSeq || last.seq === caster.state.castSeq - 1);
    if (last && same && !last.spent && last.ability === abilityId && this.time - last.at <= KEPT) {
      last.spent = true;
      return;
    }
    const star = caster.spellSource?.("star", this.from);
    if (!star || !caster.root.isEnabled()) return;
    // (Kept: the cast may still show for a frame or two, and must not throw another.)
    this.thrown.set(caster.sessionId, { at: this.time, seq: caster.state.castSeq, ability: abilityId, spent: true });
    this.lob(star, target ?? caster);
  }

  // The Group Heal: one for each ally that gets health back.
  onCombat(event: CombatEvent, source: HermitActor | undefined, target: HermitActor | undefined) {
    if (event.abilityId !== "groupHeal" || event.kind !== "heal" || !event.amount || !target) return;
    const star = source?.spellSource?.("star", this.from);
    if (star) this.lob(star, target);
  }

  // A strike of Smite, from the tip of the horn to the target's body.
  strike(tip: Vector3, body: Vector3) {
    this.bolts.streak(SMITE, tip, body, BOLT_RUN, BOLT);
    // (A ribbon thins towards its start: the other way round, it is as thick at the horn.)
    this.bolts.streak(SMITE, body, tip, 0.01, BOLT_BACK);
    this.bolts.streak(SMITE, tip, body, BOLT_RUN, BOLT_CORE);
    this.bolts.burst(SMITE, tip, this.at.copyFrom(body).subtractInPlace(tip).normalize(), HORN_BURST * 0.7, false);
  }

  lights(out: SpellLight[]) {
    const color = this.bolts.colorOf(HEALING);
    if (!color) return;
    for (const lob of this.lobs) {
      this.placeOf(lob, this.at);
      out.push({ x: this.at.x, y: this.at.y, z: this.at.z, radius: 4, intensity: 1, color });
    }
  }

  clear() {
    for (const lob of this.lobs) this.drop(lob);
    this.lobs = [];
    this.thrown.clear();
  }

  private crackleAt(tip: Vector3) {
    const way = new Vector3(Math.random() * 2 - 1, Math.random() * 1.4 - 0.4, Math.random() * 2 - 1).normalize();
    this.bolts.streak(SMITE, tip, tip.add(way.scaleInPlace(CRACKLE_REACH * (0.5 + 0.5 * Math.random()))), 0.03, CRACKLE);
  }

  private bodyOf(target: HermitActor, out: Vector3): Vector3 {
    return out.copyFrom(target.root.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0);
  }

  private flightTo(from: Vector3, target: HermitActor): number {
    return clamp(Vector3.Distance(from, this.bodyOf(target, this.at)) / SPEED, FLIGHT);
  }

  private towards(from: Vector3, target: HermitActor): Vector3 {
    const way = this.bodyOf(target, new Vector3()).subtractInPlace(from);
    return way.lengthSquared() > 1e-4 ? way.normalize() : way.set(0, 1, 0);
  }

  private lob(star: Vector3, target: HermitActor) {
    if (target.root.isDisposed()) return;
    const from = star.clone();
    const to = this.bodyOf(target, new Vector3());
    const flight = this.flightTo(from, target);
    const arc = clamp(Vector3.Distance(from, to) * ARC_SHARE, ARC);
    const flame = this.bolts.takePiece("flame", HEALING), halo = this.bolts.takePiece("halo", HEALING);
    // (Placed now: it may be drawn before the next update.)
    if (flame) this.bolts.placeFlame(flame, halo, from, FLAME);
    this.lobs.push({ target, from, to, arc, age: 0, flight, flame, halo });
    const follow = () => (target.root.isDisposed() ? null : this.bodyOf(target, new Vector3()));
    this.bolts.streak(HEALING, from, to, flight, { ...TRAIL, arc, follow });
    const up = to.subtract(from).normalize();
    up.y += 1;
    this.bolts.tonguesAt(HEALING, from, up.normalize());
    this.bolts.burst(HEALING, from, up, 0.6, false);
  }

  // The same path as its trail (see StreakOptions.arc).
  private placeOf(lob: Lob, out: Vector3) {
    const share = easedProgress(lob.age / lob.flight, EASE);
    Vector3.LerpToRef(lob.from, lob.to, share, out);
    out.y += lob.arc * 4 * share * (1 - share);
  }

  private updateLob(lob: Lob, index: number, dt: number) {
    lob.age += dt;
    const gone = lob.target.root.isDisposed();
    if (!gone) this.bodyOf(lob.target, lob.to);
    if (lob.age < lob.flight && !gone) {
      this.placeOf(lob, this.at);
      if (lob.flame) this.bolts.placeFlame(lob.flame, lob.halo, this.at, FLAME);
      return;
    }
    this.drop(lob);
    this.lobs.splice(index, 1);
    if (!gone) this.moon.land(lob.target);
  }

  private drop(lob: Lob) {
    if (lob.flame) this.bolts.givePiece(lob.flame);
    if (lob.halo) this.bolts.givePiece(lob.halo);
  }
}
