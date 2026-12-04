import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { AnimatorAvatar } from "@babylonjs/core/Animations/animatorAvatar";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

// Animations téléchargées sur Mixamo (Adobe), au format FBX sans personnage (« Without Skin »), et reciblées sur le
// squelette Quaternius de nos personnages. Clé : nom de l'animation dans le jeu ; valeur : fichier dans public/models/.
// Licence Mixamo : utilisables dans le jeu, y compris commercialement, mais pas redistribuables comme fichiers à part.
export const MIXAMO_ANIMATIONS: Record<string, string> = {
  Mixamo_Cast_1H: "mixamo/cast-spell-1h.fbx",
  Mixamo_Idle_03: "mixamo/standing-idle-03.fbx",
  Mixamo_Spell_Casting: "mixamo/spell-casting.fbx",
  Mixamo_Casting_Spell: "mixamo/casting-spell.fbx",
  Mixamo_2H_Area_Attack_02: "mixamo/2h-magic-area-attack-02.fbx",
  Mixamo_2H_Magic_Attack_04: "mixamo/2h-magic-attack-04.fbx",
  Mixamo_2H_Cast_01: "mixamo/2h-cast-spell-01.fbx",
  Mixamo_2H_Magic_Attack_05: "mixamo/2h-magic-attack-05.fbx",
  Mixamo_Guitar_Playing: "mixamo/guitar-playing.fbx",
  Mixamo_Sword_Shield_Attack: "mixamo/sword-shield-attack.fbx",
  Mixamo_Taunt_Chest_Thump: "mixamo/taunt-chest-thump.fbx",
  Mixamo_Shield_Block_Idle: "mixamo/sword-shield-block-idle.fbx",
  Mixamo_Shield_Block: "mixamo/sword-shield-block.fbx",
  Mixamo_Shield_Impact: "mixamo/sword-shield-impact.fbx",
  Mixamo_Waving: "mixamo/waving.fbx",
  Mixamo_1H_Magic_Attack_01: "mixamo/standing-1h-magic-attack-01.fbx",
  Mixamo_2H_Magic_Attack_01: "mixamo/standing-2h-magic-attack-01.fbx",
  // Mouvements du catalogue de Tripo Studio (2026-12-03), appliqués à un personnage au squelette Mixamo puis téléchargés
  // seuls (GLB sans maillage) : mêmes noms d'os, reciblés de la même façon.
  Tripo_Bow: "tripo-motion/bow.glb",
  Tripo_Box01: "tripo-motion/box_01.glb",
  Tripo_Box02: "tripo-motion/box_02.glb",
  Tripo_CastASpell: "tripo-motion/cast_a_spell.glb",
  Tripo_Cheer: "tripo-motion/cheer.glb",
  Tripo_Chop: "tripo-motion/chop.glb",
  Tripo_Defeat02: "tripo-motion/defeat_02.glb",
  Tripo_Dive: "tripo-motion/dive.glb",
  Tripo_Fall: "tripo-motion/fall.glb",
  Tripo_Fire: "tripo-motion/fire.glb",
  Tripo_Flee01: "tripo-motion/flee_01.glb",
  Tripo_Frightened: "tripo-motion/frightened.glb",
  Tripo_FrontKick01: "tripo-motion/front_kick_01.glb",
  Tripo_HitToBody01: "tripo-motion/hit_to_body_01.glb",
  Tripo_HitToHead: "tripo-motion/hit_to_head.glb",
  Tripo_HitToSide: "tripo-motion/hit_to_side.glb",
  Tripo_HitToStomach: "tripo-motion/hit_to_stomach.glb",
  Tripo_Hurt: "tripo-motion/hurt.glb",
  Tripo_Idle: "tripo-motion/idle.glb",
  Tripo_Jump: "tripo-motion/jump.glb",
  Tripo_Run: "tripo-motion/run.glb",
  Tripo_Shoot: "tripo-motion/shoot.glb",
  Tripo_Slash: "tripo-motion/slash.glb",
  Tripo_Swagger: "tripo-motion/swagger.glb",
  Tripo_VictoryCelebration: "tripo-motion/victory_celebration.glb",
  // Gestes de l'Arcaniste générés par texte dans Tripo Studio (2026-12-03), du plus court au plus long.
  Arcaniste_RevMain: "tripo-motion/arcaniste/revers-main.glb",
  Arcaniste_PointeBaton: "tripo-motion/arcaniste/pointe-baton.glb",
  Arcaniste_PaumePoussee: "tripo-motion/arcaniste/paume-poussee.glb",
  Arcaniste_Balayage: "tripo-motion/arcaniste/balayage.glb",
  Arcaniste_BatonSol: "tripo-motion/arcaniste/baton-sol.glb",
  Arcaniste_Concentration: "tripo-motion/arcaniste/concentration.glb",
  Arcaniste_GenouSol: "tripo-motion/arcaniste/genou-sol.glb",
  Arcaniste_CercleAbaisse: "tripo-motion/arcaniste/cercle-abaisse.glb",
  Arcaniste_PousseChargee: "tripo-motion/arcaniste/pousse-chargee.glb",
  Arcaniste_AppelCiel: "tripo-motion/arcaniste/appel-ciel.glb",
  // « Human Spellcasting Animations FREE » de Kevin Iglesias (version FBX, personnage masculin), téléchargé par
  // l'utilisateur le 2026-12-03 (libre de droits, usage commercial autorisé) : squelette « B-… » reciblé comme Mixamo
  // (voir KEVIN_IGLESIAS_MAP). Load : la charge, Cast : le lancement, sans suffixe : les deux enchaînés.
  KI_CastingDamage01: "kevin-iglesias/spellcasting/castingdamage01.fbx",
  KI_CastingEnter01: "kevin-iglesias/spellcasting/castingenter01.fbx",
  KI_CastingExit01: "kevin-iglesias/spellcasting/castingexit01.fbx",
  KI_CastingIdle01: "kevin-iglesias/spellcasting/castingidle01.fbx",
  KI_Idle01: "kevin-iglesias/spellcasting/idle01.fbx",
  KI_Idle02: "kevin-iglesias/spellcasting/idle02.fbx",
  KI_Idle03: "kevin-iglesias/spellcasting/idle03.fbx",
  KI_MagicAttackCall1H01_L: "kevin-iglesias/spellcasting/magicattackcall1h01-l.fbx",
  KI_MagicAttackCall1H01_L_Cast: "kevin-iglesias/spellcasting/magicattackcall1h01-l-cast.fbx",
  KI_MagicAttackCall1H01_L_Load: "kevin-iglesias/spellcasting/magicattackcall1h01-l-load.fbx",
  KI_MagicAttackDirect1H01_L: "kevin-iglesias/spellcasting/magicattackdirect1h01-l.fbx",
  KI_MagicAttackDirect1H01_L_Cast: "kevin-iglesias/spellcasting/magicattackdirect1h01-l-cast.fbx",
  KI_MagicAttackDirect1H01_L_Load: "kevin-iglesias/spellcasting/magicattackdirect1h01-l-load.fbx",
  KI_MagicAttackDirect1H01_R: "kevin-iglesias/spellcasting/magicattackdirect1h01-r.fbx",
  KI_MagicAttackDirect1H01_R_Cast: "kevin-iglesias/spellcasting/magicattackdirect1h01-r-cast.fbx",
  KI_MagicAttackDirect1H01_R_Load: "kevin-iglesias/spellcasting/magicattackdirect1h01-r-load.fbx",
  KI_MagicAttackDirect2H01: "kevin-iglesias/spellcasting/magicattackdirect2h01.fbx",
  KI_MagicAttackDirect2H01_Cast: "kevin-iglesias/spellcasting/magicattackdirect2h01-cast.fbx",
  KI_MagicAttackDirect2H01_Load: "kevin-iglesias/spellcasting/magicattackdirect2h01-load.fbx",
  KI_MagicAttackOmni01: "kevin-iglesias/spellcasting/magicattackomni01.fbx",
  KI_MagicAttackOmni01_Cast: "kevin-iglesias/spellcasting/magicattackomni01-cast.fbx",
  KI_MagicAttackOmni01_Load: "kevin-iglesias/spellcasting/magicattackomni01-load.fbx",
};

