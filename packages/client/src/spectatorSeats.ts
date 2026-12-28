// Where the spectators of a sky arena sit: the places of its stands, worked out from the stand pieces of the map
// (arena-kit, see scripts/build-arena-kit.py for their shape). No 3D here: tested by spectatorSeats.test.ts.
import { MAX_WATCHERS, type MapObject } from "@arena/shared";

// Shape of the stands in the kit, at scale 1 (m): inner radius of the seating, depth and height of a row, height of
// the first one, number of rows, angle of a curved piece and length of a straight one.
const SEATS = 12.4;
const TREAD = 0.9;
const RISE = 0.5;
const FIRST_ROW = 1.6;
const ROWS = 4;
const SEGMENT = (15 * Math.PI) / 180;
const STRAIGHT = 2.5;
// Room taken by a spectator along a row, and how far in front of the edge of its row its feet are (m, in the world).
const SEAT_WIDTH = 1.05;
const FEET = 0.05;

const CURVED = "arena-kit/Gradin_Courbe";
const STRAIGHTS = new Set(["arena-kit/Gradin_Droit", "arena-kit/Gradin_Droit_B"]);
const STAIRS = "arena-kit/Escalier_Gradin";
// Gateway in the wall around the sand, and how high it stands in the kit at scale 1 (GATE_HEIGHT): taller than the
// first rows of the stand behind it.
const GATE = "arena-kit/Porte_Piste_";
const GATE_HEIGHT = 3;

export interface Seat {
  // Where the feet are, and the direction faced (towards the sand).
  x: number;
  z: number;
  facing: number;
  // Seated: the top of the row sat on, and the row below, where the feet rest and where one stands up. Standing
  // (the walkway of the first row): both are the floor.
  seatY: number;
  floorY: number;
  standing: boolean;
  // Rows from the sand: 0 is the walkway, 1 the first row of seats.
  row: number;
  // Side of the arena: 0 Dawn (z > 0), 1 Dusk.
  camp: 0 | 1;
}

// Every place of the stands: the walkway of the first row to stand on, the other rows to sit on (feet on the row
// below). The pieces crossed by stairs keep them clear, and so do the rows a gateway hides from the sand.
export function standSeats(objects: Iterable<MapObject>): Seat[] {
  const list = [...objects];
  const stairs = list.filter((o) => o.asset === STAIRS);
  const gates = list.filter((o) => o.asset.startsWith(GATE));
  const seats: Seat[] = [];
  for (const o of list) {
    const curved = o.asset === CURVED;
    if (!curved && !STRAIGHTS.has(o.asset)) continue;
    if (stairs.some((stair) => Math.hypot(stair.x - o.x, stair.z - o.z) < 0.5)) continue;
    const s = o.scale;
    // The piece lies on the inner edge of the seating, in the middle of its length; it looks away from the sand.
    const outX = -Math.sin(o.ry);
    const outZ = -Math.cos(o.ry);
    const alongX = Math.cos(o.ry);
    const alongZ = -Math.sin(o.ry);
    const camp = o.z >= 0 ? 0 : 1;
    // The gateway standing in front of this piece, if any: only the rows above its top are seen.
    const gate = gates.find((g) => Math.hypot(g.x - o.x, g.z - o.z) < 1.5 * s);
    for (let row = 0; row < ROWS; row++) {
      const standing = row === 0;
      const top = o.y + (FIRST_ROW + row * RISE) * s;
      if (gate && top < gate.y + GATE_HEIGHT * gate.scale) continue;
      // Standing in the middle of the walkway; seated on the edge of the row, feet in front of it.
      const depth = standing ? TREAD * s * 0.55 : row * TREAD * s - FEET;
      const push = (x: number, z: number, dirX: number, dirZ: number) =>
        seats.push({ x, z, facing: Math.atan2(-dirX, -dirZ), seatY: top, floorY: standing ? top : top - RISE * s, standing, row, camp });
      if (curved) {
        const radius = SEATS * s + depth;
        const count = Math.max(1, Math.floor((radius * SEGMENT) / SEAT_WIDTH));
        const centerX = o.x - outX * SEATS * s;
        const centerZ = o.z - outZ * SEATS * s;
        for (let i = 0; i < count; i++) {
          const angle = ((i + 0.5) / count - 0.5) * SEGMENT;
          const dirX = outX * Math.cos(angle) + alongX * Math.sin(angle);
          const dirZ = outZ * Math.cos(angle) + alongZ * Math.sin(angle);
          push(centerX + dirX * radius, centerZ + dirZ * radius, dirX, dirZ);
        }
      } else {
        const length = STRAIGHT * s;
        const count = Math.max(1, Math.floor(length / SEAT_WIDTH));
        for (let i = 0; i < count; i++) {
          const along = ((i + 0.5) / count - 0.5) * length;
          push(o.x + outX * depth + alongX * along, o.z + outZ * depth + alongZ * along, outX, outZ);
        }
      }
    }
  }
  return seats;
}

