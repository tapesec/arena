// What the tabs « Objets 3D » and « Affichage 2D » of animation-lab.html share: the list of their pieces, and the first
// settings of the chosen one.
import type { EffectAnchor } from "./game/abilityAnimations";
import { EFFECT_ANCHORS } from "./game/abilityEffects";
import type { EffectStatus } from "./particleLab";

type Named = Record<string, { label: string }>;

export interface PieceListProps<Def> {
  ids: string[];
  defs: Record<string, Def>;
  selected: string;
  status: (id: string) => EffectStatus;
  onSelect: (id: string) => void;
  onNew: () => void;
}

// builtin: the pieces of the game; words: the button for a new one, and what one of the game is called.
export function PieceList({ ids, defs, selected, status, onSelect, onNew, builtin, words }: PieceListProps<{ label: string }> & { builtin: Named; words: { add: string; builtin: string } }) {
  return (
    <div className="lab-abilities">
      <button className="lab-ability lab-new" onClick={onNew}>
        <span>+ {words.add}</span>
      </button>
      {ids.map((id) => {
        const state = status(id);
        return (
          <button key={id} className={`lab-ability ${id === selected ? "lab-ability-selected" : ""}`} onClick={() => onSelect(id)}>
            <span>{defs[id]?.label ?? builtin[id]?.label ?? id}</span>
            <small>
              {state === "code" && words.builtin}
              {state === "saved" && (id in builtin ? `${words.builtin} · modifié` : "créé")}
              {state === "draft" && "modifications non enregistrées"}
              {state === "new" && "nouveau, pas encore enregistré"}
            </small>
          </button>
        );
      })}
    </div>
  );
}

export interface PieceEditorProps<Def> {
  id: string;
  def: Def;
  onChange: (def: Def) => void;
  anchor: EffectAnchor;
  onAnchor: (anchor: EffectAnchor) => void;
  canRevert: boolean;
  onRevert: () => void;
  canBackToStart: boolean;
  onBackToStart: () => void;
  onDuplicate: () => void;
  canDelete: boolean;
  onDelete: () => void;
  usedBy: string[];
}

// Its name, and what the preview hangs it on.
export function PieceIdentity(props: { id: string; label: string; onLabel: (label: string) => void; anchor: EffectAnchor; onAnchor: (anchor: EffectAnchor) => void }) {
  return (
    <div className="fx-group">
      <label className="fx-field">
        <span>Nom</span>
        <input type="text" value={props.label} onChange={(e) => props.onLabel(e.target.value)} />
      </label>
      <small className="lab-hint">Identifiant : {props.id} · aperçu rejoué en boucle</small>
      <label className="fx-field">
        <span>Aperçu accroché</span>
        <select value={props.anchor} onChange={(e) => props.onAnchor(e.target.value as EffectAnchor)}>
          {Object.entries(EFFECT_ANCHORS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
