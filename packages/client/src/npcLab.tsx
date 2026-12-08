import { useEffect, useRef, useState } from "react";
// Instances légères (végétation dispersée) : ajoute thinInstanceSetBuffer aux maillages.
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { BOSS_RANGE_DEFAULT, BOSSES, CONTROL_RULES, getAbility, type GameMap } from "@arena/shared";
import type { BossPose } from "./game/bossModel";
import { draftFor } from "./mapLab";
import { MAP_FILE, MapStage } from "./mapStage";

// Onglet NPC de l'éditeur (décidé le 2026-12-07) : les personnages non joueurs, aujourd'hui le Kraken (boss neutre).
// Il est montré à sa place sur la carte, dans l'eau de l'étang telle qu'elle est en jeu (la carte enregistrée, avec le
// brouillon de l'onglet Carte s'il y en a un), et on y joue ses gestes. Sa place se règle dans l'onglet Carte (PNJ),
// ses chiffres dans l'onglet Mode de jeu.

const NPCS = [{ id: "kraken", name: BOSSES.kraken.name }] as const;

const POSES: { pose: BossPose; label: string; note: string }[] = [
  { pose: "intro", label: "Arrivée", note: "Son arrivée en jeu (combat en pause), sans l'encadré ni la caméra : l'eau s'agite et verdit autour de sa place, une colonne d'eau jaillit et il sort de l'eau. En boucle." },
  { pose: "idle", label: "Repos", note: "Il flotte, ses tentacules ondulent, la barre tourne d'un bord sur l'autre." },
  { pose: "shot", label: "Tir", note: "Jet des abysses : ses trois tentacules levées fouettent l'une après l'autre, et chacune lance un projectile de poison vert de sa pointe (un bolt : une seule tentacule). Ici, seuls les coups de fouet : les projectiles se voient en jeu." },
  { pose: "slam", label: "Fracas des abysses", note: "Il se dresse : des ronds se forment au pied de chaque ennemi proche de lui (ici, trois devant lui) pendant le préavis, puis une colonne d'eau jaillit sous chacun." },
  { pose: "hurt", label: "Coup reçu", note: "Il accuse les coups (au plus toutes les 3,5 s en jeu) : il recule, s'enfonce, la tête part en arrière, ses tentacules se crispent, sa peau blanchit. À 75, 50 et 25 % de vie, il perd de l'encre (ici une fois sur trois)." },
  { pose: "death", label: "Mort", note: "Il sombre dans l'étang." },
];

export function NpcLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<MapStage | null>(null);
  const [npc, setNpc] = useState<string>(NPCS[0].id);
  const [pose, setPose] = useState<BossPose>("idle");
  const [message, setMessage] = useState("Chargement de la carte…");

  useEffect(() => {
    const stage = new MapStage(canvasRef.current!);
    stageRef.current = stage;
    // Rien ne s'enregistre ici : le Kraken se déplace dans l'onglet Carte.
    stage.bossEditable = false;
    // Accès depuis la console du navigateur (essais) : window.npcStage.
    (window as unknown as { npcStage?: MapStage }).npcStage = stage;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(MAP_FILE);
        const map = (await response.json()) as GameMap | null;
        if (!map) throw new Error("carte introuvable (packages/shared/src/maps/arene.json)");
        if (cancelled) return;
        await stage.load(map, draftFor(map));
        if (cancelled) return;
        stage.focusBoss();
        setMessage("");
      } catch (error) {
        if (!cancelled) setMessage(`Impossible de charger la carte : ${String(error)}`);
      }
    })();
    return () => {
      cancelled = true;
      const global = window as unknown as { npcStage?: MapStage };
      if (global.npcStage === stage) delete global.npcStage;
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => stageRef.current?.setBossPose(pose), [pose]);

  const range = stageRef.current?.bossSpot.range ?? BOSS_RANGE_DEFAULT;
  const abilities = BOSSES.kraken.abilities.map((id) => getAbility(id)).filter((a) => !!a);
  return (
    <>
      <div className="anim-stage">
        <canvas ref={canvasRef} className="anim-canvas" />
        {message && <div className="lab-loading">{message}</div>}
      </div>
      <div className="fx-side map-side">
        <h4>Personnages non joueurs</h4>
        <div className="map-buttons">
          {NPCS.map((entry) => (
            <button key={entry.id} className={npc === entry.id ? "lab-tab-active" : ""} onClick={() => setNpc(entry.id)}>
              {entry.name}
            </button>
          ))}
        </div>
        <p className="lab-note">
          Montré à sa place sur la carte, dans l'eau de l'étang comme en jeu. Caméra libre : clic maintenu pour regarder, Z/Q/S/D (ou W/A/S/D) pour avancer.
        </p>
        <div className="map-buttons">
          <button onClick={() => stageRef.current?.focusBoss()}>Recentrer la caméra</button>
        </div>

        <h4>Gestes</h4>
        <div className="map-buttons">
          {POSES.map((entry) => (
            <button key={entry.pose} className={pose === entry.pose ? "lab-tab-active" : ""} onClick={() => setPose(entry.pose)}>
              {entry.label}
            </button>
          ))}
        </div>
        <p className="lab-note">{POSES.find((entry) => entry.pose === pose)?.note}</p>

        <h4>Fiche</h4>
        <p className="lab-note">
          {CONTROL_RULES.bossHp} points de vie. Apparaît au bout de {CONTROL_RULES.bossSpawnMinutes} min de combat et ne bouge pas ; portée d'aggro {range} m. Le
          camp qui l'achève gagne {CONTROL_RULES.bossBuffPercent} % de dégâts pendant {Math.round(CONTROL_RULES.bossBuffSeconds / 60)} min.
        </p>
        {abilities.map((ability) => (
          <p key={ability.id} className="lab-note">
            <strong>{ability.name}</strong> : {ability.description}
          </p>
        ))}
        <p className="lab-note">Sa place et sa portée d'aggro : onglet Carte, section PNJ. Ses chiffres : onglet Mode de jeu.</p>
      </div>
    </>
  );
}
