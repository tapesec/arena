import { captureSpeed, CONTROL_ZONE_COUNT, controlZoneAt, type ControlFrame, type ControlRules, type MapControl, type Position } from "@arena/shared";

// Mode « contrôle de zones » (voir gdd.md) : prise des trois zones autour de leur stèle, ressources de chaque camp
// (revenu des zones tenues, éliminations, soleils et lunes ramassés au sol). Les camps sont ceux de la carte : 0 l'Aube,
// 1 le Crépuscule (campOfTeam) ; -1 : personne.

export type Camp = -1 | 0 | 1;

export interface ControlZone {
  // Camp qui tient la zone.
  owner: Camp;
  // Camp qui la prend (ou qui la ramène à neutre si elle est à l'autre), -1 si aucune prise n'est entamée.
  capturer: Camp;
  // Avancement de cette prise, de 0 à 1 : jusqu'à neutre si la zone est à l'autre camp, jusqu'à la prise sinon.
  progress: number;
  // Les deux camps sont dans le cercle : la prise est figée.
  contested: boolean;
}

export interface Pickup {
  id: number;
  x: number;
  z: number;
  zone: number;
}

// Présent près d'une stèle ou d'un soleil : un joueur en vie, avec son camp.
export interface ControlPlayer {
  x: number;
  z: number;
  camp: 0 | 1;
  alive: boolean;
  // Who it is (announced with the pickups it collects, for its own sound).
  id?: string;
}

// Distance (m) à laquelle on ramasse un soleil ou une lune.
export const PICKUP_RADIUS = 1.5;

export function newZone(): ControlZone {
  return { owner: -1, capturer: -1, progress: 0, contested: false };
}

// Fait avancer la prise d'une zone pendant dt secondes, avec present[camp] joueurs de chaque camp dans le cercle.
// Retourne vrai si le camp qui tient la zone a changé (prise ou retour à neutre).
export function stepZone(zone: ControlZone, present: readonly [number, number], dt: number, rules: ControlRules): boolean {
  zone.contested = present[0] > 0 && present[1] > 0;
  if (zone.contested) return false;
  const camp: Camp = present[0] > 0 ? 0 : present[1] > 0 ? 1 : -1;
  if (camp === -1) {
    // Personne : une prise entamée retombe au rythme où un joueur seul la fait avancer.
    const seconds = zone.owner === -1 ? rules.captureSeconds : rules.neutralizeSeconds;
    zone.progress = Math.max(0, zone.progress - dt / seconds);
    if (zone.progress === 0) zone.capturer = -1;
    return false;
  }
  const speed = captureSpeed(present[camp], rules);
  if (zone.owner === camp) {
    // Le camp qui tient la zone repousse une prise adverse entamée, au rythme où elle avançait.
    zone.progress = Math.max(0, zone.progress - (speed * dt) / rules.neutralizeSeconds);
    if (zone.progress === 0) zone.capturer = -1;
    return false;
  }
  if (zone.owner === -1) {
    // Zone neutre : défaire d'abord la prise entamée par l'autre camp, puis prendre.
    if (zone.capturer !== -1 && zone.capturer !== camp) {
      zone.progress = Math.max(0, zone.progress - (speed * dt) / rules.captureSeconds);
      if (zone.progress === 0) zone.capturer = -1;
      return false;
    }
    zone.capturer = camp;
    zone.progress = Math.min(1, zone.progress + (speed * dt) / rules.captureSeconds);
    if (zone.progress < 1) return false;
    zone.owner = camp;
    zone.capturer = -1;
    zone.progress = 0;
    return true;
  }
  // Zone de l'autre camp : la ramener à neutre ; la prise commence ensuite.
  zone.capturer = camp;
  zone.progress = Math.min(1, zone.progress + (speed * dt) / rules.neutralizeSeconds);
  if (zone.progress < 1) return false;
  zone.owner = -1;
  zone.progress = 0;
  return true;
}

export interface ControlEvents {
  // Une zone a changé de camp (prise, ou ramenée à neutre).
  zoneChanged?: (zone: number, owner: Camp, by: 0 | 1) => void;
  pickupAdded?: (pickup: Pickup) => void;
  // Ramassé par un camp (by), ou retiré (by absent).
  pickupRemoved?: (pickup: Pickup, by?: 0 | 1, byId?: string) => void;
}

