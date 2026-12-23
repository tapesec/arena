// Names over the heads in a melee (decided on 2026-12-23): they no longer write over one another. The first of the list
// keeps its place (the target, then one's own), the others rise just above those they would cover.

export interface NameBox {
  // Middle of the name on the screen (px) and half its width.
  x: number;
  y: number;
  half: number;
  // What it takes above and below that middle: its chevron, its health bar.
  above: number;
  below: number;
  // Already raised: it only comes back down with some room to spare, or it would bob at the limit.
  raised?: boolean;
}

// Between two names (px), and how far one may rise: past that it would no longer be read as its character's.
const GAP = 2;
export const MAX_LIFT = 76;
// The room to spare (px).
const SPARE = 8;

// How far each box rises (px, 0: in its place), in the order given; a name that finds no room keeps its place.
export function nameLifts(boxes: readonly NameBox[], out: number[] = []): number[] {
  out.length = 0;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    let lift = 0;
    const spare = box.raised ? SPARE : 0;
    // Each pass clears at least one of the boxes placed before.
    for (let pass = 0; pass <= i; pass++) {
      let hit = -1;
      for (let j = 0; j < i; j++) {
        const other = boxes[j];
        const y = other.y - out[j];
        if (Math.abs(box.x - other.x) >= box.half + other.half + spare) continue;
        if (box.y - lift + box.below + GAP <= y - other.above || box.y - lift - box.above >= y + other.below + GAP) continue;
        hit = j;
        break;
      }
      if (hit < 0) break;
      lift = box.y + box.below + GAP - (boxes[hit].y - out[hit] - boxes[hit].above);
    }
    out.push(lift > MAX_LIFT + spare ? 0 : lift);
  }
  return out;
}
