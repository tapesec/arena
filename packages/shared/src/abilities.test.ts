import assert from "node:assert/strict";
import { test } from "node:test";
import { disarmDrop, disarmOf, getAbility, guardConeOf, inGuardCone, knockbackArc, knockbackOf, leapArc, leapOf, pullOf, pullProgress, reachesWeapons, spellRange } from "./abilities";
import { CLASS_LIST, classCatalogue } from "./classes";
import { NEAR_SIGHT_FACTOR } from "./combat";

test("Near sight réduit la portée des sorts, pas celle des techniques", () => {
  const firebolt = getAbility("firebolt")!;
  assert.equal(spellRange(firebolt, false), firebolt.range);
  assert.equal(spellRange(firebolt, true), firebolt.range * NEAR_SIGHT_FACTOR);
  const charge = getAbility("charge")!;
  assert.equal(spellRange(charge, true), charge.range);
});

test("every ability of a class catalogue exists, and no draft is on a bar", () => {
  for (const classDef of CLASS_LIST) {
    for (const id of classDef.abilities) assert.ok(!getAbility(id)?.draft, `${classDef.id}: ${id} is a draft`);
    for (const id of classCatalogue(classDef)) assert.ok(getAbility(id), `${classDef.id}: unknown ability ${id}`);
  }
});

test("a knockback follows a bell-shaped arc: on the ground at both ends, at its height at mid-flight", () => {
  const ram = knockbackOf(getAbility("batteringRam"))!;
  assert.deepEqual(knockbackArc(ram, 0), { travelled: 0, height: 0 });
  assert.deepEqual(knockbackArc(ram, ram.airTime / 2), { travelled: ram.distance / 2, height: ram.height });
  assert.deepEqual(knockbackArc(ram, ram.airTime), { travelled: ram.distance, height: 0 });
  // Landed: it stays there.
  assert.deepEqual(knockbackArc(ram, ram.airTime * 3), { travelled: ram.distance, height: 0 });
  assert.equal(knockbackOf(getAbility("charge")), undefined);
});

test("the Protective Leap lands short of the ally, after a bell-shaped jump", () => {
  const leap = leapOf(getAbility("protectiveLeap"))!;
  assert.deepEqual(leapArc(leap, 20, 0), { travelled: 0, height: 0 });
  assert.deepEqual(leapArc(leap, 20, leap.airTime / 2), { travelled: (20 - leap.landing) / 2, height: leap.height });
  assert.deepEqual(leapArc(leap, 20, leap.airTime), { travelled: 20 - leap.landing, height: 0 });
  // Already next to the ally: a jump on the spot, no step back.
  assert.equal(leapArc(leap, 1, leap.airTime).travelled, 0);
});

test("the guard cone covers every body that is in it, even partly", () => {
  const cone = { angle: 90, length: 5 };
  // Facing 0 looks towards +z.
  const guardian = { x: 0, z: 0, facing: 0 };
  assert.equal(inGuardCone(guardian, cone, { x: 0, z: 3 }), true);
  assert.equal(inGuardCone(guardian, cone, { x: 0, z: -3 }), false);
  // On the 45° edge, then beside it: the center is out, the body (0.5 m) still overlaps the edge, then no longer.
  assert.equal(inGuardCone(guardian, cone, { x: 2, z: 2 }), true);
  assert.equal(inGuardCone(guardian, cone, { x: 2.6, z: 2 }), true);
  assert.equal(inGuardCone(guardian, cone, { x: 3.2, z: 2 }), false);
  // Past the end of the cone: covered while the body still reaches it.
  assert.equal(inGuardCone(guardian, cone, { x: 0, z: 5.4 }), true);
  assert.equal(inGuardCone(guardian, cone, { x: 0, z: 5.6 }), false);
  // Standing on the guardian, or just behind its feet.
  assert.equal(inGuardCone(guardian, cone, { x: 0, z: -0.4 }), true);
  assert.equal(inGuardCone(guardian, cone, { x: 0, z: -0.6 }), false);
  // The cone turns with the guardian: facing +x.
  assert.equal(inGuardCone({ x: 0, z: 0, facing: Math.PI / 2 }, cone, { x: 3, z: 0 }), true);
  assert.equal(inGuardCone({ x: 0, z: 0, facing: Math.PI / 2 }, cone, { x: 0, z: 3 }), false);
});

test("the Chain hauls its target in jerks: a fast pull, a halt, and so on until arrived", () => {
  const pull = pullOf(getAbility("chainPull"))!;
  const tug = pull.duration / pull.tugs;
  assert.equal(pullProgress(pull, 0), 0);
  // Each jerk is over at its half, then the target halts until the next one.
  assert.ok(Math.abs(pullProgress(pull, tug * 0.5) - 1 / pull.tugs) < 1e-9);
  assert.ok(Math.abs(pullProgress(pull, tug * 0.9) - 1 / pull.tugs) < 1e-9);
  assert.ok(pullProgress(pull, tug * 1.2) > 1 / pull.tugs);
  assert.equal(pullProgress(pull, pull.duration), 1);
  assert.equal(pullProgress(pull, pull.duration * 2), 1);
  // Never backwards.
  let last = 0;
  for (let t = 0; t <= pull.duration; t += 0.01) {
    const now = pullProgress(pull, t);
    assert.ok(now >= last - 1e-9);
    last = now;
  }
});

test("the Riposte's disarm drops the weapons behind the target, to be walked onto", () => {
  const disarm = disarmOf(getAbility("riposte"))!;
  // Attacker to the south of the target: the weapons land further north.
  const drop = disarmDrop({ x: 0, z: 0 }, { x: 0, z: 2, facing: Math.PI }, disarm);
  assert.deepEqual(drop, { x: 0, z: 2 + disarm.distance });
  // Both on the same spot: behind the target's back.
  const behind = disarmDrop({ x: 1, z: 1 }, { x: 1, z: 1, facing: 0 }, disarm);
  assert.ok(Math.abs(behind.x - 1) < 1e-9 && Math.abs(behind.z - (1 - disarm.distance)) < 1e-9);
  assert.equal(reachesWeapons({ x: 0, z: 2 }, drop, disarm), false);
  assert.equal(reachesWeapons({ x: 0, z: 2 + disarm.distance - disarm.pickupRadius }, drop, disarm), true);
  assert.equal(reachesWeapons(drop, drop, disarm), true);
});
