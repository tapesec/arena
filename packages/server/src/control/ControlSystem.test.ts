import assert from "node:assert/strict";
import { test } from "node:test";
import { controlFrame, DEFAULT_CONTROL_RULES, type ControlRules, type MapControl } from "@arena/shared";
import { ControlSystem, newZone, stepZone, type ControlPlayer } from "./ControlSystem";

const RULES: ControlRules = { ...DEFAULT_CONTROL_RULES, captureSeconds: 30, neutralizeSeconds: 30, crowdFull: 3, crowdSpeed: 2 };

function run(zone: ReturnType<typeof newZone>, present: [number, number], seconds: number, rules = RULES) {
  let changed = 0;
  for (let t = 0; t < seconds * 20; t++) if (stepZone(zone, present, 0.05, rules)) changed++;
  return changed;
}

test("seul, on prend une zone neutre en captureSeconds", () => {
  const zone = newZone();
  run(zone, [1, 0], 29.9);
  assert.equal(zone.owner, -1);
  assert.equal(zone.capturer, 0);
  run(zone, [1, 0], 0.2);
  assert.equal(zone.owner, 0);
  assert.equal(zone.progress, 0);
});

test("à trois, la prise va deux fois plus vite", () => {
  const zone = newZone();
  run(zone, [3, 0], 14.9);
  assert.equal(zone.owner, -1);
  run(zone, [3, 0], 0.2);
  assert.equal(zone.owner, 0);
});

test("prendre une zone adverse : la ramener à neutre, puis la prendre", () => {
  const zone = { ...newZone(), owner: 1 as const };
  run(zone, [1, 0], 30.1);
  assert.equal(zone.owner, -1);
  assert.equal(zone.capturer, 0);
  run(zone, [1, 0], 30.1);
  assert.equal(zone.owner, 0);
});

test("un ennemi dans le cercle fige la prise", () => {
  const zone = newZone();
  run(zone, [1, 0], 10);
  const progress = zone.progress;
  run(zone, [1, 1], 10);
  assert.equal(zone.contested, true);
  assert.equal(zone.progress, progress);
});

test("une prise abandonnée retombe à la vitesse d'un joueur seul", () => {
  const zone = newZone();
  run(zone, [1, 0], 15);
  run(zone, [0, 0], 14.9);
  assert.ok(zone.progress > 0);
  run(zone, [0, 0], 0.2);
  assert.equal(zone.progress, 0);
  assert.equal(zone.capturer, -1);
});

test("le camp qui tient la zone repousse une neutralisation entamée", () => {
  const zone = { ...newZone(), owner: 1 as const };
  run(zone, [1, 0], 15);
  assert.equal(zone.capturer, 0);
  run(zone, [0, 1], 15.1);
  assert.equal(zone.owner, 1);
  assert.equal(zone.progress, 0);
  assert.equal(zone.capturer, -1);
});

test("dans une zone neutre, l'autre camp défait d'abord la prise entamée", () => {
  const zone = newZone();
  run(zone, [1, 0], 15);
  run(zone, [0, 1], 15);
  assert.ok(zone.progress < 0.01);
  assert.notEqual(zone.capturer, 0);
  run(zone, [0, 1], 29.8);
  assert.equal(zone.owner, -1);
  run(zone, [0, 1], 0.3);
  assert.equal(zone.owner, 1);
});

const CONTROL: MapControl = { cuts: [0.3, 0.6], steles: [{ x: 15, z: 0 }, { x: 45, z: 0 }, { x: 75, z: 0 }] };
const FRAME = controlFrame([
  { x: 0, z: 0, radius: 8, name: "A" },
  { x: 100, z: 0, radius: 8, name: "B" },
]);

function system(rules: ControlRules = RULES, points: { x: number; z: number }[] = []) {
  let i = 0;
  const events: string[] = [];
  const control = new ControlSystem({
    rules,
    control: CONTROL,
    frame: FRAME,
    validSpot: () => true,
    randomPoint: () => points[i++ % Math.max(1, points.length)] ?? { x: 50, z: 0 },
    events: {
      zoneChanged: (zone, owner, by) => events.push(`zone ${zone} → ${owner} par ${by}`),
      pickupAdded: (p) => events.push(`pose ${p.zone}`),
      pickupRemoved: (p, by) => events.push(`ramassé ${p.zone} par ${by}`),
    },
  });
  return { control, events };
}

