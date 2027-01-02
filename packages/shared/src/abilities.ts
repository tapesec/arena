import { AUTO_SHOT_RELEASE, MARKSMAN_SHOT_SPEED, MELEE_RANGE, NEAR_SIGHT_FACTOR, SNARE_SLOW, SPELL_RANGE, TOAD, autoShotFlight, type AbilityNature } from "./combat";
import { PLAYER_RADIUS } from "./constants";
import type { WallReach } from "./iceWalls";
import { forwardOf, type Position } from "./movement";
import type { SummonId } from "./classes";

// À qui s'applique la compétence :
// - enemy : la cible actuelle, qui doit être un ennemi vivant
// - ally : la cible actuelle si c'est un allié vivant, sinon soi-même
// - otherAlly : la cible actuelle, qui doit être un autre allié vivant
// - deadAlly : la cible actuelle, qui doit être un allié mort
// - self : le lanceur
// - otherAnyone: the current target, a living enemy or another living ally
// - enemiesAround : les ennemis autour du lanceur, sans cible ni ligne de vue (zone d'effet centrée sur soi)
// - deadAnyone: someone dead, of either team: the current target, else the nearest one within reach
export type AbilityTarget = "enemy" | "ally" | "otherAlly" | "deadAlly" | "deadAnyone" | "otherAnyone" | "self" | "enemiesAround";

// toad: changed into a toad (see TOAD in combat.ts).
export type CrowdControl = "mez" | "stun" | "root" | "toad";

export type AbilityEffect =
  // edgeAmount : dégâts en bordure d'une zone d'effet, qui décroissent depuis amount au centre.
  // blighted: what it deals instead to a target that rots (Blight).
  // fade: whole up to "from" meters from the caster, then less and less, down to "amount" at the end of the range.
  | { type: "damage"; amount: number; edgeAmount?: number; fade?: { from: number; amount: number }; blighted?: number }
  // Dégâts sur la durée (dot) : amount au total, en tics d'une seconde pendant duration. effect : l'état posé
  // (Brûlure par défaut, Poison de la Lame empoisonnée). Relancé, il repart de zéro.
  | { type: "dot"; amount: number; duration: number; effect?: "burning" | "poisoned" | "blighted" | "venom" }
  // --- The Dusk Blade's kit for the 3v3 format (2026-12-24): she makes her prey bleed, then drinks ---
  // One bleed of the caster on the target: amount damage over duration seconds, one tick a second. They stack up to
  // stacks times, and each new one starts the duration of all of them again. Not a melee hit: no guard stops its ticks.
  | { type: "bleed"; amount: number; duration: number; stacks: number }
  // What the ability costs its caster in life, whatever becomes of it: it never kills it (it is left 1 point).
  | { type: "lifeCost"; amount: number }
  // The caster comes out right behind the target, behind meters from it, facing its back; beside it when there is no room.
  | { type: "ambush"; behind: number }
  // Uses up all the caster's bleeds on the target: for each, amount damage at once and heal for the caster.
  | { type: "drinkBleeds"; amount: number; heal: number }
  // The caster scatters into bats for duration seconds: no enemy can touch it and it does nothing else, it runs faster
  // (BAT_SWARM_SPEED), roots and snares fall off, and each enemy within radius meters on its way bleeds once.
  | { type: "batSwarm"; duration: number; radius: number; bleed: { amount: number; duration: number; stacks: number } }
  // --- The Dawn Blade's kit for the 3v3 format (2026-12-25): she waits, then she punishes ---
  // One Glint for the caster if the target is casting, or has struck or cast within PUNISH_WINDOW seconds.
  | { type: "punish" }
  // For duration seconds, whatever an enemy standing within angle degrees in front of the caster, or as much behind it, throws at it,
  // blow or spell (one umbrella each way: only the sides stay open), is stopped whole and gives a Glint. No weapon hit meanwhile, and acting closes it.
  // The direct damage of what is stopped goes back to its author.
  | { type: "parasol"; angle: number; duration: number }
  // Spends all the caster's Glints: amount damage for each; with GLINTS_MAX of them, the target is blinded.
  | { type: "spendGlints"; amount: number; blind: number }
  // Once the caster's leap has landed, the enemies within radius meters are slowed.
  | { type: "landingSnare"; radius: number; slow: number; duration: number }
  // Her umbrella flies straight ahead, where she aims, length meters at speed m/s (less against an obstacle), then comes
  // back to her: amount damage to each enemy within radius meters of its way, once going and once coming back, and one
  // Glint for each caught in the act (as by "punish"). See umbrellas.ts.
  | { type: "boomerang"; amount: number; length: number; radius: number; speed: number }
  // An umbrella planted ahead meters before her (closer if a wall is there), in the middle of its zone, for duration seconds: the enemy projectiles that come into the zone (radius
  // meters) from outside are lost at its edge.
  | { type: "shelter"; radius: number; duration: number; ahead: number }
  // Spends all the caster's Glints: amount life back for each.
  | { type: "healGlints"; amount: number }
  // --- The Mirage's kit (Marksman of the Dawn, 2026-12-30): she places her mirrors, then shoots into them ---
  // Stands a mirror where she aims (a unit, see combat/Summons.ts) for duration seconds, count at once at most (one more
  // takes the place of the oldest). Any blow breaks it.
  | { type: "placeMirror"; reach: WallReach; duration: number; count: number }
  // Each of her mirrors within reach meters of the target, and that sees it, shoots at it too: amount damage.
  | { type: "mirrorShot"; amount: number; reach: number }
  // Trades places with one of her mirrors: the one she aims at, else the one farthest from her.
  | { type: "swapMirror" }
  // Her mirrors burst: amount damage to the enemies within radius meters of each one (it adds up), and a slow (it does not).
  | { type: "burstMirrors"; amount: number; radius: number; slow: number; duration: number }
  // --- The Nightrunner's kit (Marksman of the Dusk, 2026-12-30): he picks his prey, then shoots it point-blank ---
  // Marks one prey at a time for duration seconds; then it takes this share of the damage the caster's team dealt to it
  // meanwhile, all at once. A new prey makes the one before pay at once.
  | { type: "contract"; duration: number; share: number }
  // A cloud of smoke where the caster stands: nobody aims at an enemy through it, of either team (see smoke.ts).
  | { type: "smoke"; radius: number; duration: number }
  // --- The Builder's kit (Dawn, 2026-12-30): he builds, then he brings it all down ---
  // Raises a square stone pillar, width meters wide, where he aims, count at once at most, standing, falling or lying (one
  // more takes away one lying, else the oldest; one raised at the right moment does not count): nobody walks through it nor sees through it. It
  // stands for stands seconds, then falls the way he chose as he set it down, over length meters, delay seconds later (its
  // shadow shows where meanwhile): damage and a stun to the enemies under it. It then lies there for lies seconds: nobody
  // walks through it, everyone sees over it.
  | { type: "pillar"; reach: WallReach; width: number; count: number; stands: number; length: number; delay: number; damage: number; stun: number; lies: number }
  // Digs under his feet for as long as the cast lasts (nothing but a control or a push stops him, he does not move), then
  // comes out where he aimed, under any wall (see tunnelExit).
  | { type: "tunnel"; reach: WallReach }
  // Lays dynamite where he aims: it blows after duration seconds, or as soon as the ability is used again: amount damage within
  // radius meters, and the pillars this close fall away from it, sooner than they would have.
  | { type: "dynamite"; reach: WallReach; radius: number; amount: number; duration: number }
  // --- The Necromancer's kit (Dusk, 2026-12-30): she closes the ways out, then she lets it rot ---
  // Two skeletons rise where she aims, across her aim like an ice wall, a net width meters wide stretched between them, and walk
  // straight on at speed m/s for duration seconds: it pushes the enemies ahead of it. What catches one of its ends (decor, a
  // pillar…) only brings the skeletons closer together; it falls once less than half of it can go on.
  | { type: "net"; reach: WallReach; width: number; speed: number; duration: number }
  // The Necromancer's golem (a unit, see combat/Summons.ts), one at a time, until it dies: used again, the ability sends it after another
  // target.
  | { type: "golem" }
  // The target runs away from the caster, out of its player's hands; damage does not end it.
  | { type: "fear"; duration: number }
  // --- More for the Builder, the Necromancer and the Marksmen (2027-01-01) ---
  // Sets up a ballista where he aims (a unit, see combat/Summons.ts) for duration seconds: it shoots at his target.
  | { type: "ballista"; reach: WallReach; duration: number }
  // The blow also brings down the pillars at hand, the way it strikes; without an enemy in reach, it is for them.
  | { type: "fellPillar" }
  // He rides a minecart the way he aims, at speed m/s, until the first obstacle; no control stops it. Each enemy within radius
  // meters of its way takes damage once and is thrown aside meters to the side, its cast cut. It crashes there: damage and a stun
  // to the enemies within impact.radius meters, and to himself.
  | { type: "minecart"; speed: number; radius: number; damage: number; aside: number; impact: { radius: number; damage: number; stun: number } }
  // The ability also reaches the enemies within radius meters of each of his team's pillars standing.
  | { type: "pillarRelay"; radius: number }
  // The cast of the target is cut (not under Concentration).
  | { type: "interrupt" }
  // The greatest life of the target goes down by this share in over seconds; it comes back duration seconds after the start
  // (not the life lost with it).
  | { type: "wither"; share: number; over: number; duration: number }
  // The dead target fights for her as a specter (a unit, see combat/Summons.ts) for duration seconds.
  | { type: "specter"; duration: number }
  // Binds the target to her for duration seconds, as long as it stays within reach meters: it takes this share (given) of what
  // she would lose; of what it loses itself, she loses this share too (taken).
  | { type: "link"; duration: number; reach: number; given: number; taken: number }
  // Nobody of the other team sees nor aims at her, for duration seconds or until she acts.
  | { type: "vanish"; duration: number }
  // The caster leaps distance meters backwards.
  | { type: "backLeap"; distance: number; height: number; airTime: number }
  // The caster is free of what slows it down.
  | { type: "unsnare" }
  // From the target, it flies on to other enemies, each within reach meters of the one before: an amount for each.
  | { type: "ricochet"; amounts: readonly number[]; reach: number }
  // A tornado leaves from the caster the way it aims, and wanders around that way (wander radians at most) at speed m/s for
  // duration seconds: within radius meters, the enemies lose amount life a second, are slowed and see less far.
  | { type: "tornado"; speed: number; radius: number; duration: number; wander: number; amount: number; slow: number }
  // At gunpoint for duration seconds: its first blow or ability is cut, and costs it amount life.
  | { type: "holdUp"; duration: number; amount: number }
  // Sets a trap where he aims, count at once at most, ready after arms seconds: the first enemy within radius meters is hurt and
  // rooted. Its enemies do not see it once it is ready. It leaves the store only as it snaps (see storeReadyAt).
  | { type: "trap"; reach: WallReach; radius: number; arms: number; count: number; damage: number; root: number }
  // A raven worries the target for duration seconds (amount in all, a tick a second); the first shield it finds on it, it takes
  // to its master, and is done.
  | { type: "raven"; amount: number; duration: number }
  | { type: "heal"; amount: number }
  // Soin réparti entre les personnes touchées au prorata des points de vie qui leur manquent (le surplus est perdu).
  | { type: "splitHeal"; amount: number }
  // Soin sur la durée : amount au total, en tics d'une seconde pendant duration. Relancé par le même lanceur, il
  // repart de zéro ; ceux de lanceurs différents se cumulent.
  | { type: "hot"; amount: number; duration: number }
  | { type: "cc"; cc: CrowdControl; duration: number }
  | { type: "snare"; slow: number; duration: number }
  | { type: "cleanse" }
  | { type: "resurrect"; hpRatio: number }
  // Buff permanent, jusqu'à la mort du lanceur ou de la cible ; sans cumul.
  | { type: "buff"; buff: "buffHp" | "buffStrength" | "buffDexterity" }
  | {
      type: "status";
      status: "evasion" | "rage" | "concentration" | "arcanePower" | "sprint" | "spellReflect" | "bloodMoon";
      duration: number;
    }
  // Silence : la cible ne peut plus lancer de sort (compétences magiques) ; son incantation est interrompue (sauf
  // Concentration). Ni cassé par les dégâts, ni retiré par le Réveil, pas d'immunité ensuite.
  | { type: "silence"; duration: number }
  // Affaiblissement de la cible : soins reçus réduits (Gangrène), dégâts de mêlée reçus augmentés (Brise armure).
  | { type: "debuff"; debuff: "gangrene" | "openWound" | "armorBroken"; duration: number }
  // Vision réduite : portée des sorts de la cible réduite (voir NEAR_SIGHT_FACTOR).
  | { type: "nearSight"; duration: number }
  // Oubli : le prochain sort de la cible (fini pendant l'effet) n'a aucun effet ; recharge lancée.
  | { type: "oblivion"; duration: number }
  // Ballade rythmée : tous les alliés, quelle que soit leur distance, courent plus vite et sont immunisés aux effets
  // de mobilité (root, snare), retirés au passage ; chacun la perd dès qu'il agit (se déplacer ne compte pas).
  | { type: "ballad"; duration: number }
  // Guard (rule of 2026-12-20): for duration seconds, every melee hit on an ally (not the Guardian) within radius meters
  // of the Guardian is blocked, moving or not.
  | { type: "guardZone"; radius: number; duration: number }
  // Raises a wall of ice (length x thickness meters) across the caster's aim, its middle within reach of the caster,
  // for duration seconds: nobody walks or charges through it; leaps, throws and teleports go over it (see iceWalls.ts).
  | { type: "iceWall"; reach: WallReach; length: number; thickness: number; duration: number }
  // Splits the ground straight ahead of the caster, where it aims: a crack this long and wide (meters), for duration
  // seconds. Nobody walks or charges over it, allies included; leaps, throws and teleports do (see iceWalls.ts).
  | { type: "rift"; length: number; thickness: number; duration: number }
  // Sets an idol at the caster's feet (a unit, see combat/Summons.ts): the enemies within radius meters who see it lose
  // control and strike it with their basic attack until it breaks, duration seconds at most. It takes this many hits
  // for each enemy caught.
  | { type: "idol"; radius: number; duration: number; hits: number }
  // Summons count units of a kind next to the caster for duration seconds: they rush to the caster's target, follow it
  // and attack it (see server/src/combat/Summons.ts). Any hit kills one.
  | { type: "summon"; unit: SummonId; count: number; duration: number }
  | { type: "intercept"; duration: number }
  // Active ou coupe le chant (un seul à la fois par Barde : en lancer un coupe l'autre).
  | { type: "toggleSong" }
  // Le lanceur fonce sur la cible ; à l'arrivée, dégâts et stun, sans esquive ni blocage possibles.
  | { type: "charge"; damage: number; stun: number }
  | { type: "taunt"; duration: number }
  // Immunité aux contrôles magiques (et retrait de ceux déjà en place).
  | { type: "rallyCry"; duration: number }
  | { type: "rampart"; duration: number }
  // --- Priest catalogue for the 3v3 format (2026-12-17) ---
  // The caster's next spell with a cast time, within duration seconds, is instant.
  | { type: "quicken"; duration: number }
  // count hits of amount damage each, interval seconds apart (the first at once).
  | { type: "strikes"; count: number; amount: number; interval: number }
  // Shield on an ally: absorbs amount damage, for duration seconds at most. shield: the state it leaves (Divine Shield by
  // default, the Arcanist's Bubble).
  | { type: "absorb"; amount: number; duration: number; shield?: "divineShield" | "bubble" }
  // Leaves an image of the caster where it stands (a unit, see combat/Summons.ts) for duration seconds: used again
  // meanwhile, the ability takes the caster back to it. Any hit destroys it.
  | { type: "mirror"; duration: number }
  // The zone bursts delay seconds after the cast, where the target stood (it can be walked out of): damage, and the
  // enemies caught are thrown height meters up for airTime seconds.
  | { type: "eruption"; delay: number; damage: number; height: number; airTime: number }
  // The target misses its weapon hits.
  | { type: "blind"; duration: number }
  // The target can move but neither attack nor cast; damage does not end it.
  | { type: "pacify"; duration: number }
  // Hauls an ally to the caster in a bell-shaped arc; it lands stop meters from the caster.
  | { type: "rescue"; stop: number; height: number; airTime: number }
  // Teleports the caster distance meters the way it is moving (the way it faces when standing still).
  | { type: "blink"; distance: number }
  // A halo left on the ground where the caster stands: it heals the allies within radius meters by amount, now and
  // then every interval seconds, for duration seconds in all (so duration / interval times).
  | { type: "haloHeal"; amount: number; radius: number; duration: number; interval: number }
  // --- Guardian catalogue for the 3v3 format (2026-12-16) ---
  // Throws the target straight away from the caster, in a bell-shaped arc: distance meters back, height meters up at
  // the top, in airTime seconds (see knockbackArc). Against a wall or a pillar, a short stun.
  | { type: "knockback"; distance: number; height: number; airTime: number; wallStun: number }
  // A grappling hook flies flight seconds to the target, then drags it to the caster in tugs jerks over duration
  // seconds; the target ends stop meters from the caster (see pullProgress).
  | { type: "pull"; flight: number; stop: number; tugs: number; duration: number }
  // The caster jumps to the targeted ally in a bell-shaped arc (height meters up at the top, airTime seconds) and lands
  // landing meters short of it, facing it (see leapArc).
  | { type: "leap"; landing: number; height: number; airTime: number }
  // Once landed, for duration seconds: a cone in front of the caster (angle degrees wide, length meters long, turning
  // with the caster). Every melee hit on an ally whose body is in the cone, even partly, is blocked (see inGuardCone).
  | { type: "guardCone"; angle: number; length: number; duration: number }
  // The target's hand-held weapons are knocked distance meters behind it (away from the attacker): no weapon hit nor
  // technique until it walks within pickupRadius meters of them, or they come back by themselves after duration
  // seconds (see disarmDrop, reachesWeapons).
  | { type: "disarm"; duration: number; distance: number; pickupRadius: number };

