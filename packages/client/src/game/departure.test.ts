import assert from "node:assert/strict";
import { test } from "node:test";
import { callBack } from "./departure";

function page(hidden: boolean) {
  const target = new EventTarget();
  return { hidden, title: "Game", addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target), show: () => target.dispatchEvent(new Event("visibilitychange")) };
}

test("the title blinks while the tab is hidden, and is itself again once it is shown", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const p = page(true);
  callBack("Come", p as never);
  assert.equal(p.title, "Come");
  t.mock.timers.tick(1000);
  assert.equal(p.title, "Game");
  t.mock.timers.tick(1000);
  assert.equal(p.title, "Come");
  p.hidden = false;
  p.show();
  assert.equal(p.title, "Game");
  t.mock.timers.tick(5000);
  assert.equal(p.title, "Game");
});

test("already on the game: the title does not move", () => {
  const p = page(false);
  callBack("Come", p as never)();
  assert.equal(p.title, "Game");
});

test("stopped twice: a title changed in between is kept", () => {
  const p = page(true);
  const stop = callBack("Come", p as never);
  stop();
  p.title = "Other";
  stop();
  assert.equal(p.title, "Other");
});
