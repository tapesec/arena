import "@babylonjs/core/Rendering/outlineRenderer";
import "./outlineDepth";
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { AnimatorAvatar } from "@babylonjs/core/Animations/animatorAvatar";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Material } from "@babylonjs/core/Materials/material";
import { MultiMaterial } from "@babylonjs/core/Materials/multiMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic";
import { assetUrl } from "../assets";
import { MIXAMO_ANIMATIONS, UAL_TO_MIXAMO, retargetMixamo } from "./mixamo";
import {
  appearanceUrl,
  boneName,
  isHairCut,
  isCustom,
  isMonster,
  modelFile,
  PLAY_FRAME,
  type Appearance,
  type DefaultSocket,
  type Mount,
  type MountedItem,
  type Recolor,
  validArmSpread,
  validWristTwist,
  validBrightness,
} from "./appearance";
import { spreadArms } from "./armSpread";
import { twistWrists } from "./wristTwist";
import { HAIR_SWAYS, mountHairSway } from "./hairSway";
import { levelFeet } from "./levelFeet";
import { LOOK_UPS, lookUp } from "./lookUp";
import { getClass } from "@arena/shared";
import { CAST_LOOP, playedAnimations, relaxedAnimations } from "./CharacterAnimator";
import { GUNS, PICKAXE, SLING, SWAYING, mountGuns, mountPickaxe, mountSling, mountSway, type Guns, type Pickaxe, type Sails, type Sling } from "./marksmanGear";
import { CIGAR, mountCigar } from "./cigar";
import { HEADLAMPS, mountHeadlamp } from "./headlamp";
import { LENSES, mountLensShine } from "./lensShine";
import { GRIMOIRE, LIT_EYES, WAND, mountGrimoire, mountLitEyes, mountWand, type Wand } from "./ringerGear";
import { MODEL_SHOTS, SHOT_CLIP, shotClips } from "./shotGesture";
import { shootsBolts } from "./spellFx";
import { gameCharacter, gameCharacterFilesByClass } from "./gameAppearances";
import { paintCells, tintImage } from "./textureTint";
import type { Shadows } from "./shadows";
import { STAFF_CARRIES, carryStaff, type StowPlace } from "./staffCarry";
import { MOUNTS, mountRider } from "./mount";
import type { SpellLight } from "./spellLights";
import { ITEM_GLOWS, TURNING_HEADS, mountItemGlow, mountTurningHead, type ItemGlow, type WornLight } from "./wornLights";
import { lightAsCharacter } from "./halfLight";
import { rideClips } from "./riding";
import { CLOUD_SWAYS, mountCloudSway } from "./cloudSway";
import { UMBRELLA_BEARERS, UMBRELLA_KEY, mountUmbrellas, type HeldUmbrellas } from "./heldUmbrellas";
import { BLADE_MOONS, mountBladeMoon } from "./bladeMoon";
import { PAIRED_BLADES, aimPair, closeLeftHand, type FollowsClips } from "./pairedBlades";
import { BACK_MOONS, mountBackMoon, type BackMoon } from "./backMoon";
import { mountStarHorn, starPart, type StarHorn } from "./starHorn";
import { holdItems, type Side } from "./heldItems";
import { LEFT_HANDED, mirrorClips } from "./mirrorClips";
import { ANIMATION_EDITS, applyAnimationEdits, restRotations, type ClipEdit, type RestRotations } from "./animationEdits";
import { TUNING } from "./tuning";
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/glTFFileLoader";

// Modèles 3D produits par scripts/build-assets.mjs, servis depuis public/models/.

// Agrandissement des personnages (le modèle d'origine mesure 1,84 m).
const CHARACTER_SCALE = 1.2;
// Pièces de tenue sans ombre portée (voir plus bas, à l'appel des ombres).
const NO_SHADOW_PIECES = /^(Eyes|Eyebrows|Hair_(Beard|Moustache|MuttonChops))|_Acc_|Belt|Bracer/;

// Contour sombre des personnages (corps, tenue, armes et accessoires) : ils se détachent du sol et du décor à la
// distance de la caméra. Pas sur les petites pièces collées au corps (yeux, sourcils, poils du visage, ceintures,
// brassards, accessoires de tenue : NO_SHADOW_PIECES), que la coque du contour d'à côté noircirait. L'épaisseur est
// donnée dans le monde (mètres) : le contour de Babylon gonfle le maillage dans son propre repère, elle est divisée par
// l'échelle du maillage (bâtons FBX à 0,0065, armes réduites…).
const OUTLINE_COLOR = Color3.FromHexString("#1d1410");
const OUTLINE_WIDTH = 0.014;
// Thin ribs side by side: a full line would blacken them (share of the width of the others, under the pointer too).
const UMBRELLA_OUTLINE = 0.3;
const outlineShares = new WeakMap<AbstractMesh, number>();
// The scale of each mesh as worn, taken the first time it is outlined. Some shrink to nothing for a while (the sails folded, the
// halo of Ambrose once he is dead, a shield while its bearer drinks): under the pointer just then, their line was worked out
// again for that size, and came back as a black ball three meters wide (2027-01-02).
const outlineScales = new WeakMap<AbstractMesh, number>();
export function outline(meshes: AbstractMesh[], color: Color3 = OUTLINE_COLOR, width = OUTLINE_WIDTH) {
  const scale = new Vector3();
  for (const mesh of meshes) {
    if (NO_SHADOW_PIECES.test(mesh.name)) continue;
    let worn = outlineScales.get(mesh);
    if (worn === undefined) {
      mesh.computeWorldMatrix(true).decompose(scale);
      outlineScales.set(mesh, (worn = Math.abs(scale.x)));
    }
    mesh.renderOutline = true;
    mesh.outlineColor = color;
    mesh.outlineWidth = (width * (outlineShares.get(mesh) ?? 1)) / Math.max(1e-4, worn);
  }
}

// Babylon has one shader for a mesh scaled the same on all sides and another for one that is not: a cloud that breathes, a body
// squashed by a blow went from one to the other in the middle of a fight, and the second was compiled then. A character
// has the second from the start: it is right in both cases.
function settleShaders(meshes: AbstractMesh[]) {
  for (const mesh of meshes) {
    const own = mesh as unknown as { _updateNonUniformScalingState(value: boolean): boolean };
    own._updateNonUniformScalingState(true);
    own._updateNonUniformScalingState = () => false;
  }
}

// An object placed in the scene (see CharacterAssets.prop).
export interface Prop {
  place(parent: TransformNode, height: number): PlacedProp;
}
export interface PlacedProp {
  meshes: AbstractMesh[];
  dispose(): void;
}

// Part de métal gardée sur les matériaux des modèles (voir load).
const METALLIC = 0.25;

// Bibliothèques d'animations : un squelette sans maillage et ses animations.
export const ANIMATION_LIBRARIES = ["animations/UAL1.glb", "animations/UAL2.glb"];

// Animations où le Barde joue de son instrument : il le tient entre ses mains.
export const INSTRUMENT_ANIMATIONS = new Set(["Mixamo_Guitar_Playing"]);

// Recul des cordes du luth derrière la paume, vers le ventre (m).
const LUTE_BEHIND_HAND = 0.05;
// Fin du jeu : le luth suit encore les mains le temps que les bras finissent leur mouvement, puis glisse jusqu'à
// sa place en bandoulière (secondes).
const INSTRUMENT_FOLLOW = 0.2;
const INSTRUMENT_RETURN = 0.35;

// Animations propres à une classe (les déplacements sont communs à tous).
export interface CharacterAnimationSet {
  // Its gaits are its idle (a rider: its mount moves for it): played at their own pace, whatever its speed.
  mounted?: boolean;
  idle: string;
  // Coup d'auto-attaque (une seule animation par classe ; plusieurs seraient jouées à tour de rôle).
  attacks: string[];
  // Animation jouée au déclenchement d'une compétence ; "default" pour celles qui ne sont pas listées.
  abilities: Record<string, string>;
  // Incantation propre à certains sorts (sinon, l'incantation commune Spell_Simple_Idle_Loop).
  casts?: Record<string, string>;
  // Sorts dont un seul geste couvre l'incantation et le lancement (au lieu de l'incantation commune puis d'un
  // geste) : voir CastGesture.
  castGestures?: Record<string, CastGesture>;
  // Vitesse de lecture de certaines animations de compétence (1 = normale).
  abilityRates?: Record<string, number>;
  // Postures tenues tant que dure un état : course de la Charge, garde du Rempart.
  stances?: { charge?: string; rampart?: string };
}

// Geste joué dès le début de l'incantation, calé pour que son moment fort (release, en secondes dans l'animation)
// tombe au départ du sort ; il s'arrête peu après (voir CharacterAnimator).
interface CastGesture {
  animation: string;
  release: number;
}

// Animations communes aux lanceurs de sorts : un coup de bâton ou de poing, et le sort qui part.
const CASTER_ATTACKS = ["Sword_Attack"];
const CAST_RELEASE = "Spell_Simple_Shoot";

// Prise en main d'une arme à une main, mesurée sur les doigts refermés des animations d'épée : la poignée passe
// dans le poing, perpendiculaire aux doigts (axe z de l'os de la main), lame côté pouce. Les modèles d'arme ont
// leur lame vers +y et leur garde vers x : on les tourne pour que la lame suive l'axe z de la main et que la garde
// suive l'axe des doigts (y). La main gauche est le miroir de la droite : seul le côté de la paume change (x).
const GRIP_ROTATION: [number, number, number] = [0, Math.PI / 2, Math.PI / 2];
// Centre du poing fermé dans le repère de l'os de la main : côté paume (x) et à mi-chemin des phalanges (y).
const PALM = 0.03;
const GRIP_HEIGHT = 0.1;
function grip(hand: "r" | "l"): Omit<Mount, "scale"> {
  return { bone: `hand_${hand}`, position: [hand === "r" ? -PALM : PALM, GRIP_HEIGHT, 0], rotation: GRIP_ROTATION };
}

// A long weapon on the back during a spell: its tilt from upright (radians), how far behind the chest bone and below it
// (m). A model may have its own place (see staffCarry.ts).
const STOW_TILT = (30 * Math.PI) / 180;
const STOW_BACK = 0.2;
const STOW_DOWN = 0.05;
// The front of the chest in the frame of its bone (spine_03), measured on the idle pose.
const TORSO_FORWARD: [number, number, number] = [0, 0.24, 0.97];

// Items of an appearance that go onto the back during a spell (long weapons held in a hand).
const STOWED_ITEMS = /Staff|Scythe|Baton/;

