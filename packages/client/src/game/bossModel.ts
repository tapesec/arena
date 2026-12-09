import "@babylonjs/core/Rendering/outlineRenderer"; // Effet de bord : active renderOutline (son contour).
import { outline } from "./characterAssets";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { Skeleton } from "@babylonjs/core/Bones/skeleton";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { assetUrl } from "../assets";
import type { SpoutWorld } from "./krakenSpout";
import { KrakenStain } from "./krakenStain";

// Le Kraken (boss neutre, décidé le 2026-12-06) : modèle généré avec Tripo Studio, avec des os ajoutés dans Blender
// (2026-12-07, script ~/devProject/tripo-out/boss-kraken/rig/rig.py) : trois tentacules levées (tentL, tentR à
// l'arrière, tentF devant à droite, 4 ou 5 os chacune) et la barre du bateau (wheel). Animé par le code : les tentacules
// ondulent, l'une d'elles fouette à chaque tir (le projectile part de sa pointe), la barre tourne un peu d'un bord sur
// l'autre, il se dresse pendant son Fracas des abysses et sombre à sa mort. Un peu plongé dans l'eau (MapControl.boss.y).

export const KRAKEN_FILE = "models/boss/kraken.glb";

// Modèle chargé d'avance (écran de chargement du jeu, voir Game), par scène : le premier Kraken de la scène le prend, les
// suivants rechargent le fichier (depuis le cache du navigateur). Un Kraken arrivé avant le préchargement (partie
// rejointe en cours) l'annule : le modèle ne serait chargé que pour rien.
const preloaded = new WeakMap<Scene, Promise<AssetContainer> | "taken">();

export function preloadKraken(scene: Scene): Promise<unknown> {
  let container = preloaded.get(scene);
  if (container === "taken") return Promise.resolve();
  if (!container) preloaded.set(scene, (container = LoadAssetContainerAsync(assetUrl(KRAKEN_FILE), scene)));
  return container;
}

function takeKraken(scene: Scene): Promise<AssetContainer> {
  const container = preloaded.get(scene);
  preloaded.set(scene, "taken");
  const load = () => LoadAssetContainerAsync(assetUrl(KRAKEN_FILE), scene);
  // Préchargement en échec : un nouvel essai.
  return container && container !== "taken" ? container.catch(load) : load();
}

// Hauteur du modèle (m). Le bas du modèle est à son point d'ancrage, placé par rapport à l'eau (MapControl.boss.y,
// placé par le jeu).
const HEIGHT = 7;
// Ondulation : amplitude (m) et période (s) du flottement, balancement (radians).
const BOB = 0.25;
const BOB_PERIOD = 3.2;
const SWAY = 0.05;
// FRONT_YAW tourne le modèle de Tripo face à la direction de son personnage (sa cible, ou son orientation de la carte).
const FRONT_YAW = Math.PI / 2;
// Mort : il sombre de SINK_DEAD mètres en SINK_SECONDS.
const SINK_DEAD = 6;
const SINK_SECONDS = 4;
// Tentacules : ondulation (radians par os, période en secondes, décalage entre deux os) et coup de fouet d'un tir
// (durée en secondes, amplitude en radians).
const WAVE = 0.18;
const WAVE_PERIOD = 2.6;
const WAVE_LAG = 0.7;
const WHIP_SECONDS = 0.8;
const WHIP = 0.5;
const WHIP_LAG = 0.05;
// Barre : elle tourne d'un bord sur l'autre (radians, période en secondes).
const WHEEL_TURN = 0.35;
const WHEEL_PERIOD = 5;
// Autres tentacules (armN_…, trouvées par le script) et moustaches (beardN_…) : ondulation plus discrète (radians par os),
// période (s) et décalage par tranche de l'os le long du membre.
const ARM_WAVE = 0.045;
const ARM_PERIOD = 3.4;
const ARM_LAG = 0.5;
// Tentacules qui tiennent une chaîne pendante (2026-12-08) : elles la bercent, plus amples et plus lentes (angle total
// réparti sur les os du membre, radians ; période en secondes).
const CARRY_SWING = 0.4;
const CARRY_PERIOD = 4.6;
const BEARD_WAVE = 0.1;
const BEARD_PERIOD = 1.9;
const BEARD_LAG = 0.8;
// Tête : elle pivote de gauche à droite (radians, période en secondes) et hoche un peu.
const HEAD_TURN = 0.22;
const HEAD_PERIOD = 7;
const HEAD_NOD = 0.05;
// Chaînes pendantes (chainN_0, chainN_1, chainN_end) : pendules pesants (gravité en m/s², amortissement par seconde).
// La même gravité fait tomber les gouttes (DRIP_EVERY).
const GRAVITY = 9.8;
const CHAIN_DAMPING = 2.4;
// Tentacules qui tirent, à tour de rôle.
const CHAINS = ["tentR", "tentL", "tentF"] as const;
type ChainName = (typeof CHAINS)[number];

interface Joint {
  node: TransformNode;
  rest: Quaternion;
  // Axes de flexion (repère de l'os), perpendiculaires à la direction de l'os.
  bend: Vector3;
  twist: Vector3;
}

