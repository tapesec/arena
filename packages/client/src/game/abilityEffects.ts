import { STAR_HORN_SPELLS } from "./starHorn";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { AbilityAnimation, AnimationEffect, EffectAnchor } from "./abilityAnimations";
import type { CharacterInstance } from "./characterAssets";
import { particleRecipe, zoneRecipe } from "./particleDefs";
import type { ParticleFactory } from "./particles";
import type { GroundMark, GroundMarks } from "./groundMarks";
import type { Objects3D, PlacedObject } from "./objects3d";
import type { Overlays2D, PlacedOverlay } from "./overlays2d";

// Marques au sol et objets 3D que peut poser un joueur d'effets (sans eux, ces effets ne sont pas joués).
export interface Scenery {
  marks: GroundMarks | null;
  objects: Objects3D | null;
  overlays?: Overlays2D | null;
  sounds?: SoundSink | null;
}

// Joue le son d'une piste, à un endroit (le jeu l'atténue avec la distance) ; rend de quoi l'arrêter.
export interface SoundSink {
  play(recipe: string, at: Vector3, options: { volume: number; rate: number; loop: boolean; offset: number }): { stop(): void } | null;
}

// Effets à particules d'une compétence (réglés sur animation-lab.html) : portés par le lanceur pendant son geste,
// par chaque cible à l'impact et pendant l'état laissé, ou posés sur la zone d'effet. Chacun démarre et s'arrête
// à un instant du moment, accroché à une partie du corps (ou au centre de la zone), avec un décalage.

export const EFFECT_ANCHORS: Record<EffectAnchor, string> = {
  hands: "Entre les mains",
  hand_r: "Main droite",
  hand_l: "Main gauche",
  weapon: "Bout de l'arme",
  head: "Tête",
  chest: "Poitrine",
  feet: "Pieds (sol)",
};

// Compétence dont le geste est en cours, et où il en est (secondes réelles depuis le début du geste).
export interface PlayingAbility {
  abilityId: string;
  entry: AbilityAnimation;
  time: number;
  // Numéro du geste (un sort relancé aussitôt a ses propres effets).
  run?: number;
}

const BONES: Partial<Record<EffectAnchor, string>> = { hand_r: "hand_r", hand_l: "hand_l", head: "Head", chest: "spine_03" };

// Bout de chaque arme dans son propre repère (les modèles ont la lame ou le bâton vers +y), calculé une fois.
const weaponTips = new WeakMap<TransformNode, Vector3>();
const scratch = new Vector3();
const inverse = new Matrix();

function weaponTip(attach: TransformNode): Vector3 {
  let tip = weaponTips.get(attach);
  if (!tip) {
    attach.computeWorldMatrix(true);
    attach.getWorldMatrix().invertToRef(inverse);
    // Boîte englobante de l'arme dans le repère de l'attache : le bout est en haut, au milieu.
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const mesh of attach.getChildMeshes(false)) {
      mesh.computeWorldMatrix(true);
      for (const corner of mesh.getBoundingInfo().boundingBox.vectorsWorld) {
        Vector3.TransformCoordinatesToRef(corner, inverse, scratch);
        min.minimizeInPlace(scratch);
        max.maximizeInPlace(scratch);
      }
    }
    tip = Number.isFinite(max.y) ? new Vector3((min.x + max.x) / 2, max.y, (min.z + max.z) / 2) : Vector3.Zero();
    weaponTips.set(attach, tip);
  }
  return tip;
}

// Position d'un effet à un instant de son moment (secondes depuis le début du geste ou du moment) : entre ses deux points clés qui
// encadrent cet instant, à vitesse constante ; sans point clé, son accroche et son décalage.
const between = new Vector3();
export function effectPosition(character: CharacterInstance, effect: AnimationEffect, time: number, out: Vector3): Vector3 {
  const keys = effect.keys;
  if (!keys?.length) return anchorPosition(character, effect.anchor, effect.offset, out);
  let next = keys.findIndex((key) => key.time > time);
  if (next === -1) next = keys.length;
  if (next === 0 || next === keys.length) {
    const key = keys[Math.min(next, keys.length - 1)];
    return anchorPosition(character, key.anchor, key.offset, out);
  }
  const a = keys[next - 1];
  const b = keys[next];
  anchorPosition(character, a.anchor, a.offset, out);
  anchorPosition(character, b.anchor, b.offset, between);
  const f = b.time > a.time ? (time - a.time) / (b.time - a.time) : 1;
  return Vector3.LerpToRef(out, between, f, out);
}