// A held item that can be stowed: where it is held (to come back to), and its side on the back (a second one crosses
// the first).
interface HeldItem {
  node: TransformNode;
  home: TransformNode | null;
  position: Vector3;
  rotation: Vector3;
  rotationQuaternion: Quaternion | null;
  scaling: Vector3;
  side: number;
  stowed: boolean;
  // Its long axis and its middle, in its own frame, and its size in the character's frame (see measureItem).
  shape: { long: Vector3; middle: Vector3 } | null;
  scale: Vector3;
  // Sum of how much its long axis pointed up, frame after frame, while held (see watchTop): its sign tells its top.
  votes: number;
  votedAt: number;
  // Its place on the back (in the spine bone's frame), and the top it was worked out for.
  place: { position: Vector3; rotation: Quaternion; scaling: Vector3 } | null;
  placedTop: number;
}
function heldItem(node: TransformNode, index: number): HeldItem {
  return {
    node,
    home: node.parent as TransformNode | null,
    position: node.position.clone(),
    rotation: node.rotation.clone(),
    rotationQuaternion: node.rotationQuaternion?.clone() ?? null,
    scaling: node.scaling.clone(),
    // The model root's +x is the character's left (glTF turned for Babylon): -1 puts a single item's top over the right
    // shoulder.
    side: index % 2 === 0 ? -1 : 1,
    stowed: false,
    shape: null,
    scale: new Vector3(1, 1, 1),
    votes: 0,
    votedAt: 0,
    place: null,
    placedTop: 0,
  };
}

// Onto the back: the item's long axis tilted from upright, its top over a shoulder, its middle behind the spine (STOW_TILT,
// STOW_BACK, or the model's own place: see staffCarry.ts). Worked out in the character's frame against the spine as it stands at rest (frame.spine, measured
// when the character is made), then carried by the spine bone: it holds for any model whatever its bones' axes.
function stowItem(item: HeldItem, spine: TransformNode, frame: StowFrame) {
  if (item.stowed) return;
  const top = item.votes < 0 ? -1 : 1;
  if (!item.place || item.placedTop !== top) {
    item.place = backPlacement(item, frame, top);
    item.placedTop = top;
  }
  if (!item.place) return;
  const node = item.node;
  // Where it is held now (the placement may have been changed in the editor since it was made).
  if (!node.scaling.equalsWithEpsilon(item.scaling, 1e-6)) {
    item.scale.multiplyInPlace(node.scaling.divide(item.scaling));
    item.place = backPlacement(item, frame, top);
    if (!item.place) return;
  }
  item.home = node.parent as TransformNode | null;
  item.position.copyFrom(node.position);
  item.rotation.copyFrom(node.rotation);
  item.rotationQuaternion = node.rotationQuaternion?.clone() ?? null;
  item.scaling.copyFrom(node.scaling);
  // Marked stowed: the appearance editor does not take this place for its placement in the hand.
  node.metadata = { ...(node.metadata ?? {}), stowed: true };
  node.parent = spine;
  node.position.copyFrom(item.place.position);
  node.rotationQuaternion = item.place.rotation.clone();
  node.scaling.copyFrom(item.place.scaling);
  item.stowed = true;
}

// The spine at rest and the held items' size, in the character's frame (its root): x right, y up, z forward.
interface StowFrame extends StowPlace {
  spine: Matrix;
  toRoot: Matrix;
}
function stowFrame(spine: TransformNode, root: TransformNode, place: StowPlace): StowFrame {
  const toRoot = root.computeWorldMatrix(true).clone().invert();
  return { spine: spine.computeWorldMatrix(true).multiply(toRoot), toRoot, ...place };
}

// Where the item goes on the back, in the spine bone's frame; top: which way along its long axis is its top.
function backPlacement(item: HeldItem, frame: StowFrame, top: number): HeldItem["place"] {
  const { shape, scale } = item;
  if (!shape) return null;
  const long = shape.long.scale(top);
  const axis = new Vector3(Math.sin(frame.tilt) * item.side, Math.cos(frame.tilt), 0);
  const turn = new Quaternion();
  Quaternion.FromUnitVectorsToRef(long, axis, turn);
  const center = frame.spine.getTranslation().addInPlaceFromFloats(0, -frame.down, -frame.back);
  const offset = shape.middle.multiply(scale).applyRotationQuaternion(turn);
  const inRoot = Matrix.Compose(scale, turn, center.subtract(offset));
  const local = inRoot.multiply(frame.spine.clone().invert());
  const place = { position: new Vector3(), rotation: new Quaternion(), scaling: new Vector3() };
  local.decompose(place.scaling, place.rotation, place.position);
  return place;
}

// A held item's long axis and middle, in its own frame (that of its attachment), and its size in the character's frame.
function measureItem(item: HeldItem, frame: StowFrame) {
  const node = item.node;
  const nodeWorld = node.computeWorldMatrix(true);
  node.computeWorldMatrix(true).multiply(frame.toRoot).decompose(item.scale);
  const toNode = nodeWorld.clone().invert();
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const point = new Vector3();
  for (const mesh of node.getChildMeshes(false)) {
    const positions = mesh.getVerticesData("position");
    if (!positions) continue;
    const toItem = mesh.computeWorldMatrix(true).multiply(toNode);
    for (let i = 0; i < positions.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(positions[i], positions[i + 1], positions[i + 2], toItem, point);
      min.minimizeInPlace(point);
      max.maximizeInPlace(point);
    }
  }
  if (min.x > max.x) return;
  const extent = max.subtract(min);
  const axis = extent.x >= extent.y && extent.x >= extent.z ? 0 : extent.y >= extent.z ? 1 : 2;
  item.shape = { long: [Vector3.Right(), Vector3.Up(), Vector3.Forward()][axis], middle: min.add(max).scaleInPlace(0.5) };
}

// While held: which end points up, frame after frame (staves are held head up at rest, as placed in the appearance
// editor; the poses of the spells, shorter, do not outweigh it).
const upward = new Vector3();
function watchTop(item: HeldItem) {
  // Weighed by the time held (setStowed is called once a frame, at any frame rate).
  const now = performance.now() / 1000;
  const dt = Math.min(0.1, Math.max(0, now - item.votedAt));
  item.votedAt = now;
  if (item.stowed || !item.shape || !item.node.isEnabled()) return;
  Vector3.TransformNormalToRef(item.shape.long, item.node.getWorldMatrix(), upward);
  const length = upward.length();
  if (length > 1e-6) item.votes = Math.max(-VOTES_KEPT, Math.min(VOTES_KEPT, item.votes + (upward.y / length) * dt));
}
// How far the vote may go (seconds held upright): three seconds held the other way are enough to turn it.
const VOTES_KEPT = 3;

function unstowItem(item: HeldItem) {
  if (!item.stowed) return;
  const node = item.node;
  node.parent = item.home;
  node.position.copyFrom(item.position);
  node.rotationQuaternion = item.rotationQuaternion?.clone() ?? null;
  node.rotation.copyFrom(item.rotation);
  node.scaling.copyFrom(item.scaling);
  if (node.metadata) node.metadata.stowed = false;
  item.stowed = false;
}

// Repère qui suit les mains, dans celui de son parent : origine sur la paume droite, y de la paume gauche vers la droite,
// z vers l'avant du buste (forward, dans le repère du parent). Mains confondues ou alignées sur l'avant du buste : pas
// d'orientation possible, on garde celle de l'image précédente (et on rend false).
function followHands(node: TransformNode, bones: Map<string, TransformNode>, forward: Vector3): boolean {
  const parent = node.parent as TransformNode | null;
  const right = palmOf(bones, "r");
  const left = palmOf(bones, "l");
  if (!parent || !right || !left) return false;
  const toParent = parent.getWorldMatrix().clone().invert();
  const r = Vector3.TransformCoordinates(right, toParent);
  const l = Vector3.TransformCoordinates(left, toParent);
  const up = r.subtract(l);
  if (up.lengthSquared() < 1e-6) return false;
  up.normalize();
  const face = forward.subtract(up.scale(Vector3.Dot(forward, up)));
  if (face.lengthSquared() < 1e-6) return false;
  face.normalize();
  const side = Vector3.Cross(up, face);
  node.rotationQuaternion = Quaternion.FromRotationMatrix(Matrix.FromValues(
    side.x, side.y, side.z, 0,
    up.x, up.y, up.z, 0,
    face.x, face.y, face.z, 0,
    0, 0, 0, 1,
  ));
  node.position.copyFrom(r);
  return true;
}

// Instrument d'un personnage de l'éditeur d'apparence (voir createCustom) : son attache, le repère qui suit les mains,
// l'os de sa place (home) et ses placements à sa place (rest, relevé au départ) et joué (play), dans leur repère.
// releasedAt : instant (s) où l'on a cessé de jouer ; from : placement au début du retour à sa place.
interface Snapshot {
  position: Vector3;
  rotation: Quaternion;
  scale: number;
}
interface PlayedInstrument {
  node: TransformNode;
  frame: TransformNode;
  home: TransformNode;
  rest: Snapshot | null;
  play: Snapshot;
  releasedAt: number | null;
  from: Snapshot | null;
}

function snapshot(node: TransformNode): Snapshot {
  return {
    position: node.position.clone(),
    rotation: node.rotationQuaternion?.clone() ?? node.rotation.toQuaternion(),
    scale: node.scaling.x,
  };
}

// Remet un placement, en angles d'Euler (comme ceux réglés dans l'éditeur).
function applySnapshot(node: TransformNode, { position, rotation, scale }: Snapshot) {
  node.rotationQuaternion = null;
  node.position.copyFrom(position);
  node.rotation.copyFrom(rotation.toEulerAngles());
  node.scaling.setAll(scale);
}

// Placement « joué » par défaut d'un luth Quaternius (caisse vers +y du modèle, manche vers -y, table vers +z) : manche
// tourné vers la main gauche, point gratté (bas de la caisse) sous la paume droite, un peu vers le ventre ; même taille à
// l'écran qu'à sa place.
const QUATERNIUS_LUTE_STRUM = new Vector3(0, 0.55, 0.03);
function defaultPlay(node: TransformNode, torso: TransformNode): Snapshot {
  node.computeWorldMatrix(true);
  const torsoScale = torso.absoluteScaling.x || 1;
  const scale = node.absoluteScaling.x / torsoScale;
  const rotation = Quaternion.Identity();
  const strum = QUATERNIUS_LUTE_STRUM.scale(scale).applyRotationQuaternion(rotation);
  const behind = (LUTE_BEHIND_HAND * CHARACTER_SCALE) / torsoScale;
  return { position: strum.negate().subtractInPlace(new Vector3(0, 0, behind)), rotation, scale };
}

// Milieu de la paume : entre le poignet (os de la main) et la base du majeur.
function palmOf(bones: Map<string, TransformNode>, side: "r" | "l"): Vector3 | null {
  const wrist = bones.get(`hand_${side}`);
  const finger = bones.get(`middle_01_${side}`);
  if (!wrist || !finger) return null;
  return Vector3.Center(wrist.getAbsolutePosition(), finger.getAbsolutePosition());
}

// Accélération des gestes longs du Gardien (voir abilityRates).
const GARDIEN_GESTURE_RATE = 2.33 / 1.5;

