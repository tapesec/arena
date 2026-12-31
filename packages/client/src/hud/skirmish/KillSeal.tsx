// Announcement of a death in the 3v3 format: the steps of the "broken seal" (KillBoard), with the portrait of the fallen
// as the seal, which splits in two and goes dark.
import { t } from "../../i18n";
import type { KillFrame } from "../../store";
import { PlayedCharacter } from "../CharacterName";
import { killMove } from "../killMove";
import { Face, MoveIcon } from "./Portrait";

const side = (ally: boolean) => (ally ? "ec-by-ally" : "ec-by-foe");

export function KillSeal({ kill }: { kill: KillFrame }) {
  const half = (part: string) => (
    <div className={`ec-half ec-half-${part}`}>
      <Face classId={kill.victimClass} camp={kill.victimCamp} />
    </div>
  );
  return (
    <div className={`ec-fall ec-fall-${kill.victimAlly ? "ally" : "foe"}`} aria-hidden="true">
      <div className="ec-seal">
        <div className="ec-corona" />
        {half("left")}
        {half("right")}
        <svg viewBox="0 0 100 100">
          <path d="M54 2 46 36 60 58 47 80 52 98" />
        </svg>
      </div>
      <div className="ec-fall-title">
        <span className={side(kill.victimAlly)}>
          <PlayedCharacter classId={kill.victimClass} camp={kill.victimCamp} player={kill.victimName} />
        </span> {t("kill.falls")}
      </div>
      <div className="ec-fall-by">
        {kill.killerClass && (
          <span>
            {t("kill.by")}{" "}
            <span className={side(kill.killerAlly)}>
              <PlayedCharacter classId={kill.killerClass} camp={kill.killerCamp} player={kill.killerName} />
            </span>
          </span>
        )}
        <MoveIcon abilityId={kill.abilityId} classId={kill.killerClass} camp={kill.killerCamp} />
        <span>{killMove(kill.abilityId)}</span>
      </div>
    </div>
  );
}
