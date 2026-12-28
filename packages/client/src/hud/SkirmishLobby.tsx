// Lobby of the 3v3 format (see server/src/SkirmishRoom.ts; mockup validated on 2026-12-27).
// Three steps in reading order: the camp, the class, Ready. One sentence at the top says what to do now; the rest (team,
// abilities, level of the bots) informs or can be set, but is not a step. The match starts when every player is ready,
// or when the countdown ends.
import { useEffect, useState } from "react";
import { SKIRMISH_DIFFICULTIES, SKIRMISH_TEAM_SIZE, effectiveSkill, getAbility, skirmishClasses, starterAbilities, type ClassId } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { UI_SOUNDS } from "../game/commonSounds";
import { abilityDescription, abilityName, className, classLine, skirmishSummary, t, type TextKey } from "../i18n";
import { lobbyPicture, preloadFightPictures } from "../pictures";
import { useHudStore, type PartyFrame, type TeammateFrame } from "../store";
import { IS_TOUCH } from "../touch";
import { Bust } from "./lobby/Fighter";
import { LobbyHeroes } from "./lobby/LobbyHeroes";
import { PartyAnnounce, PartyInvite, PartyTable } from "./lobby/PartyTable";
import { Hexagon, Plate, type Box } from "./lobby/Plate";
import { Stage, useStageScale } from "./lobby/Stage";

const CAMPS = [
  { team: 0, name: "skirmish.dawn", kind: "dawn" },
  { team: 1, name: "skirmish.dusk", kind: "dusk" },
] as const;
// Seconds left under which the countdown turns red.
const LATE = 10;

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });

// Places on the stage: computer, then phone.
const PLACES = IS_TOUCH
  ? {
      feet: { sides: [628, 1004], self: 816, y: [540, 562], height: [330, 410] },
      heroes: box(420, 0, 780, 640),
      say: box(500, 18, 632, 0),
      steps: [[112, 14], [112, 168], [1148, 590]],
      camps: [box(112, 64, 136, 90), box(256, 64, 228, 90)],
      row: (i: number, many: boolean) => (many ? box(112 + (i % 2) * 190, 220 + (i >> 1) * 106, 182, 99) : box(112, 220 + i * 133, 372, 125)),
      mate: (i: number) => box(512 + i * 206, 572, 196, 80),
      sheet: box(1148, 18, 446, 560),
      go: box(1148, 642, 446, 104),
    }
  : {
      feet: { sides: [566, 1012], self: 789, y: [712, 734], height: [430, 560] },
      heroes: box(300, 20, 980, 800),
      say: box(430, 26, 718, 0),
      steps: [[40, 28], [40, 176], [1180, 742]],
      camps: [box(40, 74, 138, 76), box(186, 74, 214, 76)],
      row: (i: number, many: boolean) => (many ? box(40 + (i % 2) * 184, 222 + (i >> 1) * 106, 176, 98) : box(40, 222 + i * 132, 360, 122)),
      mate: (i: number) => box(412 + i * 256, 762, 242, 76),
      sheet: box(1180, 30, 380, 690),
      go: box(1180, 786, 380, 88),
    };

// Private room: both camps at the top, in place of the choice of the camp and of the allies under the characters.
const PARTY_PLACES: typeof PLACES & { invite: Box; announce: Box } = IS_TOUCH
  ? {
      ...PLACES,
      feet: { sides: [640, 992], self: 816, y: [622, 640], height: [250, 330] },
      heroes: box(420, 250, 780, 410),
      say: box(100, 566, 396, 0),
      row: (i, many) => (many ? box(112 + (i % 2) * 190, 14 + (i >> 1) * 106, 182, 99) : box(112, 14 + i * 135, 372, 127)),
      sheet: box(1148, 14, 446, 520),
      invite: box(1148, 544, 446, 88),
      announce: box(1376, 544, 218, 88),
    }
  : {
      ...PLACES,
      feet: { sides: [590, 988], self: 789, y: [706, 726], height: [334, 416] },
      heroes: box(390, 260, 800, 520),
      say: box(430, 768, 718, 0),
      row: (i, many) => (many ? box(40 + (i % 2) * 184, 74 + (i >> 1) * 106, 176, 98) : box(40, 74 + i * 132, 360, 122)),
      invite: box(679, 262, 220, 54),
      announce: box(629, 322, 320, 34),
    };

const Check = () => (
  <svg className="lb-check" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4.5 12.5l5 5 10-11" />
  </svg>
);

