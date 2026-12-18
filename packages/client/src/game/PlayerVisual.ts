import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import "@babylonjs/core/Rendering/outlineRenderer"; // Effet de bord : active renderOutline (contour au survol).
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { ARENA_BOSS, isBoss, terrainHeight, type ClassId, type EffectKind } from "@arena/shared";
import { BOSS_FLINCH_EVERY, BossModel, type BossWater } from "./bossModel";
import type { PredictedBody } from "./prediction";
import { REDUCED_MOTION } from "./WorldOverlay";
import type { TargetReaction } from "./abilityAnimations";
import type { PlayingAbility } from "./abilityEffects";
import { TUNING } from "./tuning";
import { CharacterAnimator, type Reaction } from "./CharacterAnimator";
import { INSTRUMENT_ANIMATIONS, hasCharacterModel, outline, type CharacterAssets, type CharacterInstance } from "./characterAssets";
import { campOf, gameCharacter } from "./gameAppearances";
import { ServerGlide } from "./glide";

export interface EffectView {
  kind: string;
  remaining: number;
  // Durée totale (-1 = permanent).
  duration: number;
  source: string;
  // Valeur propre à l'effet (part de vitesse perdue d'un snare).
  value: number;
}

// Hauteur (m) d'un personnage projeté par une colonne d'eau du Kraken.
const LIFT_HEIGHT = 2.6;
// Sursaut du Kraken (voir watchBossHits ; écart minimal : BOSS_FLINCH_EVERY) : part de sa vie perdue pour le
// déclencher ; paliers d'encre.
const BOSS_FLINCH_SHARE = 0.01;
const BOSS_INK_STEPS = [0.75, 0.5, 0.25];
// Hauteur du Kraken par rapport à l'eau sur la carte du jeu (réglée dans l'éditeur, section PNJ).
const BOSS_DEPTH = ARENA_BOSS.y;

// Ce que le client lit dans l'état synchronisé par le serveur.
export interface PlayerView {
  name: string;
  isBot: boolean;
  leader: boolean;
  // Vide tant que le joueur n'a pas de classe.
  classId: ClassId | "";
  team: number;
  x: number;
  z: number;
  facing: number;
  colorIndex: number;
  hp: number;
  maxHp: number;
  // Mort en contrôle de zones : secondes avant son retour dans sa zone de départ.
  respawnIn?: number;
  // Bot, en développement seulement : son objectif et l'action qu'il vient de choisir (affichés avec ?bots).
  intent?: string;
  mana: number;
  maxMana: number;
  endurance: number;
  maxEndurance: number;
  attacking: boolean;
  lock: string;
  song: string;
  queuedAbility: string;
  comboAbility: string;
  comboTarget: string;
  charging: boolean;
  // Movement imposed by the server ("knockback", "pull", "leap"; "" none).
  forced: string;
  // Arc of that movement: top of the bell (meters, 0 on the ground) and seconds in the air.
  forcedHeight?: number;
  forcedAirTime?: number;
  // Disarmed: where its weapons lie.
  weaponsX?: number;
  weaponsZ?: number;
  castAbility: string;
  castElapsed: number;
  castDuration: number;
  // Prédiction du déplacement : dernière commande reçue par le serveur et temps passé depuis sous cette commande.
  inputSeq: number;
  inputTime: number;
  effects: Iterable<EffectView>;
}

const BODY_HEIGHT = 1.8;
// Zone de clic : un cylindre invisible plus large que le personnage, sur toute sa hauteur (personnages agrandis à
// 2,2 m), pour le cibler sans viser pile sa silhouette.
const HITBOX_DIAMETER = 1.4;
const HITBOX_HEIGHT = 2.4;
// Zone de clic du Kraken : 4 fois plus large, 3 fois plus haute.
const BOSS_HITBOX_SCALE = 4;
const BOSS_HITBOX_HEIGHT_SCALE = 3;
// Épaisseur du contour au survol : en mètres sur un personnage chargé (voir outline), en unités du maillage sur la capsule.
const HOVER_OUTLINE_WIDTH = 0.03;
// Hit flash when the local player's attack or ability lands: a bright overlay that fades out over HIT_FLASH_MS,
// with a small squash of the body (HIT_SQUASH of its height at the impact, recovering over the same time).
const HIT_FLASH_MS = 170;
const HIT_FLASH_COLOR = new Color3(1, 0.97, 0.88);
const HIT_FLASH_ALPHA = 0.55;
const HIT_SQUASH = 0.09;
// Model pieces left out of the flash, like the outline (see NO_SHADOW_PIECES in characterAssets.ts).
const NO_FLASH_PIECES = /^(Eyes|Eyebrows)/;
const DEAD_COLOR = new Color3(0.3, 0.3, 0.3);

