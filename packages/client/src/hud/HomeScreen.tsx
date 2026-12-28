// Home screen (mockup validated on 2026-12-27): a real fight filmed in the 3v3 arena behind the title, the nickname and
// the button that joins a 3v3 match; language, credits (and the links to the tools in development).
import { currentVisitor, measureRefused, refuseMeasure } from "../visitor";
import { homeClicked, homeHidden, homeShown, type HomeButton } from "../homeEvents";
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
import { SoundButton } from "./HudWidgets";
import { RoomList, useOpenRooms } from "./RoomList";
import { SettingsPage } from "./SettingsPage";

// Permanent invite to the community's Discord server.
const DISCORD_URL = "https://discord.gg/DmHTTNBtA9";

// Place of the button in its form.
const PLAY = { left: 0, top: 128, width: 500, height: 112 };
const PLAY_TOUCH = { left: 0, top: 146, width: 560, height: 124 };
// Room of one's own, beside it.
const FRIENDS = { left: 516, top: 128, width: 270, height: 112 };
const FRIENDS_TOUCH = { left: 576, top: 146, width: 286, height: 124 };
// Rooms open now, above it, beside the nickname.
const ROOMS = { left: 516, top: 37, width: 270, height: 67 };
const ROOMS_TOUCH = { left: 576, top: 41, width: 286, height: 88 };
// Plate of the Discord link, in the corner.
const DISCORD = { left: 0, top: 0, width: 372, height: 72 };
const DISCORD_TOUCH = { left: 0, top: 0, width: 372, height: 92 };
// Icon of the settings.
const GEAR =
  "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.8 1.17V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-2.88-1.18l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.09 14H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.18-2.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.09V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 2.88 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 20.91 10H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

