// Who may come in from the list of rooms, set by the host: everyone, or those who know the password. (The invitation link
// always lets in.)
import { useEffect, useRef, useState } from "react";
import { PASSWORD_MAX_LENGTH, cleanPassword } from "@arena/shared";
import { audio } from "../../audio/AudioManager";
import { UI_SOUNDS } from "../../game/commonSounds";
import { t } from "../../i18n";
import { useHudStore } from "../../store";
import { IS_TOUCH } from "../../touch";

export function RoomAccess({ password }: { password: string }) {
  const actions = useHudStore((s) => s.actions);
  const [editing, setEditing] = useState(false);
  // The password takes the focus back after the keyboard closed its field.
  const typed = useRef(false);
  useEffect(() => {
    if (!editing) typed.current = false;
  }, [editing]);
  const set = (locked: boolean) => {
    audio.play(UI_SOUNDS.click);
    setEditing(false);
    if (locked !== !!password) actions?.setAccess(locked);
  };
  // Phone: one button, which goes from one to the other and shows the password drawn.
  if (IS_TOUCH)
    return (
      <button type="button" className="lb-level lb-access" onClick={() => set(!password)}>
        {t(password ? "party.access.password" : "party.access")} <b>{password || t("party.access.open")}</b>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </button>
    );
  const save = (value: string) => {
    setEditing(false);
    const next = cleanPassword(value);
    if (next && next !== password) actions?.setAccess(true, next);
  };
  return (
    <div className="lb-level lb-access" role="group" aria-labelledby="lb-access">
      <span id="lb-access">{t("party.access")}</span>
      <div className="lb-level-choices">
        <button type="button" aria-pressed={!password} onClick={() => set(false)}>
          {t("party.access.open")}
        </button>
        <button type="button" aria-pressed={!!password} onClick={() => set(true)}>
          {t("party.access.password")}
        </button>
        {password &&
          (editing ? (
            <input
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={PASSWORD_MAX_LENGTH}
              defaultValue={password}
              aria-label={t("party.access.password")}
              onFocus={(event) => event.target.select()}
              // (Another tab or window: still being typed.)
              onBlur={(event) => document.activeElement !== event.target && save(event.target.value)}
              onKeyDown={(event) => {
                typed.current = event.key === "Enter" || event.key === "Escape";
                if (event.key === "Enter") {
                  // (Otherwise the same press would also click the button that takes the focus.)
                  event.preventDefault();
                  save(event.currentTarget.value);
                }
                if (event.key === "Escape") setEditing(false);
              }}
            />
          ) : (
            <button type="button" className="lb-password" autoFocus={typed.current} title={t("party.access.edit")} aria-label={`${t("party.access.edit")} (${password})`} onClick={() => setEditing(true)}>
              {password}
            </button>
          ))}
      </div>
    </div>
  );
}
