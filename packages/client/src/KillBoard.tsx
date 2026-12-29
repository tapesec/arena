import { useEffect, useState } from "react";
import { audio } from "./audio/AudioManager";
import { ALERTS } from "./game/commonSounds";
import { killMove } from "./hud/killMove";
import { KillSeal } from "./hud/skirmish/KillSeal";
import { characterName, t } from "./i18n";
import { useHudStore, type KillFrame } from "./store";

// Annonces d'élimination : au centre, le sceau de la victime (KillSeal), avec le son du choc (une lame, réglée dans
// l'onglet « Sons communs » de l'éditeur) au moment où il se fend.

// Durée de l'annonce au centre.
const ANNOUNCE_MS = 2300;

// Instant où le sceau se fend, calé sur l'animation CSS : le son du choc part à ce moment.
const IMPACT_MS = 200;
// Au-delà, l'élimination est trop ancienne pour sonner (rendu très en retard, onglet en arrière-plan).
const BELL_LATE_MS = 1000;

const inFight = (phase: string | undefined) => phase === "fighting" || phase === "ended";

// Élimination affichée au centre : la plus récente, tant qu'elle a moins de ANNOUNCE_MS (déduite de son heure d'arrivée).
function useAnnounced(): KillFrame | null {
  const latest = useHudStore((s) => s.kills[0]);
  const [, refresh] = useState(0);
  const left = latest ? latest.at + ANNOUNCE_MS - performance.now() : 0;
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => refresh((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [latest, left > 0]);
  return latest && left > 0 ? latest : null;
}

export function KillBoard() {
  const phase = useHudStore((s) => s.match?.phase);
  return inFight(phase) ? <KillAnnouncements /> : null;
}

function KillAnnouncements() {
  const latest = useHudStore((s) => s.kills[0]);
  const shown = useAnnounced();
  // Texte lu par les lecteurs d'écran (région permanente, remplie à chaque annonce).
  const [spoken, setSpoken] = useState("");

  // Texte lu, et son du choc (compté depuis l'arrivée de l'élimination, pas depuis ce rendu).
  useEffect(() => {
    if (!latest) return;
    const named = (classId: string, camp: number, player: string) => characterName(classId, camp) + (player && ` (${player})`);
    const victim = named(latest.victimClass, latest.victimCamp, latest.victimName);
    setSpoken(
      latest.killerClass
        ? t("kill.spoken", { killer: named(latest.killerClass, latest.killerCamp, latest.killerName), victim, move: killMove(latest.abilityId) })
        : `${victim} ${t("kill.falls")} (${killMove(latest.abilityId)})`,
    );
    const wait = latest.at + IMPACT_MS - performance.now();
    if (wait < -BELL_LATE_MS) return;
    const bell = setTimeout(() => audio.play(latest.victimAlly ? ALERTS.killAlly : ALERTS.killEnemy, { priority: true }), Math.max(0, wait));
    return () => clearTimeout(bell);
  }, [latest]);

  return (
    <>
      {shown && <KillSeal key={shown.id} kill={shown} />}
      <div className="sr-only" aria-live="polite">
        {spoken}
      </div>
    </>
  );
}
