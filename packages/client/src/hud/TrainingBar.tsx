// Tutoriel, sur l'arène d'entraînement (décidé le 2026-12-11) : lancé d'office à la première visite, puis par le bouton
// « Faire le tutoriel » de l'accueil. La salle annonce l'étape en cours (voir server/src/TrainingRoom.ts) ; une bulle en
// haut de l'écran l'explique, met en avant l'élément de l'interface dont elle parle et, pour une explication, propose
// « Suivant ». Passé ou terminé, le tutoriel est retenu comme fait dans ce navigateur, et le joueur part aussitôt dans
// la file d'attente d'une partie.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { TRAINING_ORDERS, TRAINING_STEPS, barAbilities, getClass, type TrainingEndReason, type TrainingStep, type TrainingStepId } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { UI_SOUNDS } from "../game/commonSounds";
import { moveKeys, t, type TextKey } from "../i18n";
import { readItem, writeItem } from "../storage";
import { markSeen } from "../Tutorial";
import { useHudStore } from "../store";
import { IS_TOUCH } from "../touch";
import { moveKeyOf } from "../game/KeyboardInput";

const DONE_KEY = "arena.trainingDone";

// Movement keys of the move step, in their on-screen cross order.
type MoveKey = "up" | "left" | "down" | "right";
const MOVE_KEY_ORDER: readonly MoveKey[] = ["up", "left", "down", "right"];

// Déjà fait (ou passé) dans ce navigateur ; stockage indisponible : comme fait, pour ne pas l'imposer à chaque visite.
export function trainingDone(): boolean {
  return !!readItem(DONE_KEY, "1");
}

// Sortie par un bouton : la salle l'apprend avant que le joueur la quitte (entonnoir du tutoriel).
// Fait jusqu'au bout : « Comment jouer ? » ne s'ouvre plus d'office à la première partie ; passé, il s'ouvre encore.
function finishTraining(reason: TrainingEndReason) {
  writeItem(DONE_KEY, "1");
  if (reason === "done") markSeen();
  audio.play(UI_SOUNDS.click);
  useHudStore.getState().actions?.trainingEnd(reason);
  useHudStore.getState().joinGame();
}

// Élément de l'interface mis en avant à chaque étape (sélecteur CSS), en plus de la case de sa compétence.
// Un élément estompé estompe aussi ce qu'il contient : pour une icône dans une case, la case est mise en avant aussi.
const ALLY_TILE = IS_TOUCH ? ".strip-cell:nth-child(2)" : ".group-tile:nth-child(2)";
// Buff d'Aldric : sur sa case du groupe ; au doigt (la rangée du groupe ne montre pas les buffs), sur le cadre de la
// cible.
const ALLY_BUFF = IS_TOUCH ? ".unit-card-mirror .unit-buffs > *" : ".group-tile:nth-child(2) .group-tile-buffs > *";
const STEP_FOCUS: Partial<Record<TrainingStepId, string>> = {
  move: IS_TOUCH ? ".joystick-base" : "",
  // Au doigt : le bouton viseur, qui cible l'ennemi le plus proche.
  target: IS_TOUCH ? ".touch-next" : "",
  // Roue ouverte : l'ordre demandé clignote (voir OrderWheelGraphic, data-order).
  orderAssist: '.order-wheel-sector[data-order="assist"], .order-wheel-label[data-order="assist"]',
  pickup: ".control-res.control-ally",
  final: ".control-res.control-ally",
  bots: IS_TOUCH ? ".strip-cell:nth-child(2), .strip-cell:nth-child(3)" : ".group-tile:nth-child(2), .group-tile:nth-child(3)",
  orderTake: `${IS_TOUCH ? ".touch-orders" : ALLY_TILE}, .order-wheel-sector[data-order="takeA"], .order-wheel-label[data-order="takeA"]`,
  autoAttack: IS_TOUCH ? ".touch-attack" : ".slot-attack",
  targetFrame: ".unit-card-mirror, .combat-afflictions-mirror",
  abilities: IS_TOUCH ? ".touch-pad .slot" : ".hotbar",
  rooted: ".combat-afflictions-mirror",
  targetAlly: ALLY_TILE,
  protect: ALLY_TILE,
  buffed: `${IS_TOUCH ? ".unit-card-mirror" : ALLY_TILE}, ${ALLY_BUFF}`,
};
// Élément que vise la flèche, quand ce n'est pas le premier mis en avant.
const STEP_ARROW: Partial<Record<TrainingStepId, string>> = {
  targetFrame: ".combat-afflictions-mirror",
  buffed: ALLY_BUFF,
  // Sous les coups de Brakk : le Soin, pas la case d'Aldric.
  protect: '[data-ability="heal"]',
  orderTake: IS_TOUCH ? ".touch-orders" : ALLY_TILE,
};
// Le barde, qui parle au joueur pendant tout le tutoriel (portrait du camp de l'Aube).
const GUIDE_PORTRAIT = "/cards/barde-0-buste.webp";

