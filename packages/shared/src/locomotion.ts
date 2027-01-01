import {
  BALLAD_SPEED_MULTIPLIER,
  BAT_SWARM_SPEED,
  BLOOD_MOON_SPEED,
  SONG_SPEED_MULTIPLIER,
  SPRINT_SPEED_MULTIPLIER,
  STICK_DISTANCE,
  distance,
  facingTowards,
} from "./combat";
import { ARENA } from "./arenaMap";
import { MOVE_SPEED, PLAYER_RADIUS } from "./constants";
import { holdBehindWalls, holdOffBodies, touchesWall, type Body, type WallLine } from "./iceWalls";
import {
  forwardOf,
  inputSpeedFactor,
  isTurning,
  moveDirection,
  stepMovement,
  turnFacing,
  type MoveInput,
  type Position,
} from "./movement";

// Déplacement d'un personnage pendant un pas de simulation, partagé par le serveur (qui fait foi) et par le client
// (qui prédit son propre personnage pour ne pas attendre la réponse du serveur) : les deux calculent la même chose.

// Effet en cours, vu du déplacement : sur le serveur (effets actifs) ou chez le client (effets synchronisés).
export interface MovementEffect {
  kind: string;
  remaining: number;
  duration: number;
  // Ralentissement (snare) : part de la vitesse perdue.
  value: number;
}

// Marge en deçà de laquelle le stick considère la cible atteinte (mètres).
export const STICK_TOLERANCE = 1e-3;

export interface MovementBody extends Position {
  facing: number;
}

export interface MovementContext {
  effects: Iterable<MovementEffect>;
  // Verrou sur la cible ("stick" ou "") et position de la cible verrouillée (null si aucune).
  lock: string;
  target: Position | null;
  // Pendant la préparation : chacun reste dans la zone de départ de son équipe.
  confine: ((pos: Position) => Position) | null;
  // Ice walls standing (the Arcanist's Ice Wall): nobody walks through them.
  walls?: readonly WallLine[];
  // Enemy golems and the mirrors: nobody walks through one.
  bodies?: readonly Body[];
}

export interface MovementResult extends MovementBody {
  // Le stick fait avancer le personnage vers sa cible pendant ce pas.
  stickMoving: boolean;
}

function findEffect(effects: Iterable<MovementEffect>, kind: string): MovementEffect | undefined {
  for (const effect of effects) if (effect.kind === kind) return effect;
  return undefined;
}

// Mez, stun, Rempart (le Gardien se fige) ou fasciné par une idole (le serveur le mène), changé en crapaud ou effrayé (de même) : ne peut plus agir du tout. Seule définition de cette règle, pour le
// serveur, la prédiction et la barre de compétences.
export function isIncapacitated(effects: Iterable<{ kind: string }>): boolean {
  for (const effect of effects) if (effect.kind === "mez" || effect.kind === "stun" || effect.kind === "rampart" || effect.kind === "entranced" || effect.kind === "toad" || effect.kind === "feared") return true;
  return false;
}

// Le verrou C (stick) se lâche quand il n'a plus lieu d'être : cible morte ou absente, contrôlé (mez, stun, Rempart), ou touche
// d'avance, de recul ou de rotation. Un root ou un snare ne le lâche pas (décidé le 2026-11-21) : le personnage fait
// toujours face à sa cible et tente d'avancer vers elle, à la vitesse que l'effet lui laisse.
export function lockReleased(input: MoveInput, targetAlive: boolean, effects: Iterable<MovementEffect>): boolean {
  return !targetAlive || isIncapacitated(effects) || input.up !== input.down || isTurning(input);
}

