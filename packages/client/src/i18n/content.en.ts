import { NEAR_SIGHT_FACTOR, TOAD, type ClassId, type EffectKind } from "@arena/shared";

// Noms et descriptions du contenu du jeu en anglais. En français, ils viennent directement de @arena/shared
// (la référence du GDD et du tableur) : voir content.ts.

export const CLASSES_EN: Record<ClassId, { name: string; role: string; summary: string }> = {
  gardien: { name: "Guardian", role: "Tank", summary: "Protects vulnerable allies and holds the front line." },
  arcaniste: { name: "Arcanist", role: "Magic damage", summary: "Heavy damage from range, as long as someone protects them." },
  pretre: { name: "Priest", role: "Healer", summary: "Keeps the group alive, brings the dead back and strengthens allies." },
  barde: { name: "Bard", role: "Crowd control", summary: "Neutralizes the enemy group and controls the pace of the fight." },
  lame: { name: "Blade", role: "Melee damage", summary: "Hunts down and kills fragile targets, casters first." },
  tireur: { name: "Marksman", role: "Ranged damage", summary: "Shoots without ever stopping, and chooses where the shots come from." },
  batisseur: { name: "Builder", role: "Ground control", summary: "Raises pillars to cut the way and the sight, then brings them down on the enemy." },
  necromancien: { name: "Necromancer", role: "Damage over time", summary: "Closes the ways out with the dead, then lets what is left rot." },
};

export const EFFECTS_EN: Record<EffectKind, string> = {
  mez: "Mez",
  stun: "Stun",
  root: "Root",
  toad: "Metamorphosis",
  snare: "Snare",
  immuneMez: "Mez immunity",
  immuneStun: "Stun immunity",
  immuneRoot: "Root immunity",
  immuneDisarm: "Disarm immunity",
  immuneEntranced: "Entrancement immunity",
  immunePacified: "Dazzle immunity",
  immuneFeared: "Dread immunity",
  evasion: "Evasion",
  rage: "Rage",
  concentration: "Concentration",
  guardZone: "Guard",
  intercept: "Intercept",
  guardCone: "Protective Leap",
  buffHp: "Health buff",
  buffStrength: "Strength buff",
  speed: "Speed",
  secondWind: "Second Wind",
  buffDexterity: "Dexterity buff",
  oblivion: "Oblivion",
  ballad: "Rhythmic Ballad",
  bubble: "Bubble",
  taunted: "Taunted",
  halted: "Halted",
  magicImmune: "Magic immunity",
  rampart: "Rampart",
  meleeImmune: "Protected (Rampart)",
  spellReflect: "Spell Reflect",
  disarmed: "Disarmed",
  entranced: "Entranced",
  quickened: "Fervour",
  divineShield: "Divine Shield",
  blinded: "Blinded",
  pacified: "Dazzled",
  nearSight: "Nearsighted",
  burning: "Burning",
  arcanePower: "Arcane Power",
  renew: "Renew",
  silenced: "Silence",
  bleeding: "Bleeding",
  batSwarm: "Bat Swarm",
  bloodMoon: "Blood Moon",
  glint: "Glint",
  contract: "Contract",
  parasol: "Parasol",
  sprint: "Sprint",
  poisoned: "Poison",
  gangrene: "Gangrene",
  openWound: "Open Wound",
  weaponAway: "Pickaxe thrown",
  blighted: "Blight",
  feared: "Frightened",
  withered: "Wasting",
  baleLink: "Bale Link",
  vanished: "Mirage",
  venom: "Envenomed",
  heldUp: "Hands Up!",
  raven: "Thieving Raven",
  armorBroken: "Armor Broken",
};

