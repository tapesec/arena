import { ARENA, ARENA_SIZE, PLAYER_RADIUS, WATER_SLOW, hasClearPath, isInsideObstacle, touchesWall, wallBlocks, type MapGeometry, type Position, type WallLine } from "@arena/shared";

// Grille de navigation de la carte (cases bloquées, passages entre cases voisines) : la même pour toutes les salles,
// calculée une fois.
interface NavGrid {
  blocked: Uint8Array;
  // Par case, un bit par direction voisine (voir DIRECTIONS) : on y passe en ligne droite (ni décor, ni marche trop
  // haute comme un parapet de pont).
  links: Uint8Array;
  // Cases dans l'eau : plus chères à traverser (on y va moins vite), les bots préfèrent le pont et les gués.
  water: Uint8Array;
}
const WATER_COST = 1 / (1 - WATER_SLOW);
const DIRECTIONS: [number, number][] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];
// Une grille par géométrie de carte (les tests en changent).
const navGrids = new WeakMap<MapGeometry, NavGrid>();

// Taille d'une case de la grille de navigation, en mètres.
const CELL_SIZE = 1;

// Marge autour des obstacles : le rayon d'un personnage plus un peu de jeu.
const MARGIN = PLAYER_RADIUS + 0.3;

const SQRT2 = Math.SQRT2;

// Recherche de chemin A* sur une grille qui couvre l'arène.
// Une case est bloquée si son centre est dans un obstacle élargi de la marge.
export class Pathfinder {
  private readonly size = Math.round(ARENA_SIZE / CELL_SIZE);
  private readonly blocked: Uint8Array;
  private readonly links: Uint8Array;
  private readonly water: Uint8Array;
  // Tableaux de travail de l'A*, gardés d'une recherche à l'autre (un bot en relance plusieurs par seconde) : une case
  // n'est valable que si son tampon vaut la recherche en cours, ce qui évite de tout remettre à zéro.
  private readonly cost: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closedStamp: Uint32Array;
  private search = 0;
  private readonly open = new MinHeap();
  // The ice walls standing during the search under way (they come and go: not in the grid).
  private walls: readonly WallLine[] = [];
  // The cells they take, worked out once per set of walls.
  private walledCells = new Set<number>();

  constructor() {
    let grid = navGrids.get(ARENA);
    if (!grid) navGrids.set(ARENA, (grid = this.buildGrid()));
    this.blocked = grid.blocked;
    this.links = grid.links;
    this.water = grid.water;
    this.cost = new Float32Array(this.size * this.size);
    this.cameFrom = new Int32Array(this.size * this.size);
    this.stamp = new Uint32Array(this.size * this.size);
    this.closedStamp = new Uint32Array(this.size * this.size);
  }

