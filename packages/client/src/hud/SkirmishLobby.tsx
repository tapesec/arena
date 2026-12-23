// Lobby of the 3v3 format (see server/src/SkirmishRoom.ts): the camp, among the places bots still hold, the class among
// those of the format with the abilities one starts with, and a "ready" button (the match starts when every player is
// ready, or when the countdown ends).
import { useEffect, useReducer } from "react";
import { SKIRMISH_CLASSES, SKIRMISH_DIFFICULTIES, SKIRMISH_TEAM_SIZE, SKILL_STEP, STARTER_ABILITIES, effectiveSkill, getClass, type ClassId } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { classIcon } from "../classIcons";
import { UI_SOUNDS } from "../game/commonSounds";
import { lobbyReady } from "../game/lobbyPriority";
import { className, classRole, classSummary, currentLanguage, t } from "../i18n";
import { useHudStore } from "../store";
import { IS_TOUCH } from "../touch";
import { LobbyAbility } from "./ClassSelectScreen";
import { ClassPortrait } from "./ClassPortrait";
import { SkinPicker } from "./SkinPicker";

const CAMPS = [
  { team: 0, name: "skirmish.dawn" },
  { team: 1, name: "skirmish.dusk" },
] as const;

export function SkirmishLobby() {
  const match = useHudStore((s) => s.match);
  const teammates = useHudStore((s) => s.teammates);
  const actions = useHudStore((s) => s.actions);
  const leaveGame = useHudStore((s) => s.leaveGame);
  // Nothing in 3D here: the game may preload its models at once (see lobbyPriority).
  useEffect(() => lobbyReady(), []);
  // A skin was chosen: the portraits follow.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const self = teammates.find((mate) => mate.isSelf);
  const team = match?.team ?? 0;
  const humans = match?.humans ?? [0, 0];
  const timeLeft = match?.timeLeft ?? 0;
  const ready = !!self?.ready;
  const click = () => audio.play(UI_SOUNDS.click);

  return (
    <div className="screen lobby-screen themed-screen skirmish-lobby">
      <header className="lobby-header">
        <h1>{t("skirmish.title")}</h1>
        <div className={`lobby-timer ${timeLeft <= 10 ? "lobby-timer-urgent" : ""}`}>
          <span className="lobby-timer-label">{t("lobby.startsIn")}</span>
          <strong className="lobby-countdown">{timeLeft} s</strong>
        </div>
        <p className="screen-hint">{t("skirmish.rules")}</p>
      </header>
      <div className="lobby-body">
        <section className="skirmish-step" aria-labelledby="skirmish-camp">
          <h2 id="skirmish-camp">{t("skirmish.pickCamp")}</h2>
          <div className="skirmish-camps">
            {CAMPS.map((camp) => {
              const mine = camp.team === team;
              const free = SKIRMISH_TEAM_SIZE - (humans[camp.team] ?? 0);
              return (
                <button
                  key={camp.team}
                  type="button"
                  className={`skirmish-camp skirmish-camp-${camp.team} ${mine ? "skirmish-camp-mine" : ""}`}
                  aria-pressed={mine}
                  disabled={!mine && (free <= 0 || ready)}
                  onClick={() => {
                    if (mine) return;
                    click();
                    actions?.selectTeam(camp.team);
                  }}
                >
                  <strong>{t(camp.name)}</strong>
                  <span>{mine ? t("skirmish.yourCamp") : free <= 0 ? t("skirmish.campFull") : t(free === 1 ? "skirmish.place1" : "skirmish.placeN", { count: free })}</span>
                </button>
              );
            })}
          </div>
        </section>
        <section className="skirmish-step" aria-labelledby="skirmish-class">
          <h2 id="skirmish-class">{t("skirmish.pickClass")}</h2>
          <div className={`lobby-cards skirmish-cards lobby-cards-camp-${team}`}>
            {SKIRMISH_CLASSES.map((id) => {
              const selected = self?.classId === id;
              return (
                <div key={id} className={`lobby-card ${selected ? "lobby-card-selected" : ""}`}>
                  <button
                    type="button"
                    className="lobby-card-pick"
                    aria-pressed={selected}
                    disabled={ready}
                    onClick={() => {
                      audio.play(UI_SOUNDS.classSelect);
                      actions?.selectClass(id as ClassId);
                    }}
                  >
                    <ClassPortrait classId={id} camp={team} />
                    <span className="lobby-card-title">
                      <span className="lobby-card-emblem" aria-hidden="true" dangerouslySetInnerHTML={{ __html: classIcon(id) }} />
                      <span className="class-name">{className(id)}</span>
                      <span className="class-role">{classRole(id)}</span>
                    </span>
                  </button>
                  {!IS_TOUCH && <p className="lobby-class-summary">{classSummary(id)}</p>}
                  <SkinPicker key={`${id}:${team}`} classId={id} camp={team} onChoose={redraw} />
                  <p className="skirmish-starter">{t("skirmish.starter")}</p>
                  <div className="lobby-abilities">
                    {(STARTER_ABILITIES[id] ?? []).map((abilityId, slot) => (
                      <LobbyAbility key={abilityId} abilityId={abilityId} slot={slot} chain={[]} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
        <aside className="roster">
          <h2>{t("lobby.yourTeam")}</h2>
          <div className="roster-lines">
            {teammates.map((mate) => (
              <div key={mate.id} className={`roster-line ${mate.isSelf ? "roster-self" : ""}`}>
                <span className="roster-name">
                  {mate.name}
                  {mate.isSelf && <span className="roster-tag">{t("lobby.you")}</span>}
                  {mate.isBot && <span className="roster-tag roster-bot">{t("lobby.bot")}</span>}
                  {!mate.isBot && mate.ready && <span className="roster-tag roster-leader">{t("skirmish.ready")}</span>}
                </span>
                <strong className="roster-class">{getClass(mate.classId) ? className(mate.classId) : ""}</strong>
              </div>
            ))}
          </div>
          <p className="screen-hint">{t("skirmish.hint")}</p>
          <OpponentsLevel disabled={ready} />
        </aside>
      </div>
      <button
        type="button"
        className={ready ? "secondary-button" : "primary-button"}
        onClick={() => {
          click();
          actions?.setReady(!ready);
        }}
      >
        {t(ready ? "skirmish.cancelReady" : "skirmish.ready")}
      </button>
      {ready && <p className="screen-hint">{t("skirmish.waiting")}</p>}
      <button className="link-button" onClick={leaveGame}>
        {t("lobby.leave")}
      </button>
    </div>
  );
}

// The level of the opposing bots: "auto" (by default) follows the results of the matches, or a fixed level. Sent to
// the room at once, and when the lobby opens (the browser may have changed it since joining).
function OpponentsLevel({ disabled }: { disabled: boolean }) {
  const actions = useHudStore((s) => s.actions);
  const difficulty = useHudStore((s) => s.skirmishDifficulty);
  const skill = useHudStore((s) => s.skirmishSkill);
  const setDifficulty = useHudStore((s) => s.setSkirmishDifficulty);
  const effective = effectiveSkill(difficulty, skill);
  useEffect(() => actions?.setSkill(effective), [actions, effective]);
  return (
    <div className="skirmish-level" role="group" aria-labelledby="skirmish-level">
      <h3 id="skirmish-level">{t("skirmish.opponents")}</h3>
      <div className="skirmish-level-choices">
        {SKIRMISH_DIFFICULTIES.map((level) => (
          <button
            key={level}
            type="button"
            className={`skirmish-level-choice${level === difficulty ? " skirmish-level-mine" : ""}`}
            aria-pressed={level === difficulty}
            disabled={disabled}
            onClick={() => {
              audio.play(UI_SOUNDS.click);
              setDifficulty(level);
            }}
          >
            {t(`skirmish.level.${level}`)}
          </button>
        ))}
      </div>
      <p className="skirmish-level-hint">
        {difficulty === "auto" ? t("skirmish.level.autoHint", { level: (Math.round(skill / SKILL_STEP) / 2).toLocaleString(currentLanguage(), { maximumFractionDigits: 1 }) }) : t("skirmish.level.fixedHint")}
      </p>
    </div>
  );
}