export interface AbilityDef {
  id: string;
  name: string;
  // Texte de l'infobulle de la barre d'action.
  description: string;
  // Temps d'incantation en secondes ; 0 = instantané.
  castTime: number;
  // Nature of the ability: magic (spells: silence, Oblivion, Rally Cry…) or physical. Abilities cost nothing: only
  // their cooldown and the global cooldown pace them.
  nature: AbilityNature;
  range: number;
  // Distance minimale à la cible (Charge).
  minRange?: number;
  // Temps de recharge en secondes ; 0 = aucun.
  cooldown: number;
  target: AbilityTarget;
  // Compétence ultime (une par classe, longue recharge), signalée sur l'écran de choix.
  ultimate?: boolean;
  // Technique de mêlée : elle part à l'appui (dès le contact si la cible est loin), en plus des coups d'arme ; le
  // global cooldown espace les techniques. Peut être esquivée, bloquée, et profite du buff de force
  // et des critiques.
  melee?: boolean;
  // Position exigée par rapport à la cible.
  position?: "back" | "side";
  // Combo : technique qui ne part que si la technique précédente du lanceur, sur la même cible, était celle-ci et a
  // porté (ni esquive ni blocage) il y a moins de COMBO_WINDOW secondes. Pas de case à elle : elle s'enchaîne sur le
  // bouton de la première technique de la chaîne (voir chainStep).
  after?: string;
  // Attaque de mêlée instantanée qui n'est pas une technique (Coup de pied) : elle part aussitôt, peut être esquivée,
  // bloquée ou absorbée comme un coup d'arme.
  meleeStrike?: boolean;
  // Type des dégâts magiques (feu, givre) : pour l'affichage seulement, il n'y a pas encore de résistances.
  school?: "fire" | "frost";
  // Zone d'effet : autour de la cible pour une compétence visant un ennemi, autour du lanceur sinon. Une compétence
  // qui ressuscite touche les alliés morts de la zone.
  radius?: number;
  // The zone is only a cone that wide (degrees), in front of the caster, as long as its radius; it needs the sight.
  cone?: number;
  // Reactive technique: only usable within REACTIVE_WINDOW seconds of a block by the caster (its own shield, or its
  // guard cone).
  reactive?: "block";
  // Its cooldown only starts when what it brought is over (the Golem dead, the Dynamite blown): used again until then, it
  // commands it, at once, without the global cooldown.
  lasting?: boolean;
  // Seconds between the use of the ability and its effects (a thrown weapon leaves at the end of the gesture): the
  // cost and the cooldown are taken at once. Kept equal to the length of its gesture (see visualTuning.test.ts).
  release?: number;
  // The spell flies to its target (at the pace of a basic bolt, unless it has its own) and does what it does when it arrives: there is time to
  // answer it. Lost if the caster died, the target is out of sight or cannot be touched by then. release: seconds
  // between the use of the ability and its departure; speed: its own (m/s). volley: that many, one
  // after the other (every, s); each does what the ability does.
  bolt?: { release: number; speed?: number; volley?: { count: number; every: number } };
  // The right moment (gdd-3v3.md, "Le bon moment"): when it really stops its target's cast, or its Charge, the ability
  // gives more. cooldown: its cooldown is multiplied by this (0 for whatever stops a Charge: the designer, 2027-01-01); quicken: the caster's next spell with a cast is instant for that
  // long (s); steady: the crash of his minecart will not stun him. (Thrust, Bat Swarm and Pillar have rules of their own.)
  timely?: { against: "cast" | "charge"; cooldown?: number; quicken?: number; steady?: boolean };
  // Aimed by the player (the Ice Wall, the Rift, the Thrown Parasol): a point on the ground chosen before casting (held thumb on mobile, a click on
  // desktop), sent with the ability; without one, straight ahead at its usual distance.
  aimed?: boolean;
  // Only on a target bleeding from the caster (Bite).
  needsBleed?: boolean;
  // Uses in store: each comes back in "cooldown" seconds, one after the other (the Mirage's mirrors). None: just one.
  charges?: number;
  // Its cooldown when used on the caster's own prey (the Nightrunner's Contract).
  preyCooldown?: number;
  // Only with a mirror standing at least (the Mirage).
  needsMirror?: boolean;
  // The weapon itself is thrown: out of its owner's hands until it is back.
  throwsWeapon?: boolean;
  // Only with a Glint at least (Sunstroke, Daybreak).
  needsGlint?: boolean;
  // Needs the weapon in hand: refused while disarmed (melee techniques are too).
  weapon?: boolean;
  // Draft: defined so the editor lists it and its icon, texts, animations and effects can be worked on, but its rules
  // are not written on the server yet: the server refuses it (see CombatSystem.useAbility).
  draft?: boolean;
  effects: AbilityEffect[];
}

const INFINITE = Number.POSITIVE_INFINITY;

// One length for each kind of control (s), whoever casts it (decided on 2026-12-27): with controls that halve when
// repeated (see CONTROL_STEPS), a short one first would waste the longer one that follows.
export const STUN_DURATION = 3;
export const ROOT_DURATION = 8;

// One bleed of the Dusk Blade: the same from her Lacerate and from her swarm.
const BLEED = { amount: 150, duration: 6, stacks: 3 };

