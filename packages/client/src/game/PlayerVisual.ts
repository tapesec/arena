import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import "@babylonjs/core/Rendering/outlineRenderer"; // Effet de bord : active renderOutline (contour au survol).
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, digs, getAbility, guardConeOf, isSummon, terrainHeight, type ClassId, type EffectKind } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import { ElementalModel } from "./elementalModel";
import { preloadCreature, ToadModel } from "./toadModel";
import { IdolModel, preloadIdol } from "./idolModel";
import { SailsOut } from "./marksmanGear";
import { MirrorModel, preloadMirror } from "./mirrorModel";
import { HOOK_FILE, type HookModel } from "./moonHook";
import { preloadWorks } from "./worksFx";
import type { SpellLight } from "./spellLights";
import type { PredictedBody } from "./prediction";
import { REDUCED_MOTION } from "./WorldOverlay";
import type { TargetReaction } from "./abilityAnimations";
import type { PlayingAbility } from "./abilityEffects";
import { TUNING } from "./tuning";
import { CharacterAnimator, type Reaction } from "./CharacterAnimator";
import { INSTRUMENT_ANIMATIONS, classClips, hasCharacterModel, outline, type CharacterAssets, type CharacterInstance } from "./characterAssets";
import { gameCharacter } from "./gameAppearances";
import { ServerGlide } from "./glide";
import { createGolfSwing, type GolfSwing } from "./golfSwing";
import { createFallGesture, type FallGesture } from "./fallGesture";
import { createShots, liveBonePosition, type ShotGesture, type Shots } from "./shotGesture";
import { VOLLEY_ENDS } from "./slingThrow";
import { BODY_CENTER } from "./codeVisuals";
import { shootsBolts } from "./spellFx";
import type { SoundName } from "../audio/AudioManager";

interface EffectView {
  kind: string;
  remaining: number;
  // Durée totale (-1 = permanent).
  duration: number;
  source: string;
  // Valeur propre à l'effet (part de vitesse perdue d'un snare).
  value: number;
}

