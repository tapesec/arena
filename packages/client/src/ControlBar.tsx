import { useEffect, useRef, useState } from "react";
import { FINAL_PAUSE } from "@arena/shared";
import { currentLanguage, t } from "./i18n";
import { isFinal } from "./KillBoard";
import { useHudStore, type ControlFrame, type ControlZoneFrame, type FinalPhase } from "./store";

// Bandeau du contrôle de zones, sous le décompte : les ressources de chaque camp face au seuil de la finale (soleils de
// l'Aube, lunes du Crépuscule) et les trois zones A, B, C (à qui elles sont, la prise en cours, la contestation) ;
// dessous, l'annonce d'une zone prise ou neutralisée. L'annonce de la finale, en plein écran : FinalAnnouncement.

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
  // Tutoriel : pas de temps de partie.
  const training = useHudStore((s) => s.training);
  if (!control || (phase !== "fighting" && phase !== "ended")) return null;
  const myIcon = control.myCamp === 1 ? MOON : SUN;
  const theirIcon = control.myCamp === 1 ? SUN : MOON;
  // En finale, seul le camp d'en face du premier à atteindre le seuil cesse de réapparaître (les deux à la fin du temps).
  const side = finalSide(control);
  const finalNote = control.finalPhase && side ? `${t(`control.phase.${control.finalPhase}`)} · ${t(`control.final.${side}`)}` : "";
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
        {!training && (
          <div className={`control-time${control.final ? " control-final" : ""}`} title={control.final ? finalNote : t("control.time")}>
            {control.final ? `${finalNote} · ` : ""}
            {clock(control.timeLeft)}
          </div>
        )}
      </div>
      {bar(control.theirs, "enemy", theirIcon)}
      <ZoneNoticeLine />
      <BossNoticeLine />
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

// Annonce du Kraken, sous celle des zones, plus longue (BOSS_NOTICE_MS).
const BOSS_NOTICE_MS = 7000;
function BossNoticeLine() {
  const notice = useHudStore((s) => s.bossNotice);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNow(performance.now()), BOSS_NOTICE_MS);
    setNow(performance.now());
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice || now - notice.at >= BOSS_NOTICE_MS) return null;
  return <div className={`control-notice control-boss-notice control-${notice.tone}`}>{notice.text}</div>;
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

// Finale vue par le joueur : son camp a atteint le seuil (les ennemis ne réapparaissent plus), le camp adverse l'a
// atteint (lui ne réapparaît plus), ou plus personne ne réapparaît (Éclipse).
type FinalSide = "mine" | "theirs" | "eclipse";
function finalSide(control: ControlFrame): FinalSide | null {
  if (!control.finalPhase) return null;
  if (control.finalPhase === "eclipse") return "eclipse";
  return control.canRespawn ? "mine" : "theirs";
}

// Annonce de la finale en plein écran (proposition « l'astre se lève », choisie le 2026-12-06), pendant la pause du
// combat (FINAL_PAUSE) : un bandeau sombre, l'astre du camp qui atteint le seuil monte derrière le nom de la finale, et
// deux lignes disent ce qui change pour le joueur et quoi faire. Quand la finale commence ou change (Lever du jour ou
// Tombée de la nuit, puis Éclipse) ; pas pour la phase déjà en cours à l'arrivée (reconnexion en pleine finale), ni
// après la fin de la partie.
export function FinalAnnouncement() {
  const control = useHudStore((s) => s.match?.control);
  const phase = useHudStore((s) => s.match?.phase);
  const finalPhase = phase === "fighting" ? (control?.finalPhase ?? null) : null;
  const [shown, setShown] = useState<FinalPhase | null>(null);
  const initial = useRef<FinalPhase | null | undefined>(undefined);
  useEffect(() => {
    // Première valeur vue : déjà en finale à l'arrivée, pas d'annonce.
    if (initial.current === undefined && phase === "fighting") {
      initial.current = finalPhase;
      return;
    }
    if (!finalPhase || finalPhase === initial.current) {
      setShown(null);
      return;
    }
    initial.current = null;
    setShown(finalPhase);
    const timer = setTimeout(() => setShown(null), FINAL_PAUSE * 1000);
    return () => clearTimeout(timer);
  }, [finalPhase, phase]);
  if (!control || !shown || shown !== finalPhase) return null;
  const side = finalSide(control)!;
  const threshold = control.threshold.toLocaleString(currentLanguage());
  // L'astre du camp qui a atteint le seuil : le soleil pour l'Aube, la lune pour le Crépuscule, le soleil noir pour
  // l'Éclipse.
  const orb = shown === "daybreak" ? "sun" : shown === "nightfall" ? "moon" : "eclipse";
  const icon = shown === "daybreak" ? SUN : MOON;
  const headline =
    side === "eclipse"
      ? t(control.timeLeft <= 0 ? "control.announce.timeUp" : "control.announce.eclipse", { threshold })
      : t(`control.announce.${side}`, { threshold, icon });
  return (
    <div className={`final-announce final-${orb}`} role="status">
      <div className="final-tint" />
      <div className="final-band">
        <div className="final-rays" />
        <div className="final-orb" />
        <div className="final-title">{t(`control.phase.${shown}`)}</div>
        <div className="final-headline">{headline}</div>
        <div className="final-goal">
          {t(`control.final.${side}`)}. <span className={`final-call final-call-${side}`}>{t(`control.call.${side}`, { threshold })}</span>
        </div>
      </div>
    </div>
  );
}

// Arrivée du Kraken (décidée le 2026-12-08, proposition « portrait ») : son illustration en grand à gauche, le texte à
// droite, halo et bulles vertes (la couleur de son poison), pendant les premières secondes de la pause (voir
// game/bossIntro.ts). Image détourée : public/kraken-illu.webp.
export function BossAnnouncement() {
  const shown = useHudStore((s) => s.bossAnnounce);
  if (!shown) return null;
  return (
    <div className="boss-announce" role="status">
      <div className="boss-announce-tint" />
      <div className="boss-announce-bubbles">
        <i />
        <i />
        <i />
        <i />
      </div>
      <img className="boss-announce-art" src="/kraken-illu.webp" alt="" />
      <div className="boss-announce-band">
        <div className="boss-announce-eyebrow">{t("boss.announce.eyebrow")}</div>
        <div className="boss-announce-title">{t("boss.announce.title")}</div>
        <div className="boss-announce-headline">{t("boss.announce.headline")}</div>
        <div className="boss-announce-call">{t("boss.announce.call")}</div>
      </div>
    </div>
  );
}
