import assert from "node:assert/strict";
import { it } from "node:test";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { glancePoint } from "./boltFx";

it("a stone that glances off falls, touches the ground once its fall is over, and hops without a break", () => {
  const speed = new Vector3(3, 3.6, 1);
  const at = new Vector3(0, 1.2, 0);
  const floor = 0.12;
  const lands = (speed.y + Math.sqrt(speed.y ** 2 + 2 * 24 * (at.y - floor))) / 24;
  const y = (t: number) => glancePoint({ at, speed, floor, lands }, t, new Vector3()).y;
  assert.equal(y(0), 1.2);
  assert.ok(Math.abs(y(lands - 1e-4) - floor) < 0.01 && Math.abs(y(lands + 1e-4) - floor) < 0.01);
  for (let t = 0; t < 1.2; t += 0.01) assert.ok(y(t) >= floor - 1e-9);
  assert.ok(y(lands + 0.1) > floor + 0.1);
});
