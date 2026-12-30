import assert from "node:assert/strict";
import { test } from "node:test";
import { useHudStore } from "./store";

test("an ability with a charge left still shows the global cooldown, and counts its charges", () => {
  const { startCooldown, setCharges } = useHudStore.getState();
  startCooldown("standingMirror", 0.75, false, true);
  // Its own message comes after: nothing to wait for, one charge left, the other in 7 s.
  startCooldown("standingMirror", 0);
  setCharges("standingMirror", { left: 1, next: 7 });
  const { cooldownEnds, cooldownShared, chargesReady } = useHudStore.getState();
  assert.ok(cooldownEnds.standingMirror > performance.now() + 500);
  assert.equal(cooldownShared.standingMirror, true);
  // (There to use since the moment it was, a cooldown before the last comes back.)
  assert.ok(Math.abs(chargesReady.standingMirror - performance.now()) < 100);
});
