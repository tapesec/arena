import assert from "node:assert/strict";
import { test } from "node:test";
import { ARENA_MAP } from "./arenaMap";
import { controlFrame, controlZoneAt, DEFAULT_CONTROL, normalizeControl } from "./controlZones";

test("les zones de contrôle se suivent le long de l'axe entre les départs", () => {
  const frame = controlFrame([
    { x: 0, z: 0, radius: 8, name: "A" },
    { x: 100, z: 0, radius: 8, name: "B" },
  ]);
  assert.ok(frame);
  assert.equal(controlZoneAt(frame, 10, 40), 0);
  assert.equal(controlZoneAt(frame, 32, -40), 0);
  assert.equal(controlZoneAt(frame, 33, 0), 1);
  assert.equal(controlZoneAt(frame, 60, 0), 1);
  assert.equal(controlZoneAt(frame, 61, 0), 2);
  assert.equal(controlZoneAt(frame, 150, 0), 2);
});

test("sans deux départs distincts, tout est au centre", () => {
  assert.equal(controlFrame([]), null);
  assert.equal(controlFrame([{ x: 1, z: 1, radius: 8, name: "A" }, { x: 1, z: 1, radius: 8, name: "B" }]), null);
  assert.equal(controlZoneAt(null, 5, 5), 1);
});

test("chaque stèle de la carte est dans sa zone", () => {
  const control = ARENA_MAP.control ?? DEFAULT_CONTROL;
  const frame = controlFrame(ARENA_MAP.starts, control);
  control.steles.forEach((stele, zone) => assert.equal(controlZoneAt(frame, stele.x, stele.z), zone));
});

test("une donnée de contrôle invalide reprend le découpage par défaut", () => {
  assert.equal(normalizeControl(undefined), DEFAULT_CONTROL);
  const fixed = normalizeControl({ cuts: [0.7, 0.3], steles: [{ x: 1, z: 2 }] });
  assert.deepEqual(fixed.cuts, DEFAULT_CONTROL.cuts);
  assert.deepEqual(fixed.steles, [{ x: 1, z: 2 }, DEFAULT_CONTROL.steles[1], DEFAULT_CONTROL.steles[2]]);
  assert.deepEqual(normalizeControl({ cuts: [0.2, 0.8], steles: DEFAULT_CONTROL.steles }).cuts, [0.2, 0.8]);
});