export function SkirmishLobby() {
  const match = useHudStore((s) => s.match);
  const teammates = useHudStore((s) => s.teammates);
  const actions = useHudStore((s) => s.actions);
  const leaveGame = useHudStore((s) => s.leaveGame);
  useEffect(preloadFightPictures, []);
  // The class was picked (even the one already proposed): the second step is done.
  const [picked, setPicked] = useState(false);
  const [shown, setShown] = useState(0);
  const [salute, setSalute] = useState<{ classId: string; n: number } | null>(null);
  const scale = useStageScale();

  const camp = match?.team ?? 0;
  const humans = match?.humans ?? [0, 0];
  // (A private room has no countdown: its leader starts the match.)
  const party = match?.party;
  const places = party ? PARTY_PLACES : PLACES;
  const timeLeft = party ? Infinity : (match?.timeLeft ?? 0);
  const leading = !!party?.leading;
  const self = teammates.find((mate) => mate.isSelf);
  const mates = teammates.filter((mate) => !mate.isSelf);
  const classId = self?.classId || skirmishClasses(camp)[0];
  // (Who leads a private room starts the match instead of being ready.)
  const ready = !!self?.ready && !leading;
  const step = ready ? 0 : picked ? 3 : 2;
  const classes = skirmishClasses(camp);
  const abilities = starterAbilities(classId, camp);
  const shownAbility = abilities[shown] ?? abilities[0];
  const click = () => audio.play(UI_SOUNDS.click);
  const pickClass = (id: string) => {
    audio.play(UI_SOUNDS.classSelect);
    setPicked(true);
    setShown(0);
    setSalute({ classId: id, n: (salute?.n ?? 0) + 1 });
    if (id !== classId) actions?.selectClass(id as ClassId);
  };

  const [title, text] = party ? partySaying(party, ready) : saying({ timeLeft, ready, picked, name: className(classId), mates, opponents: (humans[1 - camp] ?? 0) > 0 });
  const backdrop = <div key={camp} className="lb-backdrop" style={{ backgroundImage: `url("${lobbyPicture(camp === 0 ? "dawn" : "dusk")}")` }} />;
  return (
    <Stage camp={camp} className={`lb-lobby${party ? " lb-lobby-party" : ""}`} backdrop={backdrop}>
      <LobbyHeroes
        camp={camp}
        box={places.heroes}
        scale={scale}
        salute={salute}
        places={[
          ...mates.slice(0, 2).map((mate, i) => ({ id: mate.id, classId: mate.classId, x: places.feet.sides[i], y: places.feet.y[0], height: places.feet.height[0], behind: true })),
          { id: "self", classId, x: places.feet.self, y: places.feet.y[1], height: places.feet.height[1], behind: false },
        ]}
      />

      <div className="lb-say" style={places.say} role="status">
        <div className="lb-title">{title}</div>
        <div>{text}</div>
      </div>

      {party && <PartyTable party={party} camp={camp} teammates={teammates} onMove={() => setShown(0)} />}
      {/* (Phone: both share the same line.) */}
      {party && <PartyInvite party={party} camp={camp} box={IS_TOUCH && party.hosting && party.announce ? { ...PARTY_PLACES.invite, width: 218 } : PARTY_PLACES.invite} />}
      {party && <PartyAnnounce party={party} camp={camp} box={PARTY_PLACES.announce} />}

      {!party && <Step number={1} now={step} ready={ready} label={t("skirmish.yourCamp")} />}
      {!party && CAMPS.map(({ team, name, kind }) => {
        const mine = team === camp;
        const free = SKIRMISH_TEAM_SIZE - (humans[team] ?? 0);
        return (
          <Plate
            key={team}
            kind={kind}
            camp={camp}
            box={places.camps[team]}
            hot={mine}
            className={ready ? "lb-locked" : ""}
            button={{
              "aria-pressed": mine,
              disabled: ready || (!mine && free <= 0),
              onClick: () => {
                if (mine) return;
                click();
                setPicked(false);
                setShown(0);
                actions?.selectTeam(team);
              },
            }}
          >
            <span className="lb-camp">
              <span className="lb-title">{t(name)}</span>
              <span>{mine ? t("skirmish.campPicked") : free <= 0 ? t("skirmish.campFull") : t(free === 1 ? "skirmish.freeOne" : "skirmish.freeMany", { count: free })}</span>
            </span>
          </Plate>
        );
      })}

      {!party && <Step number={2} now={step} ready={ready} label={t("skirmish.yourClass")} />}
      {party && !IS_TOUCH && <h2 className="lb-title lb-party-class">{t("skirmish.yourClass")}</h2>}
      {classes.map((id, i) => {
        const many = classes.length > 4;
        const place = places.row(i, many);
        return (
          <Plate
            key={id}
            kind="class"
            camp={camp}
            box={place}
            hot={id === classId}
            className={`${many ? "lb-row-mini" : ""}${ready ? " lb-locked" : ""}`}
            picture={<Bust classId={id} camp={camp} width={many ? place.width * 0.86 : place.height * 1.55} height={place.height - 6} />}
            button={{ "aria-pressed": id === classId, disabled: ready, onClick: () => pickClass(id) }}
          >
            <span className="lb-row">
              <span className="lb-title">{className(id)}</span>
              {!many && <span className="lb-row-line">{classLine(id)}</span>}
            </span>
          </Plate>
        );
      })}

      {(!party || leading) && <OpponentsLevel disabled={ready} />}
      {!party && [mates[0], self, mates[1]].map((mate, i) => mate && <Mate key={mate.id} mate={mate} camp={camp} place={places.mate(i)} />)}

      <Plate kind="panel" camp={camp} box={places.sheet} className="lb-sheet">
        <div className="lb-sheet-head">
          <div className="lb-title">{className(classId)}</div>
          <div>{IS_TOUCH ? classLine(classId) : skirmishSummary(classId)}</div>
        </div>
        {!IS_TOUCH && <div className="lb-sheet-abilities">{t("skirmish.abilities")}</div>}
        <div className="lb-abilities">
          {abilities.map((id, i) => (
            <button key={id} type="button" className="lb-ability" aria-pressed={id === shownAbility} aria-label={abilityName(id)} onClick={() => setShown(i)}>
              <Hexagon abilityId={id} camp={camp} hot={id === shownAbility} size={IS_TOUCH ? 100 : 78} />
              {!IS_TOUCH && (
                <span>
                  {abilityName(id)}
                  <small>{recharge(id)}</small>
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="lb-ability-text">
          {IS_TOUCH && (
            <>
              <div className="lb-ability-name">{abilityName(shownAbility)}</div>
              <small>{recharge(shownAbility)}</small>
            </>
          )}
          {abilityDescription(shownAbility)}
        </div>
      </Plate>

      {!party && <Step number={3} now={step} ready={ready} label={t(ready ? "skirmish.stepWaiting" : "skirmish.stepFight")} />}
      {!party && (
        <div className="lb-clock">
          {t("skirmish.departure")} <b className={timeLeft <= LATE ? "lb-late" : ""}>{timeLeft} s</b>
        </div>
      )}
      <Plate
        kind="button"
        camp={camp}
        box={places.go}
        className={`lb-go lb-title${party?.running ? " lb-go-now" : ready ? " lb-go-off" : step === 3 ? " lb-go-now" : ""}`}
        button={{
          onClick: () => {
            click();
            setPicked(true);
            // Its match is being played: come in, in the place of a bot.
            if (party?.running) return actions?.enterMatch();
            if (leading) return actions?.launch();
            actions?.setReady(!ready);
          },
        }}
      >
        {t(party?.running ? "party.enter" : leading ? "party.launch" : ready ? "skirmish.change" : "skirmish.ready")}
      </Plate>
      <button type="button" className="lb-quit" onClick={leaveGame}>
        {t("skirmish.leave")}
      </button>
    </Stage>
  );
}

// Private room: who is awaited, and what for.
function partySaying(party: PartyFrame, ready: boolean): [string, string] {
  const self = party.members.find((m) => m.isSelf);
  const others = party.members.filter((m) => !m.isSelf);
  const asking = self && others.find((m) => m.asks === self.id);
  if (asking) return [t("party.say.swap", { name: asking.name }), t("party.say.swapText")];
  const leader = party.members.find((m) => m.leader)?.name ?? "";
  if (party.running) {
    const [dawn, dusk] = party.running.wins;
    return [t("party.say.running", { round: party.running.round }), t("party.say.runningText", { dawn, dusk })];
  }
  if (others.length === 0) return [t("party.say.alone"), t("party.say.aloneText")];
  if (party.leading) {
    const waited = others.filter((m) => m.place !== "lobby" || !m.ready);
    if (waited.length === 0) return [t("party.say.allReady"), t("party.say.allReadyText")];
    return [t("party.say.leading"), t("party.say.leadingText", { names: waited.slice(0, 2).map((m) => m.name).join(", ") + (waited.length > 2 ? ` +${waited.length - 2}` : "") })];
  }
  return ready ? [t("skirmish.say.ready"), t("party.say.waitingLeader", { name: leader })] : [t("skirmish.pickClass"), t("party.say.pickText", { name: leader })];
}

const recharge = (abilityId: string) => {
  const cooldown = getAbility(abilityId)?.cooldown ?? 0;
  return cooldown > 0 ? t("ability.cooldownSec", { seconds: cooldown }) : t("skirmish.noCooldown");
};

// What to do now, or what one waits for.
function saying({ timeLeft, ready, picked, name, mates, opponents }: { timeLeft: number; ready: boolean; picked: boolean; name: string; mates: TeammateFrame[]; opponents: boolean }): [string, string] {
  if (timeLeft <= 0) return [t("skirmish.say.go"), t("skirmish.say.goText")];
  if (ready) {
    // (Whether the players of the other camp are ready is not sent.)
    const waited = mates.find((mate) => !mate.isBot && !mate.ready);
    return [t("skirmish.say.ready"), waited ? t("skirmish.say.waitingFor", { name: waited.name }) : t(opponents ? "skirmish.say.waitingOthers" : "skirmish.say.waiting")];
  }
  if (timeLeft <= LATE) return [t("skirmish.say.late"), t("skirmish.say.lateText", { name })];
  if (picked) return [t("skirmish.say.picked", { name }), t("skirmish.say.pickedText")];
  return [t("skirmish.pickClass"), t("skirmish.say.pickText")];
}

function Step({ number, now, ready, label }: { number: number; now: number; ready: boolean; label: string }) {
  const done = ready || number < now;
  const [left, top] = PLACES.steps[number - 1];
  return (
    <div className={`lb-step${number === now ? " lb-step-now" : ""}`} style={{ left, top }} aria-current={number === now ? "step" : undefined}>
      <i>{done ? <Check /> : number}</i>
      <b className="lb-title">{label}</b>
      {done && <span className="sr-only">{t("skirmish.stepDone")}</span>}
    </div>
  );
}

function Mate({ mate, camp, place }: { mate: TeammateFrame; camp: number; place: Box }) {
  const done = mate.isBot || mate.ready;
  const state: TextKey = done ? "skirmish.mateReady" : mate.isSelf ? "skirmish.yourTurn" : "skirmish.choosing";
  return (
    <Plate kind="bar" camp={camp} box={place} hot={mate.isSelf}>
      <div className="lb-mate">
        <div className={`lb-mate-name${mate.isSelf ? " lb-lit" : ""}`}>
          <span>{mate.name}</span>
          {!IS_TOUCH && <em>{t(mate.isSelf ? "skirmish.tagYou" : mate.isBot ? "skirmish.tagBot" : "skirmish.tagPlayer")}</em>}
        </div>
        <div>
          {!IS_TOUCH && mate.classId && `${className(mate.classId)}, `}
          <span className={done ? "lb-done" : ""}>
            {done && <Check />}
            {t(state)}
          </span>
        </div>
      </div>
    </Plate>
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
  const pick = (level: (typeof SKIRMISH_DIFFICULTIES)[number]) => {
    audio.play(UI_SOUNDS.click);
    setDifficulty(level);
  };
  // Phone: one button, which goes through the levels.
  if (IS_TOUCH) {
    const next = SKIRMISH_DIFFICULTIES[(SKIRMISH_DIFFICULTIES.indexOf(difficulty) + 1) % SKIRMISH_DIFFICULTIES.length];
    return (
      <button type="button" className="lb-level" disabled={disabled} onClick={() => pick(next)}>
        {t("skirmish.opponents")} <b>{t(`skirmish.level.${difficulty}`)}</b>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </button>
    );
  }
  return (
    <div className="lb-level" role="group" aria-labelledby="lb-level">
      <span id="lb-level">{t("skirmish.opponentsLevel")}</span>
      <div className="lb-level-choices">
        {SKIRMISH_DIFFICULTIES.map((level) => (
          <button key={level} type="button" aria-pressed={level === difficulty} disabled={disabled} onClick={() => pick(level)}>
            {t(`skirmish.level.${level}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
