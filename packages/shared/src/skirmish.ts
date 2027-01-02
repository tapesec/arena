// The 3v3 format (see gdd-3v3.md): two teams of three in the gladiator arena (maps/arene3v3.json), rounds to the
// death without objective, and the first bases of the progression (experience, a bar of four abilities to start with).
//
// A match: lobby (each player picks a camp and a class, bots hold the other places), loading, then rounds. A round:
// everyone back in the pen of their camp behind its gate, the shop (see shop.ts), the gates rise during a countdown, the
// fight; the team that eliminates the other wins the round. The match goes to the first team with four rounds.
import { getAbility, givesGlints, opensBleeds } from "./abilities";
import { MARKSMAN_SHOT_SPEED } from "./combat";
import { CLASSES, type ClassDef, type ClassId } from "./classes";
import type { StartZone } from "./match";
import type { Position } from "./movement";

export const SKIRMISH_TEAM_SIZE = 3;

// Classes whose rules are written but that nobody can pick yet, not ready to go online: neither the lobby
// nor the bots propose them. Take a class out of this list to release it. On the development servers (UNRELEASED=1: see the
// server's package.json and the client's vite.config.ts), they can be picked to try them.
declare const process: { env: Record<string, string | undefined> };
// (None for now: the Builder and the Necromancer, the last ones, were released on 2027-01-01.)
const HELD_BACK: readonly ClassId[] = [];
export const UNRELEASED_CLASSES: readonly ClassId[] = process.env.UNRELEASED === "1" ? [] : HELD_BACK;

// Classes one can play for now, in the order of the lobby.
export const SKIRMISH_CLASSES: ClassId[] = (["gardien", "pretre", "arcaniste", "lame", "tireur", "batisseur", "necromancien"] as ClassId[]).filter((id) => !UNRELEASED_CLASSES.includes(id));

// Abilities of a class that differ from one camp to the other (0: Dawn, 1: Dusk). A class listed here is only played
// in the camps that have a bar.
export const CAMP_ABILITIES: Partial<Record<ClassId, Partial<Record<number, string[]>>>> = {
  lame: { 0: ["thrust", "parasol", "sunstroke", "soar"], 1: ["lacerate", "bite", "batSwarm", "bloodMoon"] },
  tireur: { 0: ["glassBead", "standingMirror", "passage", "highNoon"], 1: ["buckshot", "contract", "grapple", "smokeBomb"] },
  batisseur: { 0: ["pillar", "tunnel", "thrownPickaxe", "dynamite"] },
  necromancien: { 1: ["net", "golem", "blight", "dread"] },
};

// What a character has of its own next to its class: the Nightrunner, sturdier than the Mirage, shoots less far.
const CAMP_STATS: Partial<Record<ClassId, Partial<Record<number, Partial<Pick<ClassDef, "maxHp" | "autoAttack">>>>>> = {
  tireur: { 1: { maxHp: 1150, autoAttack: { damage: 40, interval: 2, range: 15, speed: MARKSMAN_SHOT_SPEED } } },
};

// The bar of a player who has not composed theirs (choices provisional; three per class since 2026-12-19; Charge back in
// the place of Protective Leap for the Guardian on 2026-12-20, Light Step for the Priest; a fourth on 2026-12-20: Guard
// for the Guardian, Holy Shockwave for the Priest; the Arcanist on 2026-12-20: Fireball, Ice Wall, Fire Elementals,
// and Frost Nova made instant).
export const STARTER_ABILITIES: Partial<Record<ClassId, string[]>> = {
  gardien: ["powerStrike", "charge", "shieldBash", "guard"],
  pretre: ["heal", "smite", "lightStep", "holyShockwave"],
  arcaniste: ["firebolt", "iceWall", "fireElementals", "frostNova"],
};

// The other abilities a player may put on this bar, on top of the starter ones (decided on 2026-12-29: four free picks,
// everything open). By class, or by class and camp ("lame-0").
const MORE_ABILITIES: Record<string, string[]> = {
  gardien: ["riposte", "batteringRam", "rift", "idol"],
  pretre: ["divineShield", "lightPillar", "faithCall", "renew"],
  arcaniste: ["frostbolt", "mirrorImage", "bubble", "toad"],
  "lame-0": ["thrownParasol", "backlight", "plantedParasol", "daybreak"],
  "lame-1": ["stalk", "bloodPact", "openWound", "bloodCall"],
  "tireur-0": ["vanish", "stunBead", "veilLeap", "ricochet", "sandTornado"],
  "tireur-1": ["poisonBolt", "handsUp", "gunButt", "wolfTrap", "thievingRaven"],
  "batisseur-0": ["ballista", "heavyBlow", "minecart", "cigarPuff", "tremor"],
  "necromancien-1": ["baleBolt", "consumption", "raiseDead", "baleLink"],
};

