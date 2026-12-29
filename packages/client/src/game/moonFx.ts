import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { terrainHeight, type CombatEvent } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import type { SpellLight } from "./spellLights";

// The spells of the priest that carries a moon on its back (backMoon.ts, decided on 2026-12-24), out of the bricks of the
// casters' bolt (direction-artistique-sorts.md): a ray of the spell's color leaves the top of the moon straight up to
// the sky. Smite comes down from there as lightning (holyFx.ts draws its strikes); a heal comes down as green light on
// the ally: a wide soft streak, a few thin ones around it like a shower, then a star, a ring on the ground and its light.
//
// The ray leaves a little before the end of the cast, so that what falls is still in step with the server: a cast
// broken in that last quarter of a second shows a ray that brings nothing.

export const HEALING = "soin";
const SMITE = "pretre";
// What each spell sends to the sky (its palette).
const RAYS: Record<string, string> = { smite: SMITE, lightPillar: SMITE, faithCall: SMITE, heal: HEALING, renew: HEALING, instantHeal: HEALING, groupHeal: HEALING };
// The heals that fall on the ally they were cast at; the Group Heal falls on each ally it heals.
const AIMED = new Set(["heal", "renew", "instantHeal"]);

// The ray: how long before the end of a cast it leaves, its height, seconds to get there, its width.
const AHEAD = 0.24;
const RAY_HEIGHT = 15;
const RAY_RUN = 0.16;
const RAY = { width: 0.75, tail: 0.9, hold: 0.08, fade: 0.25 };
const RAY_CORE = { width: 0.3, tail: 1, hold: 0.12, fade: 0.2 };
// A ray that old belongs to an earlier spell.
const RAY_KEPT = 0.8;
const TOP_BURST = 0.8;
// What falls: from how high, seconds to land, its width; the shower around it.
const FALL_HEIGHT = 13;
const FALL_RUN = 0.2;
const FALL = { width: 1.15, tail: 0.75, hold: 0.06, fade: 0.3, ease: 0 };
const DROPS = 6;
const DROP_RUN = 0.3;
const DROP_REACH = 0.75;
const DROP_SPREAD = 0.35;
const DROP = { width: 0.2, tail: 0.3, hold: 0, fade: 0.12, light: false };
const LANDING_BURST = 1.05;
const RING_SIZE = 3.2;
const RING_LIFE = 0.55;
const MARK_LIFT = 0.04;
const LANDING_LIGHT = { radius: 4.5, intensity: 1.7, time: 0.5 };

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);

// What it needs of a character (PlayerVisual).
export interface MoonActor {
  sessionId: string;
  root: { getAbsolutePosition(): Vector3; isEnabled(): boolean; isDisposed(): boolean };
  isAlive: boolean;
  state: { castAbility: string; castElapsed: number; castDuration: number; castSeq: number };
  // The top of the moon on its back (null: it has none).
  moonTop?(out: Vector3): Vector3 | null;
}

interface Ray {
  at: number;
  seq: number;
  ability: string;
  // Its spell went off: another one needs its own.
  spent: boolean;
}

export class MoonFx {
  private rays = new Map<string, Ray>();
  private rings: { mark: FxMark; age: number }[] = [];
  private flashes: { at: Vector3; age: number }[] = [];
  private later: { at: number; run: () => void }[] = [];
  private time = 0;
  private readonly from = new Vector3();

