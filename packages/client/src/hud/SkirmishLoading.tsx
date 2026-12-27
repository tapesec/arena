// Loading of the 3v3 match, in the look of its lobby: the player's camp on the left, the other on the right, each player
// with a bar. The server does not say the classes of the opponents yet: only their names.
import { t } from "../i18n";
import { lobbyPicture } from "../pictures";
import { useHudStore, type LoadingFrame } from "../store";
import { IS_TOUCH } from "../touch";
import { Bust, Standing } from "./lobby/Fighter";
import { Plate, type Box } from "./lobby/Plate";
import { STAGE, Stage } from "./lobby/Stage";

const CAMPS = [
  { name: "skirmish.dawn", picture: "dawn" },
  { name: "skirmish.dusk", picture: "dusk" },
] as const;

const ROW = IS_TOUCH ? { width: 520, height: 124, top: 270, step: 140, side: 100 } : { width: 460, height: 124, top: 330, step: 142, side: 90 };

export function SkirmishLoading() {
  const match = useHudStore((s) => s.match);
  const loading = useHudStore((s) => s.loading);
  const teammates = useHudStore((s) => s.teammates);
  const camp = loading.find((player) => player.isSelf)?.team ?? match?.team ?? 0;
  const late = match?.phase === "preparation";
  const own = teammates.find((mate) => mate.isSelf)?.classId;
  const backdrop = (
    <>
      {[camp, 1 - camp].map((side) => (
        <div key={side} className="lb-backdrop" style={{ backgroundImage: `url("${lobbyPicture(CAMPS[side].picture)}")` }} />
      ))}
      <div className="lb-rift" />
    </>
  );
  return (
    <Stage className="lb-loading" backdrop={backdrop}>
      {[camp, 1 - camp].map((side, right) => {
        const left = right ? STAGE.width - ROW.side - ROW.width : ROW.side;
        const players = loading.filter((player) => player.team === side).sort((a, b) => Number(b.isSelf) - Number(a.isSelf));
        return (
          <div key={side} className="lb-side" data-camp={side}>
            {!right && own && <Standing classId={own} camp={side} x={STAGE.width / 2} y={STAGE.height - 50} height={IS_TOUCH ? 440 : 520} front />}
            <div className="lb-side-name lb-title" style={{ left, top: ROW.top - 54 }}>
              {t(CAMPS[side].name)}
              <small>{t(right ? "loading.enemies" : "loading.allies")}</small>
            </div>
            {players.map((player, i) => (
              <Loader
                key={player.id}
                player={player}
                camp={side}
                classId={right ? undefined : teammates.find((mate) => mate.id === player.id)?.classId}
                place={{ left, top: ROW.top + i * ROW.step, width: ROW.width, height: ROW.height }}
              />
            ))}
          </div>
        );
      })}
      <div className="lb-loading-head" style={{ left: 0, width: STAGE.width, top: IS_TOUCH ? 34 : 60 }}>
        <div className="lb-title">{t("loading.title")}</div>
        {/* (No live region around the seconds: they would be read out one by one.) */}
        <div>
          {t(late ? "loading.late" : "loading.startsIn")} <b>{match?.timeLeft ?? 0} s</b>
        </div>
        {late && <div role="status">{t("loading.lateHint")}</div>}
      </div>
    </Stage>
  );
}

function Loader({ player, camp, classId, place }: { player: LoadingFrame; camp: number; classId?: string; place: Box }) {
  return (
    <Plate kind="class" camp={camp} box={place} hot={player.isSelf} picture={classId && <Bust classId={classId} camp={camp} width={place.height * 1.55} height={place.height - 6} />}>
      <span className={`lb-loader${classId ? " lb-loader-face" : ""}`}>
        <span className="lb-loader-line">
          <span>{player.name}</span>
          {(player.isSelf || player.isBot) && <em>{t(player.isSelf ? "lobby.you" : "lobby.bot")}</em>}
          <b>{t("loading.percent", { value: player.progress })}</b>
        </span>
        <span className="lb-loader-bar">
          <i style={{ width: `${player.progress}%` }} />
        </span>
      </span>
    </Plate>
  );
}
