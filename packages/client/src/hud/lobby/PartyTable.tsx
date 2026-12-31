// Private room, in the lobby: both camps side by side, who is in each and how far they are, with the score of the evening
// between them. One's allies show their class; the other camp only says who is there. To change camp, one clicks the
// other side: a free place is taken at once, a player is asked to trade places.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SKIRMISH_TEAM_SIZE, isSkirmishClass, skirmishClass } from "@arena/shared";
import { audio } from "../../audio/AudioManager";
import { UI_SOUNDS } from "../../game/commonSounds";
import { abilityName, characterName, t, type TextKey } from "../../i18n";
import { partyLink } from "../../party";
import { useHudStore, type PartyFrame, type PartyMemberFrame, type TeammateFrame } from "../../store";
import { IS_TOUCH } from "../../touch";
import { MiniBar, Plate, type Box } from "./Plate";

const CAMPS = ["skirmish.dawn", "skirmish.dusk"] as const;
const COPIED_MS = 2500;
const click = () => audio.play(UI_SOUNDS.click);

const Icon = ({ path, filled = false }: { path: string; filled?: boolean }) => (
  <svg className={filled ? "lb-icon lb-icon-filled" : "lb-icon"} viewBox="0 0 24 24" aria-hidden="true">
    <path d={path} />
  </svg>
);
const CHECK = "M4.5 12.5l5 5 10-11";
const CROSS = "M6 6l12 12M18 6L6 18";
const PLUS = "M12 4v16M4 12h16";
const CROWN = "M3 18.5h18v2.5H3zM3 7l5 4 4-7 4 7 5-4-2 9.5H5z";
const TRADE = "M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4";

const Sign = ({ path, filled, label }: { path: string; filled?: boolean; label: string }) => (
  <span className={filled ? "lb-roster-sign lb-roster-host" : "lb-roster-sign lb-roster-ready"} role="img" aria-label={label} title={label}>
    <Icon path={path} filled={filled} />
  </span>
);

// Where a member is, or how far in the lobby.
function State({ member: m }: { member: PartyMemberFrame }) {
  if (m.place !== "lobby") return t(m.place === "match" ? "party.inMatch" : "party.away");
  if (m.leader)
    return (
      <span className="lb-roster-host">
        <Icon path={CROWN} filled /> {t("party.leader")}
      </span>
    );
  if (!m.ready) return t(m.isSelf ? "skirmish.yourTurn" : "skirmish.choosing");
  return (
    <span className="lb-roster-ready">
      <Icon path={CHECK} /> {t("skirmish.mateReady")}
    </span>
  );
}