// Une classe sans entrée ici reste affichée en capsule.
export const CLASS_ANIMATIONS: Record<string, CharacterAnimationSet> = {
  gardien: {
    idle: "Idle_Shield_Loop",
    attacks: ["Sword_Regular_A"],
    abilities: {
      shieldBash: "Shield_Dash",
      guard: "Sword_Block",
      powerStrike: "Sword_Heavy_C",
      cripplingStrike: "Sword_Heavy_D",
      taunt: "Mixamo_Taunt_Chest_Thump",
      rallyCry: "Mixamo_Waving",
      // La Charge : course (posture), puis l'attaque sautée à l'arrivée.
      charge: "",
      chargeImpact: "Mixamo_Sword_Shield_Attack",
      rampart: "",
      // Catalogue drafted on 2026-12-16 (not playable yet): starting gestures picked in the animation catalogue,
      // to tune on the animation page. No unpublished Mixamo file; four of them are not in the built libraries yet
      // (listed in scripts/build-assets.mjs: rebuild with --animations before these abilities go live).
      batteringRam: "Sword_Idle",
      rift: "Sword_GroundPound",
      idol: "Mixamo_Taunt_Chest_Thump",
      chainPull: "Spell_Simple_Shoot",
      protectiveLeap: "Sword_Dash",
      spellReflect: "Sword_Block",
      riposte: "Sword_UpperCut",
      weaponThrow: "OverhandThrow",
      default: "Yes",
    },
    // Trois gestes trop longs, accélérés d'autant : la Frappe handicapante (2,33 s) passe à 1,5 s, la plus courte ;
    // la Provocation (2,83 s) à 1,8 s et le Cri de ralliement (3,17 s) à 2 s.
    // The dash of the Protective Leap (1.57 s) is sped up to about 1 s.
    abilityRates: {
      cripplingStrike: GARDIEN_GESTURE_RATE,
      taunt: GARDIEN_GESTURE_RATE,
      rallyCry: GARDIEN_GESTURE_RATE,
      protectiveLeap: GARDIEN_GESTURE_RATE,
    },
    stances: { charge: "Sprint_Loop", rampart: "Mixamo_Shield_Block_Idle" },
  },
  lame: {
    idle: "Sword_Idle",
    attacks: ["Sword_Regular_B"],
    abilities: {
      backstab: "Sword_Regular_C",
      flankStrike: "Sword_Regular_B",
      evasion: "Roll",
      rage: "MonsterTransformation",
      kick: "Kick",
      poisonBlade: "Sword_Regular_A",
      gangrene: "Sword_Regular_C",
      armorBreak: "Sword_Heavy_C",
      lacerate: "Sword_Regular_B",
      bite: "Sword_Regular_C",
      bloodMoon: "MonsterTransformation",
      openWound: "Sword_Heavy_C",
      thrust: "Sword_Dash",
      parasol: "Sword_Block",
      sunstroke: "Sword_GroundPound",
      soar: "Sword_UpperCut",
      thrownParasol: "OverhandThrow",
      backlight: "Sword_Block",
      plantedParasol: "Sword_GroundPound",
      daybreak: "MonsterTransformation",
      default: "Yes",
    },
  },
  arcaniste: {
    idle: "Idle_Loop",
    attacks: CASTER_ATTACKS,
    // Sorts instantanés (Concentration, Puissance arcanique) : geste commun au lancement.
    abilities: { bubble: "Mixamo_Cast_1H", mirrorImage: "Mixamo_Cast_1H", default: CAST_RELEASE },
    // Sorts incantés : un seul geste, de l'incantation au lancement (le bâton est rangé dans le dos pendant le sort,
    // voir PlayerVisual). release : moment où les mains partent en avant ou frappent, mesuré dans chaque animation.
    castGestures: {
      blast: { animation: "Mixamo_2H_Area_Attack_02", release: 1.8 },
      frostNova: { animation: "Mixamo_2H_Area_Attack_02", release: 1.8 },
      nearSight: { animation: "Mixamo_2H_Magic_Attack_05", release: 2.0 },
      burn: { animation: "Mixamo_2H_Magic_Attack_04", release: 1.0 },
      toad: { animation: "Mixamo_2H_Magic_Attack_04", release: 1.3 },
    },
  },
  pretre: {
    idle: "Idle_Loop",
    attacks: CASTER_ATTACKS,
    // Les buffs (animations Mixamo) : incantation Standing Idle 03, puis bras levé, bâton pointé vers l'allié.
    abilities: { buffHp: "Mixamo_Cast_1H", buffStrength: "Mixamo_Cast_1H", default: CAST_RELEASE },
    casts: { buffHp: "Mixamo_Idle_03", buffStrength: "Mixamo_Idle_03" },
  },
  barde: { idle: "Idle_Loop", attacks: ["Sword_Attack"], abilities: { default: CAST_RELEASE } },
  // Both shoot over their run, their abilities too: see MODEL_SHOTS. (Passage: she is elsewhere, still running.)
  tireur: {
    idle: "Idle_Loop",
    attacks: CASTER_ATTACKS,
    abilities: { glassBead: "", standingMirror: "", passage: "", highNoon: "", buckshot: "", contract: "", grapple: "", smokeBomb: "", vanish: "", stunBead: "", veilLeap: "", ricochet: "", sandTornado: "", poisonBolt: "", handsUp: "", gunButt: "", wolfTrap: "", thievingRaven: "", default: CAST_RELEASE },
  },
  // (His pickaxe in both hands but for his gestures; his basic attack over his run: see mountPickaxe.)
  batisseur: {
    idle: "Idle_Loop",
    attacks: [],
    abilities: { pillar: "Sword_GroundPound", tunnel: "", thrownPickaxe: "OverhandThrow", dynamite: "OverhandThrow", heavyBlow: "", tremor: "", minecart: "", minecartCrash: "", ballista: "Sword_GroundPound", default: "Yes" },
  },
  necromancien: {
    idle: "Idle_Loop",
    attacks: CASTER_ATTACKS,
    abilities: { net: "Mixamo_Cast_1H", golem: "Mixamo_Cast_1H", blight: "Mixamo_Cast_1H", baleBolt: "Mixamo_Cast_1H", consumption: "Mixamo_Cast_1H", raiseDead: "Mixamo_Cast_1H", baleLink: "Mixamo_Cast_1H", default: CAST_RELEASE },
    castGestures: { dread: { animation: "Mixamo_2H_Magic_Attack_04", release: 1.3 } },
  },
  // The dead she raises.
  golem: { idle: "Idle_Loop", attacks: ["Sword_Heavy_C"], abilities: { golemBlow: "Sword_Heavy_C", default: "Sword_Heavy_C" } },
  retiaire: { idle: "Idle_Loop", attacks: ["Sword_Regular_B"], abilities: { default: "Sword_Regular_B" } },
  mirmillon: { idle: "Idle_Shield_Loop", attacks: ["Sword_Regular_B"], abilities: { default: "Sword_Regular_B" } },
};

// Noms de toutes les animations attribuées aux classes (attente, coups, compétences, incantations), et de celles
// choisies dans animation-lab.html (geste du lanceur, réaction de la cible).
export function usedAnimations(): Set<string> {
  const names = new Set<string>();
  for (const set of Object.values(CLASS_ANIMATIONS)) {
    names.add(set.idle);
    const lists = [
      set.attacks,
      Object.values(set.abilities),
      Object.values(set.casts ?? {}),
      Object.values(set.castGestures ?? {}).map((gesture) => gesture.animation),
      Object.values(set.stances ?? {}),
    ];
    for (const name of lists.flat()) if (name) names.add(name);
  }
  for (const name of shotClips(Object.keys(MODEL_SHOTS))) names.add(name);
  for (const entries of Object.values(TUNING)) {
    for (const entry of Object.values(entries)) {
      for (const clip of entry.clips) names.add(clip.animation);
      if (entry.impact?.reaction) names.add(entry.impact.reaction.animation);
    }
  }
  return names;
}

const modelsOf = (classId: string) => [0, 1].flatMap((camp) => gameCharacter(classId, camp)?.appearance.model.replace(/^custom:/, "") ?? []);

// The clips a class plays in the game: its characters are only given these (adapting and copying every clip of the
// libraries to each character took most of the memory of a match).
const clipsOfClass = new Map<string, ReadonlySet<string>>();
export function classClips(classId: string): ReadonlySet<string> {
  let clips = clipsOfClass.get(classId);
  if (!clips) {
    const set = CLASS_ANIMATIONS[classId];
    const themes = set
      ? playedAnimations(set, { classAbilities: getClass(classId)?.abilities, tuning: TUNING[classId], allTuning: TUNING, shotClip: shootsBolts(classId) ? SHOT_CLIP : undefined })
      : [];
    const names = themes.flatMap((theme) => theme.clips.map(({ clip }) => clip));
    // What a gesture without a clip of its own falls back to, and the open hand the staff carriers borrow (staffCarry.ts).
    clips = new Set([...names, ...(set ? [set.abilities.default, ...set.attacks] : []), ...shotClips(modelsOf(classId)), CAST_LOOP]);
    clipsOfClass.set(classId, clips);
  }
  return clips;
}

export function hasCharacterModel(classId: string): boolean {
  return classId in CLASS_ANIMATIONS;
}

// Un personnage instancié dans la scène : son maillage, ses armes et ses animations.
export interface CharacterInstance {
  root: TransformNode;
  set: CharacterAnimationSet;
  meshes: AbstractMesh[];
  animations: Map<string, AnimationGroup>;
  // Points d'attache des armes, exposés pour les régler en développement.
  weapons: TransformNode[];
  // Os des mains (droite, gauche) : les effets d'incantation se forment entre elles.
  hands: TransformNode[];
  // Os du squelette par nom (points d'accroche des effets).
  bones: Map<string, TransformNode>;
  // Personnage assemblé dans l'éditeur d'apparence : armes et accessoires par clé de placement (voir appearance.ts),
  // pour les régler à la souris.
  attachments?: { key: string; node: TransformNode }[];
  // Puts its weapons back as its hands hold them: a gesture moves them (see golfSwing.ts), and they are about to be taken.
  letGo?: () => void;
  // Range les armes qui le prévoient (le bâton dans le dos) ou les remet en main.
  setStowed(stowed: boolean): void;
  // Clips as they were before their touch-ups (see animationEdits.ts), by name: kept for the editor only (see
  // CharacterAssets.keepEditSources), which plays and edits them again.
  editSources?: Map<string, AnimationGroup>;
  // Rotations of its bones at rest (the editor's touch-ups of a bone a clip does not move start from there).
  restRotations?: RestRotations;
  // How deep the night is where the character stands (0 to 1).
  setNight(night: number): void;
  // The light of what it wears (see wornLights.ts), added to the spells' lights.
  lights(out: SpellLight[]): void;
  // Lights what it wears, or puts it out (dead).
  setLit(lit: boolean): void;
  // Under the ground, in the Builder's Tunnel, or out of it.
  setBuried(buried: boolean): void;
  // A spell is being cast: what it wears answers.
  setCasting(casting: boolean): void;
  // The moon on its back, which its spells come out of (see backMoon.ts).
  moon?: BackMoon | null;
  // The sun of its crook and its donkey's horn, likewise (see starHorn.ts).
  starHorn?: StarHorn | null;
  // The pair of umbrellas in its hands (see heldUmbrellas.ts).
  umbrellas?: HeldUmbrellas | null;
  // The Marksmen's (see marksmanGear.ts).
  sling?: Sling | null;
  wand?: Wand | null;
  guns?: Guns | null;
  pickaxe?: Pickaxe | null;
  sails?: Sails | null;
  // Key of CUSTOM_MODELS ("" for the others).
  model: string;
  // The hand that throws the bolts of its basic attack (the left one unless told).
  throwsWith?: "l" | "r";
  // How far its chest is turned from its facing (radians, to its right): a rider sits aside.
  chestAside?: number;
  // Shows the whole character, its mount too, or hides it (changed into a toad).
  setShown(shown: boolean): void;
  // What stands on the ground, when the model's root hangs from something else (a rider: see mount.ts).
  ground?: TransformNode;
  // Joue de son instrument (luth entre les mains, dague cachée) ou le remet en bandoulière. À appeler à chaque image :
  // le luth suit les mains, puis revient en douceur (aussitôt avec instant).
  setPlaying(playing: boolean, instant?: boolean): void;
  dispose(): void;
}

