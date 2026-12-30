// The name of each playable character, by class and camp (Dawn, Dusk): the same in every language (chosen on 2026-12-29,
// see direction-artistique.md, "Les noms"). A new character also needs its lines in game/announcerLines.ts. Read under
// Node too (scripts/deploy-assets.ts): no browser code here.
export const CHARACTER_NAMES: Readonly<Partial<Record<string, readonly [dawn: string, dusk: string]>>> = {
  gardien: ["Bront", "Gloam"],
  arcaniste: ["Cirra", "Vesper"],
  lame: ["Kasa", "Rue"],
  pretre: ["Ambrose", "Lull"],
  tireur: ["Zahra", "Knave"],
};

// Those the commentators have no lines for yet (one camp each): move them above once their voices are recorded.
export const UNVOICED_NAMES: Readonly<Partial<Record<string, string>>> = { batisseur: "Jabal", necromancien: "Tolla" };
