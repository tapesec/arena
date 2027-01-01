import assert from "node:assert/strict";
import { test } from "node:test";
import { getAbility } from "@arena/shared";
import { SLOW_WHIRL, chargeAt, readSweep, slowWhirl, sweepPose } from "./slingThrow";

test("while she casts, the sling turns slowly above her, and is behind her as the cast ends", () => {
  const sweep = slowWhirl();
  const pose = sweepPose();
  let [turned, last] = [0, 0];
  for (let t = SLOW_WHIRL.raised + 0.1; t < 5; t += 0.01) {
    const { sling, upper, fore } = readSweep(sweep, t, pose);
    assert.ok(upper.y > 0.6 && fore.y > 0.8 && Math.abs(sling.y) < 0.3, `${t}`);
    const angle = Math.atan2(sling.x, sling.z);
    if (t > SLOW_WHIRL.raised + 0.105) {
      const step = Math.atan2(Math.sin(angle - last), Math.cos(angle - last));
      assert.ok(step > 0 && step < 0.15, `${t}`);
      turned += step;
    }
    last = angle;
  }
  assert.ok(Math.abs(turned / (2 * Math.PI) - 4.65 / SLOW_WHIRL.every) < 0.15);
  assert.ok(readSweep(sweep, getAbility("stunBead")!.castTime, pose).sling.z < -0.9);
});

test("the bead of the Stunning Bead flashes early enough to be answered, once it is clearly lit", () => {
  const { castTime } = getAbility("stunBead")!;
  const flash = castTime - chargeAt(castTime, castTime).since;
  assert.ok(castTime - flash >= 0.5 && flash >= 0.6, `${flash}`);
  assert.ok(chargeAt(castTime, castTime).size > 2 * chargeAt(0, castTime).size);
  assert.ok(chargeAt(castTime, castTime).ribbon < SLOW_WHIRL.every);
});
