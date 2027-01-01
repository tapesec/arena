import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { campPalette, type BoltFx } from "./boltFx";
import { ConsumeSign } from "./consumeSign";
import { Bits, GroundHits, Later, chestOf, effectOf, frontOf, type CraftActor, type Cues, type HeightAt } from "./fxBits";
import type { FxMarks } from "./fxMarks";
import { FLAME, GHOST, GLOW, SHAFT, SPARK, WISP } from "./soulSprites";
import { pulse, thread, type Curve } from "./soulThread";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";

// The second book of Tolla, the Necromancer (2027-01-01): the green of her spectral dead, out of her wand.
//
// - Bale Bolt: a cold green fire gathers on her wand, then flies;
// - Consumption: three threads of life run from the target into her wand; then a little
//   skull over its head eats its greatest life (consumeSign.ts);
// - Raise the Dead: a shaft of light out of the body, the ground splits, and its ghost stands up (its look: see PlayerVisual);
// - Bale Link: two strands wound about each other between her and her prey, swollen by what they carry; it snaps.

export const BALE_SPELLS = new Set(["baleBolt", "consumption", "raiseDead", "baleLink", "specterTouch"]);
export const BALE = new Color3(0.36, 1, 0.5);
const PALETTE = "malefique";
const LIT = [0.36, 1, 0.5] as const;
const GATHERED = new Set(["baleBolt", "consumption", "raiseDead"]);
// (m, s; twist: for a whole turn of the strands; every: between two swellings; round: the loops about its chest.)
const LINK = { step: 0.25, open: 0.22, sag: 0.3, width: 0.17, apart: 0.19, twist: 2.2, every: 1.5, speed: 4.5, round: 0.8 };
// How long a wound takes from one end to the other (s).
const PASSES = 0.4;
const spot = new Vector3();
const SHAFT_TIME = 0.9;

interface Link {
  from: CraftActor;
  to: CraftActor;
  age: number;
  seen: boolean;
  // The wounds on their way, from her or back to her.
  passing: { age: number; back: boolean }[];
}

export class BaleFx {
  sounds: Cues = null;
  private readonly sprites: SpriteLayer;
  private readonly bits = new Bits(200);
  private readonly later = new Later();
  private readonly hits: GroundHits;
  private readonly consumed: ConsumeSign;
  private readonly links = new Map<string, Link>();
  private shafts: { at: Vector3; age: number }[] = [];
  private embers: { at: Vector3; power: number }[] = [];
  private ghosts: Vector3[] = [];
  private readonly byId = new Map<string, CraftActor>();
  private time = 0;

  constructor(scene: Scene, private bolts: BoltFx, marks: FxMarks, private heightAt: HeightAt) {
    this.sprites = new SpriteLayer(scene, "fx-bale", "soulSprite", BALE, 640);
    this.hits = new GroundHits(scene, marks, heightAt);
    this.consumed = new ConsumeSign(scene, this.bits);
  }

