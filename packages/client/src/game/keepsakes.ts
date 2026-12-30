import type { Piece } from "./roundPieces";

// What a character keeps of itself once changed into a creature (see toadModel.ts), so that everyone still knows who it is:
// one sign by class and camp, taken from its silhouette (direction-artistique.md). Set on the top of the creature's head:
// (0, 0, 0) is where it sits, z ahead, sizes for a creature about 1.3 m wide. glow: what shines by itself.

export interface Keepsake {
  pieces: Piece[];
  glow?: Piece[];
}

const GOLD = "#f6c04a";
const CLOUD = "#ffffff";

// Little balls along a circle: a cloud halo, a fur collar.
function garland(count: number, radius: number, y: number, size: number, hex: string, tilt = 0): Piece[] {
  return Array.from({ length: count }, (_, i): Piece => {
    const angle = (i / count) * Math.PI * 2;
    const s = size * (i % 2 ? 0.85 : 1.1);
    return { at: [Math.sin(angle) * radius, y - Math.cos(angle) * radius * tilt, Math.cos(angle) * radius], size: [s, s * 0.85, s], hex };
  });
}

const KEEPSAKES: Record<string, Keepsake> = {
  // Bront: his mane of golden cumulus.
  "gardien-0": {
    pieces: [
      { at: [0, 0.16, 0.05], size: [0.62, 0.44, 0.52], hex: GOLD },
      { at: [-0.32, 0.08, 0], size: [0.42, 0.38, 0.44], hex: "#ffd778" },
      { at: [0.32, 0.08, 0], size: [0.42, 0.38, 0.44], hex: "#ffd778" },
      { at: [0.16, 0.36, -0.05], size: [0.42, 0.36, 0.4], hex: "#ffe39c" },
      { at: [-0.16, 0.32, -0.12], size: [0.36, 0.32, 0.36], hex: GOLD },
      { at: [0.3, 0.5, -0.16], size: [0.24, 0.22, 0.24], hex: "#ffe39c" },
      { at: [0, 0.12, -0.32], size: [0.5, 0.42, 0.4], hex: GOLD },
    ],
  },
  // Cirra: her tall bun of mauve cloud, and one of her planets.
  "arcaniste-0": {
    pieces: [
      { at: [0, 0.1, 0], size: [0.62, 0.4, 0.58], hex: "#b48ae0" },
      { at: [0.05, 0.36, -0.02], size: [0.5, 0.36, 0.48], hex: "#d9a2e8" },
      { at: [-0.05, 0.58, 0], size: [0.38, 0.32, 0.36], hex: "#b48ae0" },
      { at: [0.06, 0.77, 0], size: [0.26, 0.26, 0.26], hex: "#eebcf0" },
      { at: [0.17, 0.92, 0], size: [0.15, 0.17, 0.15], hex: "#d9a2e8" },
      { shape: "ring", at: [-0.45, 0.62, 0.1], size: [0.42, 0.3, 0.42], hex: GOLD, turn: [0.5, 0, 0.35] },
    ],
    glow: [{ at: [-0.45, 0.62, 0.1], size: [0.22, 0.22, 0.22], hex: "#ffc04d" }],
  },
  // The porcelain Blade: her conical hat and its red ribbons.
  "lame-0": {
    pieces: [
      { shape: "cone", at: [0, 0.2, 0], size: [1.15, 0.42, 1.15], hex: "#f0d79a" },
      { shape: "ring", at: [0, 0.01, 0], size: [1.2, 0.5, 1.2], hex: "#d8452f" },
      { at: [0, 0.42, 0], size: [0.13, 0.13, 0.13], hex: "#d8452f" },
      { at: [0.56, -0.12, -0.12], size: [0.1, 0.42, 0.14], hex: "#d8452f", turn: [0, 0, 0.3] },
      { at: [-0.56, -0.12, -0.12], size: [0.1, 0.42, 0.14], hex: "#d8452f", turn: [0, 0, -0.3] },
    ],
  },
  // Ambrose: his halo of cloud and his long white beard.
  "pretre-0": {
    pieces: [
      ...garland(11, 0.52, 0.2, 0.3, CLOUD, 0.1),
      { at: [0, -0.92, 0.68], size: [0.5, 0.3, 0.3], hex: CLOUD },
      { at: [-0.24, -0.86, 0.6], size: [0.3, 0.26, 0.26], hex: "#eef0f8" },
      { at: [0.24, -0.86, 0.6], size: [0.3, 0.26, 0.26], hex: "#eef0f8" },
      { at: [0, -1.08, 0.66], size: [0.34, 0.3, 0.26], hex: "#eef0f8" },
      { at: [0, -1.23, 0.66], size: [0.18, 0.24, 0.18], hex: CLOUD },
    ],
  },
  // Zahra: her turban, cream and sea green, and her big round glasses.
  "tireur-0": {
    pieces: [
      { at: [0, 0.14, 0], size: [0.78, 0.4, 0.74], hex: "#3f9c94" },
      { at: [0.06, 0.36, -0.06], size: [0.62, 0.36, 0.6], hex: "#ecdcb8" },
      { at: [-0.06, 0.54, -0.12], size: [0.42, 0.3, 0.42], hex: "#3f9c94" },
      { shape: "ring", at: [-0.2, 0.02, 0.44], size: [0.32, 0.4, 0.32], hex: "#8a5a34", turn: [1.45, 0, 0] },
      { shape: "ring", at: [0.2, 0.02, 0.44], size: [0.32, 0.4, 0.32], hex: "#8a5a34", turn: [1.45, 0, 0] },
    ],
    glow: [
      { at: [-0.2, 0.02, 0.43], size: [0.24, 0.24, 0.07], hex: "#ff9a3c" },
      { at: [0.2, 0.02, 0.43], size: [0.24, 0.24, 0.07], hex: "#ff9a3c" },
    ],
  },
  // Knave: his wide hat, its brim raised in two horns, and a jade band.
  "tireur-1": {
    pieces: [
      { at: [0, 0.06, 0], size: [1.2, 0.1, 0.86], hex: "#2b2833" },
      { at: [0, 0.26, -0.02], size: [0.56, 0.42, 0.52], hex: "#2b2833" },
      { at: [-0.62, 0.24, 0], size: [0.13, 0.46, 0.3], hex: "#2b2833", turn: [0, 0, 0.35] },
      { at: [0.62, 0.24, 0], size: [0.13, 0.46, 0.3], hex: "#2b2833", turn: [0, 0, -0.35] },
      { at: [0, -0.16, 0.5], size: [0.5, 0.24, 0.16], hex: "#7b2f5c" },
    ],
    glow: [{ shape: "ring", at: [0, 0.14, -0.02], size: [0.6, 0.6, 0.56], hex: "#5fe0a0" }],
  },
  // Jabal: his miner's helmet and its lamp, a fan of mirrors on each side.
  "batisseur-0": {
    pieces: [
      { at: [0, 0.14, 0], size: [0.74, 0.52, 0.76], hex: "#e59a2c" },
      { at: [0, 0.02, 0.06], size: [0.92, 0.09, 1], hex: "#c97f1e" },
      { at: [0, 0.28, 0], size: [0.12, 0.34, 0.74], hex: "#ffc257" },
      { shape: "tube", at: [0, 0.24, 0.38], size: [0.24, 0.12, 0.24], hex: "#7a4a2a", turn: [1.45, 0, 0] },
      ...[-1, 1].flatMap((side): Piece[] => [0, 1, 2].map((i): Piece => ({ at: [side * (0.56 + 0.13 * i), 0.5 - 0.14 * i, -0.16], size: [0.17, 0.62, 0.06], hex: i % 2 ? "#ffffff" : "#bfe0f2", turn: [0, 0, -side * (0.3 + 0.42 * i)] }))),
      { at: [0, -0.86, 0.66], size: [0.62, 0.2, 0.2], hex: "#2fb3b0" },
    ],
    glow: [{ at: [0, 0.24, 0.45], size: [0.17, 0.17, 0.08], hex: "#fff2b0" }],
  },
  // Tolla: the bell on her head, cracked.
  "necromancien-1": {
    pieces: [
      { shape: "tube", at: [0, 0.04, 0], size: [1.16, 0.1, 1.16], hex: "#9a5f33" },
      { shape: "cone", at: [0, 0.34, 0], size: [1, 0.72, 1], hex: "#c07a42" },
      { at: [0, 0.52, 0], size: [0.5, 0.36, 0.5], hex: "#c07a42" },
      { shape: "ring", at: [0, 0.2, 0], size: [0.92, 0.5, 0.92], hex: "#8a5028" },
      { shape: "ring", at: [0, 0.78, 0], size: [0.24, 0.3, 0.24], hex: "#8a5028", turn: [1.57, 0, 0] },
    ],
    glow: [
      { at: [0.2, 0.12, 0.47], size: [0.06, 0.22, 0.06], hex: "#b06cff", turn: [0, 0, 0.35] },
      { at: [0.15, 0.3, 0.37], size: [0.05, 0.2, 0.06], hex: "#b06cff", turn: [-0.5, 0, -0.35] },
    ],
  },
  // Gloam: his white crest, from the brow to the nape.
  "gardien-1": {
    pieces: [],
    glow: [0, 1, 2, 3, 4, 5].map((i): Piece => {
      const tall = 0.85 - Math.abs(i - 2) * 0.12;
      return { shape: "cone", at: [0, tall * 0.42 - 0.08 - i * 0.035, 0.24 - i * 0.18], size: [0.26, tall, 0.34], hex: i % 2 ? "#d3e4ff" : "#ffffff", turn: [0.3 - i * 0.24, 0, 0] };
    }),
  },
  // Vesper: her wide hat, its brim an eclipse.
  "arcaniste-1": {
    pieces: [
      { shape: "tube", at: [0, 0.05, 0], size: [1.12, 0.05, 1.12], hex: "#3b3050" },
      { shape: "cone", at: [0, 0.32, 0], size: [0.62, 0.56, 0.62], hex: "#4a3c66" },
      { shape: "cone", at: [0.1, 0.62, -0.1], size: [0.26, 0.34, 0.26], hex: "#4a3c66", turn: [-0.5, 0, -0.6] },
    ],
    glow: [
      { shape: "ring", at: [0, 0.05, 0], size: [1.2, 0.7, 1.2], hex: "#c56bff" },
      { shape: "ring", at: [0, 0.14, 0], size: [0.62, 0.6, 0.62], hex: "#8a4be0" },
    ],
  },
  // The Dusk's Blade: her long red ponytail and its band.
  "lame-1": {
    pieces: [{ shape: "tube", at: [0, 0.14, -0.1], size: [0.34, 0.18, 0.34], hex: "#2a1d26", turn: [-0.4, 0, 0] }],
    glow: [
      { at: [0, 0.42, -0.2], size: [0.52, 0.46, 0.52], hex: "#ff3348" },
      { at: [0.05, 0.46, -0.52], size: [0.46, 0.38, 0.52], hex: "#ff4757" },
      { at: [0.14, 0.3, -0.86], size: [0.38, 0.34, 0.5], hex: "#ff3348" },
      { at: [0.24, 0.06, -1.1], size: [0.28, 0.38, 0.36], hex: "#ff4757", turn: [0.6, 0, 0] },
      { at: [0.31, -0.22, -1.18], size: [0.16, 0.36, 0.2], hex: "#ff6a70", turn: [0.2, 0, 0] },
    ],
  },
  // Lull: the teal moon on his back, its strap and his collar of fur.
  "pretre-1": {
    pieces: [
      ...garland(9, 0.4, 0.04, 0.24, "#e8f0f4"),
      { shape: "ring", at: [0, 0.44, -0.24], size: [0.88, 1.3, 0.88], hex: "#5a3b28", turn: [0.3, 0, 1.1] },
    ],
    glow: [
      { at: [0, 0.44, -0.24], size: [0.8, 0.8, 0.8], hex: "#63d8bd" },
      { at: [0.16, 0.66, 0.05], size: [0.24, 0.2, 0.12], hex: "#3fae97", turn: [-0.7, 0.4, 0] },
      { at: [-0.18, 0.76, -0.12], size: [0.17, 0.1, 0.17], hex: "#3fae97" },
    ],
  },
};

export function keepsakeOf(classId: string, camp: number): Keepsake | undefined {
  return KEEPSAKES[`${classId}-${camp}`];
}
