// Screens between two others: connecting, refused, or gone from a match or a private room. A plate of obsidian over the
// backdrop of the lobby, like the rest of the interface.
import { useEffect, type ReactNode } from "react";
import { audio } from "../audio/AudioManager";
import { UI_SOUNDS } from "../game/commonSounds";
import { t, type TextKey } from "../i18n";
import { lobbyPicture } from "../pictures";
import { useHudStore, type PartyLeft } from "../store";
import { IS_TOUCH } from "../touch";
import { Plate, type Box } from "./lobby/Plate";
import { STAGE, Stage } from "./lobby/Stage";

const centred = (top: number, width: number, height: number): Box => ({ left: (STAGE.width - width) / 2, top, width, height });
const PANEL = IS_TOUCH ? centred(150, 880, 460) : centred(230, 720, 400);
const ACTION = IS_TOUCH ? centred(410, 460, 104) : centred(460, 380, 88);
// With something to do inside, it is taller by this much, above the action.
const MORE = IS_TOUCH ? 120 : 90;
const taller = (box: Box, by: number): Box => ({ ...box, height: box.height + by });
const lower = (box: Box, by: number): Box => ({ ...box, top: box.top + by });

// Nothing to do but wait. (No backdrop: that of the lobby, of one's camp, comes in right after.)
export function WaitingScreen({ text }: { text: string }) {
  return (
    <Stage camp={1} backdrop={null}>
      <p className="lb-status-wait lb-title" role="status">
        {text}
      </p>
    </Stage>
  );
}

// The way home is the only one, or the second choice under the action.
// (children: something to do inside the panel.)
export function Notice({ title, text, action, onAction, children }: { title: string; text: string; action?: string; onAction?: () => void; children?: ReactNode }) {
  const leaveGame = useHudStore((s) => s.leaveGame);
  const press = (then: () => void) => () => {
    audio.play(UI_SOUNDS.click);
    then();
  };
  return (
    <Stage camp={1} backdrop={<div className="lb-backdrop" style={{ backgroundImage: `url("${lobbyPicture("dusk")}")` }} />}>
      <Plate kind="panel" camp={1} box={children ? taller(PANEL, MORE) : PANEL} className="lb-status-panel">
        <div className={`lb-status-text${children ? " lb-status-more" : ""}`} role="alert">
          <h1 className="lb-title">{title}</h1>
          <p>{text}</p>
        </div>
        {children}
      </Plate>
      <Plate kind="button" camp={1} box={children ? lower(ACTION, MORE) : ACTION} className="lb-status-action lb-title" button={{ onClick: press(onAction ?? leaveGame) }}>
        {action ?? t("connect.back")}
      </Plate>
      {onAction && (
        <button type="button" className="lb-status-back" onClick={press(leaveGame)}>
          {t("connect.back")}
        </button>
      )}
    </Stage>
  );
}

// Refusals of a private room (see server/src/party.ts).
const REFUSALS: Record<string, [title: TextKey, text: TextKey]> = {
  full: ["party.refused.full", "party.refused.fullText"],
  kicked: ["party.left.kicked", "party.left.kickedText"],
  "watch.gone": ["watch.gone", "watch.goneText"],
  "watch.full": ["watch.full", "watch.fullText"],
  "watch.kicked": ["party.left.kicked", "party.left.kickedText"],
  badLink: ["party.refused.badLink", "party.refused.badLinkText"],
};

export function ErrorScreen({ message }: { message: string | null }) {
  const party = useHudStore((s) => s.party);
  const joinParty = useHudStore((s) => s.joinParty);
  const watching = useHudStore((s) => s.watching);
  const watch = useHudStore((s) => s.watch);
  const refusal = (party || watching) && message ? REFUSALS[message] : undefined;
  // (Technical, in English: for whoever looks into it.)
  useEffect(() => {
    if (!refusal) console.warn("Connection failed:", message);
  }, [refusal, message]);
  // Full: from the stands, one sees when a place is free. Otherwise, it may work by now.
  const again =
    party && message === "full"
      ? { action: t("watch.button"), onAction: () => watch({ code: party }) }
      : watching && (!refusal || message === "watch.full")
        ? { action: t("party.retry"), onAction: () => watch(watching) }
        : party && !refusal
          ? { action: t("party.retry"), onAction: () => joinParty(party, "rejoin") }
          : {};
  return <Notice title={t(refusal ? refusal[0] : "connect.failed")} text={t(refusal ? refusal[1] : "connect.failedText")} {...again} />;
}

// Loading too long: a bot took the player's place at the start of the fight.
export function ReplacedScreen() {
  const party = useHudStore((s) => s.party);
  const joinParty = useHudStore((s) => s.joinParty);
  return <Notice title={t("loading.replaced")} text={t("loading.replacedText")} {...(party ? { action: t("party.rejoin"), onAction: () => joinParty(party, "rejoin") } : {})} />;
}

// Out of the room: place taken from another tab, connection lost, turned out by its host, or closed for want of a sign of life.
export function PartyLeftScreen({ why }: { why: PartyLeft }) {
  const party = useHudStore((s) => s.party);
  const joinParty = useHudStore((s) => s.joinParty);
  const watching = useHudStore((s) => s.watching);
  const watch = useHudStore((s) => s.watch);
  if (watching) return <Notice title={t(`party.left.${why}`)} text={t(why === "lost" ? "watch.lostText" : `party.left.${why}Text`)} {...(why === "lost" ? { action: t("party.retry"), onAction: () => watch(watching) } : {})} />;
  return <Notice title={t(`party.left.${why}`)} text={t(`party.left.${why}Text`)} {...(party && (why === "lost" || why === "idle") ? { action: t("party.rejoin"), onAction: () => joinParty(party, "rejoin") } : {})} />;
}
