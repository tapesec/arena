// Géométrie de jeu d'une carte de l'éditeur (GameMap) : relief, décors qui bloquent le passage ou la vue (MapPlay.boxes),
// dessus des décors praticables (pont, pontons : MapPlay.walk), eau (zones) et zones de départ. Les mêmes calculs
// servent au serveur (déplacements, lignes de vue, bots) et au client (prédiction, brouillard de guerre, hauteur des
// personnages et des marques au sol).
import { decodeBase64, decodeGrids, mapHeight, MAP_ZONE, WALK_NONE, WALK_RESOLUTION, type GameMap, type MapBox, type MapGrids, type MapStart } from "./gameMap";

// Plus haute marche montée d'un pas (m) : au-delà, un dessus praticable (parapet, poteau) arrête comme un mur.
export const STEP_UP = 0.6;
// Hauteur des yeux au-dessus du sol (m), pour les lignes de vue.
export const SIGHT_EYE = 1.6;
// Pas d'échantillonnage du relief le long d'une ligne de vue (m).
const SIGHT_STEP = 1;
// Plus grand pas de déplacement d'un coup (m), sous le rayon d'un personnage : on ne traverse pas un mur fin.
const MAX_SUBSTEP = 0.2;
// Côté des cases du rangement des boîtes (m) : une requête ne regarde que les boîtes des cases qu'elle touche.
const BUCKET = 8;

export interface Point {
  x: number;
  z: number;
}

interface Box extends MapBox {
  cos: number;
  sin: number;
  // Distance du centre au coin le plus éloigné.
  reach: number;
}

export class MapGeometry {
  readonly size: number;
  readonly half: number;
  readonly starts: readonly MapStart[];
  readonly boxes: readonly Box[];
  private grids: MapGrids;
  // Dessus praticable de chaque case (WALK_RESOLUTION par mètre), NaN : aucun.
  private walk: Float32Array;
  private walkSide: number;
  private moveBuckets = new Map<number, Box[]>();
  // Numéro de requête : une boîte déjà vue par la requête en cours porte ce numéro (pas d'ensemble à allouer).
  private visit = 0;
  private visited = new Map<Box, number>();
  private found: Box[] = [];
  private sightBuckets = new Map<number, Box[]>();
  private bucketSide: number;

  constructor(map: GameMap) {
    this.size = map.size;
    this.half = map.size / 2;
    this.starts = map.starts;
    this.grids = decodeGrids(map);
    this.boxes = (map.play?.boxes ?? []).map((b) => ({
      ...b,
      cos: Math.cos(b.ry),
      sin: Math.sin(b.ry),
      reach: Math.hypot(Math.max(-b.minX, b.maxX), Math.max(-b.minZ, b.maxZ)),
    }));
    this.bucketSide = Math.ceil(map.size / BUCKET) + 1;
    for (const box of this.boxes) {
      if (box.move) this.addToBuckets(this.moveBuckets, box);
      if (box.sight) this.addToBuckets(this.sightBuckets, box);
    }
    this.walkSide = map.size * WALK_RESOLUTION;
    this.walk = new Float32Array(this.walkSide * this.walkSide).fill(NaN);
    for (const tile of map.play?.walk ?? []) {
      const raw = decodeBase64(tile.heights);
      const cm = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
      const ox = Math.round((tile.x + this.half) * WALK_RESOLUTION);
      const oz = Math.round((tile.z + this.half) * WALK_RESOLUTION);
      for (let j = 0; j < tile.depth; j++)
        for (let i = 0; i < tile.width; i++) {
          const v = cm[j * tile.width + i];
          const gx = ox + i;
          const gz = oz + j;
          if (v === WALK_NONE || gx < 0 || gz < 0 || gx >= this.walkSide || gz >= this.walkSide) continue;
          const k = gz * this.walkSide + gx;
          // Deux décors praticables qui se chevauchent : le plus haut.
          this.walk[k] = Number.isNaN(this.walk[k]) ? v / 100 : Math.max(this.walk[k], v / 100);
        }
    }
  }

  // Relief seul (m).
  height(x: number, z: number): number {
    return mapHeight(this.grids, x, z);
  }

