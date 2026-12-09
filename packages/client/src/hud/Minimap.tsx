import { useEffect, useRef, useState } from "react";
import { ARENA_MAP, CONTROL_RULES, START_ZONES, controlFrame, normalizeControl } from "@arena/shared";
import { t } from "../i18n";
import { readItem, writeItem } from "../storage";
import { useHudStore, type ControlFrame, type MinimapFrame } from "../store";
import { minimapBackground } from "./minimapBackground";
import { PING_GAP } from "../game/commonSounds";
import { IS_TOUCH } from "../touch";

// Minicarte (contrôle de zones), en bas à gauche : la carte vue du dessus, nord en haut, avec les trois zones teintées
// selon le camp qui les tient (bleu : son camp, rouge : l'adversaire), la prise en cours autour de chaque stèle (qui
// clignote si elle est disputée), les zones de départ protégées, sa position, celles de son équipe et des ennemis
// visibles, et le cercle de la zone de jeu qui se resserre. Le cadenas la déverrouille : on la déplace alors en la
// tirant ; sa place est retenue dans le navigateur.

const SIZE = 190;
// Écrans tactiles : plus petite (dessinée en SIZE, affichée en DISPLAY) et en haut à gauche, le bas à gauche étant au
// joystick. Place retenue à part (celle du PC n'a pas de sens sur un téléphone).
const DISPLAY = IS_TOUCH ? 130 : SIZE;
const POSITION_KEY = IS_TOUCH ? "arena.minimap.position.touch" : "arena.minimap.position";
const MARGIN = 12;
// En haut à gauche : un « bottom » trop grand est ramené au haut de l'écran par clampPosition, même après rotation.
const DEFAULT_POSITION: Position = IS_TOUCH ? { left: MARGIN, bottom: 100000 } : { left: MARGIN, bottom: MARGIN };
const ALLY = "#6fa3ff";
const ENEMY = "#ff6f6f";
const ZONE_NAMES = ["A", "B", "C"];

const MAP_SIZE = ARENA_MAP.size;
const CONTROL = normalizeControl(ARENA_MAP.control);
const FRAME = controlFrame(ARENA_MAP.starts, CONTROL);
// Pixels de la minicarte par mètre ; point du monde → point de la minicarte (z vers le haut).
const K = SIZE / MAP_SIZE;
const toX = (x: number) => (x + MAP_SIZE / 2) * K;
const toY = (z: number) => (MAP_SIZE / 2 - z) * K;

interface Position {
  left: number;
  bottom: number;
}

// Place gardée dans la fenêtre (une place retenue sur un grand écran peut dépasser d'un plus petit).
function clampPosition(p: Position): Position {
  const top = IS_TOUCH ? MARGIN : 0;
  return {
    left: Math.max(0, Math.min(window.innerWidth - DISPLAY, p.left)),
    bottom: Math.max(0, Math.min(window.innerHeight - DISPLAY - top, p.bottom)),
  };
}

function savedPosition(): Position | null {
  try {
    const value = JSON.parse(readItem(POSITION_KEY) ?? "null") as Position | null;
    return value && Number.isFinite(value.left) && Number.isFinite(value.bottom) ? value : null;
  } catch {
    return null;
  }
}

// Ping rouge de l'arrivée du Kraken : durée (s) et nombre de cercles qui partent ensemble en décalé.
const PING_SECONDS = 4;
const PING_WAVES = 3;
// Chaque cercle part PING_GAP s après le précédent (au rythme du son, voir commonSounds.ts), s'élargit en PING_CYCLE s
// et repart.
const PING_CYCLE = 1.35;