  private buildGrid(): NavGrid {
    const n = this.size;
    const blocked = new Uint8Array(n * n);
    const links = new Uint8Array(n * n);
    const water = new Uint8Array(n * n);
    const limit = ARENA_SIZE / 2 - MARGIN;
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        const center = this.cellCenter(col, row);
        const outside = Math.abs(center.x) > limit || Math.abs(center.z) > limit;
        if (outside || isInsideObstacle(center, MARGIN)) blocked[row * n + col] = 1;
        if (ARENA.water(center.x, center.z)) water[row * n + col] = 1;
      }
    }
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) {
        const cell = row * n + col;
        if (blocked[cell]) continue;
        const from = this.cellCenter(col, row);
        DIRECTIONS.forEach(([dx, dz], bit) => {
          const x = col + dx;
          const z = row + dz;
          if (x < 0 || z < 0 || x >= n || z >= n || blocked[z * n + x]) return;
          if (hasClearPath(from, this.cellCenter(x, z), MARGIN)) links[cell] |= 1 << bit;
        });
      }
    return { blocked, links, water };
  }

  // Liste de points de passage jusqu'à la destination (sans le point de départ), ou null si impossible.
  // walls: the ice walls standing, gone round like the decor.
  findPath(from: Position, to: Position, walls: readonly WallLine[] = []): Position[] | null {
    if (walls !== this.walls) {
      this.walls = walls;
      this.walledCells = this.cellsUnder(walls);
    }
    // Tout droit si rien ne bloque et qu'on ne traverse pas d'eau (sinon l'A* cherche le pont ou un gué).
    if (this.clear(from, to) && waterLength(from, to) === 0) return [to];

    const start = this.nearestFreeCell(from);
    const goal = this.nearestFreeCell(to);
    if (start === null || goal === null) return null;

    const cells = this.aStar(start, goal);
    if (!cells) return this.clear(from, to) ? [to] : null;
    const points = cells.map((cell) => this.cellCenter(cell % this.size, Math.floor(cell / this.size)));
    // On termine sur la destination exacte si elle est accessible depuis la dernière case.
    if (this.clear(points[points.length - 1], to)) points.push(to);
    return this.smooth(from, points);
  }

  // Straight ahead, without decor nor ice wall in the way (a walker held against a wall is not in its own way).
  private clear(a: Position, b: Position): boolean {
    return !this.walls.some((wall) => wallBlocks(a, b, wall, PLAYER_RADIUS)) && hasClearPath(a, b, MARGIN);
  }

  // A cell an ice wall takes.
  private walled(col: number, row: number): boolean {
    return this.walledCells.size > 0 && this.walledCells.has(row * this.size + col);
  }

  private cellsUnder(walls: readonly WallLine[]): Set<number> {
    const cells = new Set<number>();
    for (const wall of walls) {
      const reach = wall.half + MARGIN + CELL_SIZE;
      const [col1, row1] = this.cellOf({ x: Math.min(wall.x1, wall.x2) - reach, z: Math.min(wall.z1, wall.z2) - reach });
      const [col2, row2] = this.cellOf({ x: Math.max(wall.x1, wall.x2) + reach, z: Math.max(wall.z1, wall.z2) + reach });
      for (let row = row1; row <= row2; row++)
        for (let col = col1; col <= col2; col++) if (touchesWall(this.cellCenter(col, row), wall, MARGIN)) cells.add(row * this.size + col);
    }
    return cells;
  }

  // No ice wall between two points.
  pastWalls(a: Position, b: Position, walls: readonly WallLine[]): boolean {
    return !walls.some((wall) => wallBlocks(a, b, wall, PLAYER_RADIUS));
  }

  private aStar(start: number, goal: number): number[] | null {
    const n = this.size;
    const { cost, cameFrom, stamp, closedStamp, open } = this;
    const search = ++this.search;
    open.clear();
    const gx = goal % n;
    const gz = Math.floor(goal / n);
    // Distance "octile" : exacte sur une grille à 8 directions sans obstacle.
    const heuristic = (cell: number) => {
      const dx = Math.abs((cell % n) - gx);
      const dz = Math.abs(Math.floor(cell / n) - gz);
      return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
    };

    cost[start] = 0;
    cameFrom[start] = -1;
    stamp[start] = search;
    open.push(start, heuristic(start));
    while (open.size > 0) {
      const current = open.pop();
      if (current === goal) return this.reconstruct(cameFrom, goal);
      if (closedStamp[current] === search) continue;
      closedStamp[current] = search;

      const cx = current % n;
      const cz = Math.floor(current / n);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          // Passage vers cette voisine (décors, marches : voir buildGrid).
          if (!(this.links[current] & (1 << ((dz + 1) * 3 + (dx + 1) - ((dz + 1) * 3 + (dx + 1) > 4 ? 1 : 0))))) continue;
          const x = cx + dx;
          const z = cz + dz;
          if (x < 0 || z < 0 || x >= n || z >= n) continue;
          const next = z * n + x;
          if (this.blocked[next] || closedStamp[next] === search || this.walled(x, z)) continue;
          // En diagonale, on ne coupe pas le coin d'un obstacle.
          if (dx !== 0 && dz !== 0 && (this.blocked[cz * n + x] || this.blocked[z * n + cx])) continue;

          const newCost = cost[current] + (dx !== 0 && dz !== 0 ? SQRT2 : 1) * (this.water[next] ? WATER_COST : 1);
          if (stamp[next] === search && newCost >= cost[next]) continue;
          stamp[next] = search;
          cost[next] = newCost;
          cameFrom[next] = current;
          open.push(next, newCost + heuristic(next));
        }
      }
    }
    return null;
  }

  private reconstruct(cameFrom: Int32Array, goal: number): number[] {
    const cells = [goal];
    let cell = goal;
    while (cameFrom[cell] !== -1) {
      cell = cameFrom[cell];
      cells.push(cell);
    }
    return cells.reverse();
  }

  // Lissage : depuis chaque point, on saute directement au point le plus lointain visible en ligne droite, sans traverser
  // plus d'eau que le chemin trouvé (le raccourci ne doit pas défaire le détour par le pont).
  private smooth(from: Position, points: Position[]): Position[] {
    const result: Position[] = [];
    let anchor = from;
    let index = 0;
    while (index < points.length) {
      let furthest = index;
      for (let j = points.length - 1; j > index; j--) {
        let wet = waterLength(anchor, points[index]);
        for (let k = index; k < j; k++) wet += waterLength(points[k], points[k + 1]);
        if (this.clear(anchor, points[j]) && waterLength(anchor, points[j]) <= wet + 0.5) {
          furthest = j;
          break;
        }
      }
      anchor = points[furthest];
      result.push(anchor);
      index = furthest + 1;
    }
    return result;
  }

  // Vrai si un bot peut se rendre à ce point : case libre reliée à ses voisines, hors de l'eau (destinations au hasard).
  reachable(pos: Position): boolean {
    const [col, row] = this.cellOf(pos);
    const cell = row * this.size + col;
    return !this.blocked[cell] && this.links[cell] !== 0 && !this.water[cell];
  }

  // Vrai si un bot peut se tenir à ce point, eau comprise (dans la carte, hors d'un obstacle).
  walkable(point: Position): boolean {
    const limit = ARENA_SIZE / 2 - 1;
    if (Math.abs(point.x) > limit || Math.abs(point.z) > limit) return false;
    const [col, row] = this.cellOf(point);
    const cell = row * this.size + col;
    return !this.blocked[cell] && this.links[cell] !== 0;
  }

  private cellCenter(col: number, row: number): Position {
    return { x: -ARENA_SIZE / 2 + (col + 0.5) * CELL_SIZE, z: -ARENA_SIZE / 2 + (row + 0.5) * CELL_SIZE };
  }

  private cellOf(pos: Position): [number, number] {
    const clampIndex = (v: number) => Math.min(this.size - 1, Math.max(0, Math.floor((v + ARENA_SIZE / 2) / CELL_SIZE)));
    return [clampIndex(pos.x), clampIndex(pos.z)];
  }

  // Case libre la plus proche (un personnage collé à un obstacle peut être sur une case bloquée).
  private nearestFreeCell(pos: Position): number | null {
    const [col, row] = this.cellOf(pos);
    // One it can walk straight to rather than one behind the corner of an ice wall.
    let behind: number | null = null;
    for (let radius = 0; radius < 6; radius++) {
      let best: number | null = null;
      let bestDist = Infinity;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const x = col + dx;
          const z = row + dz;
          if (x < 0 || z < 0 || x >= this.size || z >= this.size) continue;
          const cell = z * this.size + x;
          // Une case libre sans aucun passage vers ses voisines (îlot, haut d'un parapet) est un piège.
          if (this.blocked[cell] || !this.links[cell] || this.walled(x, z)) continue;
          const center = this.cellCenter(x, z);
          if (!this.pastWalls(pos, center, this.walls)) {
            behind ??= cell;
            continue;
          }
          const dist = Math.hypot(center.x - pos.x, center.z - pos.z);
          if (dist < bestDist) {
            bestDist = dist;
            best = cell;
          }
        }
      }
      if (best !== null) return best;
    }
    return behind;
  }
}

