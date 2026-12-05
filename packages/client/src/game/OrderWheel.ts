import type { OrderId } from "@arena/shared";
import { useHudStore, type OrderWheelFrame } from "../store";

// Trou au centre de la roue (rayon en pixels) : la souris n'y pointe aucun ordre, relâcher la molette ne donne rien.
export const WHEEL_INNER = 50;

// Case de la roue pointée par la souris, décalée de (dx, dy) pixels par rapport au centre : la case 0 est en haut, les
// suivantes dans le sens des aiguilles d'une montre. null au centre.
export function wheelSlot(dx: number, dy: number, count: number): number | null {
  if (Math.hypot(dx, dy) < WHEEL_INNER) return null;
  // Angle depuis le haut de l'écran, croissant dans le sens horaire (l'axe y de l'écran pointe vers le bas).
  const angle = Math.atan2(dx, -dy);
  const slot = Math.round(angle / ((2 * Math.PI) / count));
  return ((slot % count) + count) % count;
}

// Touche qui ouvre aussi la roue, tant qu'elle est tenue (sans souris : pavé tactile d'un portable).
const WHEEL_KEY = "KeyT";

// Au doigt (voir openTouch) : rayon de la roue avec ses textes (px, avant réduction), pour la faire tenir dans l'écran.
const WHEEL_EXTENT = 250;
// Déplacement du doigt (px à l'écran) en dessous duquel un appui sur le bouton est un simple toucher.
const TAP_SLOP = 12;