// Ce que le client lit dans l'état synchronisé par le serveur.
export interface PlayerView {
  name: string;
  isBot: boolean;
  ready?: boolean;
  // 3v3: the bar this player composed (see shared, readBar).
  bar?: string;
  // Vide tant que le joueur n'a pas de classe.
  classId: ClassId | "";
  // A summoned unit's summoner (empty for the players).
  owner?: string;
  team: number;
  x: number;
  z: number;
  facing: number;
  colorIndex: number;
  hp: number;
  maxHp: number;
  attacking: boolean;
  lock: string;
  song: string;
  queuedAbility: string;
  comboAbility: string;
  comboTarget: string;
  // Number of the block that opened its reactive technique (0: closed).
  blockOpen?: number;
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
  // Number of the cast (a new one at each cast started).
  castSeq: number;
  castTarget: string;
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
// Épaisseur du contour au survol : en mètres sur un personnage chargé (voir outline), en unités du maillage sur la capsule.
const HOVER_OUTLINE_WIDTH = 0.03;
// Forced movements it does not choose: its arms beat the air meanwhile (not a leap, nor the flight of the Call of faith).
const THROWN: ReadonlySet<string> = new Set(["knockback", "toss"]);

// What cuts its golf swing short.
const SWING_STOPPERS = ["stun", "mez", "pacified", "disarmed", "entranced", "toad", "feared"] as const;
// What cuts a shot short, over the run.
const SHOT_STOPPERS = ["stun", "mez", "toad"] as const;

// The image an Arcanist leaves (Mirror Image): its own shape, all of arcane light.
const IMAGE_COLOR = new Color3(0.62, 0.36, 1);
const IMAGE_ALPHA = 0.62;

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
// Au-delà de cet écart (m) avec la position du serveur, un personnage est replacé d'un coup (retour dans son enclos).
const TELEPORT_DISTANCE = 12;
// A teleport announced by its ability (Step of Light): the character is placed at once when the server position
// jumps by more than this (m) within the window (ms) after the announcement.
const BLINK_DISTANCE = 1.5;
const BLINK_WINDOW = 400;
// The Tunnel: how deep he goes (m), and how long he takes to come out (s).
const DIG_DEPTH = 2.1;
const DIG_OUT = 0.16;
// From this deep, bent as he digs, his head is in the ground (m).
const DIG_BURIED = 0.5;

// Protective Leap: the defence cone on the ground in front of the Guardian, while it protects (decided 2026-12-19:
// blue). Its size is the ability's.
const GUARD_CONE = guardConeOf(getAbility("protectiveLeap")) ?? { angle: 90, length: 5 };
const GUARD_CONE_COLOR = new Color3(0.25, 0.55, 1);
const GUARD_CONE_ALPHA = 0.32;
// Height above the feet (no flickering with the ground).
const GUARD_CONE_LIFT = 0.06;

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
  // A summoned unit (the Arcanist's fire elementals): drawn in code with the spells' pieces (see elementalModel.ts).
  private elemental: ElementalModel | null = null;
  // The Guardian's idol (see idolModel.ts).
  private idol: IdolModel | null = null;
  // One of the Mirage's mirrors.
  private mirror: MirrorModel | null = null;
  private readonly sailsOut = new SailsOut();
  private readonly standing: string[] = [];
  // What it is changed into (see toadModel.ts), its character hidden meanwhile.
  private toad: ToadModel | null = null;
  private hiddenModel: CharacterInstance | null = null;
  readonly bornAt = performance.now();
  // The spells' pieces, given by the game (the elementals are made of them).
  bolts: BoltFx | null = null;
  private animator: CharacterAnimator | null = null;
  // Gesture of the caster's ranged basic attack (null for the other classes).
  private shots: Shots | null = null;
  // Its arms beating the air while it is thrown.
  private fall: FallGesture | null = null;
  // The Guardian's Battering Ram, over its animations.
  private swing: GolfSwing | null = null;
  private modelClass = "";
  // Camp du personnage chargé (celui de son équipe).
  private modelCamp = -1;
  // Camp of the character shown (0: Dawn, 1: Dusk); Dawn until its model is known.
  get camp(): number {
    return Math.max(0, this.modelCamp);
  }
  private loadToken = 0;
  // Animations stopped by a heavy blow (hitStop), with their speed, until frozenUntil (performance.now()).
  private frozen: { group: AnimationGroup; speed: number }[] = [];
  private frozenUntil = 0;
  private disposed = false;
  // Vitesse mesurée à l'écran, dans le repère du personnage.
  private lastX: number;
  private lastZ: number;
  // Display of the positions received from the server (not for one's own predicted character).
  private glide = new ServerGlide();
  private lastTime = performance.now();
  private forwardSpeed = 0;
  private rightSpeed = 0;

  // Projection en l'air : durée (s, 0 : au sol) et fin (performance.now, ms).
  private liftLeft = 0;
  // Top of the arc in progress (meters), and the forced movement whose arc was started.
  private liftTop = 0;
  private forcedShown = "";
  // The arc in progress is the one of a forced movement (it ends with it).
  private liftForced = false;
  private blinkUntil = 0;
  // Hauteur de la projection en cours (m) : la caméra et les repères au sol la retranchent (voir groundY).
  private liftHeight = 0;
  // How deep the Builder is in his hole (m).
  private sunk = 0;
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

