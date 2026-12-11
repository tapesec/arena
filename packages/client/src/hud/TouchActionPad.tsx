// Boutons de combat au doigt (portage mobile, lot 4, 2026-11-30), à la manière des MOBA sur téléphone : en bas à
// droite, une grosse attaque automatique, les compétences en deux arcs autour d'elle (1 à 4 près du pouce, 5 à 8 et la
// roulade plus loin), et au-dessus l'ennemi suivant (Tab) et lâcher la cible (Échap). Pas de bouton « suivre » : attaquer
// ou lancer une technique de mêlée suit l'ennemi tout seul (voir CombatSystem.stickToEnemy).
// Maquette : https://claude.ai/artifact/MLwJ2GwWV3SpFkjqspp95k
// Remplace la barre d'action sur écran tactile. Hors du calque réduit de l'interface : des boutons à la taille du doigt
// quelle que soit la taille de l'écran. Chaque bouton suit son propre doigt (événements pointer) : un pouce peut rester
// sur le joystick pendant que l'autre lance.
// Compétences : un toucher la lance (au relâché) ; un appui long (LONG_PRESS_MS) montre son infobulle sans la lancer.
// Attaque, roulade et boutons de cible partent dès l'appui.
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { barAbilities, chainStep, chainSteps, getAbility, getClass } from "@arena/shared";
import { abilityStatus } from "../abilityStatus";
import { t } from "../i18n";
import { useHudStore } from "../store";
import { AbilityTooltip } from "./AbilityTooltip";
import { AbilitySlot, RollSlot, useCooldownClock, useShownAbilities } from "./Hotbar";

// Durée d'appui au-delà de laquelle une compétence montre son infobulle au lieu de partir.
const LONG_PRESS_MS = 400;

// Distances au centre de l'attaque (px) et angles (degrés, 180 = à gauche, 270 = au-dessus).
const INNER_RADIUS = 98;
const INNER_ANGLES = [180, 210, 240, 270];
const OUTER_RADIUS = 158;
// Compétences 5 à 8, puis la roulade.
const OUTER_ANGLES = [196, 216, 236, 256, 276];
const UTILITY_RADIUS = 218;
const UTILITY_ANGLES = { next: 240, clear: 258 };

function at(radius: number, degrees: number) {
  const a = (degrees * Math.PI) / 180;
  return { left: `${Math.round(radius * Math.cos(a))}px`, top: `${Math.round(radius * Math.sin(a))}px` };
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
function useAbilityPress(cast: (abilityId: string) => void) {
  const [tooltip, setTooltip] = useState<string | null>(null);
  const press = useRef<{ abilityId: string; pointerId: number; timer: ReturnType<typeof setTimeout>; long: boolean } | null>(null);
  useEffect(() => () => clearTimeout(press.current?.timer), []);
  const handlers = (abilityId: string) => ({
    onPointerDown: (event: ReactPointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (press.current) return;
      const current = {
        abilityId,
        pointerId: event.pointerId,
        long: false,
        timer: setTimeout(() => {
          current.long = true;
          setTooltip(abilityId);
        }, LONG_PRESS_MS),
      };
      press.current = current;
    },
    onPointerUp: (event: ReactPointerEvent) => {
      const current = press.current;
      if (!current || current.pointerId !== event.pointerId) return;
      clearTimeout(current.timer);
      press.current = null;
      setTooltip(null);
      if (!current.long) cast(current.abilityId);
    },
    onPointerCancel: (event: ReactPointerEvent) => {
      const current = press.current;
      if (!current || current.pointerId !== event.pointerId) return;
      clearTimeout(current.timer);
      press.current = null;
      setTooltip(null);
    },
  });
  return { tooltip, handlers };
}

export function TouchActionPad() {
  const self = useHudStore((s) => s.self);
  const target = useHudStore((s) => s.target);
  const hasTarget = !!target;
  const actions = useHudStore((s) => s.actions);
  const now = useCooldownClock();
  const { tooltip, handlers } = useAbilityPress((abilityId) => actions?.castAbility(abilityId));
  const shownAbilities = useShownAbilities();
  const classDef = self ? getClass(self.classId) : undefined;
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
        className={`touch-attack${self.attacking ? " touch-attack-on" : ""}`}
        onPointerDown={press(() => actions?.toggleAttack())}
      >
        <svg aria-hidden="true" viewBox="0 0 36 36">
          <path d="M8 28 L26 10 M26 10 L28 6 L24 8 M6 26 L10 30 M12 22 L14 24" />
          <path d="M28 28 L10 10 M10 10 L8 6 L12 8 M30 26 L26 30 M24 22 L22 24" />
        </svg>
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
      <div className="touch-pad-roll" style={at(OUTER_RADIUS, OUTER_ANGLES[OUTER_ANGLES.length - 1])}>
        <RollSlot now={now} className="slot-touch slot-touch-outer" touch />
      </div>
      <button
        type="button"
        aria-label={t("touch.nextTarget")}
        className="touch-utility touch-next"
        style={at(UTILITY_RADIUS, UTILITY_ANGLES.next)}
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
          style={at(UTILITY_RADIUS, UTILITY_ANGLES.clear)}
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