// The model the Mixamo animations are retargeted on (every character shares the skeleton of our animation libraries).
export const MIXAMO_TEMPLATE = "characters/pretre.glb";

// Personnage assemblé (voir CharacterAssets.create) : apparence, objets, placements et couleurs des tenues ; body : corps
// déjà assemblé d'un personnage du jeu.
export type CustomCharacter = { appearance: Appearance; items: MountedItem[]; mounts: Record<string, Mount>; recolors: Recolor[]; body?: string };

// Charge une seule fois chaque fichier, puis crée autant d'instances que de joueurs.
export class CharacterAssets {
  private containers = new Map<string, Promise<AssetContainer>>();
  // Ombres portées : chaque personnage créé (et ses armes) projette son ombre.
  shadows: Shadows | null = null;
  // Attente avant tout téléchargement (jeu : l'écran de choix de classe passe d'abord, voir lobbyPriority).
  gate: Promise<void> | null = null;
  // Touch-ups of the animations of a model (the editor gives the ones being made), and whether to keep the clips as
  // they were before (the editor: see CharacterInstance.editSources).
  editsOf: (model: string) => Record<string, ClipEdit> | undefined = (model) => ANIMATION_EDITS.models[model];
  keepEditSources = false;
  // Animations Mixamo, reciblées une fois sur un personnage modèle invisible (voir mixamo.ts).
  private mixamo: Promise<AnimationGroup[]> | null = null;
  // Éditeur d'apparence : textures de couleur (variantes, teintes), chargées une fois par fichier et par teinte, avec le
  // nombre de personnages qui s'en servent (une texture teinte est libérée quand plus personne ne l'utilise).
  private colorTextures = new Map<string, { texture: Promise<Texture>; uses: number }>();
  // Éditeur d'apparence : animations reciblées une fois par monstre (ou adaptées une fois par modèle complet), sur un
  // exemplaire caché (voir createCustom).
  private monsterAnimations = new Map<string, Promise<AnimationGroup[]>>();

  // libraries : bibliothèques d'animations à charger (la page de visualisation charge les versions complètes).
  // mixamoOnly : seules ces animations Mixamo sont chargées et reciblées (le choix de classe n'en joue que quelques-unes,
  // inutile de décoder toutes les autres pendant que le jeu charge).
  constructor(
    private scene: Scene,
    private libraries: string[] = ANIMATION_LIBRARIES,
    private mixamoOnly?: ReadonlySet<string>,
  ) {
    registerBuiltInLoaders();
  }

  // Lance le téléchargement de tout ce qui est connu, pour qu'il soit prêt à l'apparition des joueurs.
  // track : suivi du chargement (écran de chargement). Poids : un modèle compte pour 10 sons environ dans la barre de chargement.
  // classes: only the characters of these classes are fetched; the others load when one of them appears.
  preload(track: <T>(task: Promise<T>, weight?: number) => Promise<T> = (task) => task, classes?: ReadonlySet<string>) {
    for (const url of this.libraries) void track(this.load(url), 10);
    void track(this.loadMixamo(), 20);
    for (const { file, classId } of gameCharacterFilesByClass()) {
      if (!classes || classes.has(classId)) void track(this.load(file), file.includes("/items/") ? 2 : 10);
    }
  }

  // Home screen: everything the characters of these classes need, one file at a time (turn: see ArenaKit.warm). False when
  // told to stop. A file that fails is asked for again by the match.
  async warm(classes: readonly string[], turn: () => Promise<boolean>): Promise<boolean> {
    const animations = Object.entries(MIXAMO_ANIMATIONS).flatMap(([name, file]) => (this.mixamoOnly?.has(name) ? [file] : []));
    const files = gameCharacterFilesByClass().flatMap(({ file, classId }) => (classes.includes(classId) ? [file] : []));
    for (const file of new Set([...this.libraries, MIXAMO_TEMPLATE, ...animations, ...files])) {
      if (!(await turn())) return false;
      await this.load(file);
    }
    if (!(await turn())) return false;
    await this.loadMixamo();
    return true;
  }

