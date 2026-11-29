import assert from "node:assert/strict";
import { test } from "node:test";
import { assignRoles, drawStrategy, pickObjective, type PlannerBot, type PlannerZone } from "./zonePlanner";

const zone = (values: Partial<PlannerZone>, x: number): PlannerZone => ({ owner: -1, capturer: -1, progress: 0, contested: false, stele: { x, z: 0 }, enemiesNear: 0, ...values });

test("le tirage suit les poids", () => {
  const weights = { botWeightGroups: 0, botWeightBloc: 10, botWeightRoles: 0 };
  assert.equal(drawStrategy(weights, () => 0.5), "bloc");
  assert.equal(drawStrategy({ botWeightGroups: 1, botWeightBloc: 1, botWeightRoles: 2 }, () => 0.9), "roles");
  assert.equal(drawStrategy({ botWeightGroups: 0, botWeightBloc: 0, botWeightRoles: 0 }), "groups");
});

test("on défend d'abord une zone qu'on est en train de perdre", () => {
  const zones = [zone({ owner: 0, capturer: 1, progress: 0.3 }, 0), zone({}, 50), zone({ owner: 1 }, 100)];
  assert.equal(pickObjective(zones, 0, { x: 60, z: 0 }), 0);
});

test("sinon une zone neutre plutôt qu'une zone adverse défendue, et une zone à soi tranquille jamais", () => {
  const zones = [zone({ owner: 0 }, 0), zone({}, 50), zone({ owner: 1, enemiesNear: 3 }, 100)];
  assert.equal(pickObjective(zones, 0, { x: 0, z: 0 }), 1);
  // Tout est à soi : le centre.
  assert.equal(pickObjective([zone({ owner: 0 }, 0), zone({ owner: 0 }, 50), zone({ owner: 0 }, 100)], 0, { x: 0, z: 0 }), 1);
});

const bots: PlannerBot[] = (["gardien", "pretre", "barde", "lame", "lame", "arcaniste", "arcaniste", "gardien"] as const).map((classId, i) => ({
  id: `b${i}`,
  classId,
  position: { x: i * 10, z: 0 },
}));

test("deux groupes : les 3 bots les plus proches de la zone de départ la tiennent", () => {
  const roles = assignRoles("groups", bots, { x: 0, z: 0 });
  assert.deepEqual(["b0", "b1", "b2"].map((id) => roles.get(id)), ["hold", "hold", "hold"]);
  assert.equal([...roles.values()].filter((r) => r === "main").length, 5);
});

test("bloc : toute l'équipe dans le groupe principal", () => {
  assert.ok([...assignRoles("bloc", bots, { x: 0, z: 0 }).values()].every((r) => r === "main"));
});

test("rôles par classe : tanks et soigneurs ensemble, une Lame libre, le reste tient la zone", () => {
  const roles = assignRoles("roles", bots, { x: 0, z: 0 });
  assert.equal(roles.get("b3"), "free");
  assert.equal(roles.get("b0"), "main");
  assert.equal(roles.get("b1"), "main");
  assert.equal(roles.get("b4"), "hold");
  assert.equal(roles.get("b5"), "hold");
});
