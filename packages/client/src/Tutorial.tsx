import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { getAbility, getClass, ORDERS, ROLL_COOLDOWN, type ClassId } from "@arena/shared";
import { abilityColor, abilityIcon } from "./abilityBar";
import { abilityName, className, moveKeys, t, type TextKey } from "./i18n";
import { OrderWheelGraphic } from "./OrderWheelGraphic";
import { useHudStore } from "./store";
import { readItem, writeItem } from "./storage";
import { IS_TOUCH } from "./touch";

// Didacticiel « Comment jouer ? » (décidé le 2026-11-19) : 3 slides illustrées, ouvertes d'office pendant le choix de
// classe de la première partie (le joueur a alors une minute), puis par le bouton « Comment jouer ? » ; en partie, par
// le bouton « i » (même contenu, décidé le 2026-11-22, sans le temps restant). Le but du jeu,
// les commandes (clavier et souris dessinés, avec les vraies touches) et sa classe avec la roue des ordres aux bots.

const SEEN_KEY = "arena.tutorialSeen";
const SLIDES = 3;

// Déjà vu dans ce navigateur (stockage indisponible : comme déjà vu, pour ne pas l'imposer à chaque partie).
export function tutorialSeen(): boolean {
  return !!readItem(SEEN_KEY, "1");
}

function markSeen() {
  writeItem(SEEN_KEY, "1");
}

