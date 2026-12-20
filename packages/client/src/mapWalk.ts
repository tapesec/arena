// Mode jeu de l'éditeur de carte : les décors qui bloquent le passage (collision « move » ou « both ») vus comme des
// boîtes tournées autour de la verticale, à la taille de la pièce du catalogue, et le personnage (un disque) repoussé
// hors de ces boîtes (les inclinaisons rx et rz, que rien ne règle aujourd'hui, ne sont pas prises en compte). Sans 3D : testé par mapWalk.test.ts.
import type { MapBox, MapObject, Position } from "@arena/shared";

// Rayon du personnage (m), celui du jeu, et hauteur au-dessus des pieds en deçà de laquelle un décor le gêne.
export const WALK_RADIUS = 0.5;
export const WALK_HEIGHT = 1.8;

export interface WalkObstacle {
  // Centre de l'ancre, rotation (cosinus et sinus de ry).
  x: number;
  z: number;
  cos: number;
  sin: number;
  // Boîte dans le repère de l'ancre, à la taille du décor (m).
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  // Bas et haut de la boîte dans le monde (m).
  bottom: number;
  top: number;
  // Distance du centre au coin le plus éloigné : au-delà, inutile de calculer.
  reach: number;
}

// A blocking part of a piece whose own box would block too much (the starting pen of the arena is open: its two side
// walls and its back wall): centre and turn in the frame of the piece, corners before the size of the decor.
export interface CollisionPart {
  x: number;
  z: number;
  ry: number;
  min: number[];
  max: number[];
}

// Boîtes du catalogue : coins min et max dans le repère de l'ancre, avant la taille du décor.
export type Bounds = (asset: string) => { min: number[]; max: number[]; parts?: CollisionPart[] } | undefined;

// Boxes of a decor that blocks the way or the view (see MapBox): the box of its piece at its size, or one per part when
// the piece lists them. None for a decor without collision, nor for a gate that lifts (MapObject.lift: the game opens
// it, see the 3v3 arena).
export function decorBoxes(object: MapObject, bounds: Bounds): MapBox[] {
  if (object.collision === "none" || object.lift) return [];
  const item = bounds(object.asset);
  if (!item) return [];
  const s = object.scale;
  const cos = Math.cos(object.ry);
  const sin = Math.sin(object.ry);
  const parts = item.parts ?? [{ x: 0, z: 0, ry: 0, min: item.min, max: item.max }];
  return parts.map((part) => ({
    // Rotation de Babylon autour de y : x local vers (cos, -sin), z local vers (sin, cos).
    x: object.x + (part.x * cos + part.z * sin) * s,
    z: object.z + (-part.x * sin + part.z * cos) * s,
    ry: object.ry + part.ry,
    minX: part.min[0] * s,
    maxX: part.max[0] * s,
    minZ: part.min[2] * s,
    maxZ: part.max[2] * s,
    bottom: object.y + part.min[1] * s,
    top: object.y + part.max[1] * s,
    move: object.collision === "move" || object.collision === "both",
    sight: object.collision === "sight" || object.collision === "both",
  }));
}

// lifting: the gates that lift instead (MapObject.lift), for the play mode of the editor, which shuts and opens them.
export function walkObstacles(objects: Iterable<MapObject>, bounds: Bounds, lifting = false): WalkObstacle[] {
  const obstacles: WalkObstacle[] = [];
  for (const object of objects) {
    // Un décor praticable arrête le passage par ses formes (voir MapPlayer), pas par sa boîte.
    if (object.walkable || !!object.lift !== lifting) continue;
    for (const box of decorBoxes(lifting ? { ...object, lift: undefined } : object, bounds)) {
      if (!box.move) continue;
      obstacles.push({
        x: box.x,
        z: box.z,
        cos: Math.cos(box.ry),
        sin: Math.sin(box.ry),
        minX: box.minX,
        maxX: box.maxX,
        minZ: box.minZ,
        maxZ: box.maxZ,
        bottom: box.bottom,
        top: box.top,
        reach: Math.hypot(Math.max(-box.minX, box.maxX), Math.max(-box.minZ, box.maxZ)),
      });
    }
  }
  return obstacles;
}

// Position du disque (rayon « radius ») repoussée hors des boîtes qui croisent la hauteur du personnage (pieds à
// « feet »). Deux passes : un coin entre deux murs repousse dans les deux sens.
export function pushOut(pos: Position, feet: number, obstacles: readonly WalkObstacle[], radius = WALK_RADIUS): Position {
  let { x, z } = pos;
  for (let pass = 0; pass < 2; pass++) {
    for (const o of obstacles) {
      if (o.top <= feet + 0.05 || o.bottom >= feet + WALK_HEIGHT) continue;
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz > (o.reach + radius) ** 2) continue;
      // Dans le repère de l'ancre (rotation de Babylon autour de y : x' = x cos + z sin, z' = -x sin + z cos).
      const lx = dx * o.cos - dz * o.sin;
      const lz = dx * o.sin + dz * o.cos;
      const cx = Math.min(o.maxX, Math.max(o.minX, lx));
      const cz = Math.min(o.maxZ, Math.max(o.minZ, lz));
      const ex = lx - cx;
      const ez = lz - cz;
      const distSq = ex * ex + ez * ez;
      if (distSq >= radius * radius) continue;
      let nx: number;
      let nz: number;
      if (distSq > 1e-9) {
        const dist = Math.sqrt(distSq);
        nx = cx + (ex / dist) * radius;
        nz = cz + (ez / dist) * radius;
      } else {
        // Centre dans la boîte : sortie par le côté le plus proche.
        const sides = [lx - o.minX, o.maxX - lx, lz - o.minZ, o.maxZ - lz];
        const nearest = sides.indexOf(Math.min(...sides));
        nx = nearest === 0 ? o.minX - radius : nearest === 1 ? o.maxX + radius : lx;
        nz = nearest === 2 ? o.minZ - radius : nearest === 3 ? o.maxZ + radius : lz;
      }
      // Retour dans le monde.
      x = o.x + nx * o.cos + nz * o.sin;
      z = o.z - nx * o.sin + nz * o.cos;
    }
  }
  return { x, z };
}
