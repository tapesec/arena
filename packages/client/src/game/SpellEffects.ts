import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Constants } from "@babylonjs/core/Engines/constants";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, MARKSMAN_SHOT_SPEED, getAbility, pullOf, revivesInArea, terrainHeight } from "@arena/shared";
import { GrappleFx } from "./grappleFx";
import { DisarmFx } from "./disarmFx";
import { ThrownWeaponFx } from "./thrownWeaponFx";
import type { CharacterInstance } from "./characterAssets";
import "./overlayIcons";
import * as P from "./particles";
import { ParticleFactory, type Recipe } from "./particles";
import { oneShot, recipeById } from "./particleDefs";
import { ABILITY_FX, BOLT_COLORS, BOLT_LOOKS, PROJECTILE_TRAVEL_TIME, WEAPON_THROWS, isProjectile, flightTime, launchDelay, outcomeDelay, setGestureLengthLookup, setProjectileLookup, type AbilityFx } from "./spellFx";
import { BoltFx, campPalette, campPalettes } from "./boltFx";
import { GUARD_PALETTES, GUARD_SPELLS, GuardFx } from "./guardFx";
import { HOLY_SPELLS, HolyFx } from "./holyFx";
import { FIREBALL_PALETTES, FIREBALL_SPELLS, FireballFx, type FireballActor } from "./fireballFx";
import { FROST_NOVA_SPELLS, FrostNovaFx } from "./frostNovaFx";
import { FxMarks } from "./fxMarks";
import type { Rehearsal } from "./rehearsal";
import { SpriteLayer } from "./spriteLayer";
import { CAMP_EDGES, MELEE_SPELLS, MeleeFx, STEEL, VENOM } from "./meleeFx";
import { BLOOD, BLOOD_PALETTE, BLOOD_SPELLS, BloodFx } from "./bloodFx";
import { DAWN_SPELLS, DawnFx, SUN, SUN_PALETTE, type DawnActor } from "./dawnFx";
import { ARCANE_SPELLS, ArcaneFx } from "./arcaneFx";
import { MARKSMAN_SPELLS, MarksmanFx } from "./marksmanFx";
import { GLOVES, GLOVES_PALETTE, GloveFx } from "./gloveFx";
import { GRAVE_SPELLS, GraveFx } from "./graveFx";
import { SIEGE_SPELLS, SiegeFx } from "./siegeFx";
import { BALE_SPELLS, BaleFx } from "./baleFx";
import { DUNE_SPELLS, DuneFx } from "./duneFx";
import { TRAP_SPELLS, TrapFx } from "./trapFx";
import type { CraftActor, Cues } from "./fxBits";
import type { SpellLight } from "./spellLights";
import { AFFLICTIONS, AREA_REVIVE, BODY_CENTER, OWN_AFFLICTION, VISUALS, type CodeVisual } from "./codeVisuals";

// Moments réglés sur la page de réglage pour une compétence (par défaut, d'après animationTuning.json) : ils
// remplacent l'impact et la zone du code.
export interface TunedMoments {
  // Projectile réglé : il est joué par TargetVisuals (le code n'en dessine pas).
  projectile: boolean;
  impact: boolean;
  zone: boolean;
  zoneParticles: boolean;
}

function tunedMoments(abilityId: string): TunedMoments {
  const tuned = tuningOf(TUNING, abilityId);
  return { projectile: !!tuned?.projectile?.enabled, impact: tuned?.impact !== undefined, zone: tuned?.zone !== undefined, zoneParticles: !!tuned?.zone?.length };
}

const recipes = (ids: string[] | undefined): Recipe[] => (ids ?? []).map(recipeById);
import { StatusFx } from "./statusFx";
import { TargetVisuals } from "./targetVisuals";
import { GroundMarks, setGroundMarkDefs, type GroundMarkDef } from "./groundMarks";
import groundMarks from "./groundMarks.json";
import { Objects3D, setObjectDefs, type ObjectDef } from "./objects3d";
import objects3d from "./objects3d.json";
import { BUILTIN_OVERLAYS, Overlays2D, setOverlayDefs, type OverlayDef } from "./overlays2d";
import overlays2d from "./overlays2d.json";
import type { Scenery } from "./abilityEffects";
import { sequenceLength, tuningOf, zoneCenterIsTarget } from "./abilityAnimations";
import { TUNING } from "./tuning";

