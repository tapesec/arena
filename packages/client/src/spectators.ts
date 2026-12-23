// Spectators of a sky arena: civilians of the two camps in the stands, most of them seated, a few standing on the
// walkway of the first row. They watch, now and then raise a fist to cheer or clap; when a fighter falls, part of the
// first row of seats stands up to cheer and the others cheer from their seat, then they applaud.
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { MapObject } from "@arena/shared";
import { CharacterAssets, type CharacterInstance } from "./game/characterAssets";
import { CLAP_BONES, clapAnimation } from "./spectatorClap";
import { standSeats, type Seat } from "./spectatorSeats";

// Models of each camp (full models of the appearance editor, see CUSTOM_MODELS) and the height of their pelvis at rest (m): Dawn, then Dusk.
// The sitting animations are fitted to each model by that height, so it tells how far above its feet a model sits.
const MODELS: { id: string; pelvis: number }[][] = [
  [
    { id: "Spectateur_SolfauneArtisan", pelvis: 0.831 },
    { id: "Spectateur_Boulangere", pelvis: 0.777 },
    { id: "Spectateur_Nain", pelvis: 0.534 },
    { id: "Spectateur_SolfauneFemme", pelvis: 0.869 },
    { id: "Spectateur_Marchand", pelvis: 0.757 },
    { id: "Spectateur_Fillette", pelvis: 0.523 },
    { id: "Spectateur_Naine", pelvis: 0.597 },
    { id: "Spectateur_SolfauneEnfant", pelvis: 0.515 },
    { id: "Spectateur_SolfauneChasseur", pelvis: 0.825 },
    { id: "Spectateur_SolfauneDame", pelvis: 0.891 },
    { id: "Spectateur_Garde", pelvis: 0.902 },
    { id: "Spectateur_Paysanne", pelvis: 0.851 },
    { id: "Spectateur_Noble", pelvis: 0.778 },
    { id: "Spectateur_NainForgeron", pelvis: 0.534 },
    { id: "Spectateur_NainAncien", pelvis: 0.45 },
    { id: "Spectateur_NaineMarchande", pelvis: 0.597 },
    { id: "Spectateur_Garcon", pelvis: 0.458 },
    { id: "Spectateur_SolfauneFillette", pelvis: 0.507 },
  ],
  [
    { id: "Spectateur_Selene", pelvis: 0.76 },
    { id: "Spectateur_Ogresse", pelvis: 0.766 },
    { id: "Spectateur_Vespertin", pelvis: 0.537 },
    { id: "Spectateur_Phalene", pelvis: 0.927 },
    { id: "Spectateur_Ombre", pelvis: 0.878 },
    { id: "Spectateur_GobelinEnfant", pelvis: 0.389 },
    { id: "Spectateur_SeleneFemme", pelvis: 0.972 },
    { id: "Spectateur_Ogre", pelvis: 0.879 },
    { id: "Spectateur_Vespertine", pelvis: 0.57 },
    { id: "Spectateur_Barbare", pelvis: 0.968 },
    { id: "Spectateur_Gobeline", pelvis: 0.634 },
    { id: "Spectateur_Mycelien", pelvis: 0.368 },
    { id: "Spectateur_SeleneMage", pelvis: 0.797 },
    { id: "Spectateur_SeleneEclaireuse", pelvis: 0.961 },
    { id: "Spectateur_OgreForgeron", pelvis: 0.892 },
    { id: "Spectateur_OgresseChasseuse", pelvis: 0.978 },
    { id: "Spectateur_VespertinMarchand", pelvis: 0.513 },
    { id: "Spectateur_VespertineDanseuse", pelvis: 0.595 },
    { id: "Spectateur_GobelinArtisan", pelvis: 0.642 },
    { id: "Spectateur_GobelineSorciere", pelvis: 0.587 },
    { id: "Spectateur_PhaleneDame", pelvis: 0.887 },
    { id: "Spectateur_BarbareHomme", pelvis: 0.972 },
  ],
];
// Height of the pelvis of the skeleton the animations were made for (m).
const ANIMATED_PELVIS = 0.917;
// Two spectators of the same model are kept at least this far apart when the choice allows it (m).
const APART = 5;
// Pelvis height under which a spectator is not put on the walkway (m).
const WALKWAY_PELVIS = 0.6;
// Class whose definition carries the spectators (no weapon, calm stance): only its skeleton animations matter.
const CLASS = "pretre";

