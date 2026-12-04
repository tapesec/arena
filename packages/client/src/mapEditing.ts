// Logique d'édition de la carte (onglet « Carte » de animation-lab.html), sans 3D : modifications annulables, ajout,
// duplication, copier-coller, groupes. Testée par mapEditing.test.ts.
import type { MapMusic, MapObject, MapSoundMix, MapStart, MapControl, ScatterRule } from "@arena/shared";

// Une modification d'un objet : son état avant et après (null : absent).
export interface Change {
  id: string;
  before: MapObject | null;
  after: MapObject | null;
}

// Entrée de l'historique : un lot de modifications d'objets, ou un coup de pinceau sur le sol (« paint », que le document
// ne connaît pas : il le rend à onPaint, côté « before » pour l'annuler, « after » pour le rétablir).
// Coups de pinceau gardés pour l'annulation.
const MAX_PAINT_UNDO = 100;

interface HistoryEntry {
  serial: number;
  changes: Change[];
  paint?: unknown;
}

// Objets de la carte, dans l'ordre du fichier, avec un historique d'annulation (peinture du sol comprise).
export class MapDocument {
  private objects = new Map<string, MapObject>();
  // Rang de chaque objet dans le fichier : un objet supprimé puis rendu (annulation) reprend sa place.
  private order = new Map<string, number>();
  private nextOrder = 0;
  // Chaque lot a un numéro unique : l'état de la carte est celui du dernier lot appliqué (0 : aucun).
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private nextObject = 1;
  private nextGroup = 1;
  private nextSerial = 1;
  private savedRevision = 0;

  // « unsaved » : les objets ne sont pas ceux du fichier enregistré (brouillon repris) ; le document est modifié dès le
  // départ, sans rien à annuler.
  constructor(
    objects: MapObject[],
    unsaved = false,
    private onPaint: (paint: unknown, side: "before" | "after") => void = () => {},
  ) {
    for (const object of objects) this.store(object);
    if (unsaved) this.savedRevision = -1;
  }

  private store(object: MapObject) {
    this.objects.set(object.id, object);
    if (!this.order.has(object.id)) this.order.set(object.id, this.nextOrder++);
    // Les prochains identifiants viennent après tous ceux déjà vus (y compris ceux d'un brouillon ou d'une annulation).
    this.nextObject = Math.max(this.nextObject, numberOf(object.id, "o") + 1);
    if (object.group) this.nextGroup = Math.max(this.nextGroup, numberOf(object.group, "g") + 1);
  }

  get(id: string): MapObject | undefined {
    return this.objects.get(id);
  }

  list(): MapObject[] {
    return [...this.objects.values()].sort((a, b) => this.order.get(a.id)! - this.order.get(b.id)!);
  }

  get size(): number {
    return this.objects.size;
  }

  // État de la carte : numéro du dernier lot appliqué (0 : aucun).
  get revision(): number {
    return this.undoStack[this.undoStack.length - 1]?.serial ?? 0;
  }

