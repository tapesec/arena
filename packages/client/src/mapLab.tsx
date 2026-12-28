import { useEffect, useMemo, useRef, useState } from "react";
import { skyArenaHours } from "./game/skyHour";
import { MAP_EMITTER_KINDS, type MapSoundMix, type MapEmitterKind, type MapStart, type GameMap, type MapCollision, type MapObject } from "@arena/shared";
import { IS_TOUCH } from "./touch";
import { type SculptBrush } from "./terrainSculpt";
import { fingerprint, round, type MapDraft } from "./mapEditing";
import { MapStage, BRUSH_MIN, BRUSH_MAX, PACK_LABELS, DRAFT_KEY, type EditState, COLLISION_LABELS, CATALOG, settingsKey, MAP_FILE, CLASS_LIST, CATALOG_ITEMS, type MapStats, wrapAngle, START_RADIUS, START_COLORS, type MapTool, type GizmoMode, EMITTER_LABELS, DEFAULT_SCULPT, type CatalogItem } from "./mapStage";

function readDraft(): MapDraft | null {
  try {
    const text = window.localStorage.getItem(DRAFT_KEY);
    return text ? (JSON.parse(text) as MapDraft) : null;
  } catch {
    return null;
  }
}

// Brouillon de l'édition en cours (objets, et relief s'il a changé), ou rien si tout est enregistré.
function saveDraft(base: string, stage: MapStage, notify: (text: string) => void) {
  if (!stage.doc?.dirty) {
    writeDraft(null);
    return;
  }
  const heights = stage.reliefEdited ? (stage.heightsData() ?? undefined) : undefined;
  if (!writeDraft({ base, objects: stage.doc.list(), heights, starts: stage.draftStarts, soundMix: stage.draftSoundMix })) notify("Brouillon trop gros pour le navigateur : pensez à enregistrer.");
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
const EMPTY_EDIT: EditState = { selection: [], dirty: false, canUndo: false, canRedo: false, placing: null, clipboard: 0, starts: [], soundMix: {}, moving: null };

export function MapEditor() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<MapStage | null>(null);
  const baseRef = useRef<string | null>(null);
  const [message, setMessage] = useState("Chargement de la carte…");
  const [notice, setNotice] = useState("");
  const [stats, setStats] = useState<MapStats | null>(null);
  const [mapName, setMapName] = useState("");
  const [shadows, setShadows] = useState(true);
  const [ambience, setAmbience] = useState(true);
  const [trapdoor, setTrapdoor] = useState(false);
  // Score shown by the arena (see game/skyHour.ts): level, Dawn ahead or Dusk ahead.
  const [skyLead, setSkyLead] = useState(0);
  const [gates, setGates] = useState(false);
  const [edit, setEdit] = useState<EditState>(EMPTY_EDIT);
  const [mode, setMode] = useState<GizmoMode>("position");
  const [tool, setTool] = useState<MapTool>("decor");
  const [placeScale, setPlaceScale] = useState(1);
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
        saveDraft(base, stage, setNotice);
      }, 400);
    };
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(MAP_FILE);
        const map = (await response.json()) as GameMap | null;
        if (!map) throw new Error("carte introuvable (packages/shared/src/maps/arene3v3.json)");
        if (cancelled) return;
        setMapName(map.name);
        const base = fingerprint(map.objects, map.paint.data + map.heights + settingsKey(map));
        baseRef.current = base;
        const draft = readDraft();
        const usable = draft?.base === base ? draft : null;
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
      if (baseRef.current && stage.doc) saveDraft(baseRef.current, stage, setNotice);
      const global = window as unknown as { mapStage?: MapStage };
      if (global.mapStage === stage) delete global.mapStage;
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => stageRef.current?.setShadows(shadows), [shadows]);
  useEffect(() => stageRef.current?.setTrapdoor(trapdoor), [trapdoor]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.skyHours = skyArenaHours(skyLead > 0 ? { wins0: 1 } : skyLead < 0 ? { wins1: 1 } : {});
  }, [skyLead]);
  useEffect(() => stageRef.current?.setGates(gates), [gates]);
  useEffect(() => stageRef.current?.setAmbience(ambience), [ambience]);
  useEffect(() => stageRef.current?.setGizmoMode(mode), [mode]);
  useEffect(() => stageRef.current?.setSnaps(gridStep, angleStep), [gridStep, angleStep]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.stickToGround = stickToGround;
  }, [stickToGround]);
  useEffect(() => stageRef.current?.setShowCollisions(collisions), [collisions]);
  useEffect(() => stageRef.current?.setTool(tool), [tool]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.placeScale = placeScale;
  }, [placeScale]);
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
      const map = stage.mapToSave();
      if (!map) throw new Error("carte non chargée");
      const response = await fetch(MAP_FILE, { method: "POST", body: JSON.stringify(map) });
      if (!response.ok) throw new Error(await response.text());
      stage.doc?.markSaved(revision);
      baseRef.current = fingerprint(map.objects, map.paint.data + map.heights + settingsKey(map));
      saveDraft(baseRef.current, stage, setNotice);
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
        // Mode Relief : pas de copier-coller ni de groupes de décors.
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
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        stage.deleteSelection();
      } else if (event.key === "Escape") {
        if (stage.editState().placing) stage.stopPlacing();
        else if (stage.editState().moving) stage.moveLight(false);
        else stage.select([]);
      } else if (stage.tool !== "decor" && (event.key === "[" || event.key === "]")) {
        // Taille du pinceau : [ plus petit, ] plus grand.
        const factor = event.key === "]" ? 1.25 : 0.8;
        setSculpt((b) => ({ ...b, radius: Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, round(b.radius * factor))) }));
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
        {stage && <SoundMixPanel stage={stage} mix={edit.soundMix} playing={playing} />}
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
          <button className={tool === "relief" ? "lab-tab-active" : ""} onClick={() => setTool("relief")}>
            Relief
          </button>
          <button disabled={!edit.canUndo} onClick={() => stage?.undo()} title="Ctrl + Z">
            Annuler
          </button>
          <button disabled={!edit.canRedo} onClick={() => stage?.redo()} title="Ctrl + Maj + Z">
            Rétablir
          </button>
        </div>
        )}
        {!playing && tool === "relief" && (
          <ReliefPanel
            brush={sculpt}
            setBrush={setSculpt}
            flattenHeight={flattenHeight}
            setFlattenHeight={setFlattenHeight}
            focusHeight={stats?.focus?.height ?? 0}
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
        <SelectionPanel stage={stage} edit={edit} />
        <DecorMenu stage={stage} placing={edit.placing} placeScale={placeScale} setPlaceScale={setPlaceScale} />
        </>
        )}

        <h4>Affichage</h4>
        <label className="appearance-row" title="Lumière de l'arène selon le score : à égalité, coucher du soleil partout ; le camp qui mène prend sa moitié du ciel (le jour pour l'Aube, la nuit pour le Crépuscule), l'autre moitié reste au coucher du soleil">
          Score
          <select value={skyLead} onChange={(e) => setSkyLead(Number(e.target.value))}>
            <option value={0}>égalité (coucher du soleil)</option>
            <option value={1}>l'Aube mène (jour de son côté)</option>
            <option value={-1}>le Crépuscule mène (nuit de son côté)</option>
          </select>
        </label>
        <label className="appearance-row" title="Les deux vantaux de la trappe du centre coulissent sous le sable et découvrent l'escalier">
          <input type="checkbox" checked={trapdoor} onChange={(e) => setTrapdoor(e.target.checked)} />
          Trappe ouverte
        </label>
        <label className="appearance-row" title="Les grilles des deux enclos de départ sont hissées par leurs chaînes, et redescendent quand la case est décochée">
          <input type="checkbox" checked={gates} onChange={(e) => setGates(e.target.checked)} />
          Grilles des enclos levées
        </label>
        <button type="button" title="Referme la trappe et la recouvre de sable, comme avant sa première ouverture" onClick={() => { setTrapdoor(false); stageRef.current?.sandTrapdoor(); }}>Remettre le sable sur la trappe</button>
        <button type="button" title="Les spectateurs réagissent comme quand un combattant tombe (et la foule rugit, en mode jeu)" onClick={() => stageRef.current?.crowdCheer()}>Faire réagir les spectateurs (kill)</button>
        <label className="appearance-row" title="Cendres des braseros, sable remué par les pas, foule et braseros">
          <input type="checkbox" checked={ambience} onChange={(e) => setAmbience(e.target.checked)} />
          Ambiance (particules et sons)
        </label>
        <label className="appearance-row">
          <input type="checkbox" checked={shadows} onChange={(e) => setShadows(e.target.checked)} />
          Ombres (comme en jeu)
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
}: {
  brush: SculptBrush;
  setBrush: (update: (brush: SculptBrush) => SculptBrush) => void;
  flattenHeight: number | null;
  setFlattenHeight: (height: number | null) => void;
  focusHeight: number;
}) {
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
      <label className="appearance-row" title="Lanterne, brasero… : une lueur et un halo au sol, plus visibles de nuit">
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
      <label className="appearance-row" title="Particules qui sortent du décor, visibles près du point regardé (brasero, arbre…)">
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

// Volumes de l'ambiance sonore : une réglette par catégorie (100 % : le volume prévu), entendue tout de suite en mode
// jeu ; chaque réglette relâchée est un geste annulable, enregistré dans la carte.
const SOUND_MIX_LABELS: Record<keyof MapSoundMix, string> = {
  brazier: "Brasero",
  crowd: "Foule",
};
function SoundMixPanel({ stage, mix, playing }: { stage: MapStage; mix: MapSoundMix; playing: boolean }) {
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
      {(Object.keys(SOUND_MIX_LABELS) as (keyof MapSoundMix)[]).map((key) => {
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