const list: AbilityDef[] = [
  // --- Gardien ---
  {
    id: "guard",
    name: "Garde",
    description: "Pendant 4 s, le Gardien bloque tous les coups au corps à corps portés aux alliés à 8 m de lui, même en mouvement.",
    castTime: 0,
    nature: "physical",
    range: 0,
    // Values of 2026-12-20 (was: a lasting guard on one ally, 75 % of blocks, both standing still; the zone went from
    // 4 to 8 m the same day), provisional.
    cooldown: 15,
    target: "self",
    effects: [{ type: "guardZone", radius: 8, duration: 4 }],
  },
  {
    id: "intercept",
    name: "Interception",
    description: "Encaisse à la place d'un allié le prochain coup qui le vise (10 s, à 4 m au plus).",
    castTime: 0,
    nature: "physical",
    range: 20,
    cooldown: 10,
    target: "otherAlly",
    effects: [{ type: "intercept", duration: 10 }],
  },
  {
    id: "shieldBash",
    name: "Coup de bouclier",
    description: "Stun 3 s. Si le coup interrompt une incantation, la recharge est divisée par deux. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 10,
    target: "enemy",
    melee: true,
    timely: { against: "cast", cooldown: 0.5 },
    effects: [{ type: "cc", cc: "stun", duration: STUN_DURATION }],
  },
  {
    id: "charge",
    name: "Charge",
    description:
      "Piétine un instant, puis fonce sur un ennemi entre 10 et 30 m. À l'arrivée : 100 dégâts et stun 3 s, impossibles à esquiver ou bloquer.",
    castTime: 0,
    nature: "physical",
    range: SPELL_RANGE,
    minRange: 10,
    cooldown: 15,
    target: "enemy",
    effects: [{ type: "charge", damage: 100, stun: STUN_DURATION }],
  },
  {
    id: "powerStrike",
    name: "Coup puissant",
    description: "65 dégâts, en plus du coup d'arme, quelle que soit la position. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 2,
    target: "enemy",
    melee: true,
    effects: [{ type: "damage", amount: 65 }],
  },
  {
    id: "taunt",
    name: "Provocation",
    description:
      "Pendant 6 s, la cible inflige 50 % de dégâts en moins à tout autre que le Gardien. Sur le coup, elle s'arrête net, son incantation est interrompue, son attaque s'arrête et elle se tourne vers le Gardien.",
    castTime: 0,
    nature: "physical",
    range: SPELL_RANGE,
    cooldown: 20,
    target: "enemy",
    effects: [{ type: "taunt", duration: 6 }],
  },
  {
    id: "rallyCry",
    name: "Cri de ralliement",
    description: "Le Gardien et les alliés à 20 m sont immunisés aux contrôles magiques pendant 6 s ; ceux déjà en place sont retirés.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 60,
    target: "self",
    radius: 20,
    effects: [{ type: "rallyCry", duration: 6 }],
  },
  {
    id: "cripplingStrike",
    name: "Frappe handicapante",
    description: "100 dégâts, en plus du coup d'arme, et snare pendant 8 s. Dans le dos de la cible. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 5,
    target: "enemy",
    melee: true,
    position: "back",
    effects: [
      { type: "damage", amount: 100 },
      { type: "snare", slow: SNARE_SLOW, duration: 8 },
    ],
  },
  {
    id: "rampart",
    ultimate: true,
    name: "Rempart",
    description:
      "Pendant 10 s, le Gardien et les alliés à 30 m de lui ne subissent aucune attaque de mêlée. Le Gardien ne peut plus rien faire ; l'effet s'arrête s'il meurt ou s'il est mez ou stun.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 180,
    target: "self",
    effects: [{ type: "rampart", duration: 10 }],
  },
  // Guardian catalogue for the 3v3 format (2026-12-16, see gdd-3v3.md): to unlock, not on its bar yet; every value
  // is provisional.
  {
    id: "batteringRam",
    name: "Coup de bélier",
    description:
      "50 dégâts, projette la cible en l'air 13 m en arrière et interrompt son incantation. Contre un mur, un pilier ou un Mur de glace : stun 3 s.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 15,
    target: "enemy",
    meleeStrike: true,
    // Swung with the hammer like a golf club since 2026-12-30 (with the shield, at once, before): the target flies as
    // the blow lands.
    weapon: true,
    release: 0.4,
    effects: [
      { type: "damage", amount: 50 },
      // 13 m since 2026-12-29 (8 m did not throw far enough), a longer flight to keep it readable.
      { type: "knockback", distance: 13, height: 3.5, airTime: 1, wallStun: STUN_DURATION },
    ],
  },
  // The Guardian's own wall (2026-12-29): as the first Ice Wall did, it runs straight ahead from its feet.
  {
    id: "rift",
    name: "Faille",
    description:
      "Son arme fend le sol droit devant, là où l'on vise : une fissure de 12 m pendant 8 s. Personne ne la traverse en marchant ni en chargeant, alliés compris ; on la franchit en sautant, projeté ou téléporté. Elle ne coupe pas la vue. Qui se trouve dessus est poussé sur le côté. Si elle arrête une Charge ou un wagonnet déjà lancé, elle est aussitôt relançable.",
    castTime: 0,
    timely: { against: "charge", cooldown: 0 },
    nature: "physical",
    range: 0,
    cooldown: 15,
    target: "self",
    weapon: true,
    aimed: true,
    release: 0.4,
    effects: [{ type: "rift", length: 12, thickness: 1, duration: 8 }],
  },
  {
    id: "idol",
    name: "Idole scandaleuse",
    description:
      "Plante une idole devant soi pendant 4 s. Les ennemis à 6 m qui la voient à cet instant perdent le contrôle et la frappent de leur attaque de base. Elle se brise après 2 coups par ennemi pris, ce qui les libère. Leur incantation est coupée.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 15,
    target: "self",
    effects: [{ type: "idol", radius: 6, duration: 4, hits: 2 }],
  },
  {
    id: "chainPull",
    name: "Chaîne",
    description: "Lance un grappin sur un ennemi entre 6 et 20 m et le ramène par à-coups jusqu'au Gardien.",
    castTime: 0,
    nature: "physical",
    range: 20,
    minRange: 6,
    cooldown: 30,
    target: "enemy",
    effects: [{ type: "pull", flight: 0.3, stop: 2, tugs: 3, duration: 0.9 }],
  },
  {
    id: "protectiveLeap",
    name: "Bond protecteur",
    description:
      "Saute vers un allié et atterrit à côté de lui. Pendant 5 s, le Gardien bloque tous les coups au corps à corps portés aux alliés qui se tiennent dans le cône devant lui.",
    castTime: 0,
    nature: "physical",
    range: 20,
    cooldown: 15,
    target: "otherAlly",
    effects: [
      { type: "leap", landing: 1.5, height: 2.5, airTime: 0.7 },
      { type: "guardCone", angle: 90, length: 5, duration: 5 },
    ],
  },
  {
    id: "spellReflect",
    name: "Renvoi de sort",
    description: "Pendant 5 s, tout sort qui vise le Gardien repart sur son lanceur, dégâts et effets négatifs compris.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 30,
    target: "self",
    effects: [{ type: "status", status: "spellReflect", duration: 5 }],
  },
  {
    id: "riposte",
    name: "Riposte",
    description:
      "Après un blocage au bouclier : 120 dégâts et désarme la cible. Ses armes volent 3 m derrière elle : ni coup d'arme ni technique tant qu'elle n'a pas marché dessus, ou pendant 4 s. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 10,
    target: "enemy",
    melee: true,
    reactive: "block",
    effects: [
      { type: "damage", amount: 120 },
      { type: "disarm", duration: 4, distance: 3, pickupRadius: 1 },
    ],
  },
  {
    id: "weaponThrow",
    name: "Lancer d'arme",
    description: "Lance son arme sur un ennemi à 20 m au plus, sans incantation : 200 dégâts et snare 4 s.",
    castTime: 0,
    nature: "physical",
    range: 20,
    cooldown: 12,
    target: "enemy",
    release: 1.33,
    weapon: true,
    effects: [
      { type: "damage", amount: 200 },
      { type: "snare", slow: SNARE_SLOW, duration: 4 },
    ],
  },
  // --- Arcaniste ---
  {
    id: "firebolt",
    // "Fireball" since 2026-12-20 (the 3v3 bar of the Arcanist; redrawn in the style of the spells).
    name: "Boule de feu",
    description: "Projectile de feu : 250 dégâts à l'arrivée.",
    castTime: 1.5,
    bolt: { release: 0 },
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 0,
    target: "enemy",
    school: "fire",
    effects: [{ type: "damage", amount: 250 }],
  },
  {
    id: "blast",
    name: "Déflagration",
    description: "Explosion autour de soi, sans cible : 450 dégâts au centre, jusqu'à 100 au bord, sur les ennemis à 7 m.",
    castTime: 2,
    nature: "magic",
    range: 0,
    cooldown: 5,
    target: "enemiesAround",
    radius: 7,
    school: "fire",
    effects: [{ type: "damage", amount: 450, edgeAmount: 100 }],
  },
  {
    id: "concentration",
    name: "Concentration",
    description: "Le prochain sort ne peut pas être interrompu, et les coups ne font pas reculer son incantation.",
    castTime: 0,
    nature: "magic",
    range: 0,
    // 30 s (au lieu de 90, décidé le 2026-11-19) : un lanceur pris pour cible peut s'en servir à chaque combat.
    cooldown: 30,
    target: "self",
    effects: [{ type: "status", status: "concentration", duration: INFINITE }],
  },
  {
    id: "frostbolt",
    name: "Trait de givre",
    description: "Projectile de givre : 150 dégâts à l'arrivée, et ralentit la cible de 40 % pendant 4 s.",
    castTime: 1,
    bolt: { release: 0 },
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 3,
    target: "enemy",
    school: "frost",
    effects: [
      { type: "damage", amount: 150 },
      { type: "snare", slow: SNARE_SLOW, duration: 4 },
    ],
  },
  {
    id: "nearSight",
    name: "Near sight",
    description: `Pendant 15 s, la portée des sorts de la cible est réduite de ${Math.round((1 - NEAR_SIGHT_FACTOR) * 100)} %.`,
    castTime: 1.5,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 12,
    target: "enemy",
    effects: [{ type: "nearSight", duration: 15 }],
  },
  {
    id: "burn",
    name: "Brûlure",
    description: "La cible brûle : 400 dégâts en 10 s (40 par seconde). Libère du mez et du root, mais n'interrompt pas l'incantation.",
    castTime: 2,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 8,
    target: "enemy",
    school: "fire",
    effects: [{ type: "dot", amount: 400, duration: 10 }],
  },
  {
    id: "frostNova",
    name: "Nova de givre",
    description: "Instantanée : enracine 8 s les ennemis à 7 m autour de soi ; ils repartent lentement, puis à pleine vitesse. Les dégâts les libèrent. Si elle arrête une Charge, elle est aussitôt relançable.",
    timely: { against: "charge", cooldown: 0 },
    // Instant since 2026-12-20 (was 1.5 s of cast).
    castTime: 0,
    // The roots take hold when the hands strike (the end of the gesture, see animationTuning.json).
    release: 0.39,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "enemiesAround",
    // 7 m since 2026-12-20 (was 15 m, then 10 m).
    radius: 7,
    school: "frost",
    effects: [{ type: "cc", cc: "root", duration: ROOT_DURATION }],
  },
  {
    id: "arcanePower",
    ultimate: true,
    name: "Puissance arcanique",
    description: "Pendant 15 s, tous les sorts de dégâts de l'Arcaniste sont critiques (× 1,5).",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 180,
    target: "self",
    effects: [{ type: "status", status: "arcanePower", duration: 15 }],
  },
  // Sorts à débloquer (pas encore dans la barre, voir ClassDef.unlockable).
  {
    id: "freeze",
    name: "Gel",
    description: "Enracine la cible 10 s : elle repart lentement, puis à pleine vitesse. Les dégâts la libèrent.",
    castTime: 1.5,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 12,
    target: "enemy",
    school: "frost",
    effects: [{ type: "cc", cc: "root", duration: 10 }],
  },
  // --- Arcanist catalogue for the 3v3 format (2026-12-20) ---
  // Ice Wall: the staff strikes the ground and a wall of ice rises where the Arcanist aims, across its aim (it ran
  // straight ahead from its feet until 2026-12-28). reach.min: it never rises on the Arcanist itself. release: the moment
  // the staff hits the ground in its gesture.
  {
    id: "iceWall",
    name: "Mur de glace",
    description:
      "Instantané : le bâton frappe le sol et un mur de glace de 10 m se dresse en travers, là où l’on vise (à 10 m au plus), pendant 10 s. Personne ne le traverse en marchant ni en chargeant ; on le franchit en sautant, projeté (sauf d’un Coup de bélier), téléporté ou dispersé en chauves-souris. S'il arrête une Charge ou un wagonnet déjà lancé, il est aussitôt relançable.",
    timely: { against: "charge", cooldown: 0 },
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "self",
    school: "frost",
    release: 0.36,
    aimed: true,
    effects: [{ type: "iceWall", reach: { min: 1.5, max: 10, usual: 4 }, length: 10, thickness: 0.8, duration: 10 }],
  },
  // Fire Elementals: three little flying balls of fire rush to the target, follow it and throw fireballs at it from up
  // close (see the fireElemental unit and elementalBolt). Any hit kills one.
  {
    id: "fireElementals",
    name: "Élémentaires de feu",
    description:
      "Invoque trois élémentaires de feu pour 10 s : ils foncent sur la cible, la suivent et lui lancent des boules de feu à 5 m au plus (30 dégâts chacune). Ils disparaissent si elle meurt. N'importe quel coup en tue un.",
    castTime: 1.5,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 15,
    target: "enemy",
    school: "fire",
    effects: [{ type: "summon", unit: "fireElemental", count: 3, duration: 10 }],
  },
  // Bubble (2026-12-30; it used to stop the next melee hit only, after a 2 s cast).
  {
    id: "bubble",
    name: "Bulle",
    description: "Instantanée, sur soi : absorbe 350 points de dégâts, coups et sorts, pendant 5 s au plus. Un coup absorbé en entier ne fait pas reculer l'incantation.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "self",
    effects: [{ type: "absorb", amount: 350, duration: 5, shield: "bubble" }],
  },
  {
    id: "mirrorImage",
    name: "Reflet",
    description:
      "Laisse une image de soi sur place pendant 5 s. Un second appui y ramène aussitôt, sauf enraciné, neutralisé ou réduit au silence, et coupe l'incantation en cours. N'importe quel coup ennemi détruit l'image.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "self",
    effects: [{ type: "mirror", duration: 5 }],
  },
  {
    id: "toad",
    name: "Métamorphose",
    description: `Change un ennemi en bête grognonne pendant 6 s (crapaud pour Cirra, boule d'ombre pour Vesper) : il erre sans pouvoir agir et regagne ${Math.round(TOAD.regen * 100)} % de sa vie par seconde. Le moindre dégât le libère. Répété sur la même cible, il dure moins longtemps.`,
    castTime: 1.5,
    nature: "magic",
    range: 25,
    cooldown: 15,
    target: "enemy",
    effects: [{ type: "cc", cc: "toad", duration: 6 }],
  },
  // --- Prêtre ---
  {
    id: "heal",
    name: "Soin",
    description: "Rend 300 points de vie à un allié (à soi, sans allié ciblé).",
    castTime: 2,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 2,
    target: "ally",
    effects: [{ type: "heal", amount: 300 }],
  },
  {
    id: "instantHeal",
    name: "Soin instantané",
    description: "Rend aussitôt 200 points de vie à un allié.",
    castTime: 0,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 180,
    target: "ally",
    effects: [{ type: "heal", amount: 200 }],
  },
  {
    id: "groupHeal",
    name: "Soin de groupe",
    description:
      "Rend 900 points de vie répartis entre les alliés à 30 m (Prêtre compris), selon les points de vie qui manquent à chacun. Le surplus est perdu.",
    castTime: 3,
    nature: "magic",
    range: 0,
    cooldown: 10,
    target: "self",
    radius: 30,
    effects: [{ type: "splitHeal", amount: 900 }],
  },
  {
    id: "buffHp",
    name: "Buff de vie",
    description: "+200 points de vie maximum, jusqu'à la mort du Prêtre ou de la cible.",
    castTime: 2,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 0,
    target: "ally",
    effects: [{ type: "buff", buff: "buffHp" }],
  },
  {
    id: "buffStrength",
    name: "Buff de puissance",
    description: "+15 % de dégâts (mêlée et sorts) et de soins, jusqu'à la mort du Prêtre ou de la cible.",
    castTime: 2,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 0,
    target: "ally",
    effects: [{ type: "buff", buff: "buffStrength" }],
  },
  {
    id: "resurrect",
    name: "Résurrection",
    description: "Relève un allié mort à 50 % de vie, sans aucun buff.",
    castTime: 4,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 10,
    target: "deadAlly",
    effects: [{ type: "resurrect", hpRatio: 0.5 }],
  },
  {
    id: "renew",
    name: "Renouveau",
    description:
      "Instantané : rend 400 points de vie en 6 s à un allié. Relancé, il repart de zéro ; ceux de plusieurs Prêtres se cumulent.",
    castTime: 0,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 8,
    target: "ally",
    effects: [{ type: "hot", amount: 400, duration: 6 }],
  },
  {
    id: "divineIntervention",
    ultimate: true,
    name: "Intervention divine",
    description: "Relève tous les alliés morts à 30 m à 50 % de vie, sans aucun buff.",
    castTime: 5,
    nature: "magic",
    range: 0,
    cooldown: 180,
    target: "self",
    radius: 30,
    effects: [{ type: "resurrect", hpRatio: 0.5 }],
  },
  // Priest catalogue for the 3v3 format (2026-12-17, see gdd-3v3.md): damage, control and movement. To unlock,
  // not on its bar yet; every value is provisional.
  {
    id: "smite",
    name: "Châtiment",
    description: "Trois éclairs frappent la cible : 120 dégâts chacun. Le prochain sort lancé dans les 5 s est instantané.",
    castTime: 2,
    nature: "magic",
    range: 25,
    cooldown: 6,
    target: "enemy",
    effects: [
      { type: "strikes", count: 3, amount: 120, interval: 0.3 },
      { type: "quicken", duration: 5 },
    ],
  },
  {
    id: "divineShield",
    name: "Bouclier divin",
    description: "Pose sur un allié un bouclier qui absorbe 350 points de dégâts, pendant 6 s au plus.",
    castTime: 0,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 15,
    target: "ally",
    effects: [{ type: "absorb", amount: 350, duration: 6 }],
  },
  {
    id: "lightPillar",
    name: "Colonne de lumière",
    description:
      "Marque le sol sous un ennemi : 1,2 s plus tard, une colonne de lumière y éclate sur 4 m. 250 dégâts, et les ennemis touchés sont projetés en l'air.",
    castTime: 1,
    nature: "magic",
    range: 25,
    cooldown: 15,
    target: "enemy",
    radius: 4,
    effects: [{ type: "eruption", delay: 1.2, damage: 250, height: 2.5, airTime: 0.8 }],
  },
  {
    id: "holyShockwave",
    name: "Onde de choc sacrée",
    description: "Repousse de 12 m tous les ennemis à 5 m autour du Prêtre et interrompt leurs incantations. Si l'un d'eux incantait, le prochain sort à incantation lancé dans les 5 s est instantané.",
    timely: { against: "cast", quicken: 5 },
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "enemiesAround",
    radius: 5,
    // 12 m since 2026-12-20 (6 m did not throw far enough), a longer and higher flight to keep its pace.
    effects: [{ type: "knockback", distance: 12, height: 2.5, airTime: 0.8, wallStun: 0 }],
  },
  {
    id: "faithCall",
    name: "Appel de la foi",
    description: "Instantané : attire un allié jusqu'au Prêtre, en cloche : il atterrit à 2 m de lui.",
    castTime: 0,
    nature: "magic",
    range: 20,
    cooldown: 15,
    target: "otherAlly",
    effects: [{ type: "rescue", stop: 2, height: 2.5, airTime: 0.7 }],
  },
  {
    id: "lightStep",
    name: "Pas de lumière",
    description: "Téléporte le Prêtre 8 m dans la direction de son déplacement. Un halo reste 3 s au départ : 50 points de vie par seconde aux alliés à 5 m.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "self",
    effects: [
      { type: "haloHeal", amount: 50, radius: 5, duration: 3, interval: 1 },
      { type: "blink", distance: 8 },
    ],
  },

  // --- Barde ---
  {
    id: "mez",
    name: "Mez ciblé",
    description: "Endort la cible 10 s. Les dégâts la réveillent.",
    castTime: 2,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 8,
    target: "enemy",
    effects: [{ type: "cc", cc: "mez", duration: 10 }],
  },
  {
    id: "awaken",
    name: "Réveil",
    description: "Retire le mez d'un allié (pas le stun).",
    castTime: 1,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 4,
    target: "otherAlly",
    effects: [{ type: "cleanse" }],
  },
  {
    id: "aoeMez",
    name: "Mez de zone",
    description: "Endort 10 s la cible et les ennemis à 10 m d'elle. Les dégâts les réveillent.",
    castTime: 2,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 15,
    target: "enemy",
    radius: 10,
    effects: [{ type: "cc", cc: "mez", duration: 10 }],
  },
  {
    id: "silence",
    name: "Oubli",
    description: "Pendant 10 s, le prochain sort de la cible n'a aucun effet (recharge lancée).",
    castTime: 1,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 10,
    target: "enemy",
    effects: [{ type: "oblivion", duration: 10 }],
  },
  {
    id: "speedSong",
    name: "Chant de vitesse",
    description: "Active ou coupe le chant : +100 % de vitesse de course aux alliés à 30 m. Un seul chant à la fois.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 0,
    target: "self",
    effects: [{ type: "toggleSong" }],
  },
  {
    id: "secondWind",
    name: "Chant de second souffle",
    description: "Active ou coupe le chant : les recharges des alliés à 30 m avancent 30 % plus vite. Un seul chant à la fois.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 0,
    target: "self",
    effects: [{ type: "toggleSong" }],
  },
  {
    id: "buffDexterity",
    name: "Buff dextérité",
    description: "Coups de mêlée et incantations 15 % plus rapides, jusqu'à la mort du Barde ou de la cible.",
    castTime: 2,
    nature: "magic",
    range: SPELL_RANGE,
    cooldown: 0,
    target: "ally",
    effects: [{ type: "buff", buff: "buffDexterity" }],
  },
  {
    id: "ballad",
    ultimate: true,
    name: "Ballade rythmée",
    description:
      "Pendant 10 s, tous les alliés courent 100 % plus vite et sont immunisés aux root et snares (ceux en place sont retirés). Chacun la perd dès qu'il agit.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 180,
    target: "self",
    effects: [{ type: "ballad", duration: 10 }],
  },
  // --- Lame ---
  {
    id: "backstab",
    name: "Attaque dans le dos",
    description: "270 dégâts, en plus du coup d'arme. Dans le dos de la cible. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 4,
    target: "enemy",
    melee: true,
    position: "back",
    effects: [{ type: "damage", amount: 270 }],
  },
  {
    id: "flankStrike",
    name: "Attaque de flanc",
    description: "190 dégâts, en plus du coup d'arme, et ralentit de 40 % pendant 8 s. Sur le flanc de la cible. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 4,
    target: "enemy",
    melee: true,
    position: "side",
    effects: [
      { type: "damage", amount: 190 },
      { type: "snare", slow: SNARE_SLOW, duration: 8 },
    ],
  },
  {
    id: "evasion",
    name: "Évasion",
    description: "75 % de chances d'esquiver les attaques de mêlée pendant 8 s.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 60,
    target: "self",
    effects: [{ type: "status", status: "evasion", duration: 8 }],
  },
  {
    id: "kick",
    name: "Coup de pied",
    description:
      "50 dégâts et silence 10 s : la cible ne peut plus lancer de sort, et son incantation est interrompue. Attaque de mêlée instantanée (peut être esquivée ou bloquée).",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 60,
    target: "enemy",
    meleeStrike: true,
    // Le silence d'abord : c'est lui qui interrompt l'incantation (avant les dégâts).
    effects: [
      { type: "silence", duration: 10 },
      { type: "damage", amount: 50 },
    ],
  },
  {
    id: "sprint",
    name: "Sprint",
    description: "Vitesse de course doublée pendant 10 s (ne se cumule pas avec le Chant de vitesse).",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 60,
    target: "self",
    effects: [{ type: "status", status: "sprint", duration: 10 }],
  },
  {
    id: "poisonBlade",
    name: "Lame empoisonnée",
    description:
      "Combo, dans les 3 s après une Attaque dans le dos qui a porté (même case) : 300 dégâts de poison en 10 s. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 6,
    target: "enemy",
    melee: true,
    after: "backstab",
    effects: [{ type: "dot", amount: 300, duration: 10, effect: "poisoned" }],
  },
  {
    id: "gangrene",
    name: "Gangrène",
    description:
      "Combo, dans les 3 s après une Lame empoisonnée qui a porté (même case) : 350 dégâts, et la cible reçoit 50 % de soins en moins pendant 10 s. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 3,
    target: "enemy",
    melee: true,
    after: "poisonBlade",
    effects: [
      { type: "damage", amount: 350 },
      { type: "debuff", debuff: "gangrene", duration: 10 },
    ],
  },
  {
    id: "armorBreak",
    name: "Brise armure",
    description:
      "Combo, dans les 3 s après une Attaque de flanc qui a porté (même case) : 250 dégâts, et la cible subit 25 % de dégâts de mêlée en plus pendant 10 s. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 3,
    target: "enemy",
    melee: true,
    after: "flankStrike",
    effects: [
      { type: "damage", amount: 250 },
      { type: "debuff", debuff: "armorBroken", duration: 10 },
    ],
  },
  // The Dusk Blade's bar in the 3v3 format (2026-12-24). Numbers measured between bots: her
  // team wins 51 % of the rounds in the Guardian's place (scripts/balance-skirmish-teams.mts).
  {
    id: "lacerate",
    name: "Entaille",
    description:
      "70 dégâts, et la cible saigne : 150 dégâts en 6 s. Le saignement se cumule 3 fois, et chaque Entaille le relance. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 2,
    target: "enemy",
    melee: true,
    effects: [{ type: "damage", amount: 70 }, { type: "bleed", ...BLEED }],
  },
  {
    id: "bite",
    name: "Morsure",
    description:
      "Boit tous vos saignements sur la cible : pour chacun, 120 dégâts d'un coup et 120 points de vie rendus. Seulement sur une cible qui saigne. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 6,
    target: "enemy",
    melee: true,
    needsBleed: true,
    effects: [{ type: "drinkBleeds", amount: 120, heal: 120 }],
  },
  {
    id: "batSwarm",
    name: "Nuée de chauves-souris",
    description:
      "Pendant 1,5 s, vous vous dispersez en chauves-souris : intouchable, plus rapide, libérée des ralentissements et des immobilisations. Vous passez au-dessus des murs de glace. Chaque ennemi traversé saigne, et chaque ennemi dont vous évitez ainsi le projectile, le sort ou la Charge.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 10,
    target: "self",
    effects: [{ type: "batSwarm", duration: 1.5, radius: 2, bleed: BLEED }],
  },
  {
    id: "bloodMoon",
    ultimate: true,
    name: "Lune de sang",
    description: "Pendant 4 s, tous vos dégâts vous soignent de la moitié de leur montant, saignements compris, et vous courez 20 % plus vite.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 15,
    target: "self",
    effects: [{ type: "status", status: "bloodMoon", duration: 4 }],
  },
  // The four more of her catalogue (2026-12-30, gdd-3v3.md).
  {
    id: "stalk",
    name: "Traque",
    description: "Vous surgissez aussitôt dans le dos d'un ennemi qui saigne de vos coups, à 15 m au plus. Ses saignements restent. Impossible immobilisée.",
    castTime: 0,
    nature: "physical",
    range: 15,
    cooldown: 12,
    target: "enemy",
    needsBleed: true,
    effects: [{ type: "ambush", behind: 1.5 }],
  },
  {
    id: "bloodPact",
    name: "Pacte de sang",
    description: "Vous perdez 100 points de vie (sans jamais en mourir) et ouvrez un saignement sur un ennemi, à 15 m au plus : 150 dégâts en 6 s.",
    castTime: 0,
    nature: "physical",
    range: 15,
    cooldown: 8,
    target: "enemy",
    effects: [{ type: "lifeCost", amount: 100 }, { type: "bleed", ...BLEED }],
  },
  {
    id: "openWound",
    name: "Plaie ouverte",
    description: "100 dégâts, et la cible reçoit 50 % de soins en moins pendant 5 s. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 12,
    target: "enemy",
    melee: true,
    effects: [
      { type: "damage", amount: 100 },
      { type: "debuff", debuff: "openWound", duration: 5 },
    ],
  },
  {
    id: "bloodCall",
    name: "Appel du sang",
    description: "Tire jusqu'à vous un ennemi qui saigne de vos coups, à 15 m au plus, et coupe son incantation. Ses saignements restent.",
    castTime: 0,
    nature: "physical",
    range: 15,
    cooldown: 15,
    target: "enemy",
    needsBleed: true,
    effects: [{ type: "pull", flight: 0.2, stop: 1.5, tugs: 1, duration: 0.4 }],
  },
  // The Dawn Blade's bar in the 3v3 format (2026-12-25).
  {
    id: "thrust",
    name: "Estoc",
    description:
      "170 dégâts, à 5 m. Si la cible incante, ou vient de frapper ou de lancer un sort, vous gagnez un Éclat (3 au plus, 12 s). Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: 5,
    cooldown: 2,
    target: "enemy",
    melee: true,
    effects: [{ type: "punish" }, { type: "damage", amount: 170 }],
  },
  {
    id: "parasol",
    name: "Ombrelle",
    description:
      "Pendant 1,5 s, vos deux ombrelles, l'une devant et l'autre dans le dos, arrêtent les coups et les sorts, et renvoient leurs dégâts à leur auteur, ou sa Métamorphose ; chacun vous donne un Éclat. Vos flancs restent découverts, et agir les referme.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 10,
    target: "self",
    weapon: true,
    effects: [{ type: "parasol", angle: 150, duration: 1.5 }],
  },
  {
    id: "sunstroke",
    ultimate: true,
    name: "Coup de soleil",
    description:
      "Dépense tous vos Éclats : 170 dégâts pour chacun. Avec 3 Éclats, la cible est aussi aveuglée 2 s : ses coups d'arme ratent. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 8,
    target: "enemy",
    melee: true,
    needsGlint: true,
    effects: [{ type: "spendGlints", amount: 170, blind: 2 }],
  },
  {
    id: "soar",
    name: "Envol",
    description:
      "Suspendue à votre ombrelle, vous bondissez jusqu'à un ennemi ou un allié, à 12 m au plus. À l'arrivée, les ennemis à moins de 4 m sont ralentis de 40 % pendant 2,5 s.",
    castTime: 0,
    nature: "physical",
    range: 12,
    cooldown: 12,
    target: "otherAnyone",
    weapon: true,
    effects: [
      { type: "leap", landing: 1.5, height: 3, airTime: 0.8 },
      { type: "landingSnare", radius: 4, slow: 0.4, duration: 2.5 },
    ],
  },
  // The four more of her catalogue (2026-12-30, gdd-3v3.md).
  {
    id: "thrownParasol",
    name: "Ombrelle lancée",
    description:
      "Votre ombrelle part tout droit sur 12 m, puis revient vers vous : 100 dégâts à chaque passage. Vous gagnez un Éclat par ennemi pris pendant qu'il incante, ou juste après avoir frappé ou lancé un sort.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 8,
    target: "self",
    weapon: true,
    aimed: true,
    release: 0.25,
    effects: [{ type: "boomerang", amount: 100, length: 12, radius: 1.2, speed: 18 }],
  },
  {
    id: "backlight",
    name: "Contre-jour",
    description: "Un éclair éblouit un ennemi, à 10 m au plus : pendant 2 s, il ne peut ni frapper ni lancer de sort, mais peut bouger. Coupe son incantation ou sa Charge.",
    castTime: 0,
    nature: "magic",
    range: 10,
    cooldown: 12,
    target: "enemy",
    effects: [{ type: "pacify", duration: 2 }],
  },
  {
    id: "plantedParasol",
    name: "Ombrelle plantée",
    description:
      "Plante une ombrelle devant vous pendant 4 s : elle arrête les projectiles ennemis qui entrent dans un cercle de 4 m autour d'elle. Un ennemi entré dans le cercle peut y tirer, et les sorts qui ne volent pas passent.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 15,
    target: "self",
    weapon: true,
    effects: [{ type: "shelter", radius: 4, duration: 4, ahead: 1.2 }],
  },
  {
    id: "daybreak",
    name: "Aurore",
    description: "Dépense tous vos Éclats : 100 points de vie rendus pour chacun.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 8,
    target: "self",
    needsGlint: true,
    effects: [{ type: "healGlints", amount: 100 }],
  },
  {
    id: "rage",
    ultimate: true,
    name: "Rage",
    description: "Tous les coups sont critiques pendant 10 s.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 180,
    target: "self",
    effects: [{ type: "status", status: "rage", duration: 10 }],
  },
  // --- The Marksman (2026-12-30, provisional values): the Mirage (Dawn), then the Nightrunner (Dusk) ---
  {
    id: "glassBead",
    name: "Bille de verre",
    description: "Une rafale de trois billes : 40 dégâts chacune, à 25 m, même en courant. Chacun de vos miroirs à 12 m au plus de la cible, et qui la voit, tire aussi : 60 dégâts de plus.",
    castTime: 0,
    // (She whirls her sling before it, see slingThrow.ts.)
    bolt: { release: 0.4, speed: MARKSMAN_SHOT_SPEED, volley: { count: 3, every: 0.1 } },
    nature: "physical",
    range: 25,
    cooldown: 2,
    target: "enemy",
    weapon: true,
    effects: [{ type: "damage", amount: 40 }, { type: "mirrorShot", amount: 60, reach: 12 }],
  },
  {
    id: "standingMirror",
    name: "Miroir",
    description: "Pose un miroir où vous visez, à 12 m au plus, pendant 14 s. Deux à la fois ; un coup suffit à le casser. Deux charges, qui reviennent en 7 s chacune.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 7,
    charges: 2,
    target: "self",
    aimed: true,
    effects: [{ type: "placeMirror", reach: { min: 1, max: 12, usual: 6 }, duration: 14, count: 2 }],
  },
  {
    id: "passage",
    name: "Passage",
    description: "Vous échangez votre place avec un de vos miroirs : celui que vous visez, ou le plus éloigné. Impossible enraciné, ou sans miroir.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 10,
    target: "self",
    aimed: true,
    needsMirror: true,
    effects: [{ type: "swapMirror" }],
  },
  {
    id: "highNoon",
    ultimate: true,
    name: "Plein midi",
    description: "Vos miroirs éclatent : 150 dégâts aux ennemis à 4 m de chacun, et ralentissement de 40 % pendant 3 s. Les dégâts de deux miroirs s'ajoutent, pas le ralentissement.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "self",
    needsMirror: true,
    effects: [{ type: "burstMirrors", amount: 150, radius: 4, slow: SNARE_SLOW, duration: 3 }],
  },
  {
    id: "buckshot",
    name: "Décharge",
    description: "200 dégâts à moins de 5 m, puis de moins en moins : 90 à 15 m. Instantanée, même en courant.",
    castTime: 0,
    nature: "physical",
    range: 15,
    cooldown: 2,
    target: "enemy",
    weapon: true,
    effects: [{ type: "damage", amount: 200, fade: { from: 5, amount: 90 } }],
  },
  {
    id: "contract",
    ultimate: true,
    name: "Contrat",
    description: "Marque une proie pendant 6 s, à 20 m au plus. À la fin, elle reçoit d'un coup 20 % des dégâts que votre équipe lui a faits. Une seule proie à la fois : en marquer une autre fait payer la première aussitôt.",
    castTime: 0,
    nature: "physical",
    range: 20,
    cooldown: 8,
    target: "enemy",
    effects: [{ type: "contract", duration: 6, share: 0.2 }],
  },
  {
    id: "grapple",
    name: "Grappin",
    description: "Vous tire jusqu'à un ennemi ou un allié, à 15 m au plus. Recharge réduite à 5 s si c'est la proie de votre Contrat.",
    castTime: 0,
    nature: "physical",
    range: 15,
    cooldown: 10,
    preyCooldown: 5,
    target: "otherAnyone",
    weapon: true,
    effects: [{ type: "leap", landing: 1.5, height: 0.8, airTime: 0.45 }],
  },
  {
    id: "smokeBomb",
    name: "Fumigène",
    description: "Un nuage de 5 m autour de vous, pendant 4 s : personne ne vise un ennemi à travers, ni vos adversaires ni votre équipe, sauf au contact. Ce qui vise un allié passe. Vous voyez toujours la proie de votre Contrat.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 15,
    target: "self",
    effects: [{ type: "smoke", radius: 5, duration: 4 }],
  },
  // More for the Mirage (2027-01-01, provisional values).
  {
    id: "vanish",
    name: "Mirage",
    description:
      "Vous devenez invisible pour vos ennemis pendant 3 s, ou jusqu'à votre prochaine action.",
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "self",
    effects: [{ type: "vanish", duration: 3 }],
  },
  {
    id: "stunBead",
    name: "Bille assommante",
    description:
      "60 dégâts et stun 3 s, à 20 m.",
    castTime: 1.5,
    nature: "physical",
    range: 20,
    cooldown: 15,
    target: "enemy",
    bolt: { release: 0.1, speed: MARKSMAN_SHOT_SPEED },
    weapon: true,
    effects: [
      { type: "damage", amount: 60 },
      { type: "cc", cc: "stun", duration: STUN_DURATION },
    ],
  },
  {
    id: "veilLeap",
    name: "Bond des voiles",
    description:
      "Bondit de 8 m en arrière et vous libère des ralentissements. Impossible enraciné.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 10,
    target: "self",
    effects: [{ type: "unsnare" }, { type: "backLeap", distance: 8, height: 1.4, airTime: 0.5 }],
  },
  {
    id: "ricochet",
    name: "Ricochet",
    description:
      "120 dégâts à 25 m, puis la bille rebondit sur deux autres ennemis, à 8 m au plus l'un de l'autre : 80 et 50 dégâts.",
    castTime: 0,
    nature: "physical",
    range: 25,
    cooldown: 2,
    target: "enemy",
    // (She whirls her sling before it, like her beads.)
    bolt: { release: 0.4, speed: MARKSMAN_SHOT_SPEED },
    weapon: true,
    effects: [{ type: "ricochet", amounts: [80, 50], reach: 8 }, { type: "damage", amount: 120 }],
  },
  {
    id: "sandTornado",
    name: "Tornade de sable",
    description:
      "Lance une tornade où vous visez : elle avance lentement, en zigzag, pendant 6 s. À 2,5 m d'elle, les ennemis perdent 40 points de vie par seconde, sont ralentis de 40 %, et la portée de leurs sorts est réduite.",
    castTime: 1,
    nature: "magic",
    range: 0,
    cooldown: 15,
    target: "self",
    aimed: true,
    effects: [{ type: "tornado", speed: 3, radius: 2.5, duration: 6, wander: 0.7, amount: 40, slow: SNARE_SLOW }],
  },
  // More for the Nightrunner.
  {
    id: "poisonBolt",
    name: "Carreau empoisonné",
    description:
      "150 dégâts en 6 s, à 20 m. La cible reçoit 50 % de soins en moins pendant ce temps.",
    castTime: 0,
    nature: "physical",
    range: 20,
    cooldown: 6,
    target: "enemy",
    bolt: { release: AUTO_SHOT_RELEASE, speed: MARKSMAN_SHOT_SPEED },
    weapon: true,
    effects: [{ type: "dot", amount: 150, duration: 6, effect: "venom" }],
  },
  {
    id: "handsUp",
    name: "Haut les mains !",
    description:
      "Tient un ennemi en joue pendant 3 s, à 20 m : son attaque de base attend, et la première compétence qu'il tente est coupée et lui coûte 200 dégâts.",
    castTime: 0,
    nature: "physical",
    range: 20,
    cooldown: 12,
    target: "enemy",
    weapon: true,
    effects: [{ type: "holdUp", duration: 3, amount: 200 }],
  },
  {
    id: "gunButt",
    name: "Coup de crosse",
    description:
      "60 dégâts au contact, repousse la cible de 10 m et coupe son incantation.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 10,
    target: "enemy",
    meleeStrike: true,
    weapon: true,
    effects: [
      { type: "damage", amount: 60 },
      { type: "knockback", distance: 10, height: 2, airTime: 0.7, wallStun: 0 },
    ],
  },
  {
    id: "wolfTrap",
    name: "Piège à loup",
    description:
      "Pose un piège où vous visez, à 7,5 m au plus, invisible pour vos ennemis. Le premier qui marche dessus prend 60 dégâts et reste enraciné 8 s, ou jusqu'au prochain coup reçu. Deux en réserve, à poser sans attendre ; chacun revient 15 s après s'être refermé.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 15,
    charges: 2,
    target: "self",
    aimed: true,
    effects: [{ type: "trap", reach: { min: 0, max: 7.5, usual: 3.75 }, radius: 1.2, arms: 0.8, count: 2, damage: 60, root: ROOT_DURATION }],
  },
  {
    id: "thievingRaven",
    name: "Corbeau voleur",
    description:
      "Un corbeau harcèle la cible pendant 6 s : 25 dégâts par seconde, à 20 m. Dès qu'elle porte un bouclier ou une bulle, il le lui vole et vous le rapporte.",
    castTime: 0,
    nature: "physical",
    range: 20,
    cooldown: 15,
    target: "enemy",
    bolt: { release: 0.2, speed: 20 },
    effects: [{ type: "raven", amount: 150, duration: 6 }],
  },
  // --- The Builder (Dawn, 2026-12-30, provisional values) ---
  {
    id: "pillar",
    name: "Pilier",
    description:
      "Dresse un pilier de 2 m de large où vous visez, à 15 m au plus, puis choisissez de quel côté il tombera. Il arrête le passage et la vue pendant 2 s, puis s'abat sur 6 m : 1 s d'ombre au sol, 100 dégâts et stun 3 s. Il reste couché 5 s. Deux à la fois. S'il cache sa cible à un ennemi qui incante, ou arrête une Charge, ce pilier ne compte pas : vous pouvez en avoir trois.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 1,
    target: "self",
    aimed: true,
    effects: [{ type: "pillar", reach: { min: 2, max: 15, usual: 4 }, width: 2, count: 2, stands: 2, length: 6, delay: 1, damage: 100, stun: STUN_DURATION, lies: 5 }],
  },
  {
    id: "tunnel",
    name: "Tunnel",
    description:
      "Creuse sous vos pieds pendant 1 s, puis ressort où vous visez, à 15 m au plus, même derrière un mur. Les coups ne vous ralentissent pas ; un contrôle vous arrête. Impossible enraciné.",
    castTime: 1,
    nature: "physical",
    range: 0,
    cooldown: 12,
    target: "self",
    aimed: true,
    effects: [{ type: "tunnel", reach: { min: 3, max: 15, usual: 10 } }],
  },
  {
    id: "thrownPickaxe",
    name: "Pioche lancée",
    description: "120 dégâts et ralentissement de 40 % pendant 3 s, à 15 m. Vous ne frappez plus tant que la pioche n'est pas revenue.",
    castTime: 0,
    bolt: { release: AUTO_SHOT_RELEASE },
    nature: "physical",
    range: 15,
    cooldown: 8,
    target: "enemy",
    weapon: true,
    throwsWeapon: true,
    effects: [
      { type: "damage", amount: 120 },
      { type: "snare", slow: SNARE_SLOW, duration: 3 },
    ],
  },
  {
    id: "dynamite",
    ultimate: true,
    name: "Dynamite",
    description:
      "Pose une dynamite où vous visez, à 8 m au plus. Sa mèche brûle 5 s, puis elle explose : 250 dégâts à 4 m, et les piliers proches tombent à l'opposé. Rappuyer la fait exploser tout de suite. La recharge part à l'explosion.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 12,
    lasting: true,
    target: "self",
    aimed: true,
    effects: [{ type: "dynamite", reach: { min: 0, max: 8, usual: 4 }, radius: 4, amount: 250, duration: 5 }],
  },
  // More for the Builder (2027-01-01, provisional values).
  {
    id: "ballista",
    name: "Baliste",
    description:
      "Monte une baliste où vous visez, à 8 m au plus, pour 12 s. Elle tire sur votre cible, ou sur l'ennemi le plus proche : 60 dégâts toutes les 2 s, à 20 m. Elle a 300 points de vie.",
    castTime: 1,
    nature: "physical",
    range: 0,
    cooldown: 15,
    target: "self",
    aimed: true,
    effects: [{ type: "ballista", reach: { min: 1, max: 8, usual: 3 }, duration: 12 }],
  },
  {
    id: "heavyBlow",
    name: "Coup puissant",
    description:
      "150 dégâts. Abat aussi un pilier au contact, du côté où vous frappez, même sans ennemi à portée. Technique de mêlée : part aussitôt.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 2,
    target: "enemy",
    melee: true,
    effects: [{ type: "fellPillar" }, { type: "damage", amount: 150 }],
  },
  {
    id: "minecart",
    name: "Wagonnet",
    description:
      "Vous foncez en wagonnet où vous visez, jusqu'au premier obstacle ; aucun contrôle ne vous arrête. Au passage : 100 dégâts, ennemis projetés sur le côté et incantations coupées. À l'impact : 150 dégâts et stun 3 s à 3 m, pour vous aussi. Si vous avez coupé une incantation en chemin, l'impact ne vous étourdit pas.",
    castTime: 0.5,
    timely: { against: "cast", steady: true },
    nature: "physical",
    range: 0,
    cooldown: 15,
    target: "self",
    aimed: true,
    effects: [{ type: "minecart", speed: 12, radius: 1.5, damage: 100, aside: 4, impact: { radius: 3, damage: 150, stun: STUN_DURATION } }],
  },
  {
    id: "cigarPuff",
    name: "Bouffée de cigare",
    description:
      "Souffle la fumée de votre cigare devant vous, sur 6 m : les ennemis ratent leurs coups d'arme pendant 2 s, et la portée de leurs sorts est réduite pendant 3 s.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 12,
    target: "enemiesAround",
    radius: 6,
    cone: 80,
    effects: [
      { type: "blind", duration: 2 },
      { type: "nearSight", duration: 3 },
    ],
  },
  {
    id: "tremor",
    name: "Secousse",
    description:
      "Frappe le sol : 80 dégâts à 5 m, incantations coupées et ralentissement de 40 % pendant 2 s. Chacun de vos piliers debout la relaie à 4 m autour de lui.",
    castTime: 0,
    nature: "physical",
    range: 0,
    cooldown: 12,
    target: "enemiesAround",
    radius: 5,
    weapon: true,
    effects: [
      { type: "interrupt" },
      { type: "damage", amount: 80 },
      { type: "snare", slow: SNARE_SLOW, duration: 2 },
      { type: "pillarRelay", radius: 4 },
    ],
  },
  // --- The Necromancer (Dusk, 2026-12-30, provisional values) ---
  {
    id: "net",
    name: "Filet",
    description:
      "Deux squelettes se dressent là où l'on vise (à 10 m au plus), un filet de 8 m tendu entre eux, puis marchent tout droit pendant 4 s : il pousse les ennemis devant lui. Il se resserre pour passer un obstacle, et tombe si plus de la moitié est arrêtée. On ne peut pas frapper les squelettes ; on contourne le filet, ou on passe par-dessus. S'il arrête une Charge ou un wagonnet déjà lancé, il est aussitôt relançable.",
    timely: { against: "charge", cooldown: 0 },
    castTime: 0,
    nature: "magic",
    range: 0,
    cooldown: 12,
    target: "self",
    aimed: true,
    effects: [{ type: "net", reach: { min: 1.5, max: 10, usual: 4 }, width: 8, speed: 5, duration: 4 }],
  },
  {
    id: "golem",
    ultimate: true,
    name: "Golem",
    description:
      "Relève un golem de 450 points de vie qui fonce sur la cible, barre la route aux ennemis et frappe : 30 dégâts et ralentissement bref. Un seul à la fois, jusqu'à sa mort. Rappuyer l'envoie sur une autre cible. La recharge part à sa mort.",
    castTime: 0,
    nature: "magic",
    range: 25,
    cooldown: 15,
    lasting: true,
    target: "enemy",
    effects: [{ type: "golem" }],
  },
  {
    id: "blight",
    name: "Flétrissure",
    description: "320 dégâts en 8 s, à 25 m. Relancée sur la même cible, elle repart de zéro.",
    castTime: 1,
    nature: "magic",
    range: 25,
    cooldown: 2,
    target: "enemy",
    effects: [{ type: "dot", amount: 320, duration: 8, effect: "blighted" }],
  },
  {
    id: "dread",
    name: "Effroi",
    description: "La cible fuit pendant 3 s sans pouvoir agir ; les dégâts ne l'arrêtent pas. Si l'Effroi coupe une incantation, sa recharge tombe à 10 s.",
    castTime: 1.5,
    nature: "magic",
    range: 20,
    cooldown: 15,
    target: "enemy",
    timely: { against: "cast", cooldown: 10 / 15 },
    effects: [{ type: "fear", duration: 3 }],
  },
  // More for the Necromancer (2027-01-01, provisional values).
  {
    id: "baleBolt",
    name: "Trait maléfique",
    description:
      "160 dégâts à 25 m, 220 si la cible est sous Flétrissure.",
    castTime: 1.5,
    nature: "magic",
    range: 25,
    cooldown: 0,
    target: "enemy",
    bolt: { release: 0.1 },
    effects: [{ type: "damage", amount: 160, blighted: 220 }],
  },
  {
    id: "consumption",
    name: "Dépérissement",
    description:
      "La cible perd peu à peu 25 % de ses points de vie maximum en 10 s. Ils lui reviennent au bout de 15 s, mais pas la vie perdue.",
    castTime: 1.5,
    nature: "magic",
    range: 25,
    cooldown: 15,
    target: "enemy",
    effects: [{ type: "wither", share: 0.25, over: 10, duration: 15 }],
  },
  {
    id: "raiseDead",
    name: "Relève",
    description:
      "Un joueur mort, allié ou ennemi, revient se battre pour vous en spectre pendant 8 s : 300 points de vie, 50 dégâts toutes les 2 s. À 20 m au plus.",
    castTime: 1.5,
    nature: "magic",
    range: 20,
    cooldown: 15,
    target: "deadAnyone",
    effects: [{ type: "specter", duration: 8 }],
  },
  {
    id: "baleLink",
    name: "Lien maléfique",
    description:
      "Vous lie à un ennemi pendant 5 s : il prend la moitié des dégâts que vous recevez, mais vous perdez 25 % de ceux qu'il reçoit. Le lien casse au-delà de 15 m.",
    castTime: 0,
    nature: "magic",
    range: 15,
    cooldown: 15,
    target: "enemy",
    effects: [{ type: "link", duration: 5, reach: 15, given: 0.5, taken: 0.25 }],
  },
  // What the Builder's ballista shoots.
  {
    id: "ballistaBolt",
    name: "Trait de baliste",
    description:
      "Le tir de la baliste : 60 dégâts, à 20 m.",
    castTime: 0,
    nature: "physical",
    range: 20,
    cooldown: 2,
    target: "enemy",
    bolt: { release: 0.2, speed: 40 },
    effects: [{ type: "damage", amount: 60 }],
  },
  // What a specter strikes with: not a blow, nothing guards against it.
  {
    id: "specterTouch",
    name: "Étreinte du spectre",
    description:
      "L'attaque du spectre : 50 dégâts, au contact.",
    castTime: 0,
    nature: "magic",
    range: MELEE_RANGE,
    cooldown: 2,
    target: "enemy",
    effects: [{ type: "damage", amount: 50 }],
  },
  // What the golem strikes with: a blow, that a guard or an umbrella stops with its slow.
  {
    id: "golemBlow",
    name: "Coup du golem",
    description: "L'attaque du golem : 30 dégâts et ralentissement de 40 % pendant 1,5 s, au contact.",
    castTime: 0,
    nature: "physical",
    range: MELEE_RANGE,
    cooldown: 2,
    target: "enemy",
    meleeStrike: true,
    effects: [
      { type: "damage", amount: 30 },
      { type: "snare", slow: SNARE_SLOW, duration: 1.5 },
    ],
  },
  {
    id: "elementalBolt",
    name: "Boule de feu d'élémentaire",
    description: "L'attaque d'un élémentaire de feu : une petite boule de feu, à 5 m au plus.",
    castTime: 0,
    bolt: { release: AUTO_SHOT_RELEASE },
    nature: "magic",
    range: 5,
    cooldown: 1,
    target: "enemy",
    school: "fire",
    effects: [{ type: "damage", amount: 30 }],
  },
];

