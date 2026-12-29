// Private room, come during the match: one watches the fight, and takes the place of a bot at the next round. A band in
// place of the bar says so.
import { t } from "../../i18n";
import { useHudStore } from "../../store";
import { IS_TOUCH } from "../../touch";
import { CharacterName } from "../CharacterName";
import { Medallion } from "./Portrait";

export function EnteringBand({ classId, camp }: { classId: string; camp: number }) {
  const over = useHudStore((s) => s.match?.phase === "ended");
  if (over) return null;
  return (
    <div className="ec-death ec-entering" role="status">
      <div className="ec-killer">
        <Medallion classId={classId} camp={camp} ally />
        <span>
          <CharacterName classId={classId} camp={camp} />
          <b className="ec-title">{t("party.entering.next")}</b>
          {t(IS_TOUCH ? "party.entering.lookTouch" : "party.entering.look")}
        </span>
      </div>
    </div>
  );
}
