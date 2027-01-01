// The flight of the Nightrunner's raven over its prey: it circles well above, then each second, as its blow lands, stoops on
// it, strikes and climbs back on the other side. Places are given from the feet of the prey (m).

// high, round: where it circles; strikes: how high it hits; arrives: time it takes to be over its prey (s).
export const FLIGHT = { high: 4.3, round: 2, strikes: 1.85, off: 0.45, arrives: 0.55 };
// In the second between two blows: back up at, stoops from.
const UP = 0.42;
export const STOOPS = 0.72;
// How far round it is when back up, then when it stoops again (radians).
const ACROSS = Math.PI * 0.85;
const CIRCLES = 1.15;

export interface Place {
  x: number;
  y: number;
  z: number;
}

const over = (angle: number, far: number, y: number): Place => ({ x: Math.sin(angle) * far, y, z: Math.cos(angle) * far });
const between = (a: Place, b: Place, t: number): Place => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
// Where it stoops from before its blow number `blow`, and where it hits.
const stoopAngle = (blow: number, seed: number) => seed + blow * (ACROSS + CIRCLES);
const hitOf = (blow: number, seed: number) => over(stoopAngle(blow, seed), FLIGHT.off, FLIGHT.strikes);

// clock: seconds since it was sent; its blows land on each whole second.
export function ravenPlace(clock: number, seed: number): Place {
  const last = Math.floor(clock);
  const t = clock - last;
  const from = stoopAngle(last + 1, seed);
  if (t >= STOOPS) {
    // Faster and faster, straight at it.
    const fall = (t - STOOPS) / (1 - STOOPS);
    return between(over(from, FLIGHT.round, FLIGHT.high), hitOf(last + 1, seed), fall ** 2);
  }
  const top = from - CIRCLES;
  if (t < UP) return between(hitOf(last, seed), over(top, FLIGHT.round, FLIGHT.high), 1 - (1 - t / UP) ** 2);
  return over(top + (CIRCLES * (t - UP)) / (STOOPS - UP), FLIGHT.round, FLIGHT.high);
}
