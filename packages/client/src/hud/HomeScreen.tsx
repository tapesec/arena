// Home screen (mockup validated on 2026-12-27): a real fight filmed in the 3v3 arena behind the title, the nickname and
// the button that joins a 3v3 match; language, credits (and the links to the tools in development).
// The 8v8 battle and its tutorial are no longer offered here (decided on 2026-12-24): an invite link still joins its 8v8
// match, and in development ?8v8 and ?tutorial open them.
import { currentVisitor, measureRefused, refuseMeasure } from "../visitor";
import { homeClicked, homeHidden, homeShown } from "../homeEvents";
import { useCallback, useEffect, useRef, useState } from "react";
import { NAME_MAX_LENGTH, cleanName } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { LanguageMenu } from "../LanguageMenu";
import { UI_SOUNDS } from "../game/commonSounds";
import { quote, t } from "../i18n";
import { useHudStore } from "../store";
import { IS_TOUCH, enterMobileFullscreen } from "../touch";
import { FilmButton, HomeFilm, useHomeFilm } from "./lobby/HomeFilm";
import { Plate } from "./lobby/Plate";
import { Stage } from "./lobby/Stage";
import { SettingsPage } from "./SettingsPage";

// Place of the button in its form.
const PLAY = { left: 0, top: 128, width: 500, height: 112 };
const PLAY_TOUCH = { left: 0, top: 146, width: 560, height: 124 };

export function HomeScreen() {
  const joinGame = useHudStore((s) => s.joinGame);
  const playerName = useHudStore((s) => s.playerName);
  const setPlayerName = useHudStore((s) => s.setPlayerName);
  const invited = useHudStore((s) => !!s.invite);
  const notice = useHudStore((s) => s.homeNotice);
  const startTraining = useHudStore((s) => s.startTraining);
  const joinSkirmish = useHudStore((s) => s.joinSkirmish);
  const xp = useHudStore((s) => s.xp);
  const start = invited ? joinGame : joinSkirmish;
  const play = () => {
    if (!playerName) return;
    // Retenu par le navigateur, même s'il s'agit du pseudo proposé par défaut.
    setPlayerName(playerName);
    // Premier clic : le navigateur autorise alors le son.
    audio.unlock();
    audio.play(UI_SOUNDS.click);
    // Le visiteur naît à ce clic (voir network.ts joinArena) : l'événement le porte déjà.
    homeClicked("play", currentVisitor());
    start();
  };
  // Direct play link ("?jouer" or "?play", for shared links and game portals): skips the home screen with the suggested
  // nickname. The parameter is removed from the address so a reload or a copied link does not chain games.
  useEffect(() => {
    const url = new URL(window.location.href);
    const has = (key: string) => url.searchParams.has(key);
    const old = import.meta.env.DEV ? (has("8v8") ? joinGame : has("tutorial") ? () => startTraining("button") : null) : null;
    const direct = !!playerName && (has("jouer") || has("play") || !!old);
    homeShown(direct ? "play" : "none");
    if (!direct) return;
    for (const key of ["jouer", "play", "8v8", "tutorial"]) url.searchParams.delete(key);
    window.history.replaceState(null, "", url.toString());
    setPlayerName(playerName);
    (old ?? start)();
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
  const film = useHomeFilm();
  const [settings, setSettings] = useState(false);
  // (The focus goes back to the button that opened them.)
  const closed = useRef(false);
  const closeSettings = useCallback(() => {
    closed.current = true;
    setSettings(false);
  }, []);
  const backdrop = (
    <>
      <HomeFilm film={film} />
      <div className="lb-home-veil" />
      <LanguageMenu />
      {/* Outils de réglage, en développement seulement (pages absentes de la version de production). */}
      {import.meta.env.DEV && (
        <nav className="home-dev-tools" aria-label="Outils de développement">
          <a href="/animation-lab.html">Éditeur</a>
          <a href="/animations.html">Animations</a>
          <a href="/soundboard.html">Sons</a>
        </nav>
      )}
    </>
  );
  if (settings)
    return (
      <Stage camp={1} className="lb-home" backdrop={backdrop}>
        <SettingsPage onClose={closeSettings} />
      </Stage>
    );
  return (
    <Stage camp={1} className="lb-home" backdrop={backdrop}>
      <h1 className="lb-logo" aria-label="Twilight Rift">
        <span>Twilight</span>
        <span>Rift</span>
      </h1>
      <div className="lb-pitch">
        {t("home.tagline")}
        <br />
        <span>{t("home.punchline")}</span>
      </div>
      <form
        className="lb-join"
        onSubmit={(event) => {
          event.preventDefault();
          // Téléphone, tablette : plein écran et paysage, demandés pendant l'appui sur Jouer (le navigateur l'exige).
          enterMobileFullscreen();
          play();
        }}
      >
        <div className="lb-join-head">
          <label htmlFor="player-name">{t("home.name")}</label>
          <span>{t("home.xp", { xp })}</span>
        </div>
        {/* Seuls les lettres sans accent, les chiffres et le @ passent, 15 au plus (cleanName) ; le reste est ignoré. */}
        <input
          id="player-name"
          value={playerName}
          autoComplete="off"
          spellCheck={false}
          aria-describedby="player-name-hint"
          onChange={(event) => setPlayerName(cleanName(event.target.value))}
        />
        <span id="player-name-hint" className="sr-only">
          {t("home.nameHint", { max: NAME_MAX_LENGTH })}
        </span>
        <Plate kind="button" camp={1} box={IS_TOUCH ? PLAY_TOUCH : PLAY} className="lb-play lb-title" button={{ type: "submit", disabled: !playerName }}>
          {t(invited ? "invite.join" : "home.play")}
        </Plate>
        {(notice || invited) && (
          <p className="lb-notice" role="status">
            {notice ?? t("invite.received")}
          </p>
        )}
      </form>
      <div className="lb-corner">
        {/* The keys of a keyboard. */}
        {!IS_TOUCH && (
          <button type="button" autoFocus={closed.current} onClick={() => setSettings(true)}>
            {t("home.settings")}
          </button>
        )}
        <button
          type="button"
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
        <FilmButton film={film} />
      </div>
      {credits && (
        <p id="home-credits" className="lb-credits">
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
    </Stage>
  );
}
