import { useSyncExternalStore } from "react";

// The keys the player may choose (home, Settings), kept by the browser. By event.code: the physical key, whatever the
// layout of the keyboard.
export const KEY_ACTIONS = ["slot1", "slot2", "slot3", "slot4", "toggleAttack", "nextTarget", "potion", "crowd"] as const;
export type BoundAction = (typeof KEY_ACTIONS)[number];
export type KeyBindings = Record<BoundAction, string>;

export const DEFAULT_KEYS: KeyBindings = {
  slot1: "Digit1",
  slot2: "Digit2",
  slot3: "Digit3",
  slot4: "Digit4",
  toggleAttack: "KeyR",
  nextTarget: "Tab",
  potion: "KeyQ",
  crowd: "KeyE",
};
// For the actions that came after the player chose their keys (2027-01-02): what they may take if theirs is used.
const SPARE = ["KeyQ", "KeyE", "KeyF", "KeyC", "KeyX", "KeyG", "KeyT", "KeyB"];

// Keys the player may give: letters, digits, punctuation, numeric keypad, and a few big ones.
const ALLOWED = /^(Key[A-Z]|Digit[1-4]|Numpad([0-9]|Add|Subtract|Multiply|Divide|Decimal)|Space|Tab|ShiftLeft|ShiftRight|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash)$/;
// Already used by the game: moving, recentring the camera. (The arrows, Escape, F1 to F8 and the digits from 5 are not
// among the keys allowed.)
const TAKEN = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyV"]);

export const canBind = (code: string) => ALLOWED.test(code) && !TAKEN.has(code);

// The key given to an action; the one that had it takes the former key of that action.
export function bind(keys: KeyBindings, action: BoundAction, code: string): { keys: KeyBindings; swapped: BoundAction | null } {
  const swapped = KEY_ACTIONS.find((other) => other !== action && keys[other] === code) ?? null;
  return { keys: { ...keys, ...(swapped && { [swapped]: keys[action] }), [action]: code }, swapped };
}

// What the browser kept, if it still makes sense.
export function readKeys(text: string | null): KeyBindings {
  try {
    const kept = JSON.parse(text ?? "") as Partial<KeyBindings> | null;
    const keys = { ...DEFAULT_KEYS };
    for (const action of KEY_ACTIONS) if (typeof kept?.[action] === "string" && canBind(kept[action])) keys[action] = kept[action];
    for (const action of ["potion", "crowd"] as const) {
      if (kept?.[action] || !KEY_ACTIONS.some((other) => other !== action && keys[other] === keys[action])) continue;
      keys[action] = SPARE.find((code) => !Object.values(keys).includes(code)) ?? keys[action];
    }
    // No key for two actions.
    return new Set(Object.values(keys)).size === KEY_ACTIONS.length ? keys : DEFAULT_KEYS;
  } catch {
    return DEFAULT_KEYS;
  }
}

const STORAGE = "arena.keys";
const stored = () => {
  try {
    return window.localStorage.getItem(STORAGE);
  } catch {
    return null;
  }
};
let current = typeof window === "undefined" ? DEFAULT_KEYS : readKeys(stored());
const listeners = new Set<() => void>();

export const keyBindings = () => current;
export const boundAction = (code: string) => KEY_ACTIONS.find((action) => current[action] === code);

export function saveKeys(keys: KeyBindings) {
  current = keys;
  try {
    window.localStorage.setItem(STORAGE, JSON.stringify(keys));
  } catch {
    // Private browsing: kept until the page is closed.
  }
  for (const listener of listeners) listener();
}

export const useKeyBindings = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, keyBindings);