  constructor(
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {}

  update(dt: number, actors: Iterable<MoonActor>) {
    this.time += dt;
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (this.later[i].at > this.time) continue;
      const [due] = this.later.splice(i, 1);
      due.run();
    }
    for (const actor of actors) {
      const { castAbility, castElapsed, castDuration, castSeq } = actor.state;
      if (!RAYS[castAbility] || castDuration <= 0 || castElapsed < castDuration - AHEAD || !actor.isAlive) continue;
      if (this.rays.get(actor.sessionId)?.seq !== castSeq) this.ray(actor, castAbility, castSeq);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.age += dt;
      if (ring.age >= RING_LIFE) {
        this.marks.give(ring.mark);
        this.rings.splice(i, 1);
      } else ring.mark.material.setFloat("life", ring.age / RING_LIFE);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].age += dt;
      if (this.flashes[i].age >= LANDING_LIGHT.time) this.flashes.splice(i, 1);
    }
  }

  // A spell went off (the server's "ability" event).
  onAbility(abilityId: string, caster: MoonActor, target: MoonActor | undefined) {
    if (!RAYS[abilityId]) return;
    // Not cast, or its cast was not seen: its ray leaves now.
    const last = this.rays.get(caster.sessionId);
    if (!last || last.spent || last.ability !== abilityId || this.time - last.at > RAY_KEPT) this.ray(caster, abilityId, caster.state.castSeq);
    // (Kept: the cast may still show for a frame or two, and must not send another.)
    const sent = this.rays.get(caster.sessionId);
    if (sent) sent.spent = true;
    // (A heal without an ally aimed at is for its caster.)
    if (AIMED.has(abilityId)) this.fall(target ?? caster, this.wait(caster));
  }

  onCombat(event: CombatEvent, source: MoonActor | undefined, target: MoonActor | undefined) {
    if (event.abilityId !== "groupHeal" || event.kind !== "heal" || !event.amount || !target || !source?.moonTop?.(this.from)) return;
    this.fall(target, this.wait(source));
  }

  // Seconds until what this caster sent to the sky may come down.
  wait(caster: MoonActor): number {
    const last = this.rays.get(caster.sessionId);
    return last ? Math.max(0, last.at + RAY_RUN - this.time) : 0;
  }

  lights(out: SpellLight[]) {
    const color = this.bolts.colorOf(HEALING);
    if (!color) return;
    for (const { at, age } of this.flashes) {
      const fade = 1 - age / LANDING_LIGHT.time;
      out.push({ x: at.x, y: at.y, z: at.z, radius: LANDING_LIGHT.radius, intensity: LANDING_LIGHT.intensity * fade * fade, color });
    }
  }

  clear() {
    for (const ring of this.rings) this.marks.give(ring.mark);
    this.rings = [];
    this.flashes = [];
    this.later = [];
    this.rays.clear();
  }

  private ray(caster: MoonActor, abilityId: string, seq: number) {
    const top = caster.moonTop?.(this.from);
    if (!top || !caster.root.isEnabled()) return;
    this.rays.set(caster.sessionId, { at: this.time, seq, ability: abilityId, spent: false });
    const palette = RAYS[abilityId];
    const sky = top.add(new Vector3(0, RAY_HEIGHT, 0));
    this.bolts.streak(palette, top, sky, RAY_RUN, RAY);
    this.bolts.streak(palette, top, sky, RAY_RUN * 0.8, RAY_CORE);
    this.bolts.tonguesAt(palette, top, UP);
    this.bolts.burst(palette, top, UP, TOP_BURST, false);
  }

  // Green light comes down on an ally, wherever it goes meanwhile.
  private fall(target: MoonActor, wait: number) {
    const feet = () => {
      if (target.root.isDisposed()) return null;
      const p = target.root.getAbsolutePosition();
      return new Vector3(p.x, p.y + 0.05, p.z);
    };
    this.after(wait, () => {
      const at = feet();
      if (!at) return;
      this.bolts.streak(HEALING, at.add(new Vector3(0, FALL_HEIGHT, 0)), at, FALL_RUN, { ...FALL, follow: feet });
    });
    for (let i = 0; i < DROPS; i++) {
      const around = (i / DROPS) * Math.PI * 2 + Math.random();
      const aside = new Vector3(Math.cos(around), 0, Math.sin(around)).scaleInPlace(DROP_REACH * (0.6 + 0.4 * Math.random()));
      this.after(wait + (i / DROPS) * DROP_SPREAD, () => {
        const at = feet()?.addInPlace(aside);
        if (at) this.bolts.streak(HEALING, at.add(new Vector3(0, FALL_HEIGHT * 0.6, 0)), at, DROP_RUN, DROP);
      });
    }
    this.after(wait + FALL_RUN, () => this.land(target));
  }

  // A heal lands on an ally: a star, a ring on the ground and its light (the hermit's too: see hermitFx.ts).
  land(target: MoonActor) {
      if (target.root.isDisposed() || !target.root.isEnabled()) return;
      const p = target.root.getAbsolutePosition();
      const at = new Vector3(p.x, p.y + 0.05, p.z);
      this.bolts.burst(HEALING, at.add(new Vector3(0, BODY_CENTER, 0)), DOWN, LANDING_BURST, false);
      const mark = this.marks.take("fxRing", this.bolts.colorOf(HEALING)!);
      mark.mesh.position.set(at.x, terrainHeight(at.x, at.z) + MARK_LIFT, at.z);
      mark.mesh.scaling.set(RING_SIZE, 1, RING_SIZE);
      this.rings.push({ mark, age: 0 });
      this.flashes.push({ at: at.add(new Vector3(0, 1.4, 0)), age: 0 });
  }

  private after(seconds: number, run: () => void) {
    if (seconds <= 0) run();
    else this.later.push({ at: this.time + seconds, run });
  }
}