export function Minimap() {
  const phase = useHudStore((s) => s.match?.phase);
  const control = useHudStore((s) => s.match?.control);
  const frame = useHudStore((s) => s.minimap);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [background, setBackground] = useState<HTMLCanvasElement | null>(null);
  const [locked, setLocked] = useState(true);
  const [position, setPosition] = useState<Position>(() => savedPosition() ?? DEFAULT_POSITION);
  const positionRef = useRef(position);
  positionRef.current = position;
  const drag = useRef<{ x: number; y: number; start: Position } | null>(null);
  useEffect(() => {
    // Redessine à la nouvelle taille de fenêtre (la place affichée est recalculée par clampPosition).
    const onResize = () => setPosition((p) => ({ ...p }));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [blink, setBlink] = useState(false);
  // Ping rouge (arrivée du Kraken) : redessiné en continu tant qu'il dure.
  const ping = useHudStore((s) => s.minimapPing);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!ping) return;
    const timer = setInterval(() => {
      setTick((n) => n + 1);
      if (performance.now() - ping.at > PING_SECONDS * 1000) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [ping]);

  useEffect(() => {
    void minimapBackground().then(setBackground);
  }, []);
  // Clignotement d'une prise disputée.
  useEffect(() => {
    if (!control?.zones.some((zone) => zone.contested)) return;
    const timer = setInterval(() => setBlink((b) => !b), 300);
    return () => clearInterval(timer);
  }, [control?.zones.some((zone) => zone.contested)]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx && control) draw(ctx, background, control, frame, blink, ping);
  });

  if (!control || (phase !== "preparation" && phase !== "fighting")) return null;

  const onPointerDown = (event: React.PointerEvent) => {
    if (locked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, start: clampPosition(position) };
  };
  const onPointerMove = (event: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setPosition(clampPosition({ left: d.start.left + event.clientX - d.x, bottom: d.start.bottom - (event.clientY - d.y) }));
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    writeItem(POSITION_KEY, JSON.stringify(positionRef.current));
  };

  return (
    <div
      className={`minimap${locked ? "" : " minimap-unlocked"}`}
      style={{ ...clampPosition(position), width: DISPLAY, height: DISPLAY }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <canvas ref={canvasRef} width={SIZE} height={SIZE} />
      <button
        className="minimap-lock"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => setLocked((l) => !l)}
        title={t(locked ? "minimap.unlock" : "minimap.lock")}
        aria-label={t(locked ? "minimap.unlock" : "minimap.lock")}
      >
        {locked ? "🔒" : "🔓"}
      </button>
    </div>
  );
}

// Extérieur de la zone de jeu en finale.
const OUTSIDE_ZONE = "rgba(220, 40, 30, 0.38)";

function sideColor(side: "ally" | "enemy" | null, alpha: number): string {
  if (side === "ally") return `rgba(111, 163, 255, ${alpha})`;
  if (side === "enemy") return `rgba(255, 111, 111, ${alpha})`;
  return `rgba(255, 255, 255, ${alpha})`;
}

