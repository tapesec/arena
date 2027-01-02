// Barre d'action : compétences, recharges.
import { type CSSProperties, type HTMLAttributes, useEffect, useState } from "react";
import {
  COMBO_WINDOW,
  REACTIVE_WINDOW,
  barAbilities,
  chainStep,
  chainSteps,
  chargesLeft,
  storeReadyAt,
  trapOf,
  getAbility,
  leavesImage,
} from "@arena/shared";
import { abilityColor, abilityIcon } from "../abilityBar";
import { abilityStatus } from "../abilityStatus";
import { keyLabel, slotLabel, t } from "../i18n";
import { useKeyBindings } from "../keyBindings";
import { playedClass, useHudStore } from "../store";
import { ATTACK_SWORDS_SVG } from "../attackIcon";
import { abilityPicture, attackPictureId } from "../pictures";
import { AbilityTooltip } from "./AbilityTooltip";

// Barre d'action : une case par compétence, avec son icône (couleur de son école), sa touche, sa recharge en cadran
// et son état (utilisable, hors de portée, mauvaise position…). Survol : infobulle ; clic : lancer.
export function Hotbar() {
  const self = useHudStore((s) => s.self);
  const actions = useHudStore((s) => s.actions);
  const now = useCooldownClock();
  const [hovered, setHovered] = useState<string | null>(null);
  const classDef = self ? playedClass(self.classId) : undefined;
  if (!self || !classDef) return null;

  return (
    <div className="hotbar">
      <AttackSlot classId={self.classId} self={self} onClick={() => actions?.attack()} />
      {barAbilities(classDef).map((abilityId, index) => (
        <AbilitySlot
          key={abilityId}
          abilityId={abilityId}
          index={index}
          now={now}
          tooltip={hovered === abilityId}
          onMouseEnter={() => setHovered(abilityId)}
          onMouseLeave={() => setHovered((h) => (h === abilityId ? null : h))}
          onClick={() => actions?.castAbility(abilityId)}
        />
      ))}
    </div>
  );
}

// Auto attack on: lit. Holding itself back (see attackHeld): a pause sign over it, dimmed.
export const attackClass = (self: { attacking: boolean; attackHeld: boolean }, on: string) => (!self.attacking ? "" : self.attackHeld ? " attack-held" : ` ${on}`);

// Auto attack (R), left of the abilities: lit while it is on, so it reads apart from a mere target.
function AttackSlot({ classId, self, onClick }: { classId: string; self: { attacking: boolean; attackHeld: boolean }; onClick: () => void }) {
  const key = keyLabel(useKeyBindings().toggleAttack);
  return (
    <div
      role="button"
      aria-pressed={self.attacking}
      aria-label={t("touch.attack")}
      title={`${t("touch.attack")} (${key})`}
      className={`slot slot-attack${attackClass(self, "slot-attack-on")}`}
      onClick={onClick}
    >
      <AttackIcon classId={classId} className="slot-icon" />
      <span className="slot-key">{key}</span>
    </div>
  );
}

// Icon of an ability: painted, or a drawing in the colour of its school when it has no picture.
function AbilityIcon({ abilityId, svg, className }: { abilityId: string; svg: string; className: string }) {
  const picture = abilityPicture(abilityId);
  if (!picture) return <span className={className} dangerouslySetInnerHTML={{ __html: svg }} />;
  return (
    <span className={className}>
      <img className="ec-ability" src={picture} alt="" draggable={false} />
    </span>
  );
}

export function AttackIcon({ classId, className }: { classId: string; className: string }) {
  const camp = useHudStore((s) => s.match?.camp ?? 0);
  return <AbilityIcon abilityId={attackPictureId(classId, camp)} svg={ATTACK_SWORDS_SVG} className={className} />;
}