// Membre secondaire (autre tentacule, moustache) : un os, sa tranche le long du membre et la phase de son membre.
interface Limb extends Joint {
  depth: number;
  phase: number;
  beard: boolean;
  // Angle de bercement par os s'il tient une chaîne, sinon 0.
  carry: number;
}

// Maillon de chaîne pendante : l'os, son repos, sa direction locale (vers l'os suivant), le point pesant au bout
// (position et vitesse, dans le monde) et les os de la racine du modèle jusqu'à lui (repères mis à jour dans cet ordre).
interface Link {
  node: TransformNode;
  rest: Quaternion;
  along: Vector3;
  child: TransformNode;
  tip: Vector3 | null;
  velocity: Vector3;
  ancestors: TransformNode[];
}

// Os de tentacule qui peut frôler la surface : prochain rond permis (s) et position à l'image précédente (sa vitesse).
interface Wet {
  node: TransformNode;
  timer: number;
  last: Vector3 | null;
}

interface Chain {
  joints: Joint[];
  phase: number;
  // Temps écoulé depuis le dernier coup de fouet (Infinity : aucun).
  whip: number;
}

export type BossPose = "idle" | "intro" | "shot" | "slam" | "hurt" | "death";

// L'eau de la carte, vue du Kraken : les particules d'eau (voir ambience.ts : kraken-ring, kraken-foam, kraken-splash,
// kraken-touch, kraken-drip, kraken-drop, kraken-ink) et les décors posés dessus.
export interface BossWater extends SpoutWorld {
  // Hauteur de l'eau seule en (x, z) (waterAt), -Infinity sans eau : le sol ne compte pas (contrairement aux colonnes du
  // Fracas, voir SpoutWorld).
  surface(x: number, z: number): number;
  // Pièce de décor de la carte posée à part (nénuphars sur l'eau verte), ou null.
  prop(asset: string): TransformNode | null;
  // Décors chargés (une pièce absente ne viendra plus), et place libre sur l'eau pour un objet de ce rayon.
  propsLoaded(): boolean;
  open(x: number, z: number, radius: number): boolean;
}

// Remous : grands ronds autour du corps (toutes les RING_EVERY secondes, au hasard autour), écume en couronne (rayon en
// m, une bouffée toutes les FOAM_EVERY s), ronds là où un os de tentacule frôle la surface (au plus un toutes les
// TOUCH_EVERY s par os ; gerbe au-delà de SPLASH_SPEED m/s), tourbillon à la mort.
const RING_EVERY = [1.1, 1.8];
const FOAM_EVERY = 0.09;
const FOAM_RADIUS = [1.4, 2.7];
const TOUCH_EVERY = [0.5, 1.1];
const TOUCH_BAND = 0.35;
const SPLASH_SPEED = 1.8;
// Au plus tant de ronds de tentacules par image (ils ne doivent pas tous partir ensemble).
const TOUCHES_PER_FRAME = 3;
// Gouttes qui tombent des tentacules et des chaînes hors de l'eau (2026-12-08) : une toutes les DRIP_EVERY s (au hasard
// entre les deux), d'un os à plus de DRIP_ABOVE m au-dessus de l'eau ; un petit rond où elle tombe. Chute libre : même
// pesanteur (GRAVITY) que la sorte « kraken-drip » (ambience.ts).
const DRIP_EVERY = [0.05, 0.15];
const DRIP_ABOVE = 0.4;
// Sursaut quand il prend des coups (2026-12-08, voir PlayerVisual : au plus toutes les quelques secondes) : il recule
// (m) et s'enfonce (m), penche en arrière (rad ; rotation.z négative : vers l'arrière), la tête part en arrière et secoue, ses tentacules se crispent (rad par
// os) ; sa peau blanchit un instant (FLASH_SECONDS, lueur blanche de FLASH_GLOW ajoutée à sa matière). Montée en
// FLINCH_RISE de la durée, puis retour.
const FLINCH_SECONDS = 0.7;
// Écart minimal entre deux sursauts (s), en jeu (PlayerVisual) comme dans l'aperçu de l'éditeur.
export const BOSS_FLINCH_EVERY = 3.5;
const FLINCH_RISE = 0.2;
const FLINCH_BACK = 0.35;
const FLINCH_SINK = 0.3;
const FLINCH_TILT = 0.09;
const FLINCH_HEAD = 0.28;
const FLINCH_SHAKE = 0.12;
const FLINCH_CURL = 0.1;
const FLASH_SECONDS = 0.18;
const FLASH_GLOW = 0.45;
// Sortie de l'eau (son arrivée, voir bossIntro.ts) : profondeur de départ (m) sous sa place.
const EMERGE_DEPTH = 9;
// Boîte englobante (tri des objets hors champ) : celle du modèle au repos, agrandie de BOUNDS_GROW (ses tentacules
// ondulent et fouettent). Elle suit son ancre, son flottement et le Fracas (il se dresse : c'est tout le modèle qui monte).
const BOUNDS_GROW = 1.5;

