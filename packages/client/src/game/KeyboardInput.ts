import { NO_INPUT, type MoveInput } from "@arena/shared";
import { boundAction } from "../keyBindings";
import { useHudStore } from "../store";

// event.code désigne la touche physique, indépendamment de la disposition :
// "KeyW" est la touche Z sur un clavier AZERTY, W sur un QWERTY.
// Z/Q/S/D font courir vers le haut, la gauche, le bas et la droite de l'écran.
const MOVE_BINDINGS: Record<string, keyof MoveInput> = {
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

export type KeyAction =
  | "nextTarget"
  | "clearTarget"
  | "targetSelf"
  | "toggleAttack"
  | "resetCamera"
  | "potion"
  | "crowd"
  | `group${number}`
  | `slot${number}`;

// The other keys (abilities 1 to 4, auto attack, next target) are the player's choice: see keyBindings.ts.
const ACTION_BINDINGS: Record<string, KeyAction> = {
  Escape: "clearTarget",
  KeyV: "resetCamera",
  F1: "targetSelf",
  // F2 à F8 : membres du groupe, dans l'ordre de la fenêtre de groupe.
  ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8].map((n) => [`F${n}`, `group${n - 1}` as KeyAction])),
  // Rangée des chiffres (touches &, é, "… sur un clavier AZERTY) : barre de compétences, 0 pour la dixième.
  ...Object.fromEntries([5, 6, 7, 8, 9].map((n) => [`Digit${n}`, `slot${n}` as KeyAction])),
  Digit0: "slot10",
};

// Keys of the shop: 1 to 8 for its objects (0 to 7), Enter (-1) to be done; null: not one of them.
export function shopKey(code: string): number | null {
  if (code === "Enter" || code === "NumpadEnter") return -1;
  const digit = /^(?:Digit|Numpad)([1-8])$/.exec(code);
  return digit ? Number(digit[1]) - 1 : null;
}

// Suit l'état des touches de déplacement et prévient uniquement quand il change,
// pour ne pas envoyer un message réseau à chaque frame. Les autres touches
// déclenchent des actions ponctuelles.
export class KeyboardInput {
  private state: MoveInput = { ...NO_INPUT };

  constructor(
    private onMoveChange: (input: MoveInput) => void,
    private onAction: (action: KeyAction) => void,
  ) {
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleBlur);
  }

  dispose() {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleBlur);
  }

  private handleKeyDown = (event: KeyboardEvent) => {
    // Typing in a field (the password asked of who watches): the keys are letters. (Not the volume, a slider.)
    if ((event.target as Partial<Element> | null)?.closest?.("input:not([type=range]), textarea")) return;
    // Partie finie, ou salle d'attente : le clavier sert aux boutons de l'écran (Tab, Entrée), plus au personnage.
    const match = useHudStore.getState().match;
    if (match?.phase === "ended" || match?.phase === "classSelect") return;
    // (These are the shop's while it is open: see hud/skirmish/Shop.tsx.)
    if (match?.shop && shopKey(event.code) !== null) return;
    const bound = boundAction(event.code);
    const action = bound ?? ACTION_BINDINGS[event.code];
    if (action) {
      // Sans ça, Tab déplacerait le focus du navigateur.
      event.preventDefault();
      if (!event.repeat) this.onAction(action);
      return;
    }
    // Tab does something in a page, even when it is no key of the game any more.
    if (event.code === "Tab") event.preventDefault();
    if (event.repeat) return;
    this.setMove(event.code, true);
  };

  private handleKeyUp = (event: KeyboardEvent) => {
    this.setMove(event.code, false);
  };

  // Si la fenêtre perd le focus, on ne recevra pas les keyup : on relâche tout.
  private handleBlur = () => {
    this.state = { ...NO_INPUT };
    this.onMoveChange(this.state);
  };

  private setMove(code: string, pressed: boolean) {
    const direction = MOVE_BINDINGS[code];
    if (!direction || this.state[direction] === pressed) return;
    this.state = { ...this.state, [direction]: pressed };
    this.onMoveChange(this.state);
  }
}