// Couleur de la capsule provisoire, vue par le joueur local (comme les pseudos) : bleue pour son équipe, rouge pour
// celle d'en face, légèrement variée d'un joueur à l'autre.
function teamColor(ally: boolean, colorIndex: number): Color3 {
  const hue = (ally ? 215 : 5) + ((colorIndex % 4) - 1.5) * 8;
  return Color3.FromHSV((hue + 360) % 360, 0.65, 0.9);
}

// Lissage de la vitesse mesurée (qui sert à choisir l'animation de déplacement).
const VELOCITY_SMOOTHING = 12;

// Représentation 3D d'un joueur : un personnage animé quand sa classe a un modèle, sinon une capsule
// avec un "nez" pour l'orientation ; un anneau au sol pour son propre personnage.
// Au-delà de cet écart (m) avec la position du serveur, un personnage est replacé d'un coup (réapparition).
const TELEPORT_DISTANCE = 12;
// A teleport announced by its ability (Step of Light): the character is placed at once when the server position
// jumps by more than this (m) within the window (ms) after the announcement.
const BLINK_DISTANCE = 1.5;
const BLINK_WINDOW = 400;

export class PlayerVisual {
  private static frame = 0;
  private effectFrame = -1;
  private effects = new Map<string, number>();
  // Position et orientation prédites (son propre personnage, voir MovementPredictor), sinon null : on suit le serveur.
  predicted: PredictedBody | null = null;
  readonly root: TransformNode;
  private body: Mesh;
  private nose: Mesh;
  private material: StandardMaterial;
  private aliveColor: Color3;
  private wasAlive = true;
  private team: number;
  // Camp vu par le joueur local, pour la couleur de la capsule (son équipe ou celle d'en face).
  private ally: boolean;
  // Zone de clic (cylindre invisible) et couleur du contour de survol (null sans survol).
  readonly hitbox: Mesh;
  private hovered: Color3 | null = null;
  // Personnage animé (chargé en arrière-plan) ; la capsule reste affichée en attendant.
  private model: CharacterInstance | null = null;
  // Maillages du personnage (vide tant qu'il charge) : les lampes du décor proches l'éclairent.
  get meshes() {
    return this.model?.meshes ?? [];
  }
  private animator: CharacterAnimator | null = null;
  private modelClass = "";
  // Camp du personnage chargé (voir campOf).
  private modelCamp = -1;
  // Camp of the character shown (0: Dawn, 1: Dusk); Dawn until its model is known.
  get camp(): number {
    return Math.max(0, this.modelCamp);
  }
  private loadToken = 0;
  private disposed = false;
  // Vitesse mesurée à l'écran, dans le repère du personnage.
  private lastX: number;
  private lastZ: number;
  // Display of the positions received from the server (not for one's own predicted character).
  private glide = new ServerGlide();
  private lastTime = performance.now();
  private forwardSpeed = 0;
  private rightSpeed = 0;