export class BossModel {
  private holder: TransformNode;
  private meshes: AbstractMesh[] = [];
  private skeletons: Skeleton[] = [];
  private time = Math.random() * 10;
  private deathTime: number | null = null;
  private disposed = false;
  // Maillages dessinés (avec des sommets) : leur boîte dit s'il est dans le champ de la caméra.
  private bodies: Mesh[] = [];
  // Lueur des matières de sa peau (modifiée pendant le flash d'un coup) et sa valeur d'origine.
  private skins: { glow: Color3; rest: Color3 }[] = [];
  private flashing = false;
  // Hors champ à l'image précédente : au retour, chaînes et remous repartent sans élan.
  private hidden = true;
  private chains = new Map<ChainName, Chain>();
  private wheel: Joint | null = null;
  private head: Joint | null = null;
  private limbs: Limb[] = [];
  private links: Link[] = [];
  private nextShooter = 0;
  // Pointe de la dernière tentacule qui a tiré : départ du projectile.
  private tip: TransformNode | null = null;
  // Eau de la carte (null : pas de remous) et minuteries des remous.
  water: BossWater | null = null;
  private ringTimer = 0;
  private foamTimer = 0;
  // Os des tentacules qui frôlent la surface, et ceux d'où tombent les gouttes (les mêmes et les bouts des chaînes).
  private wet: Wet[] = [];
  private dripping: TransformNode[] = [];
  private dripTimer = 0;
  // Temps depuis le dernier sursaut (Infinity : aucun en cours).
  private flinchTime = Infinity;
  // Gouttes en train de tomber : où et dans combien de secondes elles touchent l'eau.
  private drops: { x: number; z: number; left: number }[] = [];
  private readonly delta = new Quaternion();
  private readonly turn = new Quaternion();
  // Calculs des chaînes (swingChains), sans allocation à chaque image.
  private readonly before = new Vector3();
  private readonly offset = new Vector3();
  private readonly wanted = new Vector3();
  private readonly axis = new Vector3();
  private readonly inverse = new Matrix();
  // Sortie de l'eau : 0 au fond, 1 à sa place (réglé à chaque image pendant son arrivée, voir bossIntro.ts).
  emergence = 1;
  // Eau verte autour de lui, et ses nénuphars (voir krakenStain.ts).
  private readonly stainFx: KrakenStain;

  constructor(scene: Scene, parent: TransformNode) {
    this.stainFx = new KrakenStain(scene);
    this.holder = new TransformNode("kraken", scene);
    this.holder.parent = parent;
    void takeKraken(scene)
      .then((container) => {
        if (this.disposed) {
          container.dispose();
          return;
        }
        container.addAllToScene();
        const root = container.meshes[0];
        // Mis à l'échelle : HEIGHT mètres de haut, le bas posé sur son point d'ancrage. Mesuré seul, à l'origine (les
        // mesures sont dans le repère du monde : accroché, la place de son ancre les fausserait).
        const { min, max } = root.getHierarchyBoundingVectors(true);
        const scale = HEIGHT / Math.max(max.y - min.y, 1e-3);
        root.scaling.scaleInPlace(scale);
        root.position.y -= min.y * scale;
        root.parent = this.holder;
        this.meshes = container.meshes;
        this.skeletons = container.skeletons;
        for (const mesh of this.meshes) mesh.isPickable = false;
        // Matières de sa peau (PBR du glTF) et leur lueur d'origine, pour le flash d'un coup.
        for (const material of container.materials) {
          const glow = (material as { emissiveColor?: Color3 }).emissiveColor;
          if (glow) this.skins.push({ glow, rest: glow.clone() });
        }
        this.rig(container.transformNodes);
        this.widenBounds();
        this.setOutline(this.outlined);
      })
      .catch((error: unknown) => console.error("Kraken : chargement impossible", error));
  }

  // Contour sombre, dans le style des personnages (voir outline) ; au survol de la souris, il prend la couleur donnée,
  // plus épais (null : il revient au contour sombre).
  private outlined: { color: Color3; width: number } | null = null;
  setOutline(hover: { color: Color3; width: number } | null) {
    this.outlined = hover;
    if (hover) outline(this.meshes, hover.color, hover.width);
    else outline(this.meshes);
  }

  get loaded(): boolean {
    return this.meshes.length > 0;
  }

  // Consigne de l'eau verte autour de lui (0 à 1 ; réglée pendant son arrivée, voir bossIntro.ts).
  get stain(): number {
    return this.stainFx.goal;
  }

  set stain(value: number) {
    this.stainFx.goal = value;
  }

  // Sa place (l'ancre posée par le jeu ou l'éditeur), dont le modèle s'écarte en flottant, se dressant ou sursautant.
  private get anchor(): TransformNode | null {
    return this.holder.parent as TransformNode | null;
  }

