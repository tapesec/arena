import { useEffect, useMemo, useRef, useState } from "react";
import { editAnglesAt, editOffsetAt, isLoopingClip, movesBone, type AnimationEditFile, type ClipEdit, type EditKey } from "./game/animationEdits";
import { CUSTOM_MODELS } from "./game/appearance";
import { CLASS_LIST, CLASSES, getAbility, type ClassId } from "@arena/shared";
import { SHOT_CLIP } from "./game/shotGesture";
import { shootsBolts } from "./game/spellFx";
import { TUNING } from "./game/tuning";
import { usedAnimations } from "./game/CharacterAnimator";
import { CHARACTERS, type CharacterInstance } from "./game/characterAssets";
import { BODY_BONE, FINGER_BONES, IK_ENDS, LOOK_BONES, type RetouchSession } from "./retouchSession";

// « Retouche » tab of animation-lab.html: a clip of the chosen model played by hand, its bones turned at chosen
// moments (points of change), the touch-ups saved by model in animationEdits.json (see animationEdits.ts).

const AXES = ["X", "Y", "Z"] as const;
const SPEEDS = [1, 0.5, 0.25, 0.1];

export interface RetouchProps {
  classId: ClassId;
  camp: number;
  campNames: readonly string[];
  setClass: (classId: ClassId, camp: number) => void;
  session: () => RetouchSession | null;
  instance: CharacterInstance | null;
  model: string;
  setModel: (model: string) => void;
  edits: AnimationEditFile;
  setEdits: (edits: AnimationEditFile) => void;
  unsaved: boolean;
  onSave: () => void;
}

// What the panel shows of the session, read regularly (the clip plays on its own).
interface Shown {
  clip: string | null;
  time: number;
  length: number;
  fps: number;
  playing: boolean;
  speed: number;
  boneMode: boolean;
  showOriginal: boolean;
  showFingers: boolean;
  ik: boolean;
  look: boolean;
  body: boolean;
  selected: string | null;
  // How closed the fingers of the selected hand are (0 to 1).
  curl: number;
}

// The hand of a selected hand bone.
const handSide = (bone: string | null): "l" | "r" | null => (bone === "hand_l" ? "l" : bone === "hand_r" ? "r" : null);

// Readable names of the bones, for the rows of points of change under the time bar ("_l" / "_r": the character's
// left and right). "{s}" takes the side, agreed with the noun it follows (f: feminine, p: plural).
const BONE_NAMES: [RegExp, string, "m" | "f" | "p"][] = [
  [/^upperarm_twist/, "torsion du bras{s}", "m"],
  [/^lowerarm_twist/, "torsion de l'avant-bras{s}", "m"],
  [/^thigh_twist/, "torsion de la cuisse{s}", "f"],
  [/^calf_twist/, "torsion du mollet{s}", "m"],
  [/^upperarm/, "bras{s}", "m"],
  [/^lowerarm/, "avant-bras{s}", "m"],
  [/^hand/, "main{s}", "f"],
  [/^clavicle/, "clavicule{s}", "f"],
  [/^thigh/, "cuisse{s}", "f"],
  [/^calf/, "mollet{s}", "m"],
  [/^foot/, "pied{s}", "m"],
  [/^ball/, "orteils{s}", "p"],
  [/^thumb_0(\d)/, "pouce{s} $1", "m"],
  [/^index_0(\d)/, "index{s} $1", "m"],
  [/^middle_0(\d)/, "majeur{s} $1", "m"],
  [/^ring_0(\d)/, "annulaire{s} $1", "m"],
  [/^pinky_0(\d)/, "auriculaire{s} $1", "m"],
  [/^spine_0(\d)/, "dos $1", "m"],
  [/^neck_0(\d)/, "cou $1", "m"],
  [/^pelvis$/, "bassin", "m"],
  [/^head$/i, "tête", "f"],
  [/^root$/, "racine", "f"],
];

