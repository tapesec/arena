import assert from "node:assert/strict";
import { test } from "node:test";
import { CALLING_ICON, callBack } from "./departure";

function page(hidden: boolean, focused = !hidden) {
  const target = new EventTarget();
  const icon = { href: "/favicon.svg", getAttribute: () => icon.href, setAttribute: (_name: string, href: string) => (icon.href = href) };
  return {
    hidden,
    focused,
    hasFocus() {
      return this.focused;
    },
    defaultView: new EventTarget(),
    title: "Game",
    icon,
    querySelector: () => icon,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    show: () => target.dispatchEvent(new Event("visibilitychange")),
  };
}

test("title and icon blink while the tab is hidden, and are themselves again once it is shown", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const p = page(true);
  let rings = 0;
  callBack("Come", () => rings++, p as never);
  assert.deepEqual([p.title, p.icon.href], ["🔔 Come", CALLING_ICON]);
  t.mock.timers.tick(1000);
  assert.deepEqual([p.title, p.icon.href], ["🔴 Come", "/favicon.svg"]);
  t.mock.timers.tick(1000);
  assert.deepEqual([p.title, p.icon.href], ["🔔 Come", CALLING_ICON]);
  assert.equal(rings, 0);
  t.mock.timers.tick(12_000);
  assert.equal(rings, 2);
  p.hidden = false;
  p.focused = true;
  p.show();
  t.mock.timers.tick(20_000);
  assert.deepEqual([p.title, p.icon.href, rings], ["Game", "/favicon.svg", 2]);
});

test("already on the game: nothing moves", () => {
  const p = page(false);
  callBack("Come", undefined, p as never)();
  assert.deepEqual([p.title, p.icon.href], ["Game", "/favicon.svg"]);
});

test("stopped twice: a title changed in between is kept", () => {
  const p = page(true);
  const stop = callBack("Come", undefined, p as never);
  stop();
  p.title = "Other";
  stop();
  assert.equal(p.title, "Other");
});

test("the tab in sight but another program in use: called too, until the game has the focus", () => {
  const p = page(false, false);
  callBack("Come", undefined, p as never);
  assert.equal(p.title, "🔔 Come");
  p.focused = true;
  p.defaultView.dispatchEvent(new Event("focus"));
  assert.deepEqual([p.title, p.icon.href], ["Game", "/favicon.svg"]);
});
