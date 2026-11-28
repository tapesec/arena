// Berges de la rivière, différentes sur chaque rive (voir « Le lore de la nouvelle arène » dans gdd.md) :
// - l'Aube, une berge entretenue : une bande de sable clair, des roseaux et massettes au bord, des nénuphars sur l'eau,
//   des galets ;
// - le Crépuscule, une berge à l'abandon : de la terre sombre, des roseaux fanés, des souches et rondins moussus, du
//   bois flotté, des ossements, des champignons qui luisent.
// Tout se calcule sur la peinture du sol (cases de 25 cm) ; sans 3D : testé par riverBanks.test.ts.
import { GROUND_PAINT_RESOLUTION } from "@arena/shared";
import { BANK } from "./bankLighting";
import type { GroundPaintGrid, PaintRect } from "./groundPaint";
import { noise } from "./pathTrace";

// Distance (m) de chaque case au bord de l'eau : positive sur la terre (jusqu'à l'eau la plus proche), négative dans
// l'eau (jusqu'à la terre la plus proche). « water » : 1 pour une case d'eau. Parcours en largeur, 8 voisins.
export function shoreDistance(water: Uint8Array, side: number, maxCells = 24): Float32Array {
  const out = new Float32Array(water.length).fill(Infinity);
  for (const wet of [1, 0]) {
    // Sources : les cases de l'autre nature ; on mesure vers les cases « wet ».
    const dist = new Float32Array(water.length).fill(Infinity);
    let queue: number[] = [];
    for (let i = 0; i < water.length; i++)
      if (water[i] !== wet) {
        dist[i] = 0;
        queue.push(i);
      }
    for (let wave = 0; wave < maxCells && queue.length; wave++) {
      const next: number[] = [];
      for (const i of queue) {
        const ix = i % side;
        const iz = (i / side) | 0;
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dz) continue;
            const nx = ix + dx;
            const nz = iz + dz;
            if (nx < 0 || nz < 0 || nx >= side || nz >= side) continue;
            const j = nz * side + nx;
            if (water[j] !== wet) continue;
            const d = dist[i] + (dx && dz ? Math.SQRT2 : 1);
            if (d < dist[j] - 1e-6) {
              dist[j] = d;
              next.push(j);
            }
          }
      }
      queue = next;
    }
    const sign = wet ? -1 : 1;
    for (let i = 0; i < water.length; i++) if (water[i] === wet) out[i] = (sign * dist[i]) / GROUND_PAINT_RESOLUTION;
  }
  return out;
}

// Cases d'eau de la peinture (couche « flat-water » à plus de moitié).
export function waterCells(grid: GroundPaintGrid): Uint8Array {
  const layer = grid.layers.indexOf("flat-water");
  const out = new Uint8Array(grid.side * grid.side);
  if (layer < 0) return out;
  const plane = grid.mix[layer >> 2];
  for (let c = 0; c < out.length; c++) if (plane[c * 4 + (layer & 3)] > 127) out[c] = 1;
  return out;
}

// Sols qu'une berge ne recouvre pas : chemins, pavés, dalles (le pont et les chemins gardent leur bout).
const KEEP = ["flat-path", "flat-paving", "flat-stone"];