  // Dessus d'un décor praticable en (x, z), ou null.
  walkTop(x: number, z: number): number | null {
    const ix = Math.floor((x + this.half) * WALK_RESOLUTION);
    const iz = Math.floor((z + this.half) * WALK_RESOLUTION);
    if (ix < 0 || iz < 0 || ix >= this.walkSide || iz >= this.walkSide) return null;
    const v = this.walk[iz * this.walkSide + ix];
    return Number.isNaN(v) ? null : v;
  }

  // Sol où se tiennent les pieds : le relief, ou le dessus d'un décor praticable s'il le dépasse.
  ground(x: number, z: number): number {
    const terrain = this.height(x, z);
    const top = this.walkTop(x, z);
    return top === null ? terrain : Math.max(terrain, top);
  }

  // Les pieds dans l'eau (peinte « Eau » dans l'éditeur) : pas sur un pont ni un ponton.
  water(x: number, z: number): boolean {
    const ix = Math.round(x + this.half);
    const iz = Math.round(z + this.half);
    const { side, zones } = this.grids;
    if (ix < 0 || iz < 0 || ix >= side || iz >= side || !(zones[iz * side + ix] & MAP_ZONE.water)) return false;
    const top = this.walkTop(x, z);
    return top === null || top < this.height(x, z) + 0.05;
  }