  // Boss neutre (le Kraken) : son modèle à lui, animé par le code (voir bossModel.ts).
  private boss: BossModel | null = null;
  // Coups reçus par le Kraken : dégâts depuis son dernier sursaut, temps depuis, ses PV à l'image d'avant.
  private bossHurt = 0;
  private bossFlinchAgo = Infinity;
  private bossLastHp = -1;
  // Paliers d'encre déjà passés (une seule encre par palier, même s'il se régénère au-dessus puis repasse dessous).
  private bossInked = 0;
  // Surface (sol, ou eau qui le recouvre) en (x, z) : donnée par le jeu, pour placer le Kraken par rapport à l'eau.
  surfaceAt: ((x: number, z: number) => number) | null = null;
  // Eau de la carte (surface, particules) : donnée par le jeu, pour les remous du Kraken.
  water: BossWater | null = null;
  // Projection en l'air : durée (s, 0 : au sol) et fin (performance.now, ms).
  private liftLeft = 0;
  // Top of the arc in progress (meters), and the forced movement whose arc was started.
  private liftTop = LIFT_HEIGHT;
  private forcedShown = "";
  // The arc in progress is the one of a forced movement (it ends with it).
  private liftForced = false;
  private blinkUntil = 0;
  // Hauteur de la projection en cours (m) : la caméra et les repères au sol la retranchent (voir groundY).
  private liftHeight = 0;
  private liftEnd = 0;
  // Hit flash in progress (see flashHit): start time (-1 when none) and strength (0 to 1).
  private flashAt = -1;
  private flashStrength = 1;
  private flashMeshes: AbstractMesh[] = [];

  constructor(
    private readonly scene: Scene,
    readonly state: PlayerView,
    readonly sessionId: string,
    private assets: CharacterAssets,
  ) {
    this.root = new TransformNode(`player-${sessionId}`, scene);
    this.root.position.set(state.x, 0, state.z);
    this.lastX = state.x;
    this.lastZ = state.z;

    this.team = state.team;
    this.ally = state.team === 0;
    this.aliveColor = teamColor(this.ally, state.colorIndex);
    this.material = new StandardMaterial("playerMat", scene);
    this.material.diffuseColor = this.aliveColor;

    // Personnage provisoire (en attendant le modèle animé) : capsule et nez.
    this.body = CreateCapsule("body", { height: BODY_HEIGHT, radius: 0.5 }, scene);
    this.body.position.y = BODY_HEIGHT / 2;
    this.body.material = this.material;
    this.body.isPickable = false;
    this.body.parent = this.root;

    this.nose = CreateBox("nose", { width: 0.25, height: 0.25, depth: 0.4 }, scene);
    this.nose.position.set(0, 1.4, 0.5);
    this.nose.material = this.material;
    this.nose.isPickable = false;
    this.nose.parent = this.root;

    // Seule la zone de clic est cliquable (jamais affichée) : les métadonnées retrouvent le joueur.
    this.hitbox = CreateCylinder("hitbox", { height: HITBOX_HEIGHT, diameter: HITBOX_DIAMETER, tessellation: 12 }, scene);
    this.hitbox.position.y = HITBOX_HEIGHT / 2;
    this.hitbox.isVisible = false;
    this.hitbox.metadata = { sessionId, hitbox: true };
    this.hitbox.parent = this.root;
  }

  get isAlive(): boolean {
    return this.state.hp > 0;
  }

  // Une nouvelle image commence : les effets des joueurs seront relus (voir effectTimes).
  static nextFrame() {
    PlayerVisual.frame++;
  }

  hasEffect(kind: EffectKind): boolean {
    return this.effectTimes().has(kind);
  }

  // Temps restant d'un effet, en secondes (0 s'il est absent).
  effectRemaining(kind: EffectKind): number {
    return this.effectTimes().get(kind) ?? 0;
  }

  // Temps restant de chaque effet du joueur (le premier de chaque type), relu une fois par image : hasEffect est appelé
  // des dizaines de fois par joueur et par image, et l'état n'arrive du serveur qu'entre deux images.
  private effectTimes(): Map<string, number> {
    if (this.effectFrame !== PlayerVisual.frame) {
      this.effectFrame = PlayerVisual.frame;
      this.effects.clear();
      for (const effect of this.state.effects) if (!this.effects.has(effect.kind)) this.effects.set(effect.kind, effect.remaining);
    }
    return this.effects;
  }