export const ABILITIES: Record<string, AbilityDef> = Object.fromEntries(list.map((a) => [a.id, a]));

export function getAbility(id: string): AbilityDef | undefined {
  return Object.prototype.hasOwnProperty.call(ABILITIES, id) ? ABILITIES[id] : undefined;
}

// Première technique d'un enchaînement (elle-même si ce n'est pas un combo) : celle qui a une case sur la barre.
export function chainRoot(abilityId: string): string {
  let id = abilityId;
  for (let ability = getAbility(id); ability?.after; ability = getAbility(id)) id = ability.after;
  return id;
}

// Chaînes sur un bouton (décidé le 2026-12-05) : appuyer sur la case d'une technique lance l'étape suivante de son
// enchaînement quand la précédente vient de porter (combo : technique du lanceur sur cette cible), sinon la technique
// elle-même. classAbilities : compétences de la classe (une suite absente, à débloquer plus tard, n'est pas proposée).
export function chainStep(classAbilities: readonly string[], pressedId: string, combo: string): string {
  if (!combo) return pressedId;
  const next = classAbilities.find((id) => getAbility(id)?.after === combo && chainRoot(id) === pressedId);
  return next ?? pressedId;
}

// Étapes d'un enchaînement, dans l'ordre, à partir de sa première technique (pour l'infobulle).
export function chainSteps(classAbilities: readonly string[], rootId: string): string[] {
  const steps = [rootId];
  for (;;) {
    const next = classAbilities.find((id) => getAbility(id)?.after === steps[steps.length - 1]);
    if (!next) return steps;
    steps.push(next);
  }
}