// Case d'une compétence : icône (couleur de son école), touche, recharge en cadran, état. Reprise par les boutons
// ronds du tactile (voir TouchActionPad), avec className et style en plus.
export function AbilitySlot({
  abilityId,
  index,
  now,
  tooltip = false,
  className,
  style,
  ...handlers
}: {
  abilityId: string;
  index: number;
  now: number;
  tooltip?: boolean;
  className?: string;
  style?: CSSProperties;
} & Pick<HTMLAttributes<HTMLDivElement>, "onClick" | "onPointerDown" | "onMouseEnter" | "onMouseLeave" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture">) {
  const self = useHudStore((s) => s.self);
  const target = useHudStore((s) => s.target);
  const cooldownEnds = useHudStore((s) => s.cooldownEnds);
  const cooldownDurations = useHudStore((s) => s.cooldownDurations);
  const shared = useHudStore((s) => s.cooldownShared[abilityId]);
  const chargesReady = useHudStore((s) => s.chargesReady[abilityId]);
  const camp = useHudStore((s) => s.match?.camp ?? 0);
  const wellTimed = useHudStore((s) => s.wellTimed);
  useKeyBindings();
  if (!self) return null;
  // Chaîne sur un bouton : la case montre l'étape suivante de l'enchaînement quand la précédente vient de porter sur
  // la cible (voir chainStep) ; l'appui envoie toujours la case, le serveur choisit l'étape.
  const classAbilities = playedClass(self.classId)?.abilities ?? [];
  const shownId = chainStep(classAbilities, abilityId, self.comboAbility);
  const ability = getAbility(shownId);
  if (!ability) return null;
  const chain = chainSteps(classAbilities, abilityId);
  // (His traps on the ground are out of the store: with one there and one on its way back, the dial waits for that one.)
  const trap = trapOf(ability);
  const out = trap ? self.traps : 0;
  const waits = trap && out > 0 && out < trap.count ? storeReadyAt(ability, (chargesReady ?? -Infinity) / 1000, out) - now / 1000 : 0;
  // (As one snaps, its cooldown is told a moment before it is gone from the ground.)
  const back = waits < ability.cooldown - 0.2 ? waits : 0;
  const own = Math.max(0, ((cooldownEnds[abilityId] ?? 0) - now) / 1000);
  const remaining = Math.max(own, back);
  const charges = ability.charges ? chargesLeft(ability, (chargesReady ?? -Infinity) / 1000, now / 1000) - out : 0;
  const total = back > own ? ability.cooldown : (cooldownDurations[abilityId] ?? ability.cooldown);
  const status = abilityStatus(ability, self, target);
  const active = abilityId === self.song;
  // Technique de mêlée en attente (cible pas encore au contact, ou recharge commune).
  const queued = self.queuedAbility !== "" && (self.queuedAbility === shownId || self.queuedAbility === abilityId);
  // Part du cadran déjà découverte (recharge écoulée), en degrés : elle grandit dans le sens des aiguilles
  // d'une montre à partir de midi, le reste est dans l'ombre.
  const elapsed = remaining > 0 && total > 0 ? (1 - remaining / total) * 360 : 0;
  // Combo possible : la case montre la suite de l'enchaînement.
  const comboReady = shownId !== abilityId && !queued;
  // Used at the right moment: it lights up; so do the spells made instant, when that is what it gives.
  const quickens = !!wellTimed && !!getAbility(wellTimed.abilityId)?.timely?.quicken;
  const timely = !!wellTimed && (wellTimed.abilityId === abilityId || (quickens && ability.castTime > 0));
  // A block has just opened it (Riposte): lit until it is used or the time is up, with what is left of it.
  // Its image stands (Mirror Image): the slot, though it recharges, is lit for as long as one can go back to it.
  const image = self.image > 0 && leavesImage(ability);
  const window = image ? ability.effects.reduce((time, e) => (e.type === "mirror" ? e.duration : time), 0) : REACTIVE_WINDOW;
  const openedBy = image ? self.image : ability.reactive === "block" ? self.blockOpen : 0;
  const opened = image ? status.state !== "disabled" : ability.reactive === "block" && self.blockOpen > 0 && remaining <= 0 && !queued && status.state !== "disabled";
  const classes = ["slot", `slot-${status.state}`, active && "slot-active", queued && "slot-queued", comboReady && "slot-combo-ready", opened && "slot-opened", className];
  return (
    <div className={classes.filter(Boolean).join(" ")} data-ability={abilityId} style={{ color: abilityColor(shownId), ...style }} {...handlers}>
      {/* Remontée à chaque étape de l'enchaînement pour rejouer son apparition. */}
      <AbilityIcon key={shownId} abilityId={shownId} svg={abilityIcon(shownId) ?? ""} className="slot-icon" />
      {comboReady && <span key={`timer-${shownId}`} className="slot-combo-timer" style={{ animationDuration: `${COMBO_WINDOW}s` }} />}
      {/* (Hidden rather than taken away while it cannot be used, during a cooldown or a stun: its time goes on.) */}
      {openedBy > 0 && (
        <svg key={`opened-${openedBy}`} className="slot-opened-timer" style={{ visibility: opened ? "visible" : "hidden" }} viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="47" pathLength={1} style={{ animationDuration: `${window}s` }} />
        </svg>
      )}
      <span className="slot-key">{slotLabel(index)}</span>
      {chain.length > 1 && <span className="slot-chain">{chain.indexOf(shownId) + 1}/{chain.length}</span>}
      {charges > 0 && <span className="slot-charges">{charges}</span>}
      {ability.position && <PositionBadge position={ability.position} wrong={status.state === "position"} />}
      {remaining > 0 && !image && (
        <>
          <span className="ec-eclipse">
            <span className="ec-moon" style={{ transform: `translateX(${(camp === 0 ? 1 : -1) * (elapsed / 360) * 100}%)` }} />
          </span>
          {/* No number for the global cooldown: too short to be read. */}
          {(!shared || back > own) && <span className="ec-seconds">{Math.ceil(remaining)}</span>}
        </>
      )}
      {timely && <span key={`timely-${wellTimed.seq}`} className="slot-timely" aria-hidden="true" />}
      {tooltip && <AbilityTooltip ability={ability} self={self} reason={status.reason} chain={chain} />}
    </div>
  );
}

