// Petits éléments du HUD : messages, ping, son.
import { useState } from "react";
import { audio } from "../audio/AudioManager";
import { t } from "../i18n";
import { useHudStore } from "../store";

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
function PingDisplay() {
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

// Volume général et sourdine, mémorisés dans le navigateur.
export function SoundControl() {
  const [settings, setSettings] = useState(audio.settings);
  return (
    <div className="sound-control">
      <PingDisplay />
      <button
        className="sound-toggle"
        title={t(settings.muted ? "sound.unmute" : "sound.mute")}
        onClick={() => {
          audio.setMuted(!settings.muted);
          setSettings(audio.settings);
        }}
      >
        {settings.muted ? "🔇" : "🔊"}
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={settings.volume}
        disabled={settings.muted}
        aria-label={t("sound.volume")}
        onChange={(e) => {
          audio.setVolume(Number(e.target.value));
          setSettings(audio.settings);
        }}
      />
    </div>
  );
}