// Sort magique (nature magique, hors technique de mêlée) : ses contrôles sont « magiques » et le Cri de
// ralliement en protège. Les techniques et compétences physiques ne le sont pas.
export function isMagic(ability: AbilityDef): boolean {
  return !ability.melee && ability.nature === "magic";
}

// Portée d'une compétence pour un lanceur sous Near sight ou non : celle des sorts est réduite (NEAR_SIGHT_FACTOR).
// Seule définition de la règle, pour le serveur, les bots et le ciblage automatique du client.
export function spellRange(ability: AbilityDef, nearSighted: boolean): number {
  return nearSighted && isMagic(ability) ? ability.range * NEAR_SIGHT_FACTOR : ability.range;
}

export function drinkBleedsOf(ability: AbilityDef | undefined): Extract<AbilityEffect, { type: "drinkBleeds" }> | undefined {
  return ability?.effects.find((e): e is Extract<AbilityEffect, { type: "drinkBleeds" }> => e.type === "drinkBleeds");
}

// Halo left on the ground by an ability (Step of Light), if it has one.
export function haloOf(ability: AbilityDef | undefined): Extract<AbilityEffect, { type: "haloHeal" }> | undefined {
  return ability?.effects.find((effect): effect is Extract<AbilityEffect, { type: "haloHeal" }> => effect.type === "haloHeal");
}

