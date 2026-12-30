import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import type { Scene } from "@babylonjs/core/scene";
import { MARKSMAN_SHOT_SPEED, getAbility, terrainHeight } from "@arena/shared";
import { campPalette, type BoltFx } from "./boltFx";
import { BeadFx } from "./beadFx";
import { VOLLEY } from "./slingThrow";
import { billowTexture } from "./billows";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import type { GrappleFx } from "./grappleFx";
import type { HookModel } from "./moonHook";
import { PowderFx, QuarrelFx } from "./powderFx";
import { SmokeFx, type SmokeShown } from "./smokeFx";
import type { SpellLight } from "./spellLights";

// The Marksman's spells (2026-12-30), out of the bricks of the casters' bolt (direction-artistique-sorts.md).
//
// The Mirage: her bead is a real ball of amber glass (BeadFx); her mirrors flash and send theirs with it;
// Passage is two ribbons of light crossing between her and her mirror; High Noon bursts each mirror in a ring of sun as wide
// as what it strikes.
//
// The Nightrunner shoots powder and steel, not magic (PowderFx, QuarrelFx): fire, lead and smoke out of the blunderbuss, its
// strike the bigger the closer; bolts that stay planted. The Contract is one of those bolts, then a jade seal at the feet of his prey, its rim running out with the time left, then a burst; the grapple a hook on its chain;
// the smoke is SmokeFx.

const GLASS = "tireur";
// The rays of her mirrors, of the amber of her bead.
const RAY = "ambre";
const JADE = new Color3(0.2, 0.95, 0.62);
const NOON = new Color3(1, 0.74, 0.26);
const PALETTES = [GLASS, GLASS];
export const MARKSMAN_SPELLS = new Set(["glassBead", "standingMirror", "passage", "highNoon", "buckshot", "contract", "grapple", "smokeBomb", "mirrorRay", "mirrorBurst"]);

const NOON_RADIUS = getAbility("highNoon")?.effects.reduce((r, e) => (e.type === "burstMirrors" ? e.radius : r), 4) ?? 4;
const NOON_TIME = 0.55;
// The blast leaves this long after the order (s), its gun up (see MODEL_SHOTS).
const BLAST_AFTER = 0.08;
// The hook flies this long, and holds while he is hauled (s).
const HOOK = { flight: 0.12, hold: 0.38 };
// A jump of her place follows Passage within this long (s).
const PASSAGE_WITHIN = 0.5;
const SEAL_SIZE = 2.3;

