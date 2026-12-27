import { useEffect, useRef } from "react";
import { stopArenaPrefetch } from "./game/arenaPrefetch";
import { takeArena, warmArena } from "./game/arenaKit";
import { Game } from "./game/Game";
import { MATCH_MAP, SKIRMISH_MAP, TEAM_FULL_ERROR, TRAINING_MAP, effectiveSkill, useMap } from "@arena/shared";
import { loadMatchMap } from "./matchMap";
import { joinArena, joinSkirmish, joinTraining } from "./network";
import { t } from "./i18n";
import { useHudStore } from "./store";

// (For the home screen, which already has this chunk: see App.tsx.)
export { warmArena };

// Monte le canvas et démarre le jeu. React ne touche plus à la scène ensuite :
// toute la boucle de rendu vit dans la classe Game.
export function GameCanvas() {
  const viewRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    let game: Game | null = null;
    const { setStatus, setRoomId, inviteFailed, playerName, invite, training, trainingOrigin, skirmish } = useHudStore.getState();
    // Carte du jeu : l'arène d'entraînement pour le tutoriel, sinon celle des parties (avant de créer le jeu, qui la lit).
    // (The 3v3 format has its own, the gladiator arena.)
    useMap(training ? TRAINING_MAP : skirmish ? SKIRMISH_MAP : MATCH_MAP);
    // A match loads the arena decor itself: the tutorial's background download starts no new file from now on.
    if (!training) stopArenaPrefetch();

    // An 8v8 match first downloads its map (see matchMap.ts): if that fails, back to the home page,
    // the invite kept.
    let mapMissing = !training && !skirmish;

    setStatus("connecting");
    // Connexion reportée d'un instant : en développement, StrictMode monte le composant, le démonte et le remonte
    // aussitôt. Sans ce délai, le premier montage se connectait quand même puis quittait la salle : un joueur fantôme
    // y prenait la place d'un bot, remplacé à son départ par un autre bot (classe et pseudo différents). Le démontage
    // simulé annule le délai avant que la connexion parte.
    const start = setTimeout(() => {
      (training ? joinTraining(playerName, trainingOrigin) : skirmish ? joinSkirmish(playerName, effectiveSkill(useHudStore.getState().skirmishDifficulty, useHudStore.getState().skirmishSkill)) : loadMatchMap().then(() => {
        mapMissing = false;
        // Unmounted during the download: no joining, that would leave a ghost player.
        if (disposed) throw new Error("unmounted");
        return joinArena(playerName, invite);
      }))
        .then((room) => {
          // Le composant a pu être démonté pendant la connexion.
          if (disposed) {
            room.leave();
            return;
          }
          setRoomId(room.roomId);
          // The canvas comes with its engine and its scene, sometimes ready since the home screen (see arenaKit.ts).
          const kit = takeArena(skirmish);
          viewRef.current!.prepend(kit.canvas);
          game = new Game(kit, overlayRef.current!, room, training, skirmish);
          setStatus("connected");
        })
        .catch((error: unknown) => {
          if (disposed) return;
          const message = error instanceof Error ? error.message : String(error);
          // Invitation refusée : équipe complète, ou partie commencée ou terminée (salle verrouillée ou fermée).
          if (mapMissing) inviteFailed(t("home.mapFailed"), true);
          else if (invite) inviteFailed(t(message === TEAM_FULL_ERROR ? "invite.teamFull" : "invite.gone"));
          else setStatus("error", message);
        });
    }, 0);

    return () => {
      disposed = true;
      clearTimeout(start);
      game?.dispose();
    };
  }, []);

  // La couche "world-overlay" reçoit les textes flottants et indicateurs, gérés par le jeu (pas par React).
  return (
    <div ref={viewRef} className="game-view">
      <div ref={overlayRef} className="world-overlay" />
    </div>
  );
}
