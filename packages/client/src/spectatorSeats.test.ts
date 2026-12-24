import assert from "node:assert/strict";
import test from "node:test";
import type { MapObject } from "@arena/shared";
import arena from "../../shared/src/maps/arene3v3.json";
import { standSeats } from "./spectatorSeats";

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
