// 3v3 format, during the match: the score of the rounds at the top, and in the middle of the screen the round that
// starts, its 3-2-1 countdown, the call to fight, then the result of the round.
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { useHudStore } from "../store";

// Seconds the call to fight stays on screen.
const FIGHT_CALL_MS = 1300;

export function RoundBanner() {
  const match = useHudStore((s) => s.match);
  const phase = match?.phase;
  const round = match?.round;
  // "Fight!" for a moment when the countdown ends.
  const [called, setCalled] = useState(false);
  const number = round?.number ?? 0;
  useEffect(() => {
    if (phase !== "fighting" || !number) return;
    setCalled(true);
    const timer = setTimeout(() => setCalled(false), FIGHT_CALL_MS);
    return () => {
      clearTimeout(timer);
      setCalled(false);
    };
  }, [phase, number]);
  if (!match || !round || (phase !== "preparation" && phase !== "fighting")) return null;

  let call: { text: string; kind: string } | null = null;
  if (phase === "preparation" && !round.intro) {
    call = match.timeLeft <= 3 ? { text: String(Math.max(1, match.timeLeft)), kind: "count" } : { text: t("skirmish.round", { round: round.number }), kind: "title" };
  } else if (round.result) {
    call = { text: t(round.result === "won" ? "skirmish.roundWon" : round.result === "lost" ? "skirmish.roundLost" : "skirmish.roundDraw"), kind: round.result };
  } else if (phase === "fighting" && called) {
    call = { text: t("skirmish.fight"), kind: "fight" };
  }

  return (
    <>
      <div className="phase-banner round-score" aria-live="polite">
        <span>{t("skirmish.round", { round: round.number })}</span>
        <strong className="kill-ally">{round.mine}</strong>
        <span aria-hidden="true">–</span>
        <strong className="kill-enemy">{round.theirs}</strong>
        {round.shrinking && !round.result && <span className="round-shrink">{t("skirmish.shrink")}</span>}
      </div>
      {call && (
        // The key restarts the entrance at every change (each second of the countdown).
        <div key={call.text} className={`round-call round-call-${call.kind}`} role="status">
          {call.text}
        </div>
      )}
    </>
  );
}
