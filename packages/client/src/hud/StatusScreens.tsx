// Écrans d'état de la connexion et du chargement : erreur, remplacé par un bot.
import { t, type TextKey } from "../i18n";
import { useHudStore } from "../store";

// Refusals of a private room (see server/src/party.ts).
const REFUSALS: Record<string, TextKey> = { full: "party.refused.full", kicked: "party.refused.kicked", badLink: "party.refused.badLink" };

export function ErrorScreen({ message }: { message: string | null }) {
  const leaveGame = useHudStore((s) => s.leaveGame);
  const party = useHudStore((s) => s.party);
  const joinParty = useHudStore((s) => s.joinParty);
  const refusal = party && message ? REFUSALS[message] : undefined;
  return (
    <div className="screen">
      <p className="hud-error">{refusal ? t(refusal) : t("connect.error", { message: message ?? "" })}</p>
      {/* (A place may be free by now.) */}
      {party && (!refusal || message === "full") && (
        <button className="primary-button" onClick={() => joinParty(party)}>
          {t("party.retry")}
        </button>
      )}
      <button className="primary-button" onClick={leaveGame}>
        {t("connect.back")}
      </button>
    </div>
  );
}

// Chargement trop long : un bot a pris la place du joueur au début du combat.
export function ReplacedScreen() {
  const party = useHudStore((s) => s.party);
  const joinParty = useHudStore((s) => s.joinParty);
  const leaveGame = useHudStore((s) => s.leaveGame);
  return (
    <div className="screen">
      <p className="hud-error">{t("loading.replaced")}</p>
      {party && (
        <button className="primary-button" onClick={() => joinParty(party)}>
          {t("party.rejoin")}
        </button>
      )}
      <button className="primary-button" onClick={leaveGame}>
        {t("connect.back")}
      </button>
    </div>
  );
}

// Private room: removed by its host, place taken from another tab, or connection lost in the lobby.
export function PartyLeftScreen({ why }: { why: "kicked" | "elsewhere" | "lost" }) {
  const leaveGame = useHudStore((s) => s.leaveGame);
  const party = useHudStore((s) => s.party);
  const joinParty = useHudStore((s) => s.joinParty);
  return (
    <div className="screen">
      <p className="hud-error">{t(`party.left.${why}`)}</p>
      {party && why === "lost" && (
        <button className="primary-button" onClick={() => joinParty(party)}>
          {t("party.rejoin")}
        </button>
      )}
      <button className="primary-button" onClick={leaveGame}>
        {t("connect.back")}
      </button>
    </div>
  );
}
