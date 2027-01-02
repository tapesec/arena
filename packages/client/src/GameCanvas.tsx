import { useEffect, useRef } from "react";
import { stopArenaPrefetch } from "./game/arenaPrefetch";
import { takeArena, warmArena } from "./game/arenaKit";
import { Game } from "./game/Game";
import { effectiveSkill } from "@arena/shared";
import { joinParty, playRoom, takeMatchSeat, watchRoom } from "./network";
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
    const { setStatus, playerName, skirmishDifficulty, skirmishSkill, party, createsRoom, entry, enteredRoom, matchSeat, watching, watchedRoom } = useHudStore.getState();
    // A match loads the arena decor itself: the background download starts no new file from now on.
    stopArenaPrefetch();

    setStatus("connecting");
    // Connexion reportée d'un instant : en développement, StrictMode monte le composant, le démonte et le remonte
    // aussitôt. Sans ce délai, le premier montage se connectait quand même puis quittait la salle : un joueur fantôme
    // y prenait la place d'un bot, remplacé à son départ par un autre bot (classe et pseudo différents). Le démontage
    // simulé annule le délai avant que la connexion parte.
    const start = setTimeout(() => {
      const skill = effectiveSkill(skirmishDifficulty, skirmishSkill);
      const watched = watching && watchRoom(watching, playerName, { stopped: () => disposed, onRoom: watchedRoom, onWait: () => setStatus("waiting") });
      (watched ? watched : party ? (matchSeat ? takeMatchSeat(matchSeat, party, playerName, skill) : joinParty(party, playerName, skill, entry)) : playRoom(createsRoom, playerName, skill, entry, (code) => !disposed && enteredRoom(code)))
        .then((room) => {
          // Le composant a pu être démonté pendant la connexion.
          if (!room) return;
          if (disposed) {
            room.leave();
            return;
          }
          // The canvas comes with its engine and its scene, sometimes ready since the home screen (see arenaKit.ts).
          const kit = takeArena();
          viewRef.current!.prepend(kit.canvas);
          game = new Game(kit, overlayRef.current!, room);
          setStatus("connected");
        })
        .catch((error: unknown) => {
          if (disposed) return;
          setStatus("error", error instanceof Error ? error.message : String(error));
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
