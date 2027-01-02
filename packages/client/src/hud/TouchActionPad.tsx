// Boutons de combat au doigt (portage mobile, lot 4, 2026-11-30), à la manière des MOBA sur téléphone : en bas à
// droite, une grosse attaque automatique, les compétences en deux arcs autour d'elle (1 à 4 près du pouce, 5 à 8 plus
// loin). Pas de bouton « suivre » : attaquer ou lancer une technique de mêlée suit l'ennemi tout seul (voir CombatSystem.stickToEnemy).
// Maquette : https://claude.ai/artifact/MLwJ2GwWV3SpFkjqspp95k
// Remplace la barre d'action sur écran tactile. Hors du calque réduit de l'interface : des boutons à la taille du doigt
// quelle que soit la taille de l'écran. Chaque bouton suit son propre doigt (événements pointer) : un pouce peut rester
// sur le joystick pendant que l'autre lance.
// Compétences : un toucher la lance (au relâché) ; hors du combat (préparation), un appui long
// (LONG_PRESS_MS) montre son infobulle sans la lancer.
// A skill aimed by the player (the Ice Wall, 2026-12-20): the thumb held on its button and dragged shows where it
// would rise, in the direction of the drag and further for a longer one; lifting it casts it there (a tap casts it
// straight ahead, a few meters away).
// The attack (2027-01-02): a press strikes, never stops; the thumb dragged from it points at the enemy to target (it took
// the place of the two target buttons).
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { barAbilities, chainStep, chainSteps, getAbility } from "@arena/shared";
import type { GameActions } from "../store";
import { abilityStatus } from "../abilityStatus";
import { t } from "../i18n";
import { playedClass, useHudStore } from "../store";
import { whenNoFinger } from "../touch";
import { AbilityTooltip } from "./AbilityTooltip";
import { AbilitySlot, attackClass, AttackIcon, useCooldownClock } from "./Hotbar";
import { HeldObjects } from "./skirmish/Held";

// Durée d'appui au-delà de laquelle une compétence montre son infobulle au lieu de partir.
const LONG_PRESS_MS = 400;

// Distances au centre de l'attaque (px) et angles (degrés, 180 = à gauche, 270 = au-dessus).
const INNER_RADIUS = 98;
// (Times --pad, a pixel except on a tablet, see eclipse.css.)
const INNER_ANGLES = [180, 210, 240, 270];
const OUTER_RADIUS = 158;
// Compétences 5 à 8.
const OUTER_ANGLES = [196, 216, 236, 256];

function at(radius: number, degrees: number) {
  const a = (degrees * Math.PI) / 180;
  const length = (px: number) => `calc(${Math.round(px)} * var(--pad, 1px))`;
  return { left: length(radius * Math.cos(a)), top: length(radius * Math.sin(a)) };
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
    const current = release(pointerId);
    if (current?.aimed) actions?.aimEnd(current.abilityId, false);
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
  useEffect(() => whenNoFinger(() => cancelNow.current()), []);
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
      actions?.aimDrag(current.abilityId, dx, dy);
    },
    onPointerUp: (event: ReactPointerEvent) => {
      const current = release(event.pointerId);
      if (!current) return;
      // An aimed skill: cast where it was dragged (straight ahead after a tap), not after a long press showing its
      // tooltip.
      if (current.aimed) actions?.aimEnd(current.abilityId, current.dragging || !current.long);
      else if (!current.long) cast(current.abilityId);
    },
    // The button went away under the thumb (or lost it): like a cancel. (Also comes after a lift, already handled.)
    onLostPointerCapture: (event: ReactPointerEvent) => cancel(event.pointerId),
    onPointerCancel: (event: ReactPointerEvent) => cancel(event.pointerId),
  });
  return { tooltip, handlers };
}

// The attack button: see Game.attackStart. The pointer events keep the game beneath from getting the press.
function useAttackPress(actions: GameActions | null | undefined) {
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const end = (event: ReactPointerEvent | null, lifted: boolean) => {
    if (!press.current || (event && event.pointerId !== press.current.id)) return;
    press.current = null;
    actions?.attackEnd(lifted);
  };
  const giveUp = useRef(() => {});
  giveUp.current = () => end(null, false);
  // (The pad may also go away under the thumb: the shop opens.)
  useEffect(() => {
    const stop = whenNoFinger(() => giveUp.current());
    return () => {
      stop();
      giveUp.current();
    };
  }, []);
  return {
    onPointerDown: (event: ReactPointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (press.current) return;
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
      press.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      actions?.attackStart();
    },
    onPointerMove: (event: ReactPointerEvent) => {
      if (press.current?.id === event.pointerId) actions?.attackDrag(event.clientX - press.current.x, event.clientY - press.current.y);
    },
    onPointerUp: (event: ReactPointerEvent) => end(event, true),
    onLostPointerCapture: (event: ReactPointerEvent) => end(event, false),
    onPointerCancel: (event: ReactPointerEvent) => end(event, false),
  };
}

export function TouchActionPad() {
  const self = useHudStore((s) => s.self);
  const target = useHudStore((s) => s.target);
  const actions = useHudStore((s) => s.actions);
  const now = useCooldownClock();
  const explain = useHudStore((s) => s.match?.phase !== "fighting");
  const { tooltip, handlers } = useAbilityPress((abilityId) => actions?.castAbility(abilityId), actions, explain);
  const attackHandlers = useAttackPress(actions);
  const classDef = self ? playedClass(self.classId) : undefined;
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
        className={`touch-attack${attackClass(self, "touch-attack-on")}`}
        {...attackHandlers}
      >
        <AttackIcon classId={self.classId} className="touch-attack-icon" />
      </button>
      <HeldObjects />
      {abilities.map((abilityId, index) => {
        const inner = index < INNER_ANGLES.length;
        const position = inner ? at(INNER_RADIUS, INNER_ANGLES[index]) : at(OUTER_RADIUS, OUTER_ANGLES[index - INNER_ANGLES.length]);
        return (
          <AbilitySlot
            key={abilityId}
            abilityId={abilityId}
            index={index}
            now={now}
            className={`slot-touch${inner ? "" : " slot-touch-outer"}`}
            style={position}
            {...handlers(abilityId)}
          />
        );
      })}
    </div>
  );
}