// Radius of the zone an ability draws on the ground: its area, or the halo it leaves; 0 without either.
export function zoneRadius(ability: AbilityDef | undefined): number {
  return ability?.radius ?? haloOf(ability)?.radius ?? 0;
}

// Several strikes one after the other (Smite): each one that lands shows its own impact on the client.
export function strikesOf(ability: AbilityDef | undefined): Extract<AbilityEffect, { type: "strikes" }> | undefined {
  return ability?.effects.find((effect): effect is Extract<AbilityEffect, { type: "strikes" }> => effect.type === "strikes");
}

// The strikes the Dawn Blade's umbrellas send back out of the damage they stopped (Smite): they hit their author one
// after the other, the first one an interval after the parry. Null: not made of strikes.
export function strikesBack(ability: AbilityDef | undefined, amount: number): { count: number; interval: number } | null {
  const strikes = strikesOf(ability);
  return strikes ? { count: Math.max(1, Math.round(amount / strikes.amount)), interval: strikes.interval } : null;
}

// Knockback of an ability, if it has one.
export function knockbackOf(ability: AbilityDef | undefined): Extract<AbilityEffect, { type: "knockback" }> | undefined {
  return ability?.effects.find((effect): effect is Extract<AbilityEffect, { type: "knockback" }> => effect.type === "knockback");
}

