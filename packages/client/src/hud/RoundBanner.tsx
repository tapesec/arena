// 3v3 format, during the match: the score of the rounds at the top, and in the middle of the screen the round that
// starts, its 3-2-1 countdown, the call to fight, then the result of the round.
import { useEffect, useState } from "react";
import { SKIRMISH } from "@arena/shared";
import { t } from "../i18n";
import { useHudStore } from "../store";
import { CrowdSide } from "./skirmish/Held";
import { RoundResult, useResultTold } from "./skirmish/RoundResult";

// Seconds the call to fight stays on screen.
const FIGHT_CALL_MS = 1300;

export function RoundBanner() {
  const match = useHudStore((s) => s.match);
  const phase = match?.phase;
  const round = match?.round;
  // "Fight!" for a moment when the countdown ends.
  const [called, setCalled] = useState(false);
  const number = round?.number ?? 0;
  const result = round?.result ?? null;
  const told = useResultTold(result);
  useEffect(() => {
    if (phase !== "fighting" || !number) return;
    setCalled(true);
    const timer = setTimeout(() => setCalled(false), FIGHT_CALL_MS);
    return () => {
      clearTimeout(timer);
      setCalled(false);
    };
  }, [phase, number]);
  // (End of the match: the final score stays until the results.)
  const ending = useHudStore((s) => s.match?.phase === "ended" && !s.matchTold);
  if (!match || !round || (phase !== "preparation" && phase !== "fighting" && !ending)) return null;

  // The score changes with the announcement of the result.
  const before = (side: "won" | "lost") => (result === side && !told ? 1 : 0);
  let call: { text: string; kind: string } | null = null;
  if (phase === "preparation" && round.gatesOpen) {
    call = { text: String(Math.max(1, Math.min(SKIRMISH.countdown, match.timeLeft))), kind: "count" };
  } else if (phase === "preparation" && !round.intro && !match.purse) {
    // (Who watches sees no shop: the round that comes.)
    call = { text: t("skirmish.round", { round: round.number }), kind: "title" };
  } else if (phase === "fighting" && called && !result) {
    call = { text: t("skirmish.fight"), kind: "fight" };
  }

  // (The shop has the score, in its own place.)
  if (match.shop) return null;
  return (
    <>
      <div className="ec-score" aria-live="polite">
        <span className="ec-mine">{round.mine - before("won")}</span>
        <span className="ec-round">
          {t("skirmish.roundWord")}
          <b>{round.number}</b>
        </span>
        <span className="ec-theirs">{round.theirs - before("lost")}</span>
        {round.shrinking && !result && <span className="ec-shrink">{t("skirmish.shrink")}</span>}
        {phase === "fighting" && !result && <CrowdSide />}
      </div>
      {result && told && !ending && <RoundResult round={round} result={result} />}
      {call && (
        // The key restarts the entrance at every change (each second of the countdown).
        <div key={call.text} className={`round-call round-call-${call.kind}`} role="status">
          {call.text}
        </div>
      )}
    </>
  );
}