  // This control is its own spell, sent back to it (see CombatSystem.applyControl).
  ownSpell(kind: "toad"): boolean {
    for (const effect of this.state.effects) if (effect.kind === kind) return effect.value > 0;
    return false;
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
  // localTeam : équipe du joueur local (null tant qu'elle est inconnue).
  update(dt: number, smoothing: number, localTeam: number | null) {
    if (this.frozen.length && performance.now() >= this.frozenUntil) this.unfreeze();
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
    // Le personnage suit le relief.
    this.root.position.y = terrainHeight(this.root.position.x, this.root.position.z);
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
    const falling = this.isAlive && this.liftForced && THROWN.has(forced);
    if (this.fall) this.fall.falling = falling;
    if (this.model?.guns) this.model.guns.oneHanded = falling;
    // Projeté en l'air : une parabole de liftTop mètres sur la durée du vol.
    this.liftHeight = 0;
    if (this.liftLeft > 0) {
      const now = performance.now();
      const t = Math.min(1, 1 - (this.liftEnd - now) / (this.liftLeft * 1000));
      if (t >= 1) this.liftLeft = 0;
      else this.liftHeight = 4 * this.liftTop * t * (1 - t);
      this.root.position.y += this.liftHeight;
    }
    // The Builder digs himself in, then jumps out of the ground at the other end (or back up, if he was stopped).
    const digging = this.isAlive && digs(this.state.castAbility);
    if (digging) this.sunk = DIG_DEPTH * Math.min(1, this.state.castElapsed / Math.max(0.1, this.state.castDuration)) ** 2;
    else if (this.sunk > 0) this.sunk = Math.max(0, this.sunk - (DIG_DEPTH / DIG_OUT) * dt);
    if (this.sunk > 0) {
      this.liftHeight -= this.sunk;
      this.root.position.y -= this.sunk;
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
    const camp = this.team;
    if (this.state.classId !== this.modelClass || camp !== this.modelCamp) this.loadModel(camp);
    this.updateAnimation();
    if (this.flashAt >= 0) this.updateHitFlash(performance.now());
  }

  // The local player's attack or ability landed on this character: a short bright flash and a small squash.
  // killing: the blow that kills (it flashes even if the death already arrived, e.g. at a projectile's impact).
  flashHit(strong: boolean, killing = false) {
    if (this.disposed || (!this.isAlive && !killing) || this.toad || this.isImage) return;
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

  // The character is about to teleport: its next jump of position is not glided.
  expectBlink() {
    this.blinkUntil = performance.now() + BLINK_WINDOW;
  }

  // Le personnage part en l'air pendant « seconds », jusqu'à « height » mètres, et retombe.
  private lift(seconds: number, height: number) {
    if (seconds <= 0) return;
    this.liftForced = false;
    this.liftTop = height;
    this.liftLeft = seconds;
    this.liftEnd = performance.now() + seconds * 1000;
  }

  // Coup d'auto-attaque porté par ce joueur.
  playAttack(target?: PlayerVisual) {
    this.animator?.attack();
    // (Over his run: not during an ability's gesture, nor stunned.)
    if (this.isAlive && !this.animator?.performingAbility && !this.hasEffect("stun")) {
      const aim = new Vector3();
      this.model?.pickaxe?.strike(() => (!target || target.root.isDisposed() ? null : aim.copyFrom(target.root.getAbsolutePosition())));
    }
  }

  // Bolt of the caster's basic attack thrown at target: the free hand's gesture, over the run, the torso turned towards
  // it (not during an ability's gesture, which takes the whole body). Gives where the bolt leaves from, at its release.
  playShot(target: PlayerVisual): () => Vector3 | null {
    const aim = new Vector3();
    // (The whirl of a volley goes on: the bead leaves all the same.)
    if (this.isAlive && !this.animator?.performingAbility && !this.hasEffect("stun") && !this.whirls) {
      this.shoot(this.shots?.basic, () => (target.root.isDisposed() ? null : aim.copyFrom(target.root.getAbsolutePosition())));
    }
    return () => {
      const nose = this.muzzle("l", target.root);
      if (nose) return nose;
      const tip = this.model?.wand?.tip(new Vector3());
      if (tip) return tip;
      const hand = this.shots?.basic?.hand;
      if (hand && !hand.isDisposed()) return liveBonePosition(hand);
      return this.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    };
  }

  // Her sling whirls above her, until the last bead of the volley has left.
  get whirls() {
    return this.isAlive && performance.now() < this.whirlsUntil;
  }
  private whirlsUntil = 0;

  // A gesture over the run, and the weapon that goes with it.
  private shoot(gesture: ShotGesture | null | undefined, aim: () => Vector3 | null) {
    if (!gesture) return;
    gesture.play(aim);
    this.whirlsUntil = gesture.whirls ? performance.now() + VOLLEY_ENDS * 1000 : 0;
    this.model?.guns?.point(gesture.side, aim, gesture.length, gesture);
    if (gesture.side === "r") this.model?.wand?.throws(gesture.length, gesture.whip);
    if (gesture.side === "r") this.model?.sling?.throws(gesture.length, gesture.whip, gesture.whirls, gesture.whirls ? VOLLEY_ENDS : AUTO_SHOT_RELEASE);
  }

  // A heavy blow lands (MeleeFx): its animations stop for a moment, then go on where they were.
  hitStop(seconds: number) {
    const model = this.model;
    if (!model) return;
    this.swing?.hold(seconds);
    model.pickaxe?.hold(seconds);
    if (!this.frozen.length) {
      for (const group of model.animations.values()) {
        if (!group.isPlaying || group.speedRatio === 0) continue;
        this.frozen.push({ group, speed: group.speedRatio });
        group.speedRatio = 0;
      }
    }
    this.frozenUntil = Math.max(this.frozenUntil, performance.now() + seconds * 1000);
  }

  private unfreeze() {
    // A group started anew meanwhile has its own speed: only those still stopped get theirs back.
    for (const { group, speed } of this.frozen) if (group.speedRatio === 0) group.speedRatio = speed;
    this.frozen = [];
  }

  // Where a hand is now, or else its chest: the free one (that throws the bolts, the left but for the
  // left-handed), or the one holding the staff (raised as a spell is cast).
  handPosition(out: Vector3, which: "free" | "staff" = "free"): Vector3 {
    // (All of Tolla's magic leaves her wand.)
    const tip = this.model?.wand?.tip(out);
    if (tip) return tip;
    const hand = which === "free" ? this.shots?.basic?.hand : this.model?.bones.get(this.model.throwsWith === "r" ? "hand_l" : "hand_r");
    if (hand && !hand.isDisposed()) return out.copyFrom(liveBonePosition(hand));
    return out.copyFrom(this.root.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0);
  }

  // The Nightrunner's grapple, once loaded.
  hook: HookModel | null = null;

  // Where the gun of this hand shoots from (null: it holds none). target: at arm's length its barrel would be past them; it
  // then shoots from just in front of them.
  muzzle(side: "l" | "r", target?: TransformNode): Vector3 | null {
    const nose = this.model?.guns?.muzzle(side, new Vector3()) ?? null;
    if (!nose || !target || target.isDisposed()) return nose;
    const to = target.getAbsolutePosition();
    const way = to.subtract(this.root.getAbsolutePosition());
    way.y = 0;
    const gap = way.length();
    if (gap < 1e-3) return nose;
    way.scaleInPlace(1 / gap);
    const ahead = (to.x - nose.x) * way.x + (to.z - nose.z) * way.z;
    const least = Math.min(0.6, gap / 2);
    return ahead < least ? nose.addInPlace(way.scaleInPlace(ahead - least)) : nose;
  }

  // How many times the toad it is changed into has croaked (0: none, or no toad).
  get croaks(): number {
    return this.toad?.croaks ?? 0;
  }

  get cry(): SoundName | undefined {
    return this.toad?.cry;
  }

  // The top of the moon it carries on its back, where its spells leave from (null: it has none).
  moonTop(out: Vector3): Vector3 | null {
    return this.model?.moon?.top(out) ?? null;
  }

  // The sun of its crook or its donkey's horn, where the hermit's spells leave from (null: it has none).
  spellSource(which: "star" | "horn", out: Vector3): Vector3 | null {
    return this.model?.starHorn?.[which](out) ?? null;
  }

  // target: whom it is used on, if anyone.
  playAbility(abilityId: string, target?: PlayerVisual) {
    this.animator?.ability(abilityId);
    if (this.isAlive && !this.hasEffect("stun")) {
      const aim = new Vector3();
      this.shoot(this.shots?.abilities.get(abilityId), () => (!target || target === this || target.root.isDisposed() ? null : aim.copyFrom(target.root.getAbsolutePosition())));
    }
    if (abilityId !== "batteringRam") this.swing?.finish();
    else if (this.isAlive) this.swing?.play();
    if (this.isAlive) this.character?.moon?.release(abilityId);
    if (this.isAlive) this.character?.starHorn?.release(abilityId);
  }

  // A fire elemental: where its fireballs leave from (null for the others), and its glow.
  get elementalMouth(): Vector3 | null {
    return this.elemental ? this.elemental.launchPoint : null;
  }
  elementalLights(out: SpellLight[]) {
    this.elemental?.lights(out);
    this.idol?.lights(out);
    this.mirror?.lights(out);
  }

  // The sails of the Mirage: those that stand on the ground as her mirrors are no longer on her back.
  showSails(players: Iterable<PlayerVisual>) {
    const sails = this.model?.sails;
    if (!sails) return;
    this.standing.length = 0;
    for (const unit of players) if (unit.isAlive && unit.state.owner === this.sessionId && (unit.state.classId as string) === "mirror") this.standing.push(unit.sessionId);
    this.sailsOut.update(this.standing, sails);
  }

  // A mirror: the middle of its glass (null for the others), and its flash as it shoots.
  mirrorGlass(): Vector3 | null {
    return this.mirror?.glass() ?? null;
  }
  flashMirror() {
    this.mirror?.flash();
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
    // (The last one made goes first: each gives the bones back as it found them.)
    this.swing?.dispose();
    this.swing = null;
    this.fall?.dispose();
    this.fall = null;
    this.shots?.dispose();
    this.shots = null;
    this.animator?.dispose();
    this.model?.dispose();
    this.model = null;
    this.animator = null;
    // (A golem climbs out of the ground: nothing stands there before it.)
    this.showCapsule(this.modelClass !== "golem");
    // Le contour de survol passe du modèle retiré à la capsule.
    if (this.hovered) this.setHovered(this.hovered);
    this.elemental?.dispose();
    this.elemental = null;
    this.idol?.dispose();
    this.idol = null;
    this.mirror?.dispose();
    this.mirror = null;
    // An image wears the character of the Arcanist who left it.
    const image = this.isImage;
    if (isSummon(this.modelClass) && !image && this.modelClass !== "golem") {
      if (!this.bolts) return;
      if (this.modelClass === "idol") this.idol = new IdolModel(this.scene, this.root, this.bolts, this.assets, camp);
      else if (this.modelClass === "mirror") this.mirror = new MirrorModel(this.scene, this.root, this.bolts, this.assets);
      else this.elemental = new ElementalModel(this.scene, this.root, this.bolts, camp);
      this.root.rotation.y = this.state.facing;
      this.showCapsule(false);
      return;
    }
    const shown = image ? "arcaniste" : this.modelClass;
    if (image) {
      this.root.rotation.y = this.state.facing;
      this.showCapsule(false);
    }
    if (!hasCharacterModel(shown)) return;
    if (this.modelClass === "gardien") preloadIdol(this.assets, camp);
    if (this.modelClass === "tireur" && camp === 0) preloadMirror(this.assets);
    if (this.modelClass === "tireur" && camp === 1) void this.assets.prop(HOOK_FILE).then((hook) => (this.hook = hook));
    if (this.modelClass === "arcaniste") preloadCreature(this.assets, camp);
    preloadWorks(this.assets, this.modelClass);
    const token = ++this.loadToken;
    void this.assets.create(shown, this.root, classClips(shown), gameCharacter(shown, camp)).then((model) => {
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
      this.animator = new CharacterAnimator(model.animations, model.set, TUNING[shown]);
      if (image) {
        for (const mesh of model.meshes) Object.assign(mesh, { renderOverlay: true, overlayColor: IMAGE_COLOR, overlayAlpha: IMAGE_ALPHA });
        this.showCapsule(false);
        return;
      }
      if (shootsBolts(this.modelClass)) this.shots = createShots(this.scene, this.root, model.bones, model.animations, model.model, model.throwsWith, model.chestAside);
      if (this.modelClass === "gardien") {
        const swing = (this.swing = createGolfSwing(this.scene, this.root, model.bones, model.weapons));
        if (swing) model.letGo = () => swing.stop();
      }
      this.fall = createFallGesture(this.scene, model.bones);
      this.showCapsule(false);
    }).catch((error: unknown) => {
      // Fichier introuvable ou illisible : le joueur garde sa capsule.
      if (this.modelClass === "golem" && !this.disposed) this.showCapsule(true);
      console.error(`Personnage ${this.modelClass} : chargement impossible`, error);
    });
  }

  // Contour léger quand la souris le survole (null pour l'enlever) : sur le modèle animé, ou sur la capsule.
  setHovered(color: Color3 | null) {
    const previous = this.hovered;
    this.hovered = color;
    // Le modèle vient de remplacer la capsule : on retire le contour de la capsule.
    if (previous && this.model) for (const mesh of [this.body, this.nose]) mesh.renderOutline = false;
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

  // La capsule devient invisible quand le personnage animé est là.
  private showCapsule(visible: boolean) {
    this.body.visibility = visible ? 1 : 0;
    this.nose.setEnabled(visible && this.isAlive);
    this.applyLifeState();
  }

  private get isImage(): boolean {
    return (this.modelClass as string) === "mirrorImage";
  }

  // The character is hidden while it is a toad; an image is gone as soon as it is struck.
  private updateGuise(dt: number) {
    const toad = this.isAlive && this.hasEffect("toad");
    // (An Arcanist of the other camp did it; or its own spell came back to it, off the umbrellas of the Dawn's Blade.)
    if (toad && !this.toad) this.toad = new ToadModel(this.scene, this.root, this.assets, this.ownSpell("toad") ? this.camp : 1 - this.camp, { classId: this.modelClass, camp: this.camp });
    if (!toad && this.toad) {
      this.toad.dispose();
      this.toad = null;
    }
    this.toad?.update(dt);
    // (Only when it changes: the Blade's bats hide her too.)
    const changed = !!this.toad?.ready;
    const hidden = changed || (this.isImage && !this.isAlive) ? this.model : null;
    if (hidden !== this.hiddenModel) {
      if (this.hiddenModel && this.hiddenModel === this.model) this.hiddenModel.setShown(true);
      hidden?.setShown(false);
      this.hiddenModel = hidden;
    }
    if (!this.model && !this.elemental && !this.idol && !this.mirror) this.body.setEnabled(!changed);
  }

  private updateAnimation() {
    if (this.elemental || this.idol || this.mirror) {
      const now = performance.now();
      const dt = Math.max((now - this.lastTime) / 1000, 1e-3);
      this.lastTime = now;
      this.elemental?.update(dt, this.isAlive);
      this.idol?.update(dt, this.isAlive, this.state.hp);
      this.mirror?.update(dt, this.isAlive);
      return;
    }
    const now = performance.now();
    const dt = Math.max((now - this.lastTime) / 1000, 1e-3);
    this.lastTime = now;
    this.updateGuise(dt);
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
    // What it wears goes out when it dies (and lights up again when it comes back).
    this.character?.setLit(this.isAlive && !this.toad?.ready);
    this.character?.setBuried(this.sunk > DIG_BURIED);
    const casting = this.state.castAbility !== "";
    this.character?.setCasting(this.isAlive && casting);
    for (const light of [this.character?.moon, this.character?.starHorn]) light?.update(
      this.isAlive ? this.state.castAbility : "",
      this.state.castDuration > 0 ? this.state.castElapsed / this.state.castDuration : 0,
      this.isAlive && this.hasEffect("quickened") ? "smite" : "",
    );
    this.updateGuardCone();
    if (!this.isAlive || this.state.forced || SWING_STOPPERS.some((kind) => this.hasEffect(kind))) this.swing?.stop();
    if (!this.isAlive || SHOT_STOPPERS.some((kind) => this.hasEffect(kind))) {
      this.shots?.leave();
      this.whirlsUntil = 0;
      this.model?.guns?.rest();
      this.model?.pickaxe?.rest();
    }
    // Held by a heavy blow (hitStop): the animator would start walking or idling again.
    if (performance.now() < this.frozenUntil) return;
    this.animator?.update({
      alive: this.isAlive,
      castAbility: this.isAlive ? this.state.castAbility : "",
      castElapsed: this.state.castElapsed,
      castDuration: this.state.castDuration,
      castSeq: this.state.castSeq,
      stunned: this.hasEffect("stun"),
      charging: this.state.charging,
      rampart: this.hasEffect("rampart"),
      rooted: this.hasEffect("root"),
      pacified: this.hasEffect("pacified"),
      forward: this.forwardSpeed,
      right: this.rightSpeed,
    });
    // Le bâton passe dans le dos pendant l'incantation et le geste du sort, puis revient en main.
    this.model?.setStowed(this.isAlive && (casting || (this.animator?.performingAbility ?? false)));
    // Le Barde joue du luth : il le tient entre ses mains.
    const animator = this.animator;
    // Mort : le luth retourne aussitôt dans le dos.
    this.model?.setPlaying(this.isAlive && !!animator?.performingAbility && INSTRUMENT_ANIMATIONS.has(animator.currentAnimation), !this.isAlive);
  }

  // The defence cone of Protective Leap, shown while its effect lasts (made the first time).
  private guardCone: Mesh | null = null;
  private updateGuardCone() {
    const shown = this.isAlive && this.hasEffect("guardCone");
    if (shown && !this.guardCone) {
      // A slice of disc laid on the ground, centred on the character's front (+z), turning with it.
      const mesh = CreateDisc(`guardCone-${this.root.name}`, { radius: GUARD_CONE.length, tessellation: 48, arc: GUARD_CONE.angle / 360 }, this.scene);
      mesh.rotation.x = Math.PI / 2;
      mesh.rotation.z = Math.PI / 2 - (GUARD_CONE.angle * Math.PI) / 360;
      mesh.position.y = GUARD_CONE_LIFT;
      mesh.parent = this.root;
      mesh.isPickable = false;
      const material = new StandardMaterial("guardCone", this.scene);
      material.disableLighting = true;
      material.backFaceCulling = false;
      material.emissiveColor = GUARD_CONE_COLOR;
      material.alpha = GUARD_CONE_ALPHA;
      mesh.material = material;
      this.guardCone = mesh;
    }
    if (this.guardCone) this.guardCone.isVisible = shown;
  }

  dispose() {
    this.disposed = true;
    this.toad?.dispose();
    this.idol?.dispose();
    this.mirror?.dispose();
    this.elemental?.dispose();
    this.swing?.dispose();
    this.fall?.dispose();
    this.shots?.dispose();
    this.animator?.dispose();
    this.model?.dispose();
    this.root.dispose(false, true);
  }

  // Un mort est couché au sol et grisé (le personnage animé joue sa propre animation de mort).
  private applyLifeState() {
    if (this.model || this.elemental || this.idol || this.mirror) return;
    const alive = this.isAlive;
    this.body.rotation.x = alive ? 0 : Math.PI / 2;
    this.body.position.y = alive ? BODY_HEIGHT / 2 : 0.5;
    this.nose.setEnabled(alive && this.body.visibility > 0);
    this.material.diffuseColor = alive ? this.aliveColor : DEAD_COLOR;
  }
}
