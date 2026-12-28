// Rooms open now (gdd-3v3.md, "Salons"; mockup validated on 2026-12-28): who hosts, places taken in each camp, how far the
// match is. A locked one asks for its password on its own line.
import { useEffect, useRef, useState } from "react";
import { PASSWORD_MAX_LENGTH, SKIRMISH_TEAM_SIZE, type EnterRefusal, type OpenRoom } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { UI_SOUNDS } from "../game/commonSounds";
import { t } from "../i18n";
import { enterRoom, fetchRooms } from "../network";
import { IS_TOUCH } from "../touch";
import { Plate, type Box } from "./lobby/Plate";

const PANEL: Box = IS_TOUCH ? { left: 144, top: 34, width: 1400, height: 712 } : { left: 260, top: 70, width: 1080, height: 760 };
const CREATE: Box = IS_TOUCH ? { left: 1080, top: 622, width: 400, height: 92 } : { left: 956, top: 718, width: 320, height: 72 };
const LOCK = "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z";
const REFRESH_MS = 5000;

// Read again from time to time, while the page is on screen. (Server out of reach: the last answer stays.)
export function useOpenRooms(): OpenRoom[] {
  const [rooms, setRooms] = useState<OpenRoom[]>([]);
  useEffect(() => {
    let gone = false;
    const read = () => {
      if (document.hidden) return;
      fetchRooms()
        .then((next) => !gone && setRooms(next))
        .catch(() => undefined);
    };
    read();
    const timer = setInterval(read, REFRESH_MS);
    document.addEventListener("visibilitychange", read);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  return rooms;
}

const Places = ({ camps: [dawn, dusk] }: { camps: [number, number] }) => (
  <span className="lb-room-places" role="img" aria-label={t("rooms.places", { dawn, dusk })}>
    {[dawn, dusk].map((taken, camp) => (
      <span key={camp} data-side={camp}>
        {Array.from({ length: SKIRMISH_TEAM_SIZE }, (_, i) => (
          <i key={i} className={i < taken ? "lb-room-taken" : ""} />
        ))}
      </span>
    ))}
  </span>
);

interface RoomListProps {
  rooms: OpenRoom[];
  onEnter: (code: string) => void;
  onCreate: () => void;
  onWatch: (id: string) => void;
  onClose: () => void;
}

export function RoomList({ rooms, onEnter, onCreate, onWatch, onClose }: RoomListProps) {
  // The room whose password is asked for, and what the last try gave.
  const [asking, setAsking] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ id: string; why: EnterRefusal | "network" } | null>(null);
  const busy = useRef(false);
  // The try under way (closing its field or the list gives it up).
  const current = useRef(0);
  // Its "Join" takes the focus back when its password is no longer asked for.
  const asked = useRef<string | null>(null);
  // Nothing moves under the pointer: the order of the opening stays, new rooms go to the end.
  const order = useRef<string[]>([]);
  for (const { id } of rooms) if (!order.current.includes(id)) order.current.push(id);
  const shown = order.current.flatMap((id) => rooms.find((room) => room.id === id) ?? []);
  useEffect(() => {
    if (!asking) asked.current = null;
  }, [asking]);
  const giveUp = () => {
    current.current++;
    busy.current = false;
  };
  useEffect(() => giveUp, []);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // (The open language menu takes it first.)
      if (event.key !== "Escape" || event.repeat || document.querySelector('.language-menu [aria-expanded="true"]')) return;
      giveUp();
      if (asking) setAsking(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [asking, onClose]);

  const enter = async (id: string, password = "") => {
    if (busy.current) return;
    busy.current = true;
    const mine = ++current.current;
    audio.unlock();
    audio.play(UI_SOUNDS.click);
    setRefusal(null);
    try {
      const { code, error } = await enterRoom(id, password);
      if (mine !== current.current) return;
      if (code) return onEnter(code);
      setRefusal({ id, why: error ?? "network" });
    } catch {
      if (mine === current.current) setRefusal({ id, why: "network" });
    } finally {
      if (mine === current.current) busy.current = false;
    }
  };

  return (
    <>
      <Plate kind="panel" camp={1} box={PANEL} className="lb-rooms-panel">
        <div className="lb-rooms">
          <h2 ref={title} tabIndex={-1} className="lb-title">
            {t("rooms.title")}
          </h2>
          {rooms.length === 0 && <p>{t("rooms.none")}</p>}
          <ul>
            {shown.map((room) => {
              const [dawn, dusk] = room.camps;
              const full = dawn + dusk >= SKIRMISH_TEAM_SIZE * 2;
              const error = refusal?.id === room.id && (
                <span className="lb-room-error" role="alert">
                  {t(`rooms.error.${refusal.why}`)}
                </span>
              );
              return (
                <li key={room.id} className={full ? "lb-room-full" : ""}>
                  <div className="lb-room-host">
                    <b>
                      {room.host}
                      {room.locked && (
                        <svg className="lb-icon" viewBox="0 0 24 24" role="img" aria-label={t("rooms.locked")}>
                          <path d={LOCK} />
                        </svg>
                      )}
                    </b>
                    <small>
                      {room.match ? (
                        <>
                          {t("rooms.fighting", { round: room.match.round })} <i>{room.match.wins[0]}</i> - <i>{room.match.wins[1]}</i>
                        </>
                      ) : (
                        t("rooms.waiting")
                      )}
                    </small>
                  </div>
                  {error}
                  {asking === room.id && !full ? (
                    <form
                      className="lb-room-password"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void enter(room.id, String(new FormData(event.currentTarget).get("password") ?? ""));
                      }}
                    >
                      <input name="password" autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={PASSWORD_MAX_LENGTH * 2} placeholder={t("party.access.password")} aria-label={t("party.access.password")} />
                      <button type="submit" className="lb-key lb-key-lit">
                        {t("rooms.enter")}
                      </button>
                    </form>
                  ) : (
                    <>
                      {!error && <Places camps={room.camps} />}
                      <span className="lb-room-count" aria-hidden="true">
                        {dawn + dusk}/{SKIRMISH_TEAM_SIZE * 2}
                      </span>
                      {room.match && (
                        <button type="button" className="lb-key lb-room-watch" aria-label={t("watch.buttonName", { name: room.host })} onClick={() => onWatch(room.id)}>
                          {t("watch.button")}
                        </button>
                      )}
                      {full ? (
                        !room.match && <span className="lb-room-none">{t("rooms.full")}</span>
                      ) : (
                        <button
                          type="button"
                          className="lb-key"
                          autoFocus={asked.current === room.id}
                          aria-label={t("rooms.joinName", { name: room.host })}
                          onClick={() => {
                            if (!room.locked) return void enter(room.id);
                            audio.play(UI_SOUNDS.click);
                            setRefusal(null);
                            giveUp();
                            asked.current = room.id;
                            setAsking(room.id);
                          }}
                        >
                          {t("rooms.join")}
                        </button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        <button
          type="button"
          className="lb-settings-reset"
          onClick={() => {
            audio.play(UI_SOUNDS.click);
            onClose();
          }}
        >
          {t("rooms.back")}
        </button>
      </Plate>
      <Plate kind="button" camp={1} box={CREATE} className="lb-settings-close lb-title" button={{ onClick: onCreate }}>
        {t("rooms.create")}
      </Plate>
    </>
  );
}
