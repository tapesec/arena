// Carte composée dans l'éditeur de carte (onglet « Carte » de animation-lab.html) : relief, peinture du sol, zones
// de départ et décors posés. Le même fichier sert au client (affichage) et au serveur (collisions, ligne de vue). Repère du jeu : x vers l'est, z vers le nord, y vers le haut ; la carte est un carré centré sur l'origine.
//
// La grille du relief a un point par mètre, de -size/2 à +size/2 sur les deux axes : (size + 1)²
// points, rangés ligne par ligne de z = -size/2 à +size/2, et dans chaque ligne de x = -size/2 à +size/2. La peinture du
// sol est plus fine (GROUND_PAINT_RESOLUTION cases par mètre, voir GroundPaint). Tout est stocké en base64 pour garder
// le fichier en JSON.

// Ce qu'un décor bloque : rien, le passage, la vue, ou les deux.
export type MapCollision = "none" | "move" | "sight" | "both";

export interface MapObject {
  // Identifiant unique dans la carte (sélection, groupes, annulation).
  id: string;
  // Pièce du catalogue des décors (« village/Wall_Plaster_Straight »).
  asset: string;
  x: number;
  y: number;
  z: number;
  // Rotation autour de la verticale (radians), et inclinaisons éventuelles (x puis z).
  ry: number;
  rx?: number;
  rz?: number;
  scale: number;
  collision: MapCollision;
  // Praticable : on marche dessus (marches, estrade), en montant les marches assez basses ; ses formes, et non sa
  // boîte de collision, arrêtent le passage.
  walkable?: boolean;
  // Luminosité (0 à 1, absente : 1) : couleurs de la pièce assombries d'autant (une même pièce plus sombre ici).
  shade?: number;
  // Tint: color "#rrggbb" multiplied to those of the piece (absent: its own colors), as the pale stone of the arena
  // turned to dark slate on the side of Dusk.
  tint?: string;
  // Lumière (lanterne, brasero) : couleur « #rrggbb » et rayon du halo au sol (m) ; plus visible du côté de la
  // nuit. Position de la lueur par rapport au décor (voir MapLight).
  light?: MapLight;
  // Flame that burns on the decor (a brazier): see MapFlame.
  flame?: MapFlame;
  // Pit under the decor (the great trapdoor of the arena): the ground is cut over this opening, centered on the
  // decor, "length" meters along its x axis and "width" across, for a decor at scale 1. One per map.
  // stairs: its steps, that go down from the -x end of the opening over its whole width (rise and tread of a step
  // in meters, at scale 1) and how many of them a character may walk down ("reach"); once the trapdoor is open, the
  // opening is entered by these stairs only, its other sides stop the passage.
  pit?: { length: number; width: number; stairs?: { rise: number; tread: number; reach: number } };
  // Leaf of a trapdoor: where it goes when the trapdoor opens, in meters along its own x and z axes, for a decor at
  // scale 1 (it slides there, and back when the trapdoor closes).
  slide?: { x: number; z: number };
  // Gate hauled up (the portcullis of a starting pen): how far it rises when the gates open, in meters, for a decor
  // at scale 1. cap: height (from its foot, at scale 1) above which a part of it is no longer shown as it rises (its
  // chains, wound in the beam they go into). Raised, it no longer stops the passage.
  lift?: { height: number; cap?: number };
  // Windlass of such a gate (its gantry): how many turns its turning part makes while the gates open (the mesh
  // named "…_Treuil" of the piece, around its own x axis).
  winch?: number;
  // Émetteur de particules posé sur le décor (fumée d'une cheminée, braises d'un brasero…), visible près du point
  // regardé. Position comme celle de la lumière.
  emitter?: MapEmitter;
  // Objets liés : ils se sélectionnent et se déplacent ensemble (une maison faite de pièces).
  group?: string;
}

// Outline of the platform of a sky arena, around the middle of the map: a stadium, two half circles of this radius
// whose centers are "stretch" meters from the middle, along the line of the two starts, joined by straight sides.
// Beyond it there is no ground: rock hangs under its edge.
export interface SkyPlatform {
  radius: number;
  stretch: number;
}