  get dirty(): boolean {
    return this.revision !== this.savedRevision;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  // Marque comme enregistré l'état « revision » (celui qui a été envoyé, même si des gestes ont suivi).
  markSaved(revision = this.revision) {
    this.savedRevision = revision;
  }

  newId(): string {
    return `o${this.nextObject++}`;
  }

  newGroup(): string {
    return `g${this.nextGroup++}`;
  }

  // Applique un lot de modifications (un geste de l'utilisateur) et le garde pour l'annulation. Renvoie les
  // modifications réellement faites (celles qui changent quelque chose).
  commit(changes: Change[]): Change[] {
    const real = changes.filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
    if (!real.length) return [];
    this.apply(real, "after");
    this.undoStack.push({ serial: this.nextSerial++, changes: real });
    this.redoStack = [];
    return real;
  }

  // Coup de pinceau (peinture du sol ou relief), déjà appliqué : gardé pour l'annulation, avec les objets qu'il a
  // déplacés (décors qui suivent le relief), appliqués ici. Renvoie ces modifications d'objets.
  commitPaint(paint: unknown, changes: Change[] = []): Change[] {
    const real = changes.filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
    this.apply(real, "after");
    this.undoStack.push({ serial: this.nextSerial++, changes: real, paint });
    this.redoStack = [];
    // Les coups de pinceau pèsent lourd (copies des cases) : seuls les derniers restent annulables.
    let painted = this.undoStack.filter((entry) => entry.paint).length;
    while (painted > MAX_PAINT_UNDO) {
      const oldest = this.undoStack.findIndex((entry) => entry.paint);
      this.undoStack.splice(0, oldest + 1);
      painted = this.undoStack.filter((entry) => entry.paint).length;
    }
    return real;
  }

  // Annule le dernier lot : renvoie les modifications inverses appliquées (pour mettre la scène à jour).
  undo(): Change[] {
    const entry = this.undoStack.pop();
    if (!entry) return [];
    if (entry.paint) this.onPaint(entry.paint, "before");
    this.apply(entry.changes, "before");
    this.redoStack.push(entry);
    return [...entry.changes].reverse().map((c) => ({ id: c.id, before: c.after, after: c.before }));
  }

  redo(): Change[] {
    const entry = this.redoStack.pop();
    if (!entry) return [];
    if (entry.paint) this.onPaint(entry.paint, "after");
    this.apply(entry.changes, "after");
    this.undoStack.push(entry);
    return entry.changes;
  }

  private apply(changes: Change[], side: "before" | "after") {
    const ordered = side === "after" ? changes : [...changes].reverse();
    for (const change of ordered) {
      const state = change[side];
      if (state) this.store(state);
      else this.objects.delete(change.id);
    }
  }

  // Modifications pour remplacer des objets existants par leur nouvel état.
  updates(next: MapObject[]): Change[] {
    return next.map((after) => ({ id: after.id, before: this.objects.get(after.id) ?? null, after }));
  }

  removals(ids: Iterable<string>): Change[] {
    return [...ids].flatMap((id) => {
      const before = this.objects.get(id);
      return before ? [{ id, before, after: null }] : [];
    });
  }

  // Copies d'objets (nouveaux identifiants ; chaque groupe copié devient un nouveau groupe), décalées de (dx, dz) et
  // passées par « place » (hauteur au sol…).
  copies(sources: MapObject[], dx: number, dz: number, place: (object: MapObject) => MapObject = (o) => o): MapObject[] {
    const groups = new Map<string, string>();
    // Une pièce copiée seule (sans le reste de son groupe) n'emporte pas de groupe.
    const members = new Map<string, number>();
    for (const source of sources) if (source.group) members.set(source.group, (members.get(source.group) ?? 0) + 1);
    return sources.map((source) => {
      const copy: MapObject = { ...source, id: this.newId(), x: round(source.x + dx), z: round(source.z + dz) };
      delete copy.group;
      if (source.group && members.get(source.group)! > 1) {
        if (!groups.has(source.group)) groups.set(source.group, this.newGroup());
        copy.group = groups.get(source.group);
      }
      return place(copy);
    });
  }

  // Objets sélectionnés par un clic : tout son groupe, ou lui seul (« alone », touche Alt).
  pickSelection(id: string, alone: boolean): string[] {
    const object = this.objects.get(id);
    if (!object) return [];
    if (alone || !object.group) return [id];
    return this.list()
      .filter((o) => o.group === object.group)
      .map((o) => o.id);
  }
}

// Numéro d'un identifiant de la forme <préfixe><nombre> (0 sinon).
function numberOf(id: string, prefix: string): number {
  const match = new RegExp(`^${prefix}(\\d+)$`).exec(id);
  return match ? Number(match[1]) : 0;
}

export const round = (v: number) => Math.round(v * 1000) / 1000;

// Centre (x, z) d'objets.
export function centerOf(objects: MapObject[]): { x: number; z: number } {
  if (!objects.length) return { x: 0, z: 0 };
  let x = 0;
  let z = 0;
  for (const o of objects) {
    x += o.x;
    z += o.z;
  }
  return { x: x / objects.length, z: z / objects.length };
}

// Brouillon d'édition gardé dans le navigateur (l'onglet Carte est démonté quand on en change) : il ne vaut que pour
// la carte enregistrée dont il est parti (même empreinte).
export interface MapDraft {
  base: string;
  objects: MapObject[];
  // Peinture du sol (GroundPaint.data), si elle a changé.
  paint?: string;
  // Relief (GameMap.heights), s'il a changé.
  heights?: string;
  // Niveau de l'eau, s'il a changé.
  waterLevel?: number;
  // Végétation dispersée, si elle a changé.
  scatter?: ScatterRule[];
  // Zones de préparation, si elles ont changé.
  starts?: MapStart[];
  // Zones de contrôle, si elles ont changé.
  control?: MapControl;
  // Musiques des rives, si elles ont changé.
  music?: MapMusic;
  // Volumes de l'ambiance sonore, s'ils ont changé.
  soundMix?: MapSoundMix;
}

// Empreinte courte de la carte enregistrée (objets et peinture du sol ; FNV-1a sur leur JSON).
export function fingerprint(objects: MapObject[], paint = ""): string {
  const text = JSON.stringify(objects) + paint;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length}-${(hash >>> 0).toString(16)}`;
}
