import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AUTO_SHOT_RELEASE, getAbility, revivesInArea, type CombatEvent, type CrowdThrow, type MatchPhase } from "@arena/shared";
import { audio, type SoundName } from "../audio/AudioManager";
import type { CameraController } from "./CameraController";
import type { PlayerVisual } from "./PlayerVisual";
import { flightTime, isProjectile, outcomeDelay, shootsBolts } from "./spellFx";
import { ABILITY_SOUNDS, type Cue } from "./codeSounds";
import { tuningOf } from "./abilityAnimations";
import { TUNING } from "./tuning";
import type { SoundSink } from "./abilityEffects";
import {
  ABSORB_SOUND,
  ALERTS,
  BLOCK_SOUND,
  CATALOG_SOUNDS,
  isMeleeBlow,
  CONTROL_ALERTS,
  EVADE_SOUND,
  FADE_DISTANCE,
  FULL_VOLUME_DISTANCE,
  HEALED_INTERVAL,
  HEALED_VOLUME,
  HEARTBEAT_INTERVAL,
  HEAVY_HIT,
  HIT,
  HIT_DELAY,
  LOW_HEALTH_RATIO,
  MELEE_ABILITIES,
  MIN_DISTANT_VOLUME,
  PAIN_CHANCE,
  PAIN_INTERVAL,
  PAN_WIDTH,
  READY_SOUND_MIN_COOLDOWN,
  RUN_SPEED,
  RUN_STRIDE,
  STEP_RANGE,
  STEP_SOUNDS,
  STEP_VOLUME_OTHERS,
  STEP_VOLUME_SELF,
  SWINGS,
  SWING_VOLUME,
  IDOL_LAUGHS,
  voiceOf,
  CROAK_VOLUME,
  VOICE_VOLUME,
  WALK_STRIDE,
} from "./commonSounds";

// Les sons du code d'un moment ne sont plus joués quand ce moment est réglé sur la page de réglage : un impact réglé
// (comme ses visuels), ou un geste du lanceur qui a au moins une piste de son.
const tunedSounds = (abilityId: string, moment: "caster" | "impact") => {
  const entry = tuningOf(TUNING, abilityId);
  if (moment === "impact") return entry?.impact !== undefined;
  return !!entry?.effects?.some((effect) => effect.type === "sound");
};

// Une technique de mêlée (ou le Coup de pied) qui a une piste de son réglée au geste du lanceur ne joue plus le geste
// de l'arme commun ; une piste de son réglée à l'impact remplace le bruit du coup commun.
const hasSoundTrack = (abilityId: string, moment: "caster" | "impact") => {
  const entry = tuningOf(TUNING, abilityId);
  const effects = moment === "impact" ? entry?.impact?.effects : entry?.effects;
  return !!effects?.some((effect) => effect.type === "sound");
};

// Sounds started less than this long ago (seconds) are not cut at the end of the match: the last blow and its delayed
// hit, a click.
const END_KEEP = 0.5;

// Suivi d'un joueur pour ses pas et sa voix.
interface Tracked {
  x: number;
  z: number;
  stride: number;
  lastPain: number;
  lastHealed: number;
  croaks: number;
}

// Traduit les événements de la partie en sons, spatialisés par rapport à la caméra.
// Bolt of a caster's basic attack: thrown, and landing (light, it comes back every 2 s).
const BOLT_CAST: Cue[] = [{ sound: "spellGeneric", volume: 0.35, rate: 1.6 }];
// A class's own throw, in place of the common one.
const BOLT_CAST_OF: Record<string, Cue[]> = {
  arcaniste: [{ sound: "traitLanceur", volume: 0.55 }],
  pretre: [{ sound: "traitLanceur", volume: 0.55 }],
};
// The Marksman's two weapons, by camp: what is thrown (its snap, 0.04 s into the sound, as it leaves), and how it lands.
const MARKSMAN_SHOT: Cue[][] = [[{ sound: "fronde", volume: 1.2, delay: AUTO_SHOT_RELEASE - 0.04 }], [{ sound: "arbalete", delay: AUTO_SHOT_RELEASE - 0.04 }]];
const MARKSMAN_HIT: Cue[][] = [[{ sound: "bille", volume: 0.85 }], [{ sound: "carreau", volume: 0.9 }]];
// (Three of them, a tenth of a second apart.)
const VOLLEY_HIT: Cue[] = [{ sound: "bille", volume: 0.7, rate: 1.05 }];
const BOLT_HIT: Cue[] = [{ sound: "spellFantasy1", volume: 0.45, rate: 1.5 }];