// Un pas de déplacement (le personnage ne doit pas être contrôlé : voir isIncapacitated). Orientation : verrou sur la
// cible, sinon la souris (clic droit), sinon la rotation au clavier.
export function simulateMovement(body: MovementBody, input: MoveInput, dt: number, context: MovementContext): MovementResult {
  const { effects, lock, target } = context;
  let facing: number;
  if (lock && target) facing = facingTowards(body, target);
  else if (input.steer && input.yaw !== undefined) facing = input.yaw;
  else facing = turnFacing(body.facing, input, dt);

  // Root : arrêt net, puis la vitesse remonte régulièrement jusqu'à la normale à la fin de l'effet.
  const root = findEffect(effects, "root");
  // Un root sans durée finie (aucun aujourd'hui) bloque net.
  const rootFactor = findEffect(effects, "halted")
    ? 0
    : root
      ? root.duration > 0 && Number.isFinite(root.duration) && root.remaining >= 0
        ? 1 - root.remaining / root.duration
        : 0
      : 1;
  if (rootFactor <= 0) return { x: body.x, z: body.z, facing, stickMoving: false };

  const direction = moveDirection(input, facing);
  // Stick : on avance vers la cible tant qu'on n'est pas assez près (les pas de côté restent possibles). Sans autre
  // touche, on n'avance que de ce qui manque pour être à STICK_DISTANCE : derrière une cible plus lente, le personnage
  // la suit à sa vitesse au lieu d'alterner pleine vitesse et arrêt à chaque pas.
  let stickMoving = false;
  let stickLimit = Infinity;
  // La tolérance évite qu'un arrondi laisse le personnage à 2 m + ε, faisant des pas infimes sans fin (il serait
  // toujours « en mouvement » et ne pourrait plus incanter).
  if (target && lock === "stick" && distance(body, target) > STICK_DISTANCE + STICK_TOLERANCE) {
    if (direction.x === 0 && direction.z === 0) stickLimit = (distance(body, target) - STICK_DISTANCE) / (MOVE_SPEED * dt);
    const forward = forwardOf(facing);
    direction.x += forward.x;
    direction.z += forward.z;
    stickMoving = true;
  }

  const snare = findEffect(effects, "snare");
  const speed =
    // Chant de vitesse, Ballade rythmée et Sprint ne se cumulent pas : le plus fort compte.
    Math.max(
      findEffect(effects, "speed") ? SONG_SPEED_MULTIPLIER : 1,
      findEffect(effects, "ballad") ? BALLAD_SPEED_MULTIPLIER : 1,
      findEffect(effects, "sprint") ? SPRINT_SPEED_MULTIPLIER : 1,
      findEffect(effects, "batSwarm") ? BAT_SWARM_SPEED : 1,
      findEffect(effects, "bloodMoon") ? BLOOD_MOON_SPEED : 1,
    ) *
    (1 - (snare ? snare.value : 0)) *
    rootFactor *
    inputSpeedFactor(input);
  let next = stepMovement(body, direction, dt, Math.min(speed, stickLimit));
  // Scattered into bats: over the ice walls.
  if (context.walls?.length && !findEffect(effects, "batSwarm")) {
    // Twice, for two walls that cross (held back by one into the other); then the slide along a wall goes through the
    // decor again (it must not take the character into a pillar or off the map).
    const held = holdBehindWalls(body, holdBehindWalls(body, next, context.walls, PLAYER_RADIUS), context.walls, PLAYER_RADIUS);
    if (held.x !== next.x || held.z !== next.z) {
      next = ARENA.move(body, held, PLAYER_RADIUS);
      // Caught between a wall and a pillar, each pushing it into the other or back the way it came: it stays where it
      // is (it trembled there).
      const inWall = (at: Position) => context.walls!.some((wall) => touchesWall(at, wall, PLAYER_RADIUS - 0.01));
      const ahead = (next.x - body.x) * direction.x + (next.z - body.z) * direction.z;
      if (!inWall(body) && (inWall(next) || ahead <= 0)) next = { x: body.x, z: body.z };
    }
  }
  if (context.bodies?.length && !findEffect(effects, "batSwarm")) {
    const held = holdOffBodies(body, next, context.bodies);
    if (held.x !== next.x || held.z !== next.z) {
      next = ARENA.move(body, held, PLAYER_RADIUS);
      // (Slid along it into a wall: it stays where it is.)
      if (context.walls?.some((wall) => touchesWall(next, wall, PLAYER_RADIUS - 0.01) && !touchesWall(body, wall, PLAYER_RADIUS - 0.01))) next = { x: body.x, z: body.z };
    }
  }
  if (context.confine) next = context.confine(next);
  return { x: next.x, z: next.z, facing, stickMoving };
}
