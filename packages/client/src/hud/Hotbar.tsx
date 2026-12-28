// Barre d'action : compétences, recharges.
import { type CSSProperties, type HTMLAttributes, useEffect, useState } from "react";
import {
  COMBO_WINDOW,
  barAbilities,
  chainStep,
  chainSteps,
  getAbility,
  TRAINING_STEPS,
  trainingAbilities,
} from "@arena/shared";
import { abilityColor, abilityIcon } from "../abilityBar";
import { abilityStatus } from "../abilityStatus";
import { formatDecimal, keyLabel, slotLabel, t } from "../i18n";
import { useKeyBindings } from "../keyBindings";
import { playedClass, useHudStore } from "../store";
import { ATTACK_SWORDS_SVG } from "../attackIcon";
import { abilityPicture, attackPictureId } from "../pictures";
import { AbilityTooltip } from "./AbilityTooltip";

// Tutoriel : la barre ne montre que les compétences déjà présentées (null : toutes ; aucune pendant le titre d'arrivée,
// avant la première étape). Les autres cases restent à leur place, vides, pour que chaque compétence garde sa touche.
export function useShownAbilities(): Set<string> | null {
  const training = useHudStore((s) => s.training);
  const step = useHudStore((s) => s.trainingStep);
  return training ? (step ? trainingAbilities(step) : new Set()) : null;
}

// Tutorial: the auto attack button (hotbar and touch pad) appears with the step that teaches it.
export function useAttackHidden(): boolean {
  const trainingStep = useHudStore((s) => (s.training ? s.trainingStep : undefined));
  // (The full list, retry steps included, in tutorial order.)
  const stepIndex = (id: string) => TRAINING_STEPS.findIndex((step) => step.id === id);
  return trainingStep !== undefined && (!trainingStep || stepIndex(trainingStep) < stepIndex("autoAttack"));
}

// Barre d'action : une case par compétence, avec son icône (couleur de son école), sa touche, sa recharge en cadran
// et son état (utilisable, hors de portée, mauvaise position…). Survol : infobulle ; clic : lancer.
export function Hotbar() {
  const self = useHudStore((s) => s.self);
  const actions = useHudStore((s) => s.actions);
  const now = useCooldownClock();
  const [hovered, setHovered] = useState<string | null>(null);
  const shownAbilities = useShownAbilities();
  const attackHidden = useAttackHidden();
  const classDef = self ? playedClass(self.classId) : undefined;
  if (!self || !classDef) return null;

  return (
    <div className="hotbar">
      <AttackSlot classId={self.classId} attacking={self.attacking} hidden={attackHidden} onClick={() => actions?.toggleAttack()} />
      {barAbilities(classDef).map((abilityId, index) => (
        <AbilitySlot
          key={abilityId}
          abilityId={abilityId}
          index={index}
          now={now}
          className={shownAbilities && !shownAbilities.has(abilityId) ? "slot-hidden" : undefined}
          tooltip={hovered === abilityId}
          onMouseEnter={() => setHovered(abilityId)}
          onMouseLeave={() => setHovered((h) => (h === abilityId ? null : h))}
          onClick={() => actions?.castAbility(abilityId)}
        />
      ))}
    </div>
  );
}

// Auto attack toggle (R), left of the abilities: lit while the auto attack is on, so it reads apart from a mere target.
function AttackSlot({ classId, attacking, hidden, onClick }: { classId: string; attacking: boolean; hidden: boolean; onClick: () => void }) {
  const key = keyLabel(useKeyBindings().toggleAttack);
  return (
    <div
      role="button"
      aria-pressed={attacking}
      aria-label={t("touch.attack")}
      title={`${t("touch.attack")} (${key})`}
      className={`slot slot-attack${attacking ? " slot-attack-on" : ""}${hidden ? " slot-hidden" : ""}`}
      onClick={onClick}
    >
      <AttackIcon classId={classId} className="slot-icon" />
      <span className="slot-key">{key}</span>
    </div>
  );
}

// Icon of an ability: painted in the 3v3 format, a drawing in the colour of its school in the others.
function AbilityIcon({ abilityId, svg, className }: { abilityId: string; svg: string; className: string }) {
  const picture = useHudStore((s) => (s.skirmish ? abilityPicture(abilityId) : undefined));
  if (!picture) return <span className={className} dangerouslySetInnerHTML={{ __html: svg }} />;
  return (
    <span className={className}>
      <img className="ec-ability" src={picture} alt="" draggable={false} />
    </span>
  );
}