  private load(url: string): Promise<AssetContainer> {
    let container = this.containers.get(url);
    if (!container) {
      // Aucune animation lancée au chargement : elles sont jouées sur les personnages, pas sur les modèles d'origine.
      const options = { pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE } } };
      // Un chemin absolu (commençant par /) est pris tel quel, les autres sont relatifs à public/models/.
      const gate = this.gate ?? Promise.resolve();
      container = gate.then(() => LoadAssetContainerAsync(url.startsWith("/") ? url : assetUrl(`models/${url}`), this.scene, options)).then((loaded) => {
        // Sans image d'environnement à refléter, le métal sort presque noir : on l'atténue.
        for (const material of loaded.materials) {
          if (material.getClassName() === "PBRMaterial") (material as unknown as { metallic: number }).metallic = METALLIC;
        }
        return loaded;
      });
      this.containers.set(url, container);
    }
    return container;
  }

  // A lone object of public/models/ (the Guardian's idols): place() puts a copy under a node, its foot at 0 and `height` tall,
  // outlined and with its shadow, like a character. Null if it could not be loaded.
  async prop(file: string): Promise<Prop | null> {
    const container = await this.load(file).catch((error: unknown) => {
      console.error(`Object ${file}: not loaded`, error);
      // (Tried again next time.)
      this.containers.delete(file);
      return null;
    });
    if (!container) return null;
    const prop: Prop = {
      place: (parent, height) => {
        const entries = container.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
        const root = entries.rootNodes[0] as TransformNode;
        const { min, max } = root.getHierarchyBoundingVectors();
        const scale = height / Math.max(1e-3, max.y - min.y);
        root.parent = parent;
        root.scaling.scaleInPlace(scale);
        root.position.set(0, -min.y * scale, 0);
        const meshes = root.getChildMeshes();
        for (const mesh of meshes) mesh.isPickable = false;
        // (Its line in the size it has once grown: the parent may start tiny.)
        for (const mesh of meshes) {
          mesh.renderOutline = true;
          mesh.outlineColor = OUTLINE_COLOR;
          mesh.outlineWidth = OUTLINE_WIDTH / scale;
        }
        this.shadows?.cast(meshes);
        return { meshes, dispose: () => entries.dispose() };
      },
    };
    this.rehearseProp(file, prop);
    return prop;
  }

  // Its shaders are asked for as soon as it is loaded (before the match, for the abilities of its fighters), not the first time it
  // is set down in a fight: placed out of sight, a few pictures (its materials get the light of the arena in the next one).
  private rehearsed = new Set<string>();
  private rehearseProp(file: string, prop: Prop) {
    if (this.rehearsed.has(file) || this.scene.isDisposed) return;
    this.rehearsed.add(file);
    const spot = new TransformNode("prop-rehearsal", this.scene);
    spot.position.y = -60;
    const { meshes, dispose } = prop.place(spot, 1);
    let pictures = 3;
    const drawn = this.scene.onAfterRenderObservable.add(() => {
      if (--pictures) return;
      drawn.remove();
      for (const mesh of meshes) mesh.isReady(true);
      dispose();
      spot.dispose();
    });
  }

  // only : si fourni, seules ces animations sont rebranchées sur le personnage (la page de visualisation en
  // affiche une par personnage ; les rebrancher toutes coûterait cher en mémoire).
  // Charge et recible les animations Mixamo, une seule fois. Le personnage modèle (n'importe lequel : tous partagent
  // le même squelette) reste caché ; les animations obtenues se clonent ensuite sur chaque personnage, par nom d'os.
  private loadMixamo(): Promise<AnimationGroup[]> {
    this.mixamo ??= (async () => {
      const model = await this.load(MIXAMO_TEMPLATE);
      const template = model.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
      const root = template.rootNodes[0] as TransformNode;
      root.setEnabled(false);
      const groups: AnimationGroup[] = [];
      // Le jeu ne charge que les animations Mixamo attribuées à une classe ; la page de visualisation, qui charge les
      // bibliothèques complètes, les prend toutes.
      const all = this.libraries !== ANIMATION_LIBRARIES;
      const used = usedAnimations();
      const wanted = Object.entries(MIXAMO_ANIMATIONS).filter(([name]) => (this.mixamoOnly ? this.mixamoOnly.has(name) : all || used.has(name)));
      // Chargées ensemble ; un fichier absent ou illisible (les animations téléchargées ne sont pas versionnées : un autre
      // poste peut ne pas les avoir) est ignoré au lieu de priver tous les personnages de leurs animations.
      const sources = await Promise.all(
        wanted.map(([name, url]) =>
          this.load(url).catch((error: unknown) => {
            console.warn(`Animation ${name} (${url}) introuvable :`, error);
            return null;
          }),
        ),
      );
      wanted.forEach(([name], i) => {
        const source = sources[i];
        const group = source && retargetMixamo(name, source, root);
        if (group) groups.push(group);
      });
      return groups;
    })();
    return this.mixamo;
  }

  // custom : personnage assemblé dans l'éditeur d'apparence (développement), à la place du modèle de la classe, avec
  // ses objets à accrocher (voir mountedItems) et leurs placements réglés pour ce modèle (par clé) ; ou personnage du
  // jeu construit d'après lui (GameAppearance : corps préassemblé, voir scripts/build-appearances.ts).
  async create(classId: string, parent: TransformNode, only?: ReadonlySet<string>, custom = gameCharacter(classId, 0)): Promise<CharacterInstance | null> {
    const set = CLASS_ANIMATIONS[classId];
    return set && custom ? this.createCustom(set, custom, parent, only) : null;
  }

  // Personnage de l'éditeur d'apparence : corps d'une race et pièces de tenue (toutes sur le même squelette), ou
  // monstre (squelette Mixamo, animations reciblées), plus ses armes et accessoires aux placements réglés. Il garde
  // les animations de sa classe ; pas d'arme rangée. Avec body (personnage du jeu), le corps est ce fichier déjà
  // assemblé et les fichiers sont relatifs à public/models/ ; sinon, ce sont ceux de l'éditeur.
  private async createCustom(
    set: CharacterAnimationSet,
    { appearance, items, mounts, recolors, body }: CustomCharacter,
    parent: TransformNode,
    only?: ReadonlySet<string>,
  ): Promise<CharacterInstance> {
    const url = body ? (file: string) => file : appearanceUrl;
    const monster = isMonster(appearance.model);
    const custom = isCustom(appearance.model);
    // Key of CUSTOM_MODELS (none for the others: no table has an empty key).
    const model = custom ? appearance.model.slice("custom:".length) : "";
    const mountDef = MOUNTS[model];
    const pieceFiles = monster || custom ? [] : [...appearance.parts.map((p) => `parts/${p}.glb`), ...appearance.hair.map((h) => `hair/${h}.glb`)];
    // Textures de couleur réservées dès le départ : rendues si la création échoue. Pour chaque objet dont des cases de
    // la palette Hearthfold sont repeintes, sa palette repeinte.
    const colorKeys = recolors.map((recolor) => this.acquireColorTexture(recolor));
    const itemKeys = items.map((item) => {
      const cells = Object.fromEntries(
        Object.entries(item.colors ?? {})
          .filter(([zone]) => /^c\d+$/.test(zone))
          .map(([zone, color]) => [Number(zone.slice(1)), color]),
      );
      if (!item.palette || !Object.keys(cells).length) return null;
      return this.acquireColorTexture({ material: item.palette.material, texture: item.palette.texture, cells: { grid: item.palette.grid, colors: cells } });
    });
    const releaseAll = () => {
      for (const key of [...colorKeys, ...itemKeys]) if (key) this.releaseColorTexture(key);
    };
    let loaded;
    try {
      loaded = await Promise.all([
        Promise.all(colorKeys.map((key) => this.colorTextures.get(key)!.texture)),
        Promise.all(itemKeys.map((key) => (key ? this.colorTextures.get(key)!.texture : null))),
        this.load(body ?? appearanceUrl(modelFile(appearance))),
      Promise.all(this.libraries.map((url) => this.load(url))),
      this.loadMixamo(),
      Promise.all(pieceFiles.map((file) => this.load(appearanceUrl(file)))),
        Promise.all(items.map((item) => this.load(url(item.file)))),
        // (A missing mount only loses the mount, not the character.)
        mountDef ? this.load(url(body ? `appearances/${mountDef.file}` : mountDef.file)).catch(() => null) : Promise.resolve(null),
      ]);
    } catch (error) {
      releaseAll();
      throw error;
    }
    const [textures, itemTextures, base, libraries, mixamo, pieces, held, mountAsset] = loaded;

    const entries = base.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
    const root = entries.rootNodes[0] as TransformNode;
    root.parent = parent;
    root.scaling.scaleInPlace(CHARACTER_SCALE);
    const nodes = new Map<string, TransformNode>();
    for (const node of root.getDescendants(false)) if (node instanceof TransformNode) nodes.set(node.name, node);
    const cleanup: (() => void)[] = [releaseAll];
    const meshes = root.getChildMeshes(false);

    // Pièces de tenue et coiffures : chacune arrive avec sa copie du squelette ; ses os suivent ceux du corps.
    for (const piece of pieces) {
      const pieceEntries = piece.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
      const pieceRoot = pieceEntries.rootNodes[0] as TransformNode;
      pieceRoot.parent = parent;
      pieceRoot.scaling.scaleInPlace(CHARACTER_SCALE);
      for (const skeleton of pieceEntries.skeletons) {
        for (const bone of skeleton.bones) {
          const node = nodes.get(bone.name);
          if (node) bone.linkTransformNode(node);
        }
      }
      meshes.push(...pieceRoot.getChildMeshes(false));
      cleanup.push(() => {
        pieceRoot.dispose(false, false);
        for (const skeleton of pieceEntries.skeletons) skeleton.dispose();
      });
    }

    // Cheveux : ceux d'une race retirés (crâne rasé, ou une autre coupe les remplace), et teinte choisie des coiffures
    // humaines et des sourcils (sur une copie des matériaux, partagés avec les autres personnages du même fichier).
    if (appearance.raceHair === false || appearance.hair.some(isHairCut)) {
      for (const mesh of meshes.filter((m) => m.name.endsWith("_Hair") && m.isDescendantOf(root))) {
        meshes.splice(meshes.indexOf(mesh), 1);
        mesh.dispose();
      }
    }
    if (appearance.hairColor) {
      const color = Color3.FromHexString(appearance.hairColor);
      const tinted = new Map<PBRMaterial, PBRMaterial>();
      for (const mesh of meshes) {
        const material = mesh.material as PBRMaterial | null;
        if (!material || !material.name.startsWith("MI_Hair")) continue;
        let copy = tinted.get(material);
        if (!copy) {
          copy = material.clone(`${material.name}-tinted`);
          copy.albedoColor = color;
          tinted.set(material, copy);
        }
        mesh.material = copy;
      }
      cleanup.push(() => {
        // Les textures des copies sont partagées avec les matériaux d'origine : seule la copie est libérée.
        for (const copy of tinted.values()) copy.dispose(false, true);
      });
    }

    // Couleurs : la texture de couleur des matériaux concernés est remplacée, sur une copie du matériau (partagé avec les
    // autres personnages du même fichier). Les textures, elles, sont partagées entre personnages.
    recolors.forEach((recolor, i) => {
      const copies = new Map<PBRMaterial, PBRMaterial>();
      for (const mesh of meshes) {
        const material = mesh.material as PBRMaterial | null;
        if (material?.name !== recolor.material) continue;
        let copy = copies.get(material);
        if (!copy) {
          copy = material.clone(`${material.name}-recolor`);
          copy.albedoTexture?.dispose();
          copy.albedoTexture = textures[i];
          copies.set(material, copy);
        }
        mesh.material = copy;
      }
      cleanup.push(() => {
        for (const copy of copies.values()) {
          copy.albedoTexture = null;
          copy.dispose(false, true);
        }
      });
    });

    // Luminosité : couleur des matériaux du corps (tenue et cheveux compris) multipliée, sur une copie (matériaux partagés
    // avec les autres personnages du même fichier). Les armes et accessoires, accrochés plus loin, gardent la leur.
    // (A living cloud lights up and goes out by itself: materials of its own too.)
    const brightness = validBrightness(appearance.brightness) ?? (CLOUD_SWAYS[model] ? 1 : undefined);
    if (brightness) {
      const brightened = new Map<PBRMaterial, PBRMaterial>();
      for (const mesh of meshes) {
        const material = mesh.material;
        if (!(material instanceof PBRMaterial)) continue;
        let copy = brightened.get(material);
        if (!copy) {
          copy = material.clone(`${material.name}-bright`);
          copy.albedoColor = material.albedoColor.scale(brightness);
          brightened.set(material, copy);
        }
        mesh.material = copy;
      }
      // La copie et ses textures (des copies légères, qui partagent l'image avec celles d'origine) sont libérées.
      cleanup.push(() => {
        for (const copy of brightened.values()) copy.dispose(false, true);
      });
    }

    // Os par nom : ceux du modèle, plus nos noms d'os pour un monstre (points d'accroche des effets).
    const bones = new Map(nodes);
    if (monster) {
      for (const [ours, mixamoName] of UAL_TO_MIXAMO) {
        const node = nodes.get(mixamoName);
        if (node && !bones.has(ours)) bones.set(ours, node);
      }
    }

    // Armes et accessoires, placés avant les animations : un placement par défaut se calcule sur la pose de repos.
    for (const node of [root, ...root.getDescendants(false)]) (node as TransformNode).computeWorldMatrix?.(true);
    const attachments: { key: string; node: TransformNode }[] = [];
    // What shines or moves by itself on its body and items (see wornLights.ts).
    const lights: WornLight[] = [];
    let star: { part: AbstractMesh; glow: ItemGlow } | undefined;
    const bodyMeshes = [...meshes];
    cleanup.push(() => lights.forEach((light) => light.dispose()));
    items.forEach((item, i) => {
      const fbx = item.file.endsWith(".fbx");
      // Arme en main d'un corps Quaternius (ou d'un modèle complet, même squelette) : la prise des armes du jeu (lame vers le haut du modèle, poignée au point
      // d'origine) ; sinon, posé droit au point d'accroche.
      const hand = !monster && /@(right|left)$/.test(item.key);
      const mount =
        mounts[item.key] ??
        (hand
          ? { ...grip(item.socket.bone.endsWith("r") ? "r" : "l"), scale: fbx ? 0.01 : 1 }
          : item.hang
            ? defaultHangMount(root, nodes, appearance.model, item.socket)
            : defaultMount(root, nodes, appearance.model, item.socket, fbx));
      const bone = mount && nodes.get(mount.bone);
      if (!mount || !bone) return;
      const attach = new TransformNode(`attach-${item.key}`, this.scene);
      if (item.hang) {
        // Cape : un cadre suit l'os en restant droit et tourné comme le personnage, avec son balancement ; le placement
        // réglé (position, rotation, taille) se fait dans ce cadre.
        const frame = new TransformNode(`hang-${item.key}`, this.scene);
        frame.parent = parent;
        attach.parent = frame;
        attach.metadata = { mountBone: bone.name };
        const observer = hangCape(this.scene, frame, root, bone);
        cleanup.push(() => {
          observer.remove();
          frame.dispose(false, false);
        });
      } else attach.parent = bone;
      attach.position.set(...mount.position);
      attach.rotation.set(...mount.rotation);
      attach.scaling.setAll(mount.scale);
      const instance = held[i].instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
      for (const node of instance.rootNodes) {
        if (node.name === "__root__" || node.name === "__fbx_root__") {
          for (const child of node.getChildren()) (child as TransformNode).parent = attach;
          node.dispose();
        } else (node as TransformNode).parent = attach;
      }
      // Paire : la pièce droite est à la racine, la gauche en enfant « _L » (décalée comme portée) ; on garde l'une
      // ou l'autre, la gauche ramenée sur son propre point d'accroche.
      if (item.part) {
        const left = attach.getDescendants(false).find((node) => node.name.endsWith("_L")) as TransformNode | undefined;
        if (item.part === "right") left?.dispose();
        else if (left) {
          const right = attach.getChildren();
          left.parent = attach;
          left.position.setAll(0);
          for (const node of right) if (node !== left) node.dispose();
        }
      }
      if (item.colors) {
        const copies = paintItem(this.scene, attach, item.colors, item.palette?.material, itemTextures[i]);
        cleanup.push(() => copies.forEach(disposePainted));
      }
      meshes.push(...attach.getChildMeshes(false));
      attachments.push({ key: item.key, node: attach });
      const itemGlow = ITEM_GLOWS[item.key.replace(/@[^@]*$/, "")];
      if (itemGlow) {
        const glow = mountItemGlow(this.scene, itemGlow, attach);
        lights.push(glow);
        const part = starPart(attach);
        if (part) star = { part, glow };
      }
      const bladeMoon = BLADE_MOONS[item.key.replace(/@[^@]*$/, "")];
      if (bladeMoon) lights.push(mountBladeMoon(this.scene, bladeMoon, attach, parent, item.key.endsWith("@left")));
      const turningHead = TURNING_HEADS[item.key.replace(/@[^@]*$/, "")];
      const headNode = turningHead && attach.getDescendants(false).find((node) => node.name === "turning");
      if (headNode) lights.push(mountTurningHead(this.scene, turningHead, headNode as TransformNode));
    });

    // Its pair of umbrellas, made in code.
    const umbrellaDef = UMBRELLA_BEARERS[model];
    // The long blades it holds in both hands, umbrellas or not.
    let paired: FollowsClips | null = null;
    let umbrellas: HeldUmbrellas | null = null;
    if (umbrellaDef) {
      const holder = (side: Side) => {
        const node = new TransformNode(`attach-${UMBRELLA_KEY}`, this.scene);
        const { bone, position, rotation } = grip(side);
        node.parent = nodes.get(bone) ?? root;
        node.position.set(...position);
        node.rotation.set(...rotation);
        node.scaling.setAll(umbrellaDef.scale);
        attachments.push({ key: `${UMBRELLA_KEY}@${side === "r" ? "right" : "left"}`, node });
        return node;
      };
      umbrellas = mountUmbrellas(this.scene, { l: holder("l"), r: holder("r") }, parent);
      for (const mesh of umbrellas.meshes) outlineShares.set(mesh, UMBRELLA_OUTLINE);
      meshes.push(...umbrellas.meshes);
      paired = umbrellas;
    }
    const inHand = (side: string) => attachments.find((a) => a.key === `${PAIRED_BLADES[model]}@${side}`)?.node;
    const [left, right] = [inHand("left"), inHand("right")];
    if (left && right) paired = aimPair(this.scene, { l: left, r: right }, parent);
    if (paired) lights.push(paired);
    // The Marksmen's gear.
    const itemAt = (key: string | undefined) => attachments.find((a) => a.key === key)?.node;
    const slingNode = itemAt(`${SLING}@right`);
    const sling = slingNode ? mountSling(this.scene, slingNode, parent) : null;
    const [gunLeft, gunRight] = [itemAt(`${GUNS.l}@left`), itemAt(`${GUNS.r}@right`)];
    const guns = gunLeft || gunRight ? mountGuns(this.scene, { l: gunLeft, r: gunRight }, parent, nodes.get("pelvis") ?? null, bones) : null;
    const pickNode = itemAt(`${PICKAXE}@right`);
    const pickaxe = pickNode ? mountPickaxe(this.scene, pickNode, parent, bones) : null;
    // Tolla's.
    const bookNode = itemAt(`${GRIMOIRE}@left`);
    const book = bookNode ? mountGrimoire(this.scene, bookNode, parent, bones) : null;
    const wandNode = itemAt(`${WAND}@right`);
    const wand = wandNode ? mountWand(this.scene, wandNode, parent) : null;
    for (const gear of [sling, guns, pickaxe, book, wand]) if (gear) lights.push(gear);
    const [eyes, headBone] = [LIT_EYES[model], nodes.get("Head")];
    if (eyes && headBone) lights.push(mountLitEyes(this.scene, eyes, headBone));
    const lenses = LENSES[model];
    if (lenses && headBone) lights.push(mountLensShine(this.scene, lenses, headBone));
    const lampAt = HEADLAMPS[model];
    if (lampAt && headBone) lights.push(mountHeadlamp(this.scene, lampAt, headBone, parent));
    const cigarNode = itemAt(`${CIGAR}@c`);
    if (cigarNode) lights.push(mountCigar(this.scene, cigarNode));
    let sails: Sails | null = null;
    for (const { key, node } of attachments) {
      if (!SWAYING.has(key.replace(/@[^@]*$/, ""))) continue;
      const worn = mountSway(this.scene, node, parent);
      lights.push(worn);
      if (worn.sails)
        for (const mesh of node.getChildMeshes(false)) {
          const scale = new Vector3();
          mesh.computeWorldMatrix(true).decompose(scale);
          outlineScales.set(mesh, Math.abs(scale.x));
        }
      sails ??= worn.sails;
    }

    // The living cloud of its hair or beard.
    const swayDef = CLOUD_SWAYS[model];
    const sway = swayDef ? mountCloudSway(this.scene, swayDef, nodes, bodyMeshes, parent) : null;
    if (sway) lights.push(sway);
    const hairDef = HAIR_SWAYS[model];
    const stopHair = hairDef && mountHairSway(this.scene, hairDef, nodes, parent);
    if (stopHair) cleanup.push(stopHair);
    // The moon on its back: its strap is lit and outlined with the character, the moon shines by itself.
    const moonDef = BACK_MOONS[model];
    const moonBone = moonDef && nodes.get(moonDef.bone);
    const moon = moonDef && moonBone ? mountBackMoon(this.scene, moonDef, moonBone, root) : null;
    if (moon) {
      lights.push(moon);
      meshes.push(moon.strap);
    }
    // Their shadows (not outlined: they are not among the character's meshes).
    for (const light of lights) if (light.shadowCasters) this.shadows?.cast(light.shadowCasters);

    // What it rides, moved in code; the rider then hangs from its back.
    let starHorn: StarHorn | null = null;
    if (mountDef && mountAsset) {
      const mounted = mountRider(this.scene, mountDef, mountAsset, nodes, root, parent, CHARACTER_SCALE);
      lights.push(mounted);
      meshes.push(...mounted.meshes);
      if (mounted.horn && star) {
        starHorn = mountStarHorn(this.scene, star.part, star.glow, mounted.horn);
        lights.push(starHorn);
      }
    }

    // Instruments : pendant une animation de jeu, le luth quitte sa place (dans le dos) pour un repère qui suit les mains
    // (voir followHands), accroché au buste ; son placement « joué » s'y règle (onglet Placement, clé playKey). L'avant du
    // buste est mesuré ici, sur la pose de repos : la droite du personnage (de la paume gauche à la droite) croisée avec
    // le haut.
    const torso = bones.get("spine_03") ?? root;
    const restRightPalm = palmOf(bones, "r");
    const restLeftPalm = palmOf(bones, "l");
    const forward =
      restRightPalm && restLeftPalm
        ? Vector3.TransformNormal(Vector3.Cross(restRightPalm.subtract(restLeftPalm), Vector3.Up()), torso.getWorldMatrix().clone().invert()).normalize()
        : new Vector3(...TORSO_FORWARD);
    const players: PlayedInstrument[] = [];
    for (const item of items) {
      const node = item.playKey && attachments.find((a) => a.key === item.key)?.node;
      if (!item.playKey || !node) continue;
      const frame = new TransformNode(PLAY_FRAME, this.scene);
      frame.parent = torso;
      cleanup.push(() => frame.dispose(false, false));
      const tuned = mounts[item.playKey];
      players.push({
        node,
        frame,
        home: node.parent as TransformNode,
        rest: null,
        play: tuned
          ? { position: new Vector3(...tuned.position), rotation: Quaternion.FromEulerAngles(...tuned.rotation), scale: tuned.scale }
          : defaultPlay(node, torso),
        releasedAt: null,
        from: null,
      });
      attachments.push({ key: item.playKey, node });
    }
    // Armes tenues en main, cachées pendant qu'on joue (la main qui gratte).
    const instrumentNodes = new Set(players.map((p) => p.node));
    const hiddenWhilePlaying = attachments
      .filter((a) => /@(right|left)$/.test(a.key) && !instrumentNodes.has(a.node))
      .map((a) => a.node);

    // Animations rebranchées par nom d'os : celles de nos bibliothèques pour un corps (même squelette), celles
    // reciblées une fois pour ce monstre, ou adaptées une fois à ce modèle complet (voir customAnimationsOf).
    let sources = [...libraries.flatMap((library) => library.animationGroups), ...mixamo];
    if (monster || custom) {
      try {
        sources = await (monster ? this.monsterAnimationsOf(appearance.model, base, sources) : this.customAnimationsOf(appearance.model, base, sources, only));
      } catch (error) {
        // Échec : tout ce qui a déjà été créé (pièces, capes et leur balancement, objets, corps) est libéré.
        for (const { node } of attachments) node.dispose(false, false);
        for (const run of cleanup) run();
        root.dispose(false, false);
        for (const skeleton of entries.skeletons) skeleton.dispose();
        throw error;
      }
    }
    const animations = new Map<string, AnimationGroup>();
    for (const group of sources) {
      if (only && !only.has(group.name)) continue;
      const clone = group.clone(group.name, (target: { name: string }) => nodes.get(target.name) ?? null);
      clone.stop();
      animations.set(group.name, clone);
    }

    // A rider sits through every clip.
    if (mountDef) rideClips(this.scene, animations, relaxedAnimations(set.idle), set.idle);
    // A left-handed character casts and throws with its right hand.
    const leftHanded = LEFT_HANDED.has(model);
    if (leftHanded) mirrorClips(this.scene, animations, bones, appearance.model);
    // Its soles flat on the ground.
    levelFeet(this.scene, animations, bones, model);
    // Its face and chest turned up towards the game's camera (before the touch-ups: made on what is shown).
    if (!monster) lookUp(this.scene, animations, bones, relaxedAnimations(set.idle), LOOK_UPS[model]);
    // A staff taller than itself, carried away from its body.
    const carry = STAFF_CARRIES[model];
    if (carry) carryStaff(this.scene, animations, bones, root, relaxedAnimations(set.idle), set.idle, model);
    // Hands closed on their weapon, the shield following its arm. (A staff that goes onto the back leaves its hand free.)
    if (paired) closeLeftHand(this.scene, animations, bones, appearance.model, set.idle);
    if (!monster) {
      const held = attachments.flatMap(({ key, node }) => {
        const side: Side | null = /@right$/.test(key) ? "r" : /@left$/.test(key) ? "l" : null;
        return side && !instrumentNodes.has(node) ? [{ key, side }] : [];
      });
      const isShield = ({ key }: { key: string }) => /Bouclier|Shield/i.test(key);
      const stays = ({ key }: { key: string }) => !STOWED_ITEMS.test(key) || !!moon || !!carry?.casting;
      holdItems(this.scene, animations, set.idle, new Set(held.filter((item) => !isShield(item) && stays(item)).map((item) => item.side)), held.find(isShield)?.side ?? null, INSTRUMENT_ANIMATIONS);
    }
    // Touch-ups of this model's clips, on top of the above.
    const editSources = this.keepEditSources ? new Map<string, AnimationGroup>() : undefined;
    const modelEdits = this.editsOf(appearance.model);
    // Taken now, before any clip plays (only when needed: there are touch-ups, or the editor may make some).
    const rest = modelEdits || editSources ? restRotations(bones) : undefined;
    if (rest) applyAnimationEdits(this.scene, modelEdits, animations, bones, rest, editSources);
    if (editSources) cleanup.push(() => editSources.forEach((group) => group.dispose()));
    // Écart des bras réglé dans l'éditeur, au repos et en déplacement.
    const armSpread = validArmSpread(appearance.armSpread);
    const removeSpread = armSpread ? spreadArms(this.scene, bones, animations, relaxedAnimations(set.idle), armSpread, editSources) : null;
    if (removeSpread) cleanup.push(removeSpread);
    // Turn of the wrists, on top of the spread (its observers run after).
    const removeTwist = twistWrists(this.scene, bones, validWristTwist(appearance.wristRight) ?? 0, validWristTwist(appearance.wristLeft) ?? 0);
    if (removeTwist) cleanup.push(removeTwist);

    for (const gear of [paired, sling, guns, pickaxe, book, wand]) gear?.follow(animations, editSources);
    this.shadows?.cast(meshes.filter((mesh) => !NO_SHADOW_PIECES.test(mesh.name)));
    outline(meshes);
    // They stand out in the dark.
    lightAsCharacter(meshes);
    settleShaders(meshes);
    // Points d'accroche « arme » des effets : armes et accessoires tenus par un os, pas les capes (qui se balancent).
    const weapons = attachments.filter((a) => !items.find((item) => item.key === a.key)?.hang).map((a) => a.node);
    // Staves and scythes held in a hand go onto the back during a spell (see stowItem).
    const stowSpine = bones.get("spine_03");
    // Monsters keep what they hold (their own animations, not the spells' gestures).
    // (Nor does a back that carries a moon take a staff.)
    const stowable = stowSpine && !monster && !moon && !carry?.casting
      ? attachments.filter((a) => /@(right|left)$/.test(a.key) && STOWED_ITEMS.test(a.key) && !instrumentNodes.has(a.node)).map((a, i) => heldItem(a.node, i))
      : [];
    // Measured now, the character at rest (no animation has played yet).
    const frame = stowSpine && stowable.length ? stowFrame(stowSpine, root, carry?.stow ?? { tilt: STOW_TILT, down: STOW_DOWN, back: STOW_BACK }) : null;
    if (frame) for (const item of stowable) measureItem(item, frame);
    return {
      root,
      set: mountDef ? { ...set, mounted: true } : set,
      meshes,
      animations,
      weapons,
      attachments,
      hands: ["hand_r", "hand_l"].map((name) => bones.get(name)).filter((bone): bone is TransformNode => !!bone),
      bones,
      setNight: (night) => lights.forEach((light) => light.setNight?.(night)),
      moon,
      starHorn,
      umbrellas,
      sling,
      wand,
      sails,
      guns,
      pickaxe,
      model,
      throwsWith: MODEL_SHOTS[model]?.basic.side ?? (leftHanded ? "r" : "l"),
      chestAside: (mountDef?.turn ?? 0) + ((LOOK_UPS[model]?.chestTurn ?? 0) * Math.PI) / 180,
      setShown: (shown) => {
        root.setEnabled(shown);
        if (mountAsset) for (const node of parent.getChildTransformNodes(true)) if (node.name === "mount" || node.name === "mount-seat") node.setEnabled(shown);
      },
      ground: mountAsset ? parent : undefined,
      setCasting: (casting) => lights.forEach((light) => light.setCasting?.(casting)),
      setLit: (lit) => lights.forEach((light) => light.setLit(lit)),
      setBuried: (buried) => lights.forEach((light) => light.setBuried?.(buried)),
      // One light for all of them (the characters get only a few, kept for the spells): the strongest, as far-reaching
      // as the widest.
      lights: (out) => {
        const own: SpellLight[] = [];
        for (const light of lights) light.lights?.(own);
        if (!own.length) return;
        const light = own.reduce((a, b) => (b.intensity > a.intensity ? b : a));
        out.push({ ...light, radius: Math.max(...own.map((l) => l.radius)) });
      },
      editSources,
      restRotations: rest,
      setStowed: (stowed) => {
        for (const item of stowable) {
          // (Without a parent, it was knocked out of the hand: DisarmFx has it until it is back.)
          if (item.node.isDisposed() || !item.node.parent) continue;
          if (stowed) stowItem(item, stowSpine!, frame!);
          // Its matrices are only right a frame after it is back in the hand.
          else if (item.stowed) unstowItem(item);
          else watchTop(item);
        }
      },
      setPlaying: (playing, instant = false) => {
        const now = performance.now() / 1000;
        // Sans instrument, rien n'est caché.
        let busy = playing && players.length > 0;
        for (const p of players) {
          const { node, frame } = p;
          if (playing) {
            // Reprise pendant le retour : le luth est à mi-chemin, sa place reste celle relevée au départ.
            const returning = !!p.from;
            p.releasedAt = null;
            p.from = null;
            if (node.parent !== frame) {
              // Sa place dans le dos est relevée à chaque départ (elle a pu être réglée entre-temps).
              if (!returning || !p.rest) p.rest = snapshot(node);
              node.parent = frame;
              applySnapshot(node, p.play);
            }
            followHands(frame, bones, forward);
            continue;
          }
          // Déjà à sa place.
          if (node.parent !== frame && !p.from) continue;
          p.releasedAt ??= now;
          const elapsed = now - p.releasedAt;
          if (node.parent === frame) {
            if (!instant && elapsed < INSTRUMENT_FOLLOW) {
              followHands(frame, bones, forward);
              busy = true;
              continue;
            }
            // Le placement « joué » (réglé entre-temps peut-être) est gardé pour la prochaine fois ; le luth repart de là
            // où il est à l'écran, dans le repère de sa place.
            p.play = snapshot(node);
            node.rotationQuaternion ??= node.rotation.toQuaternion();
            frame.computeWorldMatrix(true);
            node.computeWorldMatrix(true);
            node.setParent(p.home);
            p.from = snapshot(node);
          }
          const rest = p.rest ?? snapshot(node);
          const progress = instant ? 1 : Math.min(1, (elapsed - INSTRUMENT_FOLLOW) / INSTRUMENT_RETURN);
          if (progress >= 1 || !p.from) {
            applySnapshot(node, rest);
            p.releasedAt = null;
            p.from = null;
            continue;
          }
          const eased = progress * progress * (3 - 2 * progress);
          Vector3.LerpToRef(p.from.position, rest.position, eased, node.position);
          node.rotationQuaternion ??= new Quaternion();
          Quaternion.SlerpToRef(p.from.rotation, rest.rotation, eased, node.rotationQuaternion);
          node.scaling.setAll(p.from.scale + (rest.scale - p.from.scale) * eased);
          busy = true;
        }
        // Les armes en main reviennent une fois le luth rangé.
        for (const node of hiddenWhilePlaying) node.setEnabled(!busy);
      },
      dispose() {
        for (const group of animations.values()) group.dispose();
        for (const { node } of attachments) node.dispose(false, false);
        for (const run of cleanup) run();
        root.dispose(false, false);
        for (const skeleton of entries.skeletons) skeleton.dispose();
      },
    };
  }

  // Réserve la texture de couleur d'un matériau (éditeur d'apparence), teinte au besoin, et rend sa clé. Mêmes réglages
  // que les textures des glTF (pas d'inversion verticale). Un échec de chargement n'est pas gardé : on réessaiera.
  private acquireColorTexture({ texture, tint, cells }: Recolor): string {
    const painted = cells
      ? Object.entries(cells.colors)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([cell, color]) => `${cell}=${color}`)
          .join(",")
      : "";
    const key = `${texture}|${tint ? `${tint.from}>${tint.color}` : ""}${painted}`;
    let entry = this.colorTextures.get(key);
    if (!entry) {
      const source = async () => (cells ? paintCells(texture, cells.grid, cells.colors) : tint ? tintImage(texture, tint.color, tint.from) : texture);
      const promise = (async () => new Texture(await source(), this.scene, false, false))();
      entry = { texture: promise, uses: 0 };
      this.colorTextures.set(key, entry);
      promise.catch(() => this.colorTextures.delete(key));
    }
    entry.uses++;
    return key;
  }

  // Rend une texture de couleur : une teinte que plus personne n'utilise est libérée (les variantes du pack restent).
  private releaseColorTexture(key: string) {
    const entry = this.colorTextures.get(key);
    if (!entry || --entry.uses > 0 || key.endsWith("|")) return;
    this.colorTextures.delete(key);
    void entry.texture.then((texture) => texture.dispose()).catch(() => undefined);
  }

  // Recible nos animations sur le squelette Mixamo d'un monstre (poses de repos différentes), une seule fois, sur un
  // exemplaire caché : les animations obtenues visent ses os par leur nom et se clonent sur chaque personnage. Les
  // déplacements d'os sont retirés (les os Mixamo n'ont pas nos proportions), sauf celui du bassin, mis à l'échelle du
  // monstre (voir scaledHipsAnimation).
  private monsterAnimationsOf(model: string, base: AssetContainer, sources: AnimationGroup[]): Promise<AnimationGroup[]> {
    let groups = this.monsterAnimations.get(model);
    if (!groups) {
      const template = base.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
      const root = template.rootNodes[0] as TransformNode;
      root.setEnabled(false);
      const present = new Set(root.getDescendants(false).map((node) => node.name));
      const names = new Map([...UAL_TO_MIXAMO].filter(([, mixamoName]) => present.has(mixamoName)));
      const avatar = new AnimatorAvatar(`avatar-${model}`, root, false, false);
      // Les os de nos personnages absents chez le monstre (doigts…) sont simplement ignorés.
      avatar.showWarnings = false;
      // Bassin : sa hauteur et ses déplacements suivent ceux de nos animations, à l'échelle du monstre (il descend au sol
      // quand on meurt) ; les positions des autres os (à nos proportions) sont retirées.
      const hips = names.get("pelvis");
      const hipsNode = hips ? root.getDescendants(false).find((node) => node.name === hips) : undefined;
      groups = Promise.resolve(
        sources.map((group) => {
          const retargeted = avatar.retargetAnimationGroup(group, { mapNodeNames: names, animationGroupName: group.name, fixRootPosition: false });
          for (const target of [...retargeted.targetedAnimations]) {
            if (target.animation.targetProperty === "position") retargeted.removeTargetedAnimation(target.animation);
          }
          const pelvis = group.targetedAnimations.find((t) => t.animation.targetProperty === "position" && (t.target as { name?: string }).name === "pelvis");
          if (pelvis && hipsNode instanceof TransformNode) {
            retargeted.addTargetedAnimation(scaledHipsAnimation(pelvis.animation, pelvis.target as TransformNode, hipsNode), hipsNode);
          }
          retargeted.stop();
          return retargeted;
        }),
      );
      this.monsterAnimations.set(model, groups);
    }
    return groups;
  }

  // Modèle complet sur notre squelette (mêmes noms et axes d'os, autres proportions) : nos animations s'y branchent
  // telles quelles pour les rotations ; les déplacements d'os sont retirés, sauf celui du bassin, mis à l'échelle du
  // modèle (voir scaledHipsAnimation). Préparées une seule fois, sur un exemplaire caché.
  private customAnimationsOf(model: string, base: AssetContainer, all: AnimationGroup[], only?: ReadonlySet<string>): Promise<AnimationGroup[]> {
    const sources = only ? all.filter((group) => only.has(group.name)) : all;
    // Kept for the clips asked for: two owners may not want the same ones (a class, a page showing a single clip).
    const key = [model, ...(only ? sources.map((group) => group.name) : [])].join(" ");
    let groups = this.monsterAnimations.get(key);
    if (!groups) {
      const template = base.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
      const root = template.rootNodes[0] as TransformNode;
      root.setEnabled(false);
      const nodes = new Map<string, TransformNode>();
      for (const node of root.getDescendants(false)) if (node instanceof TransformNode) nodes.set(node.name, node);
      // Copies des animations : normalize ajoute des clés aux bornes, et les originales servent aux autres personnages.
      const adapted: AnimationGroup[] = [];
      try {
        for (const group of sources) {
          const copy = new AnimationGroup(group.name, this.scene);
          adapted.push(copy);
          for (const { animation, target } of group.targetedAnimations) {
            const name = (target as { name?: string }).name ?? "";
            const node = nodes.get(name);
            if (!node) continue;
            if (animation.targetProperty !== "position") copy.addTargetedAnimation(animation.clone(), node);
            else if (name === "pelvis") copy.addTargetedAnimation(scaledHipsAnimation(animation, target as TransformNode, node), node);
          }
          copy.normalize(group.from, group.to);
          copy.stop();
        }
      } catch (error) {
        // Échec : l'exemplaire caché et les groupes déjà faits sont libérés (rien n'est gardé, un essai suivant repart de zéro).
        for (const group of adapted) group.dispose();
        root.dispose(false, false);
        for (const skeleton of template.skeletons) skeleton.dispose();
        return Promise.reject(error);
      }
      groups = Promise.resolve(adapted);
      this.monsterAnimations.set(key, groups);
    }
    return groups;
  }
}

