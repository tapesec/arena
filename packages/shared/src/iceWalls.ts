// The Arcanist's Ice Wall (2026-12-20; placed across the aim since 2026-12-28): a straight wall of ice raised for a few
// seconds where the caster aims, a few meters away, always across the line from the caster to it. Nobody
// walks or charges through it (the server and one's own predicted character use the same calculation); leaps, throws
// and teleports go over it, and whoever ends one inside it is pushed out. It does not block the line of sight.
import { GOLEM } from "./combat";
import { PLAYER_RADIUS } from "./constants";
import { forwardOf, normalizeAngle, type Position } from "./movement";
import { umbrellaReach } from "./umbrellas";

// A wall on the ground: from (x1, z1) to (x2, z2), along its middle line, half meters thick on each side.
export interface WallLine {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  half: number;
}

// What a player aims an ability at: a direction (radians, like facing) and, when it was given, a point on the ground.
export interface GroundAim {
  angle: number;
  at: Position | null;
  // Aimed in two steps (a pillar): the way it falls, once set down there (radians).
  fall?: number;
}

// No map reaches this far (m): a point beyond makes no sense.
const FARTHEST = 10_000;

// The aim of a "cast" message (untrusted), null when there is none that makes sense.
export function readAim(message: unknown): GroundAim | null {
  const { aim, at, fall } = (message ?? {}) as { aim?: unknown; at?: { x?: unknown; z?: unknown } | null; fall?: unknown };
  if (typeof aim !== "number" || !Number.isFinite(aim)) return null;
  const x = at?.x;
  const z = at?.z;
  const point = typeof x === "number" && typeof z === "number" && Math.abs(x) < FARTHEST && Math.abs(z) < FARTHEST ? { x, z } : null;
  return { angle: normalizeAngle(aim), at: point, ...(typeof fall === "number" && Number.isFinite(fall) ? { fall: normalizeAngle(fall) } : {}) };
}

// How far a wall may be raised from the caster, and how far without a distance drawn (meters, to its middle line).
export interface WallReach {
  min: number;
  max: number;
  usual: number;
}

// The middle of a wall aimed from "from": the point aimed at, brought back within its reach (slack: meters allowed
// beyond, for a caster the server sees a little behind where its player does); without a point, the usual distance.
export function wallCenter(from: Position, aim: GroundAim, reach: WallReach, slack = 0): Position {
  const f = forwardOf(aim.angle);
  if (!aim.at) return { x: from.x + f.x * reach.usual, z: from.z + f.z * reach.usual };
  const dx = aim.at.x - from.x;
  const dz = aim.at.z - from.z;
  const d = Math.hypot(dx, dz);
  // (On the caster itself, no direction: the one aimed.)
  const [ux, uz] = d > 1e-6 ? [dx / d, dz / d] : [f.x, f.z];
  const kept = Math.min(reach.max + slack, Math.max(reach.min, d));
  return { x: from.x + ux * kept, z: from.z + uz * kept };
}

// The middle of a wall as it rises: where it was aimed, unless the caster has run past it since (or up to it), then
// pushed along the aim to stand at least "least" meters ahead: it never rises on the caster nor behind it.
export function keepAhead(caster: Position, center: Position, angle: number, least: number): Position {
  const f = forwardOf(angle);
  const short = least - ((center.x - caster.x) * f.x + (center.z - caster.z) * f.z);
  return short > 0 ? { x: center.x + f.x * short, z: center.z + f.z * short } : center;
}

// The wall whose middle is at "center", across the direction "angle" (radians, like facing).
export function iceWallLine(center: Position, angle: number, wall: { length: number; thickness: number }): WallLine {
  const f = forwardOf(angle);
  const half = wall.length / 2;
  return {
    x1: center.x - f.z * half,
    z1: center.z + f.x * half,
    x2: center.x + f.z * half,
    z2: center.z - f.x * half,
    half: wall.thickness / 2,
  };
}

// The Guardian's rift starts this far ahead of its feet (m): never under them.
const RIFT_START = 1;