// Roue des ordres aux bots : molette enfoncée (ou touche T tenue), elle s'ouvre là où est la souris ; on pointe un
// ordre et on relâche pour le donner. L'interface (App.tsx) l'affiche d'après le store.
export class OrderWheel {
  private pointerId: number | null = null;
  // Roue ouverte au clavier (T tenue) : le pointeur la parcourt sans bouton enfoncé.
  private keyHeld = false;
  // Dernière position connue du pointeur sur le canvas (là où s'ouvre la roue au clavier).
  private lastPointer: { x: number; y: number } | null = null;
  // Position de la souris par rapport au centre de la roue.
  private lastOffset = { dx: 0, dy: 0 };
  // Roue ouverte au doigt (bouton des ordres) : doigt qui la tient, point de départ, réduction de la roue, et
  // « released » une fois le doigt levé sans avoir glissé (la roue reste ouverte, on touche l'ordre voulu).
  private touch: { pointerId: number; x: number; y: number; scale: number; released: boolean } | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    // Ordres de la roue, ou null si elle ne peut pas s'ouvrir (pas en combat, mort…).
    private items: () => OrderWheelFrame["items"] | null,
    private send: (order: OrderId) => void,
  ) {
    canvas.addEventListener("pointerdown", this.handleDown);
    canvas.addEventListener("pointermove", this.handleMove);
    canvas.addEventListener("pointerup", this.handleUp);
    canvas.addEventListener("pointercancel", this.close);
    // Clic molette : pas de défilement automatique du navigateur.
    canvas.addEventListener("mousedown", this.preventMiddle);
    window.addEventListener("blur", this.close);
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
  }

  dispose() {
    this.canvas.removeEventListener("pointerdown", this.handleDown);
    this.canvas.removeEventListener("pointermove", this.handleMove);
    this.canvas.removeEventListener("pointerup", this.handleUp);
    this.canvas.removeEventListener("pointercancel", this.close);
    this.canvas.removeEventListener("mousedown", this.preventMiddle);
    window.removeEventListener("blur", this.close);
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    this.close();
  }

  // Écran tactile : appui sur le bouton des ordres. La roue s'ouvre au milieu de l'écran, réduite pour y tenir ; on glisse
  // le doigt dans la direction de l'ordre et on le lève pour le donner. Levé sans glisser : la roue reste ouverte, un
  // toucher sur un ordre le donne, ailleurs la ferme.
  openTouch(pointerId: number, x: number, y: number) {
    if (this.touch || this.pointerId !== null || this.keyHeld) return;
    const items = this.items();
    if (!items) return;
    const scale = Math.min(1, (window.innerHeight - 24) / 2 / WHEEL_EXTENT);
    this.touch = { pointerId, x, y, scale, released: false };
    this.lastOffset = { dx: 0, dy: 0 };
    window.addEventListener("pointermove", this.handleTouchMove);
    window.addEventListener("pointerup", this.handleTouchUp);
    window.addEventListener("pointercancel", this.close);
    useHudStore.getState().setOrderWheel({ x: window.innerWidth / 2, y: window.innerHeight / 2, items, selected: null, scale });
  }

  private handleTouchMove = (event: PointerEvent) => {
    const touch = this.touch;
    if (!touch || touch.released || event.pointerId !== touch.pointerId) return;
    this.refresh((event.clientX - touch.x) / touch.scale, (event.clientY - touch.y) / touch.scale);
  };

  private handleTouchUp = (event: PointerEvent) => {
    const touch = this.touch;
    if (!touch || touch.released || event.pointerId !== touch.pointerId) return;
    const wheel = useHudStore.getState().orderWheel;
    if (wheel && wheel.selected !== null) {
      const order = wheel.items[wheel.selected].id;
      this.close();
      this.send(order);
    } else if (Math.hypot(event.clientX - touch.x, event.clientY - touch.y) < TAP_SLOP) {
      touch.released = true;
      // Le toucher suivant, où qu'il soit, est pour la roue (pas pour le jeu ni l'interface dessous).
      window.addEventListener("pointerdown", this.handleTouchPick, true);
    } else {
      this.close();
    }
  };

  private handleTouchPick = (event: PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const wheel = useHudStore.getState().orderWheel;
    const scale = this.touch?.scale ?? 1;
    const items = this.items();
    const slot = wheel && items ? wheelSlot((event.clientX - wheel.x) / scale, (event.clientY - wheel.y) / scale, items.length) : null;
    const order = slot !== null && items![slot].enabled ? items![slot].id : null;
    this.close();
    if (order) this.send(order);
  };

  // T tenue : la roue s'ouvre au pointeur (au centre de l'écran s'il n'est pas encore passé sur le jeu).
  private handleKeyDown = (event: KeyboardEvent) => {
    if (event.code !== WHEEL_KEY || event.repeat || this.keyHeld || this.pointerId !== null) return;
    // Pas pendant la saisie d'un texte, ni quand le didacticiel est ouvert.
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || useHudStore.getState().tutorialOpen) return;
    const items = this.items();
    if (!items) return;
    const rect = this.canvas.getBoundingClientRect();
    const at = this.lastPointer ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    this.keyHeld = true;
    this.lastOffset = { dx: 0, dy: 0 };
    useHudStore.getState().setOrderWheel({ x: at.x, y: at.y, items, selected: null });
  };

  private handleKeyUp = (event: KeyboardEvent) => {
    if (event.code !== WHEEL_KEY || !this.keyHeld) return;
    const wheel = useHudStore.getState().orderWheel;
    const order = wheel && wheel.selected !== null ? wheel.items[wheel.selected].id : null;
    this.close();
    if (order) this.send(order);
  };

  private handleDown = (event: PointerEvent) => {
    if (event.button !== 1) return;
    event.preventDefault();
    const items = this.items();
    if (!items) return;
    this.pointerId = event.pointerId;
    this.lastOffset = { dx: 0, dy: 0 };
    this.canvas.setPointerCapture(event.pointerId);
    useHudStore.getState().setOrderWheel({ x: event.clientX, y: event.clientY, items, selected: null });
  };

  private handleMove = (event: PointerEvent) => {
    this.lastPointer = { x: event.clientX, y: event.clientY };
    // Roue ouverte au clavier : le pointeur la parcourt sans bouton.
    if (this.keyHeld) {
      const wheel = useHudStore.getState().orderWheel;
      if (wheel) this.refresh(event.clientX - wheel.x, event.clientY - wheel.y);
      return;
    }
    // Molette enfoncée ou relâchée pendant qu'un autre bouton est tenu (clic droit pour s'orienter) : le navigateur
    // ne signale qu'un déplacement, avec le bouton qui a changé.
    if (event.button === 1) {
      if (event.buttons & 4) this.handleDown(event);
      else this.handleUp(event);
      return;
    }
    const wheel = useHudStore.getState().orderWheel;
    if (!wheel || event.pointerId !== this.pointerId) return;
    this.refresh(event.clientX - wheel.x, event.clientY - wheel.y);
  };

  // Recalcule les ordres possibles (la situation change pendant que la roue est ouverte : un soin, une cible qui
  // meurt…) et l'ordre pointé ; la roue se ferme si elle ne peut plus être ouverte (mort, fin du combat).
  private refresh(dx: number, dy: number) {
    const wheel = useHudStore.getState().orderWheel;
    if (!wheel) return;
    const items = this.items();
    if (!items) return this.close();
    const slot = wheelSlot(dx, dy, items.length);
    const selected = slot !== null && items[slot].enabled ? slot : null;
    const changed = selected !== wheel.selected || items.length !== wheel.items.length || items.some((item, i) => item.id !== wheel.items[i]?.id || item.enabled !== wheel.items[i]?.enabled || item.label !== wheel.items[i]?.label || item.recipient !== wheel.items[i]?.recipient);
    if (changed) useHudStore.getState().setOrderWheel({ ...wheel, items, selected });
    this.lastOffset = { dx, dy };
  }

  // Appelé à chaque image par le jeu : la roue suit la situation même si la souris ne bouge pas.
  update() {
    if (this.pointerId !== null || this.keyHeld || this.touch) this.refresh(this.lastOffset.dx, this.lastOffset.dy);
  };

  private handleUp = (event: PointerEvent) => {
    if (event.button !== 1 || event.pointerId !== this.pointerId) return;
    const wheel = useHudStore.getState().orderWheel;
    const order = wheel && wheel.selected !== null ? wheel.items[wheel.selected].id : null;
    this.close();
    if (order) this.send(order);
  };

  // La capture du pointeur se relâche d'elle-même quand plus aucun bouton n'est tenu (le clic droit peut en avoir
  // encore besoin).
  private close = () => {
    this.pointerId = null;
    this.keyHeld = false;
    if (this.touch) {
      this.touch = null;
      window.removeEventListener("pointermove", this.handleTouchMove);
      window.removeEventListener("pointerup", this.handleTouchUp);
      window.removeEventListener("pointercancel", this.close);
      window.removeEventListener("pointerdown", this.handleTouchPick, true);
    }
    if (useHudStore.getState().orderWheel) useHudStore.getState().setOrderWheel(null);
  };

  private preventMiddle = (event: MouseEvent) => {
    if (event.button === 1) event.preventDefault();
  };
}