export const BAR_SIZE = 4;

// The class can be played in this camp.
export function isSkirmishClass(id: string, team: number): id is ClassId {
  if (!(SKIRMISH_CLASSES as string[]).includes(id)) return false;
  const byCamp = CAMP_ABILITIES[id as ClassId];
  return !byCamp || !!byCamp[team];
}

// The classes of a camp, in the order of the lobby.
export function skirmishClasses(team: number): ClassId[] {
  return SKIRMISH_CLASSES.filter((id) => isSkirmishClass(id, team));
}

export function starterAbilities(classId: ClassId, team: number): string[] {
  return CAMP_ABILITIES[classId]?.[team] ?? STARTER_ABILITIES[classId] ?? CLASSES[classId].abilities;
}

// Everything the player can choose from, the starter bar first.
export function skirmishCatalogue(classId: ClassId, team: number): string[] {
  return [...starterAbilities(classId, team), ...(MORE_ABILITIES[classId] ?? []), ...(MORE_ABILITIES[`${classId}-${team}`] ?? [])];
}

// A bar as asked by a player: four different abilities of the catalogue, or null.
export function validBar(bar: unknown, classId: ClassId, team: number): string[] | null {
  if (!Array.isArray(bar) || bar.length !== BAR_SIZE || new Set(bar).size !== BAR_SIZE) return null;
  const catalogue = skirmishCatalogue(classId, team);
  return bar.every((id) => catalogue.includes(id)) ? (bar as string[]) : null;
}

// The abilities of this bar that would never go off: they ask for a bleed or for a Glint, and nothing on it gives one.
// The lobby says so, without forbidding it (decided on 2026-12-29).
export function idleAbilities(bar: readonly string[]): { bleed: string[]; glint: string[] } {
  const abilities = bar.map((id) => getAbility(id));
  return {
    bleed: abilities.some(opensBleeds) ? [] : bar.filter((id) => getAbility(id)?.needsBleed),
    glint: abilities.some(givesGlints) ? [] : bar.filter((id) => getAbility(id)?.needsGlint),
  };
}

// The bars a player composed, one per class and camp (the starter bar where there is none).
export type SkirmishBars = Record<string, string[]>;
export const barKey = (classId: string, team: number) => `${classId}-${team}`;

// Sent by a client, or read from its storage: only what is valid today is kept.
export function cleanBars(raw: unknown): SkirmishBars {
  const bars: SkirmishBars = {};
  if (!raw || typeof raw !== "object") return bars;
  for (const team of [0, 1]) {
    for (const classId of skirmishClasses(team)) {
      const key = barKey(classId, team);
      const bar = validBar((raw as Record<string, unknown>)[key], classId, team);
      if (bar) bars[key] = [...bar];
    }
  }
  return bars;
}

// The bars prepared for the bots, by class and camp, on top of the starter one: between them, they bring out every
// ability of the catalogue. Each was measured between bots (gdd-3v3.md, "Choisir ses compétences"): none too weak nor too
// strong next to the starter bar. Measure again before changing one.
const PREPARED_BARS: Record<string, string[][]> = {
  gardien: [
    ["powerStrike", "charge", "shieldBash", "rift"],
    ["powerStrike", "charge", "shieldBash", "batteringRam"],
    ["charge", "riposte", "idol", "guard"],
  ],
  pretre: [
    ["heal", "smite", "renew", "faithCall"],
    ["heal", "lightPillar", "divineShield", "lightStep"],
    ["heal", "smite", "faithCall", "divineShield"],
  ],
  arcaniste: [
    ["firebolt", "iceWall", "frostNova", "toad"],
    ["firebolt", "frostbolt", "iceWall", "mirrorImage"],
    ["firebolt", "iceWall", "fireElementals", "bubble"],
  ],
  "lame-0": [
    ["thrust", "parasol", "sunstroke", "plantedParasol"],
    ["thrust", "thrownParasol", "sunstroke", "soar"],
    ["thrust", "backlight", "sunstroke", "daybreak"],
  ],
  "lame-1": [
    ["lacerate", "bite", "batSwarm", "stalk"],
    ["lacerate", "bite", "batSwarm", "bloodPact"],
    ["lacerate", "openWound", "batSwarm", "bloodCall"],
  ],
  "tireur-0": [
    ["glassBead", "ricochet", "stunBead", "veilLeap"],
    ["glassBead", "standingMirror", "highNoon", "vanish"],
    ["glassBead", "ricochet", "sandTornado", "veilLeap"],
  ],
  "tireur-1": [
    ["buckshot", "contract", "grapple", "poisonBolt"],
    ["buckshot", "handsUp", "gunButt", "wolfTrap"],
    ["buckshot", "contract", "thievingRaven", "smokeBomb"],
  ],
  "batisseur-0": [
    ["pillar", "heavyBlow", "tremor", "dynamite"],
    ["pillar", "heavyBlow", "ballista", "cigarPuff"],
    ["heavyBlow", "minecart", "tunnel", "tremor"],
  ],
  "necromancien-1": [
    ["baleBolt", "blight", "golem", "dread"],
    ["baleBolt", "blight", "consumption", "net"],
    ["baleBolt", "net", "raiseDead", "baleLink"],
  ],
};