// Position du bassin d'une de nos animations, rapportée au bassin d'un monstre (ou d'un modèle complet) : chaque déplacement par rapport à la
// pose de repos est passé dans le repère du monde, mis à l'échelle (hauteur du bassin du monstre sur la nôtre), puis
// ramené dans le repère du parent du bassin du monstre. Les parents des deux bassins (racines des modèles) ne bougent pas
// (pour un modèle complet, l'os racine garde la rotation de nos animations, constante dans nos bibliothèques).
function scaledHipsAnimation(source: Animation, pelvis: TransformNode, hips: TransformNode): Animation {
  const sourceParent = pelvis.parent as TransformNode | null;
  const targetParent = hips.parent as TransformNode | null;
  sourceParent?.computeWorldMatrix(true);
  targetParent?.computeWorldMatrix(true);
  pelvis.computeWorldMatrix(true);
  hips.computeWorldMatrix(true);
  const ratio = hips.absolutePosition.y / (pelvis.absolutePosition.y || 1);
  const toWorld = sourceParent?.getWorldMatrix() ?? Matrix.IdentityReadOnly;
  const fromWorld = targetParent ? targetParent.getWorldMatrix().clone().invert() : Matrix.Identity();
  const sourceRest = pelvis.position.clone();
  const targetRest = hips.position.clone();
  const animation = new Animation(`${source.name}-hips`, "position", source.framePerSecond, Animation.ANIMATIONTYPE_VECTOR3, source.loopMode);
  animation.setKeys(
    source.getKeys().map((key) => {
      const delta = Vector3.TransformNormal((key.value as Vector3).subtract(sourceRest), toWorld).scaleInPlace(ratio);
      return { frame: key.frame, value: targetRest.add(Vector3.TransformNormal(delta, fromWorld)) };
    }),
  );
  return animation;
}