// Os de Mixamo -> os de nos personnages (même anatomie, noms différents).
const BONE_MAP = buildBoneMap();
// Et dans l'autre sens : os de nos personnages -> os Mixamo (monstres de l'éditeur d'apparence, squelette Mixamo).
export const UAL_TO_MIXAMO = new Map([...BONE_MAP].map(([mixamo, ours]) => [ours, mixamo]));
// Os des packs d'animations de Kevin Iglesias (« B-hips », « B-upperArm.L »…) -> os de nos personnages.
const KEVIN_IGLESIAS_MAP = buildKevinIglesiasMap();
// Tous les squelettes d'animations reconnus au reciblage.
const RETARGET_MAP = new Map([...BONE_MAP, ...KEVIN_IGLESIAS_MAP]);

function buildBoneMap(): Map<string, string> {
  const map = new Map<string, string>();
  const trunk: Record<string, string> = {
    Hips: "pelvis",
    Spine: "spine_01",
    Spine1: "spine_02",
    Spine2: "spine_03",
    Neck: "neck_01",
    Head: "Head",
  };
  for (const [from, to] of Object.entries(trunk)) map.set(`mixamorig:${from}`, to);
  const limbs: Record<string, string> = {
    Shoulder: "clavicle",
    Arm: "upperarm",
    ForeArm: "lowerarm",
    Hand: "hand",
    UpLeg: "thigh",
    Leg: "calf",
    Foot: "foot",
    ToeBase: "ball",
  };
  const fingers: Record<string, string> = { Thumb: "thumb", Index: "index", Middle: "middle", Ring: "ring", Pinky: "pinky" };
  for (const [side, suffix] of [
    ["Left", "l"],
    ["Right", "r"],
  ]) {
    for (const [from, to] of Object.entries(limbs)) map.set(`mixamorig:${side}${from}`, `${to}_${suffix}`);
    for (const [from, to] of Object.entries(fingers)) {
      for (const i of [1, 2, 3]) map.set(`mixamorig:${side}Hand${from}${i}`, `${to}_0${i}_${suffix}`);
    }
  }
  return map;
}

