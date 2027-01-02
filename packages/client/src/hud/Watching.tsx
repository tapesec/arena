// Watching a match without playing (gdd-3v3.md, "Spectateurs"): the band under the fight, the wait between two matches, and
// the way into the game from there, with its password if there is one.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PASSWORD_MAX_LENGTH, SKIRMISH_TEAM_SIZE, type EnterRefusal, type OpenRoom } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { UI_SOUNDS } from "../game/commonSounds";
import { t } from "../i18n";
import { enterRoom } from "../network";
import { useHudStore } from "../store";
import { IS_TOUCH } from "../touch";
import { useOpenRooms } from "./RoomList";
import { Notice } from "./StatusScreens";

const PLACES = SKIRMISH_TEAM_SIZE * 2;
const taken = (room: OpenRoom) => room.camps[0] + room.camps[1];
const click = () => audio.play(UI_SOUNDS.click);

function useWatchedRoom(): OpenRoom | undefined {
  const id = useHudStore((s) => s.watching?.id);
  return useOpenRooms().find((room) => room.id === id);
}

// "Join", once a place is free. Who came with the link has its code, and needs no password.
function JoinWatched({ room, className }: { room: OpenRoom; className: string }) {
  const code = useHudStore((s) => s.watching?.code);
  const joinParty = useHudStore((s) => s.joinParty);
  const [asking, setAsking] = useState(false);
  const [refusal, setRefusal] = useState<EnterRefusal | "network" | null>(null);
  // The try under way: closing the field, or leaving, gives it up.
  const current = useRef(0);
  const busy = useRef(false);
  const giveUp = () => {
    current.current++;
    busy.current = false;
  };
  useEffect(() => giveUp, []);
  const button = useRef<HTMLButtonElement>(null);

  const enter = async (password = "") => {
    if (code) return joinParty(code, "watch");
    if (busy.current) return;
    busy.current = true;
    const mine = ++current.current;
    setRefusal(null);
    const answer = await enterRoom(room.id, password).catch(() => ({ code: undefined, error: "network" as const }));
    if (mine !== current.current) return;
    busy.current = false;
    if (answer.code) joinParty(answer.code, "watch");
    else setRefusal(answer.error ?? "network");
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    click();
    void enter(String(new FormData(event.currentTarget).get("password") ?? ""));
  };
  const close = () => {
    giveUp();
    setAsking(false);
    setRefusal(null);
    requestAnimationFrame(() => button.current?.focus());
  };

  return (
    <div className="watch-join">
      {asking && room.locked && !code ? (
        <form onSubmit={submit} onKeyDown={(event) => event.key === "Escape" && close()}>
          <input name="password" autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={PASSWORD_MAX_LENGTH * 2} placeholder={t("party.access.password")} aria-label={t("party.access.password")} />
          <button type="submit" className={className}>
            {t("rooms.enter")}
          </button>
        </form>
      ) : (
        <button
          ref={button}
          type="button"
          className={className}
          onClick={() => {
            click();
            if (room.locked && !code) setAsking(true);
            else void enter();
          }}
        >
          {t("rooms.join")}
        </button>
      )}
      {refusal && (
        <span className="watch-error" role="alert">
          {t(`rooms.error.${refusal}`)}
        </span>
      )}
    </div>
  );
}

// In place of the bar of the fight.
export function WatchBand() {
  const room = useWatchedRoom();
  const leaveGame = useHudStore((s) => s.leaveGame);
  const over = useHudStore((s) => s.match?.phase === "ended" && s.matchTold);
  if (over) return null;
  return (
    <div className="ec-watch">
      <div className="ec-watch-text" role="status">
        <b className="ec-title">{room ? t("watch.title", { name: room.host }) : t("watch.titleAlone")}</b>
        {t(IS_TOUCH ? "party.entering.lookTouch" : "party.entering.look")}
      </div>
      {room && taken(room) < PLACES && <JoinWatched room={room} className="ec-watch-button" />}
      <button
        type="button"
        className="ec-link"
        onClick={() => {
          click();
          leaveGame();
        }}
      >
        {t("skirmish.leave")}
      </button>
    </div>
  );
}

// No match for now: the next one shows by itself (see network.ts, watchRoom).
export function WaitingToWatch() {
  const room = useWatchedRoom();
  const count = room ? taken(room) : 0;
  return (
    <Notice title={t("watch.waiting")} text={room ? t(count < PLACES ? "watch.waitingText" : "watch.waitingFull", { name: room.host, count }) : t("watch.waitingAlone")}>
      {room && count < PLACES && <JoinWatched room={room} className="lb-key lb-key-lit" />}
    </Notice>
  );
}
