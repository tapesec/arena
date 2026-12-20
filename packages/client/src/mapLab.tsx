import { useEffect, useMemo, useRef, useState } from "react";
// Instances légères (végétation dispersée) : ajoute thinInstanceSetBuffer aux maillages.
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { skyArenaHours } from "./game/skyHour";
import { BOSS_HEIGHT_MAX, BOSS_HEIGHT_MIN, BOSS_RANGE_MAX, BOSS_RANGE_MIN, CONTROL_RULES, MAP_EMITTER_KINDS, type MapMusic, type MapSoundMix, type MapEmitterKind, type MapStart, type MapControl, DEFAULT_CONTROL, NO_WATER, type ScatterRule, type GameMap, type MapCollision, type MapObject } from "@arena/shared";
import { assetUrl } from "./assets";
import { IS_TOUCH } from "./touch";
import { GROUND_PAINT_TEXTURES } from "./game/groundPaintMaterial";
import { type Brush } from "./groundPaint";
import { MAX_SCATTER } from "./scatter";
import { type SculptBrush } from "./terrainSculpt";
import { fingerprint, round, type MapDraft } from "./mapEditing";
import { MAX_DEPTH } from "./riverWater";
import { availableMusic, MUSIC_TRACKS } from "./ambienceAudio";
import { PATH_STYLES, type PathStyle } from "./pathTrace";
import { MapStage, BRUSH_MIN, BRUSH_MAX, PACK_LABELS, DRAFT_KEY, type EditState, COLLISION_LABELS, CATALOG, scatterKey, MAP_FILE, EDITED_MAP, EDITABLE_MAPS, type EditableMap, CLASS_LIST, CATALOG_ITEMS, type MapStats, wrapAngle, START_RADIUS, START_COLORS, CONTROL_COLORS, type MapTool, type GizmoMode, FOG_MIN, FOG_MAX, FOG_DEFAULT, EMITTER_LABELS, DEFAULT_SCULPT, DEFAULT_BRUSH, type CatalogItem } from "./mapStage";

export function readDraft(): MapDraft | null {
  try {
    const text = window.localStorage.getItem(DRAFT_KEY);
    return text ? (JSON.parse(text) as MapDraft) : null;
  } catch {
    return null;
  }
}

// Brouillon du navigateur encore valable pour cette carte (fait pour elle, telle qu'enregistrée), ou null.
export function draftFor(map: GameMap): MapDraft | null {
  const base = fingerprint(map.objects, map.paint.data + map.heights + map.waterLevel + scatterKey(map));
  const draft = readDraft();
  return draft?.base === base ? draft : null;
}

// Brouillon de l'édition en cours (objets, et peinture du sol si elle a changé), ou rien si tout est enregistré.
async function saveDraft(base: string, stage: MapStage, notify: (text: string) => void) {
  if (!stage.doc?.dirty) {
    writeDraft(null);
    return;
  }
  const paint = stage.paintEdited ? ((await stage.paintData()) ?? undefined) : undefined;
  const heights = stage.reliefEdited ? (stage.heightsData() ?? undefined) : undefined;
  if (!writeDraft({ base, objects: stage.doc.list(), paint, heights, waterLevel: stage.draftWaterLevel, scatter: stage.draftScatter, starts: stage.draftStarts, control: stage.draftControl, music: stage.draftMusic, soundMix: stage.draftSoundMix })) notify("Brouillon trop gros pour le navigateur : pensez à enregistrer.");
}

function writeDraft(draft: MapDraft | null): boolean {
  try {
    if (draft) window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else window.localStorage.removeItem(DRAFT_KEY);
    return true;
  } catch {
    // Stockage indisponible ou plein : l'ancien brouillon est retiré (il ne doit pas être repris à la place).
    try {
      window.localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Stockage indisponible.
    }
    return false;
  }
}

// Une saisie de texte ou de nombre a le clavier : les raccourcis de l'éditeur ne s'appliquent pas (les cases à cocher,
// listes et boutons, si).
function typing(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA") return true;
  return target.tagName === "INPUT" && ["text", "number", "search"].includes((target as HTMLInputElement).type);
}

function releaseFocus(target: HTMLElement) {
  const input = target as HTMLInputElement;
  if (target.tagName === "BUTTON" || target.tagName === "SELECT" || (target.tagName === "INPUT" && input.type === "checkbox")) target.blur();
}

const GRID_STEPS = [0, 0.25, 0.5, 1, 2];
const ANGLE_STEPS = [0, 5, 15, 45, 90];
const EMPTY_EDIT: EditState = { selection: [], dirty: false, canUndo: false, canRedo: false, placing: null, clipboard: 0, waterLevel: NO_WATER, scatter: [], starts: [], control: DEFAULT_CONTROL, music: {}, soundMix: {}, pathPoints: 0, moving: null };

