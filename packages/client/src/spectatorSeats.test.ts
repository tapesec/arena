import assert from "node:assert/strict";
import test from "node:test";
import { MAX_WATCHERS, type MapObject } from "@arena/shared";
import arena from "../../shared/src/maps/arene3v3.json";
import atlas from "./game/spectatorAtlas.json";
import { storyPlaces } from "./game/arenaStories";
import { BACKS, PEOPLES, seatCrowd, standSeats, watcherPlaces } from "./spectatorSeats";

const seats = standSeats((arena as unknown as { objects: MapObject[] }).objects);

test("Spectator seats: both sides of the 3v3 arena are seated, all rows", () => {
  assert.ok(seats.length > 100);
  for (const camp of [0, 1]) for (const row of [0, 1, 2, 3]) assert.ok(seats.some((seat) => seat.camp === camp && seat.row === row), `camp ${camp} row ${row}`);
});

test("Spectator seats: every place looks at the sand, from outside it, higher at each row", () => {
  for (const seat of seats) {
    // The sand: two half circles of 18 m joined by straights (centers at z = ±3.75).
    const dz = Math.max(0, Math.abs(seat.z) - 3.75);
    const fromSand = Math.hypot(seat.x, dz);
    assert.ok(fromSand > 18.3 && fromSand < 25, `distance ${fromSand}`);
    // One step along the facing gets closer to the middle.
    const x = seat.x + Math.sin(seat.facing);
    const z = seat.z + Math.cos(seat.facing);
    assert.ok(Math.hypot(x, Math.max(0, Math.abs(z) - 3.75)) < fromSand);
    assert.equal(seat.seatY > seat.floorY, !seat.standing);
    assert.ok(Math.abs(seat.seatY - (2.4 + seat.row * 0.75)) < 1e-6);
  }
});

test("Spectator seats: nobody on the stairs", () => {
  const stairs = (arena as unknown as { objects: MapObject[] }).objects.filter((o) => o.asset === "arena-kit/Escalier_Gradin");
  assert.equal(stairs.length, 4);
  for (const stair of stairs) for (const seat of seats) assert.ok(Math.hypot(seat.x - stair.x, seat.z - stair.z) > 1.2);
});

test("Spectator seats: nobody hidden behind the gateways of the long sides", () => {
  const gates = (arena as unknown as { objects: MapObject[] }).objects.filter((o) => o.asset.startsWith("arena-kit/Porte_Piste_"));
  assert.equal(gates.length, 4);
  // Behind a gateway (4.5 m tall), only the top row shows.
  for (const gate of gates) for (const seat of seats) if (Math.abs(seat.z - gate.z) < 1.9 && Math.abs(seat.x - gate.x) < 5) assert.ok(seat.seatY > 4.5, `row ${seat.row}`);
});

// With a generator that repeats itself.
function crowdOf(clear: { x: number; z: number }[] = []) {
  let state = 7;
  return seatCrowd((arena as unknown as { objects: MapObject[] }).objects, PEOPLES, () => (state = (state * 1664525 + 1013904223) >>> 0) / 0x100000000, clear);
}

test("Crowd: each camp has its own peoples, seated, one place each", () => {
  const crowd = crowdOf();
  assert.ok(crowd.length > 110 && crowd.length < 200, `${crowd.length}`);
  assert.equal(new Set(crowd.map(({ seat }) => `${seat.x} ${seat.z}`)).size, crowd.length);
  for (const { seat, character } of crowd) {
    assert.ok(!seat.standing);
    assert.ok(PEOPLES[seat.camp].flat().includes(character));
  }
});

test("Crowd: nobody on the places kept clear", () => {
  const spot = crowdOf()[10].seat;
  for (const { seat } of crowdOf([spot])) assert.ok(Math.hypot(seat.x - spot.x, seat.z - spot.z) >= 0.9);
});

test("Crowd: nobody twice in the stand shown by a match, nor side by side elsewhere", () => {
  const crowd = crowdOf(storyPlaces());
  const shown = crowd.filter(({ seat }) => seat.x > 0).map(({ character }) => character);
  assert.ok(shown.length > 60, `${shown.length}`);
  assert.equal(new Set(shown).size, shown.length);
  for (const { seat, character } of crowd) assert.ok(seat.x > 0 || BACKS.has(character), character);
  for (const one of crowd) for (const other of crowd) {
    if (one !== other && one.character === other.character) assert.ok(Math.hypot(one.seat.x - other.seat.x, one.seat.z - other.seat.z) > 12, one.character);
  }
});

test("Crowd: every painted character has its three poses, and two more from behind for the near stand, inside the picture", () => {
  assert.deepEqual(PEOPLES.flat(2).sort(), Object.keys(atlas).sort());
  for (const [name, poses] of Object.entries(atlas)) {
    assert.equal(poses.length, BACKS.has(name) ? 5 : 3, name);
    // Calm on its seat, and at least one attitude standing up.
    assert.deepEqual([poses[0].up, poses[2].up], [0, 1], name);
    for (const { u, v, du, dv, width, height, foot } of poses) {
      assert.ok(u >= 0 && v >= 0 && u + du <= 1 && v + dv <= 1, name);
      assert.ok(width > 0 && height > 0 && foot > 0 && foot < 1, name);
    }
  }
});

test("Those who watch: a seat for each, in view from the arena, apart from one another", () => {
  // (The crowd of Spectators, with its own draw.)
  let state = 7;
  const rand = () => (state = (state * 1664525 + 1013904223) >>> 0) / 0x100000000;
  const crowd = seatCrowd((arena as unknown as { objects: MapObject[] }).objects, PEOPLES, rand, storyPlaces()).map(({ seat }) => seat);
  const places = watcherPlaces(crowd);
  assert.equal(places.length, MAX_WATCHERS);
  assert.equal(new Set(places).size, MAX_WATCHERS);
  for (const i of places) assert.ok(crowd[i].x > 0);
  for (const a of places) for (const b of places) if (a !== b) assert.ok(Math.hypot(crowd[a].x - crowd[b].x, crowd[a].z - crowd[b].z) > 1);
});