// Couleurs choisies d'une arme ou d'un accessoire de l'éditeur d'apparence, sur des copies de ses matériaux (partagés avec
// les autres exemplaires du même fichier) : une zone « m:<nom> » donne sa couleur au matériau de ce nom (couleur unie
// d'un FBX, ou teinte multipliée par la texture d'un glTF ; blanc : inchangé), et la palette repeinte remplace la texture du matériau de la
// palette. Rend les copies (à libérer avec disposePainted).
function paintItem(scene: Scene, attach: TransformNode, colors: Record<string, string>, paletteMaterial: string | undefined, palette: Texture | null): Material[] {
  const copies = new Map<Material, Material>();
  const copyOf = (material: Material): Material => {
    let copy = copies.get(material);
    if (copy) return copy;
    if (material instanceof MultiMaterial) {
      // Copiée seulement si un de ses sous-matériaux change.
      const subs = material.subMaterials.map((sub) => sub && copyOf(sub));
      if (subs.every((sub, i) => sub === material.subMaterials[i])) {
        copies.set(material, material);
        return material;
      }
      const multi = new MultiMaterial(`${material.name}-painted`, scene);
      multi.subMaterials = subs;
      copy = multi;
    } else {
      // Le chargeur FBX renomme les copies qu'il fait d'un matériau (couleurs de sommets, faces visibles des deux côtés).
      const name = material.name.replace(/(_CullingOff|_VertexColor)+$/, "");
      const color = colors[`m:${name}`];
      const repaint = !!palette && name === paletteMaterial;
      const clone = color || repaint ? material.clone(`${material.name}-painted`) : null;
      if (!clone) {
        copies.set(material, material);
        return material;
      }
      copy = clone;
      // Couleurs des matériaux : linéaires (celles du fichier) ; la couleur choisie est en sRGB.
      const linear = color && Color3.FromHexString(color).toLinearSpace();
      if (linear && copy instanceof StandardMaterial) copy.diffuseColor = linear;
      else if (linear) (copy as PBRMaterial).albedoColor = linear;
      if (repaint) {
        const pbr = copy as PBRMaterial;
        pbr.albedoTexture?.dispose();
        pbr.albedoTexture = palette;
        copy.metadata = { paintedPalette: true };
      }
    }
    copies.set(material, copy);
    return copy;
  };
  for (const mesh of attach.getChildMeshes(false)) if (mesh.material) mesh.material = copyOf(mesh.material);
  return [...copies].filter(([source, copy]) => source !== copy).map(([, copy]) => copy);
}

