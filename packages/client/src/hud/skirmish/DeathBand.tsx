// One's character has fallen: a band in place of the bar until the next round. Who, with what, the last blows and the
// share of each, the life given back during the round.
import { useEffect } from "react";
import { characterName, t } from "../../i18n";
import { useHudStore } from "../../store";
import { PlayedCharacter } from "../CharacterName";
import { ZONE_DAMAGE_ID, killMove } from "../killMove";
import { formatNumber } from "./format";
import { Medallion, MoveIcon } from "./Portrait";

export function DeathBand({ camp }: { camp: number }) {
  const wounds = useHudStore((s) => s.wounds);
  const over = useHudStore((s) => s.match?.phase === "ended");
  // On <html>: the arena loses its colours.
  useEffect(() => {
    document.documentElement.classList.add("fallen");
    return () => document.documentElement.classList.remove("fallen");
  }, []);
  const blows = wounds?.blows ?? [];
  const last = blows.at(-1);
  const total = blows.reduce((sum, blow) => sum + blow.amount, 0);
  const zone = last?.abilityId === ZONE_DAMAGE_ID;
  return (
    <div className="ec-death" role="status">
      {last && (
        <>
          <div className="ec-killer">
            {!zone && <Medallion classId={last.classId} camp={last.ally ? camp : 1 - camp} ally={last.ally} />}
            <span>
              {t(zone ? "death.fell" : "death.by")}
              <b className="ec-title">{zone ? killMove(last.abilityId) : <PlayedCharacter classId={last.classId} camp={last.ally ? camp : 1 - camp} player={last.isBot ? "" : last.name} />}</b>
              {!zone && t("death.with", { move: killMove(last.abilityId) })}
            </span>
          </div>
          <div>
            <div className="ec-blows-head">
              <span>{t("death.blows")}</span>
              <span>
                {t("death.damage", { amount: formatNumber(total) })}
                <b className="ec-healed">{t("death.healed", { amount: formatNumber(wounds?.healed ?? 0) })}</b>
              </span>
            </div>
            <div className="ec-blows">
              {blows.map((blow, index) => (
                <div key={index} className={`ec-blow${blow === last ? " ec-blow-last" : ""}`}>
                  <div className="ec-blow-amount">
                    <MoveIcon abilityId={blow.abilityId} classId={blow.classId} camp={blow.ally ? camp : 1 - camp} />
                    <b>{formatNumber(blow.amount)}</b>
                  </div>
                  <div className="ec-share">
                    <i style={{ width: `${total > 0 ? (blow.amount / total) * 100 : 0}%` }} />
                  </div>
                  <div className="ec-blow-move">{killMove(blow.abilityId)}</div>
                  <div className="ec-blow-name">{blow.classId ? characterName(blow.classId, blow.ally ? camp : 1 - camp) : blow.name}</div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {/* The last death of the match: there is no next round. */}
      {!over && <div className="ec-back">{t("death.back")}</div>}
    </div>
  );
}