// Every bar a bot may play, the starter one first.
export function botBars(classId: ClassId, team: number): string[][] {
  return [starterAbilities(classId, team), ...(PREPARED_BARS[classId] ?? []), ...(PREPARED_BARS[barKey(classId, team)] ?? [])];
}

// The bars of the bots for one match: one drawn for each class and camp.
export function drawBotBars(random: () => number = Math.random): SkirmishBars {
  const drawn: SkirmishBars = {};
  for (const team of [0, 1]) {
    for (const classId of skirmishClasses(team)) {
      const bars = botBars(classId, team);
      drawn[barKey(classId, team)] = bars[Math.floor(random() * bars.length)];
    }
  }
  return drawn;
}

// The class as it is played in the 3v3 format: its bar is the one the player composed, or the starter one. The server
// only lets a player use what is on this bar.
export function skirmishClass(classId: ClassId, team: number, bar?: readonly string[] | null): ClassDef {
  return { ...CLASSES[classId], ...CAMP_STATS[classId]?.[team], abilities: validBar(bar, classId, team) ?? starterAbilities(classId, team), unlockable: [] };
}

// The bar in the synchronised state: its abilities in one text ("": the starter bar).
export const writeBar = (bar: readonly string[] | undefined) => bar?.join(",") ?? "";
export const readBar = (text: string | undefined) => (text ? text.split(",") : null);

export const SKIRMISH = {
  // Lobby: it lasts at most this long (seconds); a newcomer always gets at least lobbyJoin to choose; the match starts
  // as soon as every player there is ready.
  lobby: 45,
  lobbyJoin: 15,
  // First round, the opening (seconds): the camera over the arena, the announcer's welcome starting with it (it ends
  // with the countdown). No shop: one fights first, and the money is kept for the next round.
  intro: 7,
  // Every other round begins with the shop in the pen, the gates down. Skipped as soon as every player is ready. Longer the
  // first time; shopEnter: while the merchant comes in, before its clock starts.
  shop: 10,
  firstShop: 15,
  shopEnter: 1,
  // Countdown before the fight, as the gates rise: 3, 2, 1.
  countdown: 3,
  // Once the fight has started, the gates come down as soon as nobody alive is left in a pen; who has not left by
  // exitGrace seconds is walked out, to exitBeyond meters past the gate.
  exitGrace: 3,
  exitBeyond: 3,
  // After the last elimination of a round: its result stays on screen this long, the gates come down.
  roundEnd: 4,
  // Rounds needed to win the match.
  rounds: 4,
  // A round lasts at most this long (seconds); then the play zone shrinks to the centre in shrinkSeconds, from
  // shrinkFrom meters, hurting whoever stays outside (percent of their life per second).
  roundSeconds: 120,
  shrinkSeconds: 30,
  shrinkFrom: 24,
  shrinkDamagePercent: 10,
  // Experience at the end of a match.
  xpWin: 100,
  xpLoss: 40,
} as const;

// How long the shop of this round stays open (seconds; 0: there is none), its clock started.
export const shopSeconds = (round: number): number => (round <= 1 ? 0 : round === 2 ? SKIRMISH.firstShop : SKIRMISH.shop);

// --- Difficulty of the bots (decided 2026-12-20, the same on both sides since 2027-01-02) ---
// Each player has a skill from 0 (the clumsiest bots) to 1 (the bots at their best). By default ("auto") it
// follows their results: a lost match lowers it, a won one raises it, by small steps, kept by the browser. In the
// lobby the host may instead pick a fixed level. All the bots of a match, allies and opponents, play at the same skill:
// the level picked, or the mean of the adaptive skills of its players.
export type SkirmishDifficulty = "auto" | "easy" | "normal" | "hard";
export const SKIRMISH_DIFFICULTIES: readonly SkirmishDifficulty[] = ["auto", "easy", "normal", "hard"];

export const SKIRMISH_SKILL = {
  // Where a new player starts.
  start: 0.3,
  // Steps after a match: losing lowers it more than winning raises it, so that a player who loses often soon meets
  // opponents they can beat. Halved on 2026-12-21: bots a tenth lower took only 20 to 40 %
  // of the rounds against those above, too big a jump for one match. Kept on half levels of the display out of 10
  // (SKILL_STEP): a win half a level, a loss a whole one.
  win: 0.05,
  loss: 0.1,
  // The fixed levels of the lobby.
  fixed: { easy: 0.1, normal: 0.5, hard: 1 } as Record<Exclude<SkirmishDifficulty, "auto">, number>,
} as const;