// The crack opened from "from" towards "angle". clear: a point can be reached in a straight line (it stops at the first
// wall or pillar).
export function riftLine(from: Position, angle: number, rift: { length: number; thickness: number }, clear: (at: Position) => boolean): WallLine {
  const f = forwardOf(angle);
  const at = (d: number) => ({ x: from.x + f.x * d, z: from.z + f.z * d });
  // (Against a wall: from closer, so that it does not open behind it.)
  let start = 0;
  while (start < RIFT_START && clear(at(start + 0.25))) start += 0.25;
  let end = start;
  while (end < start + rift.length && clear(at(end + 0.5))) end += 0.5;
  const [a, b] = [at(start), at(Math.max(start + 0.5, end))];
  return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, half: rift.thickness / 2 };
}

// A point in the frame of a wall: along it (0 at its start, length at its end) and across it (signed).
interface Local {
  along: number;
  across: number;
  length: number;
  ux: number;
  uz: number;
}

// Tolerance on the edges (m): rounding must not make a disc held against a wall count as inside it.
const EDGE = 1e-3;

function local(pos: Position, wall: WallLine): Local {
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const length = Math.hypot(dx, dz) || 1;
  const ux = dx / length;
  const uz = dz / length;
  const px = pos.x - wall.x1;
  const pz = pos.z - wall.z1;
  return { along: px * ux + pz * uz, across: px * -uz + pz * ux, length, ux, uz };
}

function toWorld(wall: WallLine, frame: Local, along: number, across: number): Position {
  return { x: wall.x1 + frame.ux * along - frame.uz * across, z: wall.z1 + frame.uz * along + frame.ux * across };
}

// A disc of this radius at this point overlaps the wall (a box with flat ends).
export function touchesWall(pos: Position, wall: WallLine, radius: number): boolean {
  const p = local(pos, wall);
  return p.along > -radius && p.along < p.length + radius && Math.abs(p.across) < wall.half + radius;
}

// A step from "from" to "to" of a disc of this radius: stopped against the walls on the side it comes from, sliding
// along them (only the part of the step that goes into a wall is taken away).
export function holdBehindWalls(from: Position, to: Position, walls: Iterable<WallLine>, radius: number): Position {
  let next = to;
  for (const wall of walls) {
    const a = local(from, wall);
    const b = local(next, wall);
    const reach = wall.half + radius;
    const side = a.across >= 0 ? 1 : -1;
    if (b.along <= -radius || b.along >= b.length + radius) continue;
    // How far it stood off the wall's sides and off its ends (below 0: within them). The widest gap says which face it
    // comes from: held exactly against an end, rounding must not make it a disc that stands beside the wall (it was
    // then thrown to the side, back to the end the next step, and trembled there).
    const besides = Math.abs(a.across) - reach;
    const beyond = Math.max(-radius - a.along, a.along - a.length - radius);
    if (besides < -EDGE && beyond < -EDGE) {
      // Already in it (it rose under the disc): let out on the side it stood, never through.
      if (Math.abs(b.across) < reach) next = pushOut(next, wall, radius, side);
    } else if (besides >= beyond) {
      // Came from beside it: kept on that side (also when the step would jump over the middle line in one go).
      if (b.across * side < reach) next = toWorld(wall, b, b.along, side * reach);
    } else if (Math.abs(b.across) < reach) {
      // Came from beyond one of its ends: kept off that end.
      next = toWorld(wall, b, a.along <= a.length / 2 ? -radius : b.length + radius, b.across);
    }
  }
  return next;
}

// Every way out of the walls it stands in (their two sides, their two ends), the nearest first.
export function waysOut(pos: Position, walls: Iterable<WallLine>, radius: number): Position[] {
  const ways: Position[] = [];
  for (const wall of walls) {
    if (!touchesWall(pos, wall, radius)) continue;
    const p = local(pos, wall);
    const reach = wall.half + radius + EDGE;
    for (const side of [-1, 1]) ways.push(toWorld(wall, p, p.along, side * reach));
    ways.push(toWorld(wall, p, -radius - EDGE, p.across), toWorld(wall, p, p.length + radius + EDGE, p.across));
  }
  const far = (way: Position) => Math.hypot(way.x - pos.x, way.z - pos.z);
  return ways.sort((a, b) => far(a) - far(b));
}