// Longueur (m) du segment a→b dans l'eau, mesurée tous les demi-mètres.
function waterLength(a: Position, b: Position): number {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(length / 0.5));
  let wet = 0;
  for (let i = 1; i <= steps; i++) {
    const t = (i - 0.5) / steps;
    if (ARENA.water(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) wet += length / steps;
  }
  return wet;
}

// File de priorité minimale (tas binaire) : donne toujours la case la plus prometteuse en premier.
class MinHeap {
  private items: number[] = [];
  private priorities: number[] = [];

  get size(): number {
    return this.items.length;
  }

  clear() {
    this.items.length = 0;
    this.priorities.length = 0;
  }

  push(item: number, priority: number) {
    this.items.push(item);
    this.priorities.push(priority);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.priorities[parent] <= this.priorities[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0];
    const lastItem = this.items.pop()!;
    const lastPriority = this.priorities.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.priorities[0] = lastPriority;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (left < this.items.length && this.priorities[left] < this.priorities[smallest]) smallest = left;
        if (right < this.items.length && this.priorities[right] < this.priorities[smallest]) smallest = right;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  // Échange par variables temporaires (la déstructuration alloue des tableaux, deux fois plus lente ici).
  private swap(a: number, b: number) {
    const item = this.items[a];
    this.items[a] = this.items[b];
    this.items[b] = item;
    const priority = this.priorities[a];
    this.priorities[a] = this.priorities[b];
    this.priorities[b] = priority;
  }
}