export function AttackIcon({ classId, className }: { classId: string; className: string }) {
  return <AbilityIcon abilityId={attackPictureId(classId)} svg={ATTACK_SWORDS_SVG} className={className} />;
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
  const skirmish = useHudStore((s) => s.skirmish);
  const camp = useHudStore((s) => s.match?.camp ?? 0);
  useKeyBindings();
  if (!self) return null;
  // Chaîne sur un bouton : la case montre l'étape suivante de l'enchaînement quand la précédente vient de porter sur
  // la cible (voir chainStep) ; l'appui envoie toujours la case, le serveur choisit l'étape.
  const classAbilities = playedClass(self.classId)?.abilities ?? [];
  const shownId = chainStep(classAbilities, abilityId, self.comboAbility);
  const ability = getAbility(shownId);
  if (!ability) return null;
  const chain = chainSteps(classAbilities, abilityId);
  const remaining = Math.max(0, ((cooldownEnds[abilityId] ?? 0) - now) / 1000);
  const total = cooldownDurations[abilityId] ?? ability.cooldown;
  const status = abilityStatus(ability, self, target);
  const active = abilityId === self.song;
  // Technique de mêlée en attente (cible pas encore au contact, ou recharge commune).
  const queued = self.queuedAbility !== "" && (self.queuedAbility === shownId || self.queuedAbility === abilityId);
  // Part du cadran déjà découverte (recharge écoulée), en degrés : elle grandit dans le sens des aiguilles
  // d'une montre à partir de midi, le reste est dans l'ombre.
  const elapsed = remaining > 0 && total > 0 ? (1 - remaining / total) * 360 : 0;
  // Combo possible : la case montre la suite de l'enchaînement.
  const comboReady = shownId !== abilityId && !queued;
  const classes = ["slot", `slot-${status.state}`, active && "slot-active", queued && "slot-queued", comboReady && "slot-combo-ready", className];
  return (
    <div className={classes.filter(Boolean).join(" ")} data-ability={abilityId} style={{ color: abilityColor(shownId), ...style }} {...handlers}>
      {/* Remontée à chaque étape de l'enchaînement pour rejouer son apparition. */}
      <AbilityIcon key={shownId} abilityId={shownId} svg={abilityIcon(shownId) ?? ""} className="slot-icon" />
      {comboReady && <span key={`timer-${shownId}`} className="slot-combo-timer" style={{ animationDuration: `${COMBO_WINDOW}s` }} />}
      <span className="slot-key">{slotLabel(index)}</span>
      {chain.length > 1 && <span className="slot-chain">{chain.indexOf(shownId) + 1}/{chain.length}</span>}
      {ability.position && <PositionBadge position={ability.position} wrong={status.state === "position"} />}
      {skirmish && remaining > 0 && (
        <>
          <span className="ec-eclipse">
            <span className="ec-moon" style={{ transform: `translateX(${(camp === 0 ? 1 : -1) * (elapsed / 360) * 100}%)` }} />
          </span>
          {/* No number for the global cooldown: too short to be read. */}
          {!shared && <span className="ec-seconds">{Math.ceil(remaining)}</span>}
        </>
      )}
      {!skirmish && remaining > 0 && (
        <span className="slot-cooldown" style={{ background: `conic-gradient(transparent ${elapsed}deg, rgba(0, 0, 0, 0.72) 0)` }}>
          {formatCooldown(remaining)}
        </span>
      )}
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

function formatCooldown(seconds: number): string {
  if (seconds >= 60) return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  return formatDecimal(seconds, 1);
}

// Heure courante pour les cadrans de recharge : rafraîchie tant qu'une recharge court.
export function useCooldownClock(): number {
  const cooldownEnds = useHudStore((s) => s.cooldownEnds);
  return useNow(Object.values(cooldownEnds).some((end) => end > performance.now()));
}

// Rafraîchit l'heure courante 10 fois par seconde, uniquement quand c'est utile.
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!active) return;
    const interval = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(interval);
  }, [active]);
  return active ? now : performance.now();
}