export function Tutorial({ classId, onClose, inMatch = false }: { classId: ClassId | ""; onClose: () => void; inMatch?: boolean }) {
  const [slide, setSlide] = useState(inMatch ? 1 : 0);
  const timeLeft = useHudStore((s) => s.match?.timeLeft ?? 0);
  const setTutorialOpen = useHudStore((s) => s.setTutorialOpen);
  useEffect(() => {
    setTutorialOpen(true);
    return () => setTutorialOpen(false);
  }, [setTutorialOpen]);
  // « Déjà vu » seulement quand le joueur le ferme lui-même : s'il n'a pas eu le temps (partie lancée), il reviendra
  // d'office à la partie suivante.
  const close = useCallback(() => {
    markSeen();
    onClose();
  }, [onClose]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      else if (event.key === "ArrowRight") setSlide((s) => Math.min(SLIDES - 1, s + 1));
      else if (event.key === "ArrowLeft") setSlide((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const last = slide === SLIDES - 1;
  // Rendu directement dans la page : l'écran de choix forme son propre empilement (fond flouté), qui plafonnerait le
  // voile du didacticiel sous les boutons du son et de la langue.
  return createPortal(
    // Fermé par un clic à côté, seulement s'il commence à côté (pas un glisser parti du dialogue).
    <div className="tutorial-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div className="tutorial" role="dialog" aria-modal="true" aria-label={t("tutorial.title")}>
        <button type="button" className="tutorial-close" aria-label={t("tutorial.close")} onClick={close}>
          ✕
        </button>
        <div className="tutorial-slide">
          {slide === 0 && <GoalSlide />}
          {slide === 1 && (IS_TOUCH ? <TouchControlsSlide /> : <ControlsSlide />)}
          {slide === 2 && <ClassSlide classId={classId} />}
        </div>
        <div className="tutorial-nav">
          <button type="button" className="secondary-button" disabled={slide === 0} onClick={() => setSlide(slide - 1)}>
            {t("tutorial.previous")}
          </button>
          <div className="tutorial-dots" role="group" aria-label={t("tutorial.title")}>
            {Array.from({ length: SLIDES }, (_, i) => (
              <button
                key={i}
                type="button"
                className={`tutorial-dot${i === slide ? " active" : ""}`}
                aria-label={t("tutorial.step", { n: i + 1, total: SLIDES })}
                aria-current={i === slide ? "step" : undefined}
                onClick={() => setSlide(i)}
              />
            ))}
          </div>
          {inMatch ? <span className="tutorial-timer" /> : <span className="tutorial-timer">{t("tutorial.timeLeft", { s: timeLeft })}</span>}
          {/* Focus d'office : Entrée avance (Tab est retenu par le jeu et ne déplace pas le focus). */}
          <button type="button" className="primary-button" autoFocus onClick={() => (last ? close() : setSlide(slide + 1))}>
            {t(last ? "tutorial.done" : "tutorial.next")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// 1. Le but du jeu : deux équipes de 8, la sienne en bleu et celle d'en face en rouge (comme les pseudos), les
// règles du contrôle de zones, plus le suivi du chef au départ.
function GoalSlide() {
  const ours = "#6fa3ff";
  const theirs = "#ff6f6f";
  // Deux groupes de 8 pions face à face.
  const pawns = (x: number, color: string) =>
    Array.from({ length: 8 }, (_, i) => (
      <circle key={i} cx={x + (i % 2) * 26} cy={22 + Math.floor(i / 2) * 26} r={10} fill={color} stroke="#000" strokeOpacity={0.4} />
    ));
  return (
    <>
      <h2>{t("tutorial.goal.title")}</h2>
      <svg className="tutorial-art" viewBox="0 0 320 120" role="img" aria-label={t("tutorial.goal.title")}>
        {pawns(40, ours)}
        {pawns(254, theirs)}
        <text x="160" y="72" textAnchor="middle" fontSize="34" fill="#ffd76a" fontWeight="700">
          ⚔
        </text>
      </svg>
      <ul className="tutorial-points">
        <li>{t("tutorial.goal.zones")}</li>
        <li>{t("tutorial.goal.resources")}</li>
        <li>{t("tutorial.goal.respawn")}</li>
        <li>{t("tutorial.goal.final")}</li>
        <li>{t("tutorial.goal.group")}</li>
      </ul>
    </>
  );
}

function Key({ label, wide, accent }: { label: string; wide?: boolean; accent?: boolean }) {
  return <kbd className={`tutorial-key${wide ? " wide" : ""}${accent ? " accent" : ""}`}>{label}</kbd>;
}

// 2. Les commandes : touches de déplacement (celles du clavier du joueur), Tab, 1 à 8, R, et la souris.
function ControlsSlide() {
  const keys = moveKeys();
  return (
    <>
      <h2>{t("tutorial.controls.title")}</h2>
      <div className="tutorial-controls">
        <div className="tutorial-keyboard">
          <div className="tutorial-keygroup">
            <div className="tutorial-keys">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <Key key={n} label={String(n)} accent />
              ))}
            </div>
            <span>{t("tutorial.controls.abilities")}</span>
          </div>
          <div className="tutorial-keyrow">
            <div className="tutorial-keygroup">
              <div className="tutorial-move">
                <Key label={keys.up} accent />
                <div className="tutorial-keys">
                  <Key label={keys.left} accent />
                  <Key label={keys.down} accent />
                  <Key label={keys.right} accent />
                </div>
              </div>
              <span>{t("tutorial.controls.move")}</span>
            </div>
            <div className="tutorial-keygroup">
              <Key label="Tab" wide />
              <span>{t("tutorial.controls.tab")}</span>
            </div>
            <div className="tutorial-keygroup">
              <Key label="R" />
              <span>{t("tutorial.controls.attack")}</span>
            </div>
          </div>
          <div className="tutorial-keyrow">
            <div className="tutorial-keygroup">
              <Key label={t("roll.key")} wide />
              <span>{t("tutorial.controls.roll", { s: ROLL_COOLDOWN })}</span>
            </div>
            <div className="tutorial-keygroup">
              <Key label="C" />
              <span>{t("tutorial.controls.lock")}</span>
            </div>
            <div className="tutorial-keygroup">
              <Key label="F1" wide />
              <span>{t("tutorial.controls.self")}</span>
            </div>
            <div className="tutorial-keygroup">
              <Key label={t("tutorial.controls.escapeKey")} wide />
              <span>{t("tutorial.controls.escape")}</span>
            </div>
            <div className="tutorial-keygroup">
              <Key label="V" />
              <span>{t("tutorial.controls.recenter")}</span>
            </div>
          </div>
        </div>
        <div className="tutorial-mouse-block">
          <MouseArt highlight={null} />
          <ul className="tutorial-points small">
            <li>{t("tutorial.controls.leftClick")}</li>
            <li>{t("tutorial.controls.zoom")}</li>
            <li>{t("tutorial.controls.wheel")}</li>
          </ul>
        </div>
      </div>
      <p className="tutorial-note">{t("tutorial.controls.auto")}</p>
    </>
  );
}

// 2 bis. Les commandes au doigt (téléphone, tablette) : chaque bouton de l'écran de jeu, dessiné comme en jeu, avec ce
// qu'il fait (voir TouchActionPad et TouchJoystick).
const TOUCH_ICONS = {
  joystick: '<circle cx="12" cy="12" r="9" fill="none"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
  tap: '<path d="M9 11 V5 a1.6 1.6 0 0 1 3.2 0 V10 M12.2 9 a1.6 1.6 0 0 1 3.2 0 V11 M15.4 10 a1.6 1.6 0 0 1 3.2 0 V15 c0 4-2.5 6-6 6 c-3 0-4.5-1.5-6-4 l-2-3.5 a1.6 1.6 0 0 1 2.7-1.6 L9 14" fill="none"/>',
  next: '<circle cx="12" cy="12" r="5" fill="none"/><path d="M12 2 V6 M12 18 V22 M2 12 H6 M18 12 H22"/>',
  attack: '<path d="M6 18 L18 6 M18 6 L19 3 L16 4 M5 16 L8 19 M18 18 L6 6 M6 6 L5 3 L8 4 M19 16 L16 19" fill="none"/>',
  skill: '<path d="M12 3 L14.2 9.3 L21 9.5 L15.6 13.6 L17.6 20 L12 16.2 L6.4 20 L8.4 13.6 L3 9.5 L9.8 9.3 Z" fill="none"/>',
  roll: '<path d="M20 12 a8 8 0 1 1 -3-6.2 M17 2 V6 H13" fill="none"/>',
  follow: '<path d="M3 12 H13 M9 7 L14 12 L9 17" fill="none"/><circle cx="18" cy="12" r="2.5" fill="currentColor"/>',
  clear: '<path d="M6 6 L18 18 M18 6 L6 18"/>',
} as const;

function TouchControlsSlide() {
  const rows: [keyof typeof TOUCH_ICONS, string][] = [
    ["joystick", t("tutorial.touch.move")],
    ["tap", t("tutorial.touch.target")],
    ["next", t("tutorial.touch.next")],
    ["attack", t("tutorial.touch.attack")],
    ["skill", t("tutorial.touch.skills")],
    ["roll", t("tutorial.touch.roll", { s: ROLL_COOLDOWN })],
    ["follow", t("tutorial.touch.follow")],
    ["clear", t("tutorial.touch.clear")],
  ];
  return (
    <>
      <h2>{t("tutorial.controls.title")}</h2>
      <ul className="tutorial-touch-list">
        {rows.map(([icon, text]) => (
          <li key={icon}>
            <span className={`tutorial-touch-button tutorial-touch-${icon}`} aria-hidden="true">
              <svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: TOUCH_ICONS[icon] }} />
            </span>
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <p className="tutorial-note">{t("tutorial.controls.auto")}</p>
    </>
  );
}

// Souris dessinée : boutons gauche et droit, molette ; highlight : la partie mise en avant.
function MouseArt({ highlight }: { highlight: "wheel" | null }) {
  return (
    <svg className="tutorial-mouse" viewBox="0 0 80 120" aria-hidden="true">
      <rect x="6" y="6" width="68" height="108" rx="34" fill="#2a2f3a" stroke="#9aa3b5" strokeWidth="2" />
      <line x1="40" y1="6" x2="40" y2="52" stroke="#9aa3b5" strokeWidth="2" />
      <line x1="6" y1="52" x2="74" y2="52" stroke="#9aa3b5" strokeWidth="2" />
      <rect
        x="34"
        y="16"
        width="12"
        height="24"
        rx="6"
        fill={highlight === "wheel" ? "#ffd76a" : "#4a5162"}
        stroke={highlight === "wheel" ? "#fff6d8" : "#9aa3b5"}
        strokeWidth="1.5"
      />
    </svg>
  );
}

// 3. Sa classe (sa barre de compétences, l'ultime en 8) et la roue des ordres aux bots.
function ClassSlide({ classId }: { classId: ClassId | "" }) {
  const classDef = classId ? getClass(classId) : undefined;
  const resource = classDef?.resource === "endurance" ? "order.resourceEndurance" : "order.resourceMana";
  // « Protège-moi » ne sert pas à un Gardien (grisé, comme en jeu).
  const items = ORDERS.map((id) => ({
    id,
    label: t((id === "resource" ? resource : `order.${id}`) as TextKey),
    enabled: !(id === "protect" && classId === "gardien"),
  }));
  return (
    <>
      <h2>{t("tutorial.class.title")}</h2>
      {classDef && (
        <div className="tutorial-class">
          <div className="tutorial-class-name">{className(classDef.id)}</div>
          <div className="tutorial-bar">
            {classDef.abilities.map((abilityId, i) => (
              <div key={abilityId} className={`tutorial-ability${getAbility(abilityId)?.ultimate ? " ultimate" : ""}`} title={abilityName(abilityId)}>
                <span className="tutorial-icon" style={{ color: abilityColor(abilityId) }} dangerouslySetInnerHTML={{ __html: abilityIcon(abilityId) ?? "" }} />
                {!IS_TOUCH && <Key label={String(i + 1)} accent />}
              </div>
            ))}
          </div>
          <p className="tutorial-note">{t(IS_TOUCH ? "tutorial.class.barTouch" : "tutorial.class.bar")}</p>
        </div>
      )}
      <div className="tutorial-orders">
        <div className="tutorial-wheel" aria-hidden="true">
          <div className="order-wheel tutorial-wheel-inner">
            <OrderWheelGraphic items={items} selected={ORDERS.indexOf("heal")} />
          </div>
        </div>
        <div className="tutorial-mouse-block">
          {IS_TOUCH ? (
            <span className="tutorial-touch-button" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M5 21 V4 M5 4 H17 L14.5 8 L17 12 H5" /></svg>
            </span>
          ) : (
            <MouseArt highlight="wheel" />
          )}
          <ul className="tutorial-points small">
            <li>{t(IS_TOUCH ? "tutorial.class.wheel1Touch" : "tutorial.class.wheel1")}</li>
            <li>{t(IS_TOUCH ? "tutorial.class.wheel2Touch" : "tutorial.class.wheel2")}</li>
            <li>{t(IS_TOUCH ? "tutorial.class.wheel3Touch" : "tutorial.class.wheel3")}</li>
          </ul>
        </div>
      </div>
    </>
  );
}
