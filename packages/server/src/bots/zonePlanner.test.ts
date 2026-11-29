import assert from "node:assert/strict";
import { test } from "node:test";
import { assignRoles, drawRoute, drawStrategy, pickObjective, type PlannerBot, type PlannerZone } from "./zonePlanner";

const zone = (values: Partial<PlannerZone>, x: number): PlannerZone => ({ owner: -1, capturer: -1, progress: 0, contested: false, stele: { x, z: 0 }, ...values });

test("le tirage suit les poids", () => {
  const weights = { botWeightGroups: 0, botWeightBloc: 10, botWeightRoles: 0 };
  assert.equal(drawStrategy(weights, () => 0.5), "bloc");
  assert.equal(drawStrategy({ botWeightGroups: 1, botWeightBloc: 1, botWeightRoles: 2 }, () => 0.9), "roles");
  assert.equal(drawStrategy({ botWeightGroups: 0, botWeightBloc: 0, botWeightRoles: 0 }), "groups");
});

test("parcours : sa zone proche d'abord, puis la zone adverse ou le centre selon le tirage", () => {
  const neutral = [zone({}, 0), zone({}, 50), zone({}, 100)];
  assert.equal(pickObjective(neutral, 0, "flank"), 0);
  assert.equal(pickObjective(neutral, 1, "center"), 2);
  const homeTaken = [zone({ owner: 0 }, 0), zone({}, 50), zone({}, 100)];
  assert.equal(pickObjective(homeTaken, 0, "flank"), 2);
  assert.equal(pickObjective(homeTaken, 0, "center"), 1);
  // Tout est à soi : le centre.
  assert.equal(pickObjective([zone({ owner: 0 }, 0), zone({ owner: 0 }, 50), zone({ owner: 0 }, 100)], 0, "flank"), 1);
  assert.equal(drawRoute(() => 0.2), "flank");
  assert.equal(drawRoute(() => 0.8), "center");
});

test("une zone à soi qu'on est en train de perdre passe avant le parcours", () => {
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 0, capturer: 1, progress: 0.3 }, 50), zone({}, 100)];
  assert.equal(pickObjective(zones, 0, "flank"), 1);
  const disputed = [zone({ owner: 0, contested: true }, 0), zone({}, 50), zone({}, 100)];
  assert.equal(pickObjective(disputed, 0, "center"), 0);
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
