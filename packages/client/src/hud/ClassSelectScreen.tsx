// Écran de choix de classe : cartes des classes (portraits), compétences de chaque classe, équipe et compte à rebours.
import { useCallback, useEffect, useReducer, useState } from "react";
import { CLASS_LIST, barAbilities, chainSteps, getAbility, type ClassId } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { abilityColor, abilityIcon } from "../abilityBar";
import { UI_SOUNDS } from "../game/commonSounds";
import { Tutorial, tutorialSeen } from "../Tutorial";
import { lobbyReady } from "../game/lobbyPriority";
import { abilityName, className, classRole, classSummary, t } from "../i18n";
import { useHudStore } from "../store";
import { AbilityTooltip } from "./AbilityTooltip";
import { PositionBadge } from "./Hotbar";
import { classIcon } from "../classIcons";
import { IS_TOUCH } from "../touch";
import { inviteLink } from "../invite";
import { ClassPortrait } from "./ClassPortrait";
import { SkinPicker } from "./SkinPicker";

// Salle d'attente : chacun choisit sa classe pendant que les joueurs arrivent (ils remplacent des bots). Le chef
// d'équipe choisit la classe des bots de son équipe. La composition adverse reste cachée.
export function ClassSelectScreen() {
  const match = useHudStore((s) => s.match);
  const teammates = useHudStore((s) => s.teammates);
  const actions = useHudStore((s) => s.actions);
  const leaveGame = useHudStore((s) => s.leaveGame);
  const self = teammates.find((mate) => mate.isSelf);
  const myClass = self?.classId ?? "";
  const camp = match?.camp ?? 0;
  // Joueurs de son équipe seulement : le nombre total trahirait combien de bots il y a en face.
  const humans = teammates.filter((mate) => !mate.isBot).length;
  const full = (match?.matchSize ?? 0) > 0 && (match?.playerCount ?? 0) >= (match?.matchSize ?? 0);

  // Didacticiel : ouvert d'office à la première partie (voir Tutorial), puis par le bouton « Comment jouer ? ».
  const [tutorial, setTutorial] = useState(() => !tutorialSeen());
  const closeTutorial = useCallback(() => setTutorial(false), []);

  const timeLeft = match?.timeLeft ?? 0;
  const choose = (classId: ClassId) => {
    audio.play(UI_SOUNDS.classSelect);
    actions?.selectClass(classId);
  };

  return (
    <div className="screen lobby-screen themed-screen">
      <header className="lobby-header">
        <h1>{t("lobby.title")}</h1>
        <div className={`lobby-timer ${timeLeft <= 10 ? "lobby-timer-urgent" : ""}`}>
          <span className="lobby-timer-label">{t("lobby.startsIn")}</span>
          <strong className="lobby-countdown">{timeLeft} s</strong>
        </div>
        <p className="screen-hint">
          {full ? t("lobby.full") : t("lobby.players", { humans, total: teammates.length })}
        </p>
        <div className="lobby-header-actions">
          <button type="button" className="primary-button tutorial-open" onClick={() => setTutorial(true)}>
            {t("tutorial.open")}
          </button>
          <InviteButton team={match?.team} />
        </div>
      </header>
      {tutorial && <Tutorial classId={myClass as ClassId | ""} onClose={closeTutorial} />}
      <div className="lobby-body">
        <ClassCards camp={camp} selected={myClass} onSelect={choose} />
        <aside className="roster">
          <h2>{t("lobby.yourTeam")}</h2>
          <div className="roster-lines">
            {teammates.map((mate) => (
              <div key={mate.id} className={`roster-line ${mate.isSelf ? "roster-self" : ""}`}>
                <span className="roster-name">
                  {mate.name}
                  {mate.isSelf && <span className="roster-tag">{t("lobby.you")}</span>}
                  {mate.leader && <span className="roster-tag roster-leader">{t("lobby.leader")}</span>}
                  {mate.isBot && <span className="roster-tag roster-bot">{t("lobby.bot")}</span>}
                </span>
                {mate.isBot && self?.leader ? (
                  <select
                    className="roster-select"
                    value={mate.classId}
                    onChange={(e) => {
                      audio.play(UI_SOUNDS.click);
                      actions?.setBotClass(mate.id, e.target.value as ClassId);
                    }}
                  >
                    {CLASS_LIST.map((c) => (
                      <option key={c.id} value={c.id}>
                        {className(c.id)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <strong className="roster-class">{className(mate.classId)}</strong>
                )}
              </div>
            ))}
          </div>
          {self?.leader && <p className="screen-hint">{t("lobby.leaderHint")}</p>}
          <p className="screen-hint">{t("lobby.hidden")}</p>
        </aside>
      </div>
      {import.meta.env.DEV && self?.leader && (
        <button className="secondary-button" onClick={() => actions?.forceStart()}>
          {t("lobby.forceStart")}
        </button>
      )}
      <button className="link-button" onClick={leaveGame}>
        {t("lobby.leave")}
      </button>
    </div>
  );
}

// Lien d'invitation vers cette partie, dans son équipe : partagé par le menu du téléphone (WhatsApp…) quand le
// navigateur le permet, sinon copié.
function InviteButton({ team }: { team: number | undefined }) {
  const roomId = useHudStore((s) => s.roomId);
  const [copied, setCopied] = useState(false);
  if (!roomId || (team !== 0 && team !== 1)) return null;
  const invite = async () => {
    audio.play(UI_SOUNDS.click);
    const url = inviteLink({ roomId, team });
    if (IS_TOUCH && navigator.share) {
      // Partage annulé par le joueur : rien à faire.
      await navigator.share({ title: "Twilight Rift", text: t("invite.shareText"), url }).catch(() => undefined);
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt(t("invite.copyPrompt"), url);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <button type="button" className="secondary-button" onClick={() => void invite()}>
      {copied ? t("invite.copied") : t("invite.button")}
    </button>
  );
}

// Les classes en cartes (portrait peint d'après l'illustration d'accueil, dans l'apparence du camp du joueur), avec le
// nom, le rôle, le résumé et les compétences (infobulle au survol, la même qu'en jeu). Un clic sur la carte choisit la
// classe. Portraits : public/cards/<classe>-<camp>.webp (en pied) et <classe>-<camp>-buste.webp (tête et épaules, sur
// téléphone et tablette ; voir ClassPortrait). Remplace les personnages en 3D (2026-11-30) : plus léger, et le jeu charge ses modèles
// pendant le choix au lieu d'attendre l'écran.
function ClassCards({ camp, selected, onSelect }: { camp: number; selected: string; onSelect: (classId: ClassId) => void }) {
  // Rien à afficher en 3D : le jeu peut précharger ses modèles tout de suite (voir lobbyPriority).
  useEffect(() => lobbyReady(), []);
  // A skin was chosen: the portraits follow.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const side = camp === 1 ? 1 : 0;
  return (
    <div className={`lobby-cards lobby-cards-camp-${side}`}>
      {CLASS_LIST.map((c) => (
        <div key={c.id} className={`lobby-card ${selected === c.id ? "lobby-card-selected" : ""}`}>
          <button type="button" className="lobby-card-pick" aria-pressed={selected === c.id} onClick={() => onSelect(c.id)}>
            <ClassPortrait classId={c.id} camp={side} />
            <span className="lobby-card-title">
              <span className="lobby-card-emblem" aria-hidden="true" dangerouslySetInnerHTML={{ __html: classIcon(c.id) }} />
              <span className="class-name">{className(c.id)}</span>
              <span className="class-role">{classRole(c.id)}</span>
            </span>
          </button>
          {!IS_TOUCH && <p className="lobby-class-summary">{classSummary(c.id)}</p>}
          <SkinPicker key={`${c.id}:${side}`} classId={c.id} camp={side} onChoose={redraw} />
          <div className="lobby-abilities">
            {barAbilities(c).map((abilityId, slot) => (
              <LobbyAbility key={abilityId} abilityId={abilityId} slot={slot} chain={chainSteps(c.abilities, abilityId)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// Icône d'une compétence dans le choix de classe, avec sa touche (comme sur la barre de jeu), un liseré doré pour
// l'ultime, et l'infobulle de la barre de jeu au survol (ou au focus clavier). slot : sa place dans la barre (0 = touche 1).
export function LobbyAbility({ abilityId, slot, chain }: { abilityId: string; slot: number; chain: string[] }) {
  const [shown, setShown] = useState(false);
  const ability = getAbility(abilityId);
  if (!ability) return null;
  return (
    <div
      className={`slot lobby-ability ${ability.ultimate ? "lobby-ability-ultimate" : ""}`}
      style={{ color: abilityColor(abilityId) }}
      tabIndex={0}
      aria-label={`${(slot + 1) % 10} · ${abilityName(abilityId)}${ability.ultimate ? ` · ${t("lobby.ultimate")}` : ""}`}
      onMouseEnter={() => setShown(true)}
      onMouseLeave={() => setShown(false)}
      onFocus={() => setShown(true)}
      onBlur={() => setShown(false)}
    >
      <span className="slot-icon" dangerouslySetInnerHTML={{ __html: abilityIcon(abilityId) ?? "" }} />
      <span className="slot-key">{(slot + 1) % 10}</span>
      {ability.ultimate && <span className="lobby-ultimate-star" aria-hidden="true">★</span>}
      {ability.position && <PositionBadge position={ability.position} wrong={false} />}
      {shown && <AbilityTooltip ability={ability} tag={ability.ultimate ? t("lobby.ultimate") : undefined} chain={chain} />}
    </div>
  );
}
