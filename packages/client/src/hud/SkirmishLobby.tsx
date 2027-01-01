// Lobby of the 3v3 format (see server/src/SkirmishRoom.ts; mockup validated on 2026-12-27).
// Both camps at the top, one's class on the left, its abilities on the right. One sentence says what to do now. There is no
// countdown: the host starts the match.
import { useCallback, useEffect, useRef, useState } from "react";
import { SKIRMISH_DIFFICULTIES, effectiveSkill, getAbility, skirmishCatalogue, skirmishClass, skirmishClasses, starterAbilities, barKey, type ClassId } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { UI_SOUNDS } from "../game/commonSounds";
import { abilityDescription, abilityName, classLine, skirmishSummary, t } from "../i18n";
import { lobbyPicture, preloadFightPictures } from "../pictures";
import { useHudStore, type PartyFrame } from "../store";
import { IS_TOUCH } from "../touch";
import { CharacterName } from "./CharacterName";
import { PingDisplay, SoundButton } from "./HudWidgets";
import { AbilityBook, placed } from "./lobby/AbilityBook";
import { AbilityText } from "./lobby/AbilityText";
import { LobbyChat } from "./lobby/LobbyChat";
import { Bust } from "./lobby/Fighter";
import { LobbyHeroes } from "./lobby/LobbyHeroes";
import { PartyAnnounce, PartyInvite, PartyTable } from "./lobby/PartyTable";
import { RoomAccess } from "./lobby/RoomAccess";
import { Hexagon, MiniBar, Plate, type Box } from "./lobby/Plate";
import { Stage, useStageScale } from "./lobby/Stage";

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });

// Places on the stage: computer, then phone.
const PLACES = IS_TOUCH
  ? {
      feet: { sides: [640, 992], self: 816, y: [622, 640], height: [250, 330] },
      heroes: box(420, 250, 780, 410),
      say: box(100, 566, 396, 0),
      row: (i: number, many: boolean) => (many ? box(112 + (i % 2) * 190, 14 + (i >> 1) * 106, 182, 99) : box(112, 14 + i * 135, 372, 127)),
      sheet: box(1148, 14, 446, 520),
      invite: box(1148, 544, 446, 88),
      announce: box(1376, 544, 218, 88),
      go: box(1148, 642, 446, 104),
      book: box(100, 14, 1032, 604),
    }
  : {
      feet: { sides: [590, 988], self: 789, y: [706, 726], height: [334, 416] },
      heroes: box(390, 260, 800, 520),
      say: box(430, 768, 718, 0),
      row: (i: number, many: boolean) => (many ? box(40 + (i % 2) * 184, 74 + (i >> 1) * 106, 176, 98) : box(40, 74 + i * 132, 360, 122)),
      sheet: box(1180, 30, 380, 744),
      invite: box(679, 262, 220, 54),
      announce: box(629, 322, 320, 34),
      go: box(1180, 786, 380, 88),
      book: box(40, 30, 1122, 690),
    };

