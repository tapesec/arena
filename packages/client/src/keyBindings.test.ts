import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_KEYS, bind, canBind, readKeys } from "./keyBindings";

test("a key already used by another action is swapped", () => {
  const { keys, swapped } = bind(DEFAULT_KEYS, "slot1", "Tab");
  assert.equal(swapped, "nextTarget");
  assert.equal(keys.slot1, "Tab");
  assert.equal(keys.nextTarget, "Digit1");
  assert.equal(bind(DEFAULT_KEYS, "slot1", "KeyF").swapped, null);
  assert.deepEqual(bind(DEFAULT_KEYS, "slot1", "Digit1"), { keys: DEFAULT_KEYS, swapped: null });
});

test("the keys that move the character and those of the browser are refused", () => {
  for (const code of ["KeyW", "KeyA", "ArrowUp", "Escape", "F5", "ControlLeft", "MetaLeft", "Enter", "Digit5", ""]) assert.equal(canBind(code), false, code);
  for (const code of [...Object.values(DEFAULT_KEYS), "KeyQ", "Space", "Numpad1"]) assert.equal(canBind(code), true, code);
});

test("kept keys: unknown or doubled ones are ignored", () => {
  assert.deepEqual(readKeys(null), DEFAULT_KEYS);
  assert.deepEqual(readKeys("null"), DEFAULT_KEYS);
  assert.deepEqual(readKeys("{oops"), DEFAULT_KEYS);
  assert.equal(readKeys('{"slot2":"KeyE"}').slot2, "KeyE");
  assert.deepEqual(readKeys('{"slot2":"KeyW","slot3":7}'), DEFAULT_KEYS);
  assert.deepEqual(readKeys('{"slot2":"Digit1"}'), DEFAULT_KEYS);
});

test("keys chosen before the shop: its actions take free ones", () => {
  const { toggleAttack, potion, crowd } = readKeys('{"toggleAttack":"KeyE","slot1":"KeyQ"}');
  assert.deepEqual([toggleAttack, potion, crowd], ["KeyE", "KeyF", "KeyC"]);
  assert.equal(readKeys('{"potion":"KeyF"}').potion, "KeyF");
});

test("every key that can be chosen has a readable name in both languages", async () => {
  const { keyLabel, setLanguage } = await import("./i18n");
  const codes = ["Space", "Tab", "Comma", "Period", "Slash", "Backquote", "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "IntlBackslash", "NumpadAdd", "NumpadDivide", "Numpad1", "KeyQ"];
  for (const language of ["fr", "en"] as const) {
    setLanguage(language);
    for (const code of codes) {
      assert.ok(canBind(code), code);
      assert.doesNotMatch(keyLabel(code), /Bracket|Back|Key[A-Z]|Comma|Period|Minus|Quote|Add|Divide|Intl/, `${language} ${code}`);
    }
  }
});
