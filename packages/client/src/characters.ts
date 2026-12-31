// The name of each playable character, by class and camp (Dawn, Dusk; none where the camp does not have the class): the same in every language (chosen on 2026-12-29,
// see direction-artistique.md, "Les noms"). A new character also needs its lines in game/announcerLines.ts. Read under
// Node too (scripts/deploy-assets.ts): no browser code here.
export const CHARACTER_NAMES: Readonly<Partial<Record<string, readonly [dawn: string | undefined, dusk: string | undefined]>>> = {
  gardien: ["Bront", "Gloam"],
  arcaniste: ["Cirra", "Vesper"],
  lame: ["Kasa", "Rue"],
  pretre: ["Ambrose", "Lull"],
  tireur: ["Zahra", "Knave"],
  batisseur: ["Jabal", undefined],
  necromancien: [undefined, "Tolla"],
};