export function boneLabel(bone: string): string {
  const side = /_l$/.test(bone) ? "l" : /_r$/.test(bone) ? "r" : "";
  for (const [pattern, name, gender] of BONE_NAMES) {
    const match = bone.match(pattern);
    if (!match) continue;
    const word = side === "l" ? "gauche" : side === "r" ? (gender === "f" ? "droite" : "droit") : "";
    const agreed = word && gender === "p" ? `${word}s` : word;
    return name.replace("$1", match[1] ?? "").replace("{s}", agreed ? ` ${agreed}` : "");
  }
  return bone;
}

// Writes closer than this (ms) are one step of undo; the steps kept.
const UNDO_GAP = 400;
const UNDO_STEPS = 100;

function read(session: RetouchSession | null): Shown {
  return {
    clip: session?.clip ?? null,
    time: session?.time ?? 0,
    length: session?.length ?? 0,
    fps: session?.fps ?? 30,
    playing: session?.playing ?? false,
    speed: session?.speed ?? 1,
    boneMode: session?.boneMode ?? true,
    showOriginal: session?.showOriginal ?? false,
    showFingers: session?.showFingers ?? false,
    ik: session?.ik ?? false,
    look: session?.look ?? false,
    body: session?.body ?? false,
    selected: session?.selected ?? null,
    curl: session && handSide(session.selected) ? session.fingerCurl(handSide(session.selected)!) : 0,
  };
}

