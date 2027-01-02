// Petits éléments du HUD : messages, ping, son.
import { useRef, useSyncExternalStore } from "react";
import { audio } from "../audio/AudioManager";
import { t } from "../i18n";
import { useHudStore } from "../store";
import { IS_TOUCH } from "../touch";

export function FlashMessage() {
  const message = useHudStore((s) => s.flashMessage);
  if (!message) return null;
  return <div className="flash-message">{message}</div>;
}

export function HintMessage() {
  const hint = useHudStore((s) => s.hint);
  const phase = useHudStore((s) => s.match?.phase);
  if (!hint || phase !== "fighting") return null;
  return <div className="hint-message">{hint}</div>;
}

// Latence, affichée tant qu'on est connecté à une partie : vert jusqu'à 80 ms, orange jusqu'à 150 ms, rouge au-delà.
export function PingDisplay() {
  const connected = useHudStore((s) => s.inGame && s.status === "connected");
  const ping = useHudStore((s) => s.ping);
  if (!connected || ping === null) return null;
  const level = ping <= 80 ? "good" : ping <= 150 ? "medium" : "bad";
  return (
    <span className={`ping ping-${level}`} title={t("ping.title")}>
      {t("ping.value", { value: ping })}
    </span>
  );
}

let sound = audio.settings;
const soundListeners = new Set<() => void>();
function changeSound(change: () => void) {
  change();
  sound = audio.settings;
  soundListeners.forEach((listener) => listener());
}
const onSound = (listener: () => void) => {
  soundListeners.add(listener);
  return () => void soundListeners.delete(listener);
};

// Round button, like that of the film of the home: a click mutes, and the volume shows above it under the mouse or with
// the keyboard. (On a phone, its own buttons set the volume.) Kept by the browser.
export function SoundButton() {
  const { muted, volume } = useSyncExternalStore(onSound, () => sound);
  // Volume before the slider was taken: found again after it went down to 0, which only mutes.
  const before = useRef(volume);
  return (
    <div className="sound-round">
      {!IS_TOUCH && (
        <div className="sound-volume">
          <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label={t("sound.volume")} onPointerDown={() => (before.current = volume)} onChange={(e) => {
            const next = Number(e.target.value);
            changeSound(() => {
              audio.setVolume(next || before.current || 0.5);
              audio.setMuted(next === 0);
            });
          }} />
        </div>
      )}
      <button type="button" aria-label={t(muted ? "sound.unmute" : "sound.mute")} title={t(muted ? "sound.unmute" : "sound.mute")} onClick={() => changeSound(() => {
        // (Kept at 0 by an earlier version.)
        if (muted && volume === 0) audio.setVolume(0.5);
        audio.setMuted(!muted);
      })}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path className="sound-speaker" d="M3 9v6h4l5 4.5v-15L7 9z" />
          <path d={muted ? "M16 9.5l5 5M21 9.5l-5 5" : volume < 0.4 ? "M15.5 9a4.2 4.2 0 0 1 0 6" : "M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.2a8.2 8.2 0 0 1 0 11.6"} />
        </svg>
      </button>
    </div>
  );
}

// In the corner of the screen, with the ping. (The home and the lobby have the button among their own; on a phone, a match
// has it under the portraits of the team: place "ec-sound".)
export function SoundControl({ place = "sound-control" }: { place?: "sound-control" | "ec-sound" }) {
  return (
    <div className={place}>
      <PingDisplay />
      <SoundButton />
    </div>
  );
}
