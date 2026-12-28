// Private room, in the lobby: the link to share, and the members of both camps (who is there, ready, still fighting), whom
// the leader can remove.
import { useEffect, useRef, useState } from "react";
import { SKIRMISH_TEAM_SIZE } from "@arena/shared";
import { audio } from "../../audio/AudioManager";
import { UI_SOUNDS } from "../../game/commonSounds";
import { t, type TextKey } from "../../i18n";
import { partyLink } from "../../party";
import { useHudStore, type PartyFrame, type PartyMemberFrame } from "../../store";
import { IS_TOUCH } from "../../touch";
import { Plate } from "./Plate";

const PLACES = SKIRMISH_TEAM_SIZE * 2;
const COPIED_MS = 2500;
// On both sides of the head of one's character.
const INVITE = IS_TOUCH ? { left: 500, top: 116, width: 236, height: 88 } : { left: 440, top: 122, width: 250, height: 58 };
const MEMBERS = IS_TOUCH ? { left: 896, top: 116, width: 236, height: 88 } : { left: 888, top: 122, width: 250, height: 58 };
const PANEL = IS_TOUCH ? { left: 500, top: 212, width: 632, height: 440 } : { left: 489, top: 196, width: 600, height: 440 };

const stateOf = (m: PartyMemberFrame): TextKey => {
  if (m.place === "match") return "party.inMatch";
  if (m.place === "away") return "party.away";
  if (m.leader) return "party.leader";
  return m.ready ? "skirmish.mateReady" : "skirmish.choosing";
};

export function PartyBar({ party, camp }: { party: PartyFrame; camp: number }) {
  const actions = useHudStore((s) => s.actions);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  // The clipboard is refused: the link is shown, to be copied by hand.
  const [byHand, setByHand] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const link = partyLink(party.code);
  const click = () => audio.play(UI_SOUNDS.click);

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
      setOpen(true);
    }
  };

  return (
    <>
      <Plate kind="bar" camp={camp} hot box={INVITE} className="lb-party-button" button={{ onClick: () => void invite() }}>
        <span role="status">{t(copied ? "party.copied" : "party.invite")}</span>
      </Plate>
      <Plate
        kind="bar"
        camp={camp}
        hot={open}
        box={MEMBERS}
        className="lb-party-button"
        button={{
          "aria-expanded": open,
          onClick: () => {
            click();
            setOpen(!open);
          },
        }}
      >
        <span>{t("party.members", { count: party.members.length, max: PLACES })}</span>
      </Plate>
      {open && (
        <Plate kind="panel" camp={camp} box={PANEL} className="lb-party">
          <div className="lb-party-in">
            <div className="lb-party-score lb-title">{t("party.series", { dawn: party.wins[0], dusk: party.wins[1] })}</div>
            {byHand && <input className="lb-party-link" readOnly value={link} aria-label={t("party.link")} onFocus={(event) => event.target.select()} />}
            <ul>
              {party.members.map((m) => (
                <li key={m.id}>
                  <b className={m.isSelf ? "lb-lit" : ""}>{m.name}</b>
                  <span>{t(m.team === 0 ? "skirmish.dawn" : "skirmish.dusk")}</span>
                  <span className={m.place === "lobby" && (m.ready || m.leader) ? "lb-done" : ""}>{t(stateOf(m))}</span>
                  {party.leading && !m.isSelf ? (
                    <button
                      type="button"
                      aria-label={t("party.kickName", { name: m.name })}
                      onClick={() => {
                        click();
                        actions?.kick(m.id);
                      }}
                    >
                      {t("party.kick")}
                    </button>
                  ) : (
                    <i />
                  )}
                </li>
              ))}
            </ul>
          </div>
        </Plate>
      )}
    </>
  );
}