// Flèche dorée vers l'élément mis en avant : au-dessus de lui, pointée vers le bas ; sous lui s'il est en haut de
// l'écran.
interface Arrow {
  x: number;
  y: number;
  up: boolean;
}

function arrowTo(el: Element | null): Arrow | null {
  const rect = el?.getBoundingClientRect();
  if (!rect || rect.width === 0) return null;
  const up = rect.top < 120;
  return { x: rect.left + rect.width / 2, y: up ? rect.bottom + 8 : rect.top - 8, up };
}
const FOCUS_CLASS = "training-focus";

// Touche (1 à 8) de cette compétence sur la barre du joueur.
function abilityKey(classId: string, abilityId: string): string {
  const classDef = getClass(classId);
  const index = classDef ? barAbilities(classDef).indexOf(abilityId) : -1;
  return index >= 0 ? String((index + 1) % 10) : "";
}

export function TrainingBar() {
  const step = useHudStore((s) => s.trainingStep);
  // Étape de la Concentration : une fois activée, la flèche passe sur le Trait de feu jusqu'à la fin de l'étape (la
  // Concentration est consommée au début de l'incantation, comme le retient la salle).
  const concentrationOn = useHudStore((s) => !!s.self?.effects.some((e) => e.kind === "concentration"));
  const [concentrated, setConcentrated] = useState(false);
  useEffect(() => setConcentrated(false), [step]);
  useEffect(() => {
    if (step === "concentration" && concentrationOn) setConcentrated(true);
  }, [step, concentrationOn]);
  // La flèche vise un point du monde (le soleil à ramasser) que le jeu place à l'écran (voir Game.aimTrainingArrow).
  const aim = useHudStore((s) => s.trainingAim);
  const moved = useHudStore((s) => s.trainingMoved);
  const circles = useHudStore((s) => s.trainingCircles);
  const classId = useHudStore((s) => s.self?.classId ?? "");
  const actions = useHudStore((s) => s.actions);
  const index = step ? TRAINING_STEPS.findIndex((s) => s.id === step) : -1;
  const info: (TrainingStep & { id: TrainingStepId }) | null = index >= 0 ? TRAINING_STEPS[index] : null;
  const last = index === TRAINING_STEPS.length - 1;
  // Bouton de l'explication : « Suivant », ou « Recommencer » sur une étape de rattrapage.
  const explain = info?.kind === "explain";
  const retry = !!info && "retry" in info;
  const ability = info?.id === "concentration" && concentrated ? "firebolt" : info?.ability;
  const [arrow, setArrow] = useState<Arrow | null>(null);
  // « Assistez-moi » au doigt : d'abord le bouton viseur (ennemi le plus proche), puis, un ennemi en cible, le bouton de
  // la roue des ordres.
  const enemyTargeted = useHudStore((s) => !!s.target && !s.target.isAlly && !s.target.isSelf);
  const assistButton = IS_TOUCH && step === "orderAssist" ? (enemyTargeted ? ".touch-orders" : ".touch-next") : "";
  // Titre à l'arrivée (décidé le 2026-12-12, proposition « bandeau ») : le bandeau des grandes annonces (voir
  // FinalAnnouncement), tant que la salle n'a pas commencé la première étape (TRAINING_INTRO_SECONDS), puis la bulle.
  const intro = !step;
  // Move step on touch: a ghost thumb slides on the joystick until the first move (a class on <html>, see styles.css),
  // and the circles come out at once.
  const thumbHint = IS_TOUCH && step === "move" && !moved;
  useEffect(() => {
    if (!thumbHint) return;
    document.documentElement.classList.add("training-thumb-hint");
    return () => document.documentElement.classList.remove("training-thumb-hint");
  }, [thumbHint]);
  useEffect(() => {
    if (IS_TOUCH && step === "move" && !circles) actions?.trainingKeysDone();
  }, [step, circles, actions]);
  // Move step on a keyboard: the movement keys shown large below the character, each lit once pressed (arrows count);
  // all four pressed, the circles come out.
  const keysPhase = !IS_TOUCH && step === "move" && !circles;
  const [pressed, setPressed] = useState<ReadonlySet<MoveKey>>(new Set());
  useEffect(() => {
    if (!keysPhase) return;
    setPressed(new Set());
    let done = new Set<MoveKey>();
    const onKey = (event: KeyboardEvent) => {
      // Keys used in the help window do not move the character (see KeyboardInput): they do not count either.
      if (useHudStore.getState().tutorialOpen) return;
      const key = moveKeyOf(event.code);
      if (!key || done.has(key)) return;
      done = new Set(done).add(key);
      setPressed(done);
      if (done.size === MOVE_KEY_ORDER.length) actions?.trainingKeysDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keysPhase, actions]);

  // Mise en avant : un liseré doré, une flèche, et le reste du HUD estompé (classe sur <html>, voir styles.css). La
  // classe est reposée régulièrement, React réécrivant les classes des éléments qu'il redessine ; la flèche suit
  // l'élément.
  useEffect(() => {
    if (!info || intro) return;
    const selector = [STEP_FOCUS[info.id], assistButton, ability && `[data-ability="${ability}"]`].filter(Boolean).join(", ");
    if (!selector) return;
    const root = document.documentElement;
    const apply = () => {
      const found = document.querySelectorAll(selector);
      found.forEach((el) => el.classList.add(FOCUS_CLASS));
      root.classList.toggle("training-spotlight", found.length > 0);
      const aimed = assistButton || STEP_ARROW[info.id];
      setArrow(arrowTo((aimed && document.querySelector(aimed)) || found[0] || null));
    };
    apply();
    const timer = window.setInterval(apply, 200);
    return () => {
      window.clearInterval(timer);
      root.classList.remove("training-spotlight");
      setArrow(null);
      document.querySelectorAll(`.${FOCUS_CLASS}`).forEach((el) => el.classList.remove(FOCUS_CLASS));
    };
  }, [info, ability, intro, assistButton]);

  // Entrée : « Suivant » (ou la partie, à la fin) sur une explication.
  useEffect(() => {
    if (!explain || intro) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.repeat) return;
      event.preventDefault();
      if (last) finishTraining("done");
      else actions?.trainingNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [explain, last, actions, intro]);

  const text = (): string => {
    if (!step || !info) return "";
    const ability = info.ability;
    const params = { ...moveKeys(), key: ability ? abilityKey(classId, ability) : "", fire: abilityKey(classId, "firebolt") };
    if (keysPhase) return t("training.move.keys", params);
    const touchKey = `training.${step}.touch` as TextKey;
    const touch = IS_TOUCH && t(touchKey) !== touchKey;
    return t((touch ? touchKey : `training.${step}.text`) as TextKey, params);
  };

  // Étapes pickup et capture : la flèche vise un point de l'arène (le soleil au sol, la stèle), au-dessus de lui et
  // pointée vers le bas, et rien tant qu'il n'est pas à l'écran ; ailleurs, l'élément mis en avant.
  const shown: { x: number | string; y: number | string; up: boolean } | null =
    step === "pickup" || step === "capture" ? (aim ? { x: "var(--training-aim-x)", y: "var(--training-aim-y)", up: false } : null) : arrow;

  return (
    <>
      {!last && (
        <div className="training-bar">
          <button type="button" className="secondary-button training-skip" onMouseDown={(e) => e.preventDefault()} onClick={() => finishTraining("skip")}>
            {t("training.skip")}
          </button>
        </div>
      )}
      {/* Dans <body> : le HUD tactile est mis à l'échelle, ce qui décalerait une position « fixed » prise dedans. */}
      {intro &&
        createPortal(
          <div className="final-announce training-intro" role="status">
            <div className="final-tint" />
            <div className="final-band">
              <div className="training-intro-eyebrow">{t("training.intro.eyebrow")}</div>
              <div className="final-title">Twilight Rift</div>
              <div className="final-headline">{t("training.intro.sub")}</div>
            </div>
          </div>,
          document.body,
        )}
      {!intro &&
        shown &&
        createPortal(
          <svg className={`training-arrow${shown.up ? " training-arrow-up" : ""}`} style={{ left: shown.x, top: shown.y }} viewBox="0 0 32 40" aria-hidden="true">
            <path d="M10 0 H22 V22 H31 L16 40 L1 22 H10 Z" />
          </svg>,
          document.body,
        )}
      {keysPhase &&
        createPortal(
          <div className="training-keys" aria-hidden="true">
            {MOVE_KEY_ORDER.map((key) => (
              <kbd key={key} className={`training-key training-key-${key}${pressed.has(key) ? " training-key-done" : ""}`}>
                {moveKeys()[key]}
              </kbd>
            ))}
          </div>,
          document.body,
        )}
      {!intro && step && info && (
        <div className={`training-guide${shown?.up ? " training-guide-low" : ""}${last ? " training-guide-done" : ""}${step && TRAINING_ORDERS[step] ? " training-guide-orders" : ""}`}>
          <img className="training-portrait" src={GUIDE_PORTRAIT} alt="" aria-hidden="true" />
          <div className={`training-bubble training-${info.kind}`} role="status" aria-live="polite">
            <h2 className="training-title">{t(`training.${step}.title` as TextKey)}</h2>
            <p className="training-text">{text()}</p>
            {explain && (
              <button
                type="button"
                className="primary-button training-next"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (last ? finishTraining("done") : actions?.trainingNext())}
              >
                {t(last ? "training.play" : retry ? "training.retry" : "training.next")}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