// Out of every wall, by the nearest way out (a leap, a throw or a teleport that ends inside one; a wall raised on
// someone).
export function pushOutOfWalls(pos: Position, walls: Iterable<WallLine>, radius: number): Position {
  let next = pos;
  for (const wall of walls) if (touchesWall(next, wall, radius)) next = pushOut(next, wall, radius);
  return next;
}

// A disc of this radius going straight from "from" to "to" would run into the wall.
export function wallBlocks(from: Position, to: Position, wall: WallLine, radius: number): boolean {
  const a = local(from, wall);
  const b = local(to, wall);
  // The part of the way within the ends, then within the sides (against an edge: not in the way).
  let enter = 0;
  let leave = 1;
  for (const [p, q, low, high] of [
    [a.along, b.along, -radius + EDGE, a.length + radius - EDGE],
    [a.across, b.across, -wall.half - radius + EDGE, wall.half + radius - EDGE],
  ]) {
    if (Math.abs(q - p) < 1e-9) {
      if (p <= low || p >= high) return false;
      continue;
    }
    const [t1, t2] = [(low - p) / (q - p), (high - p) / (q - p)];
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
  }
  return enter < leave;
}

// side: the side to leave by when it goes out sideways (else the one it is nearest).
function pushOut(pos: Position, wall: WallLine, radius: number, side?: number): Position {
  const p = local(pos, wall);
  const reach = wall.half + radius;
  const out = side ?? (p.across >= 0 ? 1 : -1);
  const sideways = reach - p.across * out;
  const back = p.along + radius;
  const ahead = p.length + radius - p.along;
  if (sideways <= back && sideways <= ahead) return toWorld(wall, p, p.along, out * reach);
  return toWorld(wall, p, back < ahead ? -radius : p.length + radius, p.across);
}

// --- What the Builder and the Necromancer put in the way (2026-12-30) ---

// ice: the Arcanist's wall. rift: the Guardian's. pillar: the Builder's, standing; fallen: the same, lying. shadow: where a
// pillar is about to fall, nothing in the way yet. net: the Necromancer's, on the move, in the way of the other camp only.
export type WallKind = "ice" | "rift" | "pillar" | "fallen" | "shadow" | "net";

// Nobody of this team walks through it.
export function wallHolds(wall: { kind: string; team: number }, team: number): boolean {
  return wall.kind !== "shadow" && (wall.kind !== "net" || wall.team !== team);
}

// A fallen pillar: from where it stood, over length meters towards "angle", or as far as the first wall.
// clear: a point can be reached in a straight line.
export function fallenLine(from: Position, angle: number, pillar: { width: number; length: number }, clear: (at: Position) => boolean): WallLine {
  const f = forwardOf(angle);
  const at = (d: number) => ({ x: from.x + f.x * d, z: from.z + f.z * d });
  let end = pillar.width / 2;
  while (end < pillar.length && clear(at(end + 0.5))) end += 0.5;
  const tip = at(end);
  return { x1: from.x, z1: from.z, x2: tip.x, z2: tip.z, half: pillar.width / 2 };
}

// How thick a net counts (m), on each side of the line between its skeletons.
export const NET_HALF = 0.25;

// The net as it is stretched, its middle there, across the way it walks. clear: a point can be reached in a straight line
// from the middle: near a wall, the skeletons stand closer to each other.
export function netLine(center: Position, angle: number, width: number, clear: (at: Position) => boolean): WallLine {
  const f = forwardOf(angle);
  const side = (way: number) => {
    let d = 0;
    while (d < width / 2 && clear({ x: center.x - f.z * way * (d + 0.5), z: center.z + f.x * way * (d + 0.5) })) d += 0.5;
    return { x: center.x - f.z * way * d, z: center.z + f.x * way * d };
  };
  const [a, b] = [side(1), side(-1)];
  return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, half: NET_HALF };
}

