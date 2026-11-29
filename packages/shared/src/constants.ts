import { ARENA_MAP } from "./arenaMap";

// Fréquence de simulation du serveur (ticks par seconde).
export const TICK_RATE = 20;

// Côté de l'arène carrée, en mètres (celui de la carte de l'éditeur). Le centre est en (0, 0).
export const ARENA_SIZE = ARENA_MAP.size;

// Vitesse de déplacement de base, en mètres par seconde.
export const MOVE_SPEED = 6;

export const PLAYER_RADIUS = 0.5;

export const SERVER_PORT = 2567;
