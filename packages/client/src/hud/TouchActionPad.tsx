// Boutons de combat au doigt (portage mobile, lot 4, 2026-11-30), à la manière des MOBA sur téléphone : en bas à
// droite, une grosse attaque automatique, les compétences en deux arcs autour d'elle (1 à 4 près du pouce, 5 à 8 plus
// loin), et au-dessus l'ennemi suivant (Tab) et lâcher la cible (Échap). Pas de bouton « suivre » : attaquer
// ou lancer une technique de mêlée suit l'ennemi tout seul (voir CombatSystem.stickToEnemy).
// Maquette : https://claude.ai/artifact/MLwJ2GwWV3SpFkjqspp95k
// Remplace la barre d'action sur écran tactile. Hors du calque réduit de l'interface : des boutons à la taille du doigt
// quelle que soit la taille de l'écran. Chaque bouton suit son propre doigt (événements pointer) : un pouce peut rester
// sur le joystick pendant que l'autre lance.
// Compétences : un toucher la lance (au relâché) ; hors du combat (préparation, tutoriel), un appui long
// (LONG_PRESS_MS) montre son infobulle sans la lancer.
// A skill aimed by the player (the Ice Wall, 2026-12-20): the thumb held on its button and dragged shows where it
// would rise, in the direction of the drag and further for a longer one; lifting it casts it there (a tap casts it
// straight ahead, a few meters away).
// Attaque et boutons de cible partent dès l'appui.
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { barAbilities, chainStep, chainSteps, getAbility } from "@arena/shared";
import type { GameActions } from "../store";
import { abilityStatus } from "../abilityStatus";
import { t } from "../i18n";
import { playedClass, useHudStore } from "../store";
import { AbilityTooltip } from "./AbilityTooltip";
import { AbilitySlot, AttackIcon, useAttackHidden, useCooldownClock, useShownAbilities } from "./Hotbar";

// Durée d'appui au-delà de laquelle une compétence montre son infobulle au lieu de partir.
const LONG_PRESS_MS = 400;

// Distances au centre de l'attaque (px) et angles (degrés, 180 = à gauche, 270 = au-dessus).
const INNER_RADIUS = 98;
// (Times --pad, a pixel except on a tablet in the 3v3 format, see eclipse.css.)
const INNER_ANGLES = [180, 210, 240, 270];
const OUTER_RADIUS = 158;
// Compétences 5 à 8.
const OUTER_ANGLES = [196, 216, 236, 256];
const UTILITY_RADIUS = 218;
const UTILITY_ANGLES = { next: 240, clear: 258 };
// 3v3 format: four abilities, so both fit left of them, near the thumb.
const SKIRMISH_UTILITY = { next: at(160, 175), clear: at(153, 196) };

function at(radius: number, degrees: number) {
  const a = (degrees * Math.PI) / 180;
  const length = (px: number) => `calc(${Math.round(px)} * var(--pad, 1px))`;
  return { left: length(radius * Math.cos(a)), top: length(radius * Math.sin(a)) };
}

// L'appui ne doit ni sélectionner, ni produire de clic souris émulé, ni atteindre le jeu dessous.
function press(action: () => void) {
  return (event: ReactPointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    action();
  };
}

// Appui sur une compétence : toucher = lancer, appui long = infobulle (affichée tant que le doigt reste posé).
// A thumb dragged this far (px) from the button of an aimed skill is aiming it (no tooltip then).
const AIM_DRAG = 14;

interface Press {
  abilityId: string;
  pointerId: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  long: boolean;
  aimed: boolean;
  x: number;
  y: number;
  dragging: boolean;
}

