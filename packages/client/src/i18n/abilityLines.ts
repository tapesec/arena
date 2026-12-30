import { currentLanguage } from "./language";
import { abilityDescription } from "./content";

// What an ability does in one short sentence, to compare those of a class side by side (catalogue of the lobby). The whole
// rule is in its description. The figures are those of shared/src/abilities.ts.
const LINES: Record<string, { fr: string; en: string }> = {
  powerStrike: { fr: "65 dégâts au contact.", en: "65 damage up close." },
  charge: { fr: "Fonce sur un ennemi et l'étourdit 3 s.", en: "Rushes an enemy and stuns them for 3 s." },
  shieldBash: { fr: "Étourdit 3 s. Revient deux fois plus vite s'il coupe une incantation.", en: "Stuns for 3 s. Back twice as fast if it stops a cast." },
  guard: { fr: "4 s : bloque les coups portés à ses alliés proches.", en: "4 s: blocks the blows aimed at nearby allies." },
  riposte: { fr: "Après un blocage au bouclier : 120 dégâts et désarme 4 s.", en: "After a shield block: 120 damage and disarms for 4 s." },
  batteringRam: { fr: "Projette à 13 m. Contre un obstacle, étourdit 3 s.", en: "Throws 13 m back. Against an obstacle, stuns for 3 s." },
  rift: { fr: "Ouvre une fissure de 12 m pendant 8 s : personne ne la traverse à pied.", en: "Opens a 12 m crack for 8 s: nobody crosses it on foot." },
  idol: { fr: "Les ennemis à 6 m frappent l'idole au lieu de vous, 4 s au plus.", en: "Enemies within 6 m strike the idol instead of you, for 4 s at most." },
  heal: { fr: "Rend 300 points de vie à un allié.", en: "Restores 300 health to an ally." },
  smite: { fr: "Trois éclairs de 120 dégâts. Le sort suivant est instantané.", en: "Three bolts of 120 damage. The next spell is instant." },
  lightStep: { fr: "Se téléporte à 8 m et laisse un halo qui soigne.", en: "Teleports 8 m away and leaves a healing halo." },
  holyShockwave: { fr: "Repousse les ennemis proches et coupe leurs sorts.", en: "Pushes nearby enemies back and stops their casts." },
  divineShield: { fr: "Absorbe 350 dégâts sur un allié, 6 s au plus.", en: "Absorbs 350 damage on an ally, for 6 s at most." },
  lightPillar: { fr: "Marque le sol, puis éclate : 250 dégâts et projette en l'air.", en: "Marks the ground, then bursts: 250 damage and throws into the air." },
  faithCall: { fr: "Tire aussitôt un allié jusqu'à soi, à 20 m au plus.", en: "Hauls an ally to you at once, from up to 20 m." },
  renew: { fr: "Rend 400 points de vie en 6 s. Instantané.", en: "Restores 400 health over 6 s. Instant." },
  firebolt: { fr: "250 dégâts après 1,5 s d'incantation.", en: "250 damage after a 1.5 s cast." },
  iceWall: { fr: "Dresse un mur de 10 m pendant 10 s, là où l'on vise.", en: "Raises a 10 m wall for 10 s, where you aim." },
  fireElementals: { fr: "Trois élémentaires harcèlent la cible pendant 10 s.", en: "Three elementals harass the target for 10 s." },
  frostNova: { fr: "Fige sur place les ennemis à 7 m, 8 s au plus.", en: "Roots enemies within 7 m, for 8 s at most." },
  mirrorImage: { fr: "Laisse une image 5 s : un second appui y ramène.", en: "Leaves an image for 5 s: press again to go back to it." },
  bubble: { fr: "Absorbe 350 dégâts sur soi, 5 s au plus. Instantanée.", en: "Absorbs 350 damage on yourself, for 5 s at most. Instant." },
  toad: { fr: "Change un ennemi en crapaud, 6 s ou jusqu'au moindre dégât.", en: "Turns an enemy into a toad, for 6 s or until any damage." },
  frostbolt: { fr: "150 dégâts et ralentit 4 s, après 1 s d'incantation.", en: "150 damage and a 4 s slow, after a 1 s cast." },
  lacerate: { fr: "70 dégâts et un saignement : 150 dégâts en 6 s, cumulable 3 fois.", en: "70 damage and a bleed: 150 damage over 6 s, stacks 3 times." },
  bite: { fr: "Boit vos saignements : 120 dégâts et 120 points de vie pour chacun.", en: "Drinks your bleeds: 120 damage and 120 health for each." },
  batSwarm: { fr: "Intouchable 1,5 s ; fait saigner ceux qu'elle traverse.", en: "Untouchable for 1.5 s; makes those you pass through bleed." },
  bloodMoon: { fr: "4 s : vos dégâts vous soignent de moitié, et vous courez plus vite.", en: "4 s: your damage heals you for half of it, and you run faster." },
  stalk: { fr: "Surgit dans le dos d'un ennemi qui saigne, à 15 m au plus.", en: "Comes out behind a bleeding enemy, up to 15 m away." },
  bloodPact: { fr: "Coûte 100 points de vie, ouvre un saignement à 15 m.", en: "Costs 100 health, opens a bleed from 15 m." },
  openWound: { fr: "100 dégâts ; la cible reçoit moitié moins de soins pendant 5 s.", en: "100 damage; the target receives half as much healing for 5 s." },
  bloodCall: { fr: "Tire jusqu'à soi un ennemi qui saigne, à 15 m au plus.", en: "Hauls a bleeding enemy to you, from up to 15 m." },
  thrownParasol: { fr: "Va à 12 m et revient : 100 dégâts à chaque passage, un Éclat par ennemi qui agit.", en: "Goes 12 m and comes back: 100 damage each way, a Glint for each enemy acting." },
  backlight: { fr: "Éblouit à 10 m : ni coup ni sort pendant 2 s, et coupe l'incantation.", en: "Dazzles from 10 m: no blow nor spell for 2 s, and stops the cast." },
  plantedParasol: { fr: "4 s : arrête les projectiles qui entrent à moins de 4 m de l'ombrelle.", en: "4 s: stops the projectiles that come within 4 m of the umbrella." },
  daybreak: { fr: "Dépense vos Éclats : 100 points de vie pour chacun.", en: "Spends your Glints: 100 health for each." },
  glassBead: { fr: "Trois billes de 40 dégâts à 25 m, même en courant. Chaque miroir qui voit la cible ajoute 60.", en: "Three beads of 40 damage from 25 m, even on the run. Each mirror that sees the target adds 60." },
  standingMirror: { fr: "Pose un miroir où l'on vise, 14 s. Deux à la fois ; un coup le casse.", en: "Stands a mirror where you aim, for 14 s. Two at once; one hit breaks it." },
  passage: { fr: "Échange votre place avec un de vos miroirs.", en: "Trades places with one of your mirrors." },
  highNoon: { fr: "Vos miroirs éclatent : 150 dégâts à 4 m autour, et ralentit 3 s.", en: "Your mirrors burst: 150 damage within 4 m, and a 3 s slow." },
  buckshot: { fr: "200 dégâts de près, 90 à 15 m. Même en courant.", en: "200 damage up close, 90 at 15 m. Even on the run." },
  contract: { fr: "Marque une proie 6 s, puis lui inflige 20 % des dégâts reçus de votre équipe.", en: "Marks a prey for 6 s, then deals it 20% of the damage your team did to it." },
  grapple: { fr: "Vous tire jusqu'à un allié ou un ennemi, à 15 m au plus.", en: "Pulls you to an ally or an enemy, up to 15 m away." },
  smokeBomb: { fr: "Nuage de 5 m, 4 s : cache les ennemis à qui vise de loin, pas les alliés.", en: "A 5 m cloud for 4 s: hides enemies from anyone aiming from afar, not allies." },
};

export function abilityLine(id: string): string {
  return LINES[id]?.[currentLanguage()] ?? abilityDescription(id);
}
