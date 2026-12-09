import assert from "node:assert/strict";
import { test } from "node:test";
import { finalSpawnZone, FINAL_SPAWN_MARGIN } from "./finalSpawn";

// Trois zones : A loin au nord, B au centre, C à mi-distance au sud ; zone de départ du camp 0 tout au nord.
const steles = [
  { x: 0, z: 90 },
  { x: 2, z: 0 },
  { x: 0, z: -40 },
];
const start = { x: 0, z: 120, radius: 10 };
const base = { start, steles, camp: 0, spawnRadius: 5 };

test("finale : départ encore dans la zone sûre, rien ne change", () => {
  assert.equal(finalSpawnZone({ ...base, safeRadius: 200, owners: [0, 0, 0] }), null);
});

test("finale : départ dehors, la zone tenue dans la zone sûre la plus éloignée du centre", () => {
  // Rayon 60 : B et C sont dedans, A dehors ; le camp tient A, B et C : C (à 40 m) plutôt que B (à 2 m).
  assert.deepEqual(finalSpawnZone({ ...base, safeRadius: 60, owners: [0, 0, 0] }), { x: 0, z: -40, radius: 5 });
  // Il ne tient que B : B.
  assert.deepEqual(finalSpawnZone({ ...base, safeRadius: 60, owners: [0, 0, 1] }), { x: 2, z: 0, radius: 5 });
  // La marge compte : C à 40 m (+ 5 m autour) n'est plus sûre sous 40 + 5 + marge.
  assert.deepEqual(finalSpawnZone({ ...base, safeRadius: 44 + FINAL_SPAWN_MARGIN, owners: [0, 0, 0] }), { x: 2, z: 0, radius: 5 });
});

test("finale : aucune zone tenue dans la zone sûre, la zone la plus proche du centre, à qui qu'elle soit", () => {
  assert.deepEqual(finalSpawnZone({ ...base, safeRadius: 60, owners: [0, 1, -1] }), { x: 2, z: 0, radius: 5 });
  // Même si la zone sûre est devenue plus petite que toutes les zones.
  assert.deepEqual(finalSpawnZone({ ...base, safeRadius: 3, owners: [0, 0, 0] }), { x: 2, z: 0, radius: 5 });
});