// explain: a long press shows the tooltip. Not in a fight, where a thumb rests on a button by accident: there it casts
// however long it was held.
function useAbilityPress(cast: (abilityId: string) => void, actions: GameActions | null | undefined, explain: boolean) {
  const [tooltip, setTooltip] = useState<string | null>(null);
  const press = useRef<Press | null>(null);
  // The press is over, whatever the reason: the tooltip never outlives it. False if there was none for this pointer.
  const release = (pointerId?: number): Press | null => {
    const current = press.current;
    if (!current || (pointerId !== undefined && current.pointerId !== pointerId)) return null;
    clearTimeout(current.timer);
    press.current = null;
    setTooltip(null);
    return current;
  };
  const cancel = (pointerId?: number) => {
    if (release(pointerId)?.aimed) actions?.aimEnd(false);
  };
  const cancelNow = useRef(cancel);
  cancelNow.current = cancel;
  useEffect(() => () => clearTimeout(press.current?.timer), []);
  useEffect(() => {
    if (explain) return;
    setTooltip(null);
    // A press begun just before the fight casts like the others.
    clearTimeout(press.current?.timer);
    if (press.current) press.current.long = false;
  }, [explain]);
  // Safety net, should the browser never tell that the thumb was lifted (notification, call, other app): no finger left
  // on the screen, or the page left, ends the press.
  useEffect(() => {
    const lifted = (event: TouchEvent) => event.touches.length === 0 && cancelNow.current();
    const left = () => cancelNow.current();
    window.addEventListener("touchend", lifted);
    window.addEventListener("touchcancel", lifted);
    window.addEventListener("blur", left);
    document.addEventListener("visibilitychange", left);
    return () => {
      window.removeEventListener("touchend", lifted);
      window.removeEventListener("touchcancel", lifted);
      window.removeEventListener("blur", left);
      document.removeEventListener("visibilitychange", left);
    };
  }, []);
  const handlers = (abilityId: string) => ({
    onPointerDown: (event: ReactPointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (press.current) return;
      const aimed = !!getAbility(abilityId)?.aimed;
      // The thumb belongs to the button until it is lifted, even once it has left it. Otherwise it belongs to the icon it
      // touched, and the release is lost when that icon changes meanwhile (recharge over, next step of a chain).
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
      const current: Press = { abilityId, pointerId: event.pointerId, aimed, x: event.clientX, y: event.clientY, dragging: false, long: false, timer: undefined };
      if (explain) {
        current.timer = setTimeout(() => {
          current.long = true;
          setTooltip(abilityId);
        }, LONG_PRESS_MS);
      }
      press.current = current;
      if (aimed) actions?.aimStart(abilityId);
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const current = press.current;
      if (!current?.aimed || current.pointerId !== event.pointerId) return;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      if (!current.dragging && Math.hypot(dx, dy) >= AIM_DRAG) {
        current.dragging = true;
        clearTimeout(current.timer);
        setTooltip(null);
      }
      actions?.aimDrag(dx, dy);
    },
    onPointerUp: (event: ReactPointerEvent) => {
      const current = release(event.pointerId);
      if (!current) return;
      // An aimed skill: cast where it was dragged (straight ahead after a tap), not after a long press showing its
      // tooltip.
      if (current.aimed) actions?.aimEnd(current.dragging || !current.long);
      else if (!current.long) cast(current.abilityId);
    },
    // The button went away under the thumb (or lost it): like a cancel. (Also comes after a lift, already handled.)
    onLostPointerCapture: (event: ReactPointerEvent) => cancel(event.pointerId),
    onPointerCancel: (event: ReactPointerEvent) => cancel(event.pointerId),
  });
  return { tooltip, handlers };
}

