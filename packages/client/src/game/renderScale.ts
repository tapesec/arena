import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import type { Scene } from "@babylonjs/core/scene";
import type { Engine } from "@babylonjs/core/Engines/engine";
import { IS_TOUCH } from "../touch";

// Résolution du rendu : sur un écran haute densité (Retina, mise à l'échelle Windows), le jeu calcule l'image à la
// densité de l'écran, plafonnée à 2, pour une image nette. Si l'appareil ne suit pas (moins de MIN_FPS images/s
// pendant LOW_SECONDS secondes de suite, onglet visible), il descend d'un cran : 2, puis 1,5, puis 1 (un pixel calculé
// par pixel CSS). Si la baisse ne fait pas remonter nettement les images/s (au moins GAIN), ce n'est pas le nombre de
// pixels qui freine (processeur chargé, par exemple) : il revient au cran précédent et n'adapte plus. Pas de remontée
// sinon pendant la partie (pas de va-et-vient).
//
// Avec ?stats (ou ?fps, son ancien nom ; en développement comme en production, plus affiché d'office en local depuis
// le 2026-12-08), ?dpr=1 | 1.5 | 2 fixe la densité (sans adaptation) et un encadré affiche la résolution et les i/s.

// Téléphone et tablette : 1,5 au plus (petit écran tenu près des yeux, une densité 2 ou 3 coûte cher à la carte
// graphique pour un gain peu visible).
const MAX_SCALE = IS_TOUCH ? 1.5 : 2;
const LOWER_STEPS = [1.5, 1];
const MIN_FPS = 50;
const LOW_SECONDS = 4;
const GAIN = 1.15;
// Secondes mesurées après une baisse pour juger de son effet.
const CHECK_SECONDS = 3;
// Pas de mesure juste après le début de la partie ou un changement de résolution (compilation des shaders,
// chargement des textures).
const SETTLE_SECONDS = 5;

// What was settled on in a match, kept for the next ones: changing the resolution holds the picture, up to a few tenths of a second
// on a phone, and each match went through it again (2027-01-01).
let settled: { scale: number; adapting: boolean } | null = null;

export class RenderScale {
  private dpr = currentDpr();
  private readonly forced: number | null;
  private levels: number[] = [];
  // Cran courant dans levels (0 : densité de l'écran).
  private level = 0;
  private settle = SETTLE_SECONDS;
  private lowFps: number[] = [];
  // Après une baisse : images/s d'avant, et relevés d'après.
  private check: { before: number; after: number[] } | null = null;
  private adapting = true;
  // Mesure en cours : partie (préparation, combat) et onglet visible.
  private active = false;
  private timer: ReturnType<typeof setInterval>;
  private densityQuery: MediaQueryList | null = null;
  private devBox: HTMLDivElement | null = null;
  // Encadré de mesure (?stats) : détail d'une image (voir attachScene).
  private instrumentation: SceneInstrumentation | null = null;
  private scene: Scene | null = null;
  // Temps du jeu par partie d'une image (voir time), cumulés sur la seconde en cours.
  private sections = new Map<string, number>();
  private frames = 0;
  // Vitesse de calcul de l'appareil (voir cpuBenchmark), mesurée une fois.
  private cpuMs: number | null = null;

  // isMeasuring : préparation et combat (ailleurs, chargement ou fin de partie, rien n'est mesuré).
  constructor(
    private engine: Engine,
    private isMeasuring: () => boolean,
  ) {
    // Outils de mesure (encadré, ?dpr) seulement sur demande, en local comme sur la version publiée.
    const params = new URLSearchParams(location.search);
    const debug = params.has("stats") || params.has("fps");
    const forced = debug ? Number(params.get("dpr")) : NaN;
    this.forced = forced > 0 && forced <= 3 ? forced : null;
    // Banc de mesure (?bench, voir perfBench.ts) : pas d'adaptation, qui changerait la résolution entre deux étapes.
    if (params.has("bench")) this.adapting = false;
    this.updateLevels();
    if (settled && this.forced === null && this.adapting) {
      this.adapting = settled.adapting;
      const level = this.levels.indexOf(settled.scale);
      if (level > 0) this.setLevel(level);
    }
    if (debug) {
      this.devBox = document.createElement("div");
      this.devBox.style.cssText =
        "position:fixed;top:8px;right:8px;z-index:9999;padding:6px 10px;background:rgba(0,0,0,.75);color:#fff;font:11px/1.35 monospace;border-radius:4px;pointer-events:none;white-space:pre-wrap;max-width:calc(100vw - 16px);box-sizing:border-box";
      document.body.append(this.devBox);
    }
    this.timer = setInterval(() => this.tick(), 1000);
  }

