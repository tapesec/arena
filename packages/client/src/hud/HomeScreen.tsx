// Écran d'accueil : pseudo, langue, bouton Jouer, crédits (et liens des outils en développement).
import { currentVisitor, measureRefused, refuseMeasure } from "../visitor";
import { homeClicked, homeHidden, homeShown } from "../homeEvents";
import { useEffect, useState } from "react";
import { enterMobileFullscreen } from "../touch";
import { NAME_MAX_LENGTH, cleanName } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { LanguageMenu } from "../LanguageMenu";
import { UI_SOUNDS } from "../game/commonSounds";
import { quote, t } from "../i18n";
import { useHudStore } from "../store";
import { trainingDone } from "./TrainingBar";

// Première visite : le tutoriel est lancé d'office, une seule fois par chargement de la page (un retour à l'accueil, par
// exemple serveur injoignable, n'y renvoie pas en boucle).
let trainingOffered = false;

export function HomeScreen() {
  const joinGame = useHudStore((s) => s.joinGame);
  const playerName = useHudStore((s) => s.playerName);
  const setPlayerName = useHudStore((s) => s.setPlayerName);
  const invited = useHudStore((s) => !!s.invite);
  const notice = useHudStore((s) => s.homeNotice);
  const startTraining = useHudStore((s) => s.startTraining);
  const joinSkirmish = useHudStore((s) => s.joinSkirmish);
  const xp = useHudStore((s) => s.xp);
  const play = () => {
    if (!playerName) return;
    // Retenu par le navigateur, même s'il s'agit du pseudo proposé par défaut.
    setPlayerName(playerName);
    // Premier clic : le navigateur autorise alors le son.
    audio.unlock();
    audio.play(UI_SOUNDS.click);
    // Le visiteur naît à ce clic (voir network.ts joinArena) : l'événement le porte déjà.
    homeClicked("play", currentVisitor());
    joinGame();
  };
  // Direct play link ("?jouer" or "?play", for shared links and game portals): skips the home screen with the suggested
  // nickname. The parameter is removed from the address so a reload or a copied link does not chain games.
  // First visit, without a direct play link or an invite (the player came to join someone): straight into the tutorial.
  useEffect(() => {
    const url = new URL(window.location.href);
    const direct = ["jouer", "play"].filter((key) => url.searchParams.has(key));
    const firstVisit = !trainingOffered && !trainingDone() && !invited;
    trainingOffered = true;
    homeShown(firstVisit && !direct.length ? "training" : direct.length && playerName ? "play" : "none");
    if (firstVisit && !direct.length) {
      startTraining("first");
      window.addEventListener("pointerdown", () => enterMobileFullscreen(), { once: true });
      return;
    }
    if (!direct.length || !playerName) return;
    for (const key of direct) url.searchParams.delete(key);
    window.history.replaceState(null, "", url.toString());
    setPlayerName(playerName);
    joinGame();
    // Mobile fullscreen needs a user gesture: on the first tap in the game.
    window.addEventListener("pointerdown", () => enterMobileFullscreen(), { once: true });
    // Once, on the first render of the home screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // L'accueil quitté (partie, tutoriel) : un départ de la page ne compte plus comme un départ depuis l'accueil.
  useEffect(() => homeHidden, []);
  // Crédits repliés derrière un lien, pour laisser la place à l'illustration.
  const [credits, setCredits] = useState(false);
  // Audience measurement opt-out (see visitor.ts).
  const [audienceRefused, setAudienceRefused] = useState(measureRefused);
  return (
    <div className="screen home-screen">
      <LanguageMenu />
      {/* Outils de réglage, en développement seulement (pages absentes de la version de production). */}
      {import.meta.env.DEV && (
        <nav className="home-dev-tools" aria-label="Outils de développement">
          <a href="/animation-lab.html">Éditeur</a>
          <a href="/animations.html">Animations</a>
          <a href="/soundboard.html">Sons</a>
        </nav>
      )}
      <header className="home-title">
        <h1 className="home-logo">Twilight Rift</h1>
        <p className="home-tagline">{t("home.tagline")}</p>
        <p className="home-punchline">{t("home.punchline")}</p>
      </header>
      <form
        className="name-form home-card"
        onSubmit={(event) => {
          event.preventDefault();
          // Téléphone, tablette : plein écran et paysage, demandés pendant l'appui sur Jouer (le navigateur l'exige).
          enterMobileFullscreen();
          play();
        }}
      >
        <label className="name-label" htmlFor="player-name">
          {t("home.name")}
        </label>
        {/* Seuls les lettres sans accent, les chiffres et le @ passent, 15 au plus (cleanName) ; le reste est ignoré. */}
        <input
          id="player-name"
          className="name-input"
          value={playerName}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setPlayerName(cleanName(event.target.value))}
        />
        <p className="name-hint">{t("home.nameHint", { max: NAME_MAX_LENGTH })}</p>
        {notice && <p className="hud-error home-notice">{notice}</p>}
        {invited && <p className="home-invited">{t("invite.received")}</p>}
        <button type="submit" className="primary-button" disabled={!playerName}>
          {t("home.play")}
        </button>
        <button
          type="button"
          className="primary-button home-skirmish"
          disabled={!playerName}
          onClick={() => {
            if (!playerName) return;
            setPlayerName(playerName);
            enterMobileFullscreen();
            audio.unlock();
            audio.play(UI_SOUNDS.click);
            joinSkirmish();
          }}
        >
          {t("home.skirmish")}
        </button>
        <p className="home-xp">{t("home.xp", { xp })}</p>
        <button
          type="button"
          className="secondary-button home-training"
          onClick={() => {
            enterMobileFullscreen();
            audio.unlock();
            audio.play(UI_SOUNDS.click);
            homeClicked("training");
            startTraining("button");
          }}
        >
          {t("home.training")}
        </button>
      </form>
      <button
        type="button"
        className="home-credits-toggle"
        aria-expanded={credits}
        aria-controls="home-credits"
        onClick={() => {
          if (!credits) homeClicked("credits");
          setCredits(!credits);
        }}
        onKeyDown={(event) => event.key === "Escape" && setCredits(false)}
      >
        {t("home.credits")}
      </button>
      {credits && (
        <p id="home-credits" className="credits home-credits">
          {t("home.creditsMusic")} {quote("Woodland Fantasy")}, Matthew Pablo,{" "}
          <a href="https://www.matthewpablo.com" target="_blank" rel="noreferrer">
            matthewpablo.com
          </a>{" "}
          · {quote("The Last Encounter")}, Eric Matyas,{" "}
          <a href="https://soundimage.org" target="_blank" rel="noreferrer">
            soundimage.org
          </a>
          <br />
          {t("home.creditsIcons")} Lorc, Delapouite, Zeromancer, Sbed, Felbrigg, Skoll, Willdabeast {t("home.and")} DarkZaitzev,{" "}
          <a href="https://game-icons.net" target="_blank" rel="noreferrer">
            game-icons.net
          </a>{" "}
          (CC BY 3.0)
          <br />
          {t("home.creditsSounds")} {quote("Elemental Magic: Fire Attacks")}, Last Day Dreaming,{" "}
          <a href="https://lastdaydreaming.uwu.ai" target="_blank" rel="noreferrer">
            lastdaydreaming.uwu.ai
          </a>{" "}
          (
          <a href="https://creativecommons.org/licenses/by-nd/4.0/" target="_blank" rel="noreferrer">
            CC BY-ND 4.0
          </a>
          ) · {t("home.creditsVoices")}, Marti Topmade
          <br />
          {t("home.audience")}{" "}
          <label className="home-audience-optout">
            <input
              type="checkbox"
              checked={audienceRefused}
              onChange={(event) => {
                refuseMeasure(event.target.checked);
                setAudienceRefused(event.target.checked);
              }}
            />{" "}
            {t("home.audienceOptOut")}
          </label>
        </p>
      )}
    </div>
  );
}
