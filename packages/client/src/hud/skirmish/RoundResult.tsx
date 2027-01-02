// End of a round, over the arena during the pause (SKIRMISH.roundEnd): won or lost, the score, the best player of both
// teams. Under the last death, which it lets play first.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { useHudStore, type RoundFrame } from "../../store";
import { PlayedCharacter } from "../CharacterName";
import { Coin } from "./Coin";
import { Medallion } from "./Portrait";

// The last seal breaks first.
const RESULT_DELAY_MS = 900;

const TITLES = { won: "skirmish.roundWon", lost: "skirmish.roundLost", draw: "skirmish.roundDraw" } as const;

// True once the result of the round may be told: the score at the top changes with it.
export function useResultTold(result: RoundFrame["result"]): boolean {
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setTold(true), RESULT_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setTold(false);
    };
  }, [result]);
  return told;
}

export function RoundResult({ round, result }: { round: RoundFrame; result: NonNullable<RoundFrame["result"]> }) {
  const camp = useHudStore((s) => s.match?.camp ?? 0);
  const watching = useHudStore((s) => !!s.match?.watching);
  const earned = useHudStore((s) => s.match?.purse?.earned ?? 0);
  const best = round.best;
  return (
    <div className={`ec-result ec-result-${result}`} role="status">
      <div className="ec-result-top">
        <b className={`ec-mine${result === "won" ? " ec-up" : ""}`}>{round.mine}</b>
        <span className="ec-title">{t(watching && result !== "draw" ? (result === "won" ? "watch.roundDawn" : "watch.roundDusk") : TITLES[result])}</span>
        <b className={`ec-theirs${result === "lost" ? " ec-up" : ""}`}>{round.theirs}</b>
      </div>
      {best && (
        <div className="ec-best">
          <Medallion classId={best.classId} camp={best.ally ? camp : 1 - camp} ally={best.ally} />
          <span>
            {t("skirmish.roundBest")}
            <b className={`ec-title ${best.ally ? "ec-by-ally" : "ec-by-foe"}`}>
              <PlayedCharacter classId={best.classId} camp={best.ally ? camp : 1 - camp} player={best.name} />
            </b>
          </span>
        </div>
      )}
      {earned > 0 && (
        <div className="ec-earned">
          {t("skirmish.earned")}
          <Coin />
          <b>+{earned}</b>
        </div>
      )}
    </div>
  );
}
