import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import type { Scene } from "@babylonjs/core/scene";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import type { Renderer } from "./engine";
import { IS_TOUCH } from "../touch";

// Résolution du rendu : sur un écran haute densité (Retina, mise à l'échelle Windows), le jeu calcule l'image à la
// densité de l'écran, plafonnée à 2, pour une image nette. Si l'appareil ne suit pas (moins de MIN_FPS images/s
// pendant LOW_SECONDS secondes de suite, onglet visible), il descend d'un cran : 2, puis 1,5, puis 1 (un pixel calculé
// par pixel CSS). Si la baisse ne fait pas remonter nettement les images/s (au moins GAIN), ce n'est pas le nombre de
// pixels qui freine (processeur chargé, par exemple) : il revient au cran précédent et n'adapte plus. Pas de remontée
// sinon pendant la partie (pas de va-et-vient).
//
// Les images/s mesurées pendant la partie (préparation et combat) sont envoyées au serveur pour la télémétrie
// (stats()).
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

export interface RenderStats {
  dpr: number;
  scale: number;
  // Images/s moyennes et 10e centile des relevés d'une seconde (les passages difficiles).
  fps: number;
  fpsLow: number;
  // Baisses de résolution tentées, et 1 si la dernière a été annulée faute d'effet (le processeur freine).
  drops: number;
  reverted: number;
  // Vitesse de calcul de l'appareil (voir cpuBenchmark), en ms : plus c'est haut, plus l'appareil est lent.
  cpuMs?: number;
  renderer: Renderer;
  // 1 if the browser gives a WebGPU adapter, 0 otherwise; absent while the answer is not known (see detectWebGpu).
  webgpu?: number;
  // Détail moyen d'une image pendant la partie (ms, et appels de dessin) : Babylon, notre code par partie, le reste
  // (interface, navigateur, attente de la carte graphique). Clés « ms_<partie> » et « draws » ; voir breakdown.
  breakdown?: Record<string, number>;
}

export class RenderScale {
  private dpr = currentDpr();
  private readonly forced: number | null;
  private levels: number[] = [];
  // Cran courant dans levels (0 : densité de l'écran).
  private level = 0;
  private drops = 0;
  private reverted = 0;
  private settle = SETTLE_SECONDS;
  private lowFps: number[] = [];
  // Après une baisse : images/s d'avant, et relevés d'après.
  private check: { before: number; after: number[] } | null = null;
  private adapting = true;
  // Mesure en cours : partie (préparation, combat) et onglet visible.
  private active = false;
  private samples: number[] = [];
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
  // WebGPU available in this browser (decided 2026-12-14: know which share of players a WebGPU renderer could reach).
  private webgpu: number | null = null;
  // Détail des images pendant la partie (décidé le 2026-12-06 : savoir ce qui coûte sur iPhone sans capture d'écran),
  // cumulé seconde par seconde pendant la mesure, envoyé avec les images/s (stats).
  private breakdownSums = new Map<string, number>();
  private breakdownSeconds = 0;