  private get scale(): number {
    return this.levels[this.level];
  }

  // Détail d'une image dans l'encadré de mesure : durée d'une image, part de Babylon (préparation du rendu, objets,
  // animations), part du jeu (voir time), reste (interface React, navigateur, attente de la carte graphique), appels de
  // dessin et objets dessinés.
  // Seulement avec l'encadré : le test de vitesse de calcul bloque la page 300 ms.
  attachScene(scene: Scene) {
    if (!this.devBox) return;
    this.scene = scene;
    this.cpuMs = cpuBenchmark();
    // Pour l'analyse depuis la console : window.arenaScene.
    (window as unknown as { arenaScene?: Scene }).arenaScene = scene;
    this.instrumentation = new SceneInstrumentation(scene);
    this.instrumentation.captureFrameTime = true;
    this.instrumentation.captureRenderTime = true;
    this.instrumentation.captureInterFrameTime = true;
    this.instrumentation.captureActiveMeshesEvaluationTime = true;
    this.instrumentation.captureAnimationsTime = true;
  }

  // Mesure d'une partie du travail d'une image : ajoute le temps écoulé depuis since sous ce
  // nom et retourne l'instant présent (point de départ de la partie suivante). Sans l'encadré, ne mesure rien.
  time(name: string, since: number): number {
    if (!this.devBox) return since;
    const now = performance.now();
    this.sections.set(name, (this.sections.get(name) ?? 0) + now - since);
    return now;
  }

  frameDone() {
    this.frames++;
  }

  dispose() {
    clearInterval(this.timer);
    this.instrumentation?.dispose();
    this.densityQuery?.removeEventListener("change", this.handleDensityChange);
    this.devBox?.remove();
  }

  // Crans de densité pour l'écran courant, en gardant le cran atteint. Une densité trop proche de la précédente ne fait
  // pas un cran (1,1 → 1 n'économise presque rien). La densité change quand la fenêtre passe sur un autre écran ou
  // avec le zoom du navigateur : on la surveille.
  private updateLevels() {
    const start = this.forced ?? Math.min(this.dpr, MAX_SCALE);
    this.levels = [start, ...LOWER_STEPS.filter((step) => step <= start / 1.2)];
    this.level = Math.min(this.level, this.levels.length - 1);
    this.engine.setHardwareScalingLevel(1 / this.scale);
    this.densityQuery?.removeEventListener("change", this.handleDensityChange);
    this.densityQuery = typeof matchMedia === "function" ? matchMedia(`(resolution: ${this.dpr}dppx)`) : null;
    this.densityQuery?.addEventListener("change", this.handleDensityChange);
  }

  private handleDensityChange = () => {
    this.dpr = currentDpr();
    this.check = null;
    this.restartMeasure();
    this.updateLevels();
  };

  private restartMeasure() {
    this.settle = SETTLE_SECONDS;
    this.lowFps = [];
  }

  private setLevel(level: number) {
    this.level = level;
    this.restartMeasure();
    this.engine.setHardwareScalingLevel(1 / this.scale);
  }

