import assert from "node:assert/strict";
import { test } from "node:test";
import { hasClearPath, hasLineOfSight, isInsideObstacle, resolveObstacleCollisions } from "./arena";
import { ARENA, ARENA_MAP, MATCH_MAP, TRAINING_MAP, withMap } from "./arenaMap";
import { ARENA_SIZE } from "./constants";
import { START_ZONES } from "./match";
import { NO_INPUT, stepMovement } from "./movement";
import { simulateMovement } from "./locomotion";
import { WATER_SLOW } from "./gameMap";

// Règles de l'arène sur la carte du jeu (maps/arene.json) : le château de l'Aube et le pont.
const castle = ARENA_MAP.objects.find((o) => o.asset === "tripo/Chateau_Aube")!;
const bridge = ARENA_MAP.objects.find((o) => o.asset === "tripo/Pont_Aube_Crepuscule")!;
const along = (s: number) => ({ x: bridge.x + s * Math.sin(bridge.ry), z: bridge.z + s * Math.cos(bridge.ry) });

test("la carte porte sa géométrie de jeu (enregistrée par l'éditeur)", () => {
  assert.ok((ARENA_MAP.play?.boxes.length ?? 0) > 50);
  assert.ok((ARENA_MAP.play?.walk.length ?? 0) >= 1);
  assert.equal(START_ZONES.length, 2);
});

test("la salle du tutoriel emprunte l'arène d'entraînement le temps d'un appel, les parties gardent la leur", () => {
  const dummy = TRAINING_MAP.objects.find((o) => o.asset === "props/Dummy")!;
  const inside = withMap(TRAINING_MAP, () => ({ size: ARENA_SIZE, start: START_ZONES[0], dummy: isInsideObstacle(dummy, 0) }));
  assert.equal(inside.size, 40);
  assert.deepEqual(inside.start, { x: TRAINING_MAP.starts[0].x, z: TRAINING_MAP.starts[0].z, radius: TRAINING_MAP.starts[0].radius });
  assert.equal(inside.dummy, true, "le mannequin bloque dans l'arène d'entraînement");
  // Revenu à la carte des parties, même quand l'appel échoue.
  assert.throws(() => withMap(TRAINING_MAP, () => { throw new Error("échec"); }));
  assert.equal(ARENA_MAP, MATCH_MAP);
  assert.equal(ARENA_SIZE, MATCH_MAP.size);
  assert.equal(START_ZONES[0].x, MATCH_MAP.starts[0].x);
  assert.equal(isInsideObstacle(castle, 0), true, "le château est de retour");
});

test("le château coupe le passage et la ligne de vue", () => {
  const west = { x: castle.x - 25, z: castle.z };
  const east = { x: castle.x + 25, z: castle.z };
  assert.equal(isInsideObstacle(castle, 0), true);
  assert.equal(hasClearPath(west, east, 0.5), false);
  assert.equal(hasLineOfSight(west, east), false);
  const pushed = resolveObstacleCollisions(castle, 0.5);
  assert.ok(Math.hypot(pushed.x - castle.x, pushed.z - castle.z) > 1, "repoussé hors du château");
});

test("on traverse la rivière par le pont, plus haut que l'eau", () => {
  assert.ok(ARENA.ground(bridge.x, bridge.z) > ARENA.height(bridge.x, bridge.z) + 1);
  assert.equal(ARENA.water(bridge.x, bridge.z), false);
  let p = along(-20);
  const goal = along(20);
  for (let i = 0; i < 400 && Math.hypot(goal.x - p.x, goal.z - p.z) > 0.3; i++) {
    p = stepMovement(p, { x: goal.x - p.x, z: goal.z - p.z }, 0.05);
  }
  assert.ok(Math.hypot(goal.x - p.x, goal.z - p.z) < 0.5, "de l'autre côté");
});

test("l'eau ralentit comme un snare de 40 %, sans cumul avec un snare", () => {
  // Un point d'eau loin du pont, et un point sec.
  let wet: { x: number; z: number } | null = null;
  for (let z = -70; z <= 70 && !wet; z += 1)
    for (let x = -70; x <= 70; x += 1)
      if (ARENA.water(x, z) && ARENA.water(x, z + 1) && ARENA.water(x, z + 2) && !ARENA.blocked({ x, z }, 2) && Math.abs(ARENA.height(x, z + 1) - ARENA.height(x, z)) < 0.3) {
        wet = { x, z };
        break;
      }
  assert.ok(wet, "de l'eau sur la carte");
  const run = (at: { x: number; z: number }, snare = 0) => {
    const effects = snare ? [{ kind: "snare", value: snare, remaining: 1, duration: 2 }] : [];
    const next = simulateMovement({ ...at, facing: 0 }, { ...NO_INPUT, up: true }, 0.05, { effects, lock: "", target: null, confine: null });
    return Math.hypot(next.x - at.x, next.z - at.z);
  };
  // Un point sec dégagé et plat.
  let dry = START_ZONES[0];
  for (let z = -60; z <= 60; z += 3)
    for (let x = -60; x <= 60; x += 3)
      if (!ARENA.water(x, z) && !ARENA.water(x, z + 1) && !ARENA.blocked({ x, z }, 2) && ARENA.walkTop(x, z) === null && Math.abs(ARENA.height(x, z + 1) - ARENA.height(x, z)) < 0.1) dry = { x, z, radius: 0 };
  assert.ok(Math.abs(run(wet!) / run(dry) - (1 - WATER_SLOW)) < 0.02, `${run(wet!)} / ${run(dry)}`);
  assert.ok(Math.abs(run(wet!, 0.2) / run(dry) - (1 - WATER_SLOW)) < 0.02, "un snare plus faible ne s'ajoute pas");
  assert.ok(Math.abs(run(wet!, 0.6) / run(dry) - 0.4) < 0.02, "un snare plus fort l'emporte");
});
