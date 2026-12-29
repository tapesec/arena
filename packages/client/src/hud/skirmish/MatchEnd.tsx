// End of a 3v3 match, over the arena: rounds won and lost, and what each player did. Everything is on the sides: the
// middle of the arena stays in view (a scene is planned there).
import { useEffect, useRef, useState } from "react";
import { SKIRMISH_CLASSES, type MatchSummaryPlayer } from "@arena/shared";
import { audio } from "../../audio/AudioManager";
import { UI_SOUNDS } from "../../game/commonSounds";
import { currentLanguage, t } from "../../i18n";
import { useHudStore } from "../../store";
import { PlayedCharacter } from "../CharacterName";
import { formatNumber } from "./format";
import { Medallion } from "./Portrait";

// The announcement of the last death plays first.
const END_DELAY_MS = 2000;
// Who watches goes on to the next match by themselves after this delay.
const WATCH_ON_MS = 20_000;

const COLUMNS = [
  { key: "kills", label: "end.kills", best: true },
  { key: "damage", label: "end.dealt", best: true },
  { key: "damageTaken", label: "end.taken", best: false },
  { key: "healingReceived", label: "end.healed", best: true },
] as const;

// (In French, 0 is singular too.)
const isOne = (n: number) => new Intl.PluralRules(currentLanguage()).select(n) === "one";

const rank = (player: MatchSummaryPlayer) => (SKIRMISH_CLASSES as readonly string[]).indexOf(player.classId);

export function MatchEnd() {
  const match = useHudStore((s) => s.match);
  const summary = useHudStore((s) => s.summary);
  const play = useHudStore((s) => s.play);
  const party = useHudStore((s) => s.party);
  const joinParty = useHudStore((s) => s.joinParty);
  const leaveGame = useHudStore((s) => s.leaveGame);
  const watching = useHudStore((s) => s.watching);
  const watch = useHudStore((s) => s.watch);
  useEffect(() => {
    if (!watching) return;
    const timer = setTimeout(() => watch(watching), WATCH_ON_MS);
    return () => clearTimeout(timer);
  }, [watching, watch]);
  const [shown, setShown] = useState(false);
  const again = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), END_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  // Enter starts another match.
  useEffect(() => {
    if (!shown) return;
    again.current?.focus({ preventScroll: true });
    // On <html>: the rest of the interface goes away (see eclipse.css).
    document.documentElement.classList.add("match-over");
    return () => document.documentElement.classList.remove("match-over");
  }, [shown]);
  if (!match || !shown) return null;

  const outcome = match.winner === -1 ? "draw" : match.winner === match.team ? "victory" : "defeat";
  const mine = match.round?.mine ?? 0;
  const theirs = match.round?.theirs ?? 0;
  const players = summary?.players ?? [];
  const top = Object.fromEntries(COLUMNS.map(({ key }) => [key, Math.max(0, ...players.map((p) => p[key]))]));
  const team = (ally: boolean) => {
    const rows = players.filter((p) => (p.team === match.team) === ally).sort((a, b) => rank(a) - rank(b));
    return (
      <section className={`ec-end-team ec-end-${ally ? "mine" : "theirs"}`}>
        <h2 className="ec-title">{t(watching ? (ally ? "skirmish.dawn" : "skirmish.dusk") : ally ? "end.yourTeam" : "end.opponents")}</h2>
        <div className="ec-end-columns" aria-hidden="true">
          {COLUMNS.map(({ key, label }) => (
            <span key={key}>{t(label)}</span>
          ))}
        </div>
        {rows.map((player) => (
          <div key={player.id} className="ec-end-player">
            <Medallion classId={player.classId} camp={ally ? match.camp : 1 - match.camp} ally={ally} />
            <div>
              <div className={`ec-end-name${player.id === summary?.selfId ? " ec-end-self" : ""}`}>
                <PlayedCharacter classId={player.classId} camp={ally ? match.camp : 1 - match.camp} player={player.name} />
              </div>
              <div className="ec-end-columns">
                {COLUMNS.map(({ key, label, best }) => (
                  <b key={key} className={best && player[key] > 0 && player[key] === top[key] ? "ec-top" : ""}>
                    <span className="sr-only">{t(label)} </span>
                    {formatNumber(player[key])}
                  </b>
                ))}
              </div>
            </div>
          </div>
        ))}
      </section>
    );
  };

  return (
    <div className="ec-end" role="dialog" aria-modal="true" aria-labelledby="ec-end-title">
      <div className="ec-end-head">
        <h1 id="ec-end-title" className={`ec-title ec-end-${watching && match.winner !== -1 ? "victory" : outcome}`}>
          {watching && match.winner !== -1 ? t(match.winner === 0 ? "watch.wonDawn" : "watch.wonDusk") : t(`end.${outcome}`)}
        </h1>
        <div className="ec-end-score">
          <span className="ec-mine">{mine}</span>
          <span className="ec-theirs">{theirs}</span>
        </div>
        <div className="ec-end-rounds" aria-hidden="true">
          {summary?.rounds?.map((winner, index) => (
            <i key={index} className={winner === match.team ? "ec-mine" : winner === 1 - match.team ? "ec-theirs" : ""}>
              {index + 1}
            </i>
          ))}
        </div>
        {!watching && <div>
          {t(isOne(mine) ? "end.roundsWon1" : "end.roundsWonN", { count: mine })}, {t(isOne(theirs) ? "end.roundsLost1" : "end.roundsLostN", { count: theirs })}
        </div>}
      </div>
      {summary && team(true)}
      {summary && team(false)}
      <div className="ec-end-actions">
        {match.party && <div>{t("party.series", { dawn: match.party.wins[0], dusk: match.party.wins[1] })}</div>}
        <button
          ref={again}
          className="ec-button ec-title"
          onClick={() => {
            audio.play(UI_SOUNDS.click);
            // Private room: back to its lobby, with the same players.
            if (watching) watch(watching);
            else if (party) joinParty(party);
            else play();
          }}
        >
          {t(watching ? "watch.next" : party ? "party.again" : "end.newMatch")}
        </button>
        <button className="ec-link" onClick={leaveGame}>
          {t("end.homeShort")}
        </button>
      </div>
    </div>
  );
}
