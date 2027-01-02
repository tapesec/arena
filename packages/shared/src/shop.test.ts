import assert from "node:assert/strict";
import { test } from "node:test";
import { ARENA } from "./arenaMap";
import { SKIRMISH_CLASSES, skirmishClass, skirmishClasses } from "./skirmish";
import { SHOP, SHOP_ITEMS, SHOP_SLOTS, advisedItem, crowdReaches, crowdSeat, earn, buyItem, roundIncome, shopItem, shopNotes, type Purse } from "./shop";

const purse = (money: number, held: Partial<Purse> = {}): Purse => ({ money, crowd: "", potion: "", jewel: "", ...held });
const item = (id: string) => shopItem(id)!;

test("bought for good: nothing given back, and what was in the slot is lost", () => {
  const mine = purse(400);
  assert.equal(buyItem(mine, item("gloves")), true);
  assert.deepEqual(mine, purse(240, { jewel: "gloves" }));
  assert.equal(buyItem(mine, item("gloves")), false);
  // Too dear.
  assert.equal(buyItem(mine, item("lifePotion")), false);
  assert.equal(buyItem(mine, item("salts")), true);
  assert.deepEqual(mine, purse(110, { jewel: "gloves", potion: "salts" }));
  assert.equal(buyItem(mine, item("antidote")), true);
  assert.deepEqual(mine, purse(10, { jewel: "gloves", potion: "antidote" }));
});

test("money: losing in a row pays more, and a purse holds no more than its most", () => {
  assert.deepEqual([0, 1, 2, 3, 6].map(roundIncome), [200, 300, 350, 400, 400]);
  assert.equal(earn(700, 200), SHOP.money.max);
});

test("the advice: something to buy for every class even with little money, one object by slot", () => {
  for (const team of [0, 1]) {
    for (const classId of skirmishClasses(team)) {
      const notes = shopNotes({ classId, enemies: skirmishClasses(1 - team).slice(0, 3).map((id) => skirmishClass(id, 1 - team).abilities) });
      assert.deepEqual(Object.keys(notes).sort(), SHOP_ITEMS.map((i) => i.id).sort(), classId);
      const mine = purse(200);
      const first = advisedItem(mine, notes)!;
      assert.equal(first.slot, "jewel", classId);
      const rich = purse(5000);
      for (const slot of SHOP_SLOTS) assert.ok(slot && buyItem(rich, advisedItem(rich, notes)!));
      assert.ok(rich.crowd && rich.potion && rich.jewel);
      assert.equal(advisedItem(rich, notes), null);
    }
  }
  assert.ok(SKIRMISH_CLASSES.length);
});

test("the crowd: thrown from one's own side, over about half of the sand", () => {
  let sand = 0;
  const reached = [0, 0];
  let both = 0;
  for (let x = -17; x <= 17; x++) {
    for (let z = -21; z <= 21; z++) {
      if (Math.hypot(x, z - Math.max(-3.75, Math.min(3.75, z))) > 15 || ARENA.blocked({ x, z }, 0.5)) continue;
      sand++;
      for (const team of [0, 1]) if (crowdReaches(team, { x, z })) reached[team]++;
      if (crowdReaches(0, { x, z }) && crowdReaches(1, { x, z })) both++;
    }
  }
  for (const count of reached) assert.ok(count / sand > 0.45 && count / sand < 0.7, `${count / sand}`);
  assert.ok(both > 0, "no corner of the middle is out of both");
  assert.ok(crowdSeat(0, { x: 3, z: 10 }).z > 0 && crowdSeat(1, { x: 3, z: 10 }).z < 0);
  // Never into the stands, near as they are.
  for (const at of [{ x: 25, z: 10 }, { x: -22, z: 4 }, { x: 14, z: 20 }]) assert.equal(crowdReaches(0, at), false);
  // Never above the gates.
  for (const team of [0, 1]) for (const x of [-4, 0, 4]) assert.ok(Math.abs(crowdSeat(team, { x, z: team ? -20 : 20 }).x) >= 5.7);
});