export function TouchActionPad() {
  const self = useHudStore((s) => s.self);
  const target = useHudStore((s) => s.target);
  const hasTarget = !!target;
  const skirmish = useHudStore((s) => s.skirmish);
  const actions = useHudStore((s) => s.actions);
  const now = useCooldownClock();
  const explain = useHudStore((s) => s.training || s.match?.phase !== "fighting");
  const { tooltip, handlers } = useAbilityPress((abilityId) => actions?.castAbility(abilityId), actions, explain);
  const shownAbilities = useShownAbilities();
  const attackHidden = useAttackHidden();
  const classDef = self ? playedClass(self.classId) : undefined;
  // Classe posée sur <html> tant que les boutons sont affichés (styles.css : le son monte en haut à droite). Pas de
  // sélecteur :has, absent avant iOS 15.4.
  const shown = !!self && !!classDef;
  useEffect(() => {
    if (!shown) return;
    document.documentElement.classList.add("touch-pad-shown");
    return () => document.documentElement.classList.remove("touch-pad-shown");
  }, [shown]);
  if (!self || !classDef) return null;
  const abilities = barAbilities(classDef);
  // Comme sur la barre : l'étape de l'enchaînement que montre la case, et la chaîne entière.
  const tooltipAbility = tooltip ? getAbility(chainStep(classDef.abilities, tooltip, self.comboAbility)) : undefined;
  const tooltipChain = tooltip ? chainSteps(classDef.abilities, tooltip) : undefined;

  return (
    <div className="touch-pad">
      {tooltipAbility && (
        <div className="touch-tooltip">
          <AbilityTooltip ability={tooltipAbility} self={self} reason={abilityStatus(tooltipAbility, self, target).reason} chain={tooltipChain} />
        </div>
      )}
      <button
        type="button"
        aria-label={t("touch.attack")}
        aria-pressed={self.attacking}
        className={`touch-attack${self.attacking ? " touch-attack-on" : ""}${attackHidden ? " slot-hidden" : ""}`}
        onPointerDown={press(() => actions?.toggleAttack())}
      >
        <AttackIcon classId={self.classId} className="touch-attack-icon" />
      </button>
      {abilities.map((abilityId, index) => {
        const inner = index < INNER_ANGLES.length;
        const position = inner ? at(INNER_RADIUS, INNER_ANGLES[index]) : at(OUTER_RADIUS, OUTER_ANGLES[index - INNER_ANGLES.length]);
        return (
          <AbilitySlot
            key={abilityId}
            abilityId={abilityId}
            index={index}
            now={now}
            className={`slot-touch${inner ? "" : " slot-touch-outer"}${shownAbilities && !shownAbilities.has(abilityId) ? " slot-hidden" : ""}`}
            style={position}
            {...handlers(abilityId)}
          />
        );
      })}
      <button
        type="button"
        aria-label={t("touch.nextTarget")}
        className="touch-utility touch-next"
        style={skirmish ? SKIRMISH_UTILITY.next : at(UTILITY_RADIUS, UTILITY_ANGLES.next)}
        onPointerDown={press(() => actions?.nextTarget())}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="5" />
          <path d="M12 2 V6 M12 18 V22 M2 12 H6 M18 12 H22" />
        </svg>
      </button>
      {hasTarget && (
        <button
          type="button"
          aria-label={t("touch.clearTarget")}
          className="touch-utility touch-small"
          style={skirmish ? SKIRMISH_UTILITY.clear : at(UTILITY_RADIUS, UTILITY_ANGLES.clear)}
          onPointerDown={press(() => actions?.clearTarget())}
        >
          <svg aria-hidden="true" viewBox="0 0 14 14">
            <path d="M3 3 L11 11 M11 3 L3 11" />
          </svg>
        </button>
      )}
    </div>
  );
}

// Bouton des ordres aux bots (sous la minicarte), en combat et vivant : l'appui ouvre la roue des ordres (voir
// OrderWheel.openTouch).
export function TouchOrderButton() {
  const fighting = useHudStore((s) => s.match?.phase === "fighting" && !!s.self && s.self.hp > 0);
  const actions = useHudStore((s) => s.actions);
  if (!fighting) return null;
  return (
    <button
      type="button"
      aria-label={t("touch.orders")}
      className="touch-orders"
      onPointerDown={(event) => {
        event.preventDefault();
        actions?.openOrderWheel(event.pointerId, event.clientX, event.clientY);
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M5 21 V4 M5 4 H17 L14.5 8 L17 12 H5" />
      </svg>
    </button>
  );
}
