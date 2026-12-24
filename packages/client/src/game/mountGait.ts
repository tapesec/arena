// How a four-legged mount moves its legs and body (see mount.ts), worked out from how fast it goes: angles in radians
// about the axis across it (positive: a leg swings back, the body dips its nose), heights in meters of the model.
// Apart from Babylon, so that it can be tested.

export const LEGS = ["front_l", "front_r", "hind_l", "hind_r"] as const;
export type Leg = (typeof LEGS)[number];

export interface LegPose {
  thigh: number;
  shin: number;
  hoof: number;
}
export interface MountPose {
  legs: Record<Leg, LegPose>;
  // The body: raised, and its nose down.
  lift: number;
  pitch: number;
  neck: number;
}

// When each leg lands, in shares of a stride: one after the other at a walk, the hind pair then the front pair at a
// gallop (four hooves gathered under it, then stretched: a small donkey bounding along).
const WALK: Record<Leg, number> = { hind_l: 0, front_l: 0.25, hind_r: 0.5, front_r: 0.75 };
const GALLOP: Record<Leg, number> = { hind_l: 0, hind_r: 0.1, front_l: 0.46, front_r: 0.56 };
// From this speed it no longer only walks, from that one it only gallops (m/s).
const WALKS = 1.8;
const GALLOPS = 3.6;
// Ground covered by a stride (meters), and share of it a hoof stays on the ground.
const STRIDE = { walk: 0.95, gallop: 2.1 };
const GROUNDED = { walk: 0.62, gallop: 0.42 };
const SWING = { walk: 0.42, gallop: 0.85 };
const KNEE = { walk: 0.7, gallop: 1.25 };

const between = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

// How much it gallops (0: walks, 1: gallops) at that speed.
export function gallopShare(speed: number): number {
  return smooth(Math.min(1, Math.max(0, (Math.abs(speed) - WALKS) / (GALLOPS - WALKS))));
}

// Strides a second at that speed (negative: it backs up).
export function strideRate(speed: number): number {
  return speed / between(STRIDE.walk, STRIDE.gallop, gallopShare(speed));
}

// stride: where it is in its stride (0 to 1, any whole number of strides added); moves: 0 standing, 1 on the move;
// gallop: see gallopShare.
export function mountPose(stride: number, moves: number, gallop: number): MountPose {
  const grounded = between(GROUNDED.walk, GROUNDED.gallop, gallop);
  const swing = between(SWING.walk, SWING.gallop, gallop) * moves;
  const knee = between(KNEE.walk, KNEE.gallop, gallop) * moves;
  const legs = {} as Record<Leg, LegPose>;
  for (const leg of LEGS) {
    const landed = between(WALK[leg], GALLOP[leg], gallop);
    const at = (((stride - landed) % 1) + 1) % 1;
    if (at < grounded) {
      // On the ground: it goes back as the body goes ahead.
      legs[leg] = { thigh: swing * (2 * (at / grounded) - 1), shin: 0, hoof: 0 };
    } else {
      const air = (at - grounded) / (1 - grounded);
      const bend = Math.sin(air * Math.PI);
      legs[leg] = { thigh: swing * (1 - 2 * smooth(air)), shin: knee * bend, hoof: knee * 0.4 * bend };
    }
  }
  const turn = stride * Math.PI * 2;
  return {
    legs,
    lift: moves * between(0.012 * Math.cos(turn * 2), 0.055 + 0.055 * Math.sin(turn - 0.6), gallop),
    pitch: moves * between(0.012 * Math.sin(turn * 2), 0.1 * Math.sin(turn + 0.9), gallop),
    neck: moves * between(0.05 * Math.sin(turn * 2), -0.13 * Math.sin(turn + 0.5) + 0.08, gallop),
  };
}
