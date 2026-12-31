import assert from "node:assert/strict";
import { test } from "node:test";
import { isSpellPiece } from "./spellGlow";

test("Glow of the spells: their pieces only, neither the rings under the characters nor what lasts", () => {
  for (const material of ["bolt-ribbon:pretre@0", "bolt-star:glace", "fireballShell", "fx-holyWave", "melee-trail", "dawn", "blood-bats"]) assert.ok(isSpellPiece("any", material), material);
  assert.ok(isSpellPiece("beam", "fx"));
  assert.ok(!isSpellPiece("enemyRing", "fx"));
  for (const material of ["bolt-flame:elementaire@1", "fx-iceWallFrost", "fx-guardShield", "fx-dropCircle", "bolt-halo:garde@0", "bolt-puff:pretre", "sand-dust", "stone"]) assert.ok(!isSpellPiece("any", material), material);
});
