import { lazy, Suspense, useEffect, useState } from "react";
import { audio } from "./audio/AudioManager";
import { MUSIC } from "./game/commonSounds";
import { afterFilm, homeOpening, savesData } from "./game/homeWarmup";
import { preloadFightPictures, preloadLobbyPictures } from "./pictures";
import { t } from "./i18n";
import { isPartyLeft, useHudStore } from "./store";
import { HomeScreen } from "./hud/HomeScreen";
import { SoundControl } from "./hud/HudWidgets";
import { ErrorScreen, PartyLeftScreen, ReplacedScreen, WaitingScreen } from "./hud/StatusScreens";
import { MatchEnd } from "./hud/skirmish/MatchEnd";
import { SkirmishHud } from "./hud/skirmish/SkirmishHud";
import { SkirmishLobby } from "./hud/SkirmishLobby";
import { SkirmishLoading } from "./hud/SkirmishLoading";
import { WaitingToWatch } from "./hud/Watching";
import { RotateHint } from "./hud/RotateHint";

// The game itself (Babylon, the scene, the loaders) is a chunk of its own: the home screen shows without waiting for
// it. The chunk is asked for as soon as the home screen is drawn (see preloadGame), so a click on Play finds it.
const loadGameCanvas = () => import("./GameCanvas");

// Home screen: once its film plays without stopping, the files of the first match go into the cache, then the arena is
// made ready behind the page (see arenaKit.ts). Published game only (and its local preview): in development, the home
// screen is reloaded all the time.
async function warmUp(prefetch: () => Promise<void>) {
  if (savesData()) return;
  await afterFilm();
  // The pictures of the lobby and of the fight, light: first.
  preloadLobbyPictures();
  preloadFightPictures();
  // (Play was pressed meanwhile: the match loads what it needs.)
  if (useHudStore.getState().inGame) return;
  await prefetch();
  if (!import.meta.env.PROD) return;
  const { warmArena } = await loadGameCanvas();
  if (!useHudStore.getState().inGame) await warmArena();
}

const GameCanvas = lazy(() => loadGameCanvas().then((module) => ({ default: module.GameCanvas })));

export function App() {
  const inGame = useHudStore((s) => s.inGame);
  const gameKey = useHudStore((s) => s.gameKey);
  const phase = useHudStore((s) => s.match?.phase);
  // Abonné à la langue : changer de langue sur l'accueil redessine tous les textes.
  const language = useHudStore((s) => s.language);
  // Titre de l'onglet dans la langue choisie (index.html le donne en anglais, pour les liens partagés).
  useEffect(() => {
    document.title = `Twilight Rift — ${t("home.tagline")}`;
  }, [language]);
  // Between two matches, or on the way into one: the music stays as it is until the phase is known.
  const joining = useHudStore((s) => s.inGame && !s.match && (s.status === "connecting" || s.status === "connected"));
  useMusic(inGame ? phase : undefined, joining);
  // A failed warm-up is not an error: the click on Play asks for the chunk again.
  useEffect(() => {
    loadGameCanvas().catch(() => undefined);
  }, []);
  // Home screen shown: the first match's files go into the cache (see arenaPrefetch.ts), unless a direct link already
  // started a match (HomeScreen's effect runs before this one): inGame is read again once the module is there.
  useEffect(() => {
    if (inGame) return;
    import("./game/arenaPrefetch")
      .then((module) => {
        if (!useHudStore.getState().inGame) return warmUp(module.prefetchFromHome);
      })
      .catch(() => undefined);
  }, [inGame]);
  // Le bouton du son reste en bas à droite sur tous les écrans : accueil, attente, choix de classe et partie.
  if (!inGame) {
    return (
      <>
        <HomeScreen />
        <SoundControl />
        <RotateHint />
      </>
    );
  }
  return (
    <>
      <RotateHint />
      {/* La clé change à chaque nouvelle partie : le canvas est recréé et le jeu se reconnecte. */}
      <Suspense fallback={null}>
        <GameCanvas key={gameKey} />
      </Suspense>
      <Hud />
      <SoundControl />
    </>
  );
}

// Music of the moment: the menu's theme on the home screen, the lobby's from the choice of the class to the end of the
// loading. From the preparation on, none here: the arena has its own (see MapStage.startAudio and game/arenaAudio.ts).
// Le navigateur interdit le son avant la première interaction : la musique attend que le son soit débloqué.
// Toutes les interactions ne débloquent pas le son : sur écran tactile, le pointerdown ne compte pas (il faut le
// relâcher du doigt), et un navigateur peut refuser sans erreur. On redemande donc à chaque interaction, jusqu'à ce
// que le son soit vraiment débloqué.
const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;

function useMusic(phase: string | undefined, joining: boolean) {
  const [unlocked, setUnlocked] = useState(audio.unlocked);
  useEffect(() => {
    if (unlocked) return;
    const unlock = () => audio.unlock();
    for (const name of UNLOCK_EVENTS) window.addEventListener(name, unlock, true);
    const unsubscribe = audio.onUnlocked(() => setUnlocked(true));
    return () => {
      for (const name of UNLOCK_EVENTS) window.removeEventListener(name, unlock, true);
      unsubscribe();
    };
  }, [unlocked]);
  // Sons protégés des compétences : prêts avant le premier sort.
  useEffect(() => {
    if (unlocked) audio.preloadProtected();
  }, [unlocked]);
  useEffect(() => {
    if (!unlocked || joining) return;
    // En partie, pas de musique de menu.
    if (phase === "preparation" || phase === "fighting" || phase === "ended") audio.stopMusic();
    else void audio.playMusic(phase ? MUSIC.lobby : MUSIC.menu, "normal", () => !!phase || (homeOpening() && !audio.settings.muted));
  }, [phase, unlocked, joining]);
}

function Hud() {
  const status = useHudStore((s) => s.status);
  const error = useHudStore((s) => s.error);
  const phase = useHudStore((s) => s.match?.phase);
  const loaded = useHudStore((s) => s.loaded);
  const visiting = useHudStore((s) => !!s.match?.entering || !!s.match?.watching);

  if (status === "connecting") return <WaitingScreen text={t("connect.server")} />;
  if (status === "waiting") return <WaitingToWatch />;
  if (status === "error") return <ErrorScreen message={error} />;
  if (status === "replaced") return <ReplacedScreen />;
  if (isPartyLeft(status)) return <PartyLeftScreen why={status} />;
  if (!phase) return <WaitingScreen text={t("connect.match")} />;
  if (phase === "classSelect") return <SkirmishLobby />;
  // Come during the match, or to watch it: the fight goes on behind, seen once the arena is loaded.
  if (visiting && (!loaded || phase === "loading")) return <WaitingScreen text={t("party.entering.loading")} />;
  // Un joueur qui n'a pas fini de charger reste sur l'écran de chargement pendant la préparation.
  if (phase === "loading" || (phase === "preparation" && !loaded)) return <SkirmishLoading />;

  return (
    <>
      <SkirmishHud />
      {phase === "ended" && <MatchEnd />}
    </>
  );
}