// Peint la bande de berge sur la terre, sur « width » m depuis l'eau (bord irrégulier) : sable à l'Aube, terre au
// Crépuscule. « banks » : rive de chaque case (computeBanks). Renvoie la zone touchée (null : rien).
export function paintBanks(grid: GroundPaintGrid, banks: Uint8Array, distance: Float32Array, width: number, seed: number): PaintRect | null {
  const sand = grid.layers.indexOf("flat-sand");
  const earth = grid.layers.indexOf("flat-earth");
  if (sand < 0 || earth < 0) return null;
  const keep = KEEP.map((id) => grid.layers.indexOf(id)).filter((i) => i >= 0);
  const water = grid.layers.indexOf("flat-water");
  const side = grid.side;
  const size = grid.size;
  let rect: PaintRect | null = null;
  const weights = new Array<number>(grid.layers.length);
  for (let c = 0; c < side * side; c++) {
    const d = distance[c];
    if (!(d > 0) || d > width + 1.5) continue;
    const ix = c % side;
    const iz = (c / side) | 0;
    const x = (ix + 0.5) / GROUND_PAINT_RESOLUTION - size / 2;
    const z = (iz + 0.5) / GROUND_PAINT_RESOLUTION - size / 2;
    for (let l = 0; l < weights.length; l++) weights[l] = grid.mix[l >> 2][c * 4 + (l & 3)];
    if (keep.reduce((sum, l) => sum + weights[l], 0) > 127) continue;
    // Écart au bord de la bande (négatif dedans), rendu irrégulier par le bruit ; fondu sur 75 cm.
    const e = d - width + 0.45 * noise(x, z, 1.8, seed) + 0.2 * noise(x, z, 0.6, seed + 1);
    const share = e <= 0 ? 1 : Math.max(0, 1 - e / 0.75);
    if (share <= 0) continue;
    const target = banks[c] === BANK.crepuscule ? earth : sand;
    // Le bord flou de l'eau garde sa part ; la berge remplace le reste.
    const wet = water >= 0 ? weights[water] : 0;
    const rest = 255 - wet;
    let total = 0;
    for (let l = 0; l < weights.length; l++) {
      if (l === water) continue;
      weights[l] = weights[l] * (1 - share) + (l === target ? rest * share : 0);
      total += weights[l];
    }
    // Les parts font 255 en tout : le reste de l'arrondi va à la berge.
    let others = wet;
    for (let l = 0; l < weights.length; l++) {
      if (l === water || l === target) continue;
      const w = Math.round((weights[l] * rest) / Math.max(1, total));
      grid.mix[l >> 2][c * 4 + (l & 3)] = w;
      others += w;
    }
    grid.mix[target >> 2][c * 4 + (target & 3)] = Math.max(0, 255 - others);
    rect = rect
      ? { x0: Math.min(rect.x0, ix), z0: Math.min(rect.z0, iz), x1: Math.max(rect.x1, ix + 1), z1: Math.max(rect.z1, iz + 1) }
      : { x0: ix, z0: iz, x1: ix + 1, z1: iz + 1 };
  }
  return rect;
}

// Décor de berge proposé (posé par l'éditeur : hauteur du sol, ou de l'eau pour « floats »).
export interface BankProp {
  asset: string;
  x: number;
  z: number;
  ry: number;
  scale: number;
  // Sur l'eau (nénuphars) : posé à la surface.
  floats?: boolean;
  // Assombri (roseaux fanés du Crépuscule) : MapObject.shade.
  shade?: number;
  // Rive (BANK.aube ou BANK.crepuscule).
  bank: number;
}

// Sortes de décors : où (distance au bord en m : positive sur la terre, négative dans l'eau), combien (chance par case de
// 25 cm), écart minimal entre deux décors de la même famille (m), taille.
interface PropKind {
  assets: string[];
  from: number;
  to: number;
  chance: number;
  spacing: number;
  scale: [number, number];
  floats?: boolean;
  shade?: number;
  // Touffes : nombre de pièces autour de chaque point choisi (au hasard entre les deux), dans ce rayon (m).
  clump?: [number, number];
  clumpRadius?: number;
  // Tronçons nus : un bruit à grande échelle laisse des bouts de berge sans cette sorte (seuil de -1, partout, à 1,
  // nulle part).
  gate?: number;
}

// Toutes les pièces posées sur les berges (pour ne pas en empiler en relançant l'habillage).
export const BANK_ASSETS = new Set<string>();

const AUBE: PropKind[] = [
  {
    assets: ["hf-nature/Cattail_Pond_01", "hf-nature/Reeds_Marsh_01"],
    from: -0.6,
    to: 0.3,
    chance: 0.025,
    spacing: 4,
    scale: [0.7, 1.25],
    clump: [2, 6],
    clumpRadius: 0.9,
    gate: -0.15,
  },
  {
    assets: ["hf-nature/LilyPad_Pond_01", "kk-hex/waterlily_A", "kk-hex/waterlily_B"],
    from: -2.5,
    to: -0.8,
    chance: 0.008,
    spacing: 5,
    scale: [0.8, 1.3],
    floats: true,
    clump: [1, 4],
    clumpRadius: 1.1,
    gate: 0,
  },
  {
    assets: ["hf-nature/Rock_Pebble_01", "hf-nature/Rock_Pebble_02", "hf-nature/Rock_Pebble_03"],
    from: 0.2,
    to: 1.4,
    chance: 0.006,
    spacing: 5,
    scale: [0.7, 1.4],
    clump: [1, 3],
    clumpRadius: 0.6,
  },
];
const CREPUSCULE: PropKind[] = [
  {
    assets: ["hf-nature/Reeds_Marsh_01"],
    from: -0.6,
    to: 0.3,
    chance: 0.025,
    spacing: 4.5,
    scale: [0.6, 1.1],
    shade: 0.45,
    clump: [2, 5],
    clumpRadius: 0.9,
    gate: -0.15,
  },
  { assets: ["hf-nature/Stump_Mossy_03", "hf-nature/Log_Mossy_03", "hf-harbor/Driftwood_Log_01"], from: 0.3, to: 1.6, chance: 0.0025, spacing: 9, scale: [0.8, 1.1] },
  { assets: ["hf-dungeon/Bones_Pile_01", "hf-dungeon/Skull_Single_01"], from: 0.2, to: 1.4, chance: 0.002, spacing: 10, scale: [0.9, 1.2] },
  { assets: ["hf-dungeon/Mushroom_Glow_01"], from: 0.4, to: 1.8, chance: 0.003, spacing: 7, scale: [0.8, 1.2] },
];