  // Un déplacement de « from » vers « to » d'un personnage (disque de rayon « radius ») : par petits pas, repoussé hors des
  // décors qui arrêtent le passage, arrêté par une marche trop haute (en glissant le long si possible), gardé dans la
  // carte.
  move(from: Point, to: Point, radius: number): Point {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(length / MAX_SUBSTEP));
    let x = from.x;
    let z = from.z;
    const limit = this.half - radius;
    for (let i = 0; i < steps; i++) {
      const feet = this.ground(x, z);
      const tries: [number, number][] = [
        [dx / steps, dz / steps],
        [dx / steps, 0],
        [0, dz / steps],
      ];
      for (const [sx, sz] of tries) {
        if (sx === 0 && sz === 0) continue;
        const pushed = this.pushOut({ x: x + sx, z: z + sz }, feet, radius);
        const nx = Math.min(limit, Math.max(-limit, pushed.x));
        const nz = Math.min(limit, Math.max(-limit, pushed.z));
        if (this.ground(nx, nz) - feet > STEP_UP) continue;
        x = nx;
        z = nz;
        break;
      }
    }
    return { x, z };
  }

  // Position repoussée hors des boîtes « move » qui croisent la hauteur du personnage (pieds à « feet »). Deux passes :
  // un coin entre deux murs repousse dans les deux sens.
  pushOut(pos: Point, feet: number, radius: number): Point {
    let { x, z } = pos;
    for (let pass = 0; pass < 2; pass++) {
      for (const o of this.near(this.moveBuckets, x, z, radius)) {
        if (o.top <= feet + 0.05 || o.bottom >= feet + SIGHT_EYE + 0.2) continue;
        const ox = x - o.x;
        const oz = z - o.z;
        if (ox * ox + oz * oz > (o.reach + radius) ** 2) continue;
        // Repère du décor (rotation de Babylon autour de y : x' = x cos - z sin, z' = x sin + z cos).
        const lx = ox * o.cos - oz * o.sin;
        const lz = ox * o.sin + oz * o.cos;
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
          const sides = [lx - o.minX, o.maxX - lx, lz - o.minZ, o.maxZ - lz];
          const nearest = sides.indexOf(Math.min(...sides));
          nx = nearest === 0 ? o.minX - radius : nearest === 1 ? o.maxX + radius : lx;
          nz = nearest === 2 ? o.minZ - radius : nearest === 3 ? o.maxZ + radius : lz;
        }
        x = o.x + nx * o.cos + nz * o.sin;
        z = o.z - nx * o.sin + nz * o.cos;
      }
    }
    return { x, z };
  }

  // Vrai si la position est dans une boîte « move » élargie de « margin », à hauteur d'un personnage posé à cet endroit
  // (sur le tablier d'un pont, pas dans la rivière dessous). Les parapets, eux, arrêtent par clearPath (marches).
  blocked(pos: Point, margin: number): boolean {
    const feet = this.ground(pos.x, pos.z);
    for (const o of this.near(this.moveBuckets, pos.x, pos.z, margin)) {
      if (o.top <= feet + 0.05 || o.bottom >= feet + SIGHT_EYE + 0.2) continue;
      const ox = pos.x - o.x;
      const oz = pos.z - o.z;
      const lx = ox * o.cos - oz * o.sin;
      const lz = ox * o.sin + oz * o.cos;
      if (lx >= o.minX - margin && lx <= o.maxX + margin && lz >= o.minZ - margin && lz <= o.maxZ + margin) return true;
    }
    return false;
  }

  // Vrai si un personnage de rayon « margin » va de a à b en ligne droite sans toucher de boîte « move » ni de marche
  // trop haute.
  clearPath(a: Point, b: Point, margin: number): boolean {
    const feet = Math.min(this.ground(a.x, a.z), this.ground(b.x, b.z));
    const head = Math.max(this.ground(a.x, a.z), this.ground(b.x, b.z)) + SIGHT_EYE + 0.2;
    for (const o of this.along(this.moveBuckets, a, b, margin)) {
      // Comme pushOut : seules les boîtes à hauteur du personnage gênent.
      if (o.top <= feet + 0.05 || o.bottom >= head) continue;
      if (segmentHitsBox(a, b, o, margin) !== null) return false;
    }
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    // Plus fin que les cases du dessus praticable (un parapet fait une case de large).
    const steps = Math.max(1, Math.ceil(length * WALK_RESOLUTION * 1.5));
    let previous = this.ground(a.x, a.z);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const g = this.ground(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (g - previous > STEP_UP) return false;
      previous = g;
    }
    return true;
  }

  // Ligne de vue entre deux personnages (yeux à SIGHT_EYE au-dessus de leur sol) : ni relief ni boîte « sight » entre les
  // deux.
  hasLineOfSight(a: Point, b: Point): boolean {
    const fromEye = this.ground(a.x, a.z) + SIGHT_EYE;
    const toEye = this.ground(b.x, b.z) + SIGHT_EYE;
    for (const o of this.along(this.sightBuckets, a, b, 0)) {
      const span = segmentHitsBox(a, b, o, 0);
      if (span === null) continue;
      // Hauteur du regard sur la traversée de la boîte (droite entre les yeux) : bloqué si elle croise la boîte.
      const y0 = fromEye + (toEye - fromEye) * span[0];
      const y1 = fromEye + (toEye - fromEye) * span[1];
      if (Math.min(y0, y1) <= o.top && Math.max(y0, y1) >= o.bottom) return false;
    }
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.floor(length / SIGHT_STEP);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      // Le sol, dessus des décors praticables compris : le tablier d'un pont cache ce qui est de l'autre côté.
      if (this.ground(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > fromEye + (toEye - fromEye) * t) return false;
    }
    return true;
  }

  // Haut de ce qui arrête le regard en (x, z) : le sol, ou le sommet d'un décor qui coupe la vue posé là (pour le
  // brouillard de guerre du client, qui lance des rayons case par case avec la même règle que hasLineOfSight).
  sightTop(x: number, z: number): number {
    const ground = this.ground(x, z);
    let top = ground;
    for (const o of this.near(this.sightBuckets, x, z, 0)) {
      if (o.top <= top || o.bottom >= ground + SIGHT_EYE + 0.2) continue;
      const ox = x - o.x;
      const oz = z - o.z;
      const lx = ox * o.cos - oz * o.sin;
      const lz = ox * o.sin + oz * o.cos;
      if (lx >= o.minX && lx <= o.maxX && lz >= o.minZ && lz <= o.maxZ) top = o.top;
    }
    return top;
  }

  private addToBuckets(buckets: Map<number, Box[]>, box: Box) {
    const [x0, z0] = this.bucketOf(box.x - box.reach, box.z - box.reach);
    const [x1, z1] = this.bucketOf(box.x + box.reach, box.z + box.reach);
    for (let bz = z0; bz <= z1; bz++)
      for (let bx = x0; bx <= x1; bx++) {
        const key = bz * this.bucketSide + bx;
        const list = buckets.get(key);
        if (list) list.push(box);
        else buckets.set(key, [box]);
      }
  }

  private bucketOf(x: number, z: number): [number, number] {
    return [this.bucketIndex(x), this.bucketIndex(z)];
  }

  private bucketIndex(v: number): number {
    return Math.max(0, Math.min(this.bucketSide - 1, Math.floor((v + this.half) / BUCKET)));
  }

  // Boîtes près de (x, z), à « margin » près.
  private near(buckets: Map<number, Box[]>, x: number, z: number, margin: number): Box[] {
    const [x0, z0] = this.bucketOf(x - margin, z - margin);
    const [x1, z1] = this.bucketOf(x + margin, z + margin);
    if (x0 === x1 && z0 === z1) return buckets.get(z0 * this.bucketSide + x0) ?? [];
    const out = new Set<Box>();
    for (let bz = z0; bz <= z1; bz++) for (let bx = x0; bx <= x1; bx++) for (const box of buckets.get(bz * this.bucketSide + bx) ?? []) out.add(box);
    return [...out];
  }

  // Boîtes des cases que traverse le segment (parcours de la grille des cases). Le tableau rendu est réutilisé : à lire
  // avant la requête suivante.
  private along(buckets: Map<number, Box[]>, a: Point, b: Point, margin: number): readonly Box[] {
    const out = this.found;
    out.length = 0;
    if (!buckets.size) return out;
    const visit = ++this.visit;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / (BUCKET / 2)));
    const pad = BUCKET / 2 + margin;
    let last = -1;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const x0 = this.bucketIndex(x - pad);
      const z0 = this.bucketIndex(z - pad);
      const x1 = this.bucketIndex(x + pad);
      const z1 = this.bucketIndex(z + pad);
      const key = ((z0 * this.bucketSide + x0) * this.bucketSide + z1) * this.bucketSide + x1;
      if (key === last) continue;
      last = key;
      for (let bz = z0; bz <= z1; bz++)
        for (let bx = x0; bx <= x1; bx++) {
          const list = buckets.get(bz * this.bucketSide + bx);
          if (!list) continue;
          for (const box of list) {
            if (this.visited.get(box) === visit) continue;
            this.visited.set(box, visit);
            out.push(box);
          }
        }
    }
    return out;
  }
}