  // Boîte englobante calculée une fois (modèle au repos, squelette appliqué, et sans lui par prudence), agrandie de
  // BOUNDS_GROW autour de son centre : le modèle sort du tri des objets hors champ (plus d'affichage forcé), et update
  // s'en sert pour ne pas animer ce qui ne se voit pas.
  private widenBounds() {
    this.bodies = this.meshes.filter((mesh): mesh is Mesh => mesh.getTotalVertices() > 0);
    for (const mesh of this.bodies) {
      const min = mesh.getBoundingInfo().minimum.clone();
      const max = mesh.getBoundingInfo().maximum.clone();
      mesh.refreshBoundingInfo({ applySkeleton: true, updatePositionsArray: false });
      min.minimizeInPlace(mesh.getBoundingInfo().minimum);
      max.maximizeInPlace(mesh.getBoundingInfo().maximum);
      const center = min.add(max).scaleInPlace(0.5);
      const half = max.subtract(min).scaleInPlace(0.5 * BOUNDS_GROW);
      mesh.getBoundingInfo().reConstruct(center.subtract(half), center.add(half), mesh.computeWorldMatrix(true));
    }
  }

  // Dans le champ de la caméra active (sa boîte agrandie, voir widenBounds).
  private get inView(): boolean {
    const camera = this.holder.getScene().activeCamera;
    if (!camera) return true;
    for (const mesh of this.bodies) if (camera.isInFrustum(mesh)) return true;
    return false;
  }

  // Os du modèle : les chaînes des tentacules (tentL0, tentL1… dans l'ordre) et la barre.
  private rig(nodes: TransformNode[]) {
    const byName = new Map(nodes.map((node) => [node.name, node]));
    const joint = (node: TransformNode, child: TransformNode | undefined): Joint => {
      node.rotationQuaternion ??= Quaternion.FromEulerVector(node.rotation);
      // Direction de l'os : vers l'os suivant (son propre axe y pour le dernier).
      const along = child && child.position.lengthSquared() > 1e-8 ? child.position.normalizeToNew() : Vector3.Up();
      const reference = Math.abs(along.y) > 0.9 ? Vector3.Right() : Vector3.Up();
      const bend = Vector3.Cross(along, reference).normalize();
      const twist = Vector3.Cross(along, bend).normalize();
      return { node, rest: node.rotationQuaternion.clone(), bend, twist };
    };
    CHAINS.forEach((name, index) => {
      const bones: TransformNode[] = [];
      for (let i = 0; byName.has(`${name}${i}`); i++) bones.push(byName.get(`${name}${i}`)!);
      if (!bones.length) return;
      this.chains.set(name, { joints: bones.map((bone, i) => joint(bone, bones[i + 1])), phase: index * 2.1, whip: Infinity });
    });
    // Autres tentacules et moustaches : chaque os fléchit autour d'un axe perpendiculaire à lui. Celles qui tiennent une
    // chaîne (l'os qui porte chainN_0) la bercent.
    const phases = new Map<string, number>();
    const carriers = new Set<string>();
    for (let c = 0; byName.has(`chain${c}_0`); c++) {
      const holder = /^arm\d+/.exec(byName.get(`chain${c}_0`)!.parent?.name ?? "");
      if (holder) carriers.add(holder[0]);
    }
    const depths = new Map<string, number>();
    for (const node of nodes) {
      const match = /^(arm|beard)(\d+)_(\d+)_/.exec(node.name);
      if (!match) continue;
      const limb = `${match[1]}${match[2]}`;
      if (!phases.has(limb)) phases.set(limb, phases.size * 1.7);
      const child = node.getChildTransformNodes(true).find((c) => /^(arm|beard)/.test(c.name));
      this.limbs.push({ ...joint(node, child), depth: Number(match[3]), phase: phases.get(limb)!, beard: match[1] === "beard", carry: 0 });
      depths.set(limb, Math.max(depths.get(limb) ?? 0, Number(match[3]) + 1));
    }
    for (const limb of this.limbs) {
      const name = /^arm\d+/.exec(limb.node.name)?.[0];
      if (name && carriers.has(name)) limb.carry = Math.max(ARM_WAVE, CARRY_SWING / depths.get(name)!);
    }
    // Tête : elle tourne autour de son os (vertical).
    const head = byName.get("head");
    if (head) {
      head.rotationQuaternion ??= Quaternion.FromEulerVector(head.rotation);
      // Axe y : vertical (pivoter) ; axe z : de côté (hocher, l'axe x du modèle pointe vers l'avant).
      this.head = { node: head, rest: head.rotationQuaternion.clone(), bend: Vector3.Up(), twist: Vector3.Forward() };
    }
    // Chaînes pendantes : deux maillons par chaîne, du haut vers le bas.
    for (let c = 0; byName.has(`chain${c}_0`); c++) {
      for (const [from, to] of [
        [`chain${c}_0`, `chain${c}_1`],
        [`chain${c}_1`, `chain${c}_end`],
      ]) {
        const node = byName.get(from);
        const child = byName.get(to);
        if (!node || !child) continue;
        node.rotationQuaternion ??= Quaternion.FromEulerVector(node.rotation);
        const ancestors: TransformNode[] = [];
        for (let n: TransformNode | null = node; n && n !== this.holder; n = n.parent as TransformNode | null) ancestors.unshift(n);
        this.links.push({ node, rest: node.rotationQuaternion.clone(), along: child.position.normalizeToNew(), child, tip: null, velocity: Vector3.Zero(), ancestors });
      }
    }
    const wheel = byName.get("wheel");
    if (wheel) {
      wheel.rotationQuaternion ??= Quaternion.FromEulerVector(wheel.rotation);
      // La barre tourne autour de son axe : celui de l'os (y), qui sort de la barre vers l'avant.
      this.wheel = { node: wheel, rest: wheel.rotationQuaternion.clone(), bend: Vector3.Up(), twist: Vector3.Up() };
    }
    // Os qui frôlent la surface (remous) : autres tentacules et moustaches, puis tentacules qui tirent.
    const wet = this.limbs.map((limb) => limb.node);
    for (const chain of this.chains.values()) for (const joint of chain.joints) wet.push(joint.node);
    this.wet = wet.map((node) => ({ node, timer: Math.random() * TOUCH_EVERY[1], last: null }));
    this.dripping = [...wet, ...this.links.map((link) => link.child)];
  }