export interface ControlSetup {
  rules: ControlRules;
  control: MapControl;
  frame: ControlFrame | null;
  // Point où poser un soleil ou une lune : atteignable, hors des zones de départ et des décors.
  validSpot: (pos: Position) => boolean;
  // Point au hasard sur la carte (tirage de l'emplacement d'un soleil ou d'une lune).
  randomPoint: () => Position;
  events?: ControlEvents;
}

export class ControlSystem {
  readonly zones: ControlZone[] = Array.from({ length: CONTROL_ZONE_COUNT }, newZone);
  // Ressources de chaque camp (soleils de l'Aube, lunes du Crépuscule), en fractions : le revenu arrive à chaque tic.
  readonly resources: [number, number] = [0, 0];
  readonly pickups = new Map<number, Pickup>();
  private nextPickupId = 1;
  // Temps (s) avant le prochain soleil ou la prochaine lune de chaque zone.
  private pickupTimers: number[];

  constructor(private setup: ControlSetup) {
    this.pickupTimers = this.zones.map(() => setup.rules.pickupInterval);
  }

  get rules(): ControlRules {
    return this.setup.rules;
  }

  // Un tic de combat : prise des zones, revenu des zones tenues, soleils et lunes posés et ramassés.
  tick(dt: number, players: Iterable<ControlPlayer>) {
    const { rules, control, events } = this.setup;
    const living = [...players].filter((p) => p.alive);
    const radius2 = rules.captureRadius * rules.captureRadius;
    this.zones.forEach((zone, index) => {
      const stele = control.steles[index];
      const present: [number, number] = [0, 0];
      if (stele) for (const p of living) if ((p.x - stele.x) ** 2 + (p.z - stele.z) ** 2 <= radius2) present[p.camp]++;
      // Un changement de camp ne vient que d'un camp seul dans le cercle.
      if (stepZone(zone, present, dt, rules)) events?.zoneChanged?.(index, zone.owner, present[0] > 0 ? 0 : 1);
      if (zone.owner !== -1) this.resources[zone.owner] += (rules.zoneIncomePerMinute / 60) * dt;
    });
    this.spawnPickups(dt);
    this.collectPickups(living);
  }

  // Élimination d'un ennemi par un joueur de ce camp.
  rewardKill(camp: 0 | 1) {
    this.resources[camp] += this.setup.rules.killReward;
  }

  // Un camp peut ramasser dans une zone neutre ou tenue par l'autre camp, jamais dans la sienne.
  canCollect(camp: 0 | 1, zone: number): boolean {
    return this.zones[zone]?.owner !== camp;
  }

  // Pose un soleil ou une lune en ce point de cette zone (le tutoriel en pose un lui-même).
  addPickup(x: number, z: number, zone: number) {
    const pickup: Pickup = { id: this.nextPickupId++, x, z, zone };
    this.pickups.set(pickup.id, pickup);
    this.setup.events?.pickupAdded?.(pickup);
  }

  private spawnPickups(dt: number) {
    const { rules, frame, validSpot, randomPoint } = this.setup;
    const counts = this.zones.map(() => 0);
    for (const pickup of this.pickups.values()) counts[pickup.zone]++;
    this.pickupTimers.forEach((timer, zone) => {
      timer -= dt;
      if (timer > 0) {
        this.pickupTimers[zone] = timer;
        return;
      }
      this.pickupTimers[zone] = rules.pickupInterval;
      if (counts[zone] >= rules.pickupMaxPerZone) return;
      // Tirage au hasard dans la zone (abandonné après un certain nombre d'essais : nouvel essai au prochain intervalle).
      for (let attempt = 0; attempt < 200; attempt++) {
        const point = randomPoint();
        if (controlZoneAt(frame, point.x, point.z) !== zone || !validSpot(point)) continue;
        this.addPickup(point.x, point.z, zone);
        return;
      }
    });
  }

  private collectPickups(living: ControlPlayer[]) {
    const { rules, events } = this.setup;
    const radius2 = PICKUP_RADIUS * PICKUP_RADIUS;
    for (const pickup of [...this.pickups.values()]) {
      const by = living.find((p) => this.canCollect(p.camp, pickup.zone) && (p.x - pickup.x) ** 2 + (p.z - pickup.z) ** 2 <= radius2);
      if (!by) continue;
      this.pickups.delete(pickup.id);
      this.resources[by.camp] += rules.pickupValue;
      events?.pickupRemoved?.(pickup, by.camp, by.id);
    }
  }
}
