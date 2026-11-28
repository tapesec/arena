import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import { MAX_SCATTER, rimScatterItems, scatter } from "./scatter";

const RULE = { assets: ["lp-env/Grass_1", "lp-env/Grass_2"], density: 0.5, seed: 42, minScale: 0.8, maxScale: 1.2, layers: [0] };

describe("Végétation dispersée", () => {
  it("le même tirage donne les mêmes touffes, un autre tirage d'autres", () => {
    const a = scatter(RULE, 40, () => true);
    assert.deepEqual(scatter(RULE, 40, () => true), a);
    assert.notDeepEqual(scatter({ ...RULE, seed: 43 }, 40, () => true), a);
  });

  it("densité, bornes de la carte et tailles respectées", () => {
    const items = scatter(RULE, 40, () => true);
    assert.equal(items.length, 800);
    for (const i of items) {
      assert.ok(Math.abs(i.x) <= 20 && Math.abs(i.z) <= 20);
      assert.ok(i.scale >= 0.8 && i.scale <= 1.2);
      assert.ok(RULE.assets.includes(i.asset));
    }
  });

  it("les exclusions retirent des touffes sans déplacer les autres", () => {
    const all = scatter(RULE, 40, () => true);
    const east = scatter(RULE, 40, (x) => x > 0);
    assert.deepEqual(east, all.filter((i) => i.x > 0));
  });

  it("lisière : une chance partielle garde une part des touffes, sans déplacer les autres", () => {
    const all = scatter(RULE, 40, () => true);
    const half = scatter(RULE, 40, () => 0.5);
    assert.ok(half.length > all.length * 0.4 && half.length < all.length * 0.6, `${half.length} sur ${all.length}`);
    // Les touffes gardées sont celles du tirage complet (mêmes places, mêmes tailles).
    const keys = new Set(all.map((i) => `${i.x},${i.z},${i.scale}`));
    assert.ok(half.every((i) => keys.has(`${i.x},${i.z},${i.scale}`)));
    assert.deepEqual(scatter(RULE, 40, () => 1), all);
  });

  it("aucune touffe sans pièce ni densité, et un plafond", () => {
    assert.deepEqual(scatter({ ...RULE, assets: [] }, 40, () => true), []);
    assert.deepEqual(scatter({ ...RULE, density: 0 }, 40, () => true), []);
    assert.equal(scatter({ ...RULE, density: 100 }, 150, () => true).length, MAX_SCATTER);
  });
});

test("couronne : touffes tirées seulement autour de la carte, à la densité de la règle", () => {
  const rule = { assets: ["a"], layers: [0], density: 0.5, minScale: 1, maxScale: 1, seed: 7 };
  const items = rimScatterItems(rule as Parameters<typeof rimScatterItems>[0], 50, 10, () => true);
  assert.ok(items.every((i) => (Math.abs(i.x) >= 50 || Math.abs(i.z) >= 50) && Math.abs(i.x) <= 60 && Math.abs(i.z) <= 60));
  // Bandes : 4 × 10 × 110 m (coins compris) = 4400 m², soit 2200 touffes.
  assert.equal(items.length, 2200);
});