// onMove: one takes a free place in the other camp.
export function PartyTable({ party, camp, teammates, onMove }: { party: PartyFrame; camp: number; teammates: TeammateFrame[]; onMove: () => void }) {
  const actions = useHudStore((s) => s.actions);
  const self = party.members.find((m) => m.isSelf);
  const bots = teammates.filter((mate) => mate.isBot);
  // The host is asked to confirm before a member is turned out.
  const [kicking, setKicking] = useState<string | null>(null);
  // Its cross takes the focus back after "No", once.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!kicking) asked.current = null;
  }, [kicking]);

  // A member's row, with the host's cross at its end.
  const withKick = (m: PartyMemberFrame, row: ReactNode) => {
    if (!party.hosting || m.isSelf) return row;
    if (kicking !== m.id)
      return (
        <div key={m.id} className="lb-roster-kickable">
          {row}
          <button type="button" className="lb-roster-kick" autoFocus={asked.current === m.id} title={t("party.kick", { name: m.name })} aria-label={t("party.kick", { name: m.name })} onClick={() => (click(), (asked.current = m.id), setKicking(m.id))}>
            <Icon path={CROSS} />
          </button>
        </div>
      );
    const answer = (yes: boolean) => () => {
      click();
      setKicking(null);
      if (yes) actions?.kick(m.id);
    };
    return (
      <div key={m.id} className="lb-roster-row lb-roster-asked lb-roster-confirm">
        <b>{m.name}</b>
        <span>{t("party.kickAsk")}</span>
        <div className="lb-roster-answer" role="group" aria-label={t("party.kick", { name: m.name })}>
          <button type="button" onClick={answer(true)}>
            {t("party.accept")}
          </button>
          <button type="button" autoFocus onClick={answer(false)}>
            {t("party.refuse")}
          </button>
        </div>
      </div>
    );
  };

  const ally = (m: PartyMemberFrame) => {
    const mate = m.place === "lobby" ? teammates.find((one) => one.id === m.session) : undefined;
    // Their character and the abilities they chose; their state is then a sign after their name.
    if (mate?.classId && isSkirmishClass(mate.classId, camp)) {
      const bar = skirmishClass(mate.classId, camp, mate.bar).abilities;
      return withKick(
        m,
        <div key={m.id} className="lb-roster-row">
          <b className={m.isSelf ? "lb-roster-self" : ""}>
            {m.name}
            {m.leader ? <Sign path={CROWN} filled label={t("party.leader")} /> : m.ready && <Sign path={CHECK} label={t("skirmish.mateReady")} />}
          </b>
          <span className="lb-roster-bar">
            {characterName(mate.classId, camp)}
            <MiniBar bar={bar} label={bar.map(abilityName).join(", ")} />
          </span>
        </div>,
      );
    }
    return withKick(
      m,
      <div key={m.id} className="lb-roster-row">
        <b className={m.isSelf ? "lb-roster-self" : ""}>{m.name}</b>
        <span>
          <State member={m} />
        </span>
      </div>,
    );
  };

  const opponent = (m: PartyMemberFrame, full: boolean) => {
    if (self && m.asks === self.id) {
      const answer = (accept: boolean) => () => {
        click();
        actions?.answerSwap(m.id, accept);
      };
      return (
        <div key={m.id} className="lb-roster-row lb-roster-asking">
          <b>{m.name}</b>
          <span>{t("party.wantsSwap")}</span>
          <div className="lb-roster-answer">
            <button type="button" aria-label={t("party.acceptName", { name: m.name })} onClick={answer(true)}>
              {t("party.accept")}
            </button>
            <button type="button" aria-label={t("party.refuseName", { name: m.name })} onClick={answer(false)}>
              {t("party.refuse")}
            </button>
          </div>
        </div>
      );
    }
    const asked = self?.asks === m.id;
    const refused = !asked && self?.refusedBy === m.id;
    const content = (
      <>
        <b>{m.name}</b>
        <span>{asked ? t("party.asked") : refused ? t("party.refused") : <State member={m} />}</span>
      </>
    );
    // (Elsewhere, they could not answer; and not again right after a refusal.)
    if (!full || refused || m.place !== "lobby")
      return withKick(
        m,
        <div key={m.id} className="lb-roster-row">
          {content}
        </div>,
      );
    const label = t(asked ? "party.cancelSwap" : "party.swapWith", { name: m.name });
    return withKick(
      m,
      <button
        key={m.id}
        type="button"
        className={`lb-roster-row${asked ? " lb-roster-asked" : ""}`}
        title={label}
        onClick={() => {
          click();
          actions?.askSwap(asked ? null : m.id);
        }}
      >
        {content}
        <Icon path={asked ? CROSS : TRADE} />
      </button>,
    );
  };

  return (
    <div className="lb-roster">
      {CAMPS.map((name, team) => {
        const mine = team === camp;
        const members = party.members.filter((m) => m.team === team);
        const free = Math.max(0, SKIRMISH_TEAM_SIZE - members.length);
        return (
          <section key={name} className="lb-roster-camp" data-side={team} aria-label={t(name)}>
            <h2 className="lb-title">
              {t(name)} {mine && !IS_TOUCH && <small>{t("party.yourTeam")}</small>}
            </h2>
            {members.map((m) => (mine ? ally(m) : opponent(m, free === 0)))}
            {Array.from({ length: free }, (_, i) => {
              // (While some are still in the match, bots hold their places too: which one is this?)
              const bot = mine && bots.length === free ? bots[i] : undefined;
              if (mine)
                return (
                  <div key={i} className="lb-roster-row lb-roster-free">
                    <b>{t("party.free")}</b>
                    <span>{bot?.classId ? t("party.botClass", { name: characterName(bot.classId, camp) }) : t("party.bot")}</span>
                  </div>
                );
              return (
                <button
                  key={i}
                  type="button"
                  className="lb-roster-row lb-roster-free"
                  onClick={() => {
                    click();
                    onMove();
                    actions?.selectTeam(team);
                  }}
                >
                  <b>{t("party.moveHere")}</b>
                  <span>{t("party.bot")}</span>
                  <Icon path={PLUS} />
                </button>
              );
            })}
          </section>
        );
      })}
      <div className="lb-roster-score">
        <div className="lb-title" role="img" aria-label={t("party.series", { dawn: party.wins[0], dusk: party.wins[1] })}>
          <i>{party.wins[0]}</i> - <i>{party.wins[1]}</i>
        </div>
        {t("party.scoreLabel")}
      </div>
    </div>
  );
}

