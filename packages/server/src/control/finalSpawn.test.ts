import assert from "node:assert/strict";
import { test } from "node:test";
import { finalSpawnZone, FINAL_SPAWN_MARGIN, finalWave, afterFinalWave, lastWave } from "./finalSpawn";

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

test("vagues en finale : la première à l'heure du mort qui attend depuis le plus longtemps, puis toutes les minutes", () => {
  // Trois morts reviendraient à 130, 150 et 175 s : tout le camp revient à 130 s.
  assert.equal(finalWave(null, [150, 130, 175]), 130);
  // La vague prévue tient, même si d'autres meurent entre-temps.
  assert.equal(finalWave(130, [150, 200]), 130);
  // Aucun mort au début de la finale : pas de vague tant que personne ne meurt, puis l'heure du premier mort.
  assert.equal(finalWave(null, []), null);
  assert.equal(finalWave(null, [200]), 200);
  // Partie (même un peu après son heure) : la suivante une minute plus tard.
  assert.equal(afterFinalWave(130, 130.05, 60), 190);
  assert.equal(afterFinalWave(130, 260, 60), 310);
});

// Shrink from 200 m to 20 m in 100 s, from second 50: the start zone (130 m out with its radius, 136 m with the margin)
// leaves the safe zone at 50 + (200 - 136) / 180 * 100 ≈ 85.6 s.
const shrink = { start, shrinkStart: 50, shrinkFrom: 200, shrinkTo: 20, shrinkSeconds: 100 };
const leaves = 50 + ((200 - (120 + 10 + FINAL_SPAWN_MARGIN)) / 180) * 100;

test("last wave: when the one dead the longest would have come back", () => {
  assert.equal(lastWave({ ...shrink, deadAt: [70, 62, 75] }), 62);
});

test("last wave: earlier, before the safe zone leaves the start zone", () => {
  assert.ok(Math.abs(lastWave({ ...shrink, deadAt: [95, 110] })! - leaves) < 1e-9);
});

test("last wave: at once when the start zone is already outside", () => {
  assert.equal(lastWave({ ...shrink, shrinkFrom: 120, deadAt: [70] }), 50);
});

test("last wave: no dead, no wave", () => {
  assert.equal(lastWave({ ...shrink, deadAt: [] }), null);
});