// Libère une copie de paintItem : la palette repeinte est partagée (rendue à part), les autres textures de la copie
// aussi (libérées avec elle, elles ne font que baisser le compteur de la texture d'origine).
function disposePainted(copy: Material) {
  if (copy instanceof MultiMaterial) return copy.dispose(false, false, false);
  if (copy.metadata?.paintedPalette) (copy as PBRMaterial).albedoTexture = null;
  copy.dispose(false, true);
}

// Balancement des capes : angle d'envol vers l'arrière (radians) par unité du modèle par seconde du haut de la cape vers
// l'avant (une unité vaut CHARACTER_SCALE mètres dans la scène), et de côté par unité par seconde de côté ; angles
// maximaux ; ressort amorti qui les suit (raideur, amortissement : un léger dépassement, la cape revient en se
// balançant). Au-delà de CAPE_JUMP unités par seconde, c'est un saut (animation qui reboucle, téléportation) : ignoré.
const CAPE_LIFT = 0.35;
const CAPE_SIDE = 0.25;
const CAPE_MAX_LIFT = 1;
const CAPE_MAX_SIDE = 0.4;
const CAPE_STIFFNESS = 30;
const CAPE_DAMPING = 7;
const CAPE_JUMP = 10;

// Tient une cape droite à chaque image : son cadre (enfant de parent, le support du personnage) se place à l'os, tourné
// comme le personnage mais sans suivre l'inclinaison du buste, et s'incline avec le mouvement du haut de la cape. Les
// positions sont celles de l'image précédente (un décalage invisible).
function hangCape(scene: Scene, frame: TransformNode, root: TransformNode, bone: TransformNode) {
  const swing = { lift: 0, liftSpeed: 0, side: 0, sideSpeed: 0 };
  // Objets de calcul réutilisés à chaque image.
  const last = new Vector3();
  let started = false;
  const at = new Vector3();
  const velocity = new Vector3();
  const rootScale = new Vector3();
  const rootRotation = new Quaternion();
  const inverse = new Matrix();
  const tilt = new Matrix();
  const placed = new Matrix();
  const world = new Matrix();
  frame.rotationQuaternion ??= new Quaternion();
  return scene.onBeforeRenderObservable.add(() => {
    const elapsed = scene.getEngine().getDeltaTime() / 1000;
    // Pas du ressort borné (stabilité après un à-coup) ; la vitesse, elle, se mesure sur le temps réel écoulé.
    const dt = Math.min(elapsed, 0.05);
    at.copyFrom(bone.getAbsolutePosition());
    const rootWorld = root.getWorldMatrix();
    rootWorld.decompose(rootScale, rootRotation);
    let lift = 0;
    let side = 0;
    if (started && elapsed > 0) {
      // Vitesse du haut de la cape dans le repère du personnage (z vers l'avant, x sur le côté).
      rootWorld.invertToRef(inverse);
      at.subtractToRef(last, velocity).scaleInPlace(1 / elapsed);
      Vector3.TransformNormalToRef(velocity, inverse, velocity);
      if (velocity.length() < CAPE_JUMP) {
        lift = Math.max(0, Math.min(CAPE_MAX_LIFT, velocity.z * CAPE_LIFT));
        side = Math.max(-CAPE_MAX_SIDE, Math.min(CAPE_MAX_SIDE, -velocity.x * CAPE_SIDE));
      }
    }
    last.copyFrom(at);
    started = true;
    swing.liftSpeed += ((lift - swing.lift) * CAPE_STIFFNESS - swing.liftSpeed * CAPE_DAMPING) * dt;
    swing.sideSpeed += ((side - swing.side) * CAPE_STIFFNESS - swing.sideSpeed * CAPE_DAMPING) * dt;
    swing.lift += swing.liftSpeed * dt;
    swing.side += swing.sideSpeed * dt;
    // Inclinaison dans le repère du personnage (le bas part vers l'arrière, -z), puis repère du personnage posé à l'os.
    Matrix.RotationYawPitchRollToRef(0, swing.lift, swing.side, tilt);
    Matrix.ComposeToRef(rootScale, rootRotation, at, placed);
    tilt.multiplyToRef(placed, world);
    const parent = frame.parent as TransformNode | null;
    if (parent) {
      parent.getWorldMatrix().invertToRef(inverse);
      world.multiplyToRef(inverse, world);
    }
    world.decompose(frame.scaling, frame.rotationQuaternion!, frame.position);
  });
}

// Placement par défaut d'une cape, dans son cadre (repère du personnage posé sur l'os) : le point d'accroche, un peu en
// arrière comme le prévoit le pack (6 cm derrière l'axe du corps, à l'échelle du modèle), droite, à sa taille d'origine.
function defaultHangMount(root: TransformNode, nodes: Map<string, TransformNode>, model: string, socket: DefaultSocket): Mount | null {
  const bone = nodes.get(boneName(model, socket.bone));
  const at = nodes.get(boneName(model, socket.at ?? socket.bone));
  if (!bone || !at) return null;
  const rootScale = new Vector3();
  const rootRotation = new Quaternion();
  root.getWorldMatrix().decompose(rootScale, rootRotation);
  const frame = Matrix.Compose(rootScale, rootRotation, bone.getAbsolutePosition());
  const point = Vector3.TransformCoordinates(at.getAbsolutePosition(), frame.invert());
  return { bone: bone.name, position: [point.x, point.y, point.z - 0.06], rotation: [0, 0, 0], scale: 1 };
}

// Placement par défaut d'un objet de l'éditeur d'apparence : posé au point d'accroche, droit et tourné comme le
// personnage dans sa pose de repos, à sa taille d'origine (centimètres pour un FBX).
function defaultMount(root: TransformNode, nodes: Map<string, TransformNode>, model: string, socket: DefaultSocket, fbx: boolean): Mount | null {
  const bone = nodes.get(boneName(model, socket.bone));
  const at = nodes.get(boneName(model, socket.at ?? socket.bone));
  if (!bone || !at) return null;
  const rootScale = new Vector3();
  const rootRotation = new Quaternion();
  root.getWorldMatrix().decompose(rootScale, rootRotation);
  const point = at.getAbsolutePosition().clone();
  if (socket.ground) point.y = root.getAbsolutePosition().y;
  const unit = fbx ? 0.01 : 1;
  const world = Matrix.Compose(rootScale.scale(unit), rootRotation, point);
  const local = world.multiply(bone.getWorldMatrix().clone().invert());
  const scale = new Vector3();
  const rotation = new Quaternion();
  const position = new Vector3();
  local.decompose(scale, rotation, position);
  const euler = rotation.toEulerAngles();
  return {
    bone: bone.name,
    position: [position.x, position.y, position.z],
    rotation: [euler.x, euler.y, euler.z],
    scale: Math.abs(scale.x),
  };
}
