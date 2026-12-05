// Joystick flottant des écrans tactiles (portage mobile, façon Wild Rift) : la zone couvre la moitié gauche de l'écran,
// le joystick apparaît sous le pouce là où il se pose, et la manette suit le doigt dans un rayon de RADIUS pixels.
// Au repos, un joystick estompé montre où poser le pouce.
// La direction est donnée dans le repère de l'écran (x vers la droite, y vers le haut), de longueur 1 au bord du rayon ;
// null quand le pouce est levé ou reste dans la zone morte.
// Un toucher bref (TAP_MS) qui reste dans la zone morte n'est pas un mouvement : il est rendu au jeu (onTap) pour cibler
// le personnage touché là où le doigt s'est posé, comme sur le reste de l'écran. Un appui qui a fait bouger le
// personnage, ou qui dure, ne cible jamais.

const RADIUS = 56;
// En dessous de cette part du rayon, le personnage ne bouge pas (pouce posé sans intention de bouger).
const DEAD_ZONE = 0.2;
const TAP_MS = 300;

export interface StickVector {
  x: number;
  y: number;
}

export class TouchJoystick {
  private zone: HTMLDivElement;
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private pointerId: number | null = null;
  private origin = { x: 0, y: 0 };
  private downAt = 0;
  private down = { x: 0, y: 0 };
  // L'appui a fait bouger le personnage (sorti de la zone morte) : ce n'est plus un toucher.
  private moved = false;
  private vector: StickVector | null = null;

  constructor(
    parent: HTMLElement,
    private onChange: (vector: StickVector | null) => void,
    private onTap: (clientX: number, clientY: number) => void,
  ) {
    this.zone = document.createElement("div");
    this.zone.className = "joystick-zone";
    this.base = document.createElement("div");
    this.base.className = "joystick-base";
    this.knob = document.createElement("div");
    this.knob.className = "joystick-knob";
    this.base.appendChild(this.knob);
    this.zone.appendChild(this.base);
    parent.appendChild(this.zone);

    this.zone.addEventListener("pointerdown", this.handleDown);
    this.zone.addEventListener("pointermove", this.handleMove);
    this.zone.addEventListener("pointerup", this.handleUp);
    this.zone.addEventListener("pointercancel", this.handleUp);
    this.zone.addEventListener("lostpointercapture", this.handleUp);
  }

  get current(): StickVector | null {
    return this.vector;
  }

  dispose() {
    this.zone.remove();
  }

  private handleDown = (event: PointerEvent) => {
    if (this.pointerId !== null) return;
    event.preventDefault();
    this.pointerId = event.pointerId;
    // Le doigt qui sort de la zone continue de piloter le joystick.
    try {
      this.zone.setPointerCapture(event.pointerId);
    } catch {
      // Pointeur déjà relâché : le pointerup suivra.
    }
    const rect = this.zone.getBoundingClientRect();
    this.origin = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    this.downAt = performance.now();
    this.down = { x: event.clientX, y: event.clientY };
    this.moved = false;
    this.base.style.left = `${this.origin.x}px`;
    this.base.style.top = `${this.origin.y}px`;
    this.base.classList.add("joystick-active");
    this.update(event);
  };

  private handleMove = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    this.update(event);
  };

  private handleUp = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    this.pointerId = null;
    // Le relâché compte aussi : le navigateur peut n'envoyer aucun pointermove entre l'appui et le relâché.
    const lift = Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y);
    const tap = event.type === "pointerup" && !this.moved && lift < DEAD_ZONE * RADIUS && performance.now() - this.downAt <= TAP_MS;
    // Retour à la place de repos (définie par le CSS).
    this.base.style.left = "";
    this.base.style.top = "";
    this.base.classList.remove("joystick-active");
    this.knob.style.transform = "";
    this.set(null);
    if (tap) this.onTap(this.down.x, this.down.y);
  };

  private update(event: PointerEvent) {
    const rect = this.zone.getBoundingClientRect();
    const dx = event.clientX - rect.left - this.origin.x;
    const dy = event.clientY - rect.top - this.origin.y;
    const length = Math.hypot(dx, dy);
    const k = length > RADIUS ? RADIUS / length : 1;
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    const amount = Math.min(1, length / RADIUS);
    this.set(amount < DEAD_ZONE ? null : { x: dx / length, y: -dy / length });
  }

  private set(vector: StickVector | null) {
    if (vector) this.moved = true;
    const same = vector === this.vector || (vector && this.vector && vector.x === this.vector.x && vector.y === this.vector.y);
    if (same) return;
    this.vector = vector;
    this.onChange(vector);
  }
}