export function HomeScreen() {
  const playerName = useHudStore((s) => s.playerName);
  const setPlayerName = useHudStore((s) => s.setPlayerName);
  const play = useHudStore((s) => s.play);
  const watch = useHudStore((s) => s.watch);
  const xp = useHudStore((s) => s.xp);
  // Opened by an invitation: the main button leads to that room, the other one to any other.
  const invitation = useHudStore((s) => s.party);
  const joinParty = useHudStore((s) => s.joinParty);
  const rooms = useOpenRooms();
  const [listing, setListing] = useState(false);
  const start = (button: HomeButton, go: () => void) => {
    if (!playerName) return;
    // Retenu par le navigateur, même s'il s'agit du pseudo proposé par défaut.
    setPlayerName(playerName);
    // Premier clic : le navigateur autorise alors le son.
    audio.unlock();
    audio.play(UI_SOUNDS.click);
    // Téléphone, tablette : plein écran et paysage, demandés pendant l'appui (le navigateur l'exige).
    enterMobileFullscreen();
    // Le visiteur naît à ce clic : l'événement le porte déjà.
    homeClicked(button, currentVisitor());
    go();
  };
  const startAny = () => start("play", () => play());
  // Direct play link ("?jouer" or "?play", for shared links and game portals): skips the home screen with the suggested
  // nickname. The parameter is removed from the address so a reload or a copied link does not chain games.
  useEffect(() => {
    const url = new URL(window.location.href);
    const has = (key: string) => url.searchParams.has(key);
    const direct = !!playerName && (has("jouer") || has("play"));
    homeShown(direct ? "play" : "none");
    if (!direct) return;
    for (const key of ["jouer", "play"]) url.searchParams.delete(key);
    window.history.replaceState(null, "", url.toString());
    setPlayerName(playerName);
    play();
    // Mobile fullscreen needs a user gesture: on the first tap in the game.
    window.addEventListener("pointerdown", () => enterMobileFullscreen(), { once: true });
    // Once, on the first render of the home screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // L'accueil quitté (partie) : un départ de la page ne compte plus comme un départ depuis l'accueil.
  useEffect(() => homeHidden, []);
  // Crédits repliés derrière un lien, pour laisser la place à l'illustration.
  const [credits, setCredits] = useState(false);
  // Audience measurement opt-out (see visitor.ts).
  const [audienceRefused, setAudienceRefused] = useState(measureRefused);
  const film = useHomeFilm();
  const [settings, setSettings] = useState(false);
  // (The focus goes back to the button that opened them.)
  const gear = useRef<HTMLButtonElement>(null);
  const closeSettings = useCallback(() => {
    setSettings(false);
    gear.current?.focus();
  }, []);
  const openList = useCallback((open: boolean) => {
    if (open) {
      audio.play(UI_SOUNDS.click);
      homeClicked("rooms");
    }
    setListing(open);
  }, []);
  const listClosed = useRef(false);
  // (Given back once: a button that appears later must not take it from someone typing.)
  useEffect(() => {
    if (!listing) listClosed.current = false;
  }, [listing]);
  const closeList = useCallback(() => {
    listClosed.current = true;
    openList(false);
  }, [openList]);
  const backdrop = (
    <>
      <HomeFilm film={film} />
      <div className="lb-home-veil" />
      {/* (On a phone, the list of rooms takes the whole screen.) */}
      {!(IS_TOUCH && listing) && (
        <div className="lb-home-top">
          {/* The keys of a keyboard. */}
          {!IS_TOUCH && (
            <div className="sound-round">
              <button
                ref={gear}
                type="button"
                aria-label={t("home.settings")}
                title={t("home.settings")}
                aria-expanded={settings}
                onClick={() => {
                  setListing(false);
                  setSettings(!settings);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path strokeLinejoin="round" d={GEAR} />
                </svg>
              </button>
            </div>
          )}
          <SoundButton />
          <LanguageMenu />
        </div>
      )}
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
  if (listing)
    return (
      <Stage camp={1} className="lb-home lb-own-sound" backdrop={backdrop}>
        <RoomList rooms={rooms} onEnter={(code) => start("join", () => joinParty(code))} onCreate={() => start("create", () => play(true))} onWatch={(id) => start("watch", () => watch({ id }))} onClose={closeList} />
      </Stage>
    );
  if (settings)
    return (
      <Stage camp={1} className="lb-home lb-own-sound" backdrop={backdrop}>
        <SettingsPage onClose={closeSettings} />
      </Stage>
    );
  return (
    <Stage camp={1} className="lb-home lb-own-sound" backdrop={backdrop}>
      <h1 className="lb-logo" aria-label="Twilight Rift">
        <span>Twilight</span>
        <span>Rift</span>
      </h1>
      <div className="lb-pitch">
        {t("home.tagline")}
        <br />
        <span>{t(invitation ? "party.invited" : "home.punchline")}</span>
      </div>
      <form
        className="lb-join"
        onSubmit={(event) => {
          event.preventDefault();
          if (invitation) start("friends", () => joinParty(invitation));
          else startAny();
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
          {t(invitation ? "party.join" : "home.play")}
        </Plate>
        <Plate
          kind="bar"
          camp={1}
          box={IS_TOUCH ? FRIENDS_TOUCH : FRIENDS}
          className="lb-friends lb-title"
          button={{
            disabled: !playerName,
            onClick: () => (invitation ? startAny() : start("create", () => play(true))),
          }}
        >
          <span>{t(invitation ? "party.public" : "rooms.create")}</span>
        </Plate>
        {rooms.length > 0 && (
          <Plate kind="bar" camp={1} box={IS_TOUCH ? ROOMS_TOUCH : ROOMS} className="lb-friends lb-title" button={{ disabled: !playerName, autoFocus: listClosed.current, onClick: () => openList(true) }}>
            <span>{t("rooms.button", { count: rooms.length })}</span>
          </Plate>
        )}
      </form>
      <div className="lb-corner">
        <a className="lb-discord" href={DISCORD_URL} target="_blank" rel="noreferrer" onClick={() => homeClicked("discord")}>
          <Plate kind="bar" camp={1} hot box={IS_TOUCH ? DISCORD_TOUCH : DISCORD} className="lb-title">
            <svg className="lb-discord-logo" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z" />
            </svg>
            <span>{t("home.discord")}</span>
          </Plate>
        </a>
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