// Half a skeleton (m): what the net needs on its way.
export const NET_FOOT = 0.3;
// Narrower than this (m), there is no net: the skeletons would walk on each other's feet.
export const NET_LEAST = 2;
// How far from its end someone goes round it (m).
const NET_ROUND = 0.3;
// It is stretched only where it can walk this far (m).
const NET_FIRST_STEPS = 1;

// Whether half a skeleton can go straight from one point to the other.
export type NetWay = (from: Position, to: Position) => boolean;

const widthOf = (line: WallLine) => Math.hypot(line.x2 - line.x1, line.z2 - line.z1);

// The widest part of a net that can walk on by "step" meters, as it stands before it does; null: too little of it.
// least: how wide it has to stay (m).
export function netPart(net: WallLine, angle: number, step: number, least: number, clear: NetWay): WallLine | null {
  const f = forwardOf(angle);
  const width = widthOf(net);
  const count = Math.max(1, Math.ceil(width / 0.5));
  const spot = (i: number) => ({ x: net.x1 + ((net.x2 - net.x1) * i) / count, z: net.z1 + ((net.z2 - net.z1) * i) / count });
  // The longest row of points that can go on.
  let [first, last, start] = [0, -1, 0];
  for (let i = 0; i <= count; i++) {
    const from = spot(i);
    if (!clear(from, { x: from.x + f.x * step, z: from.z + f.z * step })) start = i + 1;
    else if (i - start > last - first) [first, last] = [start, i];
  }
  if (last <= first || ((last - first) * width) / count < least - 1e-6) return null;
  const [a, b] = [spot(first), spot(last)];
  return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, half: net.half };
}

export interface NetPlace {
  line: WallLine;
  // How far from her its middle is (m).
  ahead: number;
  // Under this width (m), it falls.
  least: number;
  // It has room to stand, and to take its first steps: else it is not cast at all.
  walks: boolean;
}

// How far a net goes up without a distance drawn (m): its usual one, but right in front of her when it would rise behind an
// enemy (at the usual distance, it would miss whoever is up against her). enemies: those it could take.
export function netTapped(from: Position, angle: number, net: { reach: WallReach; width: number }, enemies: Iterable<Position>): number {
  const f = forwardOf(angle);
  for (const { x, z } of enemies) {
    const [ahead, aside] = [(x - from.x) * f.x + (z - from.z) * f.z, (x - from.x) * f.z - (z - from.z) * f.x];
    if (ahead >= 0 && ahead < net.reach.usual && Math.abs(aside) < net.width / 2 + PLAYER_RADIUS) return net.reach.min;
  }
  return net.reach.usual;
}

// The way out of a net that comes at someone (a unit vector), or null: it does not come at them, or is not near enough
// yet. Along it to its nearest end that can be reached (else the other), then past it. near: how far ahead of it one minds it
// (m). rounding: already on the way round it (else, beside it, one is left alone). clear: whether one can go straight that
// far that way.
export function outOfNet(pos: Position, net: WallLine, angle: number, near: number, rounding: boolean, clear: (way: Position, length: number) => boolean, radius = PLAYER_RADIUS): Position | null {
  const f = forwardOf(angle);
  const middle = { x: (net.x1 + net.x2) / 2, z: (net.z1 + net.z2) / 2 };
  const ahead = (pos.x - middle.x) * f.x + (pos.z - middle.z) * f.z;
  if (ahead > near || ahead < -net.half - radius) return null;
  const side = { x: f.z, z: -f.x };
  const aside = (pos.x - middle.x) * side.x + (pos.z - middle.z) * side.z;
  const edge = widthOf(net) / 2 + radius + NET_ROUND;
  // Clear of its end, but beside it still: past it before going back in.
  const back = { x: -f.x, z: -f.z };
  if (Math.abs(aside) >= edge) return rounding && Math.abs(aside) < edge + 1 && clear(back, 1) ? back : null;
  // (Beside its very end, it does not touch.)
  if (!rounding && Math.abs(aside) >= widthOf(net) / 2 + radius) return null;
  const nearest = aside >= 0 ? 1 : -1;
  for (const way of [nearest, -nearest]) {
    const to = { x: side.x * way, z: side.z * way };
    if (clear(to, edge - aside * way)) return to;
  }
  return null;
}