export function clampSkill(skill: unknown): number {
  return typeof skill === "number" && Number.isFinite(skill) ? Math.max(0, Math.min(1, skill)) : SKIRMISH_SKILL.start;
}

// Half a level of the lobby's display (out of 10, shown as 6.5/10): the adaptive skill is kept on these steps, so that
// floating-point sums never land between two displayed levels.
export const SKILL_STEP = 0.05;

// The adaptive skill after a match.
export function nextSkill(skill: number, won: boolean): number {
  const next = clampSkill(clampSkill(skill) + (won ? SKIRMISH_SKILL.win : -SKIRMISH_SKILL.loss));
  return Math.round(next / SKILL_STEP) * SKILL_STEP;
}

// What a browser tells the server: its adaptive skill, and the fixed level picked in the lobby (null: auto).
export interface SentSkill {
  skill: number;
  fixed: number | null;
}

export function sentSkill(difficulty: SkirmishDifficulty, adaptive: number): SentSkill {
  return { skill: clampSkill(adaptive), fixed: difficulty === "auto" ? null : SKIRMISH_SKILL.fixed[difficulty] };
}

export function isSkirmishDifficulty(value: unknown): value is SkirmishDifficulty {
  return typeof value === "string" && (SKIRMISH_DIFFICULTIES as readonly string[]).includes(value);
}

// Result of a round in the state of the match (ArenaState.roundWinner): -1 while it is played, the winning team, or a
// draw (the last ones died together: nobody scores, the round is played again).
export const ROUND_RUNNING = -1;
export const ROUND_DRAW = 2;

// Winner of the match from the rounds won by each team, or -1 while it goes on.
export function skirmishWinner(wins0: number, wins1: number): number {
  if (Math.max(wins0, wins1) < SKIRMISH.rounds) return -1;
  return wins0 > wins1 ? 0 : 1;
}

// Experience a player gets for a finished match.
export function skirmishXp(won: boolean): number {
  return won ? SKIRMISH.xpWin : SKIRMISH.xpLoss;
}

// Sent to each player at the end of a match ("xp"): what the match brought them.
export interface XpEvent {
  gained: number;
  won: boolean;
  // The bots followed the skill of the players: the result moves it.
  auto: boolean;
}

// A pen, seen from its start zone: the gate stands at the edge of the zone towards the centre of the arena, the pen is
// the room behind it (walled on the three other sides, wider at the back: its side walls are slanted). Sizes in
// meters: half its width at the gate and behind it, its depth behind the centre of the zone, how far past the gate one
// counts as out, and where a closed gate holds the characters.
const PEN = { halfWidth: 4.5, backHalfWidth: 6, depth: 6, clear: 1, sill: 0.4 };

// The point is within the outline of the pen, up to "front" meters along its axis.
function withinPen(along: number, across: number, zone: StartZone, front: number): boolean {
  const halfWidth = along < zone.radius ? PEN.backHalfWidth : PEN.halfWidth;
  return along < front && along > -PEN.depth && Math.abs(across) < halfWidth;
}

// Coordinates of a point in a pen: along its axis (towards the centre of the arena, 0 at the centre of the zone) and
// across it.
function penCoordinates(pos: Position, zone: StartZone) {
  const length = Math.hypot(zone.x, zone.z) || 1;
  const axis = { x: -zone.x / length, z: -zone.z / length };
  const dx = pos.x - zone.x;
  const dz = pos.z - zone.z;
  return { axis, along: dx * axis.x + dz * axis.z, across: dx * -axis.z + dz * axis.x };
}

// The point is in the pen, or still under its gate.
export function insidePen(pos: Position, zone: StartZone): boolean {
  const { along, across } = penCoordinates(pos, zone);
  return withinPen(along, across, zone, zone.radius + PEN.clear);
}

// Gate down: a position that would enter the pen is held in front of the gate.
export function keepOutOfPen(pos: Position, zone: StartZone): Position {
  const { axis, along, across } = penCoordinates(pos, zone);
  const limit = zone.radius + PEN.sill;
  if (!withinPen(along, across, zone, limit)) return pos;
  return { x: pos.x + axis.x * (limit - along), z: pos.z + axis.z * (limit - along) };
}

// Where a character left in a pen is walked to: past the gate, without crossing the pen sideways.
export function penExit(pos: Position, zone: StartZone): Position {
  const { axis, across } = penCoordinates(pos, zone);
  const side = Math.max(-1.2, Math.min(1.2, across));
  const along = zone.radius + SKIRMISH.exitBeyond;
  return { x: zone.x + axis.x * along - axis.z * side, z: zone.z + axis.z * along + axis.x * side };
}
