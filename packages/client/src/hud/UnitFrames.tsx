// Pièces des cadres du combat : effets subis et barre d'incantation.
import { EFFECTS } from "@arena/shared";
import { useEffect, useRef, useState } from "react";
import { effectIcon } from "../effectIcons";
import { effectLabel, formatDecimal } from "../i18n";
import {
  useHudStore,
  type CastFrame,
  type EffectFrame,
} from "../store";

const effectCategory = (effect: EffectFrame) => EFFECTS[effect.kind]?.category ?? "buff";

const isAffliction = (effect: EffectFrame) => effectCategory(effect) === "control" || effectCategory(effect) === "debuff";

// Buffs à durée d'abord, puis permanents, puis immunités (si montrées).
const buffRank = (effect: EffectFrame) => (effectCategory(effect) === "immunity" ? 2 : effect.remaining === null ? 1 : 0);

function buffsOf(effects: EffectFrame[], immunities: boolean): EffectFrame[] {
  return effects.filter((e) => !isAffliction(e) && (immunities || effectCategory(e) !== "immunity")).sort((a, b) => buffRank(a) - buffRank(b));
}

const effectKey = (effect: EffectFrame) => `${effect.kind}:${effect.sourceId}`;

// Contrôles et affaiblissements au-dessus d'un cadre (côté intérieur : vers le centre pour la cible).
export function Afflictions({ effects, mirror = false }: { effects: EffectFrame[]; mirror?: boolean }) {
  return (
    <div className={`combat-afflictions${mirror ? " combat-afflictions-mirror" : ""}`}>
      {effects.filter(isAffliction).map((effect) => (
        <EffectIcon key={effectKey(effect)} effect={effect} size="affliction" />
      ))}
    </div>
  );
}

// Buffs with a duration first, then the permanent ones, then the immunities (if shown).
export function Buffs({ effects, immunities }: { effects: EffectFrame[]; immunities: boolean }) {
  return (
    <div className="unit-buffs">
      {buffsOf(effects, immunities).map((effect) => (
        <EffectIcon key={effectKey(effect)} effect={effect} size="frameBuff" />
      ))}
    </div>
  );
}

// Effet affiché en icône (celle de la compétence qui le pose), bordée selon sa nature (contrôle, affaiblissement,
// buff, immunité), avec un cadran qui se vide (pas de compte à rebours, décidé le 2026-11-22). Il clignote à la fin :
// un buff dans ses 10 dernières secondes, les autres dans leurs 3 dernières. Infobulle : nom, durée restante, qui
// l'a posé.
const ENDING_SOON = 3;

const BUFF_ENDING_SOON = 10;

type EffectSize = "affliction" | "frameBuff";

function EffectIcon({ effect, size }: { effect: EffectFrame; size: EffectSize }) {
  const icon = effectIcon(effect.kind);
  const label = effectLabel(effect.kind);
  const { remaining, duration } = effect;
  const elapsed = remaining !== null && duration ? Math.min(1, Math.max(0, 1 - remaining / duration)) : 0;
  const category = effectCategory(effect);
  const endingAt = category === "buff" ? BUFF_ENDING_SOON : ENDING_SOON;
  const classes = [
    "aura",
    `aura-size-${size}`,
    `aura-${category}`,
    remaining === null && "aura-permanent",
    remaining !== null && remaining < endingAt && "aura-ending",
  ];
  const title = `${label}${remaining !== null ? ` — ${formatRemaining(remaining)}${remaining >= 60 ? "" : " s"}` : ""}${effect.source ? ` (${effect.source})` : ""}`;
  return (
    <span className={classes.filter(Boolean).join(" ")} title={title}>
      <span className="aura-box">
        {icon ? (
          <span className="aura-icon" style={{ color: icon.color }} dangerouslySetInnerHTML={{ __html: icon.svg }} />
        ) : (
          <span className="aura-icon aura-fallback">{label.slice(0, 3)}</span>
        )}
        {elapsed > 0 && <span className="aura-clock" style={{ background: `conic-gradient(rgba(0, 0, 0, 0.65) ${elapsed * 360}deg, transparent 0)` }} />}
      </span>
      {/* (Outside the box, which cuts what goes over its edge: round in the 3v3.) */}
      {effect.count !== undefined && <span className="aura-count">{effect.count}</span>}
    </span>
  );
}

// Durée restante de l'infobulle : secondes entières, au dixième dans les dernières secondes, en minutes au-delà d'une
// minute.
function formatRemaining(seconds: number): string {
  if (seconds >= 60) return `${Math.round(seconds / 60)} min`;
  if (seconds >= ENDING_SOON) return String(Math.ceil(seconds));
  return formatDecimal(seconds, 1);
}

// Flash of a bar set back by a hit (see castPushback), in milliseconds.
const PUSHBACK_FLASH_MS = 250;

function CastBar({ cast }: { cast: CastFrame }) {
  // The bar went back on the same spell: a hit set it back, it flashes.
  const last = useRef(cast);
  const [pushedAt, setPushedAt] = useState(0);
  useEffect(() => {
    if (cast.seq === last.current.seq && cast.progress < last.current.progress - 0.01) setPushedAt(performance.now());
    last.current = cast;
  }, [cast]);
  useEffect(() => {
    if (!pushedAt) return;
    const timer = setTimeout(() => setPushedAt(0), PUSHBACK_FLASH_MS);
    return () => clearTimeout(timer);
  }, [pushedAt]);
  return (
    <div className={pushedAt ? "bar bar-cast bar-pushed" : "bar bar-cast"}>
      <div className="bar-fill" style={{ width: `${cast.progress * 100}%` }} />
      <span className="bar-text">{cast.abilityName}</span>
    </div>
  );
}

export function SelfCastBar() {
  const cast = useHudStore((s) => s.self?.cast ?? null);
  return <div className="self-cast">{cast && <CastBar cast={cast} />}</div>;
}
