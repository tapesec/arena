import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { nameLifts, type NameBox } from "./nameLayout";
import type { ScreenPoint, ScreenProjector } from "./screenProjection";
import type { ClassId } from "@arena/shared";
import RAMPART_ICON from "../icons/rampart.svg?raw";
import { abilityColor, abilityIcon } from "../abilityBar";
import { ATTACK_SWORDS_SVG } from "../attackIcon";
import { createPoster, type Poster, type Wanted } from "./wantedPoster";

// Durée de vie d'un texte flottant et distance parcourue vers le haut, en pixels.
const TEXT_DURATION = 1.2;
const TEXT_RISE = 45;
// Hauteur au-dessus des pieds où apparaissent textes et indicateurs.
// Au-dessus de la tête des personnages agrandis (2,2 m).
const BADGE_HEIGHT = 2.6;
const INDICATOR_HEIGHT = 3.1;
// Over an auto attacked target, from bottom to top: the name, the control indicator, then the crossed swords (moved up
// above it, see styles.css). The indicator then sits this many pixels above the name's screen point (half the name and
// half the indicator), whatever the zoom.
const INDICATOR_OVER_NAME = 22;
const TEXT_HEIGHT = 3.35;
// Au-delà, les textes les plus anciens disparaissent (évite d'encombrer l'écran).
const MAX_TEXTS = 60;
// Regroupement des textes d'une même tête (décidé le 2026-11-21) : un même texte (Root, Immunisé…) n'est pas répété
// pendant DUPLICATE_WINDOW secondes ; les dégâts (ou soins) non critiques arrivés en MERGE_WINDOW secondes s'additionnent
// en un seul chiffre ; les autres textes s'empilent, chacun sur sa ligne (LINE_HEIGHT pixels), au lieu de se superposer.
const DUPLICATE_WINDOW = 0.5;
const MERGE_WINDOW = 0.35;
// Own damage numbers are larger (see .float-damageMine): the lines are spaced for them.
const LINE_HEIGHT = 30;
const MAX_LINES = 6;
const AMOUNT = /^([+-])(\d+)$/;
// The local player's own numbers pop in: they start POP_SCALE times bigger and settle over POP_TIME seconds
// (again when a merged hit adds to them).
const POP_SCALE = 1.7;
const POP_TIME = 0.16;
// Reduced motion: no pop, and no squash of the hit character (see PlayerVisual.flashHit).
export const REDUCED_MOTION = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
// Health bar above the current target (Warcraft 3 style): just under its name, the cast bar of an enemy goes below it.
const TARGET_BAR_OFFSET = 9;
const TARGET_BAR_HEIGHT = 9;
// A name takes half its height on each side of its point, more above with a chevron or swords; how fast it slides to
// its place in a melee (per second).
const NAME_HALF_HEIGHT = 8;
const CHEVRON_HEIGHT = 22;
const CONTROL_HEIGHT = 30;
// The poster of a prey: over all that (px), and how long it takes to fall (s, see .wanted-over).
const POSTER_GAP = 6;
const TEXT_ASIDE = 28;
const POSTER_FALL = 0.4;
const NAME_SLIDE = 12;
// The cast of an enemy under its name (its icon).
const CAST_HEIGHT = 20;

// "damageMine": damage dealt by the local player (bigger, with a pop), "damageDealt": by its allies.
export type FloatingTextStyle = "damageMine" | "damageDealt" | "damageTaken" | "heal" | "info" | "control";
// Rempart : icône bleue sur un joueur de son camp, rouge sur un adversaire.
export type StatusIndicator = "mez" | "stun" | "taunt" | "rampartAlly" | "rampartEnemy";

interface FloatingText {
  element: HTMLDivElement;
  anchor: TransformNode;
  age: number;
  // Petit décalage horizontal aléatoire, et ligne dans la pile des textes de la même tête (0 en bas).
  offsetX: number;
  line: number;
  text: string;
  style: FloatingTextStyle;
  big: boolean;
  // Montant d'un chiffre de dégâts ou de soin non critique, que les suivants viennent additionner.
  amount: number | null;
  // Age at which the pop started (see POP_SCALE), null for a text that does not pop.
  popAt: number | null;
}