// Flame that burns on a decor, a small volume the shader brings to life (see flames.ts of the client): its color "#rrggbb", its width in meters for a decor at
// scale 1 (absent: 1; it is 1.7 times as tall), and the height of its foot above that of the decor, at scale 1 too
// (absent: nine tenths of the height of the decor).
export interface MapFlame {
  color: string;
  size?: number;
  height?: number;
}

export interface MapLight {
  color: string;
  radius: number;
  // Position de la lumière par rapport au pied du décor, dans ses axes (elle tourne avec lui), en mètres : x de côté,
  // height en hauteur (absente : près du sommet du décor), z vers l'avant.
  x?: number;
  height?: number;
  z?: number;
}

// Sortes d'émetteurs : fumée qui monte, braises qui s'envolent, feuilles mortes qui tombent, bruine d'une fontaine.
// "ashes": the glowing ashes of a big fire, more of them, that fly higher and drift away.
export const MAP_EMITTER_KINDS = ["smoke", "embers", "ashes", "leaves", "spray"] as const;
export type MapEmitterKind = (typeof MAP_EMITTER_KINDS)[number];

export interface MapEmitter {
  kind: MapEmitterKind;
  // Color "#rrggbb" of its particles (absent: those of the kind), as the violet ashes of the fires of Dusk.
  color?: string;
  // Position par rapport au pied du décor, dans ses axes, en mètres (comme MapLight ; height absente : son sommet).
  x?: number;
  height?: number;
  z?: number;
}

export interface MapStart {
  x: number;
  z: number;
  radius: number;
  // Nom du lieu (« Ville », « Camp de bûcherons »).
  name: string;
}

// Peinture du sol : des cases de 1 / GROUND_PAINT_RESOLUTION m (size × GROUND_PAINT_RESOLUTION par côté, rangées comme
// les grilles, la première au coin -size/2, -size/2), chacune avec un poids de 0 à 255 par couche (leur somme fait 255).
export const GROUND_PAINT_RESOLUTION = 4;
// Nombre de couches de la peinture (deux textures RGBA à l'affichage).
export const GROUND_PAINT_LAYERS = 8;
export interface GroundPaint {
  // Identifiants des couches, dans l'ordre des poids.
  layers: string[];
  // Poids, couche par couche (un plan de side² octets par couche), compressés (encodePaintWeights).
  data: string;
}

export interface GameMap {
  version: 2;
  name: string;
  // Côté du carré de jeu (m).
  size: number;
  // Relief : Int16 en centimètres.
  heights: string;
  // Peinture du sol.
  paint: GroundPaint;
  // Zones de départ ; les équipes en changent d'une partie à l'autre.
  starts: MapStart[];
  // Platform of a sky arena (absent: the whole square of the map): see SkyPlatform.
  skyPlatform?: SkyPlatform;
  // Volumes des sons d'ambiance, réglés dans l'éditeur (absents : 1).
  soundMix?: MapSoundMix;
  // Géométrie de jeu des décors, calculée par l'éditeur à chaque enregistrement (voir MapPlay) ; absente : aucun décor
  // ne bloque ni ne se marche dessus.
  play?: MapPlay;
  objects: MapObject[];
}

// Ce que le jeu (serveur et client) sait des décors sans leurs modèles 3D ni le catalogue de l'éditeur : les boîtes de
// ceux qui bloquent, et le dessus de ceux qui se marchent. Recalculé par l'éditeur à chaque enregistrement : un décor
// retouché dans le catalogue (taille, collision par défaut) ne change en jeu qu'après avoir enregistré la carte.
export interface MapPlay {
  boxes: MapBox[];
  walk: MapWalkTile[];
}

// Boîte d'un décor qui bloque : tournée de « ry » autour de la verticale (comme le décor), bornes dans son repère (déjà à
// sa taille), bas et haut dans le monde. « move » : arrête le passage ; « sight » : coupe la ligne de vue.
export interface MapBox {
  x: number;
  z: number;
  ry: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  bottom: number;
  top: number;
  move: boolean;
  sight: boolean;
}

