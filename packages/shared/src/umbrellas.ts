// The Dawn Blade's umbrellas away from her hands (2026-12-30): the one she throws, that comes back, and the one she
// plants, that stops the projectiles coming from outside. The server and what the clients draw use the same calculation.
import { forwardOf, type Position } from "./movement";

// Sent to everyone as a Thrown Parasol leaves her hand: where from, which way (radians, like facing) and how far it
// goes before it turns back.
export interface UmbrellaThrown {
  casterId: string;
  x: number;
  z: number;
  angle: number;
  reach: number;
}

// How far it goes: to the first wall or pillar on its way. clear: a point can be reached in a straight line.
export function umbrellaReach(from: Position, angle: number, length: number, clear: (at: Position) => boolean): number {
  const f = forwardOf(angle);
  let reach = 0;
  while (reach < length) {
    const next = Math.min(length, reach + 0.25);
    if (!clear({ x: from.x + f.x * next, z: from.z + f.z * next })) break;
    reach = next;
  }
  return reach;
}

export interface UmbrellaFlight extends Position {
  angle: number;
  // Meters still to go before it turns back.
  left: number;
  back: boolean;
}

// The next stretch of its flight, step meters long: straight ahead, or towards her once it has turned back. It stops as
// it turns (what is left of the step is dropped: each way has its own blows). True once it is back in her hand.
export function flyUmbrella(flight: UmbrellaFlight, step: number, hand: Position): boolean {
  if (!flight.back) {
    const f = forwardOf(flight.angle);
    const run = Math.min(step, flight.left);
    flight.x += f.x * run;
    flight.z += f.z * run;
    flight.left -= run;
    if (flight.left <= 1e-6) flight.back = true;
    return false;
  }
  const dx = hand.x - flight.x;
  const dz = hand.z - flight.z;
  const gap = Math.hypot(dx, dz);
  if (gap <= step) {
    flight.x = hand.x;
    flight.z = hand.z;
    return true;
  }
  flight.x += (dx / gap) * step;
  flight.z += (dz / gap) * step;
  return false;
}

// How far a point is from the stretch between two others (m).
export function distanceToStretch(at: Position, from: Position, to: Position): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length2 = dx * dx + dz * dz;
  const share = length2 > 1e-9 ? Math.min(1, Math.max(0, ((at.x - from.x) * dx + (at.z - from.z) * dz) / length2)) : 0;
  return Math.hypot(at.x - from.x - dx * share, at.z - from.z - dz * share);
}

// A zone sheltered by a planted umbrella.
export interface ShelterZone extends Position {
  radius: number;
}

// Where, on the way from "from" to "to" (share, 0 to 1), a projectile runs into the zone from outside; null when it does
// not, or when it starts inside.
export function shelterEntry(from: Position, to: Position, zone: ShelterZone): number | null {
  const fx = from.x - zone.x;
  const fz = from.z - zone.z;
  const c = fx * fx + fz * fz - zone.radius * zone.radius;
  if (c <= 0) return null;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const a = dx * dx + dz * dz;
  const b = fx * dx + fz * dz;
  const root = b * b - a * c;
  if (a < 1e-9 || b >= 0 || root < 0) return null;
  const share = (-b - Math.sqrt(root)) / a;
  return share <= 1 ? share : null;
}