// Health bar of the current target: one set of nodes, reused from target to target.
interface TargetBar {
  element: HTMLDivElement;
  fill: HTMLDivElement;
  // Part lost recently, which drains after the health (shows the size of each hit).
  trail: HTMLDivElement;
  gone: HTMLDivElement;
  playerId: string | null;
  // Last values written to the DOM, to touch it only when they change.
  ratio: number;
  lost: number;
  side: string;
}

interface Indicator {
  element: HTMLDivElement;
  anchor: TransformNode;
  kind: StatusIndicator;
}

interface Badge {
  element: HTMLDivElement;
  anchor: TransformNode;
  // Contenu affiché (classe, texte, camp, état), pour ne toucher au DOM que s'il change.
  key: string;
  // Crossed swords over the name (auto attacked target): they stay, above a control indicator.
  attack: boolean;
  // Its place among the names of a melee (see nameLayout.ts): the target first, then one's own; dead, it neither moves
  // nor holds a place.
  rank: number;
  // When its character was first named: a steady order, or names would swap places.
  order: number;
  alive: boolean;
  chevron: boolean;
  // Half its width (px, measured once shown; 0: not yet), and how far it is raised now.
  half: number;
  lift: number;
  box: NameBox;
}

// Incantation d'un ennemi, sous son nom (décidé le 2026-11-21) : on voit qui prépare quoi sans le cibler. La progression
// avance localement entre deux mises à jour du serveur (20 par seconde).
interface CastPlate {
  element: HTMLDivElement;
  fill: HTMLDivElement;
  anchor: TransformNode;
  abilityId: string;
  elapsed: number;
  duration: number;
  // Number of the cast and the last elapsed time the server sent (the bar runs on its own in between).
  seq: number;
  served: number;
}

// Camp d'un joueur vu par le joueur local : son texte au-dessus de la tête est bleu ou rouge.
// « self » : son propre personnage (pseudo doré, avec un chevron au-dessus pour le repérer dans la mêlée).
export type Side = "ally" | "enemy" | "self";
// Marque de la cible du joueur au-dessus de son pseudo : ennemie (rouge), alliée (vert), ou cachée par un obstacle (gris).
// "attack": an enemy the local player is auto-attacking (crossed swords instead of the chevron).
export type TargetMark = "enemy" | "ally" | "blocked" | "attack";


// Couche HTML posée sur le canvas : badges de classe, textes flottants (dégâts, soins…)
// et indicateurs de contrôle au-dessus des têtes. Pilotée par la boucle de jeu, pas par React, pour rester légère.
export class WorldOverlay {
  private texts: FloatingText[] = [];
  private pool: HTMLDivElement[] = [];
  private indicators = new Map<string, Indicator>();
  private badges = new Map<string, Badge>();
  // Of the prey of a Contract; kept a moment once it is over, while it falls (seconds left; Infinity until then).
  private posters = new Map<string, Poster & { anchor: TransformNode; falls: number; half: number }>();
  private orders = new Map<string, number>();
  private nextOrder = 0;
  private casts = new Map<string, CastPlate>();
  private targetBar: TargetBar | null = null;
  private watchers = new Map<string, HTMLDivElement>();

  constructor(
    private container: HTMLElement,
    private projector: ScreenProjector,
  ) {
    document.fonts?.addEventListener("loadingdone", this.measureAgain);
  }

  // The names' font has arrived: their widths have changed.
  private measureAgain = () => {
    for (const badge of this.badges.values()) badge.half = 0;
  };

