// Mode jeu de l'éditeur de carte : les décors qui bloquent le passage (collision « move » ou « both ») vus comme des
// boîtes tournées autour de la verticale, à la taille de la pièce du catalogue, et le personnage (un disque) repoussé
// hors de ces boîtes (les inclinaisons rx et rz, que rien ne règle aujourd'hui, ne sont pas prises en compte). Sans 3D : testé par mapWalk.test.ts.
import type { MapObject, Position } from "@arena/shared";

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

// Boîtes du catalogue : coins min et max dans le repère de l'ancre, avant la taille du décor.
export type Bounds = (asset: string) => { min: number[]; max: number[] } | undefined;

export function walkObstacles(objects: Iterable<MapObject>, bounds: Bounds): WalkObstacle[] {
  const obstacles: WalkObstacle[] = [];
  for (const object of objects) {
    // Un décor praticable arrête le passage par ses formes (voir MapPlayer), pas par sa boîte.
    if (object.walkable || (object.collision !== "move" && object.collision !== "both")) continue;
    const box = bounds(object.asset);
    if (!box) continue;
    const s = object.scale;
    const [minX, minY, minZ] = box.min.map((v) => v * s);
    const [maxX, maxY, maxZ] = box.max.map((v) => v * s);
    obstacles.push({
      x: object.x,
      z: object.z,
      cos: Math.cos(object.ry),
      sin: Math.sin(object.ry),
      minX,
      maxX,
      minZ,
      maxZ,
      bottom: object.y + minY,
      top: object.y + maxY,
      reach: Math.hypot(Math.max(-minX, maxX), Math.max(-minZ, maxZ)),
    });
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
