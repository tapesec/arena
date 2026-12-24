import assert from "node:assert/strict";
import { test } from "node:test";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { BoltFx } from "./boltFx";
import { HermitFx, type HermitActor } from "./hermitFx";
import type { MoonFx } from "./moonFx";

function actor(sessionId: string, x: number, star: boolean): HermitActor {
  return {
    sessionId,
    isAlive: true,
    root: { getAbsolutePosition: () => new Vector3(x, 0, 0), isEnabled: () => true, isDisposed: () => false },
    state: { castAbility: "", castElapsed: 0, castDuration: 0, castSeq: 1, castTarget: "" },
    spellSource: (_which, out) => (star ? out.set(x, 2, 0) : null),
  };
}

function scene() {
  let held = 0;
  const landed: string[] = [];
  const piece = {};
  const bolts = { takePiece: () => (held++, piece), givePiece: () => held--, placeFlame() {}, streak() {}, burst() {}, tonguesAt() {}, colorOf: () => undefined };
  const moon = { land: (target: HermitActor) => landed.push(target.sessionId) };
  const fx = new HermitFx(bolts as unknown as BoltFx, moon as unknown as MoonFx);
  return { fx, landed, held: () => held };
}

test("a heal lands once on its target, even when its caster is hit after the throw and the cast set back", () => {
  const { fx, landed, held } = scene();
  const hermit = actor("hermit", 0, true), ally = actor("ally", 22, false);
  Object.assign(hermit.state, { castAbility: "heal", castDuration: 2, castTarget: "ally" });
  const cast = (from: number, to: number) => {
    for (let t = from; t < to; t += 0.05) {
      hermit.state.castElapsed = t;
      fx.update(0.05, [hermit, ally]);
    }
  };
  cast(0, 1.6);
  cast(1.1, 1.6);
  cast(1.25, 2);
  hermit.state.castAbility = "";
  fx.onAbility("heal", hermit, ally);
  for (let i = 0; i < 20; i++) fx.update(0.05, [hermit, ally]);
  assert.deepEqual(landed, ["ally"]);
  assert.equal(held(), 0, "the flame and its halo are given back");
});

test("an instant heal is thrown when it goes off; nothing for a priest without the crook", () => {
  const { fx, landed } = scene();
  const hermit = actor("hermit", 0, true), plain = actor("plain", 5, false);
  fx.onAbility("instantHeal", hermit, undefined);
  fx.onAbility("instantHeal", plain, hermit);
  for (let i = 0; i < 20; i++) fx.update(0.05, [hermit, plain]);
  assert.deepEqual(landed, ["hermit"]);
});