for (const kind of [...AUBE, ...CREPUSCULE]) for (const asset of kind.assets) BANK_ASSETS.add(asset);

// Décors des deux berges, reproductibles pour une graine donnée. « allowed(x, z) » : faux sur un chemin, près du pont,
// dans une zone de préparation…
export function bankProps(
  banks: Uint8Array,
  distance: Float32Array,
  side: number,
  size: number,
  seed: number,
  allowed: (x: number, z: number) => boolean,
): BankProp[] {
  let state = seed >>> 0 || 1;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  // Cases dans un ordre mélangé : les décors ne s'alignent pas sur le sens du parcours.
  const order: number[] = [];
  for (let c = 0; c < distance.length; c++) if (Math.abs(distance[c]) <= 2.6) order.push(c);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const placed = new Map<PropKind, { x: number; z: number }[]>();
  const out: BankProp[] = [];
  const cellAt = (x: number, z: number) => {
    const ix = Math.floor((x + size / 2) * GROUND_PAINT_RESOLUTION);
    const iz = Math.floor((z + size / 2) * GROUND_PAINT_RESOLUTION);
    return ix < 0 || iz < 0 || ix >= side || iz >= side ? -1 : iz * side + ix;
  };
  for (const c of order) {
    const d = distance[c];
    const ix = c % side;
    const iz = (c / side) | 0;
    const x = (ix + 0.5) / GROUND_PAINT_RESOLUTION - size / 2;
    const z = (iz + 0.5) / GROUND_PAINT_RESOLUTION - size / 2;
    // Rive de la case ; dans l'eau, celle de la berge la plus proche (repérée à un mètre près vers la terre).
    let bank = banks[c];
    if (bank === BANK.water) bank = nearestBank(banks, side, ix, iz);
    const kinds = bank === BANK.crepuscule ? CREPUSCULE : bank === BANK.aube ? AUBE : [];
    for (const [k, kind] of kinds.entries()) {
      if (d < kind.from || d > kind.to || random() >= kind.chance) continue;
      if (kind.gate !== undefined && noise(x, z, 9, seed + 31 * (k + 1) + bank) < kind.gate) continue;
      const list = placed.get(kind) ?? [];
      if (list.some((p) => Math.hypot(p.x - x, p.z - z) < kind.spacing)) continue;
      if (!allowed(x, z)) continue;
      list.push({ x, z });
      placed.set(kind, list);
      // Une touffe : la première pièce au point choisi, les autres serrées autour (toujours dans la bonne bande).
      const [low, high] = kind.clump ?? [1, 1];
      const count = low + Math.floor(random() * (high - low + 1));
      for (let m = 0; m < count; m++) {
        let px = x;
        let pz = z;
        if (m > 0) {
          const a = random() * Math.PI * 2;
          const r = (kind.clumpRadius ?? 0.8) * Math.sqrt(random());
          px = x + Math.cos(a) * r;
          pz = z + Math.sin(a) * r;
          const cell = cellAt(px, pz);
          if (cell < 0) continue;
          const pd = distance[cell];
          // Pas plus loin dans l'eau que la pièce centrale (sauf ce qui flotte) : un roseau ne se noie pas.
          const low = kind.floats ? kind.from - 0.3 : kind.from;
          if (!(pd >= low && pd <= kind.to + 0.3) || !allowed(px, pz)) continue;
        }
        out.push({
          asset: kind.assets[Math.floor(random() * kind.assets.length)],
          x: px,
          z: pz,
          ry: random() * Math.PI * 2,
          // Pièces du bord de la touffe un peu plus petites.
          scale: (kind.scale[0] + random() * (kind.scale[1] - kind.scale[0])) * (m === 0 ? 1 : 0.8 + 0.2 * random()),
          floats: kind.floats,
          shade: kind.shade,
          bank,
        });
      }
      break;
    }
  }
  return out;
}

// Rive de la terre la plus proche d'une case d'eau (en cherchant en anneaux jusqu'à 3 m).
function nearestBank(banks: Uint8Array, side: number, ix: number, iz: number): number {
  for (let r = 1; r <= 12; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = ix + dx;
        const nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= side || nz >= side) continue;
        const b = banks[nz * side + nx];
        if (b !== BANK.water) return b;
      }
  return BANK.water;
}
