// Tutoriel, sur l'arène d'entraînement (décidé le 2026-12-11) : lancé d'office à la première visite, puis par le bouton
// « Faire le tutoriel » de l'accueil. Passé ou terminé, il est retenu comme fait dans ce navigateur, et le joueur part
// aussitôt dans la file d'attente d'une partie.
import { audio } from "../audio/AudioManager";
import { UI_SOUNDS } from "../game/commonSounds";
import { t } from "../i18n";
import { readItem, writeItem } from "../storage";
import { useHudStore } from "../store";

const DONE_KEY = "arena.trainingDone";

// Déjà fait (ou passé) dans ce navigateur ; stockage indisponible : comme fait, pour ne pas l'imposer à chaque visite.
export function trainingDone(): boolean {
  return !!readItem(DONE_KEY, "1");
}

function finishTraining() {
  writeItem(DONE_KEY, "1");
  audio.play(UI_SOUNDS.click);
  useHudStore.getState().joinGame();
}

// En haut à droite pendant le tutoriel : le passer à tout moment.
export function TrainingBar() {
  return (
    <div className="training-bar">
      <button type="button" className="secondary-button training-skip" onMouseDown={(e) => e.preventDefault()} onClick={finishTraining}>
        {t("training.skip")}
      </button>
    </div>
  );
}
