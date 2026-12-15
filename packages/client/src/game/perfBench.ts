import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import type { Scene } from "@babylonjs/core/scene";

// Banc de mesure des performances (?bench, en développement comme en production ; décidé le 2026-12-06, les
// téléphones et Safari tournant vers 15 images/s) : pendant le combat, coupe une partie du rendu à la fois et mesure
// les images/s, pour savoir ce qui coûte. Résultats affichés à l'écran et envoyés au serveur (télémétrie « bench »).
// Chaque étape dure STEP_SECONDS ; les SETTLE_SECONDS premières ne comptent pas (shaders, textures).

const STEP_SECONDS = 7;
const SETTLE_SECONDS = 2;

export interface BenchResult {
  step: string;
  fps: number;
  // Durée moyenne d'une image (ms), et 90e centile (les images lentes).
  ms: number;
  msHigh: number;
}

interface Step {
  name: string;
  // Coupe la partie mesurée ; retourne de quoi la rétablir.
  apply: () => () => void;
}

export class PerfBench {
  private steps: Step[];
  private index = -1;
  private elapsed = 0;
  private frames: number[] = [];
  private undo: (() => void) | null = null;
  private results: BenchResult[] = [];
  private box: HTMLDivElement;
  private done = false;

  constructor(
    private engine: AbstractEngine,
    private scene: Scene,
    private canvas: HTMLCanvasElement,
    private report: (results: BenchResult[]) => void,
  ) {
    this.steps = [
      { name: "complet", apply: () => () => {} },
      { name: "sans interface", apply: () => this.hideInterface() },
      { name: "sans ombres", apply: () => this.toggle("shadowsEnabled") },
      { name: "sans particules", apply: () => this.toggle("particlesEnabled") },
      { name: "sans squelettes", apply: () => this.toggle("skeletonsEnabled") },
      { name: "sans décor", apply: () => this.hideDecor() },
      { name: "sans herbe", apply: () => this.hideMeshes(/^scatter-/) },
      { name: "résolution 1", apply: () => this.lowResolution() },
      { name: "résolution minuscule", apply: () => this.tinyResolution() },
      { name: "rendu arrêté", apply: () => this.stopRendering() },
      { name: "complet (fin)", apply: () => () => {} },
    ];
    this.box = document.createElement("div");
    this.box.style.cssText =
      "position:fixed;left:8px;bottom:8px;z-index:10000;padding:8px 10px;background:rgba(0,0,0,.8);color:#fff;font:12px/1.4 monospace;border-radius:4px;pointer-events:none;white-space:pre";
    this.box.textContent = "Banc de mesure : attend le combat…";
    document.body.append(this.box);
  }

  // À chaque image, pendant le combat (le banc démarre à la première image de combat).
  update(dt: number, fighting: boolean) {
    if (this.done || !fighting) return;
    if (this.index < 0) this.next();
    this.elapsed += dt;
    if (this.elapsed > SETTLE_SECONDS) this.frames.push(dt * 1000);
    if (this.elapsed >= STEP_SECONDS) this.next();
  }

  private next() {
    if (this.index >= 0) {
      const sorted = [...this.frames].sort((a, b) => a - b);
      const ms = sorted.reduce((sum, v) => sum + v, 0) / Math.max(1, sorted.length);
      this.results.push({
        step: this.steps[this.index].name,
        fps: Math.round(1000 / Math.max(ms, 0.1)),
        ms: Math.round(ms * 10) / 10,
        msHigh: Math.round((sorted[Math.floor(sorted.length * 0.9)] ?? 0) * 10) / 10,
      });
      this.undo?.();
      this.undo = null;
    }
    this.index++;
    this.elapsed = 0;
    this.frames = [];
    if (this.index >= this.steps.length) {
      this.done = true;
      this.render(null);
      this.report(this.results);
      return;
    }
    this.undo = this.steps[this.index].apply();
    this.render(this.steps[this.index].name);
  }

  private render(current: string | null) {
    const lines = this.results.map((r) => `${r.step.padEnd(16)} ${String(r.fps).padStart(3)} i/s  ${String(r.ms).padStart(5)} ms  (lentes ${r.msHigh} ms)`);
    const head = current ? `Banc de mesure : « ${current} » (${this.index + 1}/${this.steps.length})` : "Banc de mesure terminé (résultats envoyés)";
    this.box.textContent = [head, ...lines].join("\n");
  }

  // Booléen de la scène coupé le temps de l'étape.
  private toggle(key: "shadowsEnabled" | "particlesEnabled" | "skeletonsEnabled"): () => void {
    const before = this.scene[key];
    this.scene[key] = false;
    return () => (this.scene[key] = before);
  }

  // Toute l'interface HTML (HUD, noms flottants, boutons) masquée : seul le canvas du jeu reste.
  private hideInterface(): () => void {
    const hidden: HTMLElement[] = [];
    for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
      if (element === this.box || element === this.canvas || element.contains(this.canvas) || element.style.visibility === "hidden") continue;
      // Un parent déjà masqué masque ses enfants.
      if (hidden.some((parent) => parent.contains(element))) continue;
      element.style.visibility = "hidden";
      hidden.push(element);
    }
    return () => {
      for (const element of hidden) element.style.visibility = "";
    };
  }

  // Le décor de la carte masqué (pièces posées, décor fusionné, couronne hors-jeu) ; le sol, l'herbe et les personnages
  // restent.
  private hideDecor(): () => void {
    const holder = this.scene.getTransformNodeByName("map-objects");
    const restoreMeshes = this.hideMeshes(/^(decor-merged|map-outside)/);
    if (!holder?.isEnabled()) return restoreMeshes;
    holder.setEnabled(false);
    return () => {
      holder.setEnabled(true);
      restoreMeshes();
    };
  }

  // Maillages racines dont le nom correspond, masqués (l'herbe et les fleurs semées : « scatter-… »).
  private hideMeshes(pattern: RegExp): () => void {
    const meshes = this.scene.meshes.filter((mesh) => !mesh.parent && pattern.test(mesh.name) && mesh.isEnabled(false));
    for (const mesh of meshes) mesh.setEnabled(false);
    return () => {
      for (const mesh of meshes) mesh.setEnabled(true);
    };
  }

  // Un pixel calculé par pixel CSS (au lieu de la densité choisie par le jeu).
  private lowResolution(): () => void {
    const before = this.engine.getHardwareScalingLevel();
    this.engine.setHardwareScalingLevel(1);
    return () => this.engine.setHardwareScalingLevel(before);
  }

  // Un pixel calculé pour 8 pixels CSS de côté : la carte graphique n'a presque plus de pixels à remplir. Si l'image ne
  // s'accélère pas, ce n'est pas le remplissage des pixels qui freine.
  private tinyResolution(): () => void {
    const before = this.engine.getHardwareScalingLevel();
    this.engine.setHardwareScalingLevel(8);
    return () => this.engine.setHardwareScalingLevel(before);
  }

  // Plus rien n'est dessiné (l'image reste figée), mais le jeu, l'interface et le réseau continuent : si les images ne
  // s'accélèrent pas, le temps ne va pas au dessin mais au navigateur ou à une limite de l'appareil.
  private stopRendering(): () => void {
    const render = this.scene.render;
    this.scene.render = () => {};
    return () => (this.scene.render = render);
  }

  dispose() {
    this.undo?.();
    this.box.remove();
  }
}