// Where a knocked back target is, elapsed seconds after the hit: meters travelled away from the caster (at a steady
// pace) and height above the ground (a parabola that peaks at mid-flight). Landed after airTime.
export function knockbackArc(
  knockback: { distance: number; height: number; airTime: number },
  elapsed: number,
): { travelled: number; height: number } {
  const progress = knockback.airTime > 0 ? Math.min(1, Math.max(0, elapsed / knockback.airTime)) : 1;
  return { travelled: knockback.distance * progress, height: 4 * knockback.height * progress * (1 - progress) };
}

type Disarm = Extract<AbilityEffect, { type: "disarm" }>;

// Disarm of an ability, if it has one.
export function disarmOf(ability: AbilityDef | undefined): Disarm | undefined {
  return ability?.effects.find((effect): effect is Disarm => effect.type === "disarm");
}

// Where the weapons of a disarmed target land: distance meters behind it, straight away from the attacker (behind
// its back when both stand on the same spot).
export function disarmDrop(attacker: Position, target: Position & { facing: number }, disarm: { distance: number }): Position {
  const dx = target.x - attacker.x;
  const dz = target.z - attacker.z;
  const gap = Math.hypot(dx, dz);
  const back = forwardOf(target.facing);
  const away = gap > 1e-6 ? { x: dx / gap, z: dz / gap } : { x: -back.x, z: -back.z };
  return { x: target.x + away.x * disarm.distance, z: target.z + away.z * disarm.distance };
}

// Whether a disarmed character has walked onto its weapons and takes them back.
export function reachesWeapons(character: Position, drop: Position, disarm: { pickupRadius: number }): boolean {
  return Math.hypot(character.x - drop.x, character.z - drop.z) <= disarm.pickupRadius;
}

type Pull = Extract<AbilityEffect, { type: "pull" }>;

// Pull of an ability, if it has one.
export function pullOf(ability: AbilityDef | undefined): Pull | undefined {
  return ability?.effects.find((effect): effect is Pull => effect.type === "pull");
}

// Share of the way a pulled target has covered (0 where the hook caught it, 1 arrived), elapsed seconds after the
// hook caught it: one jerk per tug, a fast haul then a short halt before the next.
export function pullProgress(pull: { tugs: number; duration: number }, elapsed: number): number {
  if (pull.duration <= 0 || elapsed >= pull.duration) return 1;
  if (elapsed <= 0) return 0;
  const tugs = Math.max(1, Math.round(pull.tugs));
  const position = (elapsed / pull.duration) * tugs;
  const tug = Math.floor(position);
  // The haul takes the first half of the jerk, slowing down; the rest is the halt.
  const haul = Math.min(1, (position - tug) / 0.5);
  return (tug + 1 - (1 - haul) * (1 - haul)) / tugs;
}

type Leap = Extract<AbilityEffect, { type: "leap" }>;
type GuardCone = Extract<AbilityEffect, { type: "guardCone" }>;
type GuardZone = Extract<AbilityEffect, { type: "guardZone" }>;