// A row of small controls, side by side.
const TOOLS = { display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" } as const;

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;

export function RetouchPanel({ classId, camp, campNames, setClass, session, instance, model, setModel, edits, setEdits, unsaved, onSave }: RetouchProps) {
  const [shown, setShown] = useState<Shown>(() => read(session()));
  const [filter, setFilter] = useState("");
  // The clips the class plays in the game, by theme; or every clip of the library.
  const [onlyUsed, setOnlyUsed] = useState(true);
  const [copyTarget, setCopyTarget] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setShown(read(session())), 80);
    return () => clearInterval(timer);
  }, [session]);
  const s = session();
  const modelEdits = edits.models[model] ?? {};
  const clips = useMemo(() => (instance ? [...instance.animations.keys()].sort() : []), [instance]);
  const matches = (text: string) => text.toLowerCase().includes(filter.toLowerCase());
  const themes = useMemo(() => {
    const set = CHARACTERS[classId]?.animations;
    if (!set) return [];
    const has = new Set(clips);
    return usedAnimations(set, {
      abilityName: (id) => getAbility(id)?.name ?? id,
      classAbilities: CLASSES[classId]?.abilities,
      tuning: TUNING[classId],
      allTuning: TUNING,
      shotClip: shootsBolts(classId) ? SHOT_CLIP : undefined,
    })
      .map((theme) => ({ ...theme, clips: theme.clips.filter((c) => has.has(c.clip)) }))
      .filter((theme) => theme.clips.length);
  }, [classId, clips]);
  const shownThemes = onlyUsed
    ? themes
        .map((theme) => ({ ...theme, clips: theme.clips.filter((c) => matches(c.clip) || c.uses.some(matches) || matches(theme.theme)) }))
        .filter((theme) => theme.clips.length)
    : [{ theme: "Toutes les animations", clips: clips.filter(matches).map((clip) => ({ clip, uses: [] as string[] })) }];
  const clipEdit: ClipEdit | undefined = shown.clip ? modelEdits[shown.clip] : undefined;
  const boneKeys: EditKey[] = (shown.selected && clipEdit?.bones[shown.selected]) || [];
  const loop = shown.clip ? isLoopingClip(shown.clip) : true;
  const frameTime = 1 / Math.max(1, shown.fps);
  const snapped = (t: number) => round(Math.round(t / frameTime) * frameTime);

  // Writes the touch-ups of the shown clip of this model, and rebuilds the clip at once.
  // The touch-ups as last written: the 3D handle writes many times between two renders.
  const editsRef = useRef(edits);
  editsRef.current = edits;

  // Undo and redo (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z or Cmd/Ctrl+Y): the touch-ups before each change. A gesture writes
  // many times (a ring dragged, a slider moved): the writes closer than UNDO_GAP make one step.
  const history = useRef<{ past: AnimationEditFile[]; future: AnimationEditFile[]; last: number }>({ past: [], future: [], last: 0 });
  const remember = () => {
    const h = history.current;
    const now = performance.now();
    if (now - h.last > UNDO_GAP) {
      h.past.push(editsRef.current);
      if (h.past.length > UNDO_STEPS) h.past.shift();
    }
    h.last = now;
    h.future = [];
  };
  const restore = (from: "past" | "future") => {
    const h = history.current;
    const target = h[from].pop();
    if (!target) return;
    (from === "past" ? h.future : h.past).push(editsRef.current);
    h.last = 0;
    const before = editsRef.current.models[model] ?? {};
    const after = target.models[model] ?? {};
    editsRef.current = target;
    setEdits(target);
    // The character shown plays its clips again with the touch-ups restored.
    const live = session();
    if (live) {
      for (const clip of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (before[clip] !== after[clip]) live.setEdit(clip, after[clip]);
      }
      setShown(read(live));
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      // The filter field keeps its own undo.
      if ((event.target as HTMLElement).closest("input[type=text], input:not([type]), textarea")) return;
      event.preventDefault();
      restore(key === "y" || event.shiftKey ? "future" : "past");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const writeClip = (clip: string, next: ClipEdit | undefined) => {
    // The session of now (the character may have been created again since this render).
    const live = session();
    remember();
    const base = editsRef.current;
    const forModel = { ...(base.models[model] ?? {}) };
    if (next && Object.values(next.bones).some((keys) => keys.length)) forModel[clip] = next;
    else delete forModel[clip];
    const models = { ...base.models, [model]: forModel };
    if (!Object.keys(forModel).length) delete models[model];
    const written = { ...base, models };
    editsRef.current = written;
    setEdits(written);
    live?.setEdit(clip, next);
  };
  // The points of a bone of the shown clip as last written (the handle may have written since this render).
  const latestKeys = (bone: string): EditKey[] => (shown.clip ? (editsRef.current.models[model]?.[shown.clip]?.bones[bone] ?? []) : []);
  const writeBone = (bone: string, keys: EditKey[], clip = shown.clip) => {
    if (!clip) return;
    const bones = { ...(editsRef.current.models[model]?.[clip]?.bones ?? {}) };
    if (keys.length) bones[bone] = [...keys].sort((a, b) => a.t - b.t);
    else delete bones[bone];
    writeClip(clip, { bones });
  };

  // The 3D handle of the session: reads the turn of a bone now and writes a point of change at the current moment.
  useEffect(() => {
    const live = session();
    if (!live) return;
    const keysOf = (bone: string) => (live.clip ? (editsRef.current.models[model]?.[live.clip]?.bones[bone] ?? []) : []);
    const step = 1 / Math.max(1, live.fps);
    const looping = () => (live.clip ? isLoopingClip(live.clip) : true);
    const keyNow = (bone: string) => keysOf(bone).find((key) => Math.abs(key.t - live.time) < step / 2);
    const offsetNow = (bone: string): [number, number, number] => {
      const at = keyNow(bone);
      return at ? (at.p ?? [0, 0, 0]) : editOffsetAt(keysOf(bone), live.time, live.length, looping());
    };
    // One rebuild of the clip for all the points (the IK writes three at each move). A point keeps the move of the
    // bone at that moment (its turn alone is written), and the reverse.
    const writePoints = (points: [string, [number, number, number], [number, number, number] | undefined][]) => {
      const clip = live.clip;
      if (!clip) return;
      const t = round(live.time);
      const bones = { ...(editsRef.current.models[model]?.[clip]?.bones ?? {}) };
      for (const [bone, r, given] of points) {
        const keys = keysOf(bone);
        const p = given ?? (movesBone(keys) ? offsetNow(bone) : undefined);
        const others = keys.filter((key) => Math.abs(key.t - t) >= step / 2);
        const key: EditKey = p && p.some((v) => v !== 0) ? { t, r, p } : { t, r };
        bones[bone] = [...others, key].sort((x, y) => x.t - y.t);
      }
      writeClip(clip, { bones });
    };
    live.hooks = {
      // A bone without points of its own may still be turned by the model (a strike holding the idle's touch-ups,
      // see withStrikeHolds): its turn now is that one.
      current: (bone) => {
        const own = keysOf(bone);
        const clip = live.clip;
        const keys = !own.length && clip && instance?.editFor ? (instance.editFor(clip, editsRef.current.models[model]?.[clip])?.bones[bone] ?? []) : own;
        return keys.find((key) => Math.abs(key.t - live.time) < step / 2)?.r ?? editAnglesAt([...keys].sort((x, y) => x.t - y.t), live.time, live.length, looping());
      },
      write: (bone, r) => live.hooks?.writeMany([[bone, r]]),
      writeMany: (turns) => writePoints(turns.map(([bone, r]) => [bone, r, undefined])),
      offset: offsetNow,
      writeOffset: (bone, p) => writePoints([[bone, live.hooks!.current(bone), p]]),
    };
  });

  // The turn of the selected bone now, in degrees: the point at this moment, else between its neighbours.
  const now = snapped(shown.time);
  const keyHere = boneKeys.find((key) => Math.abs(key.t - now) < frameTime / 2);
  const anglesAt = (t: number): [number, number, number] => {
    const at = boneKeys.find((key) => Math.abs(key.t - t) < frameTime / 2);
    return at ? at.r : (editAnglesAt(boneKeys, t, shown.length, loop).map((v) => round(v, 1)) as [number, number, number]);
  };
  const angles = anglesAt(now);
  const turnBone = (axis: number, degrees: number, all?: [number, number, number]) => {
    const live = session();
    if (!live || !shown.selected) return;
    // Stopped first, on a frame: the point goes where the clip is now (not where the panel last saw it).
    live.playing = false;
    live.time = snapped(live.time);
    const t = live.time;
    const r: [number, number, number] = all ?? [...anglesAt(t)];
    if (!all) r[axis] = degrees;
    const keys = latestKeys(shown.selected);
    // The move of the point (body controller) is kept: only its turn is set.
    const p = keys.find((key) => Math.abs(key.t - t) < frameTime / 2)?.p;
    const others = keys.filter((key) => Math.abs(key.t - t) >= frameTime / 2);
    writeBone(shown.selected, [...others, p ? { t, r, p } : { t, r }]);
    setShown(read(live));
  };
  // A clip chosen in the list plays at once (the session of now: the character may have been created again).
  const pickClip = (clip: string) => {
    const live = session();
    if (!live) return;
    live.open(clip);
    live.playing = true;
    setShown(read(live));
  };
  const goTo = (t: number) => {
    if (!s) return;
    s.playing = false;
    s.time = Math.max(0, Math.min(t, shown.length));
    setShown(read(s));
  };
  const set = (changes: Partial<Pick<RetouchSession, "playing" | "speed" | "boneMode" | "showOriginal" | "showFingers" | "ik" | "look" | "body" | "selected">>) => {
    if (!s) return;
    Object.assign(s, changes);
    setShown(read(s));
  };

  const copy = (all: boolean) => {
    if (!copyTarget || copyTarget === model) return;
    const source = all ? modelEdits : shown.clip && clipEdit ? { [shown.clip]: clipEdit } : {};
    if (!Object.keys(source).length) return;
    const target = { ...(edits.models[copyTarget] ?? {}), ...structuredClone(source) };
    remember();
    const written = { ...edits, models: { ...edits.models, [copyTarget]: target } };
    editsRef.current = written;
    setEdits(written);
  };

  // The controller the selected bone may use instead of its rings (FK): IK of a hand or foot, look-at of the head,
  // the body.
  const controller = !shown.selected
    ? null
    : IK_ENDS.includes(shown.selected)
      ? {
          key: "ik" as const,
          on: shown.ik,
          label: "IK (flèches)",
          title: "IK : déplacer la main ou le pied avec les flèches, l'épaule et le coude (la hanche et le genou) suivent seuls ; FK : tourner l'os avec les cercles",
          hint: "Tirer une flèche déplace le membre et pose des points de changement ici (et sur les deux os au-dessus). La sphère rose (pôle) choisit le côté où plie le coude ou le genou.",
        }
      : LOOK_BONES.includes(shown.selected)
        ? {
            key: "look" as const,
            on: shown.look,
            label: "Regard (cible)",
            title: "Regard : une cible devant le visage, déplacée avec les flèches ; le cou et la tête se tournent vers elle",
            hint: "Tirer les flèches de la cible tourne le cou (40 %) et la tête (60 %) vers elle, avec des points de changement ici.",
          }
        : shown.selected === BODY_BONE
          ? {
              key: "body" as const,
              on: shown.body,
              label: "Corps (flèches)",
              title: "Corps : déplacer le bassin (et tout le corps au-dessus) avec les flèches",
              hint: "Tirer une flèche déplace le bassin et pose un point de changement ici (les pieds suivent : ils ne restent pas plantés).",
            }
          : null;
  const curlSide = handSide(shown.selected);

  // A point of change dragged along its row: it moves to another moment (snapped to the frames). Under 3 px it is a
  // click: the bone is chosen and the clip goes to the point.
  const keyDrag = useRef<{ bone: string; t: number; x: number; moved: boolean } | null>(null);
  const dragKeyTo = (event: React.PointerEvent<HTMLSpanElement>) => {
    const drag = keyDrag.current;
    if (!drag) return;
    if (!drag.moved && Math.abs(event.clientX - drag.x) < 3) return;
    drag.moved = true;
    const track = event.currentTarget.parentElement!.getBoundingClientRect();
    const t = snapped(Math.min(Math.max(((event.clientX - track.left) / track.width) * shown.length, 0), shown.length));
    const keys = latestKeys(drag.bone);
    // Never onto another point of the same bone.
    if (Math.abs(t - drag.t) < 1e-6 || keys.some((k) => Math.abs(k.t - t) < 1e-6)) return;
    writeBone(drag.bone, keys.map((k) => (Math.abs(k.t - drag.t) < 1e-6 ? { ...k, t } : k)));
    drag.t = t;
  };

  // Points of change of the clip, one row per bone under the time bar (on one row they covered each other).
  const keyRows = Object.entries(clipEdit?.bones ?? {}).filter(([, keys]) => keys.length > 0);
  const at = (t: number) => `calc(${(100 * t) / Math.max(shown.length, 1e-3)}% - 4px)`;

  return (
    <div className="fx-side appearance-side retouch-panel">
      <div className="appearance-row">
        Classe
        <select
          value={`${classId}/${camp}`}
          onChange={(e) => {
            const [nextClass, nextCamp] = e.target.value.split("/");
            setClass(nextClass as ClassId, Number(nextCamp));
          }}
        >
          {CLASS_LIST.map((c) => (
            <optgroup key={c.id} label={c.name}>
              {campNames.map((label, i) => (
                <option key={i} value={`${c.id}/${i}`}>
                  {c.name} · {label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="appearance-row">
        Modèle
        <select value={model} onChange={(e) => setModel(e.target.value)}>
          {Object.entries(CUSTOM_MODELS).map(([id, label]) => (
            <option key={id} value={`custom:${id}`}>
              {label}
              {edits.models[`custom:${id}`] ? " ✎" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="appearance-row">
        Animation
        <input type="search" placeholder="Filtrer (nom, usage, thème)" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div className="appearance-row">
        <label title="Les animations que la classe joue en jeu, rangées par thème ; sinon toute la bibliothèque">
          <input type="checkbox" checked={onlyUsed} onChange={(e) => setOnlyUsed(e.target.checked)} /> Seulement celles de la classe
        </label>
      </div>
      {/* The panel renders every 80 ms and React then puts the list back on the shown clip: a click selects on press
          but the change only fires on release, after it was undone. So the clip is taken on press. */}
      <select
        size={14}
        style={{ width: "100%" }}
        value={shown.clip ?? ""}
        onChange={(e) => pickClip(e.target.value)}
        onMouseDown={(e) => {
          const option = e.target as HTMLElement;
          if (option instanceof HTMLOptionElement && option.value !== shown.clip) pickClip(option.value);
        }}
      >
        {shownThemes.map((theme) => (
          <optgroup key={theme.theme} label={theme.theme}>
            {theme.clips.map(({ clip, uses }) => (
              <option key={clip} value={clip} title={uses.join(", ")}>
                {modelEdits[clip] ? "✎ " : ""}
                {uses.length ? `${uses.slice(0, 3).join(", ")}${uses.length > 3 ? ` +${uses.length - 3}` : ""} · ${clip}` : clip}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {shown.clip && (
        <>
          <h4>Lecture</h4>
          <div style={TOOLS}>
            <button onClick={() => set({ playing: !shown.playing })}>{shown.playing ? "⏸ Pause" : "▶ Lecture"}</button>
            <button title="Image précédente" onClick={() => goTo(snapped(shown.time) - frameTime)}>
              ◀
            </button>
            <button title="Image suivante" onClick={() => goTo(snapped(shown.time) + frameTime)}>
              ▶
            </button>
            <select value={shown.speed} onChange={(e) => set({ speed: Number(e.target.value) })} title="Vitesse de lecture">
              {SPEEDS.map((speed) => (
                <option key={speed} value={speed}>
                  ×{speed}
                </option>
              ))}
            </select>
          </div>
          <div style={{ position: "relative" }}>
            <input
              type="range"
              style={{ width: "100%" }}
              min={0}
              max={shown.length}
              step={frameTime}
              value={shown.time}
              onChange={(e) => goTo(Number(e.target.value))}
            />
          </div>
          {keyRows.length > 0 && (
            <div className="retouch-keys" title="Clic : aller à ce point (et choisir l'os) · glisser : le déplacer · clic droit : le supprimer">
              {keyRows.map(([bone, keys]) => (
                <div key={bone} className={`retouch-keys-row${bone === shown.selected ? " retouch-keys-selected" : ""}`}>
                  <button className="retouch-keys-bone" onClick={() => set({ selected: bone })} title={bone}>
                    {boneLabel(bone)}
                  </button>
                  <div className="retouch-keys-track">
                    <span className="retouch-keys-now" style={{ left: `${(100 * shown.time) / Math.max(shown.length, 1e-3)}%` }} />
                    {keys.map((key, i) => (
                      <span
                        // By rank, not by moment: the point keeps its element (and the pointer) while dragged.
                        key={i}
                        className="retouch-keys-point"
                        title={`${boneLabel(bone)} à ${key.t.toFixed(2)} s : ${key.r.map((v) => `${v.toFixed(0)}°`).join(" ")} (glisser : déplacer · clic droit : supprimer)`}
                        style={{ left: at(key.t) }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          keyDrag.current = { bone, t: key.t, x: e.clientX, moved: false };
                        }}
                        onPointerMove={dragKeyTo}
                        onPointerUp={() => {
                          const drag = keyDrag.current;
                          keyDrag.current = null;
                          if (!drag) return;
                          set({ selected: bone });
                          goTo(drag.t);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          writeBone(bone, latestKeys(bone).filter((k) => Math.abs(k.t - key.t) > 1e-6));
                        }}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="appearance-row">
            {shown.time.toFixed(2)} s / {shown.length.toFixed(2)} s · image {Math.round(shown.time * shown.fps)}
            {loop ? " · boucle" : ""}
          </div>
          <div className="appearance-row">
            <label>
              <input type="checkbox" checked={shown.boneMode} onChange={(e) => set({ boneMode: e.target.checked })} /> Mode os (double-clic sur un os)
            </label>
          </div>
          <div className="appearance-row">
            <label>
              <input type="checkbox" checked={shown.showFingers} onChange={(e) => set({ showFingers: e.target.checked })} /> Os des doigts
            </label>
          </div>
          <div className="appearance-row">
            <label>
              <input type="checkbox" checked={shown.showOriginal} onChange={(e) => set({ showOriginal: e.target.checked })} /> Voir l'original
            </label>
          </div>

          <h4>Os</h4>
          <div className="appearance-row">
            <select value={shown.selected ?? ""} onChange={(e) => set({ selected: e.target.value || null })}>
              <option value="">(aucun)</option>
              {(s?.bones ?? []).filter((bone) => shown.showFingers || !FINGER_BONES.test(bone.name) || bone.name === shown.selected).map((bone) => (
                <option key={bone.name} value={bone.name}>
                  {clipEdit?.bones[bone.name]?.length ? "✎ " : ""}
                  {bone.name}
                </option>
              ))}
            </select>
          </div>
          {shown.selected && controller && (
            <div className="appearance-row" title={controller.title}>
              Mode :
              <label>
                <input type="radio" checked={!controller.on} onChange={() => set({ [controller.key]: false })} /> FK (cercles)
              </label>
              <label>
                <input type="radio" checked={controller.on} onChange={() => set({ [controller.key]: true })} /> {controller.label}
              </label>
            </div>
          )}
          {curlSide && (
            <div className="appearance-row" title="Ferme les doigts de cette main à cet instant (0 % : tendus, 100 % : le poing), quoi que fasse l'animation : un point de changement sur chaque os des doigts">
              Fermer les doigts
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(shown.curl * 100)}
                disabled={shown.showOriginal}
                onChange={(e) => {
                  const live = session();
                  const amount = Number(e.target.value) / 100;
                  live?.curlFingers(curlSide, amount);
                  // (The bones take the new pose at the next frame: the slider keeps the value asked.)
                  if (live) setShown({ ...read(live), curl: amount });
                }}
              />
              {Math.round(shown.curl * 100)} %
            </div>
          )}
          {shown.selected && (
            <>
              <div className="appearance-row" title="Rotation ajoutée à l'animation, autour des axes de l'os">
                {AXES.map((axis, i) => `${axis} ${angles[i].toFixed(0)}°`).join("  ·  ")}
              </div>
              <div className="appearance-row">
                {keyHere ? "Point de changement à cet instant" : (controller?.on ? controller.hint : "Tirer un des trois cercles autour de l'os (dans la vue) pose un point de changement ici")}
              </div>
              {keyHere && (
                <button onClick={() => turnBone(0, 0, [0, 0, 0])} title="Ce point ne tourne plus l'os (sans le supprimer)">
                  Remettre ce point à zéro
                </button>
              )}
              {boneKeys.map((key) => (
                <div key={key.t} className="appearance-row">
                  <button onClick={() => goTo(key.t)}>{key.t.toFixed(2)} s</button>
                  <span>
                    {key.r.map((v) => `${v.toFixed(0)}°`).join(" ")}
                    {key.p ? ` · déplacé ${key.p.map((v) => v.toFixed(2)).join(" ")}` : ""}
                  </span>
                  <button onClick={() => writeBone(shown.selected!, latestKeys(shown.selected!).filter((k) => Math.abs(k.t - key.t) > 1e-6))}>Supprimer</button>
                </div>
              ))}
              {boneKeys.length > 0 && (
                <button onClick={() => writeBone(shown.selected!, [])}>Effacer les retouches de cet os</button>
              )}
            </>
          )}

          <h4>Copier vers un autre modèle</h4>
          <div className="appearance-row">
            <select value={copyTarget} onChange={(e) => setCopyTarget(e.target.value)}>
              <option value="">(modèle)</option>
              {Object.entries(CUSTOM_MODELS)
                .filter(([id]) => `custom:${id}` !== model)
                .map(([id, label]) => (
                  <option key={id} value={`custom:${id}`}>
                    {label}
                  </option>
                ))}
            </select>
          </div>
          <div className="appearance-row">
            <button style={{ flex: "none" }} disabled={!copyTarget || !clipEdit} onClick={() => copy(false)} title="Remplace les retouches de cette animation sur l'autre modèle">
              Cette animation
            </button>
            <button disabled={!copyTarget || !Object.keys(modelEdits).length} onClick={() => copy(true)} title="Toutes les animations retouchées de ce modèle">
              Toutes ses retouches
            </button>
          </div>
        </>
      )}

      <div className="appearance-row">
        <button disabled={!unsaved} onClick={onSave}>
          {unsaved ? "Enregistrer les retouches" : "Retouches enregistrées"}
        </button>
      </div>
    </div>
  );
}