// Seal of the Contract: a ring that runs out clockwise (progress: from 0 to 1), a notched one turning inside.
Effect.ShadersStore.contractSealFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float time;
uniform float progress;
uniform float alpha;
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float turn = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
  float rim = smoothstep(0.80, 0.83, r) * (1.0 - smoothstep(0.93, 0.96, r));
  float left = step(progress, turn);
  float notch = step(0.35, fract(turn * 8.0 + time * 0.25));
  float inner = smoothstep(0.60, 0.62, r) * (1.0 - smoothstep(0.66, 0.68, r)) * notch;
  float pulse = 0.8 + 0.2 * sin(time * (4.0 + 8.0 * progress));
  float light = rim * mix(0.18, 1.0, left) + inner * 0.8;
  vec3 tone = mix(color, vec3(1.0), rim * left * 0.35);
  gl_FragColor = vec4(tone * light * pulse * alpha, 1.0);
}`;

// What it needs of a character (PlayerVisual).
export interface MarksmanActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  // The gesture of the volley goes on.
  whirls: boolean;
  camp: number;
  state: { classId: string; owner?: string; effects: Iterable<{ kind: string; remaining: number; duration: number }> };
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
  muzzle(side: "l" | "r", target?: TransformNode): Vector3 | null;
  // His grapple (null: not loaded, or not his).
  readonly hook: HookModel | null;
  mirrorGlass(): Vector3 | null;
  flashMirror(): void;
}

interface Later {
  left: number;
  run: () => void;
}

export class MarksmanFx {
  // The bolts of the crossbow (its basic attack too, see SpellEffects.basicBolt).
  readonly quarrels: QuarrelFx;
  // The beads of the sling (its basic attack too).
  readonly beads: BeadFx;
  private readonly powder: PowderFx;
  private readonly billows: RawTexture;
  private readonly smoke: SmokeFx;
  private later: Later[] = [];
  private passages: { actor: MarksmanActor; from: Vector3; left: number }[] = [];
  private seals = new Map<string, { mark: FxMark; at: Vector3; seen: boolean }>();
  private noons: { mark: FxMark; at: Vector3; age: number }[] = [];
  private readonly clouds = new Map<string, SmokeShown>();

  constructor(
    scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
    private grapples: GrappleFx,
    private heightAt: (x: number, z: number) => number = terrainHeight,
  ) {
    this.billows = billowTexture(scene);
    this.smoke = new SmokeFx(scene, this.billows);
    this.powder = new PowderFx(scene, this.billows);
    this.quarrels = new QuarrelFx(scene, this.powder);
    this.beads = new BeadFx(scene, heightAt);
  }

  onAbility(abilityId: string, caster: MarksmanActor | undefined, target: MarksmanActor | undefined) {
    if (!caster || !MARKSMAN_SPELLS.has(abilityId)) return;
    const palette = campPalette(PALETTES[caster.camp] ?? GLASS, caster.camp);
    const hand = () => (caster.root.isDisposed() ? null : caster.handPosition(new Vector3()));
    const free = () => caster.handPosition(new Vector3(), "staff");
    switch (abilityId) {
      case "glassBead":
        if (target) this.beads.volley(() => (caster.isAlive ? hand() : null), target.root, caster.sessionId, () => (caster.whirls ? hand() : null));
        break;
      case "mirrorRay":
        caster.flashMirror();
        this.wait(VOLLEY.release, () => caster.flashMirror());
        if (target) this.bolts.shoot(campPalette(RAY, caster.camp), () => caster.mirrorGlass()?.clone() ?? null, target.root, false, caster.sessionId, VOLLEY.release, MARKSMAN_SHOT_SPEED);
        break;
      case "standingMirror":
        this.bolts.tonguesAt(palette, free(), Vector3.Up());
        break;
      case "passage":
        this.passages.push({ actor: caster, from: caster.root.getAbsolutePosition().clone(), left: PASSAGE_WITHIN });
        break;
      case "highNoon":
        this.bolts.burst("flamme", free().addInPlaceFromFloats(0, 0.4, 0), Vector3.Up(), 0.8);
        break;
      case "mirrorBurst": {
        const at = caster.root.getAbsolutePosition().clone();
        const mark = this.marks.take("fxRing", NOON);
        mark.mesh.position.set(at.x, this.heightAt(at.x, at.z) + 0.06, at.z);
        // (The ring of the shader ends at 0.95 of its square.)
        mark.mesh.scaling.setAll((NOON_RADIUS * 2) / 0.95);
        this.noons.push({ mark, at, age: 0 });
        this.bolts.burst("flamme", at.add(new Vector3(0, 1.1, 0)), Vector3.Up(), 2);
        break;
      }
      case "buckshot":
        if (target) this.wait(BLAST_AFTER, () => this.blast(caster, target));
        break;
      case "contract":
        if (target) this.quarrels.shoot(() => (caster.root.isDisposed() ? null : (caster.muzzle("l", target.root) ?? hand())), target.root, caster.sessionId, 0.12, 0.12);
        break;
      case "grapple":
        if (target) {
          const from = () => (caster.root.isDisposed() ? null : caster.muzzle("r", target.root));
          this.grapples.launch(caster.root, target.root, HOOK.flight, HOOK.hold, () => this.bolts.burst(palette, chest(target).addInPlace(front(target, caster)), Vector3.Up(), 0.6), { model: caster.hook, from });
        }
        break;
      case "smokeBomb":
        this.powder.strike(caster.root.getAbsolutePosition().add(new Vector3(0, 0.3, 0)), Vector3.Zero(), 16, 0, 1.4);
        break;
    }
  }

  // The Contract is paid: the seal breaks on the prey. (Its mark alone going says nothing: the prey or the hunter may have died.)
  onPaid(prey: MarksmanActor) {
    this.bolts.burst(GLASS, chest(prey), Vector3.Up(), 1.3);
  }

  private blast(caster: MarksmanActor, target: MarksmanActor) {
    if (caster.root.isDisposed() || target.root.isDisposed()) return;
    const own = caster.muzzle("r", target.root);
    const muzzle = own ?? caster.handPosition(new Vector3(), "staff");
    const aim = chest(target).subtractInPlace(muzzle);
    const gap = aim.length();
    if (gap < 1e-3) return;
    aim.scaleInPlace(1 / gap);
    if (!own) muzzle.addInPlace(aim.scale(Math.min(0.5, gap / 2)));
    // Point-blank it strikes with all of it.
    this.powder.blast(muzzle, aim, gap, Math.max(0, Math.min(1, 1 - (gap - 5) / 10)));
  }

  private wait(seconds: number, run: () => void) {
    this.later.push({ left: seconds, run });
  }

  update(dt: number, actors: Iterable<MarksmanActor>, clouds: Map<string, SmokeShown> | undefined) {
    const due = this.later.filter((one) => (one.left -= dt) <= 0);
    if (due.length) this.later = this.later.filter((one) => one.left > 0);
    for (const one of due) one.run();

    // She is there: the ribbons cross from where she was.
    this.passages = this.passages.filter((one) => {
      one.left -= dt;
      if (one.actor.root.isDisposed()) return false;
      const to = one.actor.root.getAbsolutePosition();
      if (Vector3.DistanceSquared(one.from, to) < 1.5 * 1.5) {
        // (Running meanwhile: a jump counts from where she is now.)
        one.from.copyFrom(to);
        return one.left > 0;
      }
      const palette = campPalette(PALETTES[one.actor.camp] ?? GLASS, one.actor.camp);
      const [a, b] = [one.from.add(CHEST), to.add(CHEST)];
      this.bolts.streak(palette, a, b, 0.16);
      this.bolts.streak(palette, b.add(LOW), a.add(LOW), 0.16);
      this.bolts.burst(palette, a, Vector3.Up(), 1);
      this.bolts.burst(palette, b, Vector3.Up(), 1);
      return false;
    });

    for (const noon of [...this.noons]) {
      noon.age += dt;
      noon.mark.material.setFloat("life", Math.min(1, noon.age / NOON_TIME));
      noon.mark.material.setFloat("alpha", 1.6);
      if (noon.age >= NOON_TIME) {
        this.marks.give(noon.mark);
        this.noons.splice(this.noons.indexOf(noon), 1);
      }
    }

    for (const seal of this.seals.values()) seal.seen = false;
    for (const actor of actors) {
      if (!actor.isAlive) {
        this.quarrels.drop(actor.root);
        continue;
      }
      let contract: { remaining: number; duration: number } | undefined;
      for (const effect of actor.state.effects) {
        if (effect.kind === "contract") contract = effect;
        else if (effect.kind === "toad") this.quarrels.drop(actor.root);
      }
      if (!contract) continue;
      let seal = this.seals.get(actor.sessionId);
      if (!seal) this.seals.set(actor.sessionId, (seal = { mark: this.marks.take("contractSeal", JADE), at: new Vector3(), seen: true }));
      seal.seen = true;
      const p = actor.root.getAbsolutePosition();
      seal.at.copyFrom(p);
      seal.mark.mesh.position.set(p.x, this.heightAt(p.x, p.z) + 0.05, p.z);
      seal.mark.mesh.scaling.setAll(SEAL_SIZE);
      seal.mark.material.setFloat("progress", contract.duration > 0 ? 1 - Math.max(0, contract.remaining) / contract.duration : 0);
    }
    for (const [id, seal] of this.seals) {
      if (seal.seen) continue;
      this.marks.give(seal.mark);
      this.seals.delete(id);
    }

    this.smoke.sync(clouds ?? this.clouds);
    this.smoke.update(dt, this.heightAt);
    this.updateShots(dt);
  }

  // Dust thrown from a point that way (what the Builder raises and brings down: see worksFx.ts).
  dust(at: Vector3, towards: Vector3, puffs: number, scale: number) {
    this.powder.strike(at, towards.negate(), 0, puffs, scale);
  }

  // The beads, the bolts and the powder alone (the tuning page, that has no match).
  updateShots(dt: number) {
    this.beads.update(dt);
    this.quarrels.update(dt);
    this.powder.update(dt);
  }

  lights(out: SpellLight[]) {
    this.beads.lights(out);
    this.powder.lights(out);
    for (const { at, age } of this.noons) out.push({ x: at.x, y: at.y + 1, z: at.z, radius: NOON_RADIUS + 1.5, intensity: 0.9 * (1 - age / NOON_TIME), color: NOON });
    for (const { at } of this.seals.values()) out.push({ x: at.x, y: at.y + 0.5, z: at.z, radius: 2.5, intensity: 0.3, color: JADE });
  }

  clear() {
    this.later = [];
    this.passages = [];
    for (const { mark } of this.noons) this.marks.give(mark);
    this.noons = [];
    for (const { mark } of this.seals.values()) this.marks.give(mark);
    this.seals.clear();
    this.smoke.clear();
    this.beads.clear();
    this.quarrels.clear();
    this.powder.clear();
  }

  dispose() {
    this.clear();
    this.smoke.dispose();
    this.beads.dispose();
    this.quarrels.dispose();
    this.powder.dispose();
    this.billows.dispose();
  }
}

const CHEST = new Vector3(0, BODY_CENTER, 0);
const LOW = new Vector3(0, -0.5, 0);
// From the middle of a body to its side turned to someone (m).
const front = (body: MarksmanActor, to: MarksmanActor) => {
  const way = to.root.getAbsolutePosition().subtract(body.root.getAbsolutePosition());
  return way.scaleInPlace(0.45 / Math.max(0.45, way.length()));
};
const chest = (actor: MarksmanActor) => actor.root.getAbsolutePosition().add(CHEST);
