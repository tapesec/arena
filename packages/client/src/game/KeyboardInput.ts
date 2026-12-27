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

// Movement direction of a physical key (event.code), if it is one (tutorial: each key to press once).
export function moveKeyOf(code: string): "up" | "down" | "left" | "right" | undefined {
  return MOVE_BINDINGS[code] as "up" | "down" | "left" | "right" | undefined;
}

export type KeyAction =
  | "nextTarget"
  | "clearTarget"
  | "targetSelf"
  | "toggleAttack"
  | "resetCamera"
  | `group${number}`
  | `slot${number}`;

// The other keys (abilities 1 to 4, auto attack, next target, order wheel) are the player's choice: see keyBindings.ts.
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
    // Partie finie, ou salle d'attente : le clavier sert aux boutons de l'écran (Tab, Entrée), plus au personnage.
    const phase = useHudStore.getState().match?.phase;
    if (phase === "ended" || (phase === "classSelect" && !useHudStore.getState().tutorialOpen)) return;
    const bound = boundAction(event.code);
    // (The wheel listens to its own key, see OrderWheel.)
    const action = bound === "orderWheel" ? undefined : (bound ?? ACTION_BINDINGS[event.code]);
    // Didacticiel ouvert : flèches, Échap et Entrée sont à lui, le personnage ne bouge plus. Les touches du jeu restent
    // retenues pour le navigateur (Tab ne sort pas du didacticiel, F5 ne recharge pas la page…). Les relâchements de
    // touche passent toujours (handleKeyUp) : rien ne reste enfoncé.
    if (useHudStore.getState().tutorialOpen) {
      if ((action || bound) && event.key !== "Escape") event.preventDefault();
      return;
    }
    if (action) {
      // Sans ça, Tab déplacerait le focus du navigateur.
      event.preventDefault();
      if (!event.repeat) this.onAction(action);
      return;
    }
    // Space and Tab do something in a page (Tab even when it is no key of the game any more).
    if (bound || event.code === "Tab") event.preventDefault();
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