function tickFor(control: ControlSystem, players: ControlPlayer[], seconds: number) {
  for (let t = 0; t < seconds * 20; t++) control.tick(0.05, players);
}

test("une zone tenue rapporte son revenu par minute", () => {
  const { control, events } = system({ ...RULES, pickupMaxPerZone: 0 });
  tickFor(control, [{ x: 15, z: 0, camp: 0, alive: true }], 30.05);
  assert.deepEqual(events, ["zone 0 → 0 par 0"]);
  tickFor(control, [], 60);
  assert.ok(Math.abs(control.resources[0] - 100) < 0.5, String(control.resources[0]));
  assert.equal(control.resources[1], 0);
});

test("les morts ne prennent pas de zone", () => {
  const { control } = system({ ...RULES, pickupMaxPerZone: 0 });
  tickFor(control, [{ x: 15, z: 0, camp: 0, alive: false }], 40);
  assert.equal(control.zones[0].owner, -1);
});

test("soleils et lunes : posés dans leur zone, au plus pickupMaxPerZone, ramassés hors de sa propre zone", () => {
  const rules = { ...RULES, pickupInterval: 1, pickupMaxPerZone: 2, pickupValue: 10 };
  const { control } = system(rules, [{ x: 10, z: 5 }, { x: 50, z: 5 }, { x: 90, z: 5 }]);
  tickFor(control, [], 10);
  const byZone = [0, 0, 0];
  for (const p of control.pickups.values()) byZone[p.zone]++;
  assert.deepEqual(byZone, [2, 2, 2]);
  // La zone A est à l'Aube : un joueur de l'Aube n'y ramasse rien, un du Crépuscule si.
  control.zones[0].owner = 0;
  tickFor(control, [{ x: 10, z: 5, camp: 0, alive: true }], 0.05);
  // Seul le revenu de la zone tenue (un tic), rien de ramassé.
  assert.ok(control.resources[0] < 1);
  // Les deux soleils de la zone A sont au même endroit : ramassés ensemble.
  tickFor(control, [{ x: 10, z: 5, camp: 1, alive: true }], 0.05);
  assert.equal(control.resources[1], 20);
  assert.equal([...control.pickups.values()].filter((p) => p.zone === 0).length, 0);
});

test("une élimination rapporte au camp du tueur", () => {
  const { control } = system();
  control.rewardKill(1);
  assert.equal(control.resources[1], RULES.killReward);
});

test("la contestation se joue dans le rayon de prise", () => {
  const { control } = system({ ...RULES, pickupMaxPerZone: 0, captureRadius: 8 });
  // Un ennemi à 9 m de la stèle A ne conteste pas ; à 7 m, si.
  tickFor(control, [{ x: 15, z: 0, camp: 0, alive: true }, { x: 15, z: 9, camp: 1, alive: true }], 1);
  assert.equal(control.zones[0].contested, false);
  tickFor(control, [{ x: 15, z: 0, camp: 0, alive: true }, { x: 15, z: 7, camp: 1, alive: true }], 1);
  assert.equal(control.zones[0].contested, true);
});

test("dans une zone neutre, les deux camps ramassent", () => {
  const rules = { ...RULES, pickupInterval: 1, pickupMaxPerZone: 1, pickupValue: 10 };
  const { control } = system(rules, [{ x: 50, z: 5 }]);
  tickFor(control, [], 1.05);
  tickFor(control, [{ x: 50, z: 5, camp: 0, alive: true }], 0.05);
  assert.equal(control.resources[0], 10);
  tickFor(control, [], 1);
  tickFor(control, [{ x: 50, z: 5, camp: 1, alive: true }], 0.05);
  assert.equal(control.resources[1], 10);
});