export function MapEditor() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<MapStage | null>(null);
  const baseRef = useRef<string | null>(null);
  const [message, setMessage] = useState("Chargement de la carte…");
  const [notice, setNotice] = useState("");
  const [stats, setStats] = useState<MapStats | null>(null);
  const [fogRadius, setFogRadius] = useState(FOG_DEFAULT);
  const [fogEnabled, setFogEnabled] = useState(true);
  const [mapName, setMapName] = useState("");
  const [haze, setHaze] = useState(false);
  const [shadows, setShadows] = useState(true);
  const [bankLight, setBankLight] = useState(true);
  const [ambience, setAmbience] = useState(true);
  const [rim, setRim] = useState(true);
  // Sky arena (3v3): no surroundings, zones or objectives to edit.
  const [skyArena, setSkyArena] = useState(false);
  const [trapdoor, setTrapdoor] = useState(false);
  // Score shown by a sky arena (see game/skyHour.ts): level, Dawn ahead or Dusk ahead.
  const [skyLead, setSkyLead] = useState(0);
  const [gates, setGates] = useState(false);
  const [edit, setEdit] = useState<EditState>(EMPTY_EDIT);
  const [mode, setMode] = useState<GizmoMode>("position");
  const [tool, setTool] = useState<MapTool>("decor");
  const [eraseRadius, setEraseRadius] = useState(1.5);
  const [eraseAll, setEraseAll] = useState(false);
  const [placeScale, setPlaceScale] = useState(1);
  const [brush, setBrush] = useState<Brush>(DEFAULT_BRUSH);
  const [erasing, setErasing] = useState(false);
  const [sculpt, setSculpt] = useState<SculptBrush>(DEFAULT_SCULPT);
  const [flattenHeight, setFlattenHeight] = useState<number | null>(null);
  const [gridStep, setGridStep] = useState(0);
  const [angleStep, setAngleStep] = useState(0);
  const [stickToGround, setStickToGround] = useState(true);
  const [collisions, setCollisions] = useState(false);
  const [saving, setSaving] = useState(false);
  // Mode jeu : classe et camp du personnage, partie en cours, chargement du personnage.
  const [playClass, setPlayClass] = useState<string>(CLASS_LIST[0].id);
  const [playCamp, setPlayCamp] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playLoading, setPlayLoading] = useState(false);

  useEffect(() => {
    const stage = new MapStage(canvasRef.current!);
    stageRef.current = stage;
    // Accès depuis la console du navigateur (essais) : window.mapStage.
    (window as unknown as { mapStage?: MapStage }).mapStage = stage;
    let draftTimer = 0;
    stage.onEdit = () => {
      const state = stage.editState();
      setEdit(state);
      // Brouillon gardé dans le navigateur tant que la carte n'est pas enregistrée.
      window.clearTimeout(draftTimer);
      draftTimer = window.setTimeout(() => {
        const base = baseRef.current;
        if (!base || !stage.doc) return;
        void saveDraft(base, stage, setNotice);
      }, 400);
    };
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(MAP_FILE);
        const map = (await response.json()) as GameMap | null;
        if (!map) throw new Error(`carte introuvable (packages/shared/src/maps/${EDITED_MAP}.json)`);
        if (cancelled) return;
        setMapName(map.name);
        setSkyArena(!!map.skyArena);
        const base = fingerprint(map.objects, map.paint.data + map.heights + map.waterLevel + scatterKey(map));
        baseRef.current = base;
        const draft = readDraft();
        // Brouillon d'avant le réglage de l'eau : son empreinte ne comptait pas le niveau de l'eau.
        const legacy = fingerprint(map.objects, map.paint.data + map.heights);
        const usable = draft && (draft.base === base || (draft.waterLevel === undefined && draft.base === legacy)) ? draft : null;
        if (draft && !usable) {
          writeDraft(null);
          setNotice("Un brouillon d'une version précédente de la carte a été écarté (la carte enregistrée a changé).");
        }
        await stage.load(map, usable);
        if (cancelled) return;
        setMessage("");
        if (usable) setNotice("Modifications non enregistrées reprises (brouillon du navigateur).");
      } catch (error) {
        if (!cancelled) setMessage(`Impossible de charger la carte : ${String(error)}`);
      }
    })();
    const timer = window.setInterval(() => setStats(stage.stats()), 500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearTimeout(draftTimer);
      // Dernier état gardé en brouillon (changement d'onglet).
      if (baseRef.current && stage.doc) void saveDraft(baseRef.current, stage, setNotice);
      const global = window as unknown as { mapStage?: MapStage };
      if (global.mapStage === stage) delete global.mapStage;
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (stageRef.current) stageRef.current.fogRadius = fogRadius;
  }, [fogRadius]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.fogEnabled = fogEnabled;
  }, [fogEnabled]);
  useEffect(() => stageRef.current?.setHaze(haze), [haze]);
  useEffect(() => stageRef.current?.setShadows(shadows), [shadows]);
  useEffect(() => stageRef.current?.setBankLighting(bankLight), [bankLight]);
  useEffect(() => stageRef.current?.setTrapdoor(trapdoor), [trapdoor]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.skyHours = skyArenaHours(skyLead > 0 ? { wins0: 1 } : skyLead < 0 ? { wins1: 1 } : {});
  }, [skyLead]);
  useEffect(() => stageRef.current?.setGates(gates), [gates]);
  useEffect(() => stageRef.current?.setAmbience(ambience), [ambience]);
  useEffect(() => stageRef.current?.setRim(rim), [rim]);
  useEffect(() => stageRef.current?.setGizmoMode(mode), [mode]);
  useEffect(() => stageRef.current?.setSnaps(gridStep, angleStep), [gridStep, angleStep]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.stickToGround = stickToGround;
  }, [stickToGround]);
  useEffect(() => stageRef.current?.setShowCollisions(collisions), [collisions]);
  useEffect(() => stageRef.current?.setTool(tool), [tool]);
  useEffect(() => {
    if (!stageRef.current) return;
    stageRef.current.eraseRadius = eraseRadius;
    stageRef.current.eraseAll = eraseAll;
  }, [eraseRadius, eraseAll]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.placeScale = placeScale;
  }, [placeScale]);
  useEffect(() => {
    if (!stageRef.current) return;
    stageRef.current.brush = { ...brush };
    stageRef.current.erasing = erasing;
  }, [brush, erasing]);
  useEffect(() => {
    if (!stageRef.current) return;
    stageRef.current.sculptBrush = { ...sculpt };
    stageRef.current.flattenHeight = flattenHeight;
  }, [sculpt, flattenHeight]);

  const save = async () => {
    const stage = stageRef.current;
    if (!stage || saving) return;
    // État envoyé : un geste fait pendant l'envoi reste à enregistrer.
    const revision = stage.doc?.revision;
    setSaving(true);
    try {
      const map = await stage.mapToSave();
      if (!map) throw new Error("carte non chargée");
      const response = await fetch(MAP_FILE, { method: "POST", body: JSON.stringify(map) });
      if (!response.ok) throw new Error(await response.text());
      stage.doc?.markSaved(revision);
      baseRef.current = fingerprint(map.objects, map.paint.data + map.heights + map.waterLevel + scatterKey(map));
      void saveDraft(baseRef.current, stage, setNotice);
      setNotice("Carte enregistrée.");
      stage.onEdit();
    } catch (error) {
      setNotice(`Enregistrement impossible : ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };
  const startPlay = () => {
    const stage = stageRef.current;
    if (!stage) return;
    const started = stage.startPlay(playClass, playCamp, stopPlay, (ok) => {
      setPlayLoading(false);
      if (!ok) setNotice("Personnage introuvable : la caméra du jeu suit un point invisible.");
    });
    setPlaying(started);
    setPlayLoading(started);
  };
  const stopPlay = () => {
    stageRef.current?.stopPlay();
    setPlaying(false);
    setPlayLoading(false);
  };

  const saveRef = useRef(save);
  saveRef.current = save;

  // Raccourcis clavier de l'éditeur (pas pendant une saisie).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const stage = stageRef.current;
      if (!stage || typing(event) || stage.busy) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      // Mode jeu : le clavier est au personnage (Échap revient à l'édition, voir MapPlayer) ; seul Ctrl + S enregistre
      // encore (sans ouvrir l'enregistrement de la page du navigateur).
      if (stage.playing) {
        if (command && key === "s") {
          event.preventDefault();
          void saveRef.current();
        }
        return;
      }
      if (command && key === "z") {
        event.preventDefault();
        if (event.shiftKey) stage.redo();
        else stage.undo();
      } else if (command && key === "y") {
        event.preventDefault();
        stage.redo();
      } else if (command && stage.tool !== "decor" && ["c", "v", "d", "g"].includes(key)) {
        // Modes Sol et Relief : pas de copier-coller ni de groupes de décors.
        event.preventDefault();
      } else if (command && key === "c") {
        stage.copy();
      } else if (command && key === "v") {
        event.preventDefault();
        stage.paste();
      } else if (command && key === "d") {
        event.preventDefault();
        stage.duplicate();
      } else if (command && key === "s") {
        event.preventDefault();
        void saveRef.current();
      } else if (command && key === "g") {
        event.preventDefault();
        if (event.shiftKey) stage.unlink();
        else stage.link();
      } else if (command) {
        return;
      } else if (stage.tool === "path" && ["Delete", "Backspace", "Escape", "Enter"].includes(event.key)) {
        // Mode Chemin : retirer le dernier point, effacer le tracé, tracer.
        event.preventDefault();
        if (event.key === "Escape") stage.clearPath();
        else if (event.key === "Enter") stage.applyPath();
        else stage.removeLastPathPoint();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        stage.deleteSelection();
      } else if (event.key === "Escape") {
        if (stage.editState().placing) stage.stopPlacing();
        else if (stage.editState().moving) stage.moveLight(false);
        else stage.select([]);
      } else if (stage.tool !== "decor" && stage.tool !== "path" && (event.key === "[" || event.key === "]")) {
        // Taille du pinceau : [ plus petit, ] plus grand.
        const factor = event.key === "]" ? 1.25 : 0.8;
        const resize = <T extends { radius: number }>(b: T): T => ({ ...b, radius: Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, round(b.radius * factor))) });
        if (stage.tool === "paint") setBrush(resize);
        else if (stage.tool === "relief") setSculpt(resize);
        else setEraseRadius((r) => Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, round(r * factor))));
      } else if (stage.tool !== "decor") {
        return;
      } else if (key === "r") {
        if (stage.editState().placing) stage.turnGhost(event.shiftKey ? -1 : 1);
        else setMode("rotation");
      } else if (key === "g") {
        setMode("position");
      } else if (key === "t") {
        setMode("scale");
      } else if (stage.editState().selection.length && ["+", "=", "-"].includes(event.key)) {
        // + (ou =, sa touche sans Maj) et - : sélection agrandie ou réduite de 10 %.
        stage.scaleSelection(event.key === "-" ? 1 / 1.1 : 1.1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Avertit avant de quitter la page avec des modifications non enregistrées (le brouillon les garde aussi).
  useEffect(() => {
    if (!edit.dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [edit.dirty]);

  const stage = stageRef.current;
  return (
    <>
      <div className="anim-stage">
        <canvas ref={canvasRef} className="anim-canvas" />
        {message && <div className="lab-loading">{message}</div>}
      </div>
      <div
        className="fx-side map-side"
        // Un bouton, une case ou une liste du panneau rend le clavier à la scène après usage (Espace ne le relance pas,
        // les raccourcis de l'éditeur marchent tout de suite).
        onClick={(e) => releaseFocus(e.target as HTMLElement)}
        onChange={(e) => releaseFocus(e.target as HTMLElement)}
      >
        <div className="map-head">
          <strong>{mapName || "Carte"}</strong>
          {/* The other maps of the game. */}
          {(Object.keys(EDITABLE_MAPS) as EditableMap[])
            .filter((key) => key !== EDITED_MAP)
            .map((key) => (
              <a key={key} href={key === "arene" ? "?" : `?carte=${key}`}>
                {EDITABLE_MAPS[key]}
              </a>
            ))}
          <button className={edit.dirty ? "lab-save" : ""} disabled={!edit.dirty || saving} onClick={() => void save()} title="Ctrl + S">
            {saving ? "Enregistrement…" : edit.dirty ? "Enregistrer" : "Tout est enregistré"}
          </button>
        </div>
        {notice && <p className="lab-note">{notice}</p>}
        <p className="lab-note">
          {IS_TOUCH
            ? "Caméra : deux doigts pour la déplacer, pincer pour avancer ou reculer, tourner les doigts pour pivoter ; en mode Décors, un doigt pour regarder autour."
            : "Caméra libre : clic maintenu pour regarder, Z/Q/S/D (ou W/A/S/D) pour avancer, E ou Espace pour monter, C pour descendre, Maj pour aller plus vite."}
        </p>

        <h4>Mode jeu</h4>
        <label className="appearance-row">
          Personnage
          <select value={playClass} disabled={playing} onChange={(e) => setPlayClass(e.target.value)}>
            {CLASS_LIST.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={playCamp} disabled={playing} onChange={(e) => setPlayCamp(Number(e.target.value))}>
            <option value={0}>camp 1</option>
            <option value={1}>camp 2</option>
          </select>
        </label>
        <div className="map-buttons">
          <button className={playing ? "lab-tab-active" : ""} disabled={!stage || !!message || (IS_TOUCH && !playing)} onClick={() => (playing ? stopPlay() : startPlay())} title="Échap pour revenir à l'édition">
            {playing ? "Revenir à l'édition" : "Jouer"}
          </button>
        </div>
        {IS_TOUCH && <p className="lab-note">Le mode jeu se commande au clavier : il n'est pas disponible au doigt.</p>}
        {stage && <SoundMixPanel stage={stage} mix={edit.soundMix} playing={playing} skyArena={skyArena} />}
        {stage && !skyArena && <ZoneTrialPanel stage={stage} />}
        {playing && (
          <p className="lab-note">
            {playLoading ? "Chargement du personnage… " : ""}
            Z/Q/S/D (ou W/A/S/D) pour courir, clic droit maintenu pour tourner la caméra, molette pour zoomer, V pour la replacer, Échap pour revenir à l'édition. Les décors qui bloquent le passage arrêtent le personnage ; il monte sur ceux marqués praticables.
          </p>
        )}

        {!playing && (
        <div className="map-buttons">
          <button className={tool === "decor" ? "lab-tab-active" : ""} onClick={() => setTool("decor")}>
            Décors
          </button>
          <button className={tool === "paint" ? "lab-tab-active" : ""} onClick={() => setTool("paint")}>
            Sol
          </button>
          <button className={tool === "relief" ? "lab-tab-active" : ""} onClick={() => setTool("relief")}>
            Relief
          </button>
          <button className={tool === "path" ? "lab-tab-active" : ""} onClick={() => setTool("path")}>
            Chemin
          </button>
          <button className={tool === "erase" ? "lab-tab-active" : ""} onClick={() => setTool("erase")} title="Retirer au pinceau des touffes de l'habillage des berges">
            Gomme
          </button>
          <button disabled={!edit.canUndo} onClick={() => stage?.undo()} title="Ctrl + Z">
            Annuler
          </button>
          <button disabled={!edit.canRedo} onClick={() => stage?.redo()} title="Ctrl + Maj + Z">
            Rétablir
          </button>
        </div>
        )}
        {!playing && tool === "path" && stage && <PathPanel stage={stage} points={edit.pathPoints} />}
        {!playing && tool === "erase" && (
          <>
            <h4>Gomme à décors</h4>
            <label className="appearance-row">
              Taille
              <input type="range" min={BRUSH_MIN} max={BRUSH_MAX} step={0.25} value={eraseRadius} onChange={(e) => setEraseRadius(Number(e.target.value))} />
              <span>{(eraseRadius * 2).toLocaleString("fr-FR")} m</span>
            </label>
            <label className="appearance-row">
              <input type="checkbox" checked={eraseAll} onChange={(e) => setEraseAll(e.target.checked)} />
              Tous les décors (sinon : l'habillage des berges seulement)
            </label>
            <p className="lab-note">
              Clic gauche maintenu : retire les décors sous le pinceau (un geste, annulable). [ et ] : pinceau plus petit ou plus grand. Le pont et les décors
              praticables ne s'effacent pas.
            </p>
          </>
        )}
        {!playing && tool === "paint" && <PaintPanel layers={stage?.paintLayers() ?? []} brush={brush} setBrush={setBrush} erasing={erasing} setErasing={setErasing} />}
        {!playing && tool === "paint" && stage && <ScatterPanel stage={stage} rules={edit.scatter} layers={stage.paintLayers()} count={stats?.scattered ?? 0} />}
        {!playing && tool === "relief" && (
          <ReliefPanel
            brush={sculpt}
            setBrush={setSculpt}
            flattenHeight={flattenHeight}
            setFlattenHeight={setFlattenHeight}
            focusHeight={stats?.focus?.height ?? 0}
            waterLevel={edit.waterLevel}
            setWaterLevel={(level) => stage?.setWaterLevel(level)}
            digRiver={() => stage?.digRiver() ?? 0}
            paintRiverBanks={(width) => stage?.paintRiverBanks(width) ?? false}
            dressRiverBanks={() => stage?.dressRiverBanks() ?? 0}
          />
        )}
        {!playing && tool === "decor" && (
        <>
        <h4>Édition</h4>
        <div className="map-buttons">
          <button className={mode === "position" ? "lab-tab-active" : ""} onClick={() => setMode("position")} title="G">
            Déplacer
          </button>
          <button className={mode === "rotation" ? "lab-tab-active" : ""} onClick={() => setMode("rotation")} title="R">
            Tourner
          </button>
          <button className={mode === "scale" ? "lab-tab-active" : ""} onClick={() => setMode("scale")} title="T (ou + et - sur la sélection)">
            Agrandir
          </button>
        </div>
        <label className="appearance-row">
          Pas de grille
          <select value={gridStep} onChange={(e) => setGridStep(Number(e.target.value))}>
            {GRID_STEPS.map((step) => (
              <option key={step} value={step}>
                {step ? `${step.toLocaleString("fr-FR")} m` : "libre"}
              </option>
            ))}
          </select>
        </label>
        <label className="appearance-row">
          Pas d'angle
          <select value={angleStep} onChange={(e) => setAngleStep(Number(e.target.value))}>
            {ANGLE_STEPS.map((step) => (
              <option key={step} value={step}>
                {step ? `${step}°` : "libre"}
              </option>
            ))}
          </select>
        </label>
        <label className="appearance-row">
          <input type="checkbox" checked={stickToGround} onChange={(e) => setStickToGround(e.target.checked)} />
          Suivre le relief en déplaçant
        </label>
        <label className="appearance-row">
          <input type="checkbox" checked={collisions} onChange={(e) => setCollisions(e.target.checked)} />
          Afficher les collisions
        </label>
        {IS_TOUCH && <TouchEditButtons stage={stage} edit={edit} />}
        {collisions && (
          <p className="lab-note">
            <span style={{ color: "#ff4033" }}>■</span> passage et vue · <span style={{ color: "#ffa61a" }}>■</span> passage · <span style={{ color: "#4d99ff" }}>■</span> vue
          </p>
        )}
        {IS_TOUCH ? (
          <p className="lab-note">Toucher : choisir un décor (et son groupe). Agrandir : tirer le cube central. Deux touchers sur un décor allumé : déplacer sa lumière.</p>
        ) : (
        <p className="lab-note">
          Clic : choisir un décor (et son groupe ; Alt + clic : la pièce seule). Maj + clic : en ajouter ou en retirer. Suppr : effacer. Ctrl + D : dupliquer.
          Agrandir (T) : tirer le cube central ; + et - : 10 % de plus ou de moins.
          Ctrl + C / Ctrl + V : copier, coller sous la souris. Ctrl + G : lier en groupe (Ctrl + Maj + G : délier). Échap : rien choisir.
        </p>
        )}

        {stage && <StartsPanel stage={stage} starts={edit.starts} />}
        {stage && !skyArena && <NpcPanel stage={stage} control={edit.control} />}
        {stage && !skyArena && <ControlPanel stage={stage} control={edit.control} />}
        {stage && <MusicPanel stage={stage} music={edit.music} />}
        <SelectionPanel stage={stage} edit={edit} />
        <DecorMenu stage={stage} placing={edit.placing} placeScale={placeScale} setPlaceScale={setPlaceScale} />
        </>
        )}

        <h4>{skyArena ? "Affichage" : "Brouillard de guerre"}</h4>
        {/* A sky arena has no fog of war, and nothing far enough for the haze of the horizon. */}
        {!skyArena && (<>
        <label className="appearance-row">
          <input type="checkbox" checked={fogEnabled} onChange={(e) => setFogEnabled(e.target.checked)} />
          Afficher
        </label>
        <label className="appearance-row">
          Rayon
          <input type="range" min={FOG_MIN} max={FOG_MAX} step={1} value={fogRadius} onChange={(e) => setFogRadius(Number(e.target.value))} />
          <span>{fogRadius} m</span>
        </label>
        <p className="lab-note">Autour du point du sol au centre de l'écran (35 m dans le jeu aujourd'hui).</p>
        <label className="appearance-row">
          <input type="checkbox" checked={haze} onChange={(e) => setHaze(e.target.checked)} />
          Brume de l'horizon (comme en jeu, à partir de 90 m)
        </label>
        </>)}
        {skyArena && <label className="appearance-row" title="Lumière de l'arène selon le score : à égalité, coucher du soleil partout ; le camp qui mène prend sa moitié du ciel (le jour pour l'Aube, la nuit pour le Crépuscule), l'autre moitié reste au coucher du soleil">
          Score
          <select value={skyLead} onChange={(e) => setSkyLead(Number(e.target.value))}>
            <option value={0}>égalité (coucher du soleil)</option>
            <option value={1}>l'Aube mène (jour de son côté)</option>
            <option value={-1}>le Crépuscule mène (nuit de son côté)</option>
          </select>
        </label>}
        {skyArena && <label className="appearance-row" title="Les deux vantaux de la trappe du centre coulissent sous le sable et découvrent l'escalier">
          <input type="checkbox" checked={trapdoor} onChange={(e) => setTrapdoor(e.target.checked)} />
          Trappe ouverte
        </label>}
        {skyArena && <label className="appearance-row" title="Les grilles des deux enclos de départ sont hissées par leurs chaînes, et redescendent quand la case est décochée">
          <input type="checkbox" checked={gates} onChange={(e) => setGates(e.target.checked)} />
          Grilles des enclos levées
        </label>}
        {skyArena && <button type="button" title="Referme la trappe et la recouvre de sable, comme avant sa première ouverture" onClick={() => { setTrapdoor(false); stageRef.current?.sandTrapdoor(); }}>Remettre le sable sur la trappe</button>}
        {skyArena && <button type="button" title="Les spectateurs réagissent comme quand un combattant tombe (et la foule rugit, en mode jeu)" onClick={() => stageRef.current?.crowdCheer()}>Faire réagir les spectateurs (kill)</button>}
        {!skyArena && <label className="appearance-row" title="Soleil du matin sur la rive de l'Aube, clair de lune sur celle du Crépuscule, selon la rive du point regardé">
          <input type="checkbox" checked={bankLight} onChange={(e) => setBankLight(e.target.checked)} />
          Lumière des rives (jour à l'Aube, nuit au Crépuscule)
        </label>}
        <label className="appearance-row" title="Pollen, papillons et reflets sur l'eau à l'Aube ; lucioles et brume basse au Crépuscule">
          <input type="checkbox" checked={ambience} onChange={(e) => setAmbience(e.target.checked)} />
          Ambiance des rives (particules)
        </label>
        {!skyArena && <label className="appearance-row" title="Au-delà du bord : sol qui remonte en collines et forêt selon la rive (hors-jeu, calculés, pas enregistrés dans la carte)">
          <input type="checkbox" checked={rim} onChange={(e) => setRim(e.target.checked)} />
          Couronne hors-jeu (collines et forêt autour de la carte)
        </label>}
        <label className="appearance-row">
          <input type="checkbox" checked={shadows} onChange={(e) => setShadows(e.target.checked)} />
          Ombres (comme en jeu, sur 86 m autour du point regardé)
        </label>
        <h4>Charge</h4>
        {stats && (
          <dl className="map-stats">
            <dt>Images/s</dt>
            <dd>{stats.fps.toFixed(0)}</dd>
            <dt>Appels de dessin</dt>
            <dd>{stats.drawCalls}</dd>
            <dt>Maillages affichés</dt>
            <dd>{stats.activeMeshes}</dd>
            <dt>Touffes dispersées</dt>
            <dd>{stats.scattered}</dd>
            <dt>Objets de la carte</dt>
            <dd>{stats.objects}</dd>
            <dt>Point regardé</dt>
            <dd>{stats.focus ? `${stats.focus.x.toFixed(0)}, ${stats.focus.z.toFixed(0)} · ${stats.focus.height.toFixed(1)} m` : "—"}</dd>
          </dl>
        )}
      </div>
    </>
  );
}

const SCULPT_MODES: { mode: SculptBrush["mode"]; label: string; title: string }[] = [
  { mode: "raise", label: "Monter", title: "Élève le sol tant que le clic est maintenu (Maj : creuser)" },
  { mode: "lower", label: "Creuser", title: "Abaisse le sol tant que le clic est maintenu (Maj : monter)" },
  { mode: "flatten", label: "Aplanir", title: "Ramène le sol à une hauteur : celle du point cliqué, ou une hauteur fixe" },
  { mode: "smooth", label: "Adoucir", title: "Lisse les bosses et les marches" },
];

// Mode « Relief » : outil (monter, creuser, aplanir, adoucir), taille, dureté, force, hauteur pour aplanir.
function ReliefPanel({
  brush,
  setBrush,
  flattenHeight,
  setFlattenHeight,
  focusHeight,
  waterLevel,
  setWaterLevel,
  digRiver,
  paintRiverBanks,
  dressRiverBanks,
}: {
  brush: SculptBrush;
  setBrush: (update: (brush: SculptBrush) => SculptBrush) => void;
  flattenHeight: number | null;
  setFlattenHeight: (height: number | null) => void;
  focusHeight: number;
  waterLevel: number;
  setWaterLevel: (level: number) => void;
  digRiver: () => number;
  paintRiverBanks: (width: number) => boolean;
  dressRiverBanks: () => number;
}) {
  const [bankWidth, setBankWidth] = useState(1.5);
  const [banksDone, setBanksDone] = useState<string | null>(null);
  const water = waterLevel > NO_WATER;
  const [dug, setDug] = useState<number | null>(null);
  const change = (patch: Partial<SculptBrush>) => setBrush((b) => ({ ...b, ...patch }));
  return (
    <>
      <h4>Relief</h4>
      <div className="map-buttons">
        {SCULPT_MODES.map(({ mode, label, title }) => (
          <button key={mode} className={brush.mode === mode ? "lab-tab-active" : ""} onClick={() => change({ mode })} title={title}>
            {label}
          </button>
        ))}
      </div>
      <label className="appearance-row">
        Taille
        <input type="range" min={BRUSH_MIN} max={BRUSH_MAX} step={0.25} value={brush.radius} onChange={(e) => change({ radius: Number(e.target.value) })} />
        <span>{(brush.radius * 2).toLocaleString("fr-FR")} m</span>
      </label>
      <label className="appearance-row">
        Dureté
        <input type="range" min={0} max={1} step={0.05} value={brush.hardness} onChange={(e) => change({ hardness: Number(e.target.value) })} />
        <span>{Math.round(brush.hardness * 100)} %</span>
      </label>
      <label className="appearance-row">
        Force
        <input type="range" min={0.05} max={1} step={0.05} value={brush.strength} onChange={(e) => change({ strength: Number(e.target.value) })} />
        <span>{Math.round(brush.strength * 100)} %</span>
      </label>
      {brush.mode === "flatten" && (
        <>
          <label className="appearance-row">
            <input type="checkbox" checked={flattenHeight !== null} onChange={(e) => setFlattenHeight(e.target.checked ? round(focusHeight) : null)} />
            Hauteur fixe (prise au centre de l'écran ; sinon : celle du point cliqué)
          </label>
          {flattenHeight !== null && <NumberField label="Hauteur (m)" value={flattenHeight} step={0.25} onChange={setFlattenHeight} />}
        </>
      )}
      <p className="lab-note">
        Clic gauche maintenu : modeler (Maj + clic : creuser au lieu de monter, et l'inverse). Clic droit maintenu : regarder. [ et ] : pinceau plus petit ou plus
        grand. Les décors posés sur la zone suivent le sol. Un point de relief par mètre : pour des marches ou un mur, posez des décors.
      </p>
      <h4>Rivière</h4>
      <p className="lab-note">
        L'eau peinte (outil Sol, couche d'eau) a une vraie surface, posée à la hauteur des berges. Creuser le lit abaisse le sol sous l'eau : 12 cm au bord
        (chevilles), {MAX_DEPTH * 100} cm à partir de 3,5 m du bord (genoux). Sans effet sur ce qui est déjà assez creux ; à refaire après avoir peint de
        l'eau. Annulable. Les décors posés au fond suivent le sol ; le pont et les décors praticables restent.
      </p>
      <div className="map-buttons">
        <button onClick={() => setDug(digRiver())}>Creuser le lit de la rivière</button>
        {dug !== null && <span className="lab-note">{dug ? `${dug} points abaissés` : "Rien à creuser"}</span>}
      </div>
      <h4>Berges</h4>
      <p className="lab-note">
        Une berge par rive : sable clair, roseaux, nénuphars et galets à l'Aube ; terre sombre, roseaux fanés, souches, bois flotté, ossements et champignons
        lumineux au Crépuscule. Les chemins et le pont sont épargnés. Les décors n'ont pas de collision et forment un groupe par rive (à retoucher ou à effacer
        d'un clic). Chaque bouton s'annule ; le relancer tire un autre hasard.
      </p>
      <label className="appearance-row">
        Largeur
        <input type="range" min={0.5} max={3} step={0.25} value={bankWidth} onChange={(e) => setBankWidth(Number(e.target.value))} />
        <span>{bankWidth.toLocaleString("fr-FR")} m</span>
      </label>
      <div className="map-buttons">
        <button onClick={() => setBanksDone(paintRiverBanks(bankWidth) ? "Berges peintes" : "Pas d'eau peinte")}>Peindre les berges</button>
        <button
          onClick={() => {
            const n = dressRiverBanks();
            setBanksDone(n ? `${n} décors posés` : "Aucun décor posé");
          }}
        >
          Habiller les berges
        </button>
        {banksDone && <span className="lab-note">{banksDone}</span>}
      </div>
      <h4>Plan d'eau</h4>
      <label className="appearance-row">
        <input type="checkbox" checked={water} onChange={(e) => setWaterLevel(e.target.checked ? Math.max(NO_WATER + 0.5, round(focusHeight - 0.5)) : NO_WATER)} />
        Plan d'eau (remplit tout ce qui est plus bas)
      </label>
      {water && <NumberField label="Niveau de l'eau (m)" value={waterLevel} step={0.1} onChange={setWaterLevel} />}
      <p className="lab-note">
        Coché, l'eau se pose 50 cm sous le sol au centre de l'écran : creusez sous ce niveau pour faire une rivière ou un étang, peignez le fond en sable. L'eau
        n'est qu'un aspect pour l'instant (elle ne ralentit pas).
      </p>
    </>
  );
}

// Petite végétation proposée pour la dispersion : herbes, plantes basses et cailloux des kits.
const SCATTER_ASSETS = CATALOG.items.filter((item) => item.max[1] - item.min[1] < 0.8 && (item.category === "herbes et fleurs" || /^(Plant|Stone|Grass)_/.test(item.name)));
const DEFAULT_SCATTER: ScatterRule = {
  assets: SCATTER_ASSETS.filter((item) => item.pack === "lp-env" && /^Grass_/.test(item.name)).map((item) => item.id),
  density: 0.5,
  seed: 1,
  minScale: 0.8,
  maxScale: 1.4,
  layers: [0, 1],
};

// Végétation dispersée au hasard sur toute la carte (une règle) : pièces, densité, tailles, couches du sol où elle pousse.
function ScatterPanel({ stage, rules, layers, count }: { stage: MapStage; rules: ScatterRule[]; layers: string[]; count: number }) {
  // Règle affichée (plusieurs règles : une par rive, par exemple).
  const [index, setIndex] = useState(0);
  const current = Math.min(index, Math.max(0, rules.length - 1));
  const rule = rules[current] ?? null;
  const withRule = (next: ScatterRule) => rules.map((r, i) => (i === current ? next : r));
  // Réglage en cours (curseur), appliqué un instant après le dernier mouvement : une seule annulation par réglage.
  const [draft, setDraft] = useState<ScatterRule | null>(rule);
  useEffect(() => setDraft(rule), [rule]);
  useEffect(() => {
    if (!draft || !rule || JSON.stringify(draft) === JSON.stringify(rule)) return;
    const timer = window.setTimeout(() => stage.setScatter(withRule(draft)), 350);
    return () => window.clearTimeout(timer);
  });
  // Réglage en attente quand le panneau disparaît (changement de mode) : appliqué tout de suite.
  const pending = useRef<ScatterRule[] | null>(null);
  pending.current = draft && rule && JSON.stringify(draft) !== JSON.stringify(rule) ? withRule(draft) : null;
  useEffect(
    () => () => {
      if (pending.current) stage.setScatter(pending.current);
    },
    [stage],
  );
  // Au-delà, le plafond de touffes (MAX_SCATTER) est atteint : la densité ne changerait plus rien.
  const maxDensity = Math.floor((Math.min(4, MAX_SCATTER / (stage.mapSize * stage.mapSize)) / 0.05)) * 0.05;
  const change = (patch: Partial<ScatterRule>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  return (
    <>
      <h4>Végétation dispersée</h4>
      <p className="lab-note">{rules.length ? `${count} touffes, ${rules.length} règle${rules.length > 1 ? "s" : ""}.` : "Aucune végétation dispersée."}</p>
      <div className="map-buttons">
        {rules.map((_, i) => (
          <button
            key={i}
            className={i === current ? "lab-tab-active" : ""}
            onClick={() => {
              // Réglage de la règle affichée encore en attente : appliqué avant de changer de règle.
              if (pending.current) stage.setScatter(pending.current);
              setIndex(i);
            }}
          >
            Règle {i + 1}
          </button>
        ))}
        <button
          onClick={() => {
            stage.setScatter([...(pending.current ?? rules), { ...DEFAULT_SCATTER, seed: Math.floor(Math.random() * 1e9) }]);
            setIndex(rules.length);
          }}
        >
          Ajouter une règle
        </button>
        {rule && (
          <button
            onClick={() => {
              stage.setScatter(rules.filter((_, i) => i !== current));
              setIndex(Math.max(0, current - 1));
            }}
          >
            Retirer cette règle
          </button>
        )}
      </div>
      {draft && (
        <>
          <label className="appearance-row">
            Densité
            <input type="range" min={0.05} max={maxDensity} step={0.05} value={Math.min(draft.density, maxDensity)} onChange={(e) => change({ density: Number(e.target.value) })} />
            <span>{draft.density.toLocaleString("fr-FR")} / m²</span>
          </label>
          <div className="map-fields">
            <NumberField label="Taille min" value={draft.minScale} step={0.1} min={0.05} onChange={(minScale) => change({ minScale: round(minScale), maxScale: Math.max(draft.maxScale, round(minScale)) })} />
            <NumberField label="Taille max" value={draft.maxScale} step={0.1} min={0.05} onChange={(maxScale) => change({ maxScale: round(maxScale), minScale: Math.min(draft.minScale, round(maxScale)) })} />
          </div>
          <label className="appearance-row" title="Près d'un sol où rien ne pousse (pavés, chemin, terre…), la végétation se raréfie : rien au bord, toute la densité à cette distance">
            Lisière
            <input type="range" min={0} max={15} step={0.5} value={draft.fade ?? 0} onChange={(e) => change({ fade: Number(e.target.value) || undefined })} />
            <span>{draft.fade ? `${draft.fade.toLocaleString("fr-FR")} m` : "aucune"}</span>
          </label>
          <label className="appearance-row" title="Couleur multipliée à celles des pièces (herbes sèches, ternes…)">
            <input type="checkbox" checked={!!draft.tint} onChange={(e) => change({ tint: e.target.checked ? "#b8a878" : undefined })} />
            Teinte
            {draft.tint && <input type="color" value={draft.tint} onChange={(e) => change({ tint: e.target.value })} />}
          </label>
          <p className="lab-note">Pièces :</p>
          <div className="map-paint-layers">
            {SCATTER_ASSETS.map((item) => (
              <label key={item.id} className="appearance-row">
                <input type="checkbox" checked={draft.assets.includes(item.id)} onChange={() => change({ assets: toggle(draft.assets, item.id) })} />
                {item.name} ({PACK_LABELS[item.pack]?.split(" (")[0] ?? item.pack})
              </label>
            ))}
          </div>
          <p className="lab-note">Pousse sur :</p>
          <div className="map-paint-layers">
            {layers.map((id, index) => (
              <label key={id} className="appearance-row">
                <input type="checkbox" checked={draft.layers.includes(index)} onChange={() => change({ layers: toggle(draft.layers, index).sort() })} />
                {GROUND_PAINT_TEXTURES[id]?.label ?? id}
              </label>
            ))}
          </div>
          <div className="map-buttons">
            <button onClick={() => change({ seed: Math.floor(Math.random() * 1e9) })}>Nouveau tirage</button>
          </div>
          <p className="lab-note">
            Rien ne pousse sous l'eau ni hors des couches cochées : peignez un chemin, les touffes s'en retirent. Les touffes ne bloquent rien.
          </p>
        </>
      )}
    </>
  );
}

// Mode « Sol » : couche à peindre (vignettes des textures), gomme, taille, dureté et force du pinceau.
function PaintPanel({
  layers,
  brush,
  setBrush,
  erasing,
  setErasing,
}: {
  layers: string[];
  brush: Brush;
  setBrush: (update: (brush: Brush) => Brush) => void;
  erasing: boolean;
  setErasing: (erasing: boolean) => void;
}) {
  const change = (patch: Partial<Brush>) => setBrush((b) => ({ ...b, ...patch }));
  return (
    <>
      <h4>Peinture du sol</h4>
      <div className="map-paint-layers">
        {layers.map((id, index) => {
          const texture = GROUND_PAINT_TEXTURES[id];
          const active = !erasing && brush.layer === index;
          return (
            <button
              key={id}
              className={active ? "map-paint-layer lab-tab-active" : "map-paint-layer"}
              onClick={() => {
                setErasing(false);
                change({ layer: index });
              }}
              title={texture?.label ?? id}
            >
              <span className="map-paint-swatch" style={{ backgroundImage: texture ? `url(${assetUrl(`models/ground/${texture.file}`)})` : undefined }} />
              {texture?.label ?? id}
            </button>
          );
        })}
      </div>
      <label className="appearance-row">
        <input type="checkbox" checked={erasing} onChange={(e) => setErasing(e.target.checked)} />
        Gomme (remet {GROUND_PAINT_TEXTURES[layers[0]]?.label.toLowerCase() ?? "le fond"})
      </label>
      <label className="appearance-row">
        Taille
        <input type="range" min={BRUSH_MIN} max={BRUSH_MAX} step={0.25} value={brush.radius} onChange={(e) => change({ radius: Number(e.target.value) })} />
        <span>{(brush.radius * 2).toLocaleString("fr-FR")} m</span>
      </label>
      <label className="appearance-row">
        Dureté
        <input type="range" min={0} max={1} step={0.05} value={brush.hardness} onChange={(e) => change({ hardness: Number(e.target.value) })} />
        <span>{Math.round(brush.hardness * 100)} %</span>
      </label>
      <label className="appearance-row">
        Force
        <input type="range" min={0.05} max={1} step={0.05} value={brush.strength} onChange={(e) => change({ strength: Number(e.target.value) })} />
        <span>{Math.round(brush.strength * 100)} %</span>
      </label>
      <p className="lab-note">
        Clic gauche maintenu : peindre. Clic droit maintenu : regarder. [ et ] : pinceau plus petit ou plus grand. Dureté : bord net (100 %) ou fondu (0 %). Force
        basse : mélanger doucement avec ce qui est déjà peint.
      </p>
    </>
  );
}

// Réglages de la sélection : position, orientation, taille, collision, groupe ; plusieurs objets : ce qui leur est commun.
function SelectionPanel({ stage, edit }: { stage: MapStage | null; edit: EditState }) {
  const selection = edit.selection;
  if (!stage) return null;
  if (!selection.length) {
    return (
      <>
        <h4>Sélection</h4>
        <p className="lab-note">Aucun décor choisi.</p>
      </>
    );
  }
  const single = selection.length === 1 ? selection[0] : null;
  const collisions = new Set(selection.map((o) => o.collision));
  const groups = new Set(selection.map((o) => o.group ?? ""));
  const walkables = new Set(selection.map((o) => !!o.walkable));
  // Luminosité affichée : la plus sombre de la sélection (taper une autre valeur l'applique à toutes).
  const shades = new Set(selection.map((o) => o.shade ?? 1));
  const tints = new Set(selection.map((o) => o.tint ?? "#ffffff"));
  const item = single ? CATALOG_ITEMS.get(single.asset) : null;
  const set = (change: Partial<MapObject>) => stage.editSelected((o) => ({ ...o, ...change }));
  const emitterKinds = new Set(selection.map((o) => o.emitter?.kind ?? "none"));
  return (
    <>
      <h4>Sélection</h4>
      <p className="lab-note">
        {single ? (
          <>
            <b>{item?.name ?? single.asset}</b> · {PACK_LABELS[item?.pack ?? ""] ?? item?.pack} · {single.id}
            {single.group ? ` · groupe ${single.group}` : ""}
          </>
        ) : (
          <>
            {selection.length} décors
            {groups.size === 1 && [...groups][0] ? ` · groupe ${[...groups][0]}` : ""}
          </>
        )}
      </p>
      {single && (
        <div className="map-fields">
          <NumberField label="x" value={single.x} step={0.5} onChange={(x) => set({ x })} />
          <NumberField label="y" value={single.y} step={0.1} onChange={(y) => set({ y })} />
          <NumberField label="z" value={single.z} step={0.5} onChange={(z) => set({ z })} />
          <NumberField label="Rotation (°)" value={Math.round((single.ry * 180) / Math.PI)} step={5} onChange={(deg) => set({ ry: round(wrapAngle((deg * Math.PI) / 180)) })} />
          <NumberField label="Taille" value={single.scale} step={0.05} min={0.05} onChange={(scale) => set({ scale })} />
        </div>
      )}
      {!single && (
        <div className="map-buttons">
          <button onClick={() => stage.scaleSelection(0.9)}>Taille × 0,9</button>
          <button onClick={() => stage.scaleSelection(1.1)}>Taille × 1,1</button>
        </div>
      )}
      <label className="appearance-row">
        Bloque
        <select value={collisions.size === 1 ? [...collisions][0] : ""} onChange={(e) => e.target.value && set({ collision: e.target.value as MapCollision })}>
          {collisions.size > 1 && <option value="">(différents)</option>}
          {(Object.keys(COLLISION_LABELS) as MapCollision[]).map((c) => (
            <option key={c} value={c}>
              {COLLISION_LABELS[c]}
            </option>
          ))}
        </select>
      </label>
      <div className="map-fields">
        <NumberField
          label="Luminosité"
          value={Math.min(...shades)}
          step={0.05}
          min={0.1}
          onChange={(v) => set({ shade: v >= 1 ? undefined : round(Math.max(0.1, v)) })}
        />
      </div>
      <label className="appearance-row" title="Couleur multipliée à celles de la pièce (blanc : ses couleurs d'origine)">
        Teinte
        <ColorField value={tints.size === 1 ? [...tints][0] : "#ffffff"} onChange={(v) => set({ tint: v.toLowerCase() === "#ffffff" ? undefined : v })} />
        {tints.size > 1 && (
          <>
            <span>(différentes)</span>
            {/* The field shows white for a mixed selection, so picking white there changes nothing: a button resets it. */}
            <button onClick={() => set({ tint: undefined })}>Retirer</button>
          </>
        )}
      </label>
      <label className="appearance-row" title="Lanterne, brasero… : une lueur et un halo au sol, plus visibles de nuit (rive du Crépuscule)">
        <input
          type="checkbox"
          checked={selection.every((o) => o.light)}
          onChange={(e) => set({ light: e.target.checked ? (selection.find((o) => o.light)?.light ?? { color: "#8fd0ff", radius: 6 }) : undefined })}
        />
        Lumière
        {single?.light && <ColorField value={single.light.color} onChange={(color) => set({ light: { ...single.light!, color } })} />}
      </label>
      {single?.light && (
        <div className="map-fields">
          <NumberField label="Halo (m)" value={single.light.radius} step={0.5} min={1} onChange={(radius) => set({ light: { ...single.light!, radius } })} />
          <button type="button" className={edit.moving === "light" ? "active" : undefined} title="Les flèches déplacent la lumière dans les axes du décor (aussi : double-clic sur le décor ; Échap pour finir)" onClick={() => stage.moveLight(edit.moving !== "light", "light")}>
            {edit.moving === "light" ? "Finir" : "Déplacer la lumière"}
          </button>
        </div>
      )}
      <label className="appearance-row" title="Particules qui sortent du décor, visibles près du point regardé (cheminée, brasero, arbre, fontaine)">
        Émetteur
        <select
          value={emitterKinds.size === 1 ? [...emitterKinds][0] : ""}
          onChange={(e) => {
            const kind = e.target.value as MapEmitterKind | "none";
            // Chaque décor garde la position de son émetteur.
            stage.editSelected((o) => ({ ...o, emitter: kind === "none" ? undefined : { ...o.emitter, kind } }));
          }}
        >
          {emitterKinds.size > 1 && <option value="">(plusieurs)</option>}
          <option value="none">aucun</option>
          {MAP_EMITTER_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {EMITTER_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      {single?.emitter && (
        <div className="map-fields">
          <button type="button" className={edit.moving === "emitter" ? "active" : undefined} title="Les flèches déplacent l'émetteur dans les axes du décor (Échap pour finir)" onClick={() => stage.moveLight(edit.moving !== "emitter", "emitter")}>
            {edit.moving === "emitter" ? "Finir" : "Déplacer l'émetteur"}
          </button>
        </div>
      )}
      <label className="appearance-row" title="Mode jeu : on marche dessus et on monte ses marches (60 cm au plus) ; ses formes, et non sa boîte, arrêtent le passage">
        <input
          type="checkbox"
          checked={selection.every((o) => o.walkable)}
          ref={(input) => {
            if (input) input.indeterminate = walkables.size > 1;
          }}
          onChange={(e) => set({ walkable: e.target.checked || undefined })}
        />
        Praticable (on marche dessus)
      </label>
      <div className="map-buttons">
        <button onClick={() => stage.dropToGround()}>Poser au sol</button>
        <button onClick={() => stage.duplicate()}>Dupliquer</button>
        <button onClick={() => stage.copy()}>Copier</button>
        <button disabled={!edit.clipboard} onClick={() => stage.paste()} title="Colle sous la souris, ou au point regardé">
          Coller{edit.clipboard ? ` (${edit.clipboard})` : ""}
        </button>
        {selection.length > 1 && <button onClick={() => stage.link()}>Lier</button>}
        {selection.some((o) => o.group) && <button onClick={() => stage.unlink()}>Délier</button>}
        <button onClick={() => stage.deleteSelection()}>Supprimer</button>
      </div>
    </>
  );
}

// Mode « Chemin » : style, largeur et décors du chemin à tracer ; le tracé se clique sur la carte.
function PathPanel({ stage, points }: { stage: MapStage; points: number }) {
  const [style, setStyle] = useState<PathStyle>(stage.pathStyle);
  const [width, setWidth] = useState(stage.pathWidth);
  const [decor, setDecor] = useState(stage.pathDecor);
  const [spread, setSpread] = useState(stage.pathSpread);
  const [done, setDone] = useState("");
  useEffect(() => {
    stage.pathStyle = style;
    stage.pathWidth = width;
    stage.pathDecor = decor;
    stage.pathSpread = spread;
  }, [stage, style, width, decor, spread]);
  useEffect(() => {
    stage.onPathApplied = (count) => setDone(count < 0 ? "Rien à tracer ici (eau ou sable)." : `Chemin tracé${count ? `, ${count} décors semés (liés en un groupe)` : ""}.`);
    return () => {
      stage.onPathApplied = () => {};
    };
  }, [stage]);
  const apply = () => stage.applyPath();
  return (
    <>
      <h4>Tracer un chemin</h4>
      <p className="lab-note">
        Clic gauche : ajouter un point ; Retour arrière : retirer le dernier ; Entrée : tracer ; Échap : effacer le tracé. Le chemin s'arrête au bord de
        l'eau et du sable (le pont fait le passage). Un tracé s'annule d'un Ctrl + Z.
      </p>
      <label className="appearance-row">
        Style
        <select value={style} onChange={(e) => setStyle(e.target.value as PathStyle)}>
          {(Object.keys(PATH_STYLES) as PathStyle[]).map((id) => (
            <option key={id} value={id}>
              {PATH_STYLES[id]}
            </option>
          ))}
        </select>
      </label>
      <label className="appearance-row">
        Largeur
        <input type="range" min={1.5} max={8} step={0.5} value={width} onChange={(e) => setWidth(Number(e.target.value))} />
        <span>{width.toLocaleString("fr-FR")} m</span>
      </label>
      <label className="appearance-row">
        <input type="checkbox" checked={decor} onChange={(e) => setDecor(e.target.checked)} />
        Semer des décors le long (traversables ou bas : rien ne coupe la vue)
      </label>
      {decor && (
        <label className="appearance-row">
          Espacement
          <input type="range" min={0.5} max={3} step={0.25} value={spread} onChange={(e) => setSpread(Number(e.target.value))} />
          <span>× {spread.toLocaleString("fr-FR")}</span>
        </label>
      )}
      <div className="map-buttons">
        <button disabled={points < 2} onClick={apply} title="Entrée">
          Tracer le chemin ({points} points)
        </button>
        <button disabled={!points} onClick={() => stage.removeLastPathPoint()} title="Retour arrière">
          Retirer le dernier point
        </button>
        <button disabled={!points} onClick={() => stage.clearPath()} title="Échap">
          Effacer
        </button>
      </div>
      {done && <p className="lab-note">{done}</p>}
    </>
  );
}

// Volumes de l'ambiance sonore : une réglette par catégorie (100 % : le volume prévu), entendue tout de suite en mode
// jeu ; chaque réglette relâchée est un geste annulable, enregistré dans la carte.
const SOUND_MIX_LABELS: Record<keyof MapSoundMix, string> = {
  music: "Musique des rives",
  bed: "Fond de rive",
  river: "Rivière",
  fountain: "Fontaine",
  brazier: "Brasero",
  calls: "Cris (chouette, corbeau, cloche)",
  wade: "Pas dans l'eau",
  crowd: "Foule",
};
// A sky arena has neither banks, river nor fountain: only these are heard there.
const SKY_ARENA_MIX: (keyof MapSoundMix)[] = ["crowd", "brazier"];
// Essai des zones de contrôle : qui tient chaque zone (aperçu de la végétation, rien n'est enregistré).
const ZONE_NAMES = ["Zone A (côté Aube)", "Zone B (centre)", "Zone C (côté Crépuscule)"];
function ZoneTrialPanel({ stage }: { stage: MapStage }) {
  const [owners, setOwners] = useState<(0 | 1 | null)[]>([null, null, null]);
  const change = (index: number, value: string) => {
    const next = [...owners];
    next[index] = value === "" ? null : (Number(value) as 0 | 1);
    setOwners(next);
    stage.previewZones(next);
  };
  return (
    <>
      <h4>Essai : zones prises</h4>
      <p className="lab-note">Aperçu de la végétation selon le camp qui tient chaque zone (rien n'est enregistré).</p>
      {ZONE_NAMES.map((name, index) => (
        <label key={name} className="appearance-row">
          {name}
          <select id={`zone-owner-${index}`} value={owners[index] === null ? "" : String(owners[index])} onChange={(e) => change(index, e.target.value)}>
            <option value="">Neutre</option>
            <option value="0">Aube</option>
            <option value="1">Crépuscule</option>
          </select>
        </label>
      ))}
    </>
  );
}

function SoundMixPanel({ stage, mix, playing, skyArena }: { stage: MapStage; mix: MapSoundMix; playing: boolean; skyArena: boolean }) {
  const set = (key: keyof MapSoundMix, percent: number) => {
    const next = { ...mix };
    if (percent === 100) delete next[key];
    else next[key] = percent / 100;
    stage.previewSoundMix(next);
  };
  const release = () => stage.commitSoundMix();
  // Relâchée à la souris : la réglette rend le clavier (sinon les flèches du mode jeu la bougeraient aussi).
  const releasePointer = (e: React.PointerEvent<HTMLInputElement>) => {
    release();
    e.currentTarget.blur();
  };
  return (
    <>
      <h4>Volumes de l'ambiance</h4>
      <p className="lab-note">{playing ? "Le son change pendant que tu bouges la réglette." : "Lance le mode jeu pour entendre les réglages en direct."} 100 % : le volume prévu.</p>
      {(skyArena ? SKY_ARENA_MIX : (Object.keys(SOUND_MIX_LABELS) as (keyof MapSoundMix)[]).filter((key) => key !== "crowd")).map((key) => {
        const percent = Math.round((mix[key] ?? 1) * 100);
        return (
          <label key={key} className="appearance-row">
            <span style={{ minWidth: "11em" }}>{SOUND_MIX_LABELS[key]}</span>
            <input
              type="range"
              min={0}
              max={200}
              step={5}
              value={percent}
              onChange={(e) => set(key, Number(e.target.value))}
              onPointerUp={releasePointer}
              onPointerCancel={releasePointer}
              onKeyUp={release}
              onBlur={release}
            />
            <span style={{ minWidth: "3em", textAlign: "right" }}>{percent} %</span>
          </label>
        );
      })}
    </>
  );
}

// Musiques des rives : un morceau du jeu pour chacune ; en mode jeu, on passe de l'une à l'autre en fondu en traversant
// la rivière.
function MusicPanel({ stage, music }: { stage: MapStage; music: MapMusic }) {
  const [tracks, setTracks] = useState<string[]>(MUSIC_TRACKS);
  useEffect(() => {
    void availableMusic().then(setTracks);
  }, []);
  const choose = (bank: keyof MapMusic, id: string) => stage.setMusic({ ...music, [bank]: id || undefined });
  return (
    <>
      <h4>Musiques des rives</h4>
      <p className="lab-note">En mode jeu, la musique suit la rive du personnage, avec un fondu de quelques secondes en traversant la rivière.</p>
      <div className="map-fields">
        {(["aube", "crepuscule"] as const).map((bank) => (
          <label key={bank}>
            {bank === "aube" ? "Aube" : "Crépuscule"}
            <select value={music[bank] ?? ""} onChange={(e) => choose(bank, e.target.value)}>
              <option value="">aucune</option>
              {[...new Set([...tracks, ...(music[bank] ? [music[bank]!] : [])])].map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </>
  );
}

// Zones de préparation des deux équipes : un cercle chacune, placé au point regardé puis réglé au mètre près.
function StartsPanel({ stage, starts }: { stage: MapStage; starts: MapStart[] }) {
  const place = (team: number) => {
    const at = stage.focus;
    if (!at) return;
    const next = [...starts];
    const radius = next[team]?.radius ?? START_RADIUS;
    next[team] = { x: round(at.x), z: round(at.z), radius, name: next[team]?.name ?? `Zone ${team + 1}` };
    stage.setStarts(next);
  };
  const change = (team: number, values: Partial<MapStart>) => stage.setStarts(starts.map((s, i) => (i === team ? { ...s, ...values } : s)));
  return (
    <>
      <h4>Zones de préparation</h4>
      <p className="lab-note">Une par équipe : les joueurs y attendent le début du combat. Les cercles ne se voient que dans l'éditeur.</p>
      {[0, 1].map((team) => {
        const start = starts[team];
        // La deuxième zone vient après la première (l'ordre des zones est celui du fichier).
        const disabled = team > starts.length;
        return (
          <div key={team}>
            <div className="map-buttons">
              <span className="map-start-label" style={{ color: START_COLORS[team].toHexString() }}>
                Zone {team + 1}
              </span>
              <button disabled={disabled || !stage.focus} onClick={() => place(team)} title="Centre de la zone au point du sol au centre de l'écran">
                {start ? "Déplacer au point regardé" : "Placer au point regardé"}
              </button>
            </div>
            {start && (
              <div className="map-fields">
                <NumberField label="x" value={start.x} step={1} onChange={(x) => change(team, { x })} />
                <NumberField label="z" value={start.z} step={1} onChange={(z) => change(team, { z })} />
                <NumberField label="Rayon (m)" value={start.radius} step={1} min={2} onChange={(radius) => change(team, { radius })} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

// Zones de contrôle : deux limites perpendiculaires à l'axe entre les zones de préparation, une stèle par zone.
function ControlPanel({ stage, control }: { stage: MapStage; control: MapControl }) {
  const misplaced = (zone: number) => stage.controlZoneOf(control.steles[zone]) !== zone;
  const names = ["A (Aube)", "B (centre)", "C (Crépuscule)"];
  const place = (zone: number) => {
    const at = stage.focus;
    if (!at) return;
    stage.setControl({ ...control, steles: control.steles.map((s, i) => (i === zone ? { x: round(at.x), z: round(at.z) } : s)) });
  };
  const moveStele = (zone: number, values: Partial<{ x: number; z: number }>) =>
    stage.setControl({ ...control, steles: control.steles.map((s, i) => (i === zone ? { ...s, ...values } : s)) });
  const setCut = (index: number, percent: number) => {
    const cuts: [number, number] = [...control.cuts];
    cuts[index] = Math.min(1, Math.max(0, percent / 100));
    if (cuts[0] < cuts[1]) stage.setControl({ ...control, cuts });
  };
  return (
    <>
      <h4>Zones de contrôle</h4>
      <p className="lab-note">
        Trois zones le long de l'axe entre les zones de préparation (A du côté de la zone 1, celle de l'Aube), une stèle à prendre dans chacune. Limites et
        stèles ne se voient que dans l'éditeur.
      </p>
      <div className="map-fields">
        <NumberField label="Limite A | B (%)" value={Math.round(control.cuts[0] * 1000) / 10} step={0.5} min={0} onChange={(v) => setCut(0, v)} />
        <NumberField label="Limite B | C (%)" value={Math.round(control.cuts[1] * 1000) / 10} step={0.5} min={0} onChange={(v) => setCut(1, v)} />
      </div>
      {control.steles.map((stele, zone) => (
        <div key={zone}>
          <div className="map-buttons">
            <span className="map-start-label" style={{ color: CONTROL_COLORS[zone].toHexString() }}>
              Stèle {names[zone]}
            </span>
            <button disabled={!stage.focus} onClick={() => place(zone)} title="Stèle au point du sol au centre de l'écran">
              Déplacer au point regardé
            </button>
          </div>
          <div className="map-fields">
            <NumberField label="x" value={stele.x} step={1} onChange={(x) => moveStele(zone, { x })} />
            <NumberField label="z" value={stele.z} step={1} onChange={(z) => moveStele(zone, { z })} />
          </div>
          {misplaced(zone) && <p className="lab-note">Attention : cette stèle n'est pas dans sa zone (ou hors de la carte).</p>}
        </div>
      ))}
    </>
  );
}

// PNJ : le Kraken (boss neutre). Il ne bouge pas de son point et ne vise que dans le cercle de sa portée d'aggro
// (cercle vert) ; les deux sont propres à la carte (MapControl.boss).
function NpcPanel({ stage, control }: { stage: MapStage; control: MapControl }) {
  const boss = stage.bossSpot;
  const [selected, setSelected] = useState(stage.bossSelected);
  useEffect(() => {
    stage.onBossSelected = setSelected;
    return () => {
      stage.onBossSelected = null;
    };
  }, [stage]);
  // L'orientation n'est écrite que si on la règle : absente, il regarde le centre de la carte, où qu'on le place.
  const change = (values: Partial<{ x: number; z: number; range: number; y: number; ry: number }>) =>
    stage.setControl({ ...control, boss: { ...boss, ry: control.boss?.ry, ...values } });
  return (
    <>
      <h4>PNJ</h4>
      <div className="map-buttons">
        <span className="map-start-label" style={{ color: "#8cff40" }}>
          Kraken (boss)
        </span>
        <button className={selected ? "lab-tab-active" : ""} onClick={() => (selected ? stage.releaseBoss() : stage.selectBoss())} title="Flèches de déplacement sur le Kraken, comme un décor (ou un clic sur lui avec l'outil Décors)">
          {selected ? "Choisi : tirer les flèches" : "Choisir (flèches)"}
        </button>
        <button onClick={() => stage.focusBoss()} title="Caméra face au Kraken">
          Voir
        </button>
      </div>
      <div className="map-fields">
        <NumberField label="x" value={boss.x} step={1} onChange={(x) => change({ x })} />
        <NumberField label="z" value={boss.z} step={1} onChange={(z) => change({ z })} />
        <NumberField label="Orientation (°)" value={Math.round((boss.ry * 180) / Math.PI)} step={5} onChange={(deg) => change({ ry: wrapAngle((deg * Math.PI) / 180) })} />
        {control.boss?.ry !== undefined && (
          <button onClick={() => stage.setControl({ ...control, boss: { ...boss, ry: undefined } })} title="Plus d'orientation réglée : il regarde le centre de la carte, où qu'il soit placé">
            Face au centre
          </button>
        )}
        <NumberField label="Hauteur / eau (m)" value={boss.y} step={0.1} min={BOSS_HEIGHT_MIN} onChange={(y) => change({ y: Math.min(BOSS_HEIGHT_MAX, Math.max(BOSS_HEIGHT_MIN, y)) })} />
        <NumberField label="Portée d'aggro (m)" value={boss.range} step={1} min={BOSS_RANGE_MIN} onChange={(range) => change({ range: Math.min(BOSS_RANGE_MAX, Math.max(BOSS_RANGE_MIN, range)) })} />
      </div>
      <p className="lab-note">
        Clic sur le Kraken (outil Décors) ou « Choisir » : ses flèches le déplacent comme un décor ; un clic ailleurs ou Échap le quitte. Orientation : là où il regarde sans cible (mode Tourner des poignées) ; en combat, il se tourne vers sa cible. Hauteur : celle du bas du Kraken par rapport à la surface de l'eau (négative : plongé), aussi à la flèche verte. Il sort de l'étang au bout de {CONTROL_RULES.bossSpawnMinutes} min de combat (le combat est en pause le temps de son arrivée), à cet endroit, et n'en bouge plus. Il ne vise et ne tire que dans le cercle vert (sa portée d'aggro, de {BOSS_RANGE_MIN} à {BOSS_RANGE_MAX} m).
        Ses gestes se regardent dans l'onglet NPC.
      </p>
    </>
  );
}

// Couleur validée à la fermeture du sélecteur (pas un geste à chaque mouvement de la souris dans la palette).
function ColorField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [color, setColor] = useState(value);
  useEffect(() => setColor(value), [value]);
  const commit = () => {
    if (color !== value) onChange(color);
  };
  return <input type="color" value={color} onChange={(e) => setColor(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}

// Champ numérique validé à la sortie du champ ou avec Entrée (pas un geste par touche tapée).
function NumberField({ label, value, step, min, onChange }: { label: string; value: number; step: number; min?: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  // Champ vide ou invalide : la valeur reste celle d'avant.
  const commit = () => {
    const clean = text.trim().replace(",", ".");
    const next = Number(clean);
    if (clean && Number.isFinite(next) && next !== value && (min === undefined || next >= min)) onChange(next);
    // Valeur refusée, ou arrondie par l'éditeur à la même valeur : le champ reprend la valeur retenue.
    setText(String(value));
  };
  return (
    <label className="fx-field">
      {label}
      <input
        type="number"
        step={step}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

// Écran tactile : boutons des raccourcis clavier du mode Décors.
function TouchEditButtons({ stage, edit }: { stage: MapStage | null; edit: EditState }) {
  const [additive, setAdditive] = useState(false);
  useEffect(() => {
    if (stage) stage.addToSelection = additive;
  }, [stage, additive]);
  const none = !stage || !edit.selection.length;
  return (
    <>
      {edit.placing && (
        <div className="map-buttons">
          <button onClick={() => stage?.turnGhost(-1)}>↺ Tourner</button>
          <button onClick={() => stage?.turnGhost(1)}>↻ Tourner</button>
          <button onClick={() => stage?.stopPlacing()}>Arrêter la pose</button>
        </div>
      )}
      <div className="map-buttons">
        <button disabled={none} onClick={() => stage?.duplicate()}>
          Dupliquer
        </button>
        <button disabled={none} onClick={() => stage?.copy()}>
          Copier
        </button>
        <button disabled={!stage || !edit.clipboard} onClick={() => stage?.paste()}>
          Coller
        </button>
        <button disabled={!stage || edit.selection.length < 2} onClick={() => stage?.link()}>
          Grouper
        </button>
        <button disabled={none} onClick={() => stage?.unlink()}>
          Dégrouper
        </button>
        <button disabled={none} onClick={() => stage?.deleteSelection()}>
          Supprimer
        </button>
        <button disabled={none} onClick={() => stage?.select([])}>
          Rien choisir
        </button>
      </div>
      <label className="appearance-row">
        <input type="checkbox" checked={additive} onChange={(e) => setAdditive(e.target.checked)} />
        Ajouter à la sélection (comme Maj + clic)
      </label>
    </>
  );
}

// Menu de tous les décors : recherche, pack, catégories ; un clic choisit le décor à poser (clic dans la scène : poser ;
// Maj + clic : poser une fois et le choisir ; R / Maj + R : tourner ; clic droit ou Échap : arrêter).
function DecorMenu({
  stage,
  placing,
  placeScale,
  setPlaceScale,
}: {
  stage: MapStage | null;
  placing: string | null;
  placeScale: number;
  setPlaceScale: (scale: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [pack, setPack] = useState("");
  const groups = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const items = CATALOG.items.filter((item) => (!pack || item.pack === pack) && words.every((w) => `${item.name} ${item.category}`.toLowerCase().includes(w)));
    const byCategory = new Map<string, CatalogItem[]>();
    for (const item of items) {
      const key = pack ? item.category : `${PACK_LABELS[item.pack] ?? item.pack} · ${item.category}`;
      byCategory.set(key, [...(byCategory.get(key) ?? []), item]);
    }
    return [...byCategory.entries()];
  }, [search, pack]);
  const count = groups.reduce((n, [, items]) => n + items.length, 0);
  return (
    <>
      <h4>Décors</h4>
      {placing && (
        <p className="lab-note">
          Pose de <b>{CATALOG_ITEMS.get(placing)?.name ?? placing}</b> :{" "}
          {IS_TOUCH
            ? "toucher le sol pour poser ; boutons Tourner et Arrêter la pose plus haut."
            : "clic pour poser (Maj + clic : une fois puis le choisir), R / Maj + R pour tourner, clic droit ou Échap pour arrêter."}
        </p>
      )}
      <NumberField label="Taille des décors posés" value={placeScale} step={0.25} min={0.05} onChange={(v) => setPlaceScale(round(v))} />
      <div className="map-buttons">
        <input type="text" placeholder="Rechercher (maison, arbre, Fence…)" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={pack} onChange={(e) => setPack(e.target.value)}>
          <option value="">Tous les packs</option>
          {CATALOG.libraries.map(({ pack: p }) => (
            <option key={p} value={p}>
              {PACK_LABELS[p] ?? p}
            </option>
          ))}
        </select>
      </div>
      <div className="map-catalog">
        {groups.map(([category, items]) => (
          <details key={category} open={!!search}>
            <summary>
              {category} ({items.length})
            </summary>
            {items.map((item) => {
              const size = item.max.map((v, i) => v - item.min[i]);
              return (
                <button
                  key={item.id}
                  className={placing === item.id ? "lab-tab-active" : ""}
                  onClick={() => (placing === item.id ? stage?.stopPlacing() : stage?.startPlacing(item.id))}
                  title={`${item.id} · ${size.map((v) => v.toFixed(1)).join(" × ")} m · bloque : ${COLLISION_LABELS[item.collision as MapCollision] ?? item.collision}`}
                >
                  {item.name}
                </button>
              );
            })}
          </details>
        ))}
        {!count && <p className="lab-note">Aucun décor.</p>}
      </div>
    </>
  );
}