// The link to share: one button for the room, as long as it has a place left, in either camp.
export function PartyInvite({ party, camp, box }: { party: PartyFrame; camp: number; box: Box }) {
  const [copied, setCopied] = useState(false);
  // The clipboard is refused: the link is shown, to be copied by hand.
  const [byHand, setByHand] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const link = partyLink(party.code);
  const full = party.members.length >= SKIRMISH_TEAM_SIZE * 2;
  // (Back to the button: a link that shows again would take the focus.)
  useEffect(() => {
    if (full) setByHand(false);
  }, [full]);
  if (full) return null;

  const invite = async () => {
    click();
    try {
      // Phone: its own sharing menu. (Closed without choosing: nothing to say.)
      if (IS_TOUCH && navigator.share) return await navigator.share({ title: "Twilight Rift", text: t("party.shareText"), url: link });
      await navigator.clipboard.writeText(link);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setByHand(true);
    }
  };

  if (byHand) return <input className="lb-party-link" style={IS_TOUCH ? { ...box } : { ...box, left: box.left - 90, width: box.width + 180 }} readOnly autoFocus value={link} aria-label={t("party.link")} onFocus={(event) => event.target.select()} />;
  return (
    <Plate kind="bar" camp={camp} hot box={box} className="lb-invite" button={{ onClick: () => void invite() }}>
      <span role="status">{t(copied ? "party.copied" : "party.invite")}</span>
    </Plate>
  );
}

// Players of the Discord server can be called too, by the host of the room. The others see that it is announced.
export function PartyAnnounce({ party, camp, box }: { party: PartyFrame; camp: number; box: Box }) {
  const actions = useHudStore((s) => s.actions);
  const { announce, hosting } = party;
  const on = announce === "on";
  const full = party.members.length >= SKIRMISH_TEAM_SIZE * 2;
  if (!announce || (!on && (!hosting || full))) return null;
  if (!hosting)
    return IS_TOUCH ? null : (
      <div className="lb-announce" style={box}>
        {t("party.announce.onOthers")}
      </div>
    );
  const label = t(`party.announce.${announce}${IS_TOUCH ? "Short" : ""}` as TextKey);
  const button = {
    disabled: announce === "wait",
    title: on ? undefined : t("party.announce.hint"),
    onClick: () => {
      click();
      actions?.announce(!on);
    },
  };
  if (!IS_TOUCH)
    return (
      <button type="button" className="lb-announce" style={box} {...button}>
        {label}
      </button>
    );
  return (
    <Plate kind="bar" camp={camp} hot={on} box={box} className="lb-invite" button={{ ...button, "aria-label": t(`party.announce.${announce}`) }}>
      <span>{label}</span>
    </Plate>
  );
}
