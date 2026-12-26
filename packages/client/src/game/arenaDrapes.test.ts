import assert from "node:assert/strict";
import test from "node:test";
import { SKIRMISH_MAP } from "@arena/shared";
import { PAINTED_DRAPES } from "./arenaDrapes";

test("the painted drapes of the 3v3 arena are those the camera faces, each camp with its own", () => {
  const drapes = PAINTED_DRAPES.map((id) => SKIRMISH_MAP.objects.find((object) => object.id === id));
  assert.deepEqual(drapes.map((drape) => drape?.asset.split("/").pop()), [...Array(3).fill("Drape_Aube"), ...Array(3).fill("Drape_Crepuscule")]);
  for (const drape of drapes) assert.ok(drape!.x > 0, `${drape!.id} faces the camera`);
  const facing = SKIRMISH_MAP.objects.filter((object) => /\/Drape_/.test(object.asset) && object.x > 0);
  assert.equal(facing.length, PAINTED_DRAPES.length);
});