  // delay : secondes avant l'apparition (par exemple le temps de vol d'un projectile).
  // pop: a number of the local player (dealt, taken or healed); not those of the others, too many at once.
  // double: a blow that the gloves made strike double (golden, with a "×2"); a number of its own.
  // apart: never added to another number (the beads of a volley, decided on 2026-12-30).
  addText(anchor: TransformNode, text: string, style: FloatingTextStyle, big = false, delay = 0, pop = false, apart = false, double = false) {
    const age = -delay;
    // Même tête, même moment (un texte qui attend un projectile ne se mêle pas à un texte immédiat).
    const near = (other: FloatingText, window: number) =>
      other.anchor === anchor && other.age < 0 === age < 0 && Math.abs(other.age - age) < window;
    const match = AMOUNT.exec(text);
    if (match && Number(match[2]) === 0) return;
    const amount = match && !big && !apart && !double ? Number(match[2]) : null;
    if (amount !== null) {
      // Un chiffre du même genre vient d'apparaître sur cette tête : on l'additionne.
      const merged = this.texts.find((other) => other.amount !== null && other.style === style && near(other, MERGE_WINDOW));
      if (merged) {
        merged.amount! += amount;
        merged.text = `${match![1]}${merged.amount}`;
        merged.element.textContent = merged.text;
        // Something of the local player's added to the number: it pops (again).
        if (pop && !REDUCED_MOTION) merged.popAt = Math.max(0, merged.age);
        return;
      }
    } else if (!match && this.texts.some((other) => other.text === text && other.style === style && near(other, DUPLICATE_WINDOW))) {
      // Un même libellé (Root, Immunisé…) ne se répète pas ; un critique de même valeur, lui, s'affiche.
      return;
    }
    if (this.texts.length >= MAX_TEXTS) this.recycle(this.texts.shift()!);
    // Première ligne où le texte ne recouvre aucun texte de cette tête, compte tenu de leur montée.
    const rise = (other: FloatingText) => (Math.max(0, other.age) / TEXT_DURATION) * TEXT_RISE + other.line * LINE_HEIGHT;
    const neighbours = this.texts.filter((other) => other.anchor === anchor).map(rise);
    const start = (Math.max(0, age) / TEXT_DURATION) * TEXT_RISE;
    // (The beads of a volley come so close together that the one before has barely risen: a little less room, or each would skip a line.)
    const room = apart ? LINE_HEIGHT * 0.8 : LINE_HEIGHT;
    let line = 0;
    while (line < MAX_LINES && neighbours.some((y) => Math.abs(y - (start + line * LINE_HEIGHT)) < room)) line++;
    const element = this.pool.pop() ?? document.createElement("div");
    element.className = `float-text float-${style}${big || double ? " float-big" : ""}${double ? " float-double" : ""}`;
    element.textContent = text;
    this.container.appendChild(element);
    element.style.opacity = "0";
    const popAt = pop && !REDUCED_MOTION ? Math.max(0, age) : null;
    // Beside the poster of a prey, not over it.
    let aside = 0;
    for (const poster of this.posters.values()) if (poster.anchor === anchor) aside = (poster.half ||= poster.element.offsetWidth / 2) + TEXT_ASIDE;
    this.texts.push({ element, anchor, age, offsetX: (Math.random() - 0.5) * 24 + aside, line, text, style, big, amount, popAt });
  }

  // Affiche (ou retire, avec null) l'indicateur de contrôle d'un joueur.
  setIndicator(playerId: string, anchor: TransformNode, kind: StatusIndicator | null) {
    // An indicator (Zzz, stars, !!!…) takes the chevron's place (own character or target), just above the name; the
    // crossed swords of auto attack stay, moved up above the indicator.
    this.badges.get(playerId)?.element.classList.toggle("nameplate-has-indicator", !!kind);
    const current = this.indicators.get(playerId);
    if (current?.kind === kind) return;
    current?.element.remove();
    this.indicators.delete(playerId);
    if (!kind) return;

    const element = document.createElement("div");
    element.className = `status-indicator status-${kind}${kind.startsWith("rampart") ? " status-rampart" : ""}`;
    // Chaque lettre ou étoile est un élément à part, pour pouvoir l'animer en décalé.
    if (kind === "rampartAlly" || kind === "rampartEnemy") {
      // Protégé par le Rempart : l'icône du sort (une tour crénelée).
      const span = document.createElement("span");
      span.innerHTML = RAMPART_ICON;
      element.appendChild(span);
    } else {
      const symbols = { mez: ["Z", "z", "z"], stun: ["★", "★", "★"], taunt: ["!", "!", "!"] }[kind];
      for (const symbol of symbols) {
        const span = document.createElement("span");
        span.textContent = symbol;
        element.appendChild(span);
      }
    }
    this.container.appendChild(element);
    this.indicators.set(playerId, { element, anchor, kind });
  }