  // dt: duration of the image (s), for the move towards the server position (see ServerGlide). smoothing: fraction of
  // the turn towards the server facing made this image. One's own character, predicted, is placed directly.
  // campSwap : tirage des personnages de la partie (voir campOf) ; localTeam : équipe du joueur local (null tant
  // qu'elle est inconnue).
  update(dt: number, smoothing: number, campSwap: boolean, localTeam: number | null) {
    if (this.predicted) {
      // Recalage net : l'animation de course ne doit pas y voir un déplacement.
      if (this.predicted.snapped) {
        this.lastX = this.predicted.x;
        this.lastZ = this.predicted.z;
      }
      this.root.position.x = this.predicted.x;
      this.root.position.z = this.predicted.z;
      this.root.rotation.y = this.predicted.facing;
      this.glide.reset();
    } else {
      // Réapparition (ou autre saut) : le personnage est replacé net, sans glisser à travers la carte.
      const jump = Math.hypot(this.state.x - this.root.position.x, this.state.z - this.root.position.z);
      const blinked = performance.now() < this.blinkUntil && jump > BLINK_DISTANCE;
      if (blinked) this.blinkUntil = 0;
      if (jump > TELEPORT_DISTANCE || blinked) {
        this.root.position.x = this.lastX = this.state.x;
        this.root.position.z = this.lastZ = this.state.z;
      }
      this.glide.advance(this.root.position, this.state.x, this.state.z, dt);
      // Rotation lissée par le chemin le plus court (l'orientation arrive par paliers à 20 Hz).
      const turn = this.state.facing - this.root.rotation.y;
      this.root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * smoothing;
    }
    // Le personnage suit le relief ; le Kraken se place par rapport à la surface de l'eau (MapControl.boss.y).
    if (this.boss && this.surfaceAt) this.root.position.y = this.surfaceAt(this.root.position.x, this.root.position.z) + BOSS_DEPTH;
    else this.root.position.y = terrainHeight(this.root.position.x, this.root.position.z);
    // Thrown back or leaping (forced movement): the arc starts when the server announces the movement.
    const forced = this.state.forced ?? "";
    if (forced !== this.forcedShown) {
      this.forcedShown = forced;
      const height = this.state.forcedHeight ?? 0;
      if (forced && height > 0) {
        this.lift(this.state.forcedAirTime ?? 0, height);
        this.liftForced = true;
      } else if (this.liftForced) {
        // The flight ended (landed, or cut short by a wall): back on the ground.
        this.liftLeft = 0;
        this.liftForced = false;
      }
    }
    // Projeté en l'air (colonne d'eau du Kraken) : une parabole de LIFT_HEIGHT mètres sur la durée de l'étourdissement.
    this.liftHeight = 0;
    if (this.liftLeft > 0) {
      const now = performance.now();
      const t = Math.min(1, 1 - (this.liftEnd - now) / (this.liftLeft * 1000));
      if (t >= 1) this.liftLeft = 0;
      else this.liftHeight = 4 * this.liftTop * t * (1 - t);
      this.root.position.y += this.liftHeight;
    }

    // L'équipe est attribuée au lancement de la partie, après l'arrivée du joueur ; celle du joueur local arrive
    // avec son propre état.
    this.team = this.state.team;
    const ally = localTeam === null ? this.team === 0 : this.team === localTeam;
    if (ally !== this.ally) {
      this.ally = ally;
      this.aliveColor = teamColor(ally, this.state.colorIndex);
      if (this.isAlive) this.material.diffuseColor = this.aliveColor;
    }

    if (this.isAlive !== this.wasAlive) {
      this.wasAlive = this.isAlive;
      this.applyLifeState();
    }



    // Classe ou camp changé : le personnage de sa classe et de son camp.
    const camp = campOf(this.team, campSwap);
    if (this.state.classId !== this.modelClass || camp !== this.modelCamp) this.loadModel(camp);
    this.updateAnimation();
    if (this.flashAt >= 0) this.updateHitFlash(performance.now());
  }

  // The local player's attack or ability landed on this character: a short bright flash and a small squash.
  // The Kraken has its own flash (see BossModel).
  // killing: the blow that kills (it flashes even if the death already arrived, e.g. at a projectile's impact).
  flashHit(strong: boolean, killing = false) {
    if (this.boss || this.disposed || (!this.isAlive && !killing)) return;
    // A previous flash still running on other meshes (the model replaced the capsule): cleared first.
    if (this.flashAt >= 0) this.endHitFlash();
    this.flashMeshes = this.model ? this.model.meshes.filter((mesh) => !NO_FLASH_PIECES.test(mesh.name)) : [this.body, this.nose];
    for (const mesh of this.flashMeshes) {
      mesh.renderOverlay = true;
      mesh.overlayColor = HIT_FLASH_COLOR;
    }
    this.flashAt = performance.now();
    this.flashStrength = strong ? 1 : 0.7;
  }

