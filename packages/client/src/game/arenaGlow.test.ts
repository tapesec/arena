import assert from "node:assert/strict";
import { test } from "node:test";
import { askedSpellGlow } from "./arenaGlow";
import { isSpellPiece } from "./spellGlow";

test("Strength of the glow of the spells: the one asked between 0 and 3, else the usual one", () => {
  const usual = askedSpellGlow("");
  assert.equal(askedSpellGlow("?play&spells=0.8"), 0.8);
  assert.equal(askedSpellGlow("?spells=0,8"), 0.8);
  assert.equal(askedSpellGlow("?spells=0"), 0);
  for (const wrong of ["?spells=", "?spells=9", "?spells=-1", "?spells=x"]) assert.equal(askedSpellGlow(wrong), usual, wrong);
});

test("Glow of the spells: their pieces only, neither the rings under the characters nor what lasts", () => {
  for (const material of ["bolt-ribbon:pretre@0", "bolt-star:glace", "fireballShell", "fx-holyWave", "melee-trail", "dawn", "blood-bats"]) assert.ok(isSpellPiece("any", material), material);
  assert.ok(isSpellPiece("beam", "fx"));
  assert.ok(!isSpellPiece("enemyRing", "fx"));
  for (const material of ["bolt-flame:elementaire@1", "fx-iceWallFrost", "fx-guardShield", "bolt-halo:garde@0", "bolt-puff:pretre", "sand-dust", "stone"]) assert.ok(!isSpellPiece("any", material), material);
});