  // The poster of a prey (null: it is one no more), on top of its name and of what is above it.
  setWanted(playerId: string, anchor: TransformNode, wanted: Wanted | null) {
    let poster = this.posters.get(playerId);
    if (!wanted) {
      if (poster && poster.falls === Infinity) {
        poster.falls = POSTER_FALL;
        poster.element.classList.add("wanted-over");
      }
      return;
    }
    if (poster && poster.falls !== Infinity) {
      poster.element.remove();
      poster = undefined;
    }
    if (!poster) {
      poster = { ...createPoster(wanted), anchor, falls: Infinity, half: 0 };
      this.posters.set(playerId, poster);
      this.container.appendChild(poster.element);
    }
    const left = Math.round(Math.max(0, Math.min(1, wanted.left)) * 100) / 100;
    if (left === poster.left) return;
    poster.left = left;
    poster.line.style.transform = `scaleX(${left})`;
  }

  private placePosters(dt: number) {
    for (const [playerId, poster] of this.posters) {
      poster.falls -= dt;
      if (poster.falls <= 0 || poster.anchor.isDisposed()) {
        poster.element.remove();
        this.posters.delete(playerId);
        continue;
      }
      const badge = this.badges.get(playerId);
      const screen = this.toScreen(poster.anchor, BADGE_HEIGHT);
      poster.element.style.display = screen ? "" : "none";
      if (!screen) continue;
      const above = badge ? badge.lift + (badge.alive ? badge.box.above : NAME_HALF_HEIGHT) : 0;
      poster.element.style.transform = `translate(${screen.x}px, ${screen.y - above - POSTER_GAP}px) translate(-50%, -100%)`;
    }
  }

  // Au-dessus de la tête : un texte coloré selon le camp (le pseudo d'un allié, la classe d'un ennemi).
  setBadge(playerId: string, anchor: TransformNode, classId: ClassId | "", label: string, role: string, side: Side, alive: boolean, target: TargetMark | null = null) {
    const key = `${classId}|${label}|${role}|${side}|${alive}|${target}`;
    const current = this.badges.get(playerId);
    if (current?.key === key) return;
    // Rebuilt in the place it had (no jump when it becomes the target).
    const lift = current?.lift ?? 0;
    let order = this.orders.get(playerId);
    if (order === undefined) this.orders.set(playerId, (order = this.nextOrder++));
    current?.element.remove();
    this.badges.delete(playerId);
    if (!classId) return;

    const element = document.createElement("div");
    // A control indicator already shown keeps hiding the chevron of the rebuilt badge.
    const indicator = this.indicators.has(playerId) ? " nameplate-has-indicator" : "";
    element.className = `nameplate nameplate-${side}${alive ? "" : " nameplate-dead"}${indicator}`;
    // Chevron : celui de la cible (plus gros, animé, à sa couleur), sinon celui de son propre personnage (doré, fixe).
    if (alive && (target || side === "self")) {
      const chevron = document.createElement("span");
      chevron.className = target ? `nameplate-chevron nameplate-target nameplate-target-${target}` : "nameplate-chevron";
      // Auto-attacked enemy: crossed swords instead of the chevron.
      if (target === "attack") chevron.innerHTML = ATTACK_SWORDS_SVG;
      else chevron.textContent = "▼";
      element.append(chevron);
    }
    const text = document.createElement("span");
    text.className = "nameplate-label";
    text.textContent = label;
    if (role) {
      const small = document.createElement("small");
      small.textContent = `, ${role}`;
      text.append(small);
    }
    element.append(text);
    this.container.appendChild(element);
    this.badges.set(playerId, {
      element,
      anchor,
      key,
      attack: alive && target === "attack",
      rank: target ? 0 : side === "self" ? 1 : 2,
      order,
      alive,
      chevron: alive && (!!target || side === "self"),
      half: 0,
      lift,
      box: { x: 0, y: 0, half: 0, above: 0, below: 0 },
    });
  }