// Characters of each people (scripts/pack-spectators.mjs), by camp: Dawn, then Dusk.
const people = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}${String(i + 1).padStart(2, "0")}`);
export const PEOPLES: string[][][] = [
  [people("Cloud", 9), people("Carat", 9), people("Mended", 9), people("Mirage", 9)],
  [people("Nightrunner", 19), people("Shade", 19)],
];

const some = (name: string, ...numbers: number[]) => people(name, 99).filter((_, i) => numbers.includes(i + 1));
// Those also painted from behind, for the stand on the side of the camera.
export const BACKS = new Set([
  ...some("Cloud", 1, 2, 3, 7, 8, 9),
  ...some("Mended", 4, 5, 6, 7, 8, 9),
  ...some("Mirage", 4, 5, 6),
  ...some("Carat", 4, 5, 6, 7, 8, 9),
  ...some("Nightrunner", 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19),
  ...some("Shade", 6, 7, 8, 11, 12, 13, 14, 15, 16),
]);

export interface Placed {
  seat: Seat;
  character: string;
}

// Length of stand given to a group of one people (m), share of its seats taken, and how close to a seat a thing left in
// the stands keeps it empty (m).
const GROUP = 5;
const TAKEN = 0.62;
const CLEAR = 0.9;
// Two places closer than this can be seen together from the gates of one end (m).
const TOGETHER = 20;
// Where the ends of the stands begin, on each side of the gates (m from the middle).
const ENDS = 15;

// Seats given to those who watch a match, first come first served: in the stand seen from the front (x > 0), near the
// middle, each as far as possible from those already given so that their names do not overlap. Same crowd on every
// screen, so same seats.
// The first rows only: the others are above the screen in most of a fight.
const WATCHED_HALF = 13;
const WATCHED_ROWS = 2;
export function watcherPlaces(seats: Pick<Seat, "x" | "z" | "row">[], count = MAX_WATCHERS): number[] {
  const left = seats.flatMap((seat, i) => (seat.x > 0 && Math.abs(seat.z) <= WATCHED_HALF && seat.row <= WATCHED_ROWS ? [i] : []));
  // (Across the screen a name is wide: along the stand counts, rows help a little.)
  const gap = (a: number, b: number) => Math.hypot(seats[a].z - seats[b].z, (seats[a].row - seats[b].row) * 1.5);
  const places: number[] = [];
  while (places.length < count && left.length) {
    const score = (i: number) => (places.length ? Math.min(...places.map((p) => gap(i, p))) : -Math.abs(seats[i].z) - seats[i].row);
    const best = left.reduce((a, b) => (score(b) > score(a) ? b : a));
    places.push(best);
    left.splice(left.indexOf(best), 1);
  }
  return places;
}

// Who sits where, the walkway left empty: along the stands, one people after the other. The camera of a match only shows
// the stand of x > 0 from the front: nobody is there twice (a camp leaves places empty when it has no one else to seat), and the other
// stand takes those painted from behind (BACKS), copies far apart. clear: places of the stands kept free.
export function seatCrowd(objects: Iterable<MapObject>, peoples: string[][][], rand: () => number, clear: { x: number; z: number }[] = []): Placed[] {
  const placed: Placed[] = [];
  // From one end of a side to the other: along the straight, then around the half circles (18 m, centers at z = 3.75).
  const along = (seat: Seat) => {
    const straight = Math.max(-3.75, Math.min(3.75, seat.z));
    return straight + 18 * Math.atan2(seat.z - straight, Math.abs(seat.x));
  };
  const free = standSeats(objects).filter((seat) => !seat.standing && rand() < TAKEN && !clear.some((c) => Math.hypot(c.x - seat.x, c.z - seat.z) < CLEAR));
  const seats = peoples.flatMap((camp, side) => {
    const shown = free.filter((seat) => seat.camp === side && seat.x > 0);
    while (shown.length > camp.flat().length) shown.splice(Math.floor(rand() * shown.length), 1);
    return [...shown, ...free.filter((seat) => seat.camp === side && seat.x <= 0)];
  });
  // From the gates to the middle: the ends of the two stands, seen together as the gates open, have the first choice.
  seats.sort((a, b) => Number(b.x > 0) - Number(a.x > 0) || Math.abs(along(b)) - Math.abs(along(a)) || a.row - b.row);
  for (const seat of seats) {
    const camp = peoples[seat.camp];
    const own = camp[Math.floor(Math.abs(along(seat)) / GROUP + (seat.x > 0 ? 0 : 1)) % camp.length];
    let best = own[0];
    let least = Infinity;
    for (const character of camp.flat()) {
      // Already in view from the gates is the worst, then in the same stand (the nearer, the worse), then from another
      // people than its neighbors.
      let score = rand() + (own.includes(character) ? 0 : 1);
      if (seat.x <= 0 && !BACKS.has(character)) score += 1000;
      // At the ends of the far stand, rather those the near one cannot take.
      if (seat.x > 0 && Math.abs(seat.z) > ENDS && BACKS.has(character)) score += 3;
      for (const other of placed) {
        if (other.character !== character) continue;
        const distance = Math.hypot(other.seat.x - seat.x, other.seat.z - seat.z);
        if (other.seat.x > 0 === seat.x > 0) score += 100 + Math.max(0, 40 - distance);
        if (distance < TOGETHER) score += 300;
      }
      if (score < least) [best, least] = [character, score];
    }
    placed.push({ seat, character: best });
  }
  return placed;
}