  onAbility(abilityId: string, caster: CraftActor | undefined, target: CraftActor | undefined) {
    if (!caster || !target || !BALE_SPELLS.has(abilityId)) return;
    const palette = campPalette(PALETTE, caster.camp);
    const wand = () => (caster.root.isDisposed() ? null : caster.handPosition(new Vector3(), "staff"));
    switch (abilityId) {
      case "baleBolt":
        this.bolts.shoot(palette, wand, target.root, false, caster.sessionId, 0.1);
        break;
      case "consumption": {
        const chest = chestOf(target);
        for (let i = 0; i < 3; i++) {
          this.later.in(i * 0.13, () => {
            const to = wand();
            if (!to || target.root.isDisposed()) return;
            const from = chestOf(target).addInPlaceFromFloats((i - 1) * 0.35, 0.25 * (i % 2), 0);
            this.bolts.streak(palette, from, to, 0.34, { width: 0.42, tail: 0.6, fade: 0.24, arc: 0.7 + 0.5 * i, follow: wand });
          });
        }
        this.bolts.burst(palette, frontOf(target, chestOf(caster)), Vector3.Up(), 1);
        this.bits.burst(SPARK, chest, 12, 3, 0.9, 0.2, { gravity: -1 });
        break;
      }
      case "raiseDead": {
        const at = target.root.getAbsolutePosition().clone();
        at.y = this.heightAt(at.x, at.z);
        this.shafts.push({ at, age: 0 });
        this.hits.crack(at, 1.7, 7, 1.3, LIT);
        this.hits.ring(at, 1.9, 0.5, BALE);
        this.bolts.tonguesAt(palette, at.add(new Vector3(0, 0.3, 0)), Vector3.Up());
        this.bits.burst(WISP, at, 14, 3.4, 1.1, 0.7, { gravity: -1.5 });
        const from = wand();
        if (from) this.bolts.streak(palette, from, at.add(new Vector3(0, 0.5, 0)), 0.16, { width: 0.4, tail: 0.5, fade: 0.2, arc: 0.8 });
        break;
      }
      case "baleLink":
        this.bolts.burst(palette, frontOf(target, chestOf(caster)), Vector3.Up(), 0.9);
        break;
      case "specterTouch": {
        const at = frontOf(target, chestOf(caster));
        const way = at.subtract(chestOf(caster)).normalize();
        // Four long nails, slanting across.
        for (let i = 0; i < 3; i++) {
          const side = (i - 1) * 0.26;
          const a = at.add(new Vector3(way.z * (side + 0.42), 0.55, -way.x * (side + 0.42)));
          const b = at.add(new Vector3(way.z * (side - 0.42), -0.5, -way.x * (side - 0.42)));
          this.later.in(i * 0.03, () => this.bolts.streak(palette, a, b, 0.09, { width: 0.2, tail: 0.9, fade: 0.16, light: i === 1 }));
        }
        this.sounds?.({ sound: "spectreFrappe", volume: 0.7 }, at);
        break;
      }
    }
  }

  update(dt: number, actors: Iterable<CraftActor>) {
    this.time += dt;
    this.later.update(dt);
    this.hits.update(dt);
    this.sprites.begin();
    this.embers.length = 0;
    this.ghosts.length = 0;
    this.byId.clear();
    for (const link of this.links.values()) link.seen = false;
    for (const actor of actors) {
      this.byId.set(actor.sessionId, actor);
      if (actor.state.classId === "necromancien") this.consumed.ready();
    }
    for (const actor of this.byId.values()) {
      if (!actor.isAlive) continue;
      if (GATHERED.has(actor.state.castAbility)) this.gather(actor);
      if (actor.state.classId === "specter") this.haunt(actor);
      const withered = effectOf(actor, "withered");
      if (withered) this.consumed.show(actor, withered);
      for (const { kind, source } of actor.state.effects) {
        const mistress = kind === "baleLink" && source ? this.byId.get(source) : undefined;
        if (!mistress?.isAlive) continue;
        const key = `${mistress.sessionId}|${actor.sessionId}`;
        let link = this.links.get(key);
        if (!link) this.links.set(key, (link = { from: mistress, to: actor, age: 0, seen: true, passing: [] }));
        link.seen = true;
        link.from = mistress;
        link.to = actor;
      }
    }
    for (const [key, link] of this.links) {
      link.age += dt;
      if (link.seen) {
        this.bind(link, dt);
        continue;
      }
      this.links.delete(key);
      // (One of them only out of sight: it holds, nothing breaks.)
      if (link.from.unseen || link.to.unseen) continue;
      if (!link.from.root.isDisposed() && !link.to.root.isDisposed()) this.snap(link);
    }
    for (const shaft of this.shafts) {
      shaft.age += dt;
      const t = shaft.age / SHAFT_TIME;
      const tall = 4.2 * Math.min(1, t * 5);
      this.sprites.facing(SHAFT, shaft.at.x, shaft.at.y + tall / 2, shaft.at.z, 1.9 * (1 - 0.5 * t), tall, 0, Math.max(0, 1 - t * t), 0.2, 0);
    }
    this.shafts = this.shafts.filter((shaft) => shaft.age < SHAFT_TIME);
    this.consumed.update(dt, this.sprites);
    this.bits.draw(dt, this.sprites);
    this.sprites.flush(this.time);
  }