type IceWall = Extract<AbilityEffect, { type: "iceWall" }>;

// Ice wall of an ability, if it has one.
export function iceWallOf(ability: AbilityDef | undefined): IceWall | undefined {
  return ability?.effects.find((effect): effect is IceWall => effect.type === "iceWall");
}

type Rift = Extract<AbilityEffect, { type: "rift" }>;
type Idol = Extract<AbilityEffect, { type: "idol" }>;

export function riftOf(ability: AbilityDef | undefined): Rift | undefined {
  return ability?.effects.find((effect): effect is Rift => effect.type === "rift");
}

export function idolOf(ability: AbilityDef | undefined): Idol | undefined {
  return ability?.effects.find((effect): effect is Idol => effect.type === "idol");
}

// Guard zone of an ability, if it has one.
export function guardZoneOf(ability: AbilityDef | undefined): GuardZone | undefined {
  return ability?.effects.find((effect): effect is GuardZone => effect.type === "guardZone");
}

// Which of the two umbrellas is between their bearer and an enemy seen at this angle from straight ahead (0 to PI): one
// is held in front, one at the back, each over angle degrees. Null: in between, on a side.
export function umbrellaFacing(away: number, angle: number): "front" | "back" | null {
  const half = (angle * Math.PI) / 360;
  return away <= half ? "front" : Math.PI - away <= half ? "back" : null;
}

// Umbrellas opened by an ability, if it opens them.
export function parasolOf(ability: AbilityDef | undefined): Extract<AbilityEffect, { type: "parasol" }> | undefined {
  return ability?.effects.find((effect) => effect.type === "parasol");
}

// What a Sunstroke deals for each Glint spent, and its blinding.
export function spendGlintsOf(ability: AbilityDef | undefined): Extract<AbilityEffect, { type: "spendGlints" }> | undefined {
  return ability?.effects.find((effect) => effect.type === "spendGlints");
}

// What Daybreak gives back for each.
export function healGlintsOf(ability: AbilityDef | undefined): Extract<AbilityEffect, { type: "healGlints" }> | undefined {
  return ability?.effects.find((effect) => effect.type === "healGlints");
}

// Leap of an ability, if it has one.
export function leapOf(ability: AbilityDef | undefined): Leap | undefined {
  return ability?.effects.find((effect): effect is Leap => effect.type === "leap");
}

// Guard cone of an ability, if it has one.
export function guardConeOf(ability: AbilityDef | undefined): GuardCone | undefined {
  return ability?.effects.find((effect): effect is GuardCone => effect.type === "guardCone");
}

// Where a leaping caster is, elapsed seconds after taking off towards an ally gap meters away: meters travelled
// (it lands landing meters short of the ally; no step back when already closer) and height above the ground.
export function leapArc(leap: { landing: number; height: number; airTime: number }, gap: number, elapsed: number): { travelled: number; height: number } {
  const progress = leap.airTime > 0 ? Math.min(1, Math.max(0, elapsed / leap.airTime)) : 1;
  return { travelled: Math.max(0, gap - leap.landing) * progress, height: 4 * leap.height * progress * (1 - progress) };
}

// Whether a body (a disc of bodyRadius meters around its position) is in the guard cone of a guardian, wholly or
// partly: the cone starts at the guardian and opens in front of it.
export function inGuardCone(
  guardian: Position & { facing: number },
  cone: { angle: number; length: number },
  body: Position,
  bodyRadius = PLAYER_RADIUS,
): boolean {
  const forward = forwardOf(guardian.facing);
  const dx = body.x - guardian.x;
  const dz = body.z - guardian.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= bodyRadius) return true;
  if (distance > cone.length + bodyRadius) return false;
  const half = (cone.angle * Math.PI) / 360;
  // Angle between the guardian's front and the body's center (0 straight ahead, π behind).
  const off = Math.abs(Math.atan2(dx * forward.z - dz * forward.x, dx * forward.x + dz * forward.z));
  if (off <= half) return true;
  // Center outside the cone: the body still counts when it overlaps the nearest edge.
  const along = Math.min(cone.length, Math.max(0, distance * Math.cos(off - half)));
  return distance * distance + along * along - 2 * distance * along * Math.cos(off - half) <= bodyRadius * bodyRadius;
}

// A reactive technique (AbilityDef.reactive) can be used this long after the block that opens it (seconds).
export const REACTIVE_WINDOW = 5;

// Movements the server imposes on a character: thrown back, hauled in by a chain, leaping.
// "escort": walked somewhere by the server, on the ground (3v3: out of its pen before the gates come down).
// "cart": riding the Builder's minecart.
export type ForcedMoveKind = "knockback" | "pull" | "leap" | "toss" | "rescue" | "escort" | "cart" | "slip";

// Seconds between the use of a spell that flies (AbilityDef.bolt) and its arrival, thrown from this distance (m).
export function boltTime(bolt: { release: number; speed?: number }, distance: number): number {
  return bolt.release + autoShotFlight(distance, bolt.speed);
}

// Seconds that what the Dawn Blade's umbrellas throw back flies to whoever sent it, from this distance (m). Null: not a
// bolt, its damage comes back at once (strike by strike for a Smite, see strikesBack).
// shooter: its author's basic attack is a bolt.
export function flightBack(abilityId: string, shooter: boolean, distance: number): number | null {
  const flies = abilityId === "auto" ? shooter : !!getAbility(abilityId)?.bolt;
  return flies ? autoShotFlight(distance) : null;
}

// The ability leaves an image to come back to (Mirror Image).
export function leavesImage(ability: AbilityDef | undefined): boolean {
  return !!ability?.effects.some((effect) => effect.type === "mirror");
}

// The caster moves with it, and cannot while rooted.
export function needsFreeFeet(ability: AbilityDef): boolean {
  return ability.effects.some((effect) => effect.type === "charge" || effect.type === "blink" || effect.type === "ambush" || effect.type === "swapMirror" || effect.type === "tunnel" || effect.type === "backLeap" || effect.type === "minecart");
}

// Makes its target bleed from the Dusk Blade, or asks that it does (AbilityDef.needsBleed): a bar with the second and
// none of the first has an ability that never goes off.
export function opensBleeds(ability: AbilityDef | undefined): boolean {
  return !!ability?.effects.some((effect) => effect.type === "bleed" || effect.type === "batSwarm");
}

// The same for the Glints of the Dawn Blade (AbilityDef.needsGlint).
export function givesGlints(ability: AbilityDef | undefined): boolean {
  return !!ability?.effects.some((effect) => effect.type === "punish" || effect.type === "parasol" || effect.type === "boomerang");
}

type Boomerang = Extract<AbilityEffect, { type: "boomerang" }>;
type Shelter = Extract<AbilityEffect, { type: "shelter" }>;

export function boomerangOf(ability: AbilityDef | undefined): Boomerang | undefined {
  return ability?.effects.find((effect): effect is Boomerang => effect.type === "boomerang");
}

export function shelterOf(ability: AbilityDef | undefined): Shelter | undefined {
  return ability?.effects.find((effect): effect is Shelter => effect.type === "shelter");
}

type PlaceMirror = Extract<AbilityEffect, { type: "placeMirror" }>;

export function placeMirrorOf(ability: AbilityDef | undefined): PlaceMirror | undefined {
  return ability?.effects.find((effect): effect is PlaceMirror => effect.type === "placeMirror");
}

type Pillar = Extract<AbilityEffect, { type: "pillar" }>;
type Tunnel = Extract<AbilityEffect, { type: "tunnel" }>;
type Dynamite = Extract<AbilityEffect, { type: "dynamite" }>;
type Net = Extract<AbilityEffect, { type: "net" }>;

export function pillarOf(ability: AbilityDef | undefined): Pillar | undefined {
  return ability?.effects.find((effect): effect is Pillar => effect.type === "pillar");
}

export function tunnelOf(ability: AbilityDef | undefined): Tunnel | undefined {
  return ability?.effects.find((effect): effect is Tunnel => effect.type === "tunnel");
}

// This cast is a digging: he neither moves nor is slowed down by blows meanwhile.
export const digs = (castAbility: string): boolean => !!castAbility && !!tunnelOf(getAbility(castAbility));

export function dynamiteOf(ability: AbilityDef | undefined): Dynamite | undefined {
  return ability?.effects.find((effect): effect is Dynamite => effect.type === "dynamite");
}

export function netOf(ability: AbilityDef | undefined): Net | undefined {
  return ability?.effects.find((effect): effect is Net => effect.type === "net");
}

type Ballista = Extract<AbilityEffect, { type: "ballista" }>;
type Trap = Extract<AbilityEffect, { type: "trap" }>;
type Minecart = Extract<AbilityEffect, { type: "minecart" }>;
type Tornado = Extract<AbilityEffect, { type: "tornado" }>;

export function ballistaOf(ability: AbilityDef | undefined): Ballista | undefined {
  return ability?.effects.find((effect): effect is Ballista => effect.type === "ballista");
}

export function trapOf(ability: AbilityDef | undefined): Trap | undefined {
  return ability?.effects.find((effect): effect is Trap => effect.type === "trap");
}

export function minecartOf(ability: AbilityDef | undefined): Minecart | undefined {
  return ability?.effects.find((effect): effect is Minecart => effect.type === "minecart");
}

export function tornadoOf(ability: AbilityDef | undefined): Tornado | undefined {
  return ability?.effects.find((effect): effect is Tornado => effect.type === "tornado");
}

// The blow brings pillars down.
export function fellsPillars(ability: AbilityDef | undefined): boolean {
  return !!ability?.effects.some((effect) => effect.type === "fellPillar");
}

// How far an aimed ability sets down what it brings, if it is aimed at a point (a wall, a mirror, a pillar, a dynamite, a net, the end of a tunnel).
export function aimReachOf(ability: AbilityDef | undefined): WallReach | undefined {
  return (iceWallOf(ability) ?? placeMirrorOf(ability) ?? pillarOf(ability) ?? dynamiteOf(ability) ?? netOf(ability) ?? tunnelOf(ability) ?? ballistaOf(ability) ?? trapOf(ability))?.reach;
}

// Uses of an ability with charges at this moment. readyAt: when one is there to use, which may be past while the others
// still come back (the last of them "charges - 1" cooldowns later).
export function chargesLeft(ability: AbilityDef, readyAt: number, now: number): number {
  const most = ability.charges ?? 1;
  const whole = readyAt + (most - 1) * ability.cooldown;
  return Math.max(0, most - Math.ceil(Math.max(0, whole - now) / ability.cooldown - 1e-9));
}

// The same for what stays out of the store while it stands (the traps: laid at once, each comes back a cooldown after it
// snapped): when one more is there to lay, `out` of them being out.
export function storeReadyAt(ability: AbilityDef, readyAt: number, out: number): number {
  return readyAt + out * ability.cooldown;
}

// Spell with a cast time: the fervour of Smite makes the next one instant.
export function quickenable(ability: AbilityDef): boolean {
  return ability.castTime > 0 && isMagic(ability);
}

// Rayon autour du Gardien protégé par le Rempart.
export const RAMPART_RADIUS = 30;

// Compétence dirigée contre un ennemi : soumise au cône de vision.
export function isOffensive(ability: AbilityDef): boolean {
  return ability.target === "enemy" || ability.target === "enemiesAround";
}

// Résurrection de zone (Intervention divine) : elle relève les alliés morts dans son rayon.
export function revivesInArea(ability: AbilityDef): boolean {
  return !!ability.radius && ability.effects.some((effect) => effect.type === "resurrect");
}

// Zone qui touche tout ce qui est dans son rayon, même derrière un obstacle : déflagration autour du lanceur,
// résurrection de zone et soin réparti (Soin de groupe).
export function ignoresLineOfSight(ability: AbilityDef): boolean {
  return (
    (ability.target === "enemiesAround" && !ability.cone) ||
    revivesInArea(ability) ||
    ability.effects.some((effect) => effect.type === "splitHeal")
  );
}
