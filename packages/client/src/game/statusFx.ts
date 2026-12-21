import { Constants } from "@babylonjs/core/Engines/constants";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { PlacedOverlay } from "./overlays2d";
import { SacrificeLinkFx } from "./sacrificeLinkFx";
import type { Scene } from "@babylonjs/core/scene";
import { RAMPART_RADIUS, disarmOf, getAbility, terrainHeight } from "@arena/shared";
import type { DisarmFx } from "./disarmFx";
import type { ParticleFactory, Recipe } from "./particles";
import { recipeById, setParticleEffectDefs, type ParticleEffectDef } from "./particleDefs";
import particleEffects from "./particleEffects.json";
import type { PlayerVisual } from "./PlayerVisual";
import { hasTunedEffects } from "./abilityAnimations";
import { AbilityEffectPlayer, TEAM_COLORS, type Scenery } from "./abilityEffects";
import { hexToRgb } from "./color";
import { TUNING } from "./tuning";
import { buildCrystals, iceCrystalMaterial, seeded } from "./iceWallFx";
import type { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";

// Effets à particules réglés sur la page de réglage (ils remplacent ceux du code de même nom).
setParticleEffectDefs(particleEffects as unknown as Record<string, ParticleEffectDef>);
// Effet d'incantation prévu dans le code, sauf si le sort a ses effets réglés sur la page de réglage.
const codeCharge = (p: PlayerVisual, abilityId: string) =>
  p.state.castAbility === abilityId && !hasTunedEffects(TUNING, p.state.classId, abilityId);

// Hauteur de la tête des personnages (agrandis à 2,2 m), et du milieu du corps.
const HEAD = 2.35;
const BODY = 1.1;
// Height of the disarm sign above the feet: above the name, like the other indicators.
const DISARM_SIGN_HEIGHT = 3.1;
// How far the weapons of a disarmed character fly when the effect does not say (the tuning page): the Riposte's.
const DISARM_DISTANCE = disarmOf(getAbility("riposte"))?.distance ?? 3;
// Étoiles du stun : nombre, rayon et vitesse de leur ronde (radians par seconde).
const STARS = 3;
const STAR_ORBIT = 0.45;
const STAR_SPEED = 4;
// The root's ice shackles: how many crystals.
const SHACKLE_COUNT = 11;
// Timing (s): the shackles close in SHACKLE_CLOSE and crack over the last SHACKLE_CRACK of the root.
const SHACKLE_CLOSE = 0.22;
const SHACKLE_CRACK = 1.5;
const SHATTER_LIFT = new Vector3(0, 0.35, 0);
const BUBBLE_DIAMETER = 2.4;
// La bulle (un buff, comme le bladeturn de DAoC) ne se montre que lorsqu'elle se forme : 2 s, dont un fondu final.
const BUBBLE_SHOWN = 2;
const BUBBLE_FADE = 0.5;

// Affichage d'un personnage contrôlé ou protégé ; chaque élément n'est créé qu'au premier besoin.
interface PlayerStatus {
  // Point d'attache qui suit le personnage (position et orientation). Les effets n'ont pas le personnage pour
  // parent : à sa disparition, il détruit ses descendants avec leurs matériaux, or ceux-ci sont partagés.
  anchor: TransformNode;
  head: Vector3;
  feet: Vector3;
  mez: ParticleSystem | null;
  stars: TransformNode | null;
  crystals: TransformNode | null;
  // When the ice shackles closed (StatusFx time).
  rootSince: number;
  bubble: Mesh | null;
  // Golden bubble of the Priest's Divine Shield, and when it appeared.
  divine: Mesh | null;
  divineSince: number;
  // Cercles de la Nova de givre en cours d'incantation.
  nova: TransformNode | null;
  // Zone du Rempart au sol (en coordonnées du monde, pas rattachée à l'ancre) et temps écoulé depuis son apparition.
  rampartZone: Mesh | null;
  rampartAge: number;
  tide: { ring: Mesh; ripple: Mesh; age: number } | null;
  // Début de la protection de retour en cours (horloge des effets), pour l'apparition de sa bulle.
  shieldSince: number | null;
  // Angle courant des créneaux (radians).
  rampartAngle: number;

  // Effets continus qui suivent le personnage (Rage, poussière du chant, notes du Barde), par nom.
  auras: Map<string, ParticleSystem>;
  // Effets du geste de compétence en cours (réglés sur animation-lab.html).
  abilityFx: AbilityEffectPlayer;
  body: Vector3;
  // Entre les mains (où se forme un trait en incantation) ; à défaut, au milieu du corps.
  hands: Vector3;
  // Disarmed: the barred sword shown above the head, and where it stands.
  disarm: PlacedOverlay | null;
  // Its weapons were knocked out of its hands (see DisarmFx) and are not back yet.
  weaponsAway: boolean;
  sign: Vector3;
  lastX: number;
  lastZ: number;
}

// Auras continues : recette, point d'attache (pieds, corps, tête) et condition d'affichage.
interface Aura {
  recipe: Recipe;
  // État dont l'aura est le visuel : elle cède la place aux effets réglés pour cet état (voir StatusFx.isTuned).
  kind?: string;
  at: "feet" | "body" | "head" | "hands";
  active: (player: PlayerVisual, speed: number) => boolean;
}
// En dessous de cette vitesse (m/s), un personnage accéléré ne soulève pas de poussière.
const DUST_SPEED = 3;
const AURAS: Record<string, Aura> = {
  rage: { kind: "rage", recipe: recipeById("rageFlames"), at: "feet", active: (p) => p.hasEffect("rage") },
  dust: { recipe: recipeById("speedDust"), at: "feet", active: (p, speed) => (p.hasEffect("speed") || p.hasEffect("ballad")) && speed > DUST_SPEED },
  notes: { recipe: recipeById("notesAura"), at: "head", active: (p) => p.state.song !== "" },
  // Gardien : flammes du Rempart, traînée de la Charge, couronne dorée des alliés du Cri de ralliement.
  rampart: { kind: "rampart", recipe: recipeById("rampartFlames"), at: "feet", active: (p) => p.hasEffect("rampart") },
  charge: { recipe: recipeById("chargeStreak"), at: "body", active: (p) => p.state.charging },
  rally: { kind: "magicImmune", recipe: recipeById("rallyHalo"), at: "head", active: (p) => p.hasEffect("magicImmune") },
  // Arcaniste : la cible de la Brûlure brûle tant que dure le dot ; colonne et éclairs de la Puissance arcanique.
  burn: { kind: "burning", recipe: recipeById("burning"), at: "feet", active: (p) => p.hasEffect("burning") },
  burnSmoke: { kind: "burning", recipe: recipeById("burningSmoke"), at: "feet", active: (p) => p.hasEffect("burning") },
  arcaneColumn: { kind: "arcanePower", recipe: recipeById("arcaneColumn"), at: "feet", active: (p) => p.hasEffect("arcanePower") },
  arcaneSparks: { kind: "arcanePower", recipe: recipeById("arcaneSparks"), at: "feet", active: (p) => p.hasEffect("arcanePower") },
  // Trait de feu et Trait de givre en incantation : le trait se forme entre les mains.
  fireCharge: { recipe: recipeById("fireCharge"), at: "hands", active: (p) => codeCharge(p, "firebolt") },
  frostCharge: { recipe: recipeById("frostCharge"), at: "hands", active: (p) => codeCharge(p, "frostbolt") },
};
// Parcourues à chaque image pour chaque joueur : listes construites une fois.
const AURA_ENTRIES = Object.entries(AURAS);
const AURA_LIST = Object.values(AURAS);

// Incantation de la Nova de givre : cercles concentriques bleus qui s'élargissent depuis l'Arcaniste.
const NOVA_RINGS = 3;
const NOVA_RING_PERIOD = 1.2;
// Zone du Rempart au sol : durée de l'apparition et du fondu final (secondes), vitesse de rotation des créneaux
// (radians par seconde), hauteur au-dessus du sol (mètres).
const RAMPART_APPEAR = 0.5;
// Aura du Kraken (faveur du camp qui l'a achevé, décidée le 2026-12-09) : anneau de marée vert d'eau posé au sol sous
// le joueur. Rayon (m), hauteur au-dessus du sol, respiration (période en s, amplitude), rotation (radians par s),
// onde qui s'en échappe (durée d'un aller, en s ; rayon atteint en part du rayon de l'anneau), apparition (s).
const TIDE_RADIUS = 0.85;
const TIDE_LIFT = 0.06;
const TIDE_BREATH = 2.2;
const TIDE_BREATH_AMOUNT = 0.06;
const TIDE_SPIN = 0.5;
const TIDE_RIPPLE = 1.6;
const TIDE_RIPPLE_REACH = 1.5;
const TIDE_APPEAR = 0.6;
const RAMPART_FADE = 0.8;
const RAMPART_SPIN = 0.15;
// À l'apparition, les créneaux tournent beaucoup plus vite (vitesse en plus, en radians par seconde) puis ralentissent
// jusqu'à leur vitesse normale en RAMPART_SPIN_UP secondes, comme un rempart qui se dresse.
const RAMPART_SPIN_BOOST = 2.5;
const RAMPART_SPIN_UP = 0.8;
const RAMPART_LIFT = 0.12;
// Couleur de la zone (r,g,b) : bleue pour le camp du joueur, rouge pour l'adversaire (comme les tenues).
const RAMPART_ALLY = hexToRgb(TEAM_COLORS.ally);
const RAMPART_ENEMY = hexToRgb(TEAM_COLORS.enemy);

// États qui durent : volutes du mez, étoiles du stun, cristaux de glace du root, bulle irisée.
export class StatusFx {
  private statuses = new Map<PlayerVisual, PlayerStatus>();
  // Instant (en secondes, horloge de StatusFx) où la bulle de chaque joueur a été appliquée, par identifiant.
  private bubbleApplied = new Map<string, number>();
  private starMaterial: StandardMaterial;
  private shackleMaterial: ShaderMaterial;
  // Where a rooted character's shackles shatter (SpellEffects bursts frost there).
  onShatter: ((at: Vector3) => void) | null = null;
  private bubbleMaterial: StandardMaterial;
  private rimMaterial: StandardMaterial;
  private divineMaterial: StandardMaterial | null = null;
  private divineRimMaterial: StandardMaterial | null = null;
  private novaMaterial: StandardMaterial;
  private tideMaterial: StandardMaterial;
  private novaRadius = getAbility("frostNova")?.radius ?? 7;
  // Les effets de l'état (kind) du joueur sont réglés sur la page de réglage : ses visuels du code (particules,
  // cristaux du root, bulle, étoiles du stun, zone du Rempart) ne sont plus joués.
  isTuned: ((playerId: string, kind: string) => boolean) | null = null;
  // Sacrifice links: the arc of blood between a protected ally and its Guardian.
  private links: SacrificeLinkFx;
  // Draws the weapons knocked out of a disarmed character's hands (given by SpellEffects).
  disarms: DisarmFx | null = null;
  // Where the source of an effect stands when it is not among the players given to update (the tuning page's caster).
  linkSource: ((sourceId: string) => TransformNode | undefined) | null = null;
  private time = 0;

  constructor(
    private scene: Scene,
    private particles: ParticleFactory,
    private scenery: Scenery = { marks: null, objects: null },
  ) {
    this.links = new SacrificeLinkFx(scene);
    this.starMaterial = starMaterial(scene);
    this.shackleMaterial = iceCrystalMaterial(scene, "root-shackles");
    // Fully out: the shackles grow by their scale, the glint runs on the shared time.
    this.shackleMaterial.setFloat("rise", 2);
    this.bubbleMaterial = bubbleMaterial(scene);
    this.rimMaterial = rimMaterial(scene);
    this.novaMaterial = novaMaterial(scene);
    this.tideMaterial = tideMaterial(scene);
  }

  // localTeam : équipe du joueur local (zone du Rempart bleue pour son camp, rouge pour l'adversaire).
  update(dt: number, players: Iterable<PlayerVisual>, localTeam: number | null) {
    this.time += dt;
    const seen = new Set<PlayerVisual>();
    for (const player of players) {
      seen.add(player);
      const alive = player.isAlive;
      const mez = alive && player.hasEffect("mez");
      const stun = alive && player.hasEffect("stun");
      const root = alive ? remaining(player, "root") : 0;
      const bubble = alive && player.hasEffect("bubble");
      // Protection de retour (finale) : la même bulle, tant qu'elle dure (temps restant).
      const shield = alive ? remaining(player, "respawnShield") : 0;
      const aura = alive && AURA_LIST.some((a) => a.active(player, Infinity));
      const disarmed = alive && player.hasEffect("disarmed");
      const divine = alive && player.hasEffect("divineShield") && !this.tuned(player, "divineShield");
      const nova = alive && player.state.castAbility === "frostNova";
      const rampart = alive ? remaining(player, "rampart") : 0;
      const blessed = alive && player.hasEffect("krakenBlessing");
      const playing = player.playingAbility();
      let status = this.statuses.get(player);
      if (!status && !mez && !stun && !root && !bubble && !shield && !aura && !disarmed && !divine && !nova && !rampart && !blessed && !playing) continue;
      status ??= this.track(player);
      const speed = Math.hypot(player.root.position.x - status.lastX, player.root.position.z - status.lastZ) / Math.max(dt, 1e-3);
      status.lastX = player.root.position.x;
      status.lastZ = player.root.position.z;
      status.anchor.position.copyFrom(player.root.position);
      status.anchor.rotation.y = player.root.rotation.y;
      status.feet.copyFrom(player.root.position);
      status.head.copyFrom(player.root.position).y += HEAD;
      status.body.copyFrom(player.root.position).y += BODY;
      if (!player.handsPosition(status.hands)) status.hands.copyFrom(status.body);
      status.sign.copyFrom(player.root.position).y += DISARM_SIGN_HEIGHT;
      this.updateDisarm(status, disarmed && !this.tuned(player, "disarmed"));
      this.updateDivine(status, divine);
      this.updateAuras(status, alive, player, speed);
      status.abilityFx.update(player.character, playing, localTeam === null ? undefined : player.state.team === localTeam, false, player.camp);
      this.updateMez(status, mez && !this.tuned(player, "mez"));
      this.updateStars(status, stun && !this.tuned(player, "stun"));
      this.updateRoot(status, this.tuned(player, "root") ? 0 : root, player);
      if (shield > 0) {
        status.shieldSince ??= this.time;
        this.updateBubble(status, true, this.time - status.shieldSince, shield);
      } else {
        // Fin de la protection : une Bulle d'Arcaniste lancée pendant ne réapparaît pas d'un coup, déjà effacée avec elle.
        if (status.shieldSince !== null) {
          const applied = this.bubbleApplied.get(player.sessionId);
          if (applied !== undefined) this.bubbleApplied.set(player.sessionId, Math.min(applied, this.time - BUBBLE_SHOWN));
        }
        status.shieldSince = null;
        this.updateBubble(status, bubble && !this.tuned(player, "bubble"), this.time - (this.bubbleApplied.get(player.sessionId) ?? -Infinity));
      }
      this.updateNova(status, nova);
      this.updateRampartZone(status, this.tuned(player, "rampart") ? 0 : rampart, dt, player.state.team === localTeam);
      // (Le mannequin de l'éditeur n'a pas de sol propre : ses pieds.)
      const ground = player.groundY - player.root.position.y;
      this.updateTide(status, blessed, dt, Number.isFinite(ground) ? ground : 0);
    }
    // Disarm: the weapons fly away from whoever disarmed the character, and come back when the disarm ends (its
    // duration is over, or the character walked onto them).
    for (const player of seen) {
      const status = this.statuses.get(player);
      if (!status) continue;
      const effect = player.isAlive ? [...player.state.effects].find((e) => e.kind === "disarmed") : undefined;
      if (effect && !status.weaponsAway && player.character) {
        // In game the server says where the weapons lie (the spot to walk onto); on the tuning page they fly away
        // from the caster.
        const from = this.rootOf(effect.source, seen);
        const synced = player.state.weaponsX !== undefined && player.state.weaponsZ !== undefined;
        const dx = synced ? player.state.weaponsX! - player.root.position.x : from ? player.root.position.x - from.position.x : 0;
        const dz = synced ? player.state.weaponsZ! - player.root.position.z : from ? player.root.position.z - from.position.z : 0;
        const gap = Math.hypot(dx, dz);
        // Nothing to go by: behind the character.
        const away = gap > 1e-6 ? { x: dx / gap, z: dz / gap } : { x: -Math.sin(player.root.rotation.y), z: -Math.cos(player.root.rotation.y) };
        this.disarms?.knockAway(player.character, away, synced ? gap : effect.value || DISARM_DISTANCE, Infinity);
        status.weaponsAway = true;
      } else if (!effect && status.weaponsAway) {
        if (player.character) this.disarms?.recover(player.character);
        status.weaponsAway = false;
      }
    }
    // Sacrifice links: from each protected ally to the Guardian who cast it, while both are in view.
    for (const player of seen) {
      if (!player.isAlive || this.tuned(player, "sacrificeLink")) continue;
      for (const effect of player.state.effects) {
        if (effect.kind !== "sacrificeLink") continue;
        const guardian = this.rootOf(effect.source, seen);
        if (guardian) this.links.show(guardian, player.root);
      }
    }
    this.links.update(dt);
    // Joueurs disparus (déconnectés, sortis du champ de vision).
    for (const [player, status] of this.statuses) {
      if (seen.has(player) && !player.root.isDisposed()) continue;
      this.updateMez(status, false);
      this.updateDisarm(status, false);
      this.updateDivine(status, false);
      if (status.weaponsAway && player.character) this.disarms?.recover(player.character);
      this.updateAuras(status, false, player, 0);
      status.abilityFx.stopAll();
      status.rampartZone?.dispose(false, true);
      // Détruit les effets du joueur, sans leurs matériaux partagés.
      status.anchor.dispose(false, false);
      this.statuses.delete(player);
    }
  }

  // L'Arcaniste vient de lancer sa bulle : elle se montre pendant 2 s.
  bubbleWasApplied(playerId: string) {
    this.bubbleApplied.set(playerId, this.time);
  }

  dispose() {
    this.links.dispose();
    this.shackleMaterial.dispose();
    this.divineMaterial?.dispose();
    this.divineRimMaterial?.dispose();
    for (const status of this.statuses.values()) {
      // Arrête aussi les sons en boucle des gestes en cours.
      status.abilityFx.stopAll();
      status.anchor.dispose(false, false);
    }
    this.statuses.clear();
  }

  private track(player: PlayerVisual): PlayerStatus {
    const anchor = new TransformNode("statusAnchor", this.scene);
    anchor.position.copyFrom(player.root.position);
    const status: PlayerStatus = {
      anchor,
      head: new Vector3(),
      feet: new Vector3(),
      mez: null,
      stars: null,
      crystals: null,
      rootSince: 0,
      bubble: null,
      divine: null,
      divineSince: 0,
      nova: null,
      rampartZone: null,
      rampartAge: 0,
      tide: null,
      shieldSince: null,
      rampartAngle: 0,

      auras: new Map(),
      abilityFx: new AbilityEffectPlayer(this.particles, this.scenery),
      body: new Vector3(),
      hands: new Vector3(),
      disarm: null,
      weaponsAway: false,
      sign: new Vector3(),
      lastX: player.root.position.x,
      lastZ: player.root.position.z,
    };
    this.statuses.set(player, status);
    return status;
  }

  private tuned(player: PlayerVisual, kind: string): boolean {
    return this.isTuned?.(player.sessionId, kind) ?? false;
  }

  // Démarre ou arrête chaque aura continue selon l'état du personnage.
  private updateAuras(status: PlayerStatus, alive: boolean, player: PlayerVisual, speed: number) {
    for (const [name, aura] of AURA_ENTRIES) {
      const active = alive && aura.active(player, speed) && !(aura.kind && this.tuned(player, aura.kind));
      const system = status.auras.get(name);
      if (active && !system) {
        const created = aura.recipe(this.particles, status[aura.at]);
        if (created) status.auras.set(name, created);
      } else if (!active && system) {
        system.emitter = status[aura.at].clone();
        system.stop();
        status.auras.delete(name);
      }
    }
  }

  // Where the source of an effect stands: among the players in view, else as the tuning page tells (its caster).
  private rootOf(sourceId: string, seen: Set<PlayerVisual>): TransformNode | undefined {
    for (const other of seen) if (other.sessionId === sourceId && other.isAlive) return other.root;
    return this.linkSource?.(sourceId);
  }

  // Disarmed (the Guardian's Riposte): a barred sword above the head while it lasts, so the player sees at once that
  // the weapons are gone (overlay "disarmed", tunable on the tuning page).
  private updateDisarm(status: PlayerStatus, active: boolean) {
    if (active && !status.disarm) status.disarm = this.scenery.overlays?.create("disarmed", status.sign) ?? null;
    if (!active && status.disarm) {
      status.disarm.stop();
      status.disarm = null;
    }
  }

  // Volutes violettes autour de la tête, tant que dure le mez (les « Zzz » sont affichés à part).
  private updateMez(status: PlayerStatus, active: boolean) {
    if (active && !status.mez) status.mez = recipeById("mezHalo")(this.particles, status.head);
    if (!active && status.mez) {
      status.mez.emitter = status.head.clone();
      status.mez.stop();
      status.mez = null;
    }
  }

  // Étoiles dorées qui tournent autour de la tête.
  private updateStars(status: PlayerStatus, active: boolean) {
    if (active && !status.stars) {
      status.stars = new TransformNode("stunStars", this.scene);
      status.stars.parent = status.anchor;
      status.stars.position.y = HEAD + 0.1;
      for (let i = 0; i < STARS; i++) {
        const star = sharedForm(this.scene, "stunStar", () => CreatePlane("stunStar", { size: 0.32 }, this.scene));
        star.material = this.starMaterial;
        star.billboardMode = Mesh.BILLBOARDMODE_ALL;
        star.isPickable = false;
        star.parent = status.stars;
      }
    }
    if (!active && status.stars) {
      status.stars.dispose();
      status.stars = null;
    }
    // Une étoile tournée vers la caméra ignore la rotation de son parent : on place chacune sur son cercle.
    if (status.stars) {
      status.stars.getChildMeshes().forEach((star, i) => {
        const angle = this.time * STAR_SPEED + (i / STARS) * Math.PI * 2;
        star.position.set(Math.cos(angle) * STAR_ORBIT, Math.sin(angle * 2) * 0.05, Math.sin(angle) * STAR_ORBIT);
      });
    }
  }

  // Rooted (the Frost Nova): ice shackles close round the ankles for as long as it lasts, in the flat style of the
  // Ice Wall's crystals (direction-artistique-sorts.md); they crack in the last second and a half, then shatter in a
  // burst of frost when the character is free (damage, the end of the root, death).
  private updateRoot(status: PlayerStatus, left: number, player: PlayerVisual) {
    if (left > 0 && !status.crystals) {
      status.crystals = shackles(this.scene, this.shackleMaterial, player.sessionId);
      status.crystals.parent = status.anchor;
      status.rootSince = this.time;
    }
    if (left <= 0 && status.crystals) {
      status.crystals.dispose();
      status.crystals = null;
      this.onShatter?.(status.feet.add(SHATTER_LIFT));
      return;
    }
    const mesh = status.crystals;
    if (!mesh) return;
    // Closing with a snap (overshoot), then cracking: a shiver, a little lower.
    const t = Math.min(1, (this.time - status.rootSince) / SHACKLE_CLOSE);
    const snap = 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
    const cracking = Math.max(0, 1 - left / SHACKLE_CRACK);
    const shiver = cracking * 0.035 * Math.sin(this.time * 55);
    mesh.scaling.set(1 + shiver, Math.max(0.01, snap) * (1 - cracking * 0.12), 1 - shiver);
    this.shackleMaterial.setFloat("time", this.time);
  }

  // Nova de givre en incantation : des anneaux bleus semi-transparents partent de l'Arcaniste jusqu'au bord de la
  // zone, l'un après l'autre, en s'estompant.
  private updateNova(status: PlayerStatus, active: boolean) {
    if (active && !status.nova) {
      status.nova = new TransformNode("novaRings", this.scene);
      status.nova.parent = status.anchor;
      for (let i = 0; i < NOVA_RINGS; i++) {
        const ring = CreateTorus("novaRing", { diameter: 2, thickness: 0.04, tessellation: 64 }, this.scene);
        ring.material = this.novaMaterial;
        ring.isPickable = false;
        ring.parent = status.nova;
        ring.position.y = 0.08;
        const disc = CreateDisc("novaDisc", { radius: 1, tessellation: 64 }, this.scene);
        disc.material = this.novaMaterial;
        disc.isPickable = false;
        disc.rotation.x = Math.PI / 2;
        disc.position.y = -0.03;
        disc.parent = ring;
        disc.visibility = 0.25;
      }
    }
    if (!active && status.nova) {
      status.nova.dispose();
      status.nova = null;
    }
    if (!status.nova) return;
    status.nova.getChildMeshes(true).forEach((ring, i) => {
      const phase = (this.time / NOVA_RING_PERIOD + i / NOVA_RINGS) % 1;
      ring.scaling.set(this.novaRadius * phase, 1, this.novaRadius * phase);
      ring.visibility = 0.8 * (1 - phase);
      for (const disc of ring.getChildMeshes()) disc.visibility = 0.2 * (1 - phase);
    });
  }

  // Rempart : la zone protégée (30 m) est marquée au sol, pour tous les joueurs : bord crénelé qui tourne et léger
  // voile vers l'intérieur, bleus pour un Rempart de son camp, rouges pour celui de l'adversaire (ally). Le Gardien est figé pendant tout l'effet : la zone épouse le
  // relief une fois pour toutes. left : temps restant du Rempart (0 quand il n'y en a pas, ou quand son état est réglé sur
  // la page de réglage : la zone réglée la remplace).
  private updateRampartZone(status: PlayerStatus, left: number, dt: number, ally: boolean) {
    if (left > 0 && !status.rampartZone) {
      status.rampartZone = terrainDisc(this.scene, status.feet.x, status.feet.z, RAMPART_RADIUS);
      // Un matériau par zone (texture comprise) : chaque Rempart tourne à son rythme, depuis son apparition.
      status.rampartZone.material = rampartZoneMaterial(this.scene, ally ? RAMPART_ALLY : RAMPART_ENEMY);
      status.rampartAge = 0;
      status.rampartAngle = Math.random() * Math.PI * 2;
    }
    if (left <= 0 && status.rampartZone) {
      status.rampartZone.dispose(false, true);
      status.rampartZone = null;
    }
    if (!status.rampartZone) return;
    status.rampartAge += dt;
    const boost = Math.max(0, 1 - status.rampartAge / RAMPART_SPIN_UP) ** 2;
    status.rampartAngle += dt * (RAMPART_SPIN + RAMPART_SPIN_BOOST * boost);
    ((status.rampartZone.material as StandardMaterial).diffuseTexture as DynamicTexture).wAng = status.rampartAngle;
    const appear = Math.min(1, status.rampartAge / RAMPART_APPEAR);
    status.rampartZone.visibility = Math.min(appear, left / RAMPART_FADE, 1) * (0.85 + Math.sin(this.time * 2.5) * 0.15);
  }

  // Aura du Kraken : un anneau lumineux qui respire et tourne lentement sous les pieds, et une onde qui s'en échappe
  // et s'efface, en boucle. Il suit le joueur (posé à la hauteur de ses pieds, comme le cercle de cible).
  // ground : hauteur du sol sous le joueur par rapport à ses pieds (négative quand une colonne d'eau le soulève).
  private updateTide(status: PlayerStatus, active: boolean, dt: number, ground: number) {
    if (active && !status.tide) {
      const disc = (name: string) => {
        const mesh = CreateDisc(name, { radius: TIDE_RADIUS, tessellation: 48 }, this.scene);
        mesh.material = this.tideMaterial;
        mesh.isPickable = false;
        mesh.parent = status.anchor;
        mesh.rotation.x = Math.PI / 2;
        mesh.position.y = TIDE_LIFT;
        return mesh;
      };
      status.tide = { ring: disc("krakenTide"), ripple: disc("krakenTideRipple"), age: 0 };
    }
    if (!active && status.tide) {
      status.tide.ring.dispose(false, false);
      status.tide.ripple.dispose(false, false);
      status.tide = null;
    }
    const tide = status.tide;
    if (!tide) return;
    tide.age += dt;
    tide.ring.position.y = tide.ripple.position.y = ground + TIDE_LIFT;
    const appear = Math.min(1, tide.age / TIDE_APPEAR);
    tide.ring.scaling.setAll(appear * (1 + Math.sin((tide.age / TIDE_BREATH) * Math.PI * 2) * TIDE_BREATH_AMOUNT));
    tide.ring.rotation.y += dt * TIDE_SPIN;
    tide.ring.visibility = appear * 0.9;
    // L'onde part de l'anneau et s'étend en s'effaçant.
    const p = (tide.age % TIDE_RIPPLE) / TIDE_RIPPLE;
    tide.ripple.scaling.setAll(appear * (1 + p * (TIDE_RIPPLE_REACH - 1)));
    tide.ripple.visibility = appear * 0.55 * (1 - p) ** 1.5;
  }

  // Divine Shield: the same bubble as the Arcanist's, golden, for as long as the shield holds.
  private updateDivine(status: PlayerStatus, active: boolean) {
    if (active && !status.divine) {
      this.divineMaterial ??= goldMaterial(this.scene, "divineBubble", 0.14, false);
      this.divineRimMaterial ??= goldMaterial(this.scene, "divineBubbleRim", 0.85, true);
      const bubble = CreateSphere("divineBubble", { diameter: BUBBLE_DIAMETER, segments: 24 }, this.scene);
      bubble.material = this.divineMaterial;
      bubble.isPickable = false;
      bubble.parent = status.anchor;
      bubble.position.y = BODY;
      const rim = CreateTorus("divineBubbleRim", { diameter: BUBBLE_DIAMETER - 0.05, thickness: 0.07, tessellation: 64 }, this.scene);
      rim.material = this.divineRimMaterial;
      rim.isPickable = false;
      // Laid in the plane of the screen: facing the camera, it draws the outline of the sphere.
      rim.rotation.x = Math.PI / 2;
      rim.bakeCurrentTransformIntoVertices();
      rim.billboardMode = Mesh.BILLBOARDMODE_ALL;
      rim.parent = bubble;
      status.divine = bubble;
      status.divineSince = this.time;
    }
    if (!active && status.divine) {
      status.divine.dispose();
      status.divine = null;
    }
    if (!status.divine) return;
    const appear = Math.min(1, (this.time - status.divineSince) / 0.2);
    // Slightly wider than the Arcanist's bubble, so that both can be told apart on the same character.
    status.divine.scaling.setAll(1.06 * (0.85 + 0.15 * appear) * (1 + Math.sin(this.time * 3) * 0.025));
    status.divine.visibility = appear;
    for (const child of status.divine.getChildMeshes()) child.visibility = appear;
  }

  // Bulle irisée : un volume à peine teinté et un anneau lumineux sur son contour, toujours tourné vers la caméra.
  // Elle n'apparaît que 2 s après son lancement (voir bubbleWasApplied), pas quand un adversaire entre dans le
  // champ de vision avec sa bulle déjà posée. age : temps écoulé depuis le lancement.
  // left : temps restant d'une bulle qui dure (protection de retour) ; sans lui, celle de l'Arcaniste, montrée
  // BUBBLE_SHOWN secondes.
  private updateBubble(status: PlayerStatus, active: boolean, age: number, left = Infinity) {
    const lasting = left !== Infinity;
    const shown = active && age >= 0 && (lasting ? left > 0 : age < BUBBLE_SHOWN);
    if (shown && !status.bubble) {
      status.bubble = CreateSphere("bubble", { diameter: BUBBLE_DIAMETER, segments: 24 }, this.scene);
      status.bubble.material = this.bubbleMaterial;
      status.bubble.isPickable = false;
      status.bubble.parent = status.anchor;
      status.bubble.position.y = BODY;
      const rim = CreateTorus("bubbleRim", { diameter: BUBBLE_DIAMETER - 0.05, thickness: 0.07, tessellation: 64 }, this.scene);
      rim.material = this.rimMaterial;
      rim.isPickable = false;
      // L'anneau est couché dans le plan de l'écran : tourné vers la caméra, il dessine le contour de la sphère.
      rim.rotation.x = Math.PI / 2;
      rim.bakeCurrentTransformIntoVertices();
      rim.billboardMode = Mesh.BILLBOARDMODE_ALL;
      rim.parent = status.bubble;
    }
    if (!shown && status.bubble) {
      status.bubble.dispose();
      status.bubble = null;
    }
    if (!status.bubble) return;
    // Apparition rapide, respiration légère, fondu final.
    const appear = Math.min(1, age / 0.2);
    const fade = Math.min(1, (lasting ? left : BUBBLE_SHOWN - age) / BUBBLE_FADE);
    status.bubble.scaling.setAll((0.85 + 0.15 * appear) * (1 + Math.sin(this.time * 3) * 0.025));
    const visibility = Math.min(appear, fade);
    status.bubble.visibility = visibility;
    for (const child of status.bubble.getChildMeshes()) child.visibility = visibility;
    // Teinte qui tourne lentement entre le bleu, le violet et le rose (matériaux partagés : toutes les bulles ensemble).
    const hue = 265 + Math.sin(this.time * 0.8) * 45;
    Color3.HSVtoRGBToRef(hue, 0.55, 1, this.rimMaterial.emissiveColor);
    Color3.HSVtoRGBToRef(hue, 0.5, 0.8, this.bubbleMaterial.emissiveColor);
  }
}

// Temps restant d'un effet sur le personnage (0 s'il ne l'a pas).
function remaining(player: PlayerVisual, kind: string): number {
  for (const effect of player.state.effects) if (effect.kind === kind) return Math.max(effect.remaining, 0.01);
  return 0;
}

// Modèles cachés des formes répétées (étoiles du stun, cristaux du root), un par scène : chaque exemplaire partage
// leur géométrie au lieu de la recalculer (bien plus rapide qu'un nouveau maillage à chaque contrôle).
const formModels = new WeakMap<Scene, Map<string, Mesh>>();
function sharedForm(scene: Scene, key: string, build: () => Mesh): Mesh {
  let models = formModels.get(scene);
  if (!models) formModels.set(scene, (models = new Map()));
  let model = models.get(key);
  if (!model || model.isDisposed()) {
    model = build();
    model.isPickable = false;
    model.setEnabled(false);
    models.set(key, model);
  }
  const mesh = new Mesh(key, scene);
  model.geometry?.applyToMesh(mesh);
  return mesh;
}

// The ice shackles: a tight ring of small crystals round the ankles, leaning outwards, the same for everyone who sees
// the character (seeded by its id).
function shackles(scene: Scene, material: ShaderMaterial, id: string): Mesh {
  const random = seeded(`shackles-${id}`);
  const mesh = buildCrystals(scene, "root-shackles", random, (crystal) => {
    for (let i = 0; i < SHACKLE_COUNT; i++) {
      const a = (i / SHACKLE_COUNT) * Math.PI * 2 + random() * 0.4;
      const r = 0.34 + random() * 0.1;
      const lean = 0.35 + random() * 0.25;
      crystal(Math.cos(a) * r, Math.sin(a) * r, 0.09 + random() * 0.06, 0.38 + random() * 0.32, Math.sin(a) * lean, Math.cos(a) * lean, i / SHACKLE_COUNT);
    }
  });
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

// Étoile dorée à cinq branches, dessinée par le jeu, lumineuse.
function starMaterial(scene: Scene): StandardMaterial {
  const size = 64;
  const texture = new DynamicTexture("stunStar", size, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? size * 0.48 : size * 0.2;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = "#ffe14a";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#fff8c0";
  ctx.stroke();
  texture.hasAlpha = true;
  texture.update();
  const material = new StandardMaterial("stunStar", scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.emissiveColor = new Color3(1, 0.85, 0.3);
  material.disableLighting = true;
  material.backFaceCulling = false;
  return material;
}

// Anneaux de la Nova de givre : bleu glacé, lumineux, en mode additif.
function novaMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial("novaRing", scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveColor = new Color3(0.35, 0.7, 1);
  material.disableLighting = true;
  material.alphaMode = Constants.ALPHA_ADD;
  material.backFaceCulling = false;
  material.alpha = 0.6;
  return material;
}

// Anneau de marée de l'aura du Kraken : texture transparente dessinée par le jeu, un anneau vert d'eau lumineux au
// bord doux, ourlé de petites vagues, lueur qui s'efface vers le centre (lumineux : se lit sur l'herbe et la nuit).
function tideMaterial(scene: Scene): StandardMaterial {
  const size = 256;
  const texture = new DynamicTexture("krakenTide", size, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  // Lueur intérieure.
  const glow = ctx.createRadialGradient(c, c, c * 0.45, c, c, c * 0.86);
  glow.addColorStop(0, "rgba(40, 220, 150, 0)");
  glow.addColorStop(1, "rgba(40, 220, 150, 0.35)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.86, 0, Math.PI * 2);
  ctx.fill();
  // L'anneau, ondulé : douze petites vagues sur son bord.
  ctx.lineWidth = c * 0.08;
  ctx.strokeStyle = "rgba(150, 255, 200, 0.95)";
  ctx.shadowColor = "rgba(60, 240, 170, 1)";
  ctx.shadowBlur = c * 0.08;
  ctx.beginPath();
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const r = c * (0.84 + Math.sin(a * 12) * 0.025);
    if (i === 0) ctx.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    else ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.stroke();
  texture.update();
  texture.hasAlpha = true;
  const material = new StandardMaterial("krakenTide", scene);
  material.diffuseTexture = texture;
  material.opacityTexture = texture;
  material.emissiveColor = new Color3(0.4, 1, 0.75);
  material.disableLighting = true;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.alphaMode = Constants.ALPHA_ADD;
  material.zOffset = -2;
  return material;
}

// Disque de rayon donné, centré en (x, z), qui épouse le relief du terrain (légèrement au-dessus).
function terrainDisc(scene: Scene, x: number, z: number, radius: number): Mesh {
  const size = radius * 2;
  const mesh = CreateGround("rampartZone", { width: size, height: size, subdivisions: Math.ceil(size / 1.5), updatable: true }, scene);
  mesh.position.set(x, 0, z);
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i + 1] = terrainHeight(x + positions[i], z + positions[i + 2]) + RAMPART_LIFT;
  }
  mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
  mesh.refreshBoundingInfo();
  mesh.isPickable = false;
  return mesh;
}

// Zone du Rempart : texture transparente dessinée par le jeu. Bord crénelé comme le sommet d'une tour vue de
// dessus, voile rouge qui s'efface vers le centre.
function rampartZoneMaterial(scene: Scene, rgb: string): StandardMaterial {
  const size = 1024;
  const texture = new DynamicTexture("rampartZone", size, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const c = size / 2;
  const r = c - 4;
  ctx.clearRect(0, 0, size, size);
  // Voile intérieur.
  const veil = ctx.createRadialGradient(c, c, r * 0.5, c, c, r * 0.94);
  veil.addColorStop(0, `rgba(${rgb},0)`);
  veil.addColorStop(1, `rgba(${rgb},0.22)`);
  ctx.fillStyle = veil;
  ctx.beginPath();
  ctx.arc(c, c, r * 0.94, 0, Math.PI * 2);
  ctx.fill();
  // Anneau du rempart, puis créneaux (merlons) sur son bord extérieur.
  ctx.fillStyle = `rgba(${rgb},0.85)`;
  ctx.beginPath();
  ctx.arc(c, c, r * 0.965, 0, Math.PI * 2);
  ctx.arc(c, c, r * 0.94, 0, Math.PI * 2, true);
  ctx.fill();
  const merlons = 40;
  for (let i = 0; i < merlons; i++) {
    const a0 = (i / merlons) * Math.PI * 2;
    const a1 = a0 + (Math.PI * 2) / merlons / 2;
    ctx.beginPath();
    ctx.arc(c, c, r, a0, a1);
    ctx.arc(c, c, r * 0.965, a1, a0, true);
    ctx.closePath();
    ctx.fill();
  }
  texture.hasAlpha = true;
  texture.update();
  // Sans éclairage : la couleur est celle de la texture (diffuseTexture multipliée par emissiveColor blanc).
  const material = new StandardMaterial("rampartZone", scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.emissiveColor = Color3.White();
  material.specularColor = Color3.Black();
  material.disableLighting = true;
  material.disableDepthWrite = true;
  return material;
}

// Volume de la bulle : à peine teinté, très transparent, sans éclairage (ses reflets sont ceux de rimMaterial).
// Golden, unlit material of the Divine Shield: the faint volume, or its glowing outline (additive).
function goldMaterial(scene: Scene, name: string, alpha: number, additive: boolean): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveColor = additive ? new Color3(1, 0.85, 0.3) : new Color3(1, 0.8, 0.25);
  material.disableLighting = true;
  material.alpha = alpha;
  if (additive) material.alphaMode = Constants.ALPHA_ADD;
  return material;
}

function bubbleMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial("bubble", scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveColor = new Color3(0.5, 0.4, 0.8);
  material.disableLighting = true;
  material.alpha = 0.12;
  return material;
}

// Contour lumineux de la bulle, en mode additif.
function rimMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial("bubbleRim", scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveColor = new Color3(0.6, 0.5, 1);
  material.disableLighting = true;
  material.alphaMode = Constants.ALPHA_ADD;
  material.alpha = 0.8;
  return material;
}