// Dessus d'un décor praticable (marches, estrade…), relevé par l'éditeur en jetant des rayons vers le bas sur ses formes :
// une grille de WALK_RESOLUTION cases par mètre, de (x, z) (coin de la première case) sur width × depth cases, rangées
// ligne par ligne comme les autres grilles. Hauteurs Int16 en centimètres, en base64 ; WALK_NONE : rien à cet endroit.
// Une paroi (parapet, poteau) n'est qu'un dessus trop haut pour être monté d'un pas (STEP_UP).
export interface MapWalkTile {
  x: number;
  z: number;
  width: number;
  depth: number;
  heights: string;
}
export const WALK_RESOLUTION = 4;
export const WALK_NONE = -32768;

// Volumes de l'ambiance sonore : multiplicateurs du volume prévu (1 : inchangé, 0 : muet, 2 : double).
// "crowd": the spectators of a sky arena.
export const SOUND_MIX_KEYS = ["brazier", "crowd"] as const;
export type MapSoundMix = Partial<Record<(typeof SOUND_MIX_KEYS)[number], number>>;

// Nombre de points par côté des grilles.
export function gridSide(map: Pick<GameMap, "size">): number {
  return map.size + 1;
}

// Grilles décodées d'une carte, prêtes à interroger.
export interface MapGrids {
  side: number;
  half: number;
  heights: Float32Array;
}

export function decodeGrids(map: GameMap): MapGrids {
  const side = gridSide(map);
  const raw = decodeBase64(map.heights);
  const cm = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const heights = new Float32Array(cm.length);
  for (let i = 0; i < cm.length; i++) heights[i] = cm[i] / 100;
  return { side, half: map.size / 2, heights };
}

export function encodeHeights(heights: Float32Array): string {
  const cm = new Int16Array(heights.length);
  for (let i = 0; i < heights.length; i++) cm[i] = Math.max(-32768, Math.min(32767, Math.round(heights[i] * 100)));
  return encodeBase64(new Uint8Array(cm.buffer));
}

// Hauteur du sol en (x, z), interpolée entre les points de la grille (bord le plus proche hors de la carte).
export function mapHeight(grids: MapGrids, x: number, z: number): number {
  const { side, half, heights } = grids;
  const gx = Math.min(side - 1.001, Math.max(0, x + half));
  const gz = Math.min(side - 1.001, Math.max(0, z + half));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const h00 = heights[iz * side + ix];
  const h10 = heights[iz * side + ix + 1];
  const h01 = heights[(iz + 1) * side + ix];
  const h11 = heights[(iz + 1) * side + ix + 1];
  return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
}

// Texte du fichier de carte : JSON indenté, un objet par ligne (fichier lisible, différences claires dans git). Écrit par
// le bouton Enregistrer de l'éditeur.
export function formatGameMap(map: GameMap): string {
  const { objects, ...rest } = map;
  const head = JSON.stringify(rest, null, 2).replace(/\n}$/, "");
  const body = objects.map((o) => `    ${JSON.stringify(o)}`).join(",\n");
  return `${head},\n  "objects": [\n${body}${objects.length ? "\n" : ""}  ]\n}\n`;
}

// Poids de la peinture, couche par couche (plans de side² octets mis bout à bout), compressés (deflate) : une carte
// peinte tient en quelques dizaines de Ko. Asynchrone : compression native du navigateur et de Node.
export async function encodePaintWeights(planes: Uint8Array): Promise<string> {
  const stream = new Blob([planes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return encodeBase64(new Uint8Array(await new Response(stream).arrayBuffer()));
}

export async function decodePaintWeights(data: string, length: number): Promise<Uint8Array> {
  const bytes = decodeBase64(data);
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const planes = new Uint8Array(await new Response(stream).arrayBuffer());
  if (planes.length !== length) throw new Error(`peinture du sol : ${planes.length} poids au lieu de ${length}`);
  return planes;
}

// Base64 sans dépendance (navigateur et Node : atob et btoa existent dans les deux).
export function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