// Traversée du segment a→b dans la boîte (élargie de « margin ») : bornes [t0, t1] du segment, ou null (méthode des
// « slabs » dans le repère de la boîte).
function segmentHitsBox(a: Point, b: Point, o: Box, margin: number): [number, number] | null {
  const ax = a.x - o.x;
  const az = a.z - o.z;
  const bx = b.x - o.x;
  const bz = b.z - o.z;
  // Rejet rapide : le segment passe loin de la boîte.
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 1e-12 ? Math.max(0, Math.min(1, -(ax * dx + az * dz) / lengthSq)) : 0;
  const px = ax + dx * t;
  const pz = az + dz * t;
  if (px * px + pz * pz > (o.reach + margin) ** 2) return null;
  // Repère de la boîte, puis méthode des « slabs » axe par axe.
  const lax = ax * o.cos - az * o.sin;
  const laz = ax * o.sin + az * o.cos;
  const ldx = bx * o.cos - bz * o.sin - lax;
  const ldz = bx * o.sin + bz * o.cos - laz;
  let tMin = 0;
  let tMax = 1;
  if (Math.abs(ldx) < 1e-9) {
    if (lax < o.minX - margin || lax > o.maxX + margin) return null;
  } else {
    const t1 = (o.minX - margin - lax) / ldx;
    const t2 = (o.maxX + margin - lax) / ldx;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin > tMax) return null;
  }
  if (Math.abs(ldz) < 1e-9) {
    if (laz < o.minZ - margin || laz > o.maxZ + margin) return null;
  } else {
    const t1 = (o.minZ - margin - laz) / ldz;
    const t2 = (o.maxZ + margin - laz) / ldz;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin > tMax) return null;
  }
  return [tMin, tMax];
}