// Position du point d'accroche, puis le décalage (droite, haut, avant, en mètres, dans le repère du personnage).
function anchorPosition(character: CharacterInstance, anchor: EffectAnchor, offset: readonly number[], out: Vector3): Vector3 {
  const frame = character.ground ?? (character.root.parent as TransformNode | null) ?? character.root;
  if (anchor === "hands") {
    out.setAll(0);
    for (const hand of character.hands) out.addInPlace(hand.getAbsolutePosition());
    out.scaleInPlace(1 / Math.max(1, character.hands.length));
  } else if (anchor === "weapon" && character.weapons[0]) {
    const attach = character.weapons[0];
    Vector3.TransformCoordinatesToRef(weaponTip(attach), attach.getWorldMatrix(), out);
  } else {
    const bone = BONES[anchor] && character.bones.get(BONES[anchor]);
    out.copyFrom(bone ? bone.getAbsolutePosition() : frame.getAbsolutePosition());
  }
  const [right, up, forward] = offset;
  if (right || up || forward) {
    // Rotation du personnage autour de la verticale seulement (le décalage ne suit pas les inclinaisons du corps).
    const yaw = frame.absoluteRotationQuaternion.toEulerAngles().y;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    out.x += right * cos + forward * sin;
    out.y += up;
    out.z += -right * sin + forward * cos;
  }
  return out;
}

// Effets d'un moment, à un instant donné (secondes depuis son début). Sur une zone, les effets se placent autour de
// son centre (décalage dans le repère du lanceur, yaw) au lieu d'un personnage.
// Sur un projectile (point), les effets se placent autour de lui, et ses objets pointent dans le sens du trajet
// (aim, si demandé).
export interface EffectTrack {
  id: string;
  effects: readonly AnimationEffect[];
  time: number;
  zone?: { center: Vector3; yaw: number; radius: number };
  point?: { center: Vector3; yaw: number; aim: Vector3 | null };
  // Celui qui porte ces effets est dans le camp du joueur (pour les effets « couleur du camp »).
  ally?: boolean;
  // Camp of the caster's character (0: Dawn, 1: Dusk), for the effects kept to one camp; unknown, Dawn.
  camp?: number;
  // Sans les sons (pose figée de la page de réglage).
  silent?: boolean;
  // Le personnage se déplace : sans ça (false), les effets « seulement en mouvement » s'arrêtent. Non précisé
  // (page de réglage), ils jouent.
  moving?: boolean;
}

// Écart de vitesse tiré au hasard à chaque lecture d'un son (un même son ne sonne jamais deux fois pareil).
export const SOUND_RATE_JITTER = 0.05;

// Couleurs des camps, vues par le joueur : le sien en bleu, l'adversaire en rouge (comme les tenues et le Rempart).
export const TEAM_COLORS = { ally: "#2878ff", enemy: "#eb2d14" };

// Un effet joue de start à end (ou jusqu'à la fin du moment, avec untilEnd).
function isActive(effect: AnimationEffect, time: number): boolean {
  return time >= effect.start && (time < effect.end || !!effect.untilEnd);
}

// Position d'un effet de zone : son décalage (interpolé entre ses points clés) autour du centre.
const zoneOffset = new Vector3();
const nextOffset = new Vector3();
function zonePosition(zone: { center: Vector3; yaw: number }, effect: AnimationEffect, time: number, out: Vector3): Vector3 {
  const keys = effect.keys;
  if (!keys?.length) zoneOffset.fromArray(effect.offset);
  else {
    let next = keys.findIndex((key) => key.time > time);
    if (next === -1) next = keys.length;
    if (next === 0 || next === keys.length) zoneOffset.fromArray(keys[Math.min(next, keys.length - 1)].offset);
    else {
      const a = keys[next - 1];
      const b = keys[next];
      zoneOffset.fromArray(a.offset);
      nextOffset.fromArray(b.offset);
      Vector3.LerpToRef(zoneOffset, nextOffset, b.time > a.time ? (time - a.time) / (b.time - a.time) : 1, zoneOffset);
    }
  }
  const [right, up, forward] = [zoneOffset.x, zoneOffset.y, zoneOffset.z];
  const cos = Math.cos(zone.yaw);
  const sin = Math.sin(zone.yaw);
  return out.set(zone.center.x + right * cos + forward * sin, zone.center.y + up, zone.center.z - right * sin + forward * cos);
}

interface Run {
  effect: AnimationEffect;
  at: Vector3;
  system: ParticleSystem | null;
  mark: GroundMark | null;
  object: PlacedObject | null;
  overlay: PlacedOverlay | null;
  sound: { stop(): void } | null;
  // Son à arrêter avec sa barre (coupé ou en boucle), relevé au départ : changer de mode ensuite ne doit pas
  // l'empêcher de s'arrêter.
  cutAtEnd: boolean;
  // Dernier instant vu de sa piste (secondes réelles) : si la piste disparaît avant la fin de la barre (le geste est
  // fini), le son continue jusqu'à la fin de sa barre.
  time: number;
}

// Démarre et arrête les effets d'un ou plusieurs moments (geste du lanceur, impact, état, zone), et les garde
// accrochés au personnage ou à la zone.
export class AbilityEffectPlayer {
  private running = new Map<string, Run>();

  constructor(
    private particles: ParticleFactory,
    private scenery: Scenery = { marks: null, objects: null },
  ) {}