// Where a net aimed from there is stretched: never on the other side of what is in the way. The server and the preview of
// who aims use the same calculation. aim: its point already brought back within reach, if it has one.
export function netPlace(from: Position, aim: GroundAim, net: { reach: WallReach; width: number }, clear: NetWay): NetPlace {
  const { angle } = aim;
  const f = forwardOf(angle);
  const wanted = keepAhead(from, aim.at ?? wallCenter(from, aim, net.reach), angle, net.reach.min);
  const ahead = umbrellaReach(from, angle, Math.hypot(wanted.x - from.x, wanted.z - from.z), (at) => clear(from, at));
  const middle = { x: from.x + f.x * ahead, z: from.z + f.z * ahead };
  const line = netLine(middle, angle, net.width, (at) => clear(middle, at));
  const least = Math.max(NET_LEAST, widthOf(line) / 2);
  return { line, ahead, least, walks: !!netPart(line, angle, NET_FIRST_STEPS, least, clear) };
}

// Where a net that has just walked towards "angle" pushes someone it touches: right ahead of it. Null: not touched, or
// already behind it. step: what the net has just walked (m).
export function pushedByNet(pos: Position, net: WallLine, angle: number, step: number, radius = PLAYER_RADIUS): Position | null {
  if (!touchesWall(pos, net, radius)) return null;
  const f = forwardOf(angle);
  const ahead = (pos.x - net.x1) * f.x + (pos.z - net.z1) * f.z;
  if (ahead < -step - EDGE) return null;
  const push = net.half + radius - ahead;
  return push > 0 ? { x: pos.x + f.x * push, z: pos.z + f.z * push } : null;
}

// What stands in the way of a walker, round: a golem, or a mirror with its own radius.
export interface Body extends Position {
  radius?: number;
}
const reachOf = (body: Body) => (body.radius ?? GOLEM.radius) + PLAYER_RADIUS;

// A long step (a Charge covers 2 m at once) stopped at the first golem it meets, instead of jumping over it.
export function stopAtBodies(from: Position, to: Position, bodies: Iterable<Body>): Position {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return to;
  const [ux, uz] = [dx / length, dz / length];
  let run = length;
  for (const body of bodies) {
    const [bx, bz] = [body.x - from.x, body.z - from.z];
    const ahead = bx * ux + bz * uz;
    const across = Math.abs(bx * -uz + bz * ux);
    const reach = reachOf(body);
    // (Behind, or passed by.)
    if (ahead <= 0 || across >= reach) continue;
    run = Math.min(run, Math.max(0, ahead - Math.sqrt(reach * reach - across * across)));
  }
  return run === length ? to : { x: from.x + ux * run, z: from.z + uz * run };
}

// A step kept off the enemy golems: it never comes closer to one than their two radii, and slides round it. Whoever is
// already closer is not pushed: it may only walk away.
export function holdOffBodies(from: Position, to: Position, bodies: Iterable<Body>): Position {
  let next = to;
  for (const body of bodies) {
    const before = Math.hypot(from.x - body.x, from.z - body.z);
    const reach = Math.min(reachOf(body), before);
    const dx = next.x - body.x;
    const dz = next.z - body.z;
    const after = Math.hypot(dx, dz);
    if (after >= reach) continue;
    // (Right through its middle: held where it was.)
    next = after > 1e-6 ? { x: body.x + (dx / after) * reach, z: body.z + (dz / after) * reach } : from;
  }
  return next;
}