// Une entrée par compétence de @arena/shared (un test vérifie qu'il n'en manque aucune).
export const ABILITIES_EN: Record<string, { name: string; description: string }> = {
  // --- Gardien ---
  guard: {
    name: "Guard",
    description:
      "For 4 s, the Guardian blocks every melee hit on the allies within 8 m of it, even on the move.",
  },
  intercept: {
    name: "Intercept",
    description: "Takes the next hit aimed at an ally in their place (10 s, within 4 m).",
  },
  shieldBash: { name: "Shield Bash", description: "Stun 3 s. If the blow interrupts a cast, the cooldown is halved. Melee style: fires at once." },
  charge: {
    name: "Charge",
    description:
      "Paw the ground for a moment, then rush an enemy between 10 and 30 m away. On arrival: 100 damage and a 3 s stun, neither of which can be evaded or blocked.",
  },
  powerStrike: {
    name: "Power Strike",
    description: "65 damage on top of the weapon hit, from any position. Melee style: fires at once.",
  },
  taunt: {
    name: "Taunt",
    description:
      "For 6 s, the target deals 50% less damage to anyone but the Guardian. It stops dead on the spot: its cast is interrupted, its attack stops and it turns to face the Guardian.",
  },
  rallyCry: {
    name: "Rallying Cry",
    description: "The Guardian and allies within 20 m are immune to magic crowd control for 6 s; active ones are removed.",
  },
  cripplingStrike: {
    name: "Crippling Strike",
    description:
      "100 damage on top of the weapon hit, and a snare for 8 s. From behind the target. Melee style: fires at once.",
  },
  rampart: {
    name: "Rampart",
    description:
      "For 10 s, the Guardian and allies within 30 m take no melee attacks. The Guardian can't do anything else; the effect ends if they die or are mezzed or stunned.",
  },
  // Guardian catalogue drafted on 2026-12-16 (not playable yet).
  batteringRam: {
    name: "Battering Ram",
    description: "50 damage, throws the target into the air 13 m back and interrupts its cast. Against a wall, a pillar or an Ice Wall: stun 3 s.",
  },
  rift: {
    name: "Rift",
    description:
      "The Guardian's weapon splits the ground straight ahead, where you aim: a 12 m crack for 8 s. Nobody walks or charges over it, allies included; leaps, throws and teleports cross it. It does not block sight. Anyone standing on it is pushed aside. If it stops a Charge or a minecart already under way, it can be used again at once.",
  },
  idol: {
    name: "Outrageous Idol",
    description:
      "Plants an idol in front of you for 4 s. Enemies within 6 m who see it at that moment lose control and strike it with their basic attack. It breaks after 2 hits per enemy caught, which frees them. Their cast is interrupted.",
  },
  chainPull: { name: "Chain", description: "Throws a grappling hook at an enemy between 6 and 20 m away and hauls them to the Guardian in jerks." },
  protectiveLeap: {
    name: "Protective Leap",
    description:
      "Jumps to an ally and lands next to them. For 5 s, the Guardian blocks every melee hit on allies standing in the cone in front of them.",
  },
  spellReflect: {
    name: "Spell Reflect",
    description: "For 5 s, every spell aimed at the Guardian goes back to its caster, damage and negative effects included.",
  },
  riposte: {
    name: "Riposte",
    description:
      "After a shield block: 120 damage and disarms the target. Its weapons fly 3 m behind it: no weapon hit, no melee style until it walks onto them, or for 4 s. Melee style: fires at once.",
  },
  weaponThrow: {
    name: "Weapon Throw",
    description: "Throws his weapon at an enemy within 20 m, with no cast time: 200 damage and a 4 s snare.",
  },

  // --- Arcaniste ---
  firebolt: { name: "Fireball", description: "Fire projectile: 250 damage when it lands." },
  blast: {
    name: "Blast",
    description: "Explosion around you, no target needed: 450 damage at the center, down to 100 at the edge, to enemies within 7 m.",
  },
  concentration: { name: "Concentration", description: "Your next spell can't be interrupted." },
  frostbolt: { name: "Frost Bolt", description: "Frost projectile: 150 damage when it lands, and slows the target by 40% for 4 s." },
  nearSight: { name: "Nearsight", description: `For 15 s, the target's spell range is reduced by ${Math.round((1 - NEAR_SIGHT_FACTOR) * 100)}%.` },
  burn: {
    name: "Burn",
    description: "The target burns: 400 damage over 10 s (40 per second). Breaks mez and root, but doesn't interrupt casting.",
  },
  frostNova: {
    name: "Frost Nova",
    description: "Instant: roots enemies within 7 m of you for 8 s; they start moving again slowly, then at full speed. Damage frees them. If it stops a Charge, it can be used again at once.",
  },
  arcanePower: { name: "Arcane Power", description: "For 15 s, all of the Arcanist's damage spells are critical hits (× 1.5)." },
  freeze: { name: "Freeze", description: "Roots the target for 10 s: it starts moving again slowly, then at full speed. Damage frees it." },
  iceWall: {
    name: "Ice Wall",
    description: "Instant: raises a wall of ice 10 m long across your aim, where you point (up to 10 m away), for 10 s. Nobody walks through it; a teleport, a leap, a swarm of bats or being thrown (except by a Battering Ram) carries over it. If it stops a Charge or a minecart already under way, it can be used again at once.",
  },
  fireElementals: {
    name: "Fire Elementals",
    description: "Summons 3 fire elementals that rush the target and follow it, throwing small fireballs from up to 5 m (30 damage each). They last 10 s, and vanish if the target dies; any blow kills one.",
  },
  glassBead: { name: "Glass Bead", description: "A volley of three beads: 40 damage each, from up to 25 m, even on the run. Each of your mirrors within 12 m of the target, and that sees it, shoots too: 60 more damage." },
  standingMirror: { name: "Mirror", description: "Stands a mirror where you aim, up to 12 m away, for 14 s. Two at once; one hit is enough to break it. Two charges, each back in 7 s." },
  passage: { name: "Passage", description: "You trade places with one of your mirrors: the one you aim at, or the farthest. Not while rooted, nor without a mirror." },
  highNoon: { name: "High Noon", description: "Your mirrors burst: 150 damage to enemies within 4 m of each one, and a 40% slow for 3 s. The damage of two mirrors adds up, not the slow." },
  buckshot: { name: "Buckshot", description: "200 damage within 5 m, then less and less: 90 at 15 m. Instant, even on the run." },
  contract: { name: "Contract", description: "Marks a prey for 6 s, up to 20 m away. At the end, it takes 20% of the damage your team dealt to it, all at once. One prey at a time: marking another makes the first one pay right away." },
  grapple: { name: "Grapple", description: "Pulls you to an enemy or an ally, up to 15 m away. Cooldown down to 5 s on the prey of your Contract." },
  smokeBomb: { name: "Smoke Bomb", description: "A 5 m cloud around you for 4 s: nobody aims at an enemy through it, on either team, except at arm's length. Whatever targets an ally goes through. You always see the prey of your Contract." },
  pillar: { name: "Pillar", description: "Raises a pillar 2 m wide where you aim, up to 15 m away, then choose which way it will fall. It cuts the way and the sight for 2 s, then comes down over 6 m: 1 s of shadow on the ground, 100 damage and a 3 s stun. It lies there for 5 s. Two at once. If it hides the target of an enemy who is casting, or stops a Charge, that pillar does not count: you can have three." },
  tunnel: { name: "Tunnel", description: "Digs under your feet for 1 s, then comes out where you aim, up to 15 m away, even behind a wall. Blows do not slow you down; a control stops you. Impossible while rooted." },
  thrownPickaxe: { name: "Thrown Pickaxe", description: "120 damage and a 40% slow for 3 s, from up to 15 m. You no longer strike until the pickaxe is back." },
  dynamite: { name: "Dynamite", description: "Lays dynamite where you aim, up to 8 m away. Its fuse burns for 5 s, then it blows: 250 damage within 4 m, and the pillars nearby fall away from it. Press again to blow it at once. The cooldown starts with the blast." },
  net: { name: "Net", description: "Two skeletons rise where you aim, up to 10 m away, an 8 m net stretched between them, then walk straight on for 4 s: it pushes the enemies ahead of it. It narrows to get past an obstacle, and falls if more than half of it is stopped. The skeletons cannot be hit; walk round the net, or go over it. If it stops a Charge or a minecart already under way, it can be used again at once." },
  golem: { name: "Golem", description: "Raises a golem with 450 health that rushes at the target, stands in the way of enemies and strikes: 30 damage and a brief slow. One at a time, until it dies. Press again to send it after another target. The cooldown starts when it dies." },
  blight: { name: "Blight", description: "320 damage over 8 s, from up to 25 m. Cast again on the same target, it starts over." },
  dread: { name: "Dread", description: "The target flees for 3 s and cannot act; damage does not stop it. If Dread cuts a cast, its cooldown drops to 10 s." },
  golemBlow: { name: "Golem's Blow", description: "The golem's attack: 30 damage and a 40% slow for 1.5 s, at arm's length." },
  vanish: { name: "Mirage", description: "Your enemies cannot see you for 3 s, or until you next act." },
  stunBead: { name: "Stunning Bead", description: "60 damage and a 3 s stun, from up to 20 m." },
  veilLeap: { name: "Veil Leap", description: "Leaps 8 m backwards and frees you from slows. Impossible while rooted." },
  ricochet: { name: "Ricochet", description: "120 damage from up to 25 m, then the bead bounces to two other enemies, each within 8 m of the last: 80 and 50 damage." },
  sandTornado: { name: "Sand Tornado", description: "Sends a tornado where you aim: it moves on slowly, zigzagging, for 6 s. Within 2.5 m of it, enemies lose 40 health per second, are slowed by 40% and their spells reach less far." },
  poisonBolt: { name: "Poisoned Bolt", description: "150 damage over 6 s, from up to 20 m. Meanwhile, the target receives 50% less healing." },
  handsUp: { name: "Hands Up!", description: "Holds an enemy at gunpoint for 3 s, from up to 20 m: its basic attack waits, and the first ability it tries is cut and costs it 200 damage." },
  gunButt: { name: "Gun Butt", description: "60 damage at arm's length, knocks the target back 10 m and cuts its cast." },
  wolfTrap: { name: "Wolf Trap", description: "Lays a trap where you aim, up to 7.5 m away, that your enemies cannot see. The first one to step on it takes 60 damage and is rooted for 8 s, or until the next hit it takes. Two in store, laid without waiting; each comes back 15 s after it snaps shut." },
  thievingRaven: { name: "Thieving Raven", description: "A raven harries the target for 6 s: 25 damage per second, from up to 20 m. As soon as the target has a shield or a bubble, the raven steals it and brings it back to you." },
  ballista: { name: "Ballista", description: "Sets up a ballista where you aim, up to 8 m away, for 12 s. It shoots at your target, or at the nearest enemy: 60 damage every 2 s, from up to 20 m. It has 300 health." },
  heavyBlow: { name: "Heavy Blow", description: "150 damage. Also fells a pillar at arm's length, the way you strike, even with no enemy in reach. Melee technique: strikes at once." },
  minecart: { name: "Minecart", description: "You hurtle off in a minecart where you aim, until the first obstacle; no control stops you. On the way: 100 damage, enemies thrown aside and their casts cut. On impact: 150 damage and a 3 s stun within 3 m, for you too. If you cut a cast on the way, the impact does not stun you." },
  cigarPuff: { name: "Cigar Puff", description: "Blows your cigar's smoke ahead of you, over 6 m: enemies miss their weapon blows for 2 s, and their spells reach less far for 3 s." },
  tremor: { name: "Tremor", description: "Strikes the ground: 80 damage within 5 m, casts cut and a 40% slow for 2 s. Each of your standing pillars passes it on within 4 m." },
  baleBolt: { name: "Bale Bolt", description: "160 damage from up to 25 m, 220 if the target has Blight." },
  consumption: { name: "Wasting", description: "The target slowly loses 25% of its maximum health over 10 s. It gets that maximum back after 15 s, but not the health it lost." },
  raiseDead: { name: "Raise the Dead", description: "A dead player, ally or enemy, comes back as a specter to fight for you for 8 s: 300 health, 50 damage every 2 s. Up to 20 m away." },
  baleLink: { name: "Bale Link", description: "Binds you to an enemy for 5 s: it takes half of the damage you receive, but you lose 25% of what it receives. The link breaks past 15 m." },
  ballistaBolt: { name: "Ballista Bolt", description: "The ballista's shot: 60 damage, from up to 20 m." },
  specterTouch: { name: "Specter's Embrace", description: "The specter's attack: 50 damage, at arm's length." },
  elementalBolt: { name: "Elemental Fireball", description: "Small fireball of a fire elemental: 30 damage." },
  bubble: {
    name: "Bubble",
    description: "Instant, on yourself: absorbs 350 damage, from blows and spells, for 5 s at most. A hit it absorbs whole doesn't set your cast back.",
  },
  mirrorImage: {
    name: "Mirror Image",
    description: "Leaves an image of yourself where you stand for 5 s. Press again to go back to it at once, unless rooted, disabled or silenced; it cuts your cast in progress. Any enemy hit destroys the image.",
  },
  toad: {
    name: "Metamorphosis",
    description: `Turns an enemy into a grumpy critter for 6 s (a toad for Cirra, a ball of shadow for Vesper): it wanders about, unable to act, and regains ${Math.round(TOAD.regen * 100)}% of its health per second. Any damage frees it. Used again on the same target, it lasts less.`,
  },

  // --- Prêtre ---
  heal: { name: "Heal", description: "Restores 300 health to an ally (to yourself if no ally is targeted)." },
  instantHeal: { name: "Flash Heal", description: "Instantly restores 200 health to an ally." },
  groupHeal: {
    name: "Group Heal",
    description:
      "Restores 900 health split among allies within 30 m (Priest included), according to how much health each is missing. Overhealing is lost.",
  },
  buffHp: { name: "Health Buff", description: "+200 maximum health, until the Priest or the target dies." },
  buffStrength: { name: "Strength Buff", description: "+15% damage (melee and spells) and healing, until the Priest or the target dies." },
  resurrect: { name: "Resurrection", description: "Raises a dead ally at 50% health, without any buffs." },
  renew: {
    name: "Renew",
    description: "Instant: restores 400 health to an ally over 6 s. Recasting restarts it; Renews from several Priests stack.",
  },
  smite: { name: "Smite", description: "Three bolts of lightning strike the target: 120 damage each. The next spell cast within 5 s is instant." },
  divineShield: { name: "Divine Shield", description: "Places a shield on an ally that absorbs 350 damage, for 6 s at most." },
  lightPillar: {
    name: "Pillar of Light",
    description: "Marks the ground under an enemy: after 1.2 s, a pillar of light bursts there over 4 m. 250 damage, and the enemies caught are thrown into the air.",
  },
  holyShockwave: { name: "Holy Shockwave", description: "Pushes every enemy within 5 m of the Priest 12 m back and interrupts their casts. If one of them was casting, your next spell with a cast time within 5 s is instant." },
  faithCall: { name: "Call of Faith", description: "Instant: hauls an ally to the Priest in an arc: they land 2 m from the Priest." },
  lightStep: {
    name: "Step of Light",
    description: "Teleports the Priest 8 m the way they are moving. A halo stays behind for 3 s: 50 health per second to allies within 5 m.",
  },
  divineIntervention: {
    name: "Divine Intervention",
    description: "Raises every dead ally within 30 m at 50% health, without any buffs.",
  },

  // --- Barde ---
  mez: { name: "Mesmerize", description: "Puts the target to sleep for 10 s. Damage wakes it up." },
  awaken: { name: "Awaken", description: "Removes mez from an ally (not stun)." },
  aoeMez: { name: "Mass Mesmerize", description: "Puts the target and enemies within 10 m of it to sleep for 10 s. Damage wakes them up." },
  silence: {
    name: "Oblivion",
    description: "For 10 s, the target's next spell has no effect (cooldown started).",
  },
  speedSong: {
    name: "Song of Speed",
    description: "Toggles the song: +100% run speed for allies within 30 m. Only one song at a time.",
  },
  secondWind: {
    name: "Song of Second Wind",
    description: "Toggles the song: the cooldowns of allies within 30 m run 30% faster. Only one song at a time.",
  },
  buffDexterity: {
    name: "Dexterity Buff",
    description: "Melee swings and casts 15% faster, until the Bard or the target dies.",
  },
  ballad: {
    name: "Rhythmic Ballad",
    description:
      "For 10 s, all allies run 100% faster and are immune to roots and snares (active ones are removed). Each ally loses it as soon as they act.",
  },

  // --- Lame ---
  backstab: {
    name: "Backstab",
    description: "270 damage on top of the weapon hit. From behind the target. Melee style: fires at once.",
  },
  flankStrike: {
    name: "Flank Strike",
    description:
      "190 damage on top of the weapon hit, and slows by 40% for 8 s. From the target's side. Melee style: fires at once.",
  },
  evasion: { name: "Evasion", description: "75% chance to evade melee attacks for 8 s." },
  kick: {
    name: "Kick",
    description:
      "50 damage and a 10 s silence: the target can't cast spells, and its cast is interrupted. Instant melee attack (can be evaded or blocked).",
  },
  lacerate: {
    name: "Lacerate",
    description: "70 damage, and the target bleeds: 150 damage over 6 s. Bleeds stack 3 times, and each Lacerate renews them. Melee technique: strikes at once.",
  },
  bite: {
    name: "Bite",
    description: "Drinks all your bleeds on the target: for each, 120 damage at once and 120 health back to you. Only on a bleeding target. Melee technique: strikes at once.",
  },
  batSwarm: {
    name: "Bat Swarm",
    description: "For 1.5 s you scatter into bats: untouchable, faster, freed from slows and roots. You fly over ice walls. Each enemy you pass through bleeds, and so does each enemy whose projectile, spell or Charge you dodge this way.",
  },
  bloodMoon: { name: "Blood Moon", description: "For 4 s, all your damage heals you for half of it, bleeds included, and you run 20% faster." },
  stalk: {
    name: "Stalk",
    description: "You come out at once behind an enemy bleeding from your blows, up to 15 m away. Its bleeds stay. Not while rooted.",
  },
  bloodPact: {
    name: "Blood Pact",
    description: "You lose 100 health (it never kills you) and open a bleed on an enemy up to 15 m away: 150 damage over 6 s.",
  },
  openWound: {
    name: "Open Wound",
    description: "100 damage, and the target receives 50% less healing for 5 s. Melee technique: strikes at once.",
  },
  bloodCall: {
    name: "Call of Blood",
    description: "Hauls to you an enemy bleeding from your blows, up to 15 m away, and interrupts its cast. Its bleeds stay.",
  },
  thrust: {
    name: "Thrust",
    description:
      "170 damage, from 5 m. If the target is casting, or has just struck or cast, you gain a Glint (3 at most, 12 s). Melee technique: strikes at once.",
  },
  parasol: {
    name: "Parasol",
    description:
      "For 1.5 s your two umbrellas, one in front and one at your back, stop blows and spells, and send back their damage, or a Metamorphosis; each one gives you a Glint. Your sides stay open, and acting closes them.",
  },
  sunstroke: {
    name: "Sunstroke",
    description:
      "Spends all your Glints: 170 damage for each. With 3 Glints, the target is also blinded for 2 s: its weapon hits miss. Melee technique: strikes at once.",
  },
  soar: {
    name: "Soar",
    description: "Hanging from your umbrella, you leap to an enemy or an ally, up to 12 m away. Where you land, enemies within 4 m are slowed by 40% for 2.5 s.",
  },
  thrownParasol: {
    name: "Thrown Parasol",
    description:
      "Your umbrella flies straight ahead for 12 m, then comes back to you: 100 damage each way. You gain a Glint for each enemy caught casting, or just after it has struck or cast.",
  },
  backlight: {
    name: "Backlight",
    description: "A flash dazzles an enemy up to 10 m away: for 2 s it can neither strike nor cast, but it can move. Interrupts its cast or its Charge.",
  },
  plantedParasol: {
    name: "Planted Parasol",
    description:
      "Plants an umbrella before you for 4 s: it stops the enemy projectiles that enter a circle of 4 m around it. An enemy who has come inside can shoot there, and spells that do not fly go through.",
  },
  daybreak: {
    name: "Daybreak",
    description: "Spends all your Glints: 100 health back for each.",
  },
  sprint: { name: "Sprint", description: "Doubles run speed for 10 s (doesn't stack with Song of Speed)." },
  poisonBlade: {
    name: "Poisoned Blade",
    description: "Combo, within 3 s of a Backstab that landed (same button): 300 poison damage over 10 s. Melee style: fires at once.",
  },
  gangrene: {
    name: "Gangrene",
    description:
      "Combo, within 3 s of a Poisoned Blade that landed (same button): 350 damage, and the target receives 50% less healing for 10 s. Melee style: fires at once.",
  },
  armorBreak: {
    name: "Armor Break",
    description:
      "Combo, within 3 s of a Flank Strike that landed (same button): 250 damage, and the target takes 25% more melee damage for 10 s. Melee style: fires at once.",
  },
  rage: { name: "Rage", description: "Every hit is a critical hit for 10 s." },
};
