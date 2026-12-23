import { readItem, writeItem } from "../storage";

// Light shake of the picture on the big hits (2026-12-23, on trial), dealt or received by the local player. Short, and
// weaker for one's own hits: felt more than seen, the fight must stay readable. It can be turned off (next to the sound).

// From this amount a hit counts as big, and from this one the shake is at its strongest.
export const BIG_HIT = 200;
const FULL_HIT = 450;
// One's own hits: only the critical ones and those from this amount, or every ordinary spell (250) would shake.
const BIG_HIT_DEALT = 300;
// Greatest move of the picture (share of the height of the view), for a hit received; share of it for a hit dealt.
const RECEIVED = 0.012;
// (Below 0.6: the weakest hit received stays stronger than any dealt, see CameraShake.hit.)
const DEALT_SHARE = 0.55;
const DURATION = 0.35;
// Slow enough to be drawn at 30 images per second (Hz).
const FREQUENCY = 8;
// Not more than one shake per GAP seconds: a burst of hits must not make the picture tremble without end.
const GAP = 0.45;

const STORAGE_KEY = "arena.shake";
// The player's choice; without one, the system's wish for less motion is followed.
let enabled: boolean | null = null;
export function shakeEnabled(): boolean {
  if (enabled === null) {
    const saved = readItem(STORAGE_KEY);
    enabled = saved !== null ? saved === "1" : !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  }
  return enabled;
}

export function setShakeEnabled(on: boolean) {
  enabled = on;
  writeItem(STORAGE_KEY, on ? "1" : "0");
}

// How far the picture moves (share of the height of the view) for a hit; 0: not a big one.
export function shakeOf(amount: number, received: boolean, crit = false): number {
  if (amount < (received || crit ? BIG_HIT : BIG_HIT_DEALT)) return 0;
  const force = 0.6 + 0.4 * Math.min(1, (amount - BIG_HIT) / (FULL_HIT - BIG_HIT));
  return RECEIVED * force * (received ? 1 : DEALT_SHARE);
}

export class CameraShake {
  // Offset of the picture now (share of the height of the view).
  readonly offset = { x: 0, y: 0 };
  private size = 0;
  private angle = 0;
  private time = Infinity;

  // angle: the line along which the picture moves (radians).
  hit(size: number, angle: number) {
    // A stronger hit takes over at once: a blow received is not lost behind one's own.
    if (size <= 0 || (this.time < GAP && size <= this.size)) return;
    this.size = size;
    this.angle = angle;
    this.time = 0;
  }

  update(dt: number) {
    this.time += dt;
    const left = Math.max(0, 1 - this.time / DURATION);
    // Starts from rest (no jump), dies down smoothly.
    const move = this.size * left * left * Math.sin(this.time * FREQUENCY * Math.PI * 2);
    this.offset.x = left ? Math.cos(this.angle) * move : 0;
    this.offset.y = left ? Math.sin(this.angle) * move : 0;
  }
}