// Between the sounds of two mirrors that burst together (s).
const BURST_APART = 0.08;

const isBallista = (player: PlayerVisual) => (player.state.classId as string) === "ballista";
const isMirror = (player: PlayerVisual) => (player.state.classId as string) === "mirror";

export class GameAudio {
  private tracked = new Map<string, Tracked>();
  private heartbeatTimer = 0;
  private lastPhase: MatchPhase | null = null;
  private lastCountdown = -1;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    private camera: CameraController,
    private selfId: string,
  ) {}

  // Leaving the game: pending cues dropped, sounds still playing cut (but not a click on the way out).
  dispose() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.readyTimers.clear();
    audio.stopSounds(END_KEEP);
  }

  onAbility(abilityId: string, caster: PlayerVisual | undefined, target: PlayerVisual | undefined) {
    if (MELEE_ABILITIES.has(abilityId) && caster && !hasSoundTrack(abilityId, "caster")) this.swing(caster);
    if (abilityId === "idol" && caster) this.playCues([IDOL_LAUGHS[caster.state.team] ?? IDOL_LAUGHS[0]], caster.root.position);
    const sounds = ABILITY_SOUNDS[abilityId];
    if (!sounds) return;
    let delay = 0;
    if (abilityId === "mirrorBurst" && caster) {
      this.burst.add(caster.sessionId);
      // (Two mirrors at once: a moment apart, or the second one would not be heard.)
      const now = performance.now();
      if (now - this.lastBurst < BURST_APART * 1000) delay = BURST_APART;
      this.lastBurst = now;
    }
    if (sounds.cast && caster && !tunedSounds(abilityId, "caster")) this.playCues(sounds.cast, caster.root.position, delay);
    // Une résurrection de zone (Intervention divine) résonne sur chaque allié relevé (voir onCombat), pas sur son
    // lanceur.
    const ability = getAbility(abilityId);
    if (sounds.impact && target && !tunedSounds(abilityId, "impact") && !(ability && revivesInArea(ability))) {
      // Un sort à projectile résonne à son arrivée.
      const gap = caster ? Math.hypot(caster.root.position.x - target.root.position.x, caster.root.position.z - target.root.position.z) : 0;
      const delay = isProjectile(abilityId) ? flightTime(abilityId, gap) : 0;
      // (A zone that bursts later is heard where it is, not where its target has gone.)
      const stays = ability?.effects.some((effect) => effect.type === "eruption");
      this.playCues(sounds.impact, stays ? target.root.position.clone() : target.root.position, delay);
    }
  }

  // A potion goes down in three gulps, once the flask is at the lips (see drinkGesture.ts). Salts are only sniffed.
  onDrink(item: string, at: Vector3) {
    const sniffed: Cue[] = [{ sound: "bille", volume: 0.7, rate: 0.9 }, { sound: "Wind_effects_5", delay: 0.1, volume: 0.6, rate: 1.4 }];
    this.playCues(item === "salts" ? sniffed : [{ sound: "gorgee", delay: 0.16, volume: 1.1 }], at);
  }

  // The crowd throws: heard where it lands.
  onCrowdThrow({ item, to, flight }: CrowdThrow) {
    const at = new Vector3(to.x, 0.5, to.z);
    this.playCues([{ sound: "swingMelee", volume: 0.8 }], at);
    if (item === "stone") this.playCues([{ sound: "pilierTombe", volume: 0.5, rate: 1.7 }], at, flight);
  }

  // A caster throws the bolt of its basic attack: a short whisper of magic from its hand.
  onShot(caster: PlayerVisual) {
    const { classId, team } = caster.state;
    this.playCues(classId === "tireur" ? MARKSMAN_SHOT[team] ?? BOLT_CAST : (BOLT_CAST_OF[classId] ?? BOLT_CAST), caster.root.position);
  }

  onCombat(event: CombatEvent, source: PlayerVisual | undefined, target: PlayerVisual | undefined) {
    if (!target) return;
    const position = target.root.position;
    const isSelf = event.targetId === this.selfId;
    // A caster's bolt (basic attack from afar) is not a blow: no weapon swing, a magic hit instead.
    const bolt = event.abilityId === "auto" && ((event.kind === "damage" && !event.melee) || (!!source && shootsBolts(source.state.classId)));
    const melee = isMeleeBlow(event) && !bolt;
    // Auto-attaque : le geste de l'arme, quel que soit le résultat (les compétences le jouent à leur lancement).
    if (event.abilityId === "auto" && source && event.kind !== "heal" && !bolt) this.swing(source);
    switch (event.kind) {
      case "damage": {
        // (What the umbrellas send back lands like a bolt.)
        // (The Marksman's own are heard even when they kill; the beads of the Mirage's mirrors are glass too.)
        const shot = event.abilityId === "glassBead" ? VOLLEY_HIT : bolt && source?.state.classId === "tireur" ? MARKSMAN_HIT[source.state.team] : undefined;
        // (Made double by the gloves of the shop: a punch under the magic or the shot.)
        if (event.double && !melee && !event.killed) this.playCues([HEAVY_HIT], position);
        if (shot) this.playCues(shot, position);
        else if ((bolt || event.abilityId === "parasol") && !event.killed) this.playCues(BOLT_HIT, position);
        // A killing melee blow has its own sound, in place of the usual hit (a tuned impact track included, silenced by
        // TargetVisuals).
        // (Glass is not flesh: a mirror is only heard as it breaks, see mirror.)
        if (melee && isMirror(target)) break;
        if (melee && isBallista(target)) {
          this.playCues([{ sound: "hitWood" }], position, HIT_DELAY);
          break;
        }
        if (melee && event.killed) this.playCues([{ track: this.pick("meleeKill") }], position, HIT_DELAY);
        else if (melee && (event.abilityId === "auto" || !hasSoundTrack(event.abilityId, "impact"))) {
          const heavy = event.crit || event.double || event.abilityId === "backstab";
          this.playCues([heavy ? HEAVY_HIT : HIT], position, HIT_DELAY);
        }
        if (event.killed) {
          const voice = voiceOf(target.state.classId, target.state.team);
          if (voice) this.playCues([{ ...voice.death, volume: (voice.death.volume ?? 1) * VOICE_VOLUME }], position, 0, isSelf);
          if (isSelf) audio.play(ALERTS.death, { priority: true });
        } else this.pain(target, isSelf);
        break;
      }
      case "resurrect": {
        const ability = getAbility(event.abilityId);
        const impact = ABILITY_SOUNDS[event.abilityId]?.impact;
        if (ability && revivesInArea(ability) && impact && !tunedSounds(event.abilityId, "impact")) this.playCues(impact, position);
        break;
      }
      case "heal":
        // Un soin qui ne rend rien (cible pleine, touchée par le Soin de groupe) ne fait pas soupirer.
        // (Nor the Blood Moon, that heals at each blow.)
        if (event.amount !== 0 && event.abilityId !== "bloodMoon") this.healed(target);
        break;
      case "blocked":
        this.playCues([{ sound: BLOCK_SOUND }], position, melee ? HIT_DELAY : 0);
        break;
      case "parried":
        // Paper and bamboo rather than a shield.
        this.playCues([{ sound: "hitWood", rate: 1.35 }], position, outcomeDelay(event.abilityId));
        break;
      case "sheltered":
        this.playCues([{ sound: "hitWood", rate: 1.35 }], position);
        break;
      case "evaded":
        this.playAt(EVADE_SOUND, position);
        break;
      case "absorbed":
        this.playAt(ABSORB_SOUND, position);
        break;
      case "cc":
        if (isSelf && CONTROL_ALERTS[event.detail ?? ""]) audio.play(CONTROL_ALERTS[event.detail!], { priority: true });
        break;
    }
  }

  // One sound of a CATALOG_SOUNDS list, at random, never twice in a row.
  private pick(kind: keyof typeof CATALOG_SOUNDS): string {
    const list = CATALOG_SOUNDS[kind];
    let index = Math.floor(Math.random() * list.length);
    if (list.length > 1 && index === this.lastPick.get(kind)) index = (index + 1) % list.length;
    this.lastPick.set(kind, index);
    return list[index];
  }
  private lastPick = new Map<string, number>();

  // Signale le retour d'une compétence à longue recharge. resync : une recharge en cours avancée (Chant de second
  // souffle) : le signal déjà prévu est déplacé, pas doublé.
  onCooldown(abilityId: string, duration: number, resync = false) {
    const pending = this.readyTimers.get(abilityId);
    if (resync && !pending) return;
    if (pending) {
      clearTimeout(pending);
      this.timers.delete(pending);
      this.readyTimers.delete(abilityId);
    }
    if (!resync && duration < READY_SOUND_MIN_COOLDOWN) return;
    const timer = this.later(() => {
      this.readyTimers.delete(abilityId);
      audio.play(ALERTS.abilityReady, { priority: true });
    }, duration);
    this.readyTimers.set(abilityId, timer);
  }
  private readyTimers = new Map<string, ReturnType<typeof setTimeout>>();

  // Cooldowns reset (new round): no "ready" sound left to come.
  clearReadySounds() {
    for (const timer of this.readyTimers.values()) {
      clearTimeout(timer);
      this.timers.delete(timer);
    }
    this.readyTimers.clear();
  }

  update(dt: number, players: Iterable<PlayerVisual>, self: PlayerVisual | undefined, phase: MatchPhase, timeLeft: number) {
    for (const player of players) {
      // (The summoned elementals fly: no steps.)
      if (!player.state.owner && !player.unseen) this.footsteps(player, player === self, dt);
      this.croak(player);
      if (isMirror(player)) this.mirror(player);
    }

    // Battement de cœur quand la vie est basse.
    this.heartbeatTimer -= dt;
    const lowHealth = self?.isAlive && self.state.hp / self.state.maxHp < LOW_HEALTH_RATIO;
    if (lowHealth && this.heartbeatTimer <= 0) {
      audio.play(ALERTS.lowHealth, { priority: true });
      this.heartbeatTimer = HEARTBEAT_INTERVAL;
    }

    this.updatePhase(phase, timeLeft);
  }

  // Sol sous les pieds (peinture de la carte, voir MapStage.groundKind), donné par le jeu une fois la carte chargée.
  groundAt: (x: number, z: number) => "stone" | "dirt" | "grass" = () => "grass";

  // One of the Mirage's mirrors breaks: struck, one too many, its time up, or fallen with her.
  private mirror(unit: PlayerVisual) {
    if (unit.isAlive) this.mirrors.add(unit.sessionId);
    else if (this.mirrors.delete(unit.sessionId) && !this.burst.delete(unit.sessionId)) this.playCues([{ sound: "miroirCasse", volume: 0.8 }], unit.root.position);
  }
  // Those that stand, and those that burst (told a moment before they fall): these have a louder sound of their own.
  private mirrors = new Set<string>();
  private burst = new Set<string>();
  private lastBurst = -Infinity;

  // Changed into a toad or a ball of shadow: heard each time it swells (see ToadModel).
  private croak(player: PlayerVisual) {
    if (!player.croaks) {
      const known = this.tracked.get(player.sessionId);
      if (known) known.croaks = 0;
      return;
    }
    const tracked = this.track(player);
    if (player.croaks === tracked.croaks) return;
    tracked.croaks = player.croaks;
    if (player.cry) this.playAt(player.cry, player.root.position, CROAK_VOLUME);
  }

  // Un bruit de pas à chaque foulée parcourue, selon le sol : pavés, herbe, ou terre des chemins.
  private footsteps(player: PlayerVisual, isSelf: boolean, dt: number) {
    const tracked = this.track(player);
    const { x, z } = player.root.position;
    const moved = Math.hypot(x - tracked.x, z - tracked.z);
    tracked.x = x;
    tracked.z = z;
    // Un saut de position (apparition, téléportation) n'est pas un pas.
    if (!player.isAlive || moved > 3) return;
    const speed = moved / Math.max(dt, 1e-3);
    tracked.stride += moved;
    const stride = speed > RUN_SPEED ? RUN_STRIDE : WALK_STRIDE;
    if (tracked.stride < stride) return;
    tracked.stride = 0;
    if (!isSelf && this.distanceToListener(player.root.position) > STEP_RANGE) return;
    const kind = this.groundAt(x, z);
    const sound: SoundName = kind === "stone" ? STEP_SOUNDS.stone : kind === "grass" ? STEP_SOUNDS.grass : STEP_SOUNDS.dirt;
    this.playAt(sound, player.root.position, isSelf ? STEP_VOLUME_SELF : STEP_VOLUME_OTHERS);
  }

  private track(player: PlayerVisual): Tracked {
    let tracked = this.tracked.get(player.sessionId);
    if (!tracked) {
      const { x, z } = player.root.position;
      tracked = { x, z, stride: 0, lastPain: -Infinity, lastHealed: -Infinity, croaks: 0 };
      this.tracked.set(player.sessionId, tracked);
    }
    return tracked;
  }

  // Geste de l'arme de l'attaquant.
  private swing(attacker: PlayerVisual) {
    const sound = SWINGS[attacker.state.classId];
    if (sound) this.playAt(sound, attacker.root.position, SWING_VOLUME);
  }

  // Cri de douleur, pas à chaque coup.
  private pain(target: PlayerVisual, isSelf: boolean) {
    const voice = voiceOf(target.state.classId, target.state.team);
    const tracked = this.track(target);
    const now = performance.now() / 1000;
    if (!voice || now - tracked.lastPain < PAIN_INTERVAL || Math.random() > PAIN_CHANCE) return;
    tracked.lastPain = now;
    this.playCues([{ sound: voice.pain, volume: VOICE_VOLUME }], target.root.position, HIT_DELAY, isSelf);
  }

  // Soupir de soulagement d'un personnage soigné (seules les voix de femme en ont un).
  private healed(target: PlayerVisual) {
    const voice = voiceOf(target.state.classId, target.state.team);
    const tracked = this.track(target);
    const now = performance.now() / 1000;
    if (!voice?.healed || now - tracked.lastHealed < HEALED_INTERVAL) return;
    tracked.lastHealed = now;
    this.playAt(voice.healed, target.root.position, VOICE_VOLUME * HEALED_VOLUME);
  }

  // The announcers have named the winners: the jingle of victory or defeat.
  matchTold(won: boolean) {
    audio.play(won ? ALERTS.win : ALERTS.lose, { priority: true });
  }

  // Compte à rebours des 3 dernières secondes de préparation, et fin de la partie.
  private updatePhase(phase: MatchPhase, timeLeft: number) {
    if (phase === "preparation") {
      const second = Math.ceil(timeLeft);
      if (second <= 3 && second > 0 && second !== this.lastCountdown) audio.play(ALERTS.countdown, { priority: true });
      this.lastCountdown = second;
    }
    if (phase !== this.lastPhase) {
      // End of the match: the sounds of the fight stop, but not the blow that ends it (it lands a moment later, see
      // HIT_DELAY). The jingle waits for the announcers (see matchTold).
      if (phase === "ended") audio.stopSounds(END_KEEP);
      this.lastPhase = phase;
    }
  }

  private distanceToListener(position: Vector3): number {
    const listener = this.camera.listener;
    return Math.hypot(position.x - listener.x, position.z - listener.z);
  }

  // Joue une suite de sons à un endroit, après "delay" secondes (la position est relevée au moment de jouer).
  // A sound of the drawn world (a pillar, a golem), where it is.
  readonly heard = (cue: Cue, at: Vector3): { stop(): void } | null => {
    if (cue.track !== undefined) return this.sink.play(cue.track, at, { volume: cue.volume ?? 1, rate: cue.rate ?? 1, loop: false, offset: 0 });
    this.playCues([cue], at.clone());
    return null;
  };

  private playCues(cues: Cue[], position: Vector3, delay = 0, priority = false) {
    for (const cue of cues) {
      const wait = delay + (cue.delay ?? 0);
      const play = () =>
        cue.track !== undefined
          ? this.sink.play(cue.track, position, { volume: cue.volume ?? 1, rate: cue.rate ?? 1, loop: false, offset: 0 })
          : this.playAt(cue.sound, position, cue.volume ?? 1, cue.rate ?? 1, priority);
      if (wait > 0) this.later(play, wait);
      else play();
    }
  }

  // Action différée, oubliée une fois faite (annulée si la partie se termine avant).
  private later(action: () => void, seconds: number) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      action();
    }, seconds * 1000);
    this.timers.add(timer);
    return timer;
  }

  // Sons des pistes de compétence réglées (voir AbilityEffectPlayer), placés dans l'espace comme les autres.
  readonly sink: SoundSink = {
    play: (recipe, at, { volume, rate, loop, offset }) => {
      const { attenuation, pan } = this.placement(at);
      let stopped = false;
      let handle: { stop(): void } | null = null;
      audio
        .playTrack(recipe, { volume: volume * attenuation, pan, rate, loop, offset })
        .then((h) => {
          handle = h;
          if (stopped) handle?.stop();
        })
        .catch(() => undefined);
      return {
        stop: () => {
          stopped = true;
          handle?.stop();
        },
      };
    },
  };

  // Atténuation avec la distance à la caméra, et position à l'écran (-1 à gauche, 1 à droite).
  private placement(position: Vector3): { attenuation: number; pan: number } {
    const listener = this.camera.listener;
    const dx = position.x - listener.x;
    const dz = position.z - listener.z;
    const distance = Math.hypot(dx, dz);
    const attenuation =
      distance <= FULL_VOLUME_DISTANCE
        ? 1
        : Math.max(MIN_DISTANT_VOLUME, 1 - (distance - FULL_VOLUME_DISTANCE) / FADE_DISTANCE);
    // Composante horizontale à l'écran : projection sur l'axe "droite" de la caméra.
    const view = this.camera.camera.getViewMatrix().m;
    const screenX = dx * view[0] + dz * view[8];
    return { attenuation, pan: screenX / PAN_WIDTH };
  }

  // Son placé dans l'espace : à gauche ou à droite selon l'écran, plus faible au loin.
  private playAt(id: SoundName, position: Vector3, volume = 1, rate = 1, priority = false) {
    const { attenuation, pan } = this.placement(position);
    audio.play(id, { volume: volume * attenuation, pan, rate, priority });
  }
}