  private updateHitFlash(now: number) {
    const t = (now - this.flashAt) / HIT_FLASH_MS;
    if (t >= 1) {
      this.endHitFlash();
      return;
    }
    const fade = (1 - t) * (1 - t) * this.flashStrength;
    for (const mesh of this.flashMeshes) mesh.overlayAlpha = HIT_FLASH_ALPHA * fade;
    const squash = REDUCED_MOTION ? 0 : HIT_SQUASH * fade;
    this.root.scaling.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);
  }

  private endHitFlash() {
    for (const mesh of this.flashMeshes) mesh.renderOverlay = false;
    this.flashMeshes = [];
    this.flashAt = -1;
    this.root.scaling.setAll(1);
  }

  // Hauteur du sol sous le personnage (sans sa projection en l'air) : caméra et repères au sol.
  get groundY(): number {
    return this.root.position.y - this.liftHeight;
  }

  // Colonne d'eau du Kraken : le personnage part en l'air pendant « seconds » et retombe.
  // The character is about to teleport: its next jump of position is not glided.
  expectBlink() {
    this.blinkUntil = performance.now() + BLINK_WINDOW;
  }

  lift(seconds: number, height = LIFT_HEIGHT) {
    if (seconds <= 0) return;
    this.liftForced = false;
    this.liftTop = height;
    this.liftLeft = seconds;
    this.liftEnd = performance.now() + seconds * 1000;
  }

  // Coup d'auto-attaque porté par ce joueur.
  playAttack() {
    this.animator?.attack();
  }

  playAbility(abilityId: string) {
    // Le Kraken tire d'une tentacule (elle fouette) : son projectile part de sa pointe (voir launchAnchor).
    if (this.boss && abilityId === "krakenBolt") this.boss.shoot();
    this.animator?.ability(abilityId);
  }

  // Départ des projectiles de ce personnage : la pointe de la tentacule qui vient de tirer pour le Kraken, sinon son
  // ancre.
  get launchAnchor(): TransformNode {
    return this.boss?.launchPoint ?? this.root;
  }

  // Personnage animé (null tant qu'il n'est pas chargé ou si la classe n'en a pas).
  get character(): CharacterInstance | null {
    return this.model;
  }

  // Compétence réglée dont le geste est en cours (pour ses effets à particules).
  playingAbility(): PlayingAbility | null {
    return this.isAlive ? (this.animator?.playingAbility() ?? null) : null;
  }

  // Incantation interrompue : le geste du sort s'arrête.
  interruptCast(byHit = false) {
    if (this.isAlive) this.animator?.interruptCast(byHit);
    else this.animator?.interruptCast();
  }

  // Point entre les deux mains (où se forme un trait en incantation) ; faux si le personnage n'a pas de mains.
  handsPosition(out: Vector3): boolean {
    const hands = this.model?.hands;
    if (!hands?.length) return false;
    out.setAll(0);
    for (const hand of hands) out.addInPlace(hand.getAbsolutePosition());
    out.scaleInPlace(1 / hands.length);
    return true;
  }

  playReaction(reaction: Reaction) {
    if (this.isAlive) this.animator?.react(reaction);
  }

  playTunedReaction(reaction: TargetReaction, each = false) {
    if (this.isAlive) this.animator?.reactTuned(reaction, each);
  }

  // Charge le personnage animé de la classe (la classe est choisie après l'arrivée du joueur).
  private loadModel(camp: number) {
    this.modelClass = this.state.classId;
    this.modelCamp = camp;
    this.animator?.dispose();
    this.model?.dispose();
    this.model = null;
    this.animator = null;
    this.showCapsule(true);
    // Le contour de survol passe du modèle retiré à la capsule.
    if (this.hovered) this.setHovered(this.hovered);
    if (isBoss(this.modelClass)) {
      this.boss?.dispose();
      this.boss = new BossModel(this.scene, this.root);
      this.boss.water = this.water;
      if (this.hovered) this.setHovered(this.hovered);
      // Déjà tourné comme le serveur le place (sinon il pivoterait sur lui-même en apparaissant).
      this.root.rotation.y = this.state.facing;
      this.showCapsule(false);
      // Zone de clic à sa taille.
      this.hitbox.scaling.set(BOSS_HITBOX_SCALE, BOSS_HITBOX_HEIGHT_SCALE, BOSS_HITBOX_SCALE);
      return;
    }
    if (!hasCharacterModel(this.modelClass)) return;
    const token = ++this.loadToken;
    void this.assets.create(this.modelClass, this.root, undefined, gameCharacter(this.modelClass, camp)).then((model) => {
      if (!model) return;
      // Le joueur a changé de classe ou a disparu pendant le chargement.
      if (token !== this.loadToken || this.disposed) {
        model.dispose();
        return;
      }
      this.model = model;
      // Le clic passe par la zone de clic, pas par le modèle.
      for (const mesh of model.meshes) mesh.isPickable = false;
      if (this.hovered) this.setHovered(this.hovered);
      // Calage des animations de compétence réglé sur la page animation-lab.html.
      this.animator = new CharacterAnimator(model.animations, model.set, TUNING[this.modelClass]);
      this.showCapsule(false);
    }).catch((error: unknown) => {
      // Fichier introuvable ou illisible : le joueur garde sa capsule.
      console.error(`Personnage ${this.modelClass} : chargement impossible`, error);
    });
  }

  // Contour léger quand la souris le survole (null pour l'enlever) : sur le modèle animé, ou sur la capsule.
  setHovered(color: Color3 | null) {
    const previous = this.hovered;
    this.hovered = color;
    // Le modèle vient de remplacer la capsule : on retire le contour de la capsule.
    if (previous && this.model) for (const mesh of [this.body, this.nose]) mesh.renderOutline = false;
    // Le Kraken : comme un personnage chargé.
    if (this.boss) {
      for (const mesh of [this.body, this.nose]) mesh.renderOutline = false;
      this.boss.setOutline(color && { color, width: HOVER_OUTLINE_WIDTH });
      return;
    }
    // Personnage chargé : son contour sombre prend la couleur du survol, plus épais, puis revient.
    if (this.model) {
      if (color) outline(this.model.meshes, color, HOVER_OUTLINE_WIDTH);
      else outline(this.model.meshes);
      return;
    }
    for (const mesh of [this.body, this.nose]) {
      mesh.renderOutline = !!color;
      if (color) {
        mesh.outlineColor = color;
        mesh.outlineWidth = HOVER_OUTLINE_WIDTH;
      }
    }
  }

  // Arrivée du Kraken (voir bossIntro.ts) : sortie de l'eau (0 au fond, 1 à sa place) et eau verte autour de lui.
  setBossIntro(emergence: number, stain: number) {
    if (!this.boss) return;
    this.boss.emergence = emergence;
    this.boss.stain = stain;
  }

  // Le Kraken accuse les coups (2026-12-08) : un sursaut au plus toutes les BOSS_FLINCH_EVERY secondes, s'il a perdu au
  // moins BOSS_FLINCH_SHARE de sa vie depuis le précédent (pas dressé pour son Fracas) ; de l'encre à chaque palier de vie
  // franchi (BOSS_INK_STEPS). Rien à son apparition ni quand il remonte (régénération).
  private watchBossHits(dt: number, slamming: boolean) {
    const { hp, maxHp } = this.state;
    const last = this.bossLastHp;
    this.bossLastHp = hp;
    this.bossFlinchAgo += dt;
    // Première image (arrivée en cours de combat) : les paliers déjà passés ne donnent pas d'encre.
    if (last < 0) this.bossInked = BOSS_INK_STEPS.filter((step) => hp <= maxHp * step).length;
    if (hp >= maxHp) this.bossInked = 0;
    // Il remonte (régénération) : les coups d'avant ne comptent plus pour le prochain sursaut.
    if (hp > last) this.bossHurt = 0;
    if (last < 0 || maxHp <= 0 || !this.isAlive || hp >= last) return;
    this.bossHurt += last - hp;
    const passed = BOSS_INK_STEPS.filter((step) => hp <= maxHp * step).length;
    if (passed > this.bossInked) {
      this.bossInked = passed;
      this.boss?.ink();
    }
    if (slamming || this.bossFlinchAgo < BOSS_FLINCH_EVERY || this.bossHurt < maxHp * BOSS_FLINCH_SHARE) return;
    this.bossHurt = 0;
    this.bossFlinchAgo = 0;
    this.boss?.flinch();
  }

  // La capsule devient invisible quand le personnage animé est là.
  private showCapsule(visible: boolean) {
    this.body.visibility = visible ? 1 : 0;
    this.nose.setEnabled(visible && this.isAlive);
    this.applyLifeState();
  }

  private updateAnimation() {
    if (this.boss) {
      const now = performance.now();
      const dt = Math.max((now - this.lastTime) / 1000, 1e-3);
      this.lastTime = now;
      const slamming = this.state.castAbility === "krakenSlam" && this.state.castDuration > 0 ? this.state.castElapsed / this.state.castDuration : 0;
      this.watchBossHits(dt, slamming > 0);
      this.boss.update(dt, this.isAlive, slamming);
      return;
    }
    const now = performance.now();
    const dt = Math.max((now - this.lastTime) / 1000, 1e-3);
    this.lastTime = now;
    const vx = (this.root.position.x - this.lastX) / dt;
    const vz = (this.root.position.z - this.lastZ) / dt;
    this.lastX = this.root.position.x;
    this.lastZ = this.root.position.z;
    // Projection sur l'avant (sin, cos) et la droite (cos, -sin) du personnage, puis lissage.
    const facing = this.root.rotation.y;
    const forward = vx * Math.sin(facing) + vz * Math.cos(facing);
    const right = vx * Math.cos(facing) - vz * Math.sin(facing);
    const k = 1 - Math.exp(-VELOCITY_SMOOTHING * dt);
    this.forwardSpeed += (forward - this.forwardSpeed) * k;
    this.rightSpeed += (right - this.rightSpeed) * k;
    const casting = this.state.castAbility !== "";
    this.animator?.update({
      alive: this.isAlive,
      castAbility: this.isAlive ? this.state.castAbility : "",
      castElapsed: this.state.castElapsed,
      castDuration: this.state.castDuration,
      stunned: this.hasEffect("stun"),
      charging: this.state.charging,
      rampart: this.hasEffect("rampart"),
      rooted: this.hasEffect("root"),
      pacified: this.hasEffect("pacified"),
      forward: this.forwardSpeed,
      right: this.rightSpeed,
    });
    // Pacified (Word of Rest): the weapons vanish for as long as it lasts.
    this.model?.setArmed(!(this.isAlive && this.hasEffect("pacified")));
    // Le bâton passe dans le dos pendant l'incantation et le geste du sort, puis revient en main.
    this.model?.setStowed(this.isAlive && (casting || (this.animator?.performingAbility ?? false)));
    // Le Barde joue du luth : il le tient entre ses mains.
    const animator = this.animator;
    // Mort : le luth retourne aussitôt dans le dos.
    this.model?.setPlaying(this.isAlive && !!animator?.performingAbility && INSTRUMENT_ANIMATIONS.has(animator.currentAnimation), !this.isAlive);
  }

  dispose() {
    this.disposed = true;
    this.boss?.dispose();
    this.animator?.dispose();
    this.model?.dispose();
    this.root.dispose(false, true);
  }

  // Un mort est couché au sol et grisé (le personnage animé joue sa propre animation de mort).
  private applyLifeState() {
    if (this.model || this.boss) return;
    const alive = this.isAlive;
    this.body.rotation.x = alive ? 0 : Math.PI / 2;
    this.body.position.y = alive ? BODY_HEIGHT / 2 : 0.5;
    this.nose.setEnabled(alive);
    this.material.diffuseColor = alive ? this.aliveColor : DEAD_COLOR;
  }
}