  // Cold fire on the tip of her wand, drawn in from around as she casts.
  private gather(actor: CraftActor) {
    const { sprites, time } = this;
    const power = Math.min(1, actor.state.castElapsed / Math.max(0.1, actor.state.castDuration));
    const at = actor.handPosition(new Vector3(), "staff");
    const grown = 0.35 + 0.65 * power;
    const flick = 1 + 0.12 * Math.sin(time * 23);
    const [x, y, z] = [at.x + sprites.back.x * 0.3, at.y + sprites.back.y * 0.3, at.z + sprites.back.z * 0.3];
    sprites.facing(GLOW, x, y, z, 1.7 * grown * flick, 1.7 * grown * flick, 0, 0.8 * grown, 0, 0);
    sprites.facing(FLAME, x, y + 0.2 * grown, z, 0.46 * grown, 0.85 * grown * flick, 0, 1, 0.1, 1);
    for (let i = 0; i < 7; i++) {
      const t = (time * 1.4 + i / 7) % 1;
      const angle = i * 2.4 + t * 5;
      const far = 1.15 * (1 - t);
      sprites.facing(WISP, x + Math.sin(angle) * far, y + Math.cos(angle * 1.3) * far * 0.7, z + Math.cos(angle) * far, 0.34 * (0.4 + t), 0.34 * (0.4 + t), angle, 0.9 * Math.min(1, t * 4), 0, i);
    }
    this.embers.push({ at, power: grown });
  }

  // A ghost has no legs: it trails off in wisps under it.
  private haunt(actor: CraftActor) {
    const at = actor.root.getAbsolutePosition();
    for (let i = 0; i < 8; i++) {
      const t = (this.time * 0.8 + i / 8) % 1;
      const angle = i * 2.4 + this.time;
      const far = 0.34 * (1 - t * 0.5);
      this.sprites.facing(WISP, at.x + Math.sin(angle) * far, at.y + 0.55 - t * 0.75, at.z + Math.cos(angle) * far, 0.75 * (1 - t * 0.5), 0.75 * (1 - t * 0.5), angle, 0.75 * (1 - t), 0, i);
    }
    this.sprites.facing(GLOW, at.x, at.y + 1, at.z, 2.5, 2.9, 0, 0.3 + 0.06 * Math.sin(this.time * 3), 0, 0);
    this.ghosts.push(at);
  }

  // Two strands that wind about each other from her to it, what they carry swelling them on its way; they are wound
  // round its chest. Each wound that goes through it is a little ghost that flies to whoever takes it.
  private bind(link: Link, dt: number) {
    const { from, to, age } = link;
    const { sprites, time } = this;
    const [a, b] = [chestOf(from), chestOf(to)];
    const way = b.subtract(a);
    const gap = way.length();
    if (gap < 0.3) return;
    way.scaleInPlace(1 / gap);
    const side = Vector3.Cross(way, Vector3.Up()).normalize();
    const over = Vector3.Cross(side, way);
    const shown = Math.min(1, age / LINK.open);
    const line: Curve = (t, out) => {
      Vector3.LerpToRef(a, b, t, out);
      const belly = Math.sin(Math.PI * t);
      out.y -= LINK.sag * belly - 0.07 * belly * Math.sin(time * 5 + t * 9);
      return out;
    };
    const strand = (turn: number): Curve => (t, out) => {
      line(t, out);
      const angle = turn + (t * gap * Math.PI * 2) / LINK.twist - time * 2.4;
      // (They meet at both ends.)
      const far = LINK.apart * Math.min(1, t * 6, (1 - t) * 6);
      const [c, s] = [Math.cos(angle) * far, Math.sin(angle) * far];
      return out.addInPlaceFromFloats(over.x * c + side.x * s, over.y * c + side.y * s, over.z * c + side.z * s);
    };
    const pieces = Math.max(6, Math.min(60, Math.ceil(gap / LINK.step)));
    const strands = [strand(0), strand(Math.PI)];
    for (const one of strands) thread(sprites, one, pieces, LINK.width, 0.95, shown);
    if (shown >= 1) {
      // (One strand after the other.)
      const first = (time * LINK.speed) % (LINK.every * 2);
      for (let along = first - LINK.every, i = 0; along < gap; along += LINK.every, i++) {
        if (along > 0) pulse(sprites, strands[i % 2], along / gap, gap, 0.85, 0.52, 1);
      }
      for (let i = 0; i < 6; i++) {
        const t = (time * 0.7 + i / 6) % 1;
        line((i * 0.37 + 0.13) % 1, spot);
        sprites.facing(WISP, spot.x, spot.y + 0.1 + 0.7 * t, spot.z, 0.42 * (1 - 0.4 * t), 0.42 * (1 - 0.4 * t), i, 0.7 * (1 - t), 0, i);
      }
      // Round its chest.
      for (const [turn, lift] of [[0, 0.16], [2.4, -0.16]]) {
        const loop: Curve = (t, out) => {
          const angle = t * Math.PI * 2 + turn + time * 1.6;
          return out.set(b.x + Math.cos(angle) * LINK.round, b.y + lift + 0.13 * Math.sin(angle + turn), b.z + Math.sin(angle) * LINK.round);
        };
        thread(sprites, loop, 18, LINK.width, 0.95);
        pulse(sprites, loop, (time * 0.9 + turn) % 1, LINK.round * 6.3, 0.75, 0.44, 1);
      }
    }
    for (const end of [a, b]) sprites.facing(GLOW, end.x, end.y, end.z, 1.7, 1.7, 0, 0.5 * shown, 0, 0);
    link.passing = link.passing.filter((one) => {
      one.age += dt;
      const t = one.age / PASSES;
      if (t >= 1) {
        this.bits.burst(SPARK, one.back ? a : b, 10, 4, 0.5, 0.26);
        return false;
      }
      const k = one.back ? 1 - t : t;
      pulse(sprites, line, k, gap, 1.9, 0.75, 1, one.back ? -1 : 1);
      line(k, spot);
      sprites.facing(GHOST, spot.x, spot.y + 0.12, spot.z, 1.05, 1.05, 0.12 * Math.sin(time * 20), 1, 0, 0);
      return true;
    });
  }

