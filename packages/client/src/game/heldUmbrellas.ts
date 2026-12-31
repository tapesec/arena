import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { Side } from "./heldItems";
import { aimOf, FistAim, playingClip, type Aim, type FollowsClips } from "./pairedBlades";
import { Umbrella } from "./umbrella";
import { UMBRELLA } from "./umbrellaShape";

// The pair of umbrellas of the Dawn Blade (decided on 2026-12-24), in its hands: closed, two swords; some of its
// gestures open one or both, and may whirl them. The gestures are found by the clip that plays, whatever starts it.

// By full model (key of CUSTOM_MODELS): their size (1: as made, see UMBRELLA).
export const UMBRELLA_BEARERS: Record<string, { scale: number }> = {
  Aube_Lame: { scale: 0.85 },
};

// Their name among the items of the character, before « @right » or « @left ».
export const UMBRELLA_KEY = "TwilightRift/Parapluie";

interface Opening {
  sides: readonly Side[];
  // From when to when they are open (shares of the clip).
  from: number;
  to: number;
  // Turns a second about their pole.
  whirl?: number;
  // Where they point then, instead of the above.
  aim?: Aim;
}
export const OPENINGS: Record<string, Opening> = {
  // A blow parried, behind the paper.
  Sword_Block: { sides: ["l"], from: 0, to: 0.8, aim: [0.05, 0.3, 1] },
  // Evasion: open as it comes out of its roll.
  Roll: { sides: ["l", "r"], from: 0.55, to: 0.95, whirl: 1.5, aim: [0.45, 0.4, 0.8] },
  // Gangrene: the last strikes of the combo whirl.
  Sword_Regular_Combo: { sides: ["r"], from: 0.45, to: 0.85, whirl: 2.5 },
  // Sunstroke: both open as they come down.
  Sword_GroundPound: { sides: ["l", "r"], from: 0.45, to: 0.95, whirl: 2.5 },
  // Rage.
  MonsterTransformation: { sides: ["l", "r"], from: 0.3, to: 0.85, whirl: 2 },
};

// Held a certain way for as long as something lasts, whatever the clip: one before her and one at her back (her Parasol), or overhead (her Soar).
export type UmbrellaPose = "shelter" | "soar";
export const POSES: Record<UmbrellaPose, { whirl?: number; aims: Partial<Record<Side, Aim>> }> = {
  // (As the arms of Sword_Block are: the right one ahead, the left one back.)
  shelter: { whirl: 0.5, aims: { l: [0.2, 0.2, -1], r: [0.1, 0.2, 1] } },
  soar: { aims: { r: [0, 1, 0.1] } },
};

// How much faster they turn for a pose, and for how long after it (s).
const POSE_SWIFT = { times: 5, time: 0.4 };

// Whether this hand's umbrella is open, this far into the clip (0 to 1), and how fast it whirls.
export function openingAt(clip: string, share: number, side: Side): { open: boolean; whirl: number } {
  const opening = OPENINGS[clip];
  const open = !!opening && opening.sides.includes(side) && share >= opening.from && share < opening.to;
  return { open, whirl: open ? (opening.whirl ?? 0) : 0 };
}

// Where this hand's umbrella points in this clip (null: as the hand holds it).
function umbrellaAim(clip: string, side: Side): Aim | null {
  const opening = OPENINGS[clip];
  return opening?.aim && opening.sides.includes(side) ? opening.aim : aimOf(clip, side);
}

export interface HeldUmbrellas extends FollowsClips {
  // null: as the clip has them.
  setPose(pose: UmbrellaPose | null): void;
  // Thrown (see umbrellasAway.ts): this hand is empty until it is back.
  setAway(side: Side, away: boolean): void;
  readonly meshes: AbstractMesh[];
}

// holders: the node at the grip of each hand, turned as the hand holds it; body: turned as the character, its face
// towards +z, at rest.
export function mountUmbrellas(scene: Scene, holders: Record<Side, TransformNode>, body: TransformNode): HeldUmbrellas {
  const pair = (["l", "r"] as const).map((side) => {
    const umbrella = new Umbrella(scene, `umbrella-${side}`);
    umbrella.root.parent = holders[side];
    // (For the trail it leaves, see MeleeFx.)
    holders[side].metadata = { ...holders[side].metadata, bladeTip: UMBRELLA.hinge + UMBRELLA.blade };
    return { side, umbrella, fist: new FistAim(holders[side], body), whirl: 0, swift: 0 };
  });
  let clips: ReadonlyMap<string, AnimationGroup>[] = [];
  let alive = true;
  let posed: (typeof POSES)[UmbrellaPose] | null = null;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    const clip = playingClip(clips);
    const share = clip ? ((clip.animatables[0]?.masterFrame ?? clip.from) - clip.from) / (clip.to - clip.from) : 0;
    for (const one of pair) {
      // (Knocked out of the hand, it flies closed, moved by DisarmFx.)
      const held = alive && one.fist.inHand;
      const pose = held && posed?.aims[one.side] ? posed : null;
      const { open, whirl } = pose ? { open: true, whirl: pose.whirl ?? 0 } : openingAt(held ? (clip?.name ?? "") : "", share, one.side);
      // Into a pose and out of it, in a flash: from front to back is half a turn.
      one.swift = pose ? POSE_SWIFT.time : Math.max(0, one.swift - dt);
      if (pose || clip) one.fist.turn(pose?.aims[one.side] ?? umbrellaAim(clip?.name ?? "", one.side), dt, one.swift > 0 ? POSE_SWIFT.times : 1);
      one.umbrella.setOpen(open);
      one.umbrella.update(dt);
      // It slows down as it closes.
      one.whirl += (whirl - one.whirl) * (1 - Math.exp(-8 * dt));
      if (one.whirl > 0.01) one.umbrella.root.rotation.y = (one.umbrella.root.rotation.y + one.whirl * Math.PI * 2 * dt) % (Math.PI * 2);
    }
  });
  return {
    meshes: pair.flatMap(({ umbrella }) => umbrella.meshes),
    follow: (animations, originals) => {
      clips = originals ? [animations, originals] : [animations];
    },
    setPose: (pose) => {
      posed = pose && POSES[pose];
    },
    setAway: (side, away) => pair.find((one) => one.side === side)?.umbrella.root.setEnabled(!away),
    // (Dead: they close.)
    setLit: (lit) => {
      alive = lit;
    },
    dispose: () => {
      observer.remove();
      for (const { umbrella } of pair) umbrella.dispose();
    },
  };
}