export function SkirmishLobby() {
  const match = useHudStore((s) => s.match);
  const teammates = useHudStore((s) => s.teammates);
  const actions = useHudStore((s) => s.actions);
  const leaveGame = useHudStore((s) => s.leaveGame);
  useEffect(preloadFightPictures, []);
  const [shown, setShown] = useState(0);
  const [salute, setSalute] = useState<{ classId: string; n: number } | null>(null);
  const scale = useStageScale();

  const camp = match?.team ?? 0;
  const party = match?.party;
  const leading = !!party?.leading;
  const self = teammates.find((mate) => mate.isSelf);
  const mates = teammates.filter((mate) => !mate.isSelf);
  const classId = self?.classId || skirmishClasses(camp)[0];
  // (Who leads the room starts the match instead of being ready.)
  const ready = !!self?.ready && !leading;
  const classes = skirmishClasses(camp);
  const bars = useHudStore((s) => s.skirmishBars);
  const setBar = useHudStore((s) => s.setSkirmishBar);
  useEffect(() => actions?.setBars(bars), [actions, bars]);
  const barOf = (id: ClassId) => skirmishClass(id, camp, bars[barKey(id, camp)]).abilities;
  const abilities = barOf(classId);
  const catalogue = skirmishCatalogue(classId, camp);
  // The catalogue is open, and the ability picked, waiting for its place on the bar.
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const closeBook = useCallback(() => (setChoosing(false), setPicked(null)), []);
  // (Left with the keyboard: back on the button that opened it.)
  const leaveBook = useCallback(() => (closeBook(), changeButton.current?.focus()), [closeBook]);
  // Something else is asked of the player, or the bar is settled.
  const asked = !!party?.members.some((m) => m.asks && m.asks === party.members.find((one) => one.isSelf)?.id);
  useEffect(() => {
    if (asked || ready) closeBook();
  }, [asked, ready, camp, classId, closeBook]);
  const shownAbility = picked ?? abilities[shown] ?? abilities[0];
  const click = () => audio.play(UI_SOUNDS.click);
  const pickClass = (id: string) => {
    audio.play(UI_SOUNDS.classSelect);
    setShown(0);
    setSalute({ classId: id, n: (salute?.n ?? 0) + 1 });
    if (id !== classId) actions?.selectClass(id as ClassId);
  };

  // A place of the bar: shows its ability; in the catalogue, receives the one picked, or is picked itself.
  const pickPlace = (i: number) => {
    if (!choosing) return setShown(i);
    click();
    if (!picked || picked === abilities[i]) return setPicked(picked ? null : abilities[i]);
    setBar(classId, camp, placed(abilities, picked, i));
    setShown(i);
    setPicked(null);
  };

  if (!party) return null;
  const [title, text] = partySaying(party, ready);
  const change = catalogue.length > abilities.length && !ready && (
    <button ref={changeButton} type="button" className="lb-key lb-change" aria-expanded={choosing} onClick={() => (click(), choosing ? closeBook() : setChoosing(true))}>
      {t(choosing ? "skirmish.closeBook" : "skirmish.changeBar")}
    </button>
  );
  const ask = (
    <span className={picked ? "lb-sheet-ask" : ""} role="status">
      {t(!picked ? "skirmish.bar" : abilities.includes(picked) ? "skirmish.whereTo" : "skirmish.replaceWhich")}
    </span>
  );
  const backdrop = <div key={camp} className="lb-backdrop" style={{ backgroundImage: `url("${lobbyPicture(camp === 0 ? "dawn" : "dusk")}")` }} />;
  return (
    <Stage camp={camp} className={`lb-lobby lb-own-sound${choosing ? " lb-choosing" : ""}`} backdrop={backdrop}>
      <LobbyHeroes
        camp={camp}
        box={PLACES.heroes}
        scale={scale}
        salute={salute}
        places={[
          ...mates.slice(0, 2).map((mate, i) => ({ id: mate.id, classId: mate.classId, x: PLACES.feet.sides[i], y: PLACES.feet.y[0], height: PLACES.feet.height[0], behind: true })),
          { id: "self", classId, x: PLACES.feet.self, y: PLACES.feet.y[1], height: PLACES.feet.height[1], behind: false },
        ]}
      />

      <div className="lb-say" style={PLACES.say} role="status">
        <div className="lb-title">{title}</div>
        <div>{text}</div>
      </div>

      <PartyTable party={party} camp={camp} teammates={teammates} onMove={() => setShown(0)} />
      {/* (Phone: both share the same line.) */}
      <PartyInvite party={party} camp={camp} box={IS_TOUCH && party.hosting && party.announce ? { ...PLACES.invite, width: 218 } : PLACES.invite} />
      <PartyAnnounce party={party} camp={camp} box={PLACES.announce} />

      {!IS_TOUCH && <h2 className="lb-title lb-party-class">{t("skirmish.yourClass")}</h2>}
      {classes.map((id, i) => {
        const many = classes.length > 4;
        const place = PLACES.row(i, many);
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
              <span className="lb-title">
                <CharacterName classId={id} camp={camp} />
              </span>
              {!many && <MiniBar bar={barOf(id)} label={barOf(id).map(abilityName).join(", ")} />}
            </span>
          </Plate>
        );
      })}

      {leading && <OpponentsLevel />}
      {party.hosting && <RoomAccess password={party.password} />}

      <Plate kind="panel" camp={camp} box={PLACES.sheet} className="lb-sheet">
        <div className="lb-sheet-head">
          {/* (Phone: the question about the ability picked takes the place of the name.) */}
          {IS_TOUCH && picked ? ask : (
            <div className="lb-title">
              <CharacterName classId={classId} camp={camp} />
            </div>
          )}
          {/* (Phone: no room, and the list says in a few words what the class does, unless it is too long for that.) */}
          {(!IS_TOUCH || (classes.length > 4 && !picked)) && <div>{IS_TOUCH ? classLine(classId) : skirmishSummary(classId)}</div>}
        </div>
        {!IS_TOUCH && (
          <div className="lb-sheet-abilities">
            {ask}
            {change}
          </div>
        )}
        <div className="lb-abilities">
          {abilities.map((id, i) => (
            <button key={id} type="button" className={`lb-ability${picked && picked !== id ? " lb-ability-target" : ""}`} aria-pressed={id === shownAbility} aria-label={picked && picked !== id ? t("skirmish.replace", { name: abilityName(id) }) : abilityName(id)} onClick={() => pickPlace(i)}>
              <Hexagon abilityId={id} camp={camp} hot={id === shownAbility || !!picked} size={IS_TOUCH ? 100 : 78} />
              {!IS_TOUCH && (
                <span>
                  {abilityName(id)}
                  <small>{recharge(id)}</small>
                </span>
              )}
            </button>
          ))}
        </div>
        <AbilityText of={`${camp} ${classId} ${abilities.join()} ${shownAbility} ${choosing} ${picked} ${ready}`} label={abilityName(shownAbility)}>
          {IS_TOUCH && (
            <>
              {change}
              <div className="lb-ability-name">{abilityName(shownAbility)}</div>
              <small>{recharge(shownAbility)}</small>
            </>
          )}
          {abilityDescription(shownAbility)}
        </AbilityText>
      </Plate>

      {choosing && (
        <AbilityBook
          camp={camp}
          box={PLACES.book}
          catalogue={catalogue}
          bar={abilities}
          picked={picked}
          recharge={recharge}
          onPick={(id) => (click(), setPicked(id === picked ? null : id))}
          onReset={bars[barKey(classId, camp)] && (() => (click(), setBar(classId, camp, starterAbilities(classId, camp)), setPicked(null), changeButton.current?.focus()))}
          onClose={leaveBook}
        />
      )}

      <Plate
        kind="button"
        camp={camp}
        box={PLACES.go}
        className={`lb-go lb-title${party.running ? " lb-go-now" : ready ? " lb-go-off" : ""}`}
        button={{
          onClick: () => {
            click();
            // Its match is being played: come in, in the place of a bot.
            if (party.running) return actions?.enterMatch();
            if (leading) return actions?.launch();
            actions?.setReady(!ready);
          },
        }}
      >
        {t(party.running ? "party.enter" : leading ? "party.launch" : ready ? "skirmish.change" : "skirmish.ready")}
      </Plate>
      <div className="lb-foot">
        {/* (Phone: the button of the chat takes its room, see LobbyChat.) */}
        {!IS_TOUCH && <PingDisplay />}
        <button type="button" className="lb-quit" onClick={leaveGame}>
          {t("skirmish.leave")}
        </button>
        <SoundButton />
      </div>
      <LobbyChat party={party} camp={camp} />
    </Stage>
  );
}

// Who is awaited, and what for.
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
  if (others.length === 0) return party.password ? [t("party.say.friends"), t("party.say.friendsText")] : [t("party.say.alone"), t("party.say.aloneText")];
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

// The level of the opposing bots: "auto" (by default) follows the results of the matches, or a fixed level. Sent to
// the room at once, and when the lobby opens (the browser may have changed it since joining).
function OpponentsLevel() {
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
      <button type="button" className="lb-level" onClick={() => pick(next)}>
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
          <button key={level} type="button" aria-pressed={level === difficulty} onClick={() => pick(level)}>
            {t(`skirmish.level.${level}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
