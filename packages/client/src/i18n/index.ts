import { en, type TextKey } from "./en";
import { fr } from "./fr";

export type { TextKey };
export { currentLanguage, setLanguage, type Language } from "./language";
import { keyBindings } from "../keyBindings";
import { currentLanguage, type Language } from "./language";

// Langues proposées par le sélecteur de l'accueil, chacune écrite dans sa propre langue.
export const LANGUAGES: { id: Language; label: string }[] = [
  { id: "en", label: "English" },
  { id: "fr", label: "Français" },
];

const TEXTS: Record<Language, Record<TextKey, string>> = { en, fr };
// Texte dans la langue courante ; {nom} est remplacé par params.nom.
export function t(key: TextKey, params?: Record<string, string | number>): string {
  // Repli sur l'anglais puis sur la clé : un code inconnu (client et serveur de versions différentes) ne plante pas.
  const text = TEXTS[currentLanguage()][key] ?? TEXTS.en[key] ?? key;
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : text;
}

// Nombre décimal à l'écrit : virgule en français, point en anglais.
export function formatDecimal(value: number, digits: number): string {
  const text = value.toFixed(digits);
  return currentLanguage() === "fr" ? text.replace(".", ",") : text;
}

// Titre cité : « … » en français (espaces insécables), “…” en anglais.
export function quote(title: string): string {
  return currentLanguage() === "fr" ? `«\u00a0${title}\u00a0»` : `“${title}”`;
}

// Touches de déplacement (touches physiques, voir KeyboardInput) écrites comme sur le clavier du joueur : la
// disposition réelle quand le navigateur la donne (Chrome, Edge), sinon celle qu'on suppose d'après la langue
// (AZERTY en français, QWERTY en anglais).
type MoveKey = "up" | "down" | "left" | "right";
const MOVE_CODES: Record<MoveKey, string> = { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD" };
const ASSUMED_KEYS: Record<Language, Record<MoveKey, string>> = {
  en: { up: "W", down: "S", left: "A", right: "D" },
  fr: { up: "Z", down: "S", left: "Q", right: "D" },
};
let layoutKeys: Record<MoveKey, string> | null = null;
let layout: Map<string, string> | null = null;

const keyboard = typeof navigator !== "undefined"
  ? (navigator as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard
  : undefined;
keyboard
  ?.getLayoutMap?.()
  .then((map) => {
    layout = map;
    const keys = {} as Record<MoveKey, string>;
    for (const [move, code] of Object.entries(MOVE_CODES) as [MoveKey, string][]) {
      const key = map.get(code);
      if (!key) return;
      keys[move] = key.toUpperCase();
    }
    layoutKeys = keys;
  })
  .catch(() => {
    // Disposition indisponible (page dans une iframe…) : lettres supposées d'après la langue.
  });

export function moveKeys(): Record<MoveKey, string> {
  return layoutKeys ?? ASSUMED_KEYS[currentLanguage()];
}
// Letters whose place differs on an AZERTY keyboard (assumed in French without the layout).
const AZERTY: Record<string, string> = { KeyQ: "A", KeyA: "Q", KeyW: "Z", KeyZ: "W", Semicolon: "M", KeyM: ",", Comma: ";", Period: ":", Slash: "!", BracketLeft: "^", BracketRight: "$", Quote: "Ù", Backquote: "²", Backslash: "*", Minus: ")", Equal: "=", IntlBackslash: "<" };
const QWERTY: Record<string, string> = { Semicolon: ";", Comma: ",", Period: ".", Slash: "/", BracketLeft: "[", BracketRight: "]", Quote: "'", Backquote: "`", Backslash: "\\", Minus: "-", Equal: "=", IntlBackslash: "<" };
const KEYPAD: Record<string, string> = { Add: "+", Subtract: "-", Multiply: "*", Divide: "/", Decimal: ".", Comma: ",", Equal: "=", Enter: "↵" };
const NAMED_KEYS: Record<string, TextKey> = { Space: "key.space", ShiftLeft: "key.shift", ShiftRight: "key.shiftRight", Escape: "tutorial.controls.escapeKey" };

// A physical key (event.code) as written on the player's keyboard.
export function keyLabel(code: string): string {
  const name = NAMED_KEYS[code];
  if (name) return t(name);
  // (A digit, whatever the row gives without Shift.)
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return t("key.numpad", { key: KEYPAD[code.slice(6)] ?? code.slice(6) });
  const written = layout?.get(code) ?? (currentLanguage() === "fr" ? AZERTY : QWERTY)[code] ?? code.replace(/^Key/, "");
  // (Not the ß of a German keyboard: two letters.)
  return written.length === 1 && written.toUpperCase().length === 1 ? written.toUpperCase() : written;
}
// The key of a slot of the ability bar (index from 0): the player's choice for the first four, else its digit.
export function slotLabel(index: number): string {
  const code = (keyBindings() as Record<string, string>)[`slot${index + 1}`];
  return code ? keyLabel(code) : String((index + 1) % 10);
}
export * from "./content";
