import assert from "node:assert/strict";
import { test } from "node:test";
import { FLIGHT, STOOPS, ravenPlace } from "./ravenFlight";

const SEED = 1.3;

test("well above its prey between two blows, on it as each one lands", () => {
  for (let blow = 1; blow <= 6; blow++) {
    for (const t of [blow - 1e-6, blow]) {
      const at = ravenPlace(t, SEED);
      assert.ok(Math.abs(at.y - FLIGHT.strikes) < 0.01 && Math.hypot(at.x, at.z) < 0.5, `blow ${blow}`);
    }
    const before = ravenPlace(blow - 1 + STOOPS, SEED);
    assert.ok(before.y > 4 && Math.hypot(before.x, before.z) > 1.9);
  }
});

test("never jumps, and stoops faster than it climbs", () => {
  let [fall, climb] = [0, 0];
  for (let t = FLIGHT.arrives; t < 6; t += 0.005) {
    const [a, b] = [ravenPlace(t, SEED), ravenPlace(t + 0.005, SEED)];
    assert.ok(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < 0.17, `${t}`);
    fall = Math.max(fall, (a.y - b.y) / 0.005);
    climb = Math.max(climb, (b.y - a.y) / 0.005);
  }
  assert.ok(fall > 15 && fall > climb, `${fall} ${climb}`);
});
