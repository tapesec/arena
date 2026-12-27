// Settings, from the home on a computer: the keys of the fight.
import { useEffect, useRef, useState } from "react";
import { audio } from "../audio/AudioManager";
import { UI_SOUNDS } from "../game/commonSounds";
import { keyLabel, t } from "../i18n";
import { DEFAULT_KEYS, KEY_ACTIONS, bind, canBind, saveKeys, useKeyBindings, type BoundAction } from "../keyBindings";
import { Plate } from "./lobby/Plate";

const PANEL = { left: 470, top: 90, width: 660, height: 720 };
const CLOSE = { left: 890, top: 720, width: 196, height: 60 };

export function SettingsPage({ onClose }: { onClose: () => void }) {
  const keys = useKeyBindings();
  const [waiting, setWaiting] = useState<BoundAction | null>(null);
  const [note, setNote] = useState("");
  const captured = useRef("");
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!waiting) {
        // (The open language menu takes it first.)
        if (event.key === "Escape" && !event.repeat && !document.querySelector('.language-menu [aria-expanded="true"]')) onClose();
        return;
      }
      // The key is for us, whatever it does in a page.
      event.preventDefault();
      event.stopPropagation();
      captured.current = event.code;
      if (event.repeat) return;
      if (event.key === "Escape") {
        setNote("");
        setWaiting(null);
      } else if (!canBind(event.code)) {
        setNote(event.code ? t("settings.refused", { key: keyLabel(event.code) }) : t("settings.unknown"));
      } else {
        const { keys: next, swapped } = bind(keys, waiting, event.code);
        saveKeys(next);
        setNote(swapped ? t("settings.swapped", { action: t(`settings.${swapped}`), key: keyLabel(next[swapped]) }) : "");
        setWaiting(null);
      }
    };
    // Space, just chosen, would click the button again as it is released.
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === captured.current) event.preventDefault();
      captured.current = "";
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [waiting, keys, onClose]);

  const click = () => audio.play(UI_SOUNDS.click);
  return (
    <>
      <Plate kind="panel" camp={1} box={PANEL}>
        <div className="lb-settings">
          <h2 ref={title} tabIndex={-1}>
            {t("settings.title")}
          </h2>
          <p>{t("settings.keys")}</p>
          <ul>
            {KEY_ACTIONS.map((action) => (
              <li key={action}>
                <span id={`key-${action}`}>
                  {t(`settings.${action}`)}
                  {action === "orderWheel" && <small>{t("settings.orderWheelNote")}</small>}
                </span>
                <button
                  type="button"
                  className="lb-key"
                  aria-pressed={waiting === action}
                  id={`key-${action}-now`}
                  aria-labelledby={`key-${action} key-${action}-now`}
                  onClick={() => {
                    click();
                    setNote("");
                    setWaiting(waiting === action ? null : action);
                  }}
                  onBlur={() => setWaiting((now) => (now === action ? null : now))}
                >
                  {waiting === action ? t("settings.press") : keyLabel(keys[action])}
                </button>
              </li>
            ))}
          </ul>
          <p className="lb-key-note" role="status">
            {note}
          </p>
          <button
            type="button"
            className="lb-settings-reset"
            onClick={() => {
              click();
              setNote("");
              saveKeys(DEFAULT_KEYS);
            }}
          >
            {t("settings.reset")}
          </button>
        </div>
      </Plate>
      <Plate
        kind="button"
        camp={1}
        box={CLOSE}
        className="lb-settings-close lb-title"
        button={{
          onClick: () => {
            click();
            onClose();
          },
        }}
      >
        {t("settings.close")}
      </Plate>
    </>
  );
}