function draw(
  ctx: CanvasRenderingContext2D,
  background: HTMLCanvasElement | null,
  control: ControlFrame,
  frame: MinimapFrame | null,
  blink: boolean,
  ping: { x: number; z: number; at: number } | null,
) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  if (background) ctx.drawImage(background, 0, 0, SIZE, SIZE);
  else {
    ctx.fillStyle = "#5d8a46";
    ctx.fillRect(0, 0, SIZE, SIZE);
  }
  // Zones : bande entre deux limites, perpendiculaires à l'axe des départs, teintée selon le camp qui la tient.
  if (FRAME) {
    const bounds = [-MAP_SIZE * 2, FRAME.cuts[0], FRAME.cuts[1], MAP_SIZE * 2];
    const across = MAP_SIZE * 2;
    const point = (s: number, t: number) => [toX(FRAME.ax + FRAME.ux * s - FRAME.uz * t), toY(FRAME.az + FRAME.uz * s + FRAME.ux * t)] as const;
    control.zones.forEach((zone, index) => {
      if (!zone.owner) return;
      ctx.fillStyle = sideColor(zone.owner, 0.22);
      ctx.beginPath();
      for (const [s, t] of [[bounds[index], -across], [bounds[index + 1], -across], [bounds[index + 1], across], [bounds[index], across]]) {
        const [x, y] = point(s, t);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    });
    // Limites entre zones, en tirets.
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    for (const cut of FRAME.cuts) {
      const [x1, y1] = point(cut, -across);
      const [x2, y2] = point(cut, across);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  // Zones de départ protégées : son camp en bleu, l'adversaire en rouge (dans l'ordre de START_ZONES : l'Aube puis le
  // Crépuscule).
  START_ZONES.forEach((zone, camp) => {
    const radius = Math.max(zone.radius, CONTROL_RULES.spawnProtectionRadius) * K;
    ctx.strokeStyle = camp === control.myCamp ? ALLY : ENEMY;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(toX(zone.x), toY(zone.z), radius, 0, Math.PI * 2);
    ctx.stroke();
  });
  // Zone de jeu qui se resserre (finale) : l'extérieur, où l'on prend des dégâts, teinté de rouge (décidé le
  // 2026-12-09), et sa limite.
  if (control.shrinkRadius > 0 && control.shrinkRadius < MAP_SIZE) {
    ctx.fillStyle = OUTSIDE_ZONE;
    ctx.beginPath();
    ctx.rect(0, 0, SIZE, SIZE);
    ctx.arc(toX(0), toY(0), control.shrinkRadius * K, 0, Math.PI * 2);
    ctx.fill("evenodd");
    ctx.strokeStyle = "rgba(255, 90, 60, 0.95)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(toX(0), toY(0), control.shrinkRadius * K, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Stèles : pastille à la couleur du camp qui tient la zone, arc de la prise en cours, lettre de la zone.
  CONTROL.steles.forEach((stele, index) => {
    const zone = control.zones[index];
    if (!zone) return;
    const x = toX(stele.x);
    const y = toY(stele.z);
    const r = 8;
    ctx.fillStyle = zone.contested && blink ? "rgba(255, 255, 255, 0.95)" : zone.owner ? sideColor(zone.owner, 0.95) : "rgba(40, 40, 40, 0.8)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(240, 240, 240, 0.9)";
    ctx.stroke();
    if (zone.capturer && zone.progress > 0) {
      ctx.strokeStyle = zone.capturer === "ally" ? ALLY : ENEMY;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, r + 3, -Math.PI / 2, -Math.PI / 2 + zone.progress * Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(ZONE_NAMES[index] ?? String(index + 1), x, y + 0.5);
  });
  // Ping rouge : un point et des cercles qui s'élargissent (PING_WAVES vagues), puis s'efface.
  const age = ping ? (performance.now() - ping.at) / 1000 : Infinity;
  if (ping && age < PING_SECONDS) {
    const x = toX(ping.x);
    const y = toY(ping.z);
    const fade = Math.min(1, (PING_SECONDS - age) / 0.6);
    for (let wave = 0; wave < PING_WAVES; wave++) {
      const t = (age - wave * PING_GAP) % PING_CYCLE;
      if (t < 0) continue;
      ctx.strokeStyle = `rgba(255, 70, 55, ${(1 - t / PING_CYCLE) * 0.95 * fade})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 4 + (t / PING_CYCLE) * 22, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(255, 70, 55, ${fade})`;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  if (!frame) return;
  // Ennemis visibles, coéquipiers, puis soi (flèche dans le sens où l'on regarde).
  const dot = (p: { x: number; z: number }, color: string, radius: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(toX(p.x), toY(p.z), radius, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const enemy of frame.enemies) dot(enemy, ENEMY, 2.5);
  for (const ally of frame.allies) dot(ally, ALLY, 2.5);
  if (frame.self) {
    const { x, z, facing } = frame.self;
    ctx.save();
    ctx.translate(toX(x), toY(z));
    // facing : 0 vers +z (le haut de la minicarte), croissant vers la droite.
    ctx.rotate(facing);
    ctx.fillStyle = "#ffd36a";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4, 4);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