// Position qu'exige une technique, vue de dessus : la cible (cercle dont la moitié avant, en haut, est pleine)
// et une flèche qui l'atteint par l'arrière (dos) ou par le côté (flanc). Rouge quand on est mal placé.
export function PositionBadge({ position, wrong }: { position: "back" | "side"; wrong: boolean }) {
  const back = position === "back";
  const [cx, cy] = back ? [8, 5] : [5, 6.5];
  const r = 3.4;
  return (
    <svg className={`slot-position-badge ${wrong ? "slot-position-wrong" : ""}`} viewBox="0 0 16 16">
      <circle cx={cx} cy={cy} r={r} />
      <path className="slot-position-front" d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy} Z`} />
      {back ? <path d="M8 15.5 V10.6 M6 12.6 L8 10.6 L10 12.6" /> : <path d="M15.5 6.5 H10.6 M12.6 4.5 L10.6 6.5 L12.6 8.5" />}
    </svg>
  );
}

// Heure courante pour les cadrans de recharge : rafraîchie tant qu'une recharge court.
export function useCooldownClock(): number {
  const cooldownEnds = useHudStore((s) => s.cooldownEnds);
  const chargesReady = useHudStore((s) => s.chargesReady);
  const now = performance.now();
  // (Until the last charge is back: its number must change.)
  const charging = Object.entries(chargesReady).some(([id, ready]) => {
    const ability = getAbility(id);
    return !!ability && chargesLeft(ability, ready / 1000, now / 1000) < (ability.charges ?? 1);
  });
  return useNow(charging || Object.values(cooldownEnds).some((end) => end > now));
}

// Rafraîchit l'heure courante 10 fois par seconde, uniquement quand c'est utile.
function useNow(active: boolean): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const interval = setInterval(() => setTick((tick) => tick + 1), 100);
    return () => clearInterval(interval);
  }, [active]);
  // (Not the time of the last tick: after a pause, it would be long past.)
  return performance.now();
}
