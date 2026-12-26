import assert from "node:assert/strict";
import { test } from "node:test";
import { askedGlow } from "./arenaGlow";

test("Glow of the arena: only the known ones, nothing by default", () => {
  assert.equal(askedGlow(""), null);
  assert.equal(askedGlow("?glow=other"), null);
  assert.equal(askedGlow("?play&glow=halos"), "halos");
  assert.equal(askedGlow("?glow=soft&stats"), "soft");
  assert.equal(askedGlow("?glow=strong"), "strong");
});
