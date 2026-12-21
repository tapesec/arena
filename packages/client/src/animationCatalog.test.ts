import assert from "node:assert/strict";
import { describe, it } from "node:test";
import catalog from "./animationCatalog.json";
import { usedAnimations } from "./game/characterAssets";
import { MIXAMO_ANIMATIONS } from "./game/mixamo";

// The animation page (animations.html) lists only what this catalog holds: every clip the game can load must be in it.
describe("animation catalog", () => {
  const names = (catalog as { name: string }[]).map((a) => a.name);

  it("lists every clip loaded from a file (Mixamo, Tripo, Kevin Iglesias)", () => {
    const listed = new Set(names);
    const missing = Object.keys(MIXAMO_ANIMATIONS).filter((name) => !listed.has(name));
    assert.deepEqual(missing, [], "add them to animationCatalog.json");
  });

  it("lists every clip the classes and the tuning use", () => {
    const listed = new Set(names);
    assert.deepEqual([...usedAnimations()].filter((name) => !listed.has(name)), []);
  });

  it("lists each clip once", () => {
    assert.equal(new Set(names).size, names.length);
  });
});