  // Un bolt du Jet des abysses : une tentacule fouette, à tour de rôle. Retourne sa pointe (départ du projectile).
  shoot(): TransformNode | null {
    const name = CHAINS[this.nextShooter++ % CHAINS.length];
    const chain = this.chains.get(name);
    if (!chain) return null;
    chain.whip = 0;
    // Le pied de la tentacule fend l'eau : une gerbe.
    const foot = chain.joints[0].node.getAbsolutePosition();
    const water = this.water;
    const surface = water?.surface(foot.x, foot.z) ?? -Infinity;
    if (water && Number.isFinite(surface)) water.emit("kraken-splash", foot.x, surface + 0.05, foot.z, 14);
    this.tip = chain.joints[chain.joints.length - 1].node;
    return this.tip;
  }

  // Il accuse un coup : sursaut, gerbe et écume autour de lui.
  flinch() {
    if (this.deathTime !== null) return;
    this.flinchTime = 0;
    const water = this.water;
    if (!water) return;
    const body = this.holder.getAbsolutePosition();
    const surface = water.surface(body.x, body.z);
    if (!Number.isFinite(surface) || body.y > surface) return;
    water.emit("kraken-ring", body.x, surface + 0.03, body.z);
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + Math.random() * 0.6;
      const x = body.x + Math.cos(angle) * 2.2;
      const z = body.z + Math.sin(angle) * 2.2;
      water.emit("kraken-splash", x, surface + 0.05, z, 3);
      water.emit("kraken-foam", x, surface + 0.03, z);
    }
  }

  // Il perd de son encre (paliers de vie, voir PlayerVisual) : un nuage noir s'étale dans l'eau autour de lui.
  ink() {
    const water = this.water;
    if (!water || this.deathTime !== null) return;
    // Hors de l'eau, mesuré sur sa place (le parent), pas sur le corps qui se dresse pendant le Fracas.
    const body = this.anchor?.getAbsolutePosition() ?? this.holder.getAbsolutePosition();
    const surface = water.surface(body.x, body.z);
    if (!Number.isFinite(surface) || body.y > surface) return;
    for (let i = 0; i < 14; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 2.5 + Math.random() * 3;
      water.emit("kraken-ink", body.x + Math.cos(angle) * radius, surface + 0.04, body.z + Math.sin(angle) * radius);
    }
  }

  // Force du sursaut (0 à 1) : vite vers le recul, puis retour en douceur.
  private get flinchAmount(): number {
    const p = this.flinchTime / FLINCH_SECONDS;
    if (p >= 1) return 0;
    if (p < FLINCH_RISE) return Math.sin((p / FLINCH_RISE) * Math.PI * 0.5);
    return 0.5 + 0.5 * Math.cos(((p - FLINCH_RISE) / (1 - FLINCH_RISE)) * Math.PI);
  }

  get launchPoint(): TransformNode | null {
    return this.tip;
  }

  // À chaque image : flottement, tentacules, barre, Fracas (il se dresse), mort (il sombre). Hors du champ de la caméra,
  // seuls les horloges et sa place (flottement, sortie de l'eau, sursaut, mort) avancent : ni os ni remous.
  update(dt: number, alive: boolean, slamming: number) {
    this.time += dt;
    if (!alive && this.deathTime === null) this.deathTime = 0;
    if (alive) this.deathTime = null;
    const t = this.time;
    let y = Math.sin((t * Math.PI * 2) / BOB_PERIOD) * BOB;
    // Fracas des abysses : il se dresse pendant l'incantation (slamming de 0 à 1), puis retombe.
    const rise = Math.sin(Math.min(1, slamming) * Math.PI * 0.5);
    y += rise * 1.2;
    let dying = 0;
    if (this.deathTime !== null) {
      this.deathTime += dt;
      dying = Math.min(1, this.deathTime / SINK_SECONDS);
      y -= dying * SINK_DEAD;
    }
    // Sortie de l'eau : il remonte du fond, vite puis en ralentissant.
    const up = Math.min(1, Math.max(0, this.emergence));
    y -= (1 - (1 - (1 - up) ** 3)) * EMERGE_DEPTH;
    this.stainFx.update(dt, this.water, this.anchor?.getAbsolutePosition() ?? null, this.deathTime !== null);
    this.flinchTime += dt;
    const flinch = this.flinchAmount;
    y -= flinch * FLINCH_SINK;
    this.holder.position.y = y;
    // Recul : vers l'arrière de son orientation (+z de son parent : l'avant).
    this.holder.position.z = -flinch * FLINCH_BACK;
    this.holder.rotation.y = FRONT_YAW;
    this.holder.rotation.z = Math.sin(t * 0.9) * SWAY - flinch * FLINCH_TILT;
    this.holder.rotation.x = Math.sin(t * 0.7 + 1) * SWAY;
    // Peau qui blanchit un instant au coup : lueur blanche ajoutée à sa matière (pas de second passage du modèle).
    const flash = Math.max(0, 1 - this.flinchTime / FLASH_SECONDS) * FLASH_GLOW;
    if (flash > 0 || this.flashing) {
      this.flashing = flash > 0;
      for (const skin of this.skins) skin.glow.set(skin.rest.r + flash, skin.rest.g + flash, skin.rest.b + flash);
    }
    if (!this.inView) {
      // Les coups de fouet en cours se terminent hors champ ; les gouttes en l'air tombent sans qu'on les voie.
      for (const chain of this.chains.values()) chain.whip += dt;
      this.drops.length = 0;
      this.hidden = true;
      return;
    }
    const back = this.hidden;
    this.hidden = false;
    this.animateTentacles(dt, rise, dying);
    this.animateLimbs(rise, dying, flinch * FLINCH_CURL);
    if (this.head) {
      const turn =
        Math.sin((t * Math.PI * 2) / HEAD_PERIOD) * HEAD_TURN * (1 - dying) + (flinch > 0 ? Math.sin(this.flinchTime * Math.PI * 9) * flinch * FLINCH_SHAKE : 0);
      const nod = Math.sin((t * Math.PI * 2) / (HEAD_PERIOD * 0.45)) * HEAD_NOD + dying * 0.3 - flinch * FLINCH_HEAD;
      this.bendJoint(this.head, turn, nod);
    }
    this.swingChains(dt, back);
    this.stirWater(dt, alive, back);
    if (this.wheel) {
      const angle = Math.sin((t * Math.PI * 2) / WHEEL_PERIOD) * WHEEL_TURN * (1 - dying);
      Quaternion.RotationAxisToRef(this.wheel.bend, angle, this.turn);
      this.wheel.rest.multiplyToRef(this.turn, this.wheel.node.rotationQuaternion!);
    }
  }

  // Un os tourné depuis son repos : de bend autour de son axe de flexion, puis de twist autour de son axe de torsion.
  private bendJoint(joint: Joint, bend: number, twist: number) {
    Quaternion.RotationAxisToRef(joint.bend, bend, this.delta);
    Quaternion.RotationAxisToRef(joint.twist, twist, this.turn);
    this.delta.multiplyInPlace(this.turn);
    joint.rest.multiplyToRef(this.delta, joint.node.rotationQuaternion!);
  }

  // Ondulation de chaque tentacule (une vague qui monte de la base à la pointe), coup de fouet d'un tir, tentacules
  // levées pendant le Fracas, retombantes à la mort.
  private animateTentacles(dt: number, rise: number, dying: number) {
    const t = this.time;
    for (const chain of this.chains.values()) {
      chain.whip += dt;
      chain.joints.forEach((joint, i) => {
        const along = (i + 1) / chain.joints.length;
        const wave = Math.sin((t * Math.PI * 2) / WAVE_PERIOD + chain.phase - i * WAVE_LAG);
        const side = Math.cos((t * Math.PI * 2) / (WAVE_PERIOD * 1.7) + chain.phase - i * WAVE_LAG);
        // Coup de fouet : toute la tentacule s'y met, de la base à la pointe (la vague part de la base, WHIP_LAG plus
        // tard à chaque os), plus fort vers la pointe.
        const progress = (chain.whip - i * WHIP_LAG) / WHIP_SECONDS;
        const whip = progress > 0 && progress < 1 ? whipCurve(progress) * WHIP * (0.55 + 0.45 * along) : 0;
        const idle = (wave * WAVE * (0.5 + along) - rise * 0.35 + dying * 0.5) * (i === 0 ? 0.4 : 1);
        const bend = idle + whip;
        const twist = side * WAVE * 0.6 * along + whip * 0.25;
        this.bendJoint(joint, bend, twist);
      });
    }
  }

  // Autres tentacules (lentes, amples ensemble) et moustaches (plus vives) ; levées au Fracas, crispées d'un coup (curl),
  // retombantes à la mort.
  private animateLimbs(rise: number, dying: number, curl: number) {
    const t = this.time;
    for (const limb of this.limbs) {
      const wave = limb.beard ? BEARD_WAVE : limb.carry || ARM_WAVE;
      const period = limb.beard ? BEARD_PERIOD : limb.carry ? CARRY_PERIOD : ARM_PERIOD;
      const lag = limb.beard ? BEARD_LAG : ARM_LAG;
      const phase = (t * Math.PI * 2) / period + limb.phase - limb.depth * lag;
      const bend = Math.sin(phase) * wave - rise * (limb.beard ? 0 : 0.06) + dying * 0.08 - (limb.beard ? 0 : curl);
      const twist = Math.cos(phase * 0.8) * wave * 0.5;
      this.bendJoint(limb, bend, twist);
    }
  }

  // Chaînes pendantes : chaque maillon est un pendule pesant accroché à ce qui le porte. Son bout tombe sous la gravité,
  // retenu à la longueur du maillon ; quand le Kraken flotte, se dresse ou agite la tentacule qui le porte, il balance.
  // reset : retour dans le champ (le maillon repart au repos).
  private swingChains(frameDt: number, reset: boolean) {
    if (!this.links.length) return;
    const dt = Math.min(frameDt, 0.05);
    // Repères du monde à jour (les os viennent d'être tournés).
    this.holder.computeWorldMatrix(true);
    for (const link of this.links) {
      link.node.rotationQuaternion!.copyFrom(link.rest);
      for (const node of link.ancestors) node.computeWorldMatrix(true);
      link.child.computeWorldMatrix(true);
      const head = link.node.getAbsolutePosition();
      const restTip = link.child.getAbsolutePosition();
      const length = Vector3.Distance(head, restTip);
      if (length < 1e-4) continue;
      // Premier passage, retour dans le champ, image très en retard (onglet en arrière-plan) ou attache qui a sauté
      // (Kraken déplacé dans l'éditeur) : le maillon repart au repos, sans élan.
      if (!link.tip || reset || frameDt > 0.1 || Vector3.Distance(link.tip, head) > length * 1.5) {
        link.tip = (link.tip ?? new Vector3()).copyFrom(restTip);
        link.velocity.setAll(0);
      }
      const tip = link.tip;
      // Gravité, amortissement, puis bout ramené à la longueur du maillon (la vitesse suit le déplacement réel).
      const before = this.before.copyFrom(tip);
      link.velocity.y -= GRAVITY * dt;
      link.velocity.scaleInPlace(Math.exp(-CHAIN_DAMPING * dt));
      link.velocity.scaleAndAddToRef(dt, tip);
      const offset = tip.subtractToRef(head, this.offset);
      if (offset.lengthSquared() < 1e-8) offset.copyFromFloats(0, -1, 0);
      head.addToRef(offset.normalize().scaleInPlace(length), tip);
      tip.subtractToRef(before, link.velocity).scaleInPlace(1 / Math.max(dt, 1e-3));
      // Direction du bout pesant ramenée dans le repère de l'os (au repos) : la rotation qui y amène sa direction de
      // repos. Par les matrices, pas par les rotations du monde (le modèle glTF est retourné en z, une symétrie).
      link.node.getWorldMatrix().invertToRef(this.inverse);
      const wanted = Vector3.TransformNormalToRef(tip.subtractToRef(head, this.offset), this.inverse, this.wanted).normalize();
      link.rest.multiplyToRef(rotationBetweenToRef(link.along, wanted, this.delta, this.axis), link.node.rotationQuaternion!);
      link.node.computeWorldMatrix(true);
    }
  }

  // Remous dans l'eau autour de lui (s'il est dans l'eau, et son modèle chargé). back : retour dans le champ (les
  // positions des os retenues pour leur vitesse sont trop vieilles).
  private stirWater(frameDt: number, alive: boolean, back: boolean) {
    // Image très en retard (onglet en arrière-plan) : pas de rattrapage de toute l'écume perdue.
    const dt = Math.min(frameDt, 0.1);
    const water = this.water;
    if (!water || !this.loaded) {
      this.drops.length = 0;
      return;
    }
    const body = this.holder.getAbsolutePosition();
    const surface = water.surface(body.x, body.z);
    // Pas d'eau, ou le Kraken posé hors de l'eau (sa mort, elle, se joue jusqu'au bout, même une fois englouti).
    if (!Number.isFinite(surface) || body.y > surface || (this.deathTime === null && body.y + HEIGHT < surface)) {
      this.drops.length = 0;
      return;
    }
    const y = surface + 0.03;
    const around = (min: number, max: number) => {
      const angle = Math.random() * Math.PI * 2;
      const radius = min + Math.random() * (max - min);
      return { x: body.x + Math.cos(angle) * radius, z: body.z + Math.sin(angle) * radius };
    };
    // Mort : il sombre dans un tourbillon (écume qui tourne en se resserrant, ronds rapprochés).
    if (this.deathTime !== null) {
      this.drops.length = 0;
      if (this.deathTime > SINK_SECONDS + 1.5) return;
      const sinking = Math.min(1, this.deathTime / SINK_SECONDS);
      this.foamTimer -= dt;
      while (this.foamTimer <= 0) {
        this.foamTimer += FOAM_EVERY * 0.5;
        const angle = this.time * 4 + Math.random() * 0.6;
        const radius = 0.6 + (1 - sinking) * 3 + Math.random() * 0.5;
        water.emit("kraken-foam", body.x + Math.cos(angle) * radius, y, body.z + Math.sin(angle) * radius);
      }
      this.ringTimer -= dt;
      if (this.ringTimer <= 0) {
        this.ringTimer = 0.45;
        water.emit("kraken-ring", body.x, y, body.z);
      }
      return;
    }
    if (!alive) return;
    // Grands ronds autour du corps.
    this.ringTimer -= dt;
    if (this.ringTimer <= 0) {
      this.ringTimer = RING_EVERY[0] + Math.random() * (RING_EVERY[1] - RING_EVERY[0]);
      const at = around(0, 0.8);
      water.emit("kraken-ring", at.x, y, at.z);
    }
    // Couronne d'écume.
    this.foamTimer -= dt;
    while (this.foamTimer <= 0) {
      this.foamTimer += FOAM_EVERY;
      const at = around(FOAM_RADIUS[0], FOAM_RADIUS[1]);
      water.emit("kraken-foam", at.x, y, at.z);
    }
    // Tentacules qui frôlent ou fendent la surface.
    let touches = 0;
    for (const touch of this.wet) {
      const at = touch.node.getAbsolutePosition();
      // Vitesse sur l'image réelle (pas après une image très en retard ni au retour dans le champ : elle serait fausse).
      const speed = touch.last && !back && frameDt > 0 && frameDt <= 0.1 ? Vector3.Distance(at, touch.last) / frameDt : 0;
      (touch.last ??= new Vector3()).copyFrom(at);
      touch.timer -= dt;
      if (touch.timer > 0 || Math.abs(at.y - surface) > TOUCH_BAND || touches >= TOUCHES_PER_FRAME) continue;
      touches++;
      touch.timer = TOUCH_EVERY[0] + Math.random() * (TOUCH_EVERY[1] - TOUCH_EVERY[0]);
      water.emit("kraken-touch", at.x, y, at.z);
      if (speed > SPLASH_SPEED) water.emit("kraken-splash", at.x, y, at.z, 5);
    }
    // Gouttes : d'un os pris au hasard parmi ceux hors de l'eau (tentacules, bouts des chaînes).
    const nodes = this.dripping;
    this.dripTimer -= dt;
    while (this.dripTimer <= 0) {
      this.dripTimer += DRIP_EVERY[0] + Math.random() * (DRIP_EVERY[1] - DRIP_EVERY[0]);
      for (let tries = 0; tries < 4; tries++) {
        const at = nodes[Math.floor(Math.random() * nodes.length)]?.getAbsolutePosition();
        if (!at) break;
        const fall = at.y - water.surface(at.x, at.z);
        // Pas d'eau sous l'os (berge, carte sans eau) : pas de goutte.
        if (!Number.isFinite(fall) || fall <= DRIP_ABOVE) continue;
        water.emit("kraken-drip", at.x, at.y, at.z);
        this.drops.push({ x: at.x, z: at.z, left: Math.sqrt((2 * fall) / GRAVITY) });
        break;
      }
    }
    // Gouttes arrivées : un petit rond, et retirées de la liste sur place.
    let kept = 0;
    for (const drop of this.drops) {
      drop.left -= dt;
      if (drop.left <= 0) water.emit("kraken-drop", drop.x, water.surface(drop.x, drop.z) + 0.03, drop.z);
      else this.drops[kept++] = drop;
    }
    this.drops.length = kept;
  }

  dispose() {
    this.disposed = true;
    this.stainFx.dispose();
    for (const mesh of this.meshes) mesh.dispose(false, true);
    for (const skeleton of this.skeletons) skeleton.dispose();
    this.holder.dispose();
  }
}