  // Geste de compétence en cours du personnage.
  update(character: CharacterInstance | null, playing: PlayingAbility | null, ally?: boolean, silent = false, camp?: number) {
    // Appelé à chaque image pour chaque joueur suivi : rien à faire sans geste ni effet en cours (le cas courant).
    if (!playing && this.running.size === 0) return;
    // The hermit's heals and Smite leave from its crook and its donkey (starHorn.ts): only the sounds of the gesture.
    const effects = playing?.entry.effects ?? [];
    const shown = character?.starHorn && playing && STAR_HORN_SPELLS.has(playing.abilityId) ? effects.filter((effect) => effect.type === "sound") : effects;
    this.updateTracks(
      character,
      // Les temps du lanceur sont en secondes réelles.
      playing
        ? [{ id: playing.run === undefined ? playing.abilityId : `${playing.abilityId}#${playing.run}`, effects: shown, time: playing.time, ally, silent, camp }]
        : [],
    );
  }

  updateTracks(character: CharacterInstance | null, tracks: readonly EffectTrack[]) {
    const active = new Set<string>();
    for (const track of tracks) {
      const frame = track.zone ?? track.point;
      if (!character && !frame) continue;
      track.effects.forEach((effect, index) => {
        if (!isActive(effect, track.time) || (effect.movingOnly && track.moving === false)) return;
        if (effect.camp !== undefined && effect.camp !== (track.camp ?? 0)) return;
        // Couleur imposée : celle du camp de celui qui porte l'effet, sinon la teinte réglée.
        const tint = effect.teamColor && track.ally !== undefined ? TEAM_COLORS[track.ally ? "ally" : "enemy"] : effect.tint;
        const key = `${track.id}:${index}:${effect.type ?? ""}${effect.recipe}:${tint ?? ""}:${effect.scale ?? 1}${track.silent ? ":muet" : ""}`;
        active.add(key);
        let run = this.running.get(key);
        const place = (out: Vector3) => (frame ? zonePosition(frame, effect, track.time, out) : effectPosition(character!, effect, track.time, out));
        if (!run) {
          run = { effect, at: new Vector3(), system: null, mark: null, object: null, overlay: null, sound: null, cutAtEnd: false, time: 0 };
          place(run.at);
          const radius = track.zone && effect.fitZone ? track.zone.radius : undefined;
          if (effect.type === "sound") {
            // Pas de son en pose figée (page de réglage) : il repartirait à chaque instant montré.
            if (!track.silent) {
              const rate = (effect.rate ?? 1) * (1 + (Math.random() * 2 - 1) * SOUND_RATE_JITTER);
              run.sound =
                this.scenery.sounds?.play(effect.recipe, run.at, { volume: effect.volume ?? 1, rate, loop: !!effect.loop, offset: effect.skip ?? 0 }) ??
                null;
              run.cutAtEnd = !!effect.loop || !effect.full;
            }
          } else if (effect.type === "ground") run.mark = this.scenery.marks?.create(effect.recipe, run.at, radius, tint, effect.scale) ?? null;
          else if (effect.type === "overlay") run.overlay = this.scenery.overlays?.create(effect.recipe, run.at, radius, tint, effect.scale) ?? null;
          else if (effect.type === "object") run.object = this.scenery.objects?.create(effect.recipe, run.at, radius, tint, effect.scale) ?? null;
          else {
            const recipe = radius !== undefined ? zoneRecipe(effect.recipe, radius) : particleRecipe(effect.recipe);
            run.system = recipe?.(this.particles, run.at) ?? null;
          }
          this.running.set(key, run);
        }
        run.effect = effect;
        run.time = track.time;
        place(run.at);
        if (run.object) {
          const aim = track.point?.aim ?? null;
          // Un objet qui vient d'apparaître prend tout de suite sa direction (sinon une image sans).
          const fresh = run.object.aim === null && aim !== null;
          run.object.aim = aim;
          if (fresh) run.object.refresh();
        }
      });
    }
    for (const [key, run] of this.running) if (!active.has(key)) this.stop(key, run);
  }

  get idle(): boolean {
    return this.running.size === 0;
  }

  // Tout arrêter tout de suite (joueur disparu, page relancée), sons compris.
  private stoppingAll = false;
  stopAll() {
    this.stoppingAll = true;
    for (const [key, run] of this.running) this.stop(key, run);
    this.stoppingAll = false;
  }

  private stop(key: string, run: Run) {
    run.mark?.stop();
    run.object?.stop();
    run.overlay?.stop();
    // Un son s'arrête avec sa barre, sauf s'il doit être joué jusqu'au bout. Si sa piste s'arrête avant la fin de
    // la barre (geste fini alors que le son la dépasse), il continue jusqu'à la fin de sa barre.
    if (run.cutAtEnd && run.sound) {
      const sound = run.sound;
      const left = run.effect.end - run.time;
      if (left > 0.05 && !this.stoppingAll) setTimeout(() => sound.stop(), left * 1000);
      else sound.stop();
    }
    if (run.system) {
      // Les dernières particules restent où elles sont, au lieu de suivre le personnage.
      run.system.emitter = run.at.clone();
      run.system.stop();
    }
    this.running.delete(key);
  }
}