const SEATED = ["Sitting_Idle_Loop", "Sitting_Idle02_Loop", "Sitting_Idle03_Loop", "Sitting_Nodding_Loop", "Sitting_Talking_Loop"];
const SIT_DOWN = "Sitting_Enter";
const STAND_UP = "Sitting_Exit";
const STANDING = "Idle_Loop";
const CHEER = "Tripo_Cheer";
const CLIPS = new Set([...SEATED, SIT_DOWN, STAND_UP, STANDING, CHEER]);
// Seated cheer: the arms, the chest and the head of the cheer over the legs of a seated pose.
const UPPER = /^(spine_0[2-9]|clavicle|upperarm|lowerarm|hand|neck|head|thumb|index|middle|ring|pinky)/i;

// Height of the seat of the seated animations above the feet (m, at the size of the spectator).
const SEAT_HEIGHT = 0.5;
// How fast the feet come down to the row below when standing up, and back (m/s).
const LIFT_SPEED = 1.6;
// Share of the way to the new pose covered at each animated frame (the same for all: spectators of one model share it).
const BLEND = 0.15;
// The crowd is many characters seen from afar, so each one is only animated now and then, in turn: how often while
// watching and while reacting (s). Between two of its turns a spectator keeps its pose, which costs nothing.
const WATCH_STEP = 1 / 15;
const REACT_STEP = 1 / 30;
// Tracks of the clips left out for the crowd: fingers and toes are too small to be seen, and no clip changes the size of a bone.
const SMALL_BONES = /^(thumb|index|middle|ring|pinky|ball)_/i;

// How many spectators for a first look, by row (0: standing on the walkway).
const TRIAL = [6, 28, 14, 8];
// Share of the first row of seats that stands up when a fighter falls, and of the other seats that cheer seated.
const RISERS = 0.55;
const SEATED_CHEERS = 0.6;

type State = "watch" | "cheer" | "up" | "risen" | "down";

interface Spectator {
  seat: Seat;
  node: TransformNode;
  instance: CharacterInstance;
  size: number;
  // Seated cheer, built once (see UPPER): the upper body of the cheer, and the legs of a seated pose.
  upper: AnimationGroup | null;
  lower: AnimationGroup | null;
  // Applause, built once for this body (see clapAnimation): the arms, and the pose kept by the rest of the body.
  clap: AnimationGroup | null;
  still: AnimationGroup | null;
  // The same for one who stood up from its seat.
  risenStill: AnimationGroup | null;
  // Applause owed after the cheer under way (s).
  applause: number;
  // Animated at this frame (see WATCH_STEP), and one frame out of how many it is.
  live: boolean;
  period: number;
  playing: AnimationGroup[];
  state: State;
  // Time left in the state (s), and time before a reaction asked for starts (s, negative: none).
  timer: number;
  react: number;
  riser: boolean;
}

