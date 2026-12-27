import { lazy, Suspense, useEffect, useState } from "react";
import { audio } from "./audio/AudioManager";
import { EndScreen } from "./EndScreen";
import { KillBoard, KillFeed } from "./KillBoard";
import { BossAnnouncement, ControlBar, FinalAnnouncement } from "./ControlBar";
import { Minimap, TrainingMap } from "./hud/Minimap";
import { TRAINING_ORDERS, trainingStele } from "@arena/shared";
import { MUSIC } from "./game/commonSounds";
import { afterFilm, savesData } from "./game/homeWarmup";
import { preloadFightPictures, preloadLobbyPictures } from "./pictures";
import { t } from "./i18n";
import { loadMatchMap } from "./matchMap";
import { useHudStore } from "./store";
import { HomeScreen } from "./hud/HomeScreen";
import { FlashMessage, HelpPanel, HintMessage, OrderWheelView, PhaseBanner, SoundControl, SpectatorBanner } from "./hud/HudWidgets";
import { ErrorScreen, LoadingScreen, ReplacedScreen } from "./hud/StatusScreens";
import { MatchEnd } from "./hud/skirmish/MatchEnd";
import { SkirmishHud } from "./hud/skirmish/SkirmishHud";
import { SkirmishLobby } from "./hud/SkirmishLobby";
import { ClassSelectScreen } from "./hud/ClassSelectScreen";
import { CombatFrames, GroupPanel, TouchGroupStrip } from "./hud/UnitFrames";
import { Hotbar } from "./hud/Hotbar";
import { TouchActionPad, TouchOrderButton } from "./hud/TouchActionPad";
import { IS_TOUCH } from "./touch";
import { TrainingBar } from "./hud/TrainingBar";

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
  useMusic(inGame ? phase : undefined);
  // A failed warm-up is not an error: the click on Play asks for the chunk again.
  useEffect(() => {
    loadGameCanvas().catch(() => undefined);
  }, []);
  // Home screen shown: the first match's files go into the cache (see arenaPrefetch.ts), unless a direct link already
  // started a match (HomeScreen's effect runs before this one): inGame is read again once the module is there. An
  // invited player goes to an 8v8 match: its map instead.
  useEffect(() => {
    if (inGame) return;
    import("./game/arenaPrefetch")
      .then((module) => {
        const { inGame: started, invite } = useHudStore.getState();
        if (started) return;
        if (invite) return loadMatchMap();
        return warmUp(module.prefetchFromHome);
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

// Musique selon le moment : Woodland Fantasy dans les menus (accueil, file d'attente, choix de classe),
// à partir de la préparation, plus de musique de menu : la musique de la rive où l'on se trouve (réglée dans l'éditeur
// de carte, voir MapStage.startAudio), avec les sons d'ambiance.
// Le navigateur interdit le son avant la première interaction : la musique attend que le son soit débloqué.
// Toutes les interactions ne débloquent pas le son : sur écran tactile, le pointerdown ne compte pas (il faut le
// relâcher du doigt), et un navigateur peut refuser sans erreur. On redemande donc à chaque interaction, jusqu'à ce
// que le son soit vraiment débloqué.
const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;

function useMusic(phase: string | undefined) {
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
    if (!unlocked) return;
    // En partie, la musique des rives de la carte (voir MapStage.startAudio) ; ailleurs, celle des menus.
    if (phase === "preparation" || phase === "fighting" || phase === "ended") audio.stopMusic();
    else void audio.playMusic(MUSIC.menu, "normal");
  }, [phase, unlocked]);
}

// Téléphone tenu en portrait : le jeu se joue en paysage (affiché seulement en portrait sur écran tactile, voir CSS).
// Utile là où le navigateur ne sait pas verrouiller l'orientation (iPhone, iPad).
function RotateHint() {
  return (
    <div className="rotate-hint" aria-live="polite">
      <div className="rotate-hint-icon" aria-hidden="true">
        📱
      </div>
      <p className="rotate-hint-title">{t("rotate.title")}</p>
      <p>{t("rotate.text")}</p>
    </div>
  );
}

function Hud() {
  const status = useHudStore((s) => s.status);
  const error = useHudStore((s) => s.error);
  const phase = useHudStore((s) => s.match?.phase);
  const loaded = useHudStore((s) => s.loaded);
  // Tutoriel : un joueur et un PNJ, sans décompte, contrôle de zones, minicarte ni ordres aux bots.
  const training = useHudStore((s) => s.training);
  // 3v3 format: rounds, no zones to take, no minimap, no orders to the bots.
  const skirmish = useHudStore((s) => s.skirmish);
  const step = useHudStore((s) => s.trainingStep);
  // Tutoriel, partie « objectifs » : le bandeau des zones dès que la stèle est là, la roue d'ordres à ses étapes.
  const trainingControl = training && !!step && trainingStele(step);
  const trainingOrders = training && !!step && !!TRAINING_ORDERS[step];

  if (status === "connecting") return <div className="screen">{t("connect.server")}</div>;
  if (status === "error") return <ErrorScreen message={error} />;
  if (status === "replaced") return <ReplacedScreen />;
  if (!phase) return <div className="screen">{t("connect.match")}</div>;
  if (phase === "classSelect") return skirmish ? <SkirmishLobby /> : <ClassSelectScreen />;
  // Un joueur qui n'a pas fini de charger reste sur l'écran de chargement pendant la préparation.
  if (phase === "loading" || (phase === "preparation" && !loaded)) return <LoadingScreen />;

  if (skirmish) {
    return (
      <>
        <SkirmishHud />
        {phase === "ended" && <MatchEnd />}
      </>
    );
  }
  return (
    <>
      {/* Calque de l'interface en partie : réduit à la taille de l'écran sur téléphone et tablette (--hud-scale, voir
          touch.ts). La minicarte, la roue des ordres et l'écran de fin restent hors du calque. */}
      <div className="hud-layer">
        {!IS_TOUCH && (
          <div className="hud-frames">
            <GroupPanel />
          </div>
        )}
        {!training && <PhaseBanner />}
        {!training && <KillBoard />}
        {(!training || trainingControl) && <ControlBar />}
        <SpectatorBanner />
        <FlashMessage />
        <HintMessage />
        <div className="hud-bottom">
          <CombatFrames />
          {!IS_TOUCH && <Hotbar />}
        </div>
        {/* En haut à droite : le fil des éliminations, puis l'aide dessous (l'un ne cache pas l'autre). */}
        {training ? (
          <TrainingBar />
        ) : (
          <div className="hud-right">
            <KillFeed />
            <HelpPanel />
          </div>
        )}
      </div>
      {/* Annonce de la finale, en plein écran (hors du calque réduit : elle se règle sur la taille de l'écran). */}
      <FinalAnnouncement />
      {/* Arrivée du Kraken, en plein écran (voir game/bossIntro.ts). */}
      <BossAnnouncement />
      {/* Tactile : le groupe en rangée de cases sous ses cadres, hors du calque réduit (cases à la taille du doigt). */}
      {IS_TOUCH && <TouchGroupStrip />}
      {IS_TOUCH && <TouchActionPad />}
      {IS_TOUCH && (!training || trainingOrders) && <TouchOrderButton />}
      {!training && <Minimap />}
      {(!training || trainingOrders) && <OrderWheelView />}
      {training && <TrainingMap />}
      {phase === "ended" && <EndScreen />}
    </>
  );
}
