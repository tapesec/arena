import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SKIRMISH_MAP } from "@arena/shared";
import { arenaLightKey } from "./arenaLight";

test("the light drawn on the sand of the 3v3 arena is that of its present decor", () => {
  const { key } = JSON.parse(readFileSync(new URL("./arenaLight.json", import.meta.url), "utf8")) as { key: string };
  assert.equal(key, arenaLightKey(SKIRMISH_MAP), "a decor moved: run scripts/bake-arena-light.py, then scripts/pack-arena-light.mts");
});