// Small deterministic generator: the same spectators at the same places on every load.
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export class Spectators {
  private assets: CharacterAssets;
  private crowd: Spectator[] = [];
  private disposed = false;
  // Frame of the scene the crowd was last paced at, and the smoothed time between two frames (s).
  private frame = -1;
  private frameTime = 1 / 60;

  constructor(private scene: Scene, objects: Iterable<MapObject>) {
    this.assets = new CharacterAssets(scene, undefined, new Set([CHEER]));
    // No shadow cast by the crowd: that would be as many more animated characters to draw into the shadows.
    this.assets.customClips = CLIPS;
    this.assets.fighters = false;
    this.assets.customTracks = (bone, property) => property !== "scaling" && !SMALL_BONES.test(bone);
    const rand = random(7);
    const seats = standSeats(objects);
    for (const [camp, models] of MODELS.entries()) {
      if (!models.length) continue;
      // Who sits where so far, and how many times each model was used.
      const taken: { x: number; z: number; model: number }[] = [];
      const used = models.map(() => 0);
      for (const [row, count] of TRIAL.entries()) {
        const free = seats.filter((seat) => seat.camp === camp && seat.row === row);
        for (let i = 0; i < count && free.length; i++) {
          const seat = free.splice(Math.floor(rand() * free.length), 1)[0];
          // The model for this seat: one that nobody nearby has, and among those the least used so far, so that all
          // of them show and no two alike sit together. When every model is nearby, the one whose twin is farthest.
          // The smallest ones (children, mushroom folk) stay off the walkway, where the wall of the arena would hide them.
          let pick = -1;
          let pickFar = false;
          let pickScore = -Infinity;
          for (const [index, candidate] of models.entries()) {
            if (seat.standing && candidate.pelvis < WALKWAY_PELVIS) continue;
            let twin = Infinity;
            for (const other of taken) if (other.model === index) twin = Math.min(twin, Math.hypot(other.x - seat.x, other.z - seat.z));
            const far = twin >= APART;
            // The draw only settles ties.
            const score = far ? -used[index] + rand() * 0.5 : twin + rand() * 1e-3;
            if (pick < 0 || (far && !pickFar) || (far === pickFar && score > pickScore)) {
              pick = index;
              pickFar = far;
              pickScore = score;
            }
          }
          if (pick < 0) continue;
          const model = models[pick];
          used[pick]++;
          taken.push({ x: seat.x, z: seat.z, model: pick });
          const scale = 0.9 + rand() * 0.2;
          // Standing up puts the feet on the row below: only those whose hips then end up higher than when seated do it.
          const tall = model.pelvis * scale > seat.seatY - seat.floorY;
          void this.add(seat, model.id, scale * (model.pelvis / ANIMATED_PELVIS), scale, rand() < RISERS && tall, rand());
        }
      }
    }
  }

  // size: how tall its legs are, as drawn, next to those of the seated animations (its seat is that much higher above its feet);
  // scale: the model drawn a little bigger or smaller, for variety.
  private async add(seat: Seat, model: string, size: number, scale: number, riser: boolean, phase: number) {
    const node = new TransformNode("spectator", this.scene);
    node.rotation.y = seat.facing;
    node.scaling.setAll(scale);
    let instance: CharacterInstance | null = null;
    try {
      instance = await this.assets.create(CLASS, node, CLIPS, {
        appearance: { model: `custom:${model}`, parts: [], hair: [], weapons: [], accessories: [] },
        items: [],
        mounts: {},
        recolors: [],
      });
    } catch (error) {
      console.warn(`Spectator ${model}: not loaded`, error);
    }
    if (!instance || this.disposed) {
      instance?.dispose();
      node.dispose();
      return;
    }
    for (const mesh of instance.meshes) {
      mesh.isPickable = false;
      // No outline either: it is a second drawing of each character, and the fighters stand out better without it.
      mesh.renderOutline = false;
    }
    for (const group of instance.animations.values()) {
      group.enableBlending = true;
      group.blendingSpeed = BLEND;
    }
    const cheer = instance.animations.get(CHEER);
    const sitting = instance.animations.get(SEATED[0]);
    // Worked out now, while the body is at rest.
    const clap = clapAnimation(this.scene, instance.bones);
    const pose = instance.animations.get(seat.standing ? STANDING : SEATED[0]);
    const spectator: Spectator = {
      seat,
      node,
      instance,
      size,
      upper: cheer && sitting ? this.masked(cheer, UPPER, true) : null,
      lower: cheer && sitting ? this.masked(sitting, UPPER, false) : null,
      clap,
      still: clap && pose ? this.masked(pose, CLAP_BONES, false) : null,
      risenStill: null,
      applause: 0,
      playing: [],
      state: "watch",
      timer: 0,
      react: -1,
      riser: riser && !seat.standing && seat.row === 1,
      live: true,
      period: 1,
    };
    // Its skeleton is only worked out on the frames it is animated.
    for (const skeleton of new Set(instance.meshes.map((mesh) => mesh.skeleton))) {
      if (!skeleton) continue;
      const prepare = skeleton.prepare.bind(skeleton);
      skeleton.prepare = (...args) => {
        if (spectator.live) prepare(...args);
      };
    }
    if (clap) {
      clap.enableBlending = true;
      clap.blendingSpeed = BLEND;
      const standing = instance.animations.get(STANDING);
      if (spectator.riser && standing) spectator.risenStill = this.masked(standing, CLAP_BONES, false);
    }
    node.position.set(seat.x, this.restY(spectator), seat.z);
    this.crowd.push(spectator);
    this.watch(spectator, phase);
  }

  // Part of an animation: the tracks of the bones that match, or all the others.
  private masked(group: AnimationGroup, bones: RegExp, matching: boolean): AnimationGroup {
    const part = new AnimationGroup(`${group.name}:${matching ? "only" : "without"}`, this.scene);
    for (const { animation, target } of group.targetedAnimations) {
      if (bones.test((target as { name: string }).name) === matching) part.addTargetedAnimation(animation, target);
    }
    part.enableBlending = true;
    part.blendingSpeed = BLEND;
    return part;
  }

  // Height of the feet at rest: on the floor when standing; seated, the seat of the animation level with the row.
  private restY(spectator: Spectator): number {
    const { seat, size } = spectator;
    return seat.standing ? seat.floorY : Math.max(seat.floorY, seat.seatY - SEAT_HEIGHT * size);
  }

  private play(spectator: Spectator, names: (string | AnimationGroup | null)[], loop: boolean, onEnd?: () => void) {
    for (const group of spectator.playing) group.stop();
    spectator.playing = names.flatMap((name) => (typeof name === "string" ? (spectator.instance.animations.get(name) ?? []) : (name ?? [])));
    for (const group of spectator.playing) {
      group.speedRatio = 1;
      group.blendingSpeed = BLEND;
      group.start(loop);
    }
    // Started at full rate: update sets its turn again at the next frame.
    spectator.period = 1;
    spectator.live = true;
    const first = spectator.playing[0];
    if (!onEnd) return;
    // Without its animation, the step is skipped.
    if (!first) onEnd();
    else first.onAnimationGroupEndObservable.addOnce(() => !this.disposed && spectator.playing[0] === first && onEnd());
  }

  // Watches: one of the seated poses (or standing still), for a while.
  private watch(spectator: Spectator, phase = Math.random()) {
    spectator.state = "watch";
    spectator.timer = 5 + phase * 9;
    this.play(spectator, [spectator.seat.standing ? STANDING : SEATED[Math.floor(phase * SEATED.length) % SEATED.length]], true);
  }

  // Cheers where it is: the whole body when standing, the arms only when seated.
  private cheerInPlace(spectator: Spectator, seconds: number) {
    // Without the cheer (its file is not on every workstation), it keeps watching.
    if (!spectator.instance.animations.has(CHEER)) return;
    spectator.state = "cheer";
    spectator.timer = seconds;
    if (spectator.seat.standing) this.play(spectator, [CHEER], true);
    else if (spectator.upper) this.play(spectator, [spectator.lower, spectator.upper], true);
  }

  // Claps where it is, the rest of the body keeping its pose.
  private applaud(spectator: Spectator, seconds: number) {
    if (!spectator.clap) return;
    spectator.state = "cheer";
    spectator.timer = seconds;
    this.play(spectator, [spectator.still, spectator.clap], true);
  }

  // Stands up, cheers then applauds standing, sits down again.
  private rise(spectator: Spectator, seconds: number) {
    spectator.state = "up";
    this.play(spectator, [STAND_UP], false, () => {
      spectator.state = "risen";
      spectator.timer = seconds;
      this.play(spectator, [spectator.instance.animations.has(CHEER) ? CHEER : STANDING], true);
    });
  }

  // A fighter fell: part of the first row of seats stands up to cheer, most of the others cheer where they are, and
  // all of those applaud afterwards.
  cheer() {
    for (const spectator of this.crowd) {
      if (spectator.state !== "watch" && spectator.state !== "cheer") continue;
      if (spectator.riser || spectator.seat.standing || Math.random() < SEATED_CHEERS) spectator.react = Math.random() * 0.7;
    }
  }

  update(dt: number) {
    // Paced once per frame drawn, whatever the number of updates in between.
    const frame = this.scene.getFrameId();
    const paced = frame !== this.frame;
    if (paced) {
      this.frame = frame;
      const elapsed = this.scene.getEngine().getDeltaTime() / 1000;
      if (elapsed > 0 && elapsed < 0.25) this.frameTime += (elapsed - this.frameTime) * 0.1;
    }
    for (const [index, spectator] of this.crowd.entries()) {
      const { node, seat } = spectator;
      if (paced) this.pace(spectator, index);
      // Feet on the row below while up, back to the seat otherwise.
      const up = spectator.state === "up" || spectator.state === "risen";
      const target = up ? seat.floorY : this.restY(spectator);
      const step = LIFT_SPEED * dt;
      // Written only when it moves: a node touched at every frame would have the editor redraw its shadows for nothing.
      if (Math.abs(target - node.position.y) > 1e-4) node.position.y += Math.max(-step, Math.min(step, target - node.position.y));
      if (spectator.react >= 0) {
        spectator.react -= dt;
        if (spectator.react < 0 && (spectator.state === "watch" || spectator.state === "cheer")) {
          spectator.applause = 2.5 + Math.random() * 2;
          if (spectator.riser) this.rise(spectator, 1.8 + Math.random() * 1.2);
          else if (spectator.instance.animations.has(CHEER)) this.cheerInPlace(spectator, 1.8 + Math.random() * 1.2);
          else {
            // Without the cheer, the applause right away.
            this.applaud(spectator, spectator.applause);
            spectator.applause = 0;
          }
        }
        continue;
      }
      if (spectator.state === "up" || spectator.state === "down") continue;
      spectator.timer -= dt;
      if (spectator.timer > 0) continue;
      // The applause owed after a cheer: standing for those who stood up, from the seat for the others.
      const applause = spectator.applause;
      spectator.applause = 0;
      if (applause > 0 && spectator.clap) {
        // Standing for those who stood up (they stay "risen", and sit down after), from the seat for the others.
        if (spectator.state === "risen") {
          spectator.timer = applause;
          this.play(spectator, [spectator.risenStill, spectator.clap], true);
        } else this.applaud(spectator, applause);
      } else if (spectator.state === "risen") {
        spectator.state = "down";
        this.play(spectator, [SIT_DOWN], false, () => this.watch(spectator));
      } else if (spectator.state === "watch" && Math.random() < 0.3) {
        if (Math.random() < 0.5) this.cheerInPlace(spectator, 2 + Math.random() * 1.5);
        else this.applaud(spectator, 2 + Math.random() * 1.5);
      }
      else this.watch(spectator);
    }
  }

  // Gives a spectator its turn to be animated: one frame out of a few, at a speed that makes up for the frames left
  // out. The others keep their pose (animation paused, skeleton left as it is).
  private pace(spectator: Spectator, index: number) {
    const step = spectator.state === "watch" ? WATCH_STEP : REACT_STEP;
    const period = Math.max(1, Math.min(8, Math.round(step / this.frameTime)));
    const live = (this.frame + index) % period === 0;
    if (period !== spectator.period) {
      spectator.period = period;
      for (const group of spectator.playing) {
        group.speedRatio = period;
      }
    }
    if (live === spectator.live) return;
    spectator.live = live;
    for (const group of spectator.playing) {
      if (!group.isStarted) continue;
      if (live) group.play();
      else group.pause();
    }
  }

  dispose() {
    this.disposed = true;
    for (const spectator of this.crowd) {
      for (const group of spectator.playing) group.stop();
      for (const group of [spectator.upper, spectator.lower, spectator.clap, spectator.still, spectator.risenStill]) group?.dispose();
      spectator.instance.dispose();
      spectator.node.dispose();
    }
    this.crowd = [];
  }
}
