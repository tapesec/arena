import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { GLOW, PULSE, THREAD } from "./soulSprites";
import type { SpriteLayer } from "./spriteLayer";

// The threads of Tolla's second book, in flat green edged with dark: what Consumption draws out of its prey, the two strands
// of the Bale Link. What runs along them swells them, pale, so that it is seen from afar which way it goes.

// A line from 0 to 1, written into `out`.
export type Curve = (t: number, out: Vector3) => Vector3;

const [last, next, over] = [new Vector3(), new Vector3(), new Vector3()];

// shown: how much of it is out yet (0 to 1).
export function thread(layer: SpriteLayer, curve: Curve, pieces: number, width: number, alpha: number, shown = 1) {
  const drawn = pieces * Math.min(1, shown);
  curve(0, last);
  for (let i = 1; i < drawn + 1; i++) {
    curve(Math.min(i, drawn) / pieces, next);
    // (A little into the next one: no notch where it bends.)
    Vector3.LerpToRef(last, next, 1.12, over);
    layer.along(THREAD, last, over, width, alpha, 0, 0);
    last.copyFrom(next);
  }
}

// A swelling of it at `t`, `length` long for a line of `whole` metres, the way the line goes (way: -1, back).
export function pulse(layer: SpriteLayer, curve: Curve, t: number, whole: number, length: number, width: number, alpha: number, way = 1) {
  const half = length / 2 / Math.max(whole, 0.1);
  // (It comes out of one end and goes into the other.)
  const size = Math.min(1, Math.min(t, 1 - t) / half + 0.25);
  curve(Math.max(0, Math.min(1, t - half * way)), last);
  curve(Math.max(0, Math.min(1, t + half * way)), next);
  layer.along(PULSE, last, next, width * size, alpha, 0, 0);
  curve(t, next);
  layer.facing(GLOW, next.x, next.y, next.z, width * 3.2 * size, width * 3.2 * size, 0, 0.55 * alpha, 0, 0);
}