// Coup de fouet (progress de 0 à 1) : la tentacule se ramène en arrière, fouette loin en avant, puis revient.
function whipCurve(progress: number): number {
  if (progress < 0.3) return -Math.sin((progress / 0.3) * Math.PI * 0.5) * 0.6;
  if (progress < 0.55) return -0.6 + ((progress - 0.3) / 0.25) * 1.6;
  return Math.cos(((progress - 0.55) / 0.45) * Math.PI * 0.5);
}

// Rotation la plus courte qui amène la direction « from » sur « to » (vecteurs unitaires), écrite dans result (axis :
// vecteur de travail).
function rotationBetweenToRef(from: Vector3, to: Vector3, result: Quaternion, axis: Vector3): Quaternion {
  const dot = Vector3.Dot(from, to);
  if (dot > 0.99999) return result.set(0, 0, 0, 1);
  if (dot < -0.99999) {
    Vector3.CrossToRef(from, Math.abs(from.x) < 0.9 ? Vector3.RightReadOnly : Vector3.UpReadOnly, axis);
    return Quaternion.RotationAxisToRef(axis.normalize(), Math.PI, result);
  }
  Vector3.CrossToRef(from, to, axis);
  return result.set(axis.x, axis.y, axis.z, 1 + dot).normalize();
}
