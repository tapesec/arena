import { useEffect, useRef, useState } from "react";
import { currentLanguage, t } from "./i18n";
import { isFinal } from "./KillBoard";
import { useHudStore, type ControlZoneFrame, type FinalPhase } from "./store";

// Bandeau du contrôle de zones, sous le décompte : les ressources de chaque camp face au seuil de la finale (soleils de
// l'Aube, lunes du Crépuscule) et les trois zones A, B, C (à qui elles sont, la prise en cours, la contestation) ;
// dessous, l'annonce d'une zone prise ou neutralisée, et celle de la finale (Daybreak, Nightfall ou Eclipse).

const ZONE_NAMES = ["A", "B", "C"];
// Durée de l'annonce d'une zone (ms).
const NOTICE_MS = 3500;
// Durée de l'annonce de la finale (ms).
const PHASE_NOTICE_MS = 5000;
const SUN = "☀";

// Temps restant, en minutes et secondes.
function clock(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
const MOON = "☾";

export function ControlBar() {
  const control = useHudStore((s) => s.match?.control);
  const phase = useHudStore((s) => s.match?.phase);
  if (!control || (phase !== "fighting" && phase !== "ended")) return null;
  const myIcon = control.myCamp === 1 ? MOON : SUN;
  const theirIcon = control.myCamp === 1 ? SUN : MOON;
  // En finale, seul le camp d'en face du premier à atteindre le seuil cesse de réapparaître (les deux à la fin du temps).
  const finalNote = control.finalPhase ? `${t(`control.phase.${control.finalPhase}`)} · ${t(control.canRespawn ? "control.finalRespawn" : "control.final")}` : "";
  const bar = (value: number, side: "ally" | "enemy", icon: string) => (
    <div className={`control-res control-${side}`} title={t(side === "ally" ? "control.mine" : "control.theirs", { value, threshold: control.threshold })}>
      <span className="control-res-icon">{icon}</span>
      <span className="control-res-value">{value}</span>
      <span className="control-res-bar">
        <i style={{ width: `${Math.min(100, (value / control.threshold) * 100)}%` }} />
      </span>
    </div>
  );
  return (
    <div className={`control-bar${isFinal(control) ? "" : " control-bar-top"}`}>
      {bar(control.mine, "ally", myIcon)}
      <div className="control-center">
        <div className="control-zones">
          {control.zones.map((zone, index) => (
            <ZonePip key={index} zone={zone} name={ZONE_NAMES[index] ?? String(index + 1)} />
          ))}
        </div>
        <div className={`control-time${control.final ? " control-final" : ""}`} title={control.final ? finalNote : t("control.time")}>
          {control.final ? `${finalNote} · ` : ""}
          {clock(control.timeLeft)}
        </div>
      </div>
      {bar(control.theirs, "enemy", theirIcon)}
      <ZoneNoticeLine />
      <PhaseNotice phase={phase === "ended" ? null : control.finalPhase} canRespawn={control.canRespawn} threshold={control.threshold} />
    </div>
  );
}

// Pastille d'une zone : bordure du camp qui la tient, remplie en arc par la prise en cours, qui clignote si contestée.
function ZonePip({ zone, name }: { zone: ControlZoneFrame; name: string }) {
  const fill = zone.capturer === "ally" ? "var(--control-ally)" : "var(--control-enemy)";
  const degrees = Math.round(zone.progress * 360);
  const style = zone.capturer && degrees > 0 ? { background: `conic-gradient(${fill} ${degrees}deg, transparent ${degrees}deg)` } : undefined;
  const owner = zone.owner ?? "neutral";
  return (
    <span className={`control-zone control-owner-${owner}${zone.contested ? " control-contested" : ""}`} style={style} title={t(`control.zone.${owner}`, { zone: name })}>
      {name}
    </span>
  );
}

function ZoneNoticeLine() {
  const notice = useHudStore((s) => s.zoneNotice);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNow(performance.now()), NOTICE_MS);
    setNow(performance.now());
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice || now - notice.at >= NOTICE_MS) return null;
  const zone = ZONE_NAMES[notice.zone] ?? String(notice.zone + 1);
  const key = notice.taken ? (notice.ally ? "control.taken.ally" : "control.taken.enemy") : notice.ally ? "control.neutral.ally" : "control.neutral.enemy";
  return <div className={`control-notice control-${notice.ally ? "ally" : "enemy"}`}>{t(key, { zone })}</div>;
}

// Annonce de la finale, quand elle commence ou change (Daybreak ou Nightfall, puis Eclipse quand l'autre camp atteint
// aussi le seuil ou à la fin du temps) : son nom, et qui ne réapparaît plus. Pas d'annonce pour la phase déjà en cours à
// l'arrivée (reconnexion en pleine finale), ni après la fin de la partie. À la couleur de son camp s'il réapparaît
// encore, de l'adversaire sinon ; Eclipse en or.
function PhaseNotice({ phase, canRespawn, threshold }: { phase: FinalPhase | null; canRespawn: boolean; threshold: number }) {
  const [shown, setShown] = useState<FinalPhase | null>(null);
  const initial = useRef(phase);
  useEffect(() => {
    if (!phase || phase === initial.current) {
      setShown(null);
      return;
    }
    initial.current = null;
    setShown(phase);
    const timer = setTimeout(() => setShown(null), PHASE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [phase]);
  if (!shown || shown !== phase) return null;
  const side = phase === "eclipse" ? "eclipse" : canRespawn ? "ally" : "enemy";
  return (
    <div className={`control-phase control-${side}`} role="status">
      <div className="control-phase-name">{t(`control.phase.${phase}`)}</div>
      <div className="control-phase-note">{t(`control.phaseNote.${phase}`, { threshold: threshold.toLocaleString(currentLanguage()) })}</div>
    </div>
  );
}