// Marques au sol réglées sur la page de réglage (elles remplacent celles de départ de même nom).
setGroundMarkDefs(groundMarks as unknown as Record<string, GroundMarkDef>);
setObjectDefs(objects3d as unknown as Record<string, ObjectDef>);
setOverlayDefs(overlays2d as unknown as Record<string, OverlayDef>);
// Projectile réglé (ou retiré) sur la page de réglage.
setProjectileLookup((abilityId) => tuningOf(TUNING, abilityId)?.projectile?.enabled);
setGestureLengthLookup((abilityId) => {
  const entry = tuningOf(TUNING, abilityId);
  return entry ? sequenceLength(entry) : 0;
});
import type { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";

const SLASH_DURATION = 0.25;
const BUBBLE_POP_DURATION = 0.3;
const BEAM_DURATION = 1.4;
const BEAM_HEIGHT = 9;
// Couleurs de l'éclatement de la bulle, de l'estafilade et du rayon de lumière.
const BUBBLE_POP_COLOR = new Color3(0.75, 0.65, 1);
const SLASH_COLOR = new Color3(1, 0.95, 0.8);
const BEAM_COLOR = new Color3(1, 0.85, 0.45);
// Le disque qui montre la portée exacte d'une zone reste, plus discret quand des particules l'accompagnent.
// The hook stays planted a moment after the haul, then the chain is gone (seconds).
const GRAPPLE_LINGER = 0.25;
const AREA_ALPHA = 0.45;
const AREA_ALPHA_WITH_PARTICLES = 0.22;

const PULSE_DURATION = 0.5;
const MELEE_DURATION = 0.25;
const AREA_DURATION = 0.7;
// Repère des sorts ennemis (décidé le 2026-11-21) : un liseré rouge (celui des noms ennemis) au bord de leurs zones, et
// un anneau rouge bref aux pieds de l'allié qu'un sort ennemi atteint. Les couleurs propres à chaque sort ne changent pas.
const ENEMY_MARK_COLOR = Color3.FromHexString("#ff5a52");
const ENEMY_RING_DURATION = 0.9;
const ENEMY_RING_THICKNESS = 0.12;
const ENEMY_HIT_RADIUS = 0.9;

// The marks of the spells on the ground and over the heads (see FxMarks.take).
const MARKS = ["fxRing", "holyDisc", "holyRunes", "holyWave", "holySun", "guardShield", "iceWallFrost", "riftGash", "frostNovaBurst", "contractSeal", "dropCircle", "dropArrow", "dropGlint"];

// Un effet passager : il vit "duration" secondes et se met à jour à chaque image.
interface TransientEffect {
  mesh: Mesh;
  age: number;
  duration: number;
  // progress : de 0 (début) à 1 (fin).
  animate(progress: number): void;
  onEnd?(): void;
  // Effet interrompu avant sa fin (page de réglage relancée) : arrêter ce qui le suit encore, sans son arrivée.
  onCancel?(): void;
  // Forme de la réserve : rendue à la réserve à la fin au lieu d'être détruite.
  pool?: PooledShape;
  // The light it gives off around its mesh (see SpellLight): color, reach (m), strength at this progress.
  light?: { color: Color3; radius: number; intensity(progress: number): number };
}

// A flash of light without a mesh of its own (the impact of a spell whose visuals are tuned elsewhere).
interface Flash {
  at: Vector3;
  color: Color3;
  radius: number;
  peak: number;
  age: number;
  duration: number;
}

// Light of the spells (see SpellLight): a projectile in flight, the burst on its target, a zone, the beam.
const PROJECTILE_LIGHT = { radius: 4.5, intensity: 1 };
const PULSE_LIGHT = { radius: 3.5, intensity: 1 };
const AREA_LIGHT = { margin: 1.5, intensity: 0.9 };
const BEAM_LIGHT = { radius: 6, intensity: 1.4 };
const SLASH_LIGHT = { radius: 3, intensity: 0.8 };
const FLASH_LIGHT = { radius: 4, intensity: 1.1, duration: 0.5 };

// Formes des effets passagers les plus fréquents (chaque sort, chaque coup spécial) : gardées en réserve et réutilisées.
// Créer un maillage et son matériau prenait 0,5 à 1 ms à chaque fois, de quoi saccader dans les grosses mêlées.
type PooledShape = "projectile" | "pulse" | "melee" | "area" | "slash" | "beam" | "bubblePop";

interface PooledMesh {
  mesh: Mesh;
  material: StandardMaterial;
}

// Effets visuels des compétences : projectiles, impulsions, impacts, zones.
export class SpellEffects {
  private effects: TransientEffect[] = [];
  private flashes: Flash[] = [];
  private pools = new Map<PooledShape, PooledMesh[]>();
  // Grappling hooks and their chains (the Guardian's Chain).
  private grapples: GrappleFx;
  readonly bolts: BoltFx;
  // The Priest's Smite and Light Step (driven by the game: they follow the characters).
  readonly holy: HolyFx;
  // The Arcanist's Fireball: its charge, flight and impact (driven by the game: it follows the characters).
  readonly fireball: FireballFx;
  // The Arcanist's Frost Nova: its burst, cracking ice, shards, blizzard and blades (driven by play()).
  readonly frostNova: FrostNovaFx;
  // The Guardian's melee: the trail of its weapon, its blows (driven by the game: they follow the characters).
  readonly melee: MeleeFx;
  readonly gloves: GloveFx;
  // The Guardian's Guard: its ribbons, whirls and blocks (driven by the game: they follow the characters).
  readonly guard: GuardFx;
  // The Dusk Blade's bleeds, bite, bats and red moon (driven by the game: they follow the characters).
  readonly blood: BloodFx;
  // The Dawn Blade's glints, umbrellas of light, suns and landings (driven by the game too).
  readonly dawn: DawnFx;
  // The Arcanist's Bubble, Mirror Image and Toad (driven by the game too).
  readonly arcane: ArcaneFx;
  // The Marksmen's shots, mirrors, contract and smoke (driven by the game too).
  readonly marksman: MarksmanFx;
  readonly grave: GraveFx;
  // The second set of abilities (2027-01-01): the Builder's, the Necromancer's, the Mirage's, the Nightrunner's.
  readonly siege: SiegeFx;
  readonly bale: BaleFx;
  readonly dune: DuneFx;
  readonly trap: TrapFx;
  private readonly inSight: CraftActor[] = [];
  private readonly everyone: CraftActor[] = [];
  private readonly crafts: readonly (SiegeFx | BaleFx | DuneFx | TrapFx)[];
  // Flat marks of the spells drawn in the bolt's style (rings, circles, halos), shared by HolyFx and MeleeFx.
  readonly fxMarks: FxMarks;
  // Weapons knocked out of a disarmed character's hands (the Guardian's Riposte).
  readonly disarms: DisarmFx;
  private thrownWeapons = new ThrownWeaponFx();
  private particles: ParticleFactory;
  // Effets qui suivent un personnage un moment (brûlure…) : leur point d'attache est recopié à chaque image.
  private attached: { system: ParticleSystem; at: Vector3; anchor: TransformNode; left: number }[] = [];
  // États qui durent (mez, stun, root, bulle), mis à jour à chaque image par le jeu.
  readonly statuses: StatusFx;
  // Impact, état et zone réglés sur la page de réglage.
  readonly targets: TargetVisuals;
  // Marques au sol des compétences réglées.
  readonly marks: GroundMarks;
  // Objets 3D des compétences réglées.
  readonly objects: Objects3D;
  // Affichage 2D (textes, symboles) des compétences réglées.
  readonly overlays: Overlays2D;

  // heightAt : hauteur du sol (le terrain de l'arène en jeu, le sol plat de la page de réglage).
  constructor(
    private scene: Scene,
    heightAt: (x: number, z: number) => number = terrainHeight,
  ) {
    this.particles = new ParticleFactory(scene);
    this.grapples = new GrappleFx(scene);
    const guardPalettes = Object.fromEntries(GUARD_PALETTES.map((name, camp) => [name, CAMP_EDGES[camp]]));
    const spells = campPalettes({ ...BOLT_COLORS, ...FIREBALL_PALETTES }, CAMP_EDGES, BOLT_LOOKS);
    this.bolts = new BoltFx(scene, { ...spells.colors, acier: STEEL, venin: VENOM, [BLOOD_PALETTE]: BLOOD, [SUN_PALETTE]: SUN, [GLOVES_PALETTE]: GLOVES, ...guardPalettes }, { ...spells.looks, [BLOOD_PALETTE]: { pale: 0.35 }, [GLOVES_PALETTE]: { pale: 0.5 } });
    this.fxMarks = new FxMarks(scene);
    this.holy = new HolyFx(scene, this.bolts, this.fxMarks);
    this.fireball = new FireballFx(scene, this.bolts, this.fxMarks, heightAt);
    this.frostNova = new FrostNovaFx(scene, this.bolts, this.fxMarks, heightAt);
    this.melee = new MeleeFx(scene, this.bolts, this.fxMarks);
    this.gloves = new GloveFx(scene, this.bolts, this.fxMarks, heightAt);
    this.guard = new GuardFx(
      scene,
      this.bolts,
      this.fxMarks,
      (actor, out) => this.melee.shieldPoint(actor, out),
      (actor) => this.melee.shieldFrame(actor.character),
    );
    this.blood = new BloodFx(scene, this.bolts, heightAt, CAMP_EDGES);
    this.dawn = new DawnFx(scene, this.bolts, heightAt);
    this.arcane = new ArcaneFx(scene, this.bolts, this.fxMarks);
    this.marksman = new MarksmanFx(scene, this.bolts, this.fxMarks, this.grapples, heightAt);
    this.grave = new GraveFx(scene, this.bolts, heightAt, this.marksman.billows);
    const { quarrels, beads, powder, billows } = this.marksman;
    this.siege = new SiegeFx(scene, this.bolts, this.fxMarks, quarrels, (at, towards, puffs, scale) => this.marksman.dust(at, towards, puffs, scale), billows, heightAt);
    this.bale = new BaleFx(scene, this.bolts, this.fxMarks, heightAt);
    this.dune = new DuneFx(scene, this.bolts, beads, this.fxMarks, billows, heightAt);
    this.trap = new TrapFx(scene, this.bolts, quarrels, powder, heightAt);
    this.crafts = [this.siege, this.bale, this.dune, this.trap];
    this.disarms = new DisarmFx(scene, this.fxMarks, heightAt);
    this.particles.ground = heightAt;
    this.particles.prewarm(P.RECIPES);
    this.marks = new GroundMarks(scene, heightAt);
    this.objects = new Objects3D(scene);
    this.overlays = new Overlays2D(scene);
    this.statuses = new StatusFx(scene, this.particles, this.scenery);
    this.statuses.disarms = this.disarms;
    this.statuses.beforeDisarm = (character) => this.thrownWeapons.giveBack(character);
    // The ice shackles of a root shatter in a burst of frost.
    this.statuses.onShatter = (at) => this.bolts.burst("glace", at, Vector3.Up(), 0.7);
    this.targets = new TargetVisuals(this.particles, TUNING, this.scenery);
    // Un état dont les effets sont réglés ne joue plus les particules ni les objets d'état du code.
    this.statuses.isTuned = (playerId, kind) => this.targets.hasTunedStatus(playerId, kind);
  }

  // Everything the spells draw with, to be shown once before the match (see rehearsal.ts).
  rehearsals(): (() => Rehearsal)[] {
    const shapes: PooledShape[] = ["projectile", "pulse", "melee", "area", "slash", "beam", "bubblePop"];
    return [
      () => this.bolts.rehearse(),
      ...MARKS.map((kind) => () => this.fxMarks.rehearse(kind)),
      ...SpriteLayer.rehearsals(this.scene),
      ...this.fireball.rehearsals(),
      ...this.frostNova.rehearsals(),
      () => this.holy.rehearse(),
      () => this.melee.rehearse(),
      () => this.guard.rehearse(),
      () => this.blood.rehearse(),
      () => this.dawn.rehearse(),
      () => this.arcane.rehearse(),
      () => this.grave.rehearse(),
      () => this.marksman.quarrels.rehearse(),
      () => this.overlays.rehearse(Object.values(BUILTIN_OVERLAYS)),
      ...shapes.map((shape) => () => {
        const item = this.take(shape, Color3.Black(), 0.5);
        return {
          meshes: [item.mesh],
          done: () => {
            item.mesh.setEnabled(false);
            this.pools.set(shape, [...(this.pools.get(shape) ?? []), item]);
          },
        };
      }),
    ];
  }

  // caster et target : les ancres des personnages (absentes si hors de vue).
  // tuned : moments réglés (la page de réglage donne ceux de son brouillon).
  // mark : repère des sorts ennemis (zone d'un lanceur ennemi, sort ennemi qui atteint un allié du joueur).
  play(
    abilityId: string,
    caster: TransformNode | undefined,
    target: TransformNode | undefined,
    tuned = tunedMoments(abilityId),
    // zoneAt: where the server has the zone, when it stays there and bursts later.
    mark: { enemyZone: boolean; enemyHit: boolean; zoneAt?: { x: number; z: number } } = { enemyZone: false, enemyHit: false },
    // The caster's character, for an ability that throws its own weapon.
    casterCharacter: CharacterInstance | null = null,
    // Whether the caster still stands (alive, not stunned): a nova whose caster fell before its release never goes off.
    casterStanding?: () => boolean,
  ) {
    this.frostNova.onAbility(abilityId, caster, casterStanding);
    const fx = ABILITY_FX[abilityId];
    if (!fx) return;
    const visual = VISUALS[abilityId];
    const areaRadius = fx.area ? (getAbility(abilityId)?.radius ?? 0) : 0;
    // L'anneau d'impact suit l'allié touché ; celui de la zone reste où elle a frappé.
    const markHit = (anchor: TransformNode) => {
      if (mark.enemyHit && !anchor.isDisposed()) this.spawnEnemyRing(Vector3.Zero(), ENEMY_HIT_RADIUS, anchor);
    };
    const markZone = (center: Vector3) => {
      if (!mark.enemyZone || !areaRadius) return;
      // (A zone that bursts later stays marked until then: the Pillar of Light.)
      const eruption = getAbility(abilityId)?.effects.find((e) => e.type === "eruption");
      const at = eruption && mark.zoneAt ? new Vector3(mark.zoneAt.x, terrainHeight(mark.zoneAt.x, mark.zoneAt.z), mark.zoneAt.z) : center;
      this.spawnEnemyRing(at, areaRadius, undefined, eruption?.type === "eruption" ? eruption.delay : undefined);
    };
    // Impact et zone réglés sur la page de réglage : ils remplacent ceux du code (voir TargetVisuals).
    const ownImpact = tuned.impact;
    const zoneRecipes = tuned.zone ? [] : recipes(visual?.area);
    // Avec des effets de zone réglés, le disque de portée reste discret.
    const tunedZoneFx = tuned.zoneParticles;

    // Un sort lancé sur soi (soin) n'a pas de trajet.
    if (isProjectile(abilityId) && caster && target && caster !== target) {
      // The Arcanist's Fireball and Frost Bolt are drawn by FireballFx, lights included: only the enemy mark here, as it lands.
      if (FIREBALL_SPELLS.has(abilityId)) {
        if (mark.enemyHit) this.fireball.whenNextLands(abilityId, () => markHit(target));
        return;
      }
      // Un projectile réglé est dessiné ailleurs : on n'attend ici que son arrivée.
      const flight = tuned.projectile ? { core: 0, trail: [] } : visual;
      const pull = pullOf(getAbility(abilityId));
      // A pull throws a real hook on its chain instead of a glowing ball, and keeps it planted during the haul.
      // A weapon throw sends the caster's real weapon spinning, when it holds one (a glowing ball otherwise).
      const flown = flightTime(abilityId, Vector3.Distance(caster.getAbsolutePosition(), target.getAbsolutePosition()));
      const launch = (onArrive: () => void) => {
        if (getAbility(abilityId)?.throwsWeapon) {
          if (casterCharacter && this.throwAndCatch(casterCharacter, target, flown, onArrive)) return;
          this.launchAfter(AUTO_SHOT_RELEASE, fx, flight, caster, target, onArrive, flown);
        } else if (pull) this.grapples.launch(caster, target, pull.flight, pull.duration + GRAPPLE_LINGER, onArrive);
        else if (WEAPON_THROWS.has(abilityId) && casterCharacter && this.thrownWeapons.launch(casterCharacter, target, launchDelay(abilityId), PROJECTILE_TRAVEL_TIME, onArrive)) return;
        else if (launchDelay(abilityId) > 0) this.launchAfter(launchDelay(abilityId), fx, flight, caster, target, onArrive, flown);
        else this.launchProjectile(fx, flight, caster, target, onArrive, undefined, flown);
      };
      launch(() => {
        if (ownImpact) {
          // Its visuals are tuned elsewhere: only its light here.
          this.flash(fx.color, target);
        } else if (visual) this.burst(visual, target);
        else if (fx.shape === "melee") this.spawnMelee(fx.color, target);
        else this.spawnPulse(fx.color, target, 0.6);
        markHit(target);
        if (areaRadius) this.zone(fx, zoneRecipes, tunedZoneFx, target.getAbsolutePosition(), areaRadius);
        markZone(target.getAbsolutePosition());
      });
      return;
    }
    // Une zone centrée sur le lanceur (Déflagration, Soin de groupe) ou sur la cible.
    const anchor = target ?? caster;
    if (!anchor) return;
    // Centrée sur la cible d'un sort offensif (même sans projectile), sinon sur le lanceur.
    const center = zoneCenterIsTarget(abilityId) && target ? target : (caster ?? anchor);
    // A holy spell draws its own zone (the Shockwave's ring).
    if (areaRadius && !HOLY_SPELLS.has(abilityId) && !FROST_NOVA_SPELLS.has(abilityId)) this.zone(fx, zoneRecipes, tunedZoneFx, center.getAbsolutePosition(), areaRadius);
    markZone(center.getAbsolutePosition());
    if (target && target !== caster) markHit(target);
    // The Priest's Smite, Light Step, Holy Shockwave, Divine Shield and Pillar of Light are drawn by HolyFx, lights included.
    if (HOLY_SPELLS.has(abilityId)) return;
    // The blows of the Guardian and of the Blade are drawn by MeleeFx, the Guard by GuardFx, the Blades' own spells by BloodFx and DawnFx, lights included.
    if (MELEE_SPELLS.has(abilityId) || GUARD_SPELLS.has(abilityId) || BLOOD_SPELLS.has(abilityId) || DAWN_SPELLS.has(abilityId)) return;
    if (FIREBALL_SPELLS.has(abilityId) || FROST_NOVA_SPELLS.has(abilityId) || ARCANE_SPELLS.has(abilityId) || MARKSMAN_SPELLS.has(abilityId) || GRAVE_SPELLS.has(abilityId)) return;
    if (SIEGE_SPELLS.has(abilityId) || BALE_SPELLS.has(abilityId) || DUNE_SPELLS.has(abilityId) || TRAP_SPELLS.has(abilityId)) return;
    if (ownImpact) {
      if (fx.shape !== "melee") this.flash(fx.color, anchor);
      return;
    }
    if (visual) this.burst(visual, anchor);
    else if (fx.shape === "melee") this.spawnMelee(fx.color, anchor);
    else this.spawnPulse(fx.color, anchor, 1);
  }

  // The Builder's pickaxe: it whirls to its target in a streak of amber, strikes in a burst of grit, and whirls back.
  private throwAndCatch(thrower: CharacterInstance, target: TransformNode, flight: number, onArrive: () => void): boolean {
    const chest = () => (target.isDisposed() ? null : target.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0)));
    const trail = (weapon: TransformNode, end: () => Vector3 | null) => {
      const to = end();
      if (to) this.bolts.streak("ambre", weapon.getAbsolutePosition().clone(), to, flight, { width: 0.5, tail: 0.45, fade: 0.16, follow: end });
    };
    return this.thrownWeapons.launch(thrower, target, AUTO_SHOT_RELEASE, flight, () => {
      const at = chest();
      if (at) {
        const way = at.subtract(thrower.root.getAbsolutePosition()).normalize();
        this.bolts.burst("ambre", at, way, 1);
        this.marksman.dust(at, way.negate(), 5, 1.2);
      }
      onArrive();
    }, { back: flight, turnsPerSecond: 3.5, onLeave: (weapon) => trail(weapon, chest), onReturn: (weapon, hand) => trail(weapon, () => (hand.isDisposed() ? null : hand.getAbsolutePosition().clone())) });
  }

  // How much the light of spells and their halos grow: 0 by day, 1 at night (set by the game from the hour).
  set night(value: number) {
    this.bolts.glow = 0.85 + 0.45 * value;
  }

  // The light the spells under way give off (see SpellLight), added to out.
  lights(out: SpellLight[]) {
    this.bolts.lights(out);
    this.holy.lights(out);
    this.fireball.lights(out);
    this.frostNova.lights(out);
    this.melee.lights(out);
    this.gloves.lights(out);
    this.guard.lights(out);
    this.blood.lights(out);
    this.dawn.lights(out);
    this.arcane.lights(out);
    this.marksman.lights(out);
    this.grave.lights(out);
    for (const craft of this.crafts) craft.lights(out);
    this.objects.lights(out);
    for (const effect of this.effects) {
      const light = effect.light;
      if (!light || !effect.mesh.isEnabled() || effect.mesh.parent) continue;
      const intensity = light.intensity(Math.min(1, effect.age / effect.duration));
      if (intensity <= 0.01) continue;
      const p = effect.mesh.position;
      out.push({ x: p.x, y: p.y, z: p.z, radius: light.radius, intensity, color: light.color });
    }
    for (const flash of this.flashes) {
      const fade = 1 - flash.age / flash.duration;
      out.push({ x: flash.at.x, y: flash.at.y, z: flash.at.z, radius: flash.radius, intensity: flash.peak * fade * fade, color: flash.color });
    }
  }

  // A flash of light on a character's body, that dies out.
  private flash(color: Color3, anchor: TransformNode) {
    if (anchor.isDisposed()) return;
    const at = anchor.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    this.flashes.push({ at, color, radius: FLASH_LIGHT.radius, peak: FLASH_LIGHT.intensity, age: 0, duration: FLASH_LIGHT.duration });
  }

  // Bolt of a caster's basic attack (see BoltFx): the flame grows in the throwing hand (hand(), the caster's body
  // without one), flies to the target as a comet, and flares there; its edges of the shooter's camp.
  basicBolt(classId: string, hand: () => Vector3 | null, target: TransformNode, camp: number, by: string) {
    // (The Marksmen shoot real things: a bolt of wood and steel, a bead of glass.)
    if (classId === "tireur") {
      if (camp === 1) this.marksman.quarrels.shoot(hand, target, by, undefined, 0, MARKSMAN_SHOT_SPEED);
      else this.marksman.beads.shoot(hand, target, by);
    } else this.bolts.shoot(campPalette(classId, camp), hand, target, false, by);
  }

  // A bolt or a fireball lost on a planted umbrella: it bursts at the edge of the shelter.
  sheltered(abilityId: string, shooter: FireballActor & DawnActor, target: FireballActor & DawnActor) {
    const at = this.dawn.sheltered(shooter, target);
    if (FIREBALL_SPELLS.has(abilityId)) this.fireball.onSheltered(abilityId, shooter, target, at);
    else {
      this.bolts.stop(shooter.sessionId, target.root, at);
      this.marksman.quarrels.stop(shooter.sessionId, target.root, at);
      this.marksman.beads.stop(shooter.sessionId, target.root, at, abilityId !== "auto");
    }
  }

  // Allié relevé par une résurrection de zone (Intervention divine) : la pluie d'étincelles et le rayon de lumière
  // tombent sur lui, pas sur le lanceur. Un impact réglé est joué par TargetVisuals.
  revived(abilityId: string, target: TransformNode, tunedImpact = tunedMoments(abilityId).impact) {
    const ability = getAbility(abilityId);
    if (!ability || !revivesInArea(ability) || tunedImpact) return;
    this.burst(AREA_REVIVE, target);
  }

  // Dégâts magiques subis : la cible brûle (ou gèle…) un instant, selon le type du sort.
  // Un projectile n'a d'effet qu'à son arrivée.
  magicHit(abilityId: string, target: TransformNode, tunedImpact = tunedMoments(abilityId).impact) {
    const school = getAbility(abilityId)?.school;
    // The Fireball and the Frost Bolt have no such look: FireballFx draws their impact.
    if (!school || OWN_AFFLICTION.has(abilityId) || tunedImpact || FIREBALL_SPELLS.has(abilityId)) return;
    const affliction = AFFLICTIONS[school];
    const start = () => {
      if (target.isDisposed()) return;
      for (const recipe of recipes(affliction.recipes)) {
        const at = target.getAbsolutePosition().clone();
        const system = recipe(this.particles, at);
        if (system) this.attached.push({ system, at, anchor: target, left: affliction.duration });
      }
    };
    const delay = outcomeDelay(abilityId);
    if (delay) setTimeout(start, (launchDelay(abilityId) + delay) * 1000);
    else start();
  }

  // La bulle absorbe un coup et éclate : un anneau lumineux qui s'élargit, et des éclats irisés.
  bubblePop(anchor: TransformNode) {
    const center = anchor.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    oneShot(recipeById("bubbleShards")(this.particles, center.clone()));
    const { mesh: ring, material } = this.take("bubblePop", BUBBLE_POP_COLOR, 1);
    ring.position.copyFrom(center);
    this.effects.push({
      mesh: ring,
      pool: "bubblePop",
      age: 0,
      duration: BUBBLE_POP_DURATION,
      animate: (progress) => {
        ring.scaling.setAll(1 + progress * 0.8);
        material.alpha = 1 - progress;
      },
    });
  }

  // Coup critique : gerbe d'étincelles dorées sur la cible.
  critHit(anchor: TransformNode) {
    oneShot(recipeById("critSparks")(this.particles, anchor.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0))));
  }

  // Particules d'impact sur un personnage : à hauteur du corps, ou aux pieds.
  private burst(visual: CodeVisual, anchor: TransformNode) {
    const feet = anchor.getAbsolutePosition();
    const body = feet.add(new Vector3(0, BODY_CENTER, 0));
    for (const recipe of recipes(visual.impact)) oneShot(recipe(this.particles, body.clone()));
    for (const recipe of recipes(visual.ground)) oneShot(recipe(this.particles, feet.clone()));
    if (visual.slash) {
      this.spawnSlash(body);
      oneShot(recipeById("critSparks")(this.particles, body.clone(), 0.6));
    }
    if (visual.beam) this.spawnBeam(feet);
  }

  // Estafilade : croissant lumineux tourné vers la caméra, incliné au hasard, qui s'élargit et s'éteint.
  private spawnSlash(at: Vector3) {
    const { mesh, material } = this.take("slash", SLASH_COLOR, 1);
    mesh.position.copyFrom(at);
    mesh.rotation.z = Math.random() * Math.PI * 2;
    this.effects.push({
      mesh,
      pool: "slash",
      light: { color: SLASH_COLOR, radius: SLASH_LIGHT.radius, intensity: (progress) => SLASH_LIGHT.intensity * (1 - progress) },
      age: 0,
      duration: SLASH_DURATION,
      animate: (progress) => {
        mesh.scaling.setAll(0.8 + progress * 0.6);
        material.alpha = 1 - progress;
      },
    });
  }

  // Rayon de lumière dorée qui descend du ciel sur le personnage, puis s'estompe.
  private spawnBeam(feet: Vector3) {
    const { mesh, material } = this.take("beam", BEAM_COLOR, 0);
    mesh.position.set(feet.x, feet.y + BEAM_HEIGHT / 2, feet.z);
    this.effects.push({
      mesh,
      pool: "beam",
      light: { color: BEAM_COLOR, radius: BEAM_LIGHT.radius, intensity: (progress) => BEAM_LIGHT.intensity * (progress < 0.25 ? progress * 4 : 1 - (progress - 0.25) / 0.75) },
      age: 0,
      duration: BEAM_DURATION,
      animate: (progress) => {
        // Descend du ciel pendant le premier quart, puis s'estompe.
        const drop = Math.min(1, progress * 4);
        mesh.scaling.y = drop;
        mesh.position.y = feet.y + BEAM_HEIGHT * (1 - drop / 2);
        material.alpha = 0.55 * (progress < 0.25 ? 1 : 1 - (progress - 0.25) / 0.75);
      },
    });
  }

  // Zone d'effet : le disque de portée, et les particules qui la remplissent.
  private zone(fx: AbilityFx, recipes: Recipe[], tunedParticles: boolean, center: Vector3, radius: number) {
    this.spawnArea(fx.color, center, radius, recipes.length || tunedParticles ? AREA_ALPHA_WITH_PARTICLES : AREA_ALPHA);
    for (const recipe of recipes) recipe(this.particles, center.clone(), radius);
  }

  update(dt: number) {
    this.frostNova.update(dt);
    for (const flash of this.flashes) flash.age += dt;
    this.flashes = this.flashes.filter((flash) => flash.age < flash.duration);
    this.particles.update();
    this.grapples.update(dt);
    this.bolts.update(dt);
    this.disarms.update(dt);
    this.thrownWeapons.update(dt);

    for (const item of [...this.attached]) {
      item.left -= dt;
      if (!item.anchor.isDisposed()) item.at.copyFrom(item.anchor.getAbsolutePosition());
      if (item.left > 0) continue;
      this.attached = this.attached.filter((a) => a !== item);
      item.system.emitter = item.at.clone();
      item.system.stop();
    }
    for (const effect of [...this.effects]) {
      effect.age += dt;
      if (effect.age >= effect.duration) {
        this.effects = this.effects.filter((e) => e !== effect);
        // Avant de rendre la forme : la fin d'un projectile lit encore sa position.
        effect.onEnd?.();
        this.release(effect);
        continue;
      }
      effect.animate(effect.age / effect.duration);
    }
  }

  // Marques, objets et affichages 2D : après les joueurs d'effets qui les déplacent.
  updateScenery(dt: number) {
    this.marks.update(dt);
    this.objects.update(dt);
    this.overlays.update(dt);
  }

  // Marques au sol et objets 3D, pour les joueurs d'effets.
  // Un seul objet, partagé par tous les joueurs d'effets : le jeu y branche ensuite les sons (sounds).
  private sceneryRef: Scenery | null = null;
  get scenery(): Scenery {
    this.sceneryRef ??= { marks: this.marks, objects: this.objects, overlays: this.overlays, sounds: null };
    return this.sceneryRef;
  }

  // The second set of abilities (see crafts): what the server says was used, then each frame.
  onCraft(abilityId: string, caster: CraftActor | undefined, target: CraftActor | undefined) {
    for (const craft of this.crafts) craft.onAbility(abilityId, caster, target);
  }
  updateCrafts(dt: number, actors: Iterable<CraftActor>) {
    this.inSight.length = 0;
    this.everyone.length = 0;
    // (An iterator is read only once.)
    for (const actor of actors) {
      this.everyone.push(actor);
      if (!actor.unseen) this.inSight.push(actor);
    }
    // (The Mirage's own sand tells where she reappears.)
    for (const craft of this.crafts) craft.update(dt, craft === this.dune ? this.everyone : this.inSight);
  }
  set craftSounds(sounds: Cues) {
    for (const craft of this.crafts) craft.sounds = sounds;
  }

  // Efface les effets passagers en cours (projectiles, impulsions, brûlures…) : la page de réglage relance sa lecture.
  clearTransient() {
    for (const effect of this.effects) {
      effect.onCancel?.();
      this.release(effect);
    }
    this.effects = [];
    this.flashes = [];
    this.grapples.clear();
    this.holy.clear();
    this.fireball.clear();
    this.frostNova.clear();
    this.melee.clear();
    this.gloves.clear();
    this.guard.clear();
    this.blood.clear();
    this.dawn.clear();
    this.arcane.clear();
    this.marksman.clear();
    this.grave.clear();
    for (const craft of this.crafts) craft.clear();
    this.bolts.clear();
    this.disarms.clear();
    this.thrownWeapons.clear();
    for (const item of this.attached) item.system.stop();
    this.attached = [];
  }

  dispose() {
    for (const effect of this.effects) effect.mesh.dispose(false, true);
    for (const pool of this.pools.values()) for (const { mesh } of pool) mesh.dispose(false, true);
    this.pools.clear();
    this.grapples.dispose();
    this.holy.dispose();
    this.fireball.dispose();
    this.frostNova.dispose();
    this.melee.dispose();
    this.gloves.clear();
    this.guard.dispose();
    this.blood.dispose();
    this.dawn.dispose();
    this.arcane.dispose();
    this.marksman.dispose();
    this.grave.dispose();
    for (const craft of this.crafts) craft.dispose();
    this.disarms.clear();
    this.fxMarks.dispose();
    this.bolts.dispose();
    this.thrownWeapons.clear();
    this.statuses.dispose();
    this.targets.dispose();
    this.marks.dispose();
    this.objects.dispose();
    this.overlays.dispose();
    this.particles.dispose();
    this.effects = [];
  }

  // launchProjectile, once the gesture is made (delay, seconds).
  private launchAfter(delay: number, fx: AbilityFx, visual: CodeVisual | undefined, caster: TransformNode, target: TransformNode, onArrive: () => void, duration?: number) {
    setTimeout(() => {
      if (!caster.isDisposed() && !target.isDisposed()) this.launchProjectile(fx, visual, caster, target, onArrive, undefined, duration);
    }, delay * 1000);
  }

  // Projectile qui suit la cible même si elle bouge pendant le vol : un cœur lumineux, et sa traînée de particules.
  // start: where it leaves from (the caster's body by default); duration: its flight (s).
  private launchProjectile(
    fx: AbilityFx,
    visual: CodeVisual | undefined,
    caster: TransformNode,
    target: TransformNode,
    onArrive: () => void,
    start?: Vector3,
    duration = PROJECTILE_TRAVEL_TIME,
  ) {
    const from = start ?? caster.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    const core = visual?.core ?? 0.45;
    const { mesh } = this.take("projectile", fx.color, 1);
    mesh.scaling.setAll(core);
    mesh.isVisible = core > 0;
    mesh.position.copyFrom(from);
    // Les traînées suivent la position du projectile (même vecteur) ; arrêtées à l'arrivée, elles s'éteignent seules.
    const trails = recipes(visual?.trail).map((recipe) => recipe(this.particles, mesh.position));
    const stopTrails = () => {
      for (const trail of trails) {
        if (!trail) continue;
        // L'émetteur ne doit plus suivre le projectile, qui va disparaître.
        trail.emitter = mesh.position.clone();
        trail.stop();
      }
    };
    this.effects.push({
      mesh,
      age: 0,
      duration,
      pool: "projectile",
      light: { color: fx.color, radius: PROJECTILE_LIGHT.radius, intensity: () => PROJECTILE_LIGHT.intensity },
      animate: (progress) => {
        if (target.isDisposed()) return;
        const to = target.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
        Vector3.LerpToRef(from, to, progress, mesh.position);
      },
      onEnd: () => {
        stopTrails();
        if (!target.isDisposed()) onArrive();
      },
      // Les traînées lisent la position de la sphère, qui repartira avec un autre projectile : elles doivent s'arrêter.
      onCancel: stopTrails,
    });
  }

  // Sphère translucide qui grossit et s'estompe autour du personnage.
  private spawnPulse(color: Color3, anchor: TransformNode, size: number) {
    const { mesh, material } = this.take("pulse", color, 0.5);
    this.effects.push({
      mesh,
      pool: "pulse",
      light: { color, radius: PULSE_LIGHT.radius * Math.max(1, size), intensity: (progress) => PULSE_LIGHT.intensity * (1 - progress) },
      age: 0,
      duration: PULSE_DURATION,
      animate: (progress) => {
        if (!anchor.isDisposed()) mesh.position.copyFrom(anchor.getAbsolutePosition()).y += BODY_CENTER;
        mesh.scaling.setAll(size * (0.8 + progress * 1.6));
        material.alpha = 0.5 * (1 - progress);
      },
    });
  }

  // Éclair bref et aplati à l'impact d'un coup spécial de mêlée.
  private spawnMelee(color: Color3, anchor: TransformNode) {
    const { mesh, material } = this.take("melee", color, 0.9);
    mesh.position.copyFrom(anchor.getAbsolutePosition()).y += BODY_CENTER;
    this.effects.push({
      mesh,
      age: 0,
      duration: MELEE_DURATION,
      pool: "melee",
      animate: (progress) => {
        mesh.scaling.set(1.4 * (0.5 + progress), 0.25, 1.4 * (0.5 + progress));
        material.alpha = 0.9 * (1 - progress);
      },
    });
  }

  // Disque au sol qui s'étend jusqu'au rayon de la zone d'effet, puis s'estompe.
  private spawnArea(color: Color3, center: Vector3, radius: number, alpha = AREA_ALPHA) {
    const { mesh, material } = this.take("area", color, alpha);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(center.x, center.y + 0.06, center.z);
    this.effects.push({
      mesh,
      age: 0,
      duration: AREA_DURATION,
      pool: "area",
      light: { color, radius: radius + AREA_LIGHT.margin, intensity: (progress) => AREA_LIGHT.intensity * (1 - progress) },
      animate: (progress) => {
        mesh.scaling.setAll(radius * Math.min(1, 0.3 + progress * 2));
        material.alpha = alpha * (1 - progress);
      },
    });
  }

  // Anneau rouge au sol (bord d'une zone ennemie, ou pieds d'un allié touché) qui s'estompe.
  // parent : l'ancre que l'anneau suit (center est alors relatif à elle).
  private spawnEnemyRing(center: Vector3, radius: number, parent?: TransformNode, duration = ENEMY_RING_DURATION) {
    const tessellation = radius > 3 ? 48 : 24;
    const mesh = CreateTorus("enemyRing", { diameter: radius * 2, thickness: ENEMY_RING_THICKNESS, tessellation }, this.scene);
    const material = this.glowMaterial(ENEMY_MARK_COLOR, 0.95);
    mesh.material = material;
    mesh.isPickable = false;
    if (parent) mesh.parent = parent;
    mesh.position.set(center.x, center.y + 0.08, center.z);
    this.effects.push({
      mesh,
      age: 0,
      duration,
      animate: (progress) => {
        material.alpha = 0.95 * (1 - progress * progress);
      },
    });
  }

  // Forme de la réserve, remise à zéro (position, rotation, échelle), avec sa couleur et son opacité.
  private take(shape: PooledShape, color: Color3, alpha: number): PooledMesh {
    const item = this.pools.get(shape)?.pop() ?? this.createShape(shape);
    const { mesh, material } = item;
    mesh.position.setAll(0);
    mesh.rotation.setAll(0);
    mesh.scaling.setAll(1);
    mesh.isVisible = true;
    mesh.setEnabled(true);
    material.emissiveColor.copyFrom(color);
    material.alpha = alpha;
    return item;
  }

  // Fin d'un effet passager : sa forme retourne à la réserve (cachée), les autres sont détruites.
  private release(effect: TransientEffect) {
    if (!effect.pool) {
      effect.mesh.dispose(false, true);
      return;
    }
    effect.mesh.setEnabled(false);
    const pool = this.pools.get(effect.pool) ?? [];
    pool.push({ mesh: effect.mesh, material: effect.mesh.material as StandardMaterial });
    this.pools.set(effect.pool, pool);
  }

  // Maillage et matériau propres à une forme de la réserve, créés une fois.
  private createShape(shape: PooledShape): PooledMesh {
    let mesh: Mesh;
    switch (shape) {
      case "projectile":
      case "melee":
        mesh = CreateSphere(shape, { diameter: 1, segments: 8 }, this.scene);
        break;
      case "pulse":
        mesh = CreateSphere("pulse", { diameter: 1, segments: 12 }, this.scene);
        break;
      case "area":
        mesh = CreateDisc("area", { radius: 1, tessellation: 48 }, this.scene);
        break;
      case "slash":
        mesh = CreateRibbon("slash", { pathArray: slashPaths(), sideOrientation: Mesh.DOUBLESIDE }, this.scene);
        mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
        break;
      case "beam":
        mesh = CreateCylinder("beam", { height: BEAM_HEIGHT, diameterTop: 1.6, diameterBottom: 1, tessellation: 24, cap: Mesh.NO_CAP }, this.scene);
        break;
      case "bubblePop":
        mesh = CreateTorus("bubblePop", { diameter: 2.4, thickness: 0.1, tessellation: 48 }, this.scene);
        mesh.rotation.x = Math.PI / 2;
        mesh.bakeCurrentTransformIntoVertices();
        mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
        break;
    }
    const material = this.glowMaterial(new Color3(), 1);
    if (shape === "slash" || shape === "beam" || shape === "bubblePop") material.alphaMode = Constants.ALPHA_ADD;
    if (shape === "beam") material.backFaceCulling = false;
    mesh.material = material;
    mesh.isPickable = false;
    return { mesh, material };
  }

  // Matériau lumineux, insensible à l'éclairage de la scène.
  private glowMaterial(color: Color3, alpha: number): StandardMaterial {
    const material = new StandardMaterial("fx", this.scene);
    material.emissiveColor = color;
    material.diffuseColor = Color3.Black();
    material.disableLighting = true;
    material.alpha = alpha;
    return material;
  }
}

// Estafilade : croissant plus épais au milieu, effilé aux deux bouts (bord extérieur, bord intérieur).
function slashPaths(): Vector3[][] {
  const outer: Vector3[] = [];
  const inner: Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const angle = -1.1 + t * 2.2;
    const thickness = 0.28 * Math.sin(Math.PI * t);
    outer.push(new Vector3(Math.sin(angle), Math.cos(angle) - 0.5, 0));
    inner.push(new Vector3(Math.sin(angle) * (1 - thickness), (Math.cos(angle) - 0.5) * (1 - thickness) - thickness * 0.5, 0));
  }
  return [outer, inner];
}