  // Health bar above the current target (null to hide it), team coloured: "enemy" or "ally". Anchored like its name,
  // so it is shown only while the name is. lost: greatest life taken off for a while, hatched at the end of the bar.
  setTargetBar(playerId: string | null, hp: number, maxHp: number, lost: number, side: "enemy" | "ally") {
    let bar = this.targetBar;
    if (!playerId || !this.badges.has(playerId)) {
      if (bar && bar.playerId) {
        bar.playerId = null;
        bar.element.style.display = "none";
      }
      return;
    }
    if (!bar) {
      const element = document.createElement("div");
      element.className = "target-bar";
      element.setAttribute("aria-hidden", "true");
      const trail = document.createElement("div");
      trail.className = "target-bar-trail";
      const fill = document.createElement("div");
      fill.className = "target-bar-fill";
      const gone = document.createElement("div");
      gone.className = "target-bar-lost";
      element.append(trail, fill, gone);
      this.container.appendChild(element);
      bar = this.targetBar = { element, fill, trail, gone, playerId: null, ratio: -1, lost: 0, side: "" };
    }
    const whole = maxHp + lost;
    const ratio = whole > 0 ? Math.max(0, Math.min(1, hp / whole)) : 0;
    const share = whole > 0 ? lost / whole : 0;
    if (bar.lost !== share) {
      bar.lost = share;
      bar.gone.style.width = `${share * 100}%`;
    }
    if (bar.playerId !== playerId) {
      // New target: no draining trail from the previous one.
      bar.playerId = playerId;
      bar.element.style.display = "";
      for (const part of [bar.trail, bar.gone]) part.classList.add("target-bar-snap");
      bar.gone.style.width = `${share * 100}%`;
      bar.trail.style.transform = `scaleX(${ratio})`;
      void bar.trail.offsetWidth;
      for (const part of [bar.trail, bar.gone]) part.classList.remove("target-bar-snap");
      bar.ratio = -1;
    }
    if (bar.side !== side) {
      bar.side = side;
      bar.element.className = `target-bar target-bar-${side}`;
    }
    if (Math.abs(bar.ratio - ratio) > 0.001) {
      bar.ratio = ratio;
      bar.fill.style.transform = `scaleX(${ratio})`;
      bar.trail.style.transform = `scaleX(${ratio})`;
    }
  }

  // Affiche (ou retire, avec un abilityId vide) l'incantation d'un joueur sous son nom.
  setCast(playerId: string, anchor: TransformNode, abilityId: string, elapsed: number, duration: number, seq: number) {
    const current = this.casts.get(playerId);
    if (!abilityId || duration <= 0) {
      current?.element.remove();
      this.casts.delete(playerId);
      return;
    }
    if (current?.abilityId === abilityId && current.seq === seq) {
      // Re-synced when the server is ahead, or when its value went back (a hit set the cast back, see castPushback).
      if (elapsed > current.elapsed || elapsed < current.served) current.elapsed = elapsed;
      current.served = elapsed;
      current.duration = duration;
      return;
    }
    current?.element.remove();
    const element = document.createElement("div");
    element.className = "world-cast";
    const icon = document.createElement("span");
    icon.className = "world-cast-icon";
    icon.style.color = abilityColor(abilityId);
    const svg = abilityIcon(abilityId);
    if (svg) icon.innerHTML = svg;
    else icon.style.display = "none";
    const bar = document.createElement("div");
    bar.className = "world-cast-bar";
    const fill = document.createElement("div");
    fill.className = "world-cast-fill";
    fill.style.background = abilityColor(abilityId);
    bar.append(fill);
    element.append(icon, bar);
    this.container.appendChild(element);
    this.casts.set(playerId, { element, fill, anchor, abilityId, elapsed, duration, seq, served: elapsed });
  }