  // Part of a wound goes through the link: to whoever it binds, or back to her.
  onCombat(event: { kind: string; abilityId: string; sourceId: string; targetId: string }) {
    if (event.abilityId !== "baleLink" || (event.kind !== "damage" && event.kind !== "absorbed")) return;
    const onto = this.links.get(`${event.sourceId}|${event.targetId}`);
    const link = onto ?? this.links.get(`${event.targetId}|${event.sourceId}`);
    // (Bites come fast: a few at a time.)
    if (link && link.passing.length < 3) link.passing.push({ age: 0, back: !onto });
  }

  private snap({ from, to }: Link) {
    const middle = Vector3.Center(chestOf(from), chestOf(to));
    this.bolts.burst(campPalette(PALETTE, from.camp), middle, Vector3.Up(), 0.9);
    this.bits.burst(SPARK, middle, 14, 5, 0.6, 0.24);
    this.sounds?.({ sound: "lienMalefique", volume: 0.5, rate: 1.5 }, middle);
  }

  lights(out: SpellLight[]) {
    this.hits.lights(out);
    for (const { at, power } of this.embers) out.push({ x: at.x, y: at.y, z: at.z, radius: 3.5, intensity: 0.8 * power, color: BALE });
    for (const at of this.ghosts) out.push({ x: at.x, y: at.y + 1, z: at.z, radius: 3.2, intensity: 0.55, color: BALE });
    for (const { at, age } of this.shafts) out.push({ x: at.x, y: at.y + 1.2, z: at.z, radius: 5, intensity: 1.1 * (1 - age / SHAFT_TIME), color: BALE });
    for (const { from, to, seen } of this.links.values()) {
      if (!seen || from.root.isDisposed() || to.root.isDisposed()) continue;
      const p = Vector3.Center(chestOf(from), chestOf(to));
      out.push({ x: p.x, y: p.y, z: p.z, radius: 4, intensity: 0.45, color: BALE });
    }
  }

  clear() {
    this.later.clear();
    this.hits.clear();
    this.bits.clear();
    this.links.clear();
    this.byId.clear();
    this.consumed.clear();
    this.shafts = [];
    this.embers.length = this.ghosts.length = 0;
    this.sprites.clear();
  }

  dispose() {
    this.clear();
    this.consumed.dispose();
    this.sprites.dispose();
  }
}