  private tick() {
    const fps = this.engine.getFps();
    if (this.devBox) {
      const i = this.instrumentation;
      let game = 0;
      const parts: string[] = [];
      if (this.frames > 0) {
        for (const [name, ms] of this.sections) {
          // « a·b » détaille « a », déjà compté.
          const parent = name.split("·")[0];
          if (parent === name || !this.sections.has(parent)) game += ms;
          parts.push(`${name} ${(ms / this.frames).toFixed(1)}`);
        }
        game /= this.frames;
      }
      // Le reste du temps d'une image : interface (React), textes flottants, navigateur, attente de la carte graphique.
      const rest = i ? i.interFrameTimeCounter.lastSecAverage - game : 0;
      let text = (this.cpuMs !== null ? `calcul ${this.cpuMs.toFixed(1)} ms · ` : "") + `densité ${this.scale} (écran ${this.dpr}${this.forced ? ", fixée" : ""}) · rendu ${this.engine.getRenderWidth()}×${this.engine.getRenderHeight()} · ${fps.toFixed(0)} i/s`;
      if (i && this.scene) {
        const ms = (counter: { lastSecAverage: number }) => counter.lastSecAverage.toFixed(1);
        text +=
          `\nimage ${(i.interFrameTimeCounter.lastSecAverage + i.frameTimeCounter.lastSecAverage).toFixed(1)} ms · ` +
          `babylon ${ms(i.frameTimeCounter)} ms (rendu ${ms(i.renderTimeCounter)}, ` +
          `objets ${ms(i.activeMeshesEvaluationTimeCounter)}, animations ${ms(i.animationsTimeCounter)})` +
          `\ndessins ${i.drawCallsCounter.current} · objets ${this.scene.getActiveMeshes().length}/${this.scene.getActiveMeshCandidates().length}/${this.scene.meshes.length}` +
          ` · os ${this.scene.skeletons.length}`;
      }
      if (this.frames > 0) {
        text += `\njeu ${game.toFixed(1)} ms (${parts.join(", ")})`;
        if (i) text += `\nreste ${rest.toFixed(1)} ms (interface, navigateur, carte graphique)`;
      }
      this.devBox.textContent = text;
    }
    this.sections.clear();
    this.frames = 0;
    // Onglet caché : le navigateur ralentit l'affichage, la mesure n'aurait pas de sens. Au retour (ou au début de la
    // partie), les i/s de Babylon sont encore faussés par la pause : on attend avant de mesurer.
    const active = this.isMeasuring() && document.visibilityState === "visible";
    if (active && !this.active) this.restartMeasure();
    this.active = active;
    if (!active || !Number.isFinite(fps)) return;
    if (this.settle > 0) {
      this.settle--;
      return;
    }
    if (this.forced !== null || !this.adapting) return;
    if (this.check) {
      this.check.after.push(fps);
      if (this.check.after.length < CHECK_SECONDS) return;
      if (average(this.check.after) < this.check.before * GAIN) {
        this.adapting = false;
        this.setLevel(this.level - 1);
      }
      settled = { scale: this.scale, adapting: this.adapting };
      this.check = null;
      return;
    }
    this.lowFps = fps < MIN_FPS ? [...this.lowFps, fps] : [];
    if (this.lowFps.length >= LOW_SECONDS && this.level + 1 < this.levels.length) {
      this.check = { before: average(this.lowFps), after: [] };
      this.setLevel(this.level + 1);
    }
  }
}

function currentDpr(): number {
  const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.round(dpr * 100) / 100;
}

function average(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

// Petit calcul fixe (boucles, racines, tableaux), chronométré : compare la vitesse de calcul de deux appareils.
// Environ 2 ms sur un Mac récent ; beaucoup plus quand le navigateur n'a pas de compilateur à la volée (JIT), par
// exemple en mode Isolement sur iPhone.
function cpuBenchmark(): number {
  const grid = new Float32Array(300 * 300);
  for (let i = 0; i < grid.length; i++) grid[i] = Math.sin(i * 0.01);
  // 150 ms d'échauffement (Safari optimise le code plus tard que Chrome), puis la moyenne sur 150 ms (Safari arrondit
  // l'horloge à la milliseconde : un passage seul serait mal mesuré).
  const warm = performance.now() + 150;
  while (performance.now() < warm) benchmarkRun(grid);
  const start = performance.now();
  let runs = 0;
  while (performance.now() - start < 150 || runs < 3) {
    benchmarkRun(grid);
    runs++;
  }
  return (performance.now() - start) / runs;
}

function benchmarkRun(grid: Float32Array): number {
  const start = performance.now();
  let sum = 0;
  for (let ray = 0; ray < 720; ray++) {
    const dx = Math.sin(ray), dz = Math.cos(ray);
    let horizon = -Infinity;
    for (let d = 0.5; d <= 70; d += 0.5) {
      const index = Math.round(150 + dz * d) * 300 + Math.round(150 + dx * d);
      const slope = grid[index] / d;
      if (slope >= horizon) sum++;
      horizon = Math.max(horizon, slope);
    }
  }
  const ms = performance.now() - start;
  return sum < 0 ? -1 : ms;
}