  // Name of someone who watches, above their head in the stands (at: null, not in sight).
  setWatcher(id: string, name: string, own: boolean, at: { x: number; y: number; z: number } | null) {
    let element = this.watchers.get(id);
    if (!element) {
      element = document.createElement("div");
      element.className = `watcher-name${own ? " watcher-own" : ""}`;
      element.textContent = name;
      this.container.appendChild(element);
      this.watchers.set(id, element);
    }
    const screen = at && this.projector.project(at.x, at.y, at.z);
    element.style.display = screen?.visible ? "" : "none";
    if (screen?.visible) element.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, -100%)`;
  }

  // Those who have left.
  keepWatchers(present: { has(id: string): boolean } | undefined) {
    for (const [id, element] of this.watchers) {
      if (present?.has(id)) continue;
      element.remove();
      this.watchers.delete(id);
    }
  }

  // Les textes rattachés à un joueur disparu sont retirés à la prochaine mise à jour.
  removePlayer(playerId: string) {
    this.indicators.get(playerId)?.element.remove();
    this.indicators.delete(playerId);
    this.badges.get(playerId)?.element.remove();
    this.badges.delete(playerId);
    this.posters.get(playerId)?.element.remove();
    this.posters.delete(playerId);
    this.orders.delete(playerId);
    this.casts.get(playerId)?.element.remove();
    this.casts.delete(playerId);
    if (this.targetBar?.playerId === playerId) this.setTargetBar(null, 0, 0, 0, "enemy");
  }

  update(dt: number) {
    // À l'envers : un texte terminé est retiré sans sauter le suivant.
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const text = this.texts[i];
      text.age += dt;
      if (text.age >= TEXT_DURATION || text.anchor.isDisposed()) {
        this.removeText(text);
        continue;
      }
      if (text.age < 0) continue;
      const progress = text.age / TEXT_DURATION;
      const screen = this.toScreen(text.anchor, TEXT_HEIGHT);
      if (!screen) {
        text.element.style.opacity = "0";
        continue;
      }
      const popAge = text.popAt === null ? POP_TIME : text.age - text.popAt;
      const pop = popAge < POP_TIME ? 1 + (POP_SCALE - 1) * (1 - popAge / POP_TIME) ** 2 : 1;
      text.element.style.transform =
        `translate(${screen.x + text.offsetX}px, ${screen.y - progress * TEXT_RISE - text.line * LINE_HEIGHT}px) translate(-50%, -50%)` +
        (pop !== 1 ? ` scale(${pop.toFixed(3)})` : "");
      // Pleinement visible, puis s'estompe sur le dernier tiers.
      text.element.style.opacity = String(progress < 0.66 ? 1 : 1 - (progress - 0.66) / 0.34);
    }

    this.placeNames(dt);
    this.placePosters(dt);

    for (const [playerId, indicator] of this.indicators) {
      // Under the crossed swords of an auto attacked target, right above the name: placed from the name, in pixels.
      const badge = this.badges.get(playerId);
      const swords = badge?.attack;
      const screen = this.toScreen(indicator.anchor, swords ? BADGE_HEIGHT : INDICATOR_HEIGHT);
      indicator.element.style.opacity = screen ? "1" : "0";
      if (screen) indicator.element.style.transform = `translate(${screen.x}px, ${screen.y - (swords ? INDICATOR_OVER_NAME : 0) - (badge?.lift ?? 0)}px) translate(-50%, -50%)`;
    }


    const bar = this.targetBar;
    if (bar?.playerId) {
      const badge = this.badges.get(bar.playerId);
      const screen = badge && this.toScreen(badge.anchor, BADGE_HEIGHT);
      bar.element.style.display = screen ? "" : "none";
      if (screen) bar.element.style.transform = `translate(${screen.x}px, ${screen.y - badge.lift}px) translate(-50%, 0) translateY(${TARGET_BAR_OFFSET}px)`;
    }

    for (const [playerId, cast] of this.casts) {
      cast.elapsed = Math.min(cast.duration, cast.elapsed + dt);
      const screen = this.toScreen(cast.anchor, BADGE_HEIGHT);
      cast.element.style.display = screen ? "" : "none";
      if (!screen) continue;
      // Just below the name (and below the target's health bar).
      const below = bar?.playerId === playerId ? TARGET_BAR_OFFSET + TARGET_BAR_HEIGHT : 0;
      cast.element.style.transform = `translate(${screen.x}px, ${screen.y - (this.badges.get(playerId)?.lift ?? 0)}px) translate(-50%, 0) translateY(${10 + below}px)`;
      cast.fill.style.width = `${(cast.elapsed / cast.duration) * 100}%`;
    }
  }

  dispose() {
    document.fonts?.removeEventListener("loadingdone", this.measureAgain);
    for (const text of this.texts) text.element.remove();
    for (const indicator of this.indicators.values()) indicator.element.remove();
    for (const badge of this.badges.values()) badge.element.remove();
    for (const cast of this.casts.values()) cast.element.remove();
    this.casts.clear();
    this.targetBar?.element.remove();
    this.targetBar = null;
    this.texts = [];
    this.indicators.clear();
    this.badges.clear();
    for (const poster of this.posters.values()) poster.element.remove();
    this.posters.clear();
  }

  // The names over the heads, those that would write over one another spread upwards (see nameLayout.ts).
  private readonly placed: Badge[] = [];
  private readonly boxes: NameBox[] = [];
  private readonly lifts: number[] = [];
  private placeNames(dt: number) {
    const { placed, boxes } = this;
    placed.length = boxes.length = 0;
    for (const [playerId, badge] of this.badges) {
      const screen = this.toScreen(badge.anchor, BADGE_HEIGHT);
      badge.element.style.display = screen ? "" : "none";
      if (!screen) continue;
      const box = badge.box;
      box.x = screen.x;
      box.y = screen.y;
      if (!badge.alive) {
        badge.lift = 0;
        badge.element.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, -50%)`;
        continue;
      }
      if (!badge.half) badge.half = badge.element.offsetWidth / 2;
      box.half = badge.half;
      // A control indicator (Zzz, stars) takes the chevron's place, under the swords of an auto attacked target.
      const controlled = this.indicators.has(playerId);
      box.above = NAME_HALF_HEIGHT + (controlled ? CONTROL_HEIGHT : 0) + (badge.chevron && (!controlled || badge.attack) ? CHEVRON_HEIGHT : 0);
      const bar = this.targetBar?.playerId === playerId ? TARGET_BAR_HEIGHT : 0;
      box.below = NAME_HALF_HEIGHT + bar + (this.casts.has(playerId) ? CAST_HEIGHT : 0);
      box.raised = badge.lift > 1;
      placed.push(badge);
    }
    placed.sort((a, b) => a.rank - b.rank || a.order - b.order);
    for (const badge of placed) boxes.push(badge.box);
    nameLifts(boxes, this.lifts);
    const slide = 1 - Math.exp(-NAME_SLIDE * dt);
    placed.forEach((badge, i) => {
      badge.lift += (this.lifts[i] - badge.lift) * slide;
      badge.element.style.transform = `translate(${badge.box.x}px, ${badge.box.y - badge.lift}px) translate(-50%, -50%)`;
    });
  }

  // Position à l'écran (en pixels CSS) d'un point situé à "height" au-dessus de l'ancre, ou null s'il est hors champ.
  // L'objet renvoyé est réutilisé : à lire avant l'appel suivant.
  private toScreen(anchor: TransformNode, height: number): ScreenPoint | null {
    const position = anchor.getAbsolutePosition();
    const screen = this.projector.project(position.x, position.y + height, position.z);
    return screen.visible ? screen : null;
  }

  private removeText(text: FloatingText) {
    const index = this.texts.indexOf(text);
    if (index >= 0) this.texts.splice(index, 1);
    this.recycle(text);
  }

  // Les éléments sont réutilisés plutôt que recréés à chaque texte.
  private recycle(text: FloatingText) {
    text.element.remove();
    this.pool.push(text.element);
  }
}