  // isMeasuring : préparation et combat (ailleurs, chargement ou fin de partie, rien n'est mesuré).
  constructor(
    private engine: AbstractEngine,
    // Engine the game draws with (sent with the frame rate: the WebGPU trial is compared with WebGL in telemetry).
    private renderer: Renderer,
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

  stats(): RenderStats | null {
    if (this.samples.length === 0) return null;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const breakdown: Record<string, number> = {};
    if (this.breakdownSeconds > 0) {
      for (const [key, sum] of this.breakdownSums) breakdown[key] = Math.round((sum / this.breakdownSeconds) * 10) / 10;
    }
    return {
      dpr: this.dpr,
      scale: this.scale,
      fps: Math.round(average(this.samples)),
      fpsLow: Math.round(sorted[Math.floor(sorted.length * 0.1)]),
      drops: this.drops,
      reverted: this.reverted,
      renderer: this.renderer,
      ...(this.cpuMs !== null && { cpuMs: Math.round(this.cpuMs * 10) / 10 }),
      ...(this.webgpu !== null && { webgpu: this.webgpu }),
      ...(this.breakdownSeconds > 0 && { breakdown }),
    };
  }

  // Détail d'une image dans l'encadré de mesure : durée d'une image, part de Babylon (préparation du rendu, objets,
  // animations), part du jeu (voir time), reste (interface React, navigateur, attente de la carte graphique), appels de
  // dessin et objets dessinés.
  // Toujours actif (détail envoyé en télémétrie), comme le test de vitesse de calcul (décidé le 2026-12-12 : repérer les
  // appareils lents chez tous les joueurs) : il bloque 300 ms, à la création du jeu, derrière l'écran « Connexion au
  // serveur » (rien n'y bouge).
  attachScene(scene: Scene) {
    this.scene = scene;
    this.cpuMs = cpuBenchmark();
    void detectWebGpu().then((found) => (this.webgpu = found ? 1 : 0));
    if (this.devBox) {
      // Pour l'analyse depuis la console (?stats seulement) : window.arenaScene.
      (window as unknown as { arenaScene?: Scene }).arenaScene = scene;
    }
    this.instrumentation = new SceneInstrumentation(scene);
    this.instrumentation.captureFrameTime = true;
    this.instrumentation.captureRenderTime = true;
    this.instrumentation.captureInterFrameTime = true;
    this.instrumentation.captureActiveMeshesEvaluationTime = true;
    this.instrumentation.captureAnimationsTime = true;
  }

  // Mesure d'une partie du travail d'une image : ajoute le temps écoulé depuis since sous ce
  // nom et retourne l'instant présent (point de départ de la partie suivante).
  time(name: string, since: number): number {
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
    // Détail de la dernière seconde : Babylon, notre code par partie, le reste.
    const snapshot = new Map<string, number>();
    const i = this.instrumentation;
    if (i) {
      snapshot.set("ms_babylon", i.frameTimeCounter.lastSecAverage);
      snapshot.set("ms_render", i.renderTimeCounter.lastSecAverage);
      snapshot.set("ms_meshes", i.activeMeshesEvaluationTimeCounter.lastSecAverage);
      snapshot.set("ms_anims", i.animationsTimeCounter.lastSecAverage);
    }
    let game = 0;
    const parts: string[] = [];
    if (this.frames > 0) {
      for (const [name, ms] of this.sections) {
        // « brouillard·envoi » détaille « brouillard », déjà compté.
        const parent = name.split("·")[0];
        if (parent === name || !this.sections.has(parent)) game += ms;
        parts.push(`${name} ${(ms / this.frames).toFixed(1)}`);
        snapshot.set(sectionKey(name), ms / this.frames);
      }
      game /= this.frames;
      snapshot.set("ms_game", game);
    }
    // Le reste du temps d'une image : interface (React), textes flottants, navigateur, attente de la carte graphique.
    const rest = i ? i.interFrameTimeCounter.lastSecAverage - game : 0;
    if (i) snapshot.set("ms_rest", rest);
    if (this.devBox) {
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
    this.samples.push(fps);
    if (i) {
      snapshot.set("draws", i.drawCallsCounter.current);
      for (const [key, value] of snapshot) this.breakdownSums.set(key, (this.breakdownSums.get(key) ?? 0) + value);
      this.breakdownSeconds++;
    }
    if (this.forced !== null || !this.adapting) return;
    if (this.check) {
      this.check.after.push(fps);
      if (this.check.after.length < CHECK_SECONDS) return;
      if (average(this.check.after) < this.check.before * GAIN) {
        this.reverted = 1;
        this.adapting = false;
        this.setLevel(this.level - 1);
      }
      this.check = null;
      return;
    }
    this.lowFps = fps < MIN_FPS ? [...this.lowFps, fps] : [];
    if (this.lowFps.length >= LOW_SECONDS && this.level + 1 < this.levels.length) {
      this.check = { before: average(this.lowFps), after: [] };
      this.drops++;
      this.setLevel(this.level + 1);
    }
  }
}

// Nom d'une partie de l'image (« rives·particules ») en clé de télémétrie (« ms_rives_particules »).
function sectionKey(name: string): string {
  return `ms_${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
}

function currentDpr(): number {
  const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.round(dpr * 100) / 100;
}

function average(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

// Petit calcul fixe (boucles, racines, tableaux : le genre du brouillard de guerre), chronométré : compare la vitesse de
// calcul de deux appareils. Environ 2 ms sur un Mac récent ; beaucoup plus quand le navigateur n'a pas de compilateur
// à la volée (JIT), par exemple en mode Isolement sur iPhone.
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

// WebGPU usable here: the browser exposes it and gives an adapter (navigator.gpu alone is not enough: it exists on
// devices whose graphics card is refused). Nothing is created with the adapter.
async function detectWebGpu(): Promise<boolean> {
  type Adapter = { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } };
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter();
    // A software adapter (no graphics card behind it) does not count: no renderer could run on it.
    return adapter !== null && !adapter.isFallbackAdapter && !adapter.info?.isFallbackAdapter;
  } catch {
    return false;
  }
}
