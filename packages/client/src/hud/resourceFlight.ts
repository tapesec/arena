import { CONTROL_RULES } from "@arena/shared";

// Ressource ramassée par son camp (2026-12-02) : quelques soleils (l'Aube) ou lunes (le Crépuscule) jaillissent de
// l'endroit du ramassage et filent jusqu'à l'icône de son compteur (barre du haut, voir ControlBar), qui pulse à chaque
// arrivée ; « +N » (pickupValue) s'affiche à côté à la dernière. Montre que la ressource sert à faire monter la jauge.

const SUN = "☀";
const MOON = "☾";
const COUNT = 5;
const DURATION_MS = 650;
const STAGGER_MS = 70;

// x, y : point de départ à l'écran (pixels CSS de la page).
export function flyToScore(x: number, y: number, camp: number) {
  const target = document.querySelector<HTMLElement>(".control-res.control-ally");
  const icon = target?.querySelector<HTMLElement>(".control-res-icon");
  if (!target || !icon) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rect = icon.getBoundingClientRect();
  const tx = rect.left + rect.width / 2 - x;
  const ty = rect.top + rect.height / 2 - y;
  const count = reduced ? 1 : COUNT;
  for (let i = 0; i < count; i++) {
    const el = document.createElement("span");
    el.className = `resource-flight resource-flight-${camp === 1 ? "moon" : "sun"}`;
    el.textContent = camp === 1 ? MOON : SUN;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    document.body.append(el);
    // Jaillit en gerbe autour du point de ramassage, puis file vers le compteur.
    const angle = -Math.PI / 2 + (i - (count - 1) / 2) * 0.55;
    const burst = reduced ? 0 : 34;
    const bx = Math.cos(angle) * burst;
    const by = Math.sin(angle) * burst;
    const last = i === count - 1;
    const animation = el.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0 },
        { transform: `translate(calc(-50% + ${bx}px), calc(-50% + ${by}px)) scale(1.25)`, opacity: 1, offset: 0.28 },
        { transform: `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(0.75)`, opacity: 0.9 },
      ],
      { duration: DURATION_MS, delay: i * STAGGER_MS, easing: "cubic-bezier(0.45, 0, 0.7, 1)", fill: "forwards" },
    );
    animation.onfinish = () => {
      el.remove();
      pulse(target);
      if (last) gainText(target);
    };
  }
}

// Le compteur grossit et brille un instant (relancé à chaque arrivée).
function pulse(target: HTMLElement) {
  target.classList.remove("control-res-gain");
  void target.offsetWidth;
  target.classList.add("control-res-gain");
}

function gainText(target: HTMLElement) {
  const value = target.querySelector<HTMLElement>(".control-res-value") ?? target;
  const rect = value.getBoundingClientRect();
  const el = document.createElement("span");
  el.className = "resource-gain-text";
  el.textContent = `+${CONTROL_RULES.pickupValue}`;
  el.style.left = `${rect.left + rect.width / 2}px`;
  el.style.top = `${rect.bottom + 2}px`;
  document.body.append(el);
  el.animate(
    [
      { transform: "translate(-50%, 0)", opacity: 0 },
      { transform: "translate(-50%, 4px)", opacity: 1, offset: 0.2 },
      { transform: "translate(-50%, 18px)", opacity: 0 },
    ],
    { duration: 1100, easing: "ease-out", fill: "forwards" },
  ).onfinish = () => el.remove();
}
