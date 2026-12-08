import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { BOSS_INTRO, BOSS_INTRO_SECONDS } from "@arena/shared";
import type { SpoutWorld } from "./krakenSpout";

// Arrivée du Kraken (décidée le 2026-12-08, remplace sa comète) : le serveur met le combat en pause BOSS_INTRO_SECONDS
// et l'annonce (« bossIntro »). Pendant ce temps : l'encadré (BossAnnouncement, HUD), puis la caméra file vers l'étang,
// l'eau s'agite et verdit autour de sa place, une colonne d'eau jaillit et il sort de l'eau, puis la caméra revient sur
// le joueur. Au bout : un ping rouge sur la minicarte (Game). Joué avec le temps réel (le jeu est en pause).

// Remous : une bouffée toutes les STIR_EVERY s, de plus en plus près de sa place ; rayon (m) de départ et d'arrivée.
const STIR_EVERY = 0.07;
const STIR_RADIUS = [7, 2] as const;

// Début de chaque temps (s depuis l'arrivée).
const AT = {
  toPond: BOSS_INTRO.banner,
  stir: BOSS_INTRO.banner + BOSS_INTRO.toPond,
  rise: BOSS_INTRO.banner + BOSS_INTRO.toPond + BOSS_INTRO.stir,
  // Il est sorti : la caméra reste sur lui BOSS_INTRO.watch secondes avant de revenir.
  back: BOSS_INTRO.banner + BOSS_INTRO.toPond + BOSS_INTRO.stir + BOSS_INTRO.rise + BOSS_INTRO.watch,
};

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

// Moments de l'arrivée, pour les sons (Game) : début des remous, jaillissement, retour de la caméra.
export type BossIntroCue = "stir" | "rise" | "back";

export class BossIntro {
  private time = 0;
  private stirTimer = 0;
  private erupted = false;
  // Point suivi par la caméra au début (le joueur) : d'où elle part.
  private from: Vector3 | null = null;

  constructor(
    readonly x: number,
    readonly z: number,
    private readonly world: SpoutWorld,
  ) {}

  // Moment déjà franchi.
  past(cue: BossIntroCue): boolean {
    return this.time >= AT[cue];
  }

  get done(): boolean {
    return this.time >= BOSS_INTRO_SECONDS;
  }

  // Encadré affiché (les premières secondes).
  get banner(): boolean {
    return this.time < AT.toPond;
  }

  // Sortie de l'eau du Kraken : 0 au fond, 1 à sa place.
  get emergence(): number {
    return smooth((this.time - AT.rise) / BOSS_INTRO.rise);
  }

  // Eau verte autour de sa place : elle se teinte pendant les remous.
  get stain(): number {
    return Math.min(1, Math.max(0, (this.time - AT.stir) / BOSS_INTRO.stir));
  }

  // Avance le déroulé ; rend les moments franchis pendant cette image.
  update(dt: number): BossIntroCue[] {
    const before = this.time;
    this.time += dt;
    const cues = (["stir", "rise", "back"] as const).filter((cue) => before < AT[cue] && this.time >= AT[cue]);
    this.play(dt);
    return cues;
  }

  // Effets d'eau de cette image.
  private play(dt: number) {
    const surface = this.world.surface(this.x, this.z);
    if (!Number.isFinite(surface)) return;
    const y = surface + 0.04;
    // Remous : écume, ronds et petites gerbes qui se resserrent vers sa place.
    if (this.time >= AT.stir && this.time < AT.rise + 0.4) {
      const progress = Math.min(1, (this.time - AT.stir) / BOSS_INTRO.stir);
      this.stirTimer -= dt;
      while (this.stirTimer <= 0) {
        this.stirTimer += STIR_EVERY;
        const angle = Math.random() * Math.PI * 2;
        const radius = STIR_RADIUS[0] + (STIR_RADIUS[1] - STIR_RADIUS[0]) * progress * Math.random();
        const px = this.x + Math.cos(angle) * radius;
        const pz = this.z + Math.sin(angle) * radius;
        this.world.emit("kraken-foam", px, y, pz);
        if (Math.random() < 0.35) this.world.emit("kraken-touch", px, y, pz);
        if (Math.random() < 0.25 + progress * 0.4) this.world.emit("kraken-splash", px, y, pz, 3);
      }
    }
    // Il jaillit : colonne d'eau, vague et grands ronds.
    if (!this.erupted && this.time >= AT.rise) {
      this.erupted = true;
      this.world.emit("kraken-column", this.x, y, this.z, 140, 1.6);
      this.world.emit("kraken-wave", this.x, y, this.z);
      this.world.emit("kraken-ring", this.x, y, this.z, 2);
      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2;
        this.world.emit("kraken-splash", this.x + Math.cos(angle) * 3, y, this.z + Math.sin(angle) * 3, 6);
      }
    }
  }

  // Point suivi par la caméra : le joueur (player), puis l'étang, puis de nouveau le joueur.
  camera(player: Vector3): Vector3 {
    this.from ??= player.clone();
    const surface = this.world.surface(this.x, this.z);
    const pond = new Vector3(this.x, Number.isFinite(surface) ? surface : player.y, this.z);
    if (this.time < AT.toPond) return player;
    if (this.time < AT.stir) return Vector3.Lerp(this.from, pond, smooth((this.time - AT.toPond) / BOSS_INTRO.toPond));
    if (this.time < AT.back) return pond;
    return Vector3.Lerp(pond, player, smooth((this.time - AT.back) / BOSS_INTRO.back));
  }
}