function buildKevinIglesiasMap(): Map<string, string> {
  const map = new Map<string, string>([
    ["B-hips", "pelvis"],
    ["B-spine", "spine_01"],
    ["B-chest", "spine_03"],
    ["B-neck", "neck_01"],
    ["B-head", "Head"],
  ]);
  const limbs: Record<string, string> = {
    shoulder: "clavicle",
    upperArm: "upperarm",
    forearm: "lowerarm",
    hand: "hand",
    thigh: "thigh",
    shin: "calf",
    foot: "foot",
    toe: "ball",
  };
  const fingers: Record<string, string> = { thumb: "thumb", indexFinger: "index", middleFinger: "middle", ringFinger: "ring", pinky: "pinky" };
  for (const [side, suffix] of [
    ["L", "l"],
    ["R", "r"],
  ]) {
    for (const [from, to] of Object.entries(limbs)) map.set(`B-${from}.${side}`, `${to}_${suffix}`);
    for (const [from, to] of Object.entries(fingers)) {
      for (const i of [1, 2, 3]) map.set(`B-${from}0${i}.${side}`, `${to}_0${i}_${suffix}`);
    }
  }
  return map;
}

// Recible l'animation d'un fichier Mixamo sur un personnage modèle (template : racine d'un personnage instancié, avec
// son squelette). L'animation obtenue vise les os du modèle par leur nom : elle se clone ensuite sur chaque personnage.
export function retargetMixamo(name: string, source: AssetContainer, template: TransformNode): AnimationGroup | null {
  const group = source.animationGroups[0];
  if (!group) return null;
  // Pistes sans os correspondant chez nous (bouts de doigts, yeux, nœuds « __fbx_inheritScale » ajoutés par l'import
  // FBX) : retirées avant le reciblage, qui les jetterait de toute façon avec un avertissement par piste (environ 64 par
  // animation, un millier par chargement, renvoyés un par un au terminal de Vite en développement).
  for (const track of [...group.targetedAnimations]) {
    const target = track.target as { name?: string } | null;
    if (!target?.name || !RETARGET_MAP.has(target.name)) group.removeTargetedAnimation(track.animation);
  }
  const avatar = new AnimatorAvatar(`mixamo-${name}`, template, false, false);
  const retargeted = avatar.retargetAnimationGroup(group, { mapNodeNames: RETARGET_MAP, animationGroupName: name, fixRootPosition: false });
  fixPelvis(retargeted, source, avatar);
  retargeted.stop();
  return retargeted;
}

// Babylon convertit mal le déplacement du bassin (centimètres et axe vertical y chez Mixamo, mètres et axe z chez nous) :
// on le recalcule, en ne gardant que le mouvement vertical (accroupi, redressé). L'animation se joue sur place.
function fixPelvis(retargeted: AnimationGroup, source: AssetContainer, avatar: AnimatorAvatar) {
  const hips = source.transformNodes.find((node) => RETARGET_MAP.get(node.name) === "pelvis");
  // Packs de Kevin Iglesias : des déplacements sur d'autres os que le bassin (autres proportions que les nôtres), retirés.
  if (hips?.name.startsWith("B-")) {
    for (const t of [...retargeted.targetedAnimations]) {
      if (t.animation.targetProperty === "position" && (t.target as { name?: string }).name !== "pelvis") retargeted.removeTargetedAnimation(t.animation);
    }
  }
  const isPelvis = (t: { target: unknown }) => (t.target as { name?: string } | null)?.name === "pelvis";
  const target = retargeted.targetedAnimations.find((t) => t.animation.targetProperty === "position" && (isPelvis(t) || !hips?.name.startsWith("B-")));
  const sourceTrack = source.animationGroups[0].targetedAnimations.find(
    (t) => t.animation.targetProperty === "position" && (!hips?.name.startsWith("B-") || t.target === hips),
  );
  const rest = avatar.findBoneByName("pelvis")?.getRestMatrix().getTranslation();
  if (!target || !sourceTrack || !hips || !rest) {
    if (target) retargeted.removeTargetedAnimation(target.animation);
    return;
  }
  const sourceKeys = sourceTrack.animation.getKeys();
  const scale = rest.z / hips.position.y;
  const keys = target.animation.getKeys().map((key, i) => {
    const lift = ((sourceKeys[i]?.value as Vector3 | undefined)?.y ?? hips.position.y) - hips.position.y;
    return { ...key, value: rest.add(new Vector3(0, 0, lift * scale)) };
  });
  target.animation.setKeys(keys);
}
