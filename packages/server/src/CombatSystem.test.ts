import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  autoShotFlight,
  AUTO_SHOT_RELEASE,
  getAbility,
  BACKWARD_SPEED_FACTOR,
  facingTowards,
  SECOND_WIND_COOLDOWN_SPEED,
  CLASSES,
  MOVE_SPEED,
  ROOT_DURATION,
  STUN_DURATION,
  NO_INPUT,
  STICK_DISTANCE,
  COMBO_WINDOW,
  bestPlayer,
  emptyStats,
  type ClassId,
  type EffectKind,
  type CombatEvent,
  type InterruptEvent,
  type KillEvent,
  type MoveInput,
} from "@arena/shared";
import { CombatSystem, type IceWall } from "./CombatSystem";
import { Summons } from "./combat/Summons";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { PlayerState } from "./state";
import { addEffect, removeEffect } from "./combat/effectStore";
import { MELEE_RANGE, PLAYER_RADIUS, REACTIVE_WINDOW, distance, testArenaMap, useArena } from "@arena/shared";

// Règles de combat sur une carte plate et vide (pas de décor ni d'eau sur le chemin des personnages).
useArena(testArenaMap());

const DT = 0.05;

// Décalage appliqué à toutes les positions : la zone ouverte de l'arène (sans obstacle ni relief),
// autour de (37, 10).
const OFFSET_X = 28;

// Monde de test : système de combat sans réseau, avec un hasard contrôlé.
// Global cooldown used by the tests that check it (the other tests run without one).
const GCD = 0.75;

class World {
  combat: CombatSystem;
  events: CombatEvent[] = [];
  interrupts: InterruptEvent[] = [];
  kills: KillEvent[] = [];
  errors: { id: string; code: string; abilityId?: string }[] = [];
  cooldowns: { id: string; abilityId: string; duration: number }[] = [];
  used: { casterId: string; abilityId: string }[] = [];
  // Valeurs renvoyées par le générateur aléatoire ; 0.99 par défaut = aucun blocage, esquive ou critique.
  rolls: number[] = [];
  // Ice walls standing as last told, and the summoned units (the Arcanist's 3v3 catalogue).
  walls: readonly IceWall[] = [];
  summons!: Summons;
  units = new Map<string, PlayerState>();

  constructor() {
    this.combat = new CombatSystem(
      {
        broadcast: (type, message) => {
          if (type === "combat") this.events.push(message as CombatEvent);
          if (type === "interrupt") this.interrupts.push(message as InterruptEvent);
          if (type === "ability") this.used.push(message as { casterId: string; abilityId: string });
          if (type === "kill") this.kills.push(message as KillEvent);
        },
        sendTo: (id, type, message) => {
          if (type === "error") this.errors.push({ id, ...(message as { code: string; abilityId?: string }) });
          if (type === "cooldown") this.cooldowns.push({ id, ...(message as { abilityId: string; duration: number }) });
        },
        walls: (walls) => (this.walls = [...walls]),
        summon: (caster, target, effect) => this.summons.spawn(caster, target, effect),
        idol: (caster, effect, abilityId) => this.summons.plant(caster, effect, abilityId),
        mirror: (caster, effect) => this.summons.mirror(caster, effect),
      },
      () => this.rolls.shift() ?? 0.99,
    );
    // Most tests chain abilities at once: the global cooldown is tested on its own (see "global cooldown").
    this.combat.globalCooldown = 0;
    this.summons = new Summons(this.combat, {
      addState: (id, state) => this.units.set(id, state),
      removeState: (id) => this.units.delete(id),
    });
  }

  // facing : 0 regarde vers +z, π vers -z.
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0): PlayerRuntime {
    // Les compétences à débloquer sont testées aussi : le joueur de test les a toutes.
    const base = CLASSES[classId];
    const classDef = { ...base, abilities: [...base.abilities, ...(base.unlockable ?? [])] };
    const state = new PlayerState();
    state.team = team;
    state.classId = classId;
    state.x = x + OFFSET_X;
    state.z = z;
    state.facing = facing;
    initVitals(state, classDef);
    const player = new PlayerRuntime(id, state, classDef);
    this.combat.add(player);
    return player;
  }

  run(seconds: number) {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      this.summons.update(DT);
      this.combat.tick(DT);
    }
  }

  cast(caster: PlayerRuntime, abilityId: string, target?: PlayerRuntime) {
    if (target) this.combat.setTarget(caster.id, target.id);
    this.combat.useAbility(caster.id, abilityId);
  }

  // Technique de mêlée seule : l'arme du lanceur est mise au repos, pour que son coup d'arme (qui part aussi à
  // l'activation de l'attaque) ne s'ajoute pas aux dégâts ou aux effets mesurés.
  strike(caster: PlayerRuntime, abilityId: string, target?: PlayerRuntime) {
    caster.swingTimer = 1e9;
    this.cast(caster, abilityId, target);
  }

  eventsOf(kind: CombatEvent["kind"]) {
    return this.events.filter((e) => e.kind === kind);
  }
}

let world: World;
beforeEach(() => {
  world = new World();
});

describe("ranged basic attack (casters)", () => {
  const bolts = (casterId: string) => world.eventsOf("damage").filter((e) => e.abilityId === "auto" && e.sourceId === casterId);
  // Gesture and flight of a bolt at 12 m or less (the targets below stand within 15 m).
  const SHOT = AUTO_SHOT_RELEASE + autoShotFlight(15);

  it("a caster shoots a bolt from afar every 2 s, its damage at the end of the flight", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 15, Math.PI);
    world.combat.setTarget(pretre.id, enemy.id);
    world.combat.attack(pretre.id);
    world.run(SHOT - 0.1);
    assert.equal(bolts("p").length, 0, "still flying");
    world.run(0.15);
    assert.equal(bolts("p").length, 1);
    assert.equal(bolts("p")[0]?.amount, pretre.classDef.autoAttack.damage);
    world.run(2.1);
    assert.equal(bolts("p").length, 2, "same pace as a weapon hit");
    assert.ok(!pretre.isMoving, "no following");
  });

  it("the bolt also leaves on the run, at a target behind the caster", () => {
    const mage = world.spawn("m", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, -10, 0);
    world.combat.setTarget(mage.id, enemy.id);
    world.combat.attack(mage.id);
    world.combat.setInput(mage.id, keys({ up: true }));
    world.run(SHOT + 0.05);
    assert.ok(mage.isMoving);
    assert.equal(bolts("m").length, 1);
  });

  it("a bolt wakes a mezzed target; the attack of a player holds itself back on it, a bot's is cut by its own mez", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const pretre = world.spawn("p", "pretre", 0, 3, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 12, Math.PI);
    world.combat.setTarget(barde.id, enemy.id);
    world.combat.attack(barde.id);
    world.cast(barde, "mez", enemy);
    world.run((getAbility("mez")?.castTime ?? 0) + 0.05);
    assert.ok(enemy.has("mez"));
    assert.ok(barde.state.attacking);
    world.run(2.5);
    assert.ok(enemy.has("mez"), "no bolt of its own woke it");
    pretre.state.isBot = true;
    world.combat.setTarget(pretre.id, enemy.id);
    world.combat.attack(pretre.id);
    world.run(SHOT + 0.1);
    assert.ok(!enemy.has("mez"), "the bolt of a bot that chose to wakes it, like a weapon hit");
    world.run(2.5);
    assert.ok(bolts("b").length > 0, "the attack goes on by itself after the mez");
    barde.state.isBot = true;
    barde.cooldowns.clear();
    for (const effect of [...enemy.effects]) removeEffect(enemy, effect);
    world.cast(barde, "mez", enemy);
    world.run((getAbility("mez")?.castTime ?? 0) + 0.05);
    assert.ok(enemy.has("mez") && !barde.state.attacking, "a bot's is cut");
  });

  it("a blinded caster's bolt misses, like a weapon hit", () => {
    const mage = world.spawn("m", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 12, Math.PI);
    addEffect(mage, "blinded", 3, "e");
    world.combat.setTarget(mage.id, enemy.id);
    world.combat.attack(mage.id);
    world.run(SHOT + 0.1);
    assert.equal(bolts("m").length, 0);
    assert.ok(world.eventsOf("missed").some((e) => e.sourceId === "m" && e.abilityId === "auto"));
    assert.equal(enemy.state.hp, enemy.state.maxHp);
  });

  it("out of range, no bolt; an ability pushes the next one back past the global cooldown, a cast holds it", () => {
    world.combat.globalCooldown = GCD;
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, (barde.classDef.autoAttack.range ?? 0) + 5, Math.PI);
    world.combat.setTarget(barde.id, enemy.id);
    world.combat.attack(barde.id);
    world.run(1);
    assert.equal(bolts("b").length, 0, "out of range");
    enemy.state.z = 10;
    const gestures = () => world.used.filter((e) => e.casterId === "b" && e.abilityId === "auto").length;
    // Instant ability: the bolt waits for the global cooldown.
    world.cast(barde, "speedSong");
    world.run(GCD - 0.05);
    assert.equal(gestures(), 0, "no gesture during the global cooldown");
    world.run(0.1);
    assert.equal(gestures(), 1, "the bolt follows the global cooldown");
    // A cast (Oblivion, 1 s) holds the bolt until it ends: the hands are busy.
    world.run(2.05);
    assert.equal(gestures(), 2);
    barde.swingTimer = 0;
    world.cast(barde, "silence", enemy);
    assert.equal(barde.state.castAbility, "silence");
    world.run(0.95);
    assert.equal(gestures(), 2, "held during the cast, though the global cooldown is over");
    world.run(0.15);
    assert.equal(gestures(), 3, "leaves when the cast ends");
  });
});

describe("global cooldown", () => {
  beforeEach(() => {
    world.combat.globalCooldown = 0.75;
  });

  it("an ability pressed during the global cooldown waits for it, then goes off without an error", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, 0);
    world.cast(lame, "sprint");
    assert.ok(lame.has("sprint"));
    world.cast(lame, "evasion");
    assert.ok(!lame.has("evasion"), "not during the global cooldown");
    world.run(0.7);
    assert.ok(!lame.has("evasion"));
    world.run(0.1);
    assert.ok(lame.has("evasion"), "at its end");
    assert.equal(world.errors.length, 0);
    assert.ok(world.cooldowns.some((c) => c.abilityId === "evasion" && (c as { shared?: boolean }).shared), "shown on the bar");
  });

  it("an ability whose own cooldown ends before the global cooldown waits for it too", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, 0);
    world.cast(lame, "sprint");
    lame.cooldowns.set("evasion", world.combat.now + 0.3);
    world.cast(lame, "evasion");
    assert.equal(world.errors.length, 0, "kept, not refused");
    world.run(0.8);
    assert.ok(lame.has("evasion"));
  });

  it("a press refused for another reason is refused at once", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, 0);
    world.cast(lame, "sprint");
    addEffect(lame, "pacified", 5, "x");
    world.cast(lame, "evasion");
    assert.ok(world.errors.some((e) => e.code === "pacified"));
    assert.equal(lame.queuedAfterGlobal, "");
  });

  it("a spell with a cast time starts it when the cast starts", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 10, Math.PI);
    world.cast(arcaniste, "firebolt", foe);
    assert.equal(arcaniste.state.castAbility, "firebolt");
    assert.ok(Math.abs(arcaniste.globalReadyAt - world.combat.now - 0.75) < 1e-6);
  });

  it("stopping a song neither waits for it nor starts it", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    world.cast(barde, "speedSong");
    assert.equal(barde.state.song, "speedSong");
    const readyAt = barde.globalReadyAt;
    world.cast(barde, "speedSong");
    assert.equal(barde.state.song, "", "stopped at once");
    assert.equal(barde.globalReadyAt, readyAt);
  });

  it("a melee technique pressed meanwhile is queued and fires when it ends", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    lame.swingTimer = 1e9;
    world.cast(lame, "sprint");
    world.cast(lame, "backstab", enemy);
    assert.equal(lame.state.queuedAbility, "backstab");
    const backstabs = () => world.eventsOf("damage").filter((e) => e.abilityId === "backstab").length;
    world.run(0.7);
    assert.equal(backstabs(), 0);
    world.run(0.1);
    assert.equal(backstabs(), 1);
  });
});

describe("Gardien", () => {
  it("an ability to unlock is refused while it is not on the caster's bar", () => {
    // A real player has only its class bar (the test spawn adds the abilities to unlock).
    const state = new PlayerState();
    state.team = 0;
    state.classId = "gardien";
    state.x = OFFSET_X;
    initVitals(state, CLASSES.gardien);
    const gardien = new PlayerRuntime("g", state, CLASSES.gardien);
    world.combat.add(gardien);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    world.combat.setTarget(gardien.id, foe.id);
    assert.equal(world.combat.canUse(gardien.id, "shieldBash"), true);
    assert.equal(world.combat.canUse(gardien.id, "batteringRam"), false);
    world.combat.useAbility(gardien.id, "batteringRam");
    assert.ok(gardien.isReady("batteringRam", world.combat.now), "refused: no cooldown spent");
    assert.equal(world.eventsOf("damage").length, 0);
  });

  it("Coup de bouclier étourdit 3 s, puis moitié moins la fois suivante", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 2, Math.PI);
    world.cast(gardien, "shieldBash", enemy);
    assert.ok(enemy.has("stun"));
    world.run(3.1);
    assert.ok(!enemy.has("stun"));
    // Après la recharge (10 s).
    world.run(7);
    world.cast(gardien, "shieldBash", enemy);
    assert.equal(enemy.getEffect("stun")?.duration, 1.5);
  });

  it("un blocage au bouclier arrête l'attaque entière : le Coup de bouclier ne stun pas", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "gardien", 1, 0, 2, Math.PI);
    world.rolls = [0];
    world.cast(enemy, "shieldBash", gardien);
    assert.equal(world.eventsOf("blocked").length, 1);
    assert.ok(!gardien.has("stun"));
  });

  it("un blocage au bouclier arrête l'attaque de flanc en entier : ni dégâts ni ralentissement", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 1.5, 0, -Math.PI / 2);
    world.rolls = [0];
    world.strike(lame, "flankStrike", gardien);
    assert.equal(world.eventsOf("blocked").length, 1);
    assert.equal(gardien.state.hp, gardien.state.maxHp);
    assert.ok(!gardien.has("snare"));
  });

  it("un blocage par la Garde arrête aussi l'attaque entière", () => {
    const gardien = world.spawn("g", "gardien", 0, 1, 0);
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const enemy = world.spawn("e", "gardien", 1, 0, 2, Math.PI);
    world.cast(gardien, "guard");
    world.strike(enemy, "shieldBash", pretre);
    assert.equal(world.eventsOf("blocked").length, 1);
    assert.ok(!pretre.has("stun"));
  });

  it("une attaque esquivée est évitée en entier : ni dégâts ni ralentissement", () => {
    const lameA = world.spawn("a", "lame", 0, 0, 0, 0);
    const lameB = world.spawn("b", "lame", 1, 1.5, 0, -Math.PI / 2);
    world.cast(lameA, "evasion");
    world.rolls = [0];
    world.strike(lameB, "flankStrike", lameA);
    assert.equal(world.eventsOf("evaded").length, 1);
    assert.equal(lameA.state.hp, lameA.state.maxHp);
    assert.ok(!lameA.has("snare"));
  });

  it("un Gardien stun ne bloque plus au bouclier", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "gardien", 1, 0, 2, Math.PI);
    // Sur le côté du Gardien, tournée vers lui.
    const lame = world.spawn("l", "lame", 1, 1.5, 0, -Math.PI / 2);
    world.cast(enemy, "shieldBash", gardien);
    assert.ok(gardien.has("stun"));
    // Tirages à 0 : un Gardien libre bloquerait ce coup à coup sûr.
    world.rolls = [0, 0, 0, 0];
    world.cast(lame, "flankStrike", gardien);
    assert.equal(world.eventsOf("blocked").length, 0);
    assert.ok(world.eventsOf("damage").some((e) => e.targetId === "g"));
  });

  it("le stun n'est pas cassé par les dégâts", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    // Une Lame alliée dans le dos de l'ennemi (il regarde vers -z).
    const lame = world.spawn("l", "lame", 0, 0, 4, Math.PI);
    const enemy = world.spawn("e", "lame", 1, 0, 2, Math.PI);
    world.cast(gardien, "shieldBash", enemy);
    world.cast(lame, "backstab", enemy);
    assert.ok(world.eventsOf("damage").some((e) => e.targetId === "e" && e.abilityId === "backstab"));
    assert.ok(enemy.has("stun"));
  });

  it("Guard blocks every melee hit on the allies within 8 m of the Guardian, for 5 s", () => {
    const gardien = world.spawn("g", "gardien", 0, 1, 0);
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const far = world.spawn("f", "pretre", 0, 12, 0, 0);
    const near = world.spawn("n", "pretre", 0, 7, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, -2, 0); // dans le dos du Prêtre
    world.cast(gardien, "guard");
    assert.ok(gardien.has("guardZone"));
    world.strike(lame, "backstab", pretre);
    assert.equal(world.eventsOf("blocked")[0]?.detail, "g");
    assert.equal(pretre.state.hp, pretre.state.maxHp);
    // Out of the zone: struck.
    const other = world.spawn("o", "lame", 1, 12, -2, 0);
    world.strike(other, "backstab", far);
    assert.ok(far.state.hp < far.state.maxHp);
    // At 7.5 m (the Guardian stands at x = 1): blocked.
    near.state.x = 8.5;
    const third = world.spawn("t", "lame", 1, 8.5, -2, 0);
    world.strike(third, "backstab", near);
    assert.equal(near.state.hp, near.state.maxHp);
    world.run(5.1);
    assert.ok(!gardien.has("guardZone"));
  });

  it("l'Interception redirige le prochain coup vers le Gardien", () => {
    const gardien = world.spawn("g", "gardien", 0, 1, 0);
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 10, Math.PI);
    world.cast(gardien, "intercept", arcaniste);
    world.cast(enemy, "firebolt", arcaniste);
    world.run(2.6);
    assert.equal(arcaniste.state.hp, arcaniste.state.maxHp);
    assert.equal(gardien.state.hp, gardien.state.maxHp - 250);
    assert.ok(!arcaniste.has("intercept"));
  });
});

describe("Arcaniste", () => {
  it("Déflagration frappe les ennemis autour du lanceur, sans cible, plus fort au centre", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const close = world.spawn("c", "lame", 1, 0, 0.5);
    const edge = world.spawn("e", "lame", 1, 0, -6.5);
    const far = world.spawn("f", "lame", 1, 8, 0);
    const ally = world.spawn("x", "pretre", 0, 1, 0);
    world.cast(arcaniste, "blast");
    world.run(2.1);
    const lost = (p: typeof close) => p.state.maxHp - p.state.hp;
    // 450 au centre, 100 au bord (7 m) : 0,5 m → 425, 6,5 m → 125.
    assert.equal(lost(close), 425);
    assert.equal(lost(edge), 125);
    assert.equal(lost(far), 0);
    assert.equal(lost(ally), 0);
  });

  it("Bubble: at once, 350 damage of blows and spells, then the rest goes through", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, -2, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 15, Math.PI);
    world.cast(arcaniste, "bubble", enemy);
    assert.equal(arcaniste.getEffect("bubble")?.value, 350);
    assert.ok(!enemy.has("bubble"));
    world.strike(lame, "backstab", arcaniste);
    world.combat.attack(lame.id);
    const left = arcaniste.getEffect("bubble")!.value;
    assert.ok(left > 0 && left < 350);
    assert.equal(arcaniste.state.hp, arcaniste.state.maxHp);
    enemy.swingTimer = 1e9;
    world.cast(enemy, "firebolt", arcaniste);
    world.run(2.6);
    const taken = 250 - left;
    assert.equal(arcaniste.state.maxHp - arcaniste.state.hp, Math.max(0, taken));
    assert.deepEqual(world.eventsOf("absorbed").map((e) => e.detail), ["bubble", taken >= 0 ? "bubbleBroken" : "bubble"]);
  });

  it("Bubble: gone after 5 s", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    world.cast(arcaniste, "bubble");
    world.run(4.9);
    assert.ok(arcaniste.has("bubble"));
    world.run(0.2);
    assert.ok(!arcaniste.has("bubble"));
  });

  it("Bubble and Divine Shield do not add up: the bigger one stays", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const pretre = world.spawn("p", "pretre", 0, 2, 0, 0);
    world.cast(arcaniste, "bubble");
    arcaniste.getEffect("bubble")!.value = 100;
    world.cast(pretre, "divineShield", arcaniste);
    assert.equal(arcaniste.getEffect("divineShield")?.value, 350);
    assert.ok(!arcaniste.has("bubble"));
    arcaniste.getEffect("divineShield")!.value = 400;
    arcaniste.cooldowns.clear();
    world.cast(arcaniste, "bubble");
    assert.equal(arcaniste.getEffect("divineShield")?.value, 400);
    assert.ok(!arcaniste.has("bubble"));
  });

  it("a hit sets a cast back instead of interrupting it, a little less at each hit, with no limit", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, -2, 0);
    lame.swingTimer = 1e9;
    world.cast(pretre, "heal", pretre);
    world.run(1);
    // A plain hit of the ability system (no weapon swing, no avoidance roll).
    const combat = world.combat as unknown as { dealDamage: (s: PlayerRuntime, t: PlayerRuntime, a: number, id: string, o: object) => void };
    const hit = () => combat.dealDamage(lame, pretre, 10, "test", { avoidanceDone: true });
    const before = pretre.state.castElapsed;
    hit();
    const first = before - pretre.state.castElapsed;
    assert.ok(Math.abs(first - 0.5) < 1e-6, `first pushback ${first}`);
    const middle = pretre.state.castElapsed;
    hit();
    const second = middle - pretre.state.castElapsed;
    assert.ok(second < first && second > 0, `second pushback ${second}`);
    // Many more hits: the cast goes on, never set back under zero.
    for (let i = 0; i < 20; i++) hit();
    assert.equal(pretre.state.castAbility, "heal");
    assert.ok(pretre.state.castElapsed >= 0);
    assert.equal(world.interrupts.length, 0);
    // The next cast starts with a full pushback again.
    world.run(3);
    assert.equal(pretre.state.castAbility, "");
    world.run(1);
    pretre.cooldowns.clear(); // the heal cooldown is not what is tested
    world.cast(pretre, "heal", pretre);
    world.run(1);
    const again = pretre.state.castElapsed;
    hit();
    assert.ok(Math.abs(again - pretre.state.castElapsed - 0.5) < 1e-6);
  });

  it("a hit the Bubble takes whole does not set the cast back", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, -2, 0);
    const enemy = world.spawn("e", "pretre", 1, 0, 15, Math.PI);
    world.cast(arcaniste, "bubble");
    world.cast(arcaniste, "firebolt", enemy);
    world.run(0.5);
    const before = arcaniste.state.castElapsed;
    world.strike(lame, "backstab", arcaniste);
    world.combat.attack(lame.id);
    assert.equal(world.eventsOf("absorbed").length, 1);
    assert.equal(arcaniste.state.castElapsed, before);
    world.run(2.1);
    assert.ok(world.eventsOf("damage").some((e) => e.targetId === "e" && e.abilityId === "firebolt"));
  });

  it("Trait de givre : 150 dégâts et snare magique de 4 s", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 10, Math.PI);
    world.cast(arcaniste, "frostbolt", lame);
    world.run(2.05);
    assert.equal(lame.state.hp, lame.state.maxHp - 150);
    const snare = lame.getEffect("snare");
    assert.ok(snare?.magic, "snare magique (le Cri de ralliement le retire)");
    assert.equal(snare!.duration, 4);
  });

  it("Brûlure : 40 dégâts par seconde pendant 10 s, sans interrompre l'incantation", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const pretre = world.spawn("p", "pretre", 1, 0, 10, Math.PI);
    world.cast(arcaniste, "burn", pretre);
    world.run(2.05);
    assert.ok(pretre.has("burning"));
    assert.equal(pretre.state.hp, pretre.state.maxHp);
    world.cast(pretre, "heal", pretre);
    world.run(1.6);
    assert.ok(pretre.state.castAbility === "heal" || world.eventsOf("heal").length > 0, "le soin n'est pas interrompu");
    assert.equal(world.interrupts.length, 0);
    world.run(10);
    const ticks = world.eventsOf("damage").filter((e) => e.abilityId === "burn");
    assert.equal(ticks.length, 10);
    assert.ok(ticks.every((e) => e.amount === 40));
    assert.ok(!pretre.has("burning"));
  });

  it("Brûlure : un tic libère du root", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 6, Math.PI);
    world.cast(arcaniste, "frostNova");
    world.run(1.55);
    assert.ok(lame.has("root"));
    world.cast(arcaniste, "burn", lame);
    world.run(3.1);
    assert.ok(!lame.has("root"));
  });

  it("Nova de givre : root 8 s sur les ennemis à 7 m, sans cible", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const near = world.spawn("n", "lame", 1, 0, 6);
    const far = world.spawn("f", "lame", 1, 0, -8);
    world.cast(arcaniste, "frostNova");
    // Instant since 2026-12-20: the roots take hold when the hands strike (release).
    world.run(0.45);
    assert.ok(Math.abs(near.getEffect("root")!.remaining - 8) < 0.1);
    assert.ok(!far.has("root"));
  });

  it("Near sight : portée des sorts réduite de 75 %, l'incantation en cours échoue hors de portée ; pas un contrôle magique", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 10, Math.PI);
    const gardien = world.spawn("g", "gardien", 1, 1, 10);
    world.cast(gardien, "rallyCry");
    world.cast(enemy, "firebolt", arcaniste);
    world.cast(arcaniste, "nearSight", enemy);
    world.run(1.55);
    assert.ok(enemy.has("nearSight"), "le Cri de ralliement n'en protège pas");
    world.run(0.5);
    assert.equal(arcaniste.state.hp, arcaniste.state.maxHp, "le Trait de feu échoue à 10 m (portée 7,5 m)");
    assert.ok(world.errors.some((e) => e.id === "e" && e.code === "outOfRangeNearSight"));
    world.cast(enemy, "firebolt", arcaniste);
    world.run(0.1);
    assert.equal(enemy.state.castAbility, "");
    world.run(15);
    assert.ok(!enemy.has("nearSight"));
  });

  it("Puissance arcanique : tous les sorts de dégâts sont critiques pendant 15 s", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 10, Math.PI);
    world.cast(arcaniste, "arcanePower");
    world.cast(arcaniste, "firebolt", lame);
    world.run(2.05);
    const hit = world.eventsOf("damage").find((e) => e.abilityId === "firebolt");
    assert.equal(hit?.amount, 375);
    assert.ok(hit?.crit);
    world.run(15);
    assert.ok(!arcaniste.has("arcanePower"));
  });
});

describe("End of the match", () => {
  it("stops casts, charges and songs (the frozen state would keep them restarting on the clients)", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "pretre", 1, 0, 15, Math.PI);
    world.cast(arcaniste, "firebolt", enemy);
    world.run(0.5);
    assert.equal(arcaniste.state.castAbility, "firebolt");
    arcaniste.state.song = "speedSong";
    world.combat.stopActions();
    assert.equal(arcaniste.state.castAbility, "");
    assert.equal(arcaniste.state.castElapsed, 0);
    assert.equal(arcaniste.state.song, "");
  });
});

describe("Annonce des éliminations", () => {
  it("annonce la victime, le tueur et la compétence", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    pretre.state.name = "Kerra";
    const lame = world.spawn("l", "lame", 1, 0, -2);
    lame.state.name = "Lorcan";
    pretre.state.hp = 1;
    world.cast(lame, "backstab", pretre);
    assert.ok(!pretre.alive);
    assert.deepEqual(world.kills, [
      {
        victimName: "Kerra",
        victimTeam: 0,
        victimClass: "pretre",
        killerName: "Lorcan",
        killerClass: "lame",
        killerTeam: 1,
        abilityId: "backstab",
        feat: { kind: "lastStanding", classId: "lame", team: 1 },
      },
    ]);
  });
});

describe("Bilan de la partie", () => {
  it("compte éliminations, points de vie réellement retirés ou rendus, et contrôles posés", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const pretre = world.spawn("p", "pretre", 0, 3, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 2, Math.PI);
    world.cast(gardien, "shieldBash", enemy);
    assert.equal(gardien.stats.controls, 1);

    // Soin plafonné aux points de vie manquants.
    gardien.state.hp = gardien.state.maxHp - 50;
    world.cast(pretre, "instantHeal", gardien);
    assert.equal(pretre.stats.healing, 50);
    assert.equal(gardien.stats.healingReceived, 50);

    // Coup fatal sur une cible à 1 point de vie : 1 point de dégâts, une élimination.
    const lame = world.spawn("l", "lame", 1, 3, -2);
    pretre.state.hp = 1;
    world.cast(lame, "backstab", pretre);
    assert.ok(!pretre.alive);
    assert.deepEqual(lame.stats, { ...emptyStats(), kills: 1, damage: 1 });
    assert.equal(pretre.stats.damageTaken, 1);

    // The shrinking zone has no killer, but what it takes is damage taken.
    world.combat.zoneDamage(gardien.id, 30);
    assert.equal(gardien.stats.damageTaken, 30);
  });
});

describe("Meilleur joueur", () => {
  const player = (id: string, team: number, stats: Partial<ReturnType<typeof emptyStats>>) => ({
    id, name: id, team, classId: "lame", alive: true, ...emptyStats(), ...stats,
  });

  it("le meilleur score, départagé par les éliminations", () => {
    const players = [
      player("a", 0, { damage: 1000 }),
      player("b", 0, { kills: 1 }),
      player("c", 1, { kills: 5 }),
    ];
    assert.equal(bestPlayer(players.slice(0, 2)), "b");
    assert.equal(bestPlayer(players), "c");
  });

  it("personne sans point", () => {
    assert.equal(bestPlayer([player("a", 0, {})]), null);
    assert.equal(bestPlayer([]), null);
  });
});

describe("Prêtre", () => {
  it("le buff de vie disparaît à la mort du Prêtre", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    const lame = world.spawn("l", "lame", 0, 1, 0);
    world.cast(pretre, "buffHp", lame);
    world.run(2.1);
    assert.equal(lame.state.maxHp, 1500);
    pretre.state.hp = 1;
    const enemy = world.spawn("e", "lame", 1, 0, 2, Math.PI);
    world.cast(enemy, "backstab", pretre); // de face : refusé
    assert.equal(world.errors.at(-1)!.code, "needBack");
    enemy.state.x = OFFSET_X;
    enemy.state.z = -2;
    enemy.state.facing = 0;
    world.cast(enemy, "backstab", pretre);
    assert.ok(!pretre.alive);
    assert.equal(lame.state.maxHp, 1300);
  });

  it("la Résurrection relève un allié à 50 % de vie, sans buff", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    const ally = world.spawn("x", "lame", 0, 3, 0);
    world.cast(pretre, "buffStrength", ally);
    world.run(2.1);
    ally.state.hp = 0;
    (world.combat as unknown as { handleDeath(p: PlayerRuntime): void }).handleDeath(ally);
    world.cast(pretre, "resurrect", ally);
    world.run(4.1);
    assert.equal(ally.state.hp, 650);
    assert.ok(!ally.has("buffStrength"));
    // Les points de vie rendus comptent dans les soins du récap.
    assert.equal(pretre.stats.healing, 650);
  });

  it("le Soin sans allié ciblé soigne le Prêtre lui-même", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    pretre.state.hp = 500;
    world.cast(pretre, "heal");
    world.run(2.1);
    assert.equal(pretre.state.hp, 800);
  });

  it("le Soin de groupe répartit 900 PV selon les PV manquants, Prêtre compris, à 30 m", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    const a = world.spawn("a", "lame", 0, 5, 0);
    const b = world.spawn("b", "gardien", 0, -5, 0);
    const far = world.spawn("f", "lame", 0, 0, 31);
    pretre.state.hp = pretre.state.maxHp - 300;
    a.state.hp = a.state.maxHp - 600;
    b.state.hp = b.state.maxHp - 900;
    far.state.hp = 100;
    world.cast(pretre, "groupHeal");
    world.run(3.1);
    // 1800 PV manquants pour 900 : chacun en récupère la moitié.
    assert.equal(pretre.state.maxHp - pretre.state.hp, 150);
    assert.equal(a.state.maxHp - a.state.hp, 300);
    assert.equal(b.state.maxHp - b.state.hp, 450);
    assert.equal(far.state.hp, 100);
  });

  it("le Soin de groupe ne soigne pas au-delà du maximum : le surplus est perdu", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    const a = world.spawn("a", "lame", 0, 5, 0);
    a.state.hp = a.state.maxHp - 200;
    world.cast(pretre, "groupHeal");
    world.run(3.1);
    assert.equal(a.state.hp, a.state.maxHp);
    assert.equal(pretre.state.hp, pretre.state.maxHp);
  });

  it("le Renouveau soigne 400 PV en 6 s, repart de zéro relancé et se cumule entre Prêtres", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    const autre = world.spawn("q", "pretre", 0, 0, 2);
    const ally = world.spawn("x", "gardien", 0, 3, 0);
    ally.state.hp = 100;
    world.cast(pretre, "renew", ally);
    world.run(2.05);
    assert.equal(ally.effects.filter((e) => e.kind === "renew").length, 1);
    world.run(1);
    assert.equal(ally.state.hp, 100 + 3 * 67);
    // Relancé par le même Prêtre : toujours un seul Renouveau, qui repart de zéro.
    pretre.cooldowns.clear();
    world.cast(pretre, "renew", ally);
    world.run(2.05);
    assert.equal(ally.effects.filter((e) => e.kind === "renew").length, 1);
    assert.equal(ally.state.hp, 100 + 5 * 67);
    world.cast(autre, "renew", ally);
    world.run(2.05);
    assert.equal(ally.effects.filter((e) => e.kind === "renew").length, 2);
    world.run(10);
    assert.equal(ally.effects.filter((e) => e.kind === "renew").length, 0);
  });

  it("un tic du Renouveau sur une cible pleine n'émet pas de soin à 0", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    const ally = world.spawn("x", "gardien", 0, 3, 0);
    ally.state.hp = ally.state.maxHp - 75;
    world.cast(pretre, "renew", ally);
    world.run(10.1);
    const ticks = world.eventsOf("heal").filter((e) => e.abilityId === "renew");
    assert.deepEqual(
      ticks.map((e) => e.amount),
      [67, 8],
    );
    assert.equal(ally.state.hp, ally.state.maxHp);
  });

  it("le Soin de groupe annonce aussi les alliés pleins de la zone, à 0", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    world.spawn("a", "lame", 0, 5, 0);
    world.cast(pretre, "groupHeal");
    world.run(3.1);
    const heals = world.eventsOf("heal").filter((e) => e.abilityId === "groupHeal");
    assert.deepEqual(heals.map((e) => [e.targetId, e.amount]).sort(), [
      ["a", 0],
      ["p", 0],
    ]);
  });

  it("le Buff de puissance augmente de 15 % les dégâts des sorts et les soins", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    const arcaniste = world.spawn("a", "arcaniste", 0, 2, 0);
    const enemy = world.spawn("e", "lame", 1, 2, 10, Math.PI);
    world.cast(pretre, "buffStrength", arcaniste);
    world.run(2.1);
    pretre.cooldowns.clear();
    world.cast(pretre, "buffStrength", pretre);
    world.run(2.1);
    world.cast(arcaniste, "firebolt", enemy);
    world.run(2.1);
    assert.equal(world.eventsOf("damage").at(-1)?.amount, Math.round(250 * 1.15));
    arcaniste.state.hp = 100;
    world.cast(pretre, "heal", arcaniste);
    world.run(2.1);
    assert.equal(arcaniste.state.hp, 100 + 345);
  });

  it("l'Intervention divine relève les alliés morts à 30 m, à 50 % de vie", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0);
    world.cast(pretre, "divineIntervention");
    assert.equal(world.errors.at(-1)?.code, "noDeadAllyInRange");
    const near = world.spawn("n", "lame", 0, 10, 0);
    const far = world.spawn("f", "lame", 0, 0, 31);
    const kill = (p: PlayerRuntime) => {
      p.state.hp = 0;
      (world.combat as unknown as { handleDeath(p: PlayerRuntime): void }).handleDeath(p);
    };
    kill(near);
    kill(far);
    world.cast(pretre, "divineIntervention");
    world.run(5.1);
    assert.equal(near.state.hp, near.state.maxHp / 2);
    assert.equal(far.state.hp, 0);
  });
});

describe("Barde", () => {
  it("le Mez de zone touche les ennemis dans le rayon et casse au moindre dégât", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const near1 = world.spawn("n1", "lame", 1, 0, 15);
    const near2 = world.spawn("n2", "lame", 1, 3, 15);
    const far = world.spawn("f", "lame", 1, 0, 25.5);
    world.cast(barde, "aoeMez", near1);
    world.run(2.1);
    assert.ok(near1.has("mez") && near2.has("mez"));
    assert.ok(!far.has("mez"));

    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 5, 0);
    world.cast(arcaniste, "firebolt", near1);
    world.run(2.6);
    assert.ok(!near1.has("mez") && near1.controls.mez);
    assert.ok(near2.has("mez"));
    world.run(7.4);
    assert.ok(!near2.has("mez"), "mez de 10 s");
  });

  it("le Réveil retire le mez d'un allié, qui compte encore, pas le stun", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0);
    const ally = world.spawn("x", "lame", 0, 3, 0);
    const enemy = world.spawn("e", "barde", 1, 3, 15, Math.PI);
    world.cast(enemy, "mez", ally);
    world.run(2.1);
    assert.ok(ally.has("mez"));
    world.cast(barde, "awaken", ally);
    world.run(1.05);
    assert.ok(!ally.has("mez"));
    assert.equal(ally.controls.mez?.count, 1);
    // Awaken's cooldown keeps it from being cast again on the stun below: start it over.
    barde.cooldowns.clear();

    const gardien = world.spawn("g", "gardien", 1, 3, 2, Math.PI);
    world.cast(gardien, "shieldBash", ally);
    assert.ok(ally.has("stun"));
    world.cast(barde, "awaken", ally);
    world.run(1.05);
    assert.ok(ally.has("stun"));
  });

  it("Oubli : n'interrompt pas, mais le sort qui finit pendant l'effet n'a aucun effet (recharge dépensée)", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const barde = world.spawn("b", "barde", 1, 0, 10, Math.PI);
    world.cast(arcaniste, "firebolt", barde);
    world.cast(barde, "silence", arcaniste);
    world.run(1.05);
    assert.ok(arcaniste.has("oblivion"));
    assert.equal(arcaniste.state.castAbility, "firebolt", "pas d'interruption");
    assert.equal(world.interrupts.length, 0);
    world.run(1);
    assert.equal(barde.state.hp, barde.state.maxHp, "le sort oublié ne fait rien");
    assert.ok(!arcaniste.has("oblivion"), "consommé au premier sort");
    world.cast(arcaniste, "firebolt", barde);
    world.run(2.05);
    assert.equal(barde.state.hp, barde.state.maxHp - 250, "le sort suivant part");
  });

  it("Oubli : une compétence instantanée est aussi oubliée (recharge lancée), pas une technique", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const barde = world.spawn("b", "barde", 1, 0, 10, Math.PI);
    world.cast(barde, "silence", arcaniste);
    world.run(1.05);
    world.cast(arcaniste, "arcanePower");
    assert.ok(!arcaniste.has("arcanePower"));
    assert.ok(arcaniste.cooldowns.has("arcanePower"));
    assert.ok(!arcaniste.has("oblivion"));

    const lame = world.spawn("l", "lame", 0, 0, 8, 0);
    barde.cooldowns.clear();
    world.cast(barde, "silence", lame);
    world.run(1.05);
    world.cast(lame, "sprint");
    assert.ok(lame.has("sprint"), "compétence physique non touchée");
    assert.ok(lame.has("oblivion"));
  });

  it("Oubli : le Cri de ralliement en protège", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const barde = world.spawn("b", "barde", 1, 0, 10, Math.PI);
    world.cast(gardien, "rallyCry");
    world.cast(barde, "silence", gardien);
    world.run(1.05);
    assert.ok(!gardien.has("oblivion"));
  });

  it("un personnage mezzé ne peut ni bouger ni agir", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 10, Math.PI);
    world.cast(barde, "mez", lame);
    world.run(2.1);
    world.combat.setInput(lame.id, { up: true, down: false, left: false, right: false });
    world.run(1);
    assert.equal(lame.state.z, 10);
    world.cast(lame, "rage");
    assert.equal(world.errors.at(-1)?.code, "incapacitated");
  });

  it("chants : un seul à la fois, couper aussitôt, pas coupés par les attaques", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const ally = world.spawn("x", "lame", 0, 5, 0);
    world.cast(barde, "speedSong");
    world.run(DT);
    assert.ok(ally.has("speed"));
    const enemy = world.spawn("e", "arcaniste", 1, 0, 10, Math.PI);
    world.cast(enemy, "firebolt", barde);
    world.run(2.1);
    assert.ok(barde.state.hp < barde.state.maxHp);
    assert.ok(ally.has("speed"), "le chant ne se tait plus quand le Barde est attaqué");

    world.cast(barde, "secondWind");
    world.run(DT);
    assert.equal(barde.state.song, "secondWind");
    assert.ok(!ally.has("speed") && ally.has("secondWind") && barde.has("secondWind"));
    world.run(1.1);
    world.cast(barde, "secondWind");
    assert.equal(barde.state.song, "");
  });

  it("Chant de vitesse : perdu quand le bénéficiaire est touché ou agit, retrouvé après 5 s de calme", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 0, 5, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 5, 12, Math.PI);
    world.cast(barde, "speedSong");
    world.run(DT);
    assert.ok(barde.has("speed"), "lancer son chant n'est pas une action");
    assert.ok(lame.has("speed"));

    world.cast(lame, "evasion");
    world.run(DT);
    assert.ok(!lame.has("speed"), "agir le fait perdre");
    world.run(4.8);
    assert.ok(!lame.has("speed"));
    world.run(0.3);
    assert.ok(lame.has("speed"), "retrouvé après 5 s de calme");

    // Touché par un effet hostile (sans dégâts) : il le perd aussi.
    world.cast(enemy, "nearSight", lame);
    world.run(1.55);
    assert.ok(!lame.has("speed"), "touché par un effet hostile");
    world.combat.setInput(lame.id, { ...NO_INPUT, left: true });
    world.run(0.5);
    world.combat.setInput(lame.id, NO_INPUT);
    world.run(4.6);
    assert.ok(lame.has("speed"), "se déplacer ne compte pas");
    assert.ok(barde.has("speed"));
  });

  it("Chant de second souffle : les recharges des alliés à 30 m avancent 30 % plus vite", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 0, 5, 0);
    const far = world.spawn("f", "lame", 0, 0, 31);
    world.cast(barde, "secondWind");
    world.run(DT);
    const start = world.combat.now;
    lame.cooldowns.set("powerStrike", start + 10);
    far.cooldowns.set("powerStrike", start + 10);
    world.run(1);
    const left = (p: typeof lame) => (p.cooldowns.get("powerStrike") ?? 0) - world.combat.now;
    assert.ok(Math.abs(left(lame) - (9 - SECOND_WIND_COOLDOWN_SPEED)) < 0.05, `hastened (${left(lame)})`);
    assert.ok(Math.abs(left(far) - 9) < 0.05, `out of range: normal pace (${left(far)})`);
  });

  it("Buff dextérité : coups et incantations 15 % plus rapides, permanent, retiré à la mort du Barde", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 0, 0, 5, 0);
    const arcaniste = world.spawn("a", "arcaniste", 0, 3, 0, 0);
    world.cast(barde, "buffDexterity", lame);
    world.run(2.05);
    barde.cooldowns.clear();
    world.cast(barde, "buffDexterity", arcaniste);
    world.run(2.05);
    assert.ok(lame.has("buffDexterity") && arcaniste.has("buffDexterity"));
    assert.equal(lame.getEffect("buffDexterity")?.remaining, Infinity);

    const enemy = world.spawn("e", "gardien", 1, 0, 7, Math.PI);
    world.cast(lame, "evasion");
    world.combat.setTarget(lame.id, enemy.id);
    world.combat.attack(lame.id);
    world.run(DT);
    assert.ok(Math.abs(lame.swingTimer - 2 * 0.85) < DT + 1e-6, `intervalle ${lame.swingTimer}`);

    world.cast(arcaniste, "firebolt", enemy);
    assert.ok(Math.abs(arcaniste.state.castDuration - 1.5 * 0.85) < 1e-6);

    world.combat.setTarget(enemy.id, barde.id);
    barde.state.hp = 1;
    world.cast(world.spawn("k", "lame", 1, 0, -2, 0), "kick", barde);
    assert.ok(!barde.alive);
    assert.ok(!lame.has("buffDexterity"));
  });

  it("Ballade rythmée : tous les alliés, root et snares retirés puis résistés, perdue en agissant", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const far = world.spawn("f", "lame", 0, 0, 60);
    const rooted = world.spawn("r", "pretre", 0, 4, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 4, 10, Math.PI);
    world.cast(enemy, "freeze", rooted);
    world.run(1.55);
    assert.ok(rooted.has("root"));
    world.cast(barde, "ballad");
    assert.ok(barde.has("ballad") && far.has("ballad") && rooted.has("ballad"), "quelle que soit la distance");
    assert.ok(!rooted.has("root"));
    assert.ok(!enemy.has("ballad"));

    world.cast(enemy, "frostbolt", rooted);
    world.run(2.05);
    assert.ok(!rooted.has("snare"), "snare résisté");
    assert.ok(world.eventsOf("immune").some((e) => e.detail === "mobility"));
    assert.ok(rooted.has("ballad"), "les dégâts ne la retirent pas");

    world.combat.setInput(barde.id, { ...NO_INPUT, up: true });
    const z = barde.state.z;
    world.run(1);
    world.combat.setInput(barde.id, NO_INPUT);
    assert.ok(Math.abs(barde.state.z - z - 2 * MOVE_SPEED) < 0.2, `vitesse × 2 (${barde.state.z - z})`);
    assert.ok(barde.has("ballad"), "se déplacer ne la retire pas");
    world.cast(far, "sprint");
    assert.ok(!far.has("ballad"), "agir la retire");
    world.cast(rooted, "heal");
    assert.ok(!rooted.has("ballad"));
    world.run(8);
    assert.ok(!barde.has("ballad"), "10 s au plus");
  });

  it("Ballade rythmée : perdue quand un sort commencé avant elle part ; couper son chant ne la retire pas", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const pretre = world.spawn("p", "pretre", 0, 3, 0);
    world.cast(barde, "speedSong");
    world.cast(pretre, "heal");
    world.run(0.5);
    world.cast(barde, "ballad");
    assert.ok(pretre.has("ballad"));
    world.run(1.6);
    assert.ok(!pretre.has("ballad"), "le soin est parti");
    world.cast(barde, "speedSong");
    assert.equal(barde.state.song, "");
    assert.ok(barde.has("ballad"));
  });
});

describe("Lame", () => {
  it("l'Attaque de flanc exige d'être sur le côté et ralentit", () => {
    const lame = world.spawn("l", "lame", 0, 2, 0, -Math.PI / 2); // à droite de la cible, tournée vers elle
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.strike(lame, "flankStrike", enemy);
    assert.equal(enemy.state.hp, enemy.state.maxHp - 190);
    assert.ok(enemy.has("snare"));
  });

  it("le snare le plus puissant reste jusqu'à la fin de son effet", () => {
    const lame = world.spawn("l", "lame", 0, 2, 0, -Math.PI / 2);
    // Un Barde : il ne bloque pas au bouclier, la technique porte à coup sûr.
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    // Assez de vie pour tenir jusqu'au bout (coups d'arme et techniques s'additionnent).
    enemy.state.hp = enemy.state.maxHp = 5000;
    world.cast(lame, "flankStrike", enemy);
    const snare = enemy.getEffect("snare")!;
    // Un snare plus fort est déjà en place (60 %) : celui de l'Attaque de flanc (40 %) ne le remplace pas.
    snare.value = 0.6;
    world.run(2);
    world.cast(lame, "flankStrike", enemy);
    world.run(DT);
    assert.equal(enemy.getEffect("snare")?.value, 0.6);
    assert.ok(enemy.getEffect("snare")!.remaining < 8 - 1.9, "sa durée n'est pas relancée");
    // Une fois le snare fort terminé, un nouveau snare plus faible s'applique.
    world.run(6.5);
    assert.ok(!enemy.has("snare"));
    world.cast(lame, "flankStrike", enemy);
    world.run(DT);
    assert.equal(enemy.getEffect("snare")?.value, 0.4);
  });

  it("une technique part aussitôt, active l'attaque, et repousse le coup d'arme au-delà du global cooldown", () => {
    world.combat.globalCooldown = GCD;
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.cast(lame, "backstab", enemy);
    const autos = () => world.eventsOf("damage").filter((e) => e.abilityId === "auto").length;
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "backstab")[0]?.amount, 270);
    assert.equal(autos(), 0, "no weapon hit during the global cooldown");
    assert.ok(lame.state.attacking, "la technique active l'attaque");
    assert.equal(world.cooldowns.filter((c) => c.id === "l" && c.abilityId === "flankStrike").at(-1)?.duration, GCD, "global cooldown affiché");
    world.run(GCD + 0.05);
    assert.equal(autos(), 1, "the weapon hit follows the global cooldown");
  });

  it("global cooldown : la seconde technique l'attend, puis part sans attendre l'arme", () => {
    world.combat.globalCooldown = GCD;
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    lame.state.comboAbility = "";
    world.cast(lame, "flankStrike", enemy); // pas sur le flanc : refusée au moment de partir, sans recharge
    world.cast(lame, "backstab", enemy);
    const backstabs = () => world.eventsOf("damage").filter((e) => e.abilityId === "backstab").length;
    assert.equal(backstabs(), 1);
    lame.state.comboAbility = "";
    lame.cooldowns.delete("backstab"); // its own cooldown is not what is tested
    world.cast(lame, "backstab", enemy);
    assert.equal(lame.state.queuedAbility, "backstab");
    world.run(GCD - 0.1);
    assert.equal(backstabs(), 1);
    world.run(0.15);
    assert.equal(backstabs(), 2, "partie à la fin du global cooldown, avant le coup d'arme suivant (2 s)");
    assert.equal(lame.state.queuedAbility, "");
  });

  it("une technique dont les conditions manquent quand elle part est abandonnée, et le joueur prévenu", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.combat.globalCooldown = GCD;
    world.cast(lame, "backstab", enemy);
    lame.state.comboAbility = "";
    lame.cooldowns.delete("backstab");
    world.cast(lame, "backstab", enemy);
    // La cible se retourne : la Lame n'est plus dans son dos à la fin du global cooldown.
    enemy.state.facing = Math.PI;
    world.run(GCD + 0.1);
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "backstab").length, 1);
    assert.ok(world.errors.some((e) => e.id === "l" && e.code === "needBack"));
    assert.equal(lame.state.queuedAbility, "");
  });

  it("hors de portée, la technique attend le contact (le suivi y mène) et part aussitôt", () => {
    const lame = world.spawn("l", "lame", 0, 0, -10, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.cast(lame, "backstab", enemy);
    assert.equal(lame.state.queuedAbility, "backstab");
    assert.equal(lame.state.lock, "stick");
    world.run(2);
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "backstab").length, 1);
  });

  it("la Rage rend tous les coups critiques", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.cast(lame, "rage");
    world.strike(lame, "backstab", enemy);
    assert.equal(enemy.state.hp, enemy.state.maxHp - 405);
    assert.equal(world.eventsOf("damage")[0]?.crit, true);
  });

  it("l'Évasion fait esquiver les coups de mêlée", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, -2, 0);
    world.cast(lame, "evasion");
    world.rolls = [0.5]; // < 75 % : esquive
    world.strike(enemy, "backstab", lame);
    assert.equal(world.eventsOf("evaded").length, 1);
    assert.equal(lame.state.hp, lame.state.maxHp);
  });

  it("Coup de pied : dégâts, silence 10 s qui interrompt et empêche les sorts, sans casser par les dégâts", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 0, Math.PI);
    const ally = world.spawn("a", "lame", 0, 1, -2, 0);
    world.cast(enemy, "firebolt", lame);
    world.run(0.5);
    world.cast(lame, "kick", enemy);
    assert.equal(enemy.state.hp, enemy.state.maxHp - 50);
    assert.ok(enemy.has("silenced"));
    assert.equal(enemy.state.castAbility, "", "l'incantation est interrompue");
    world.cast(enemy, "concentration");
    assert.ok(world.errors.some((e) => e.id === "e" && e.code === "silenced"));
    world.cast(ally, "backstab", enemy);
    assert.ok(enemy.has("silenced"), "les dégâts ne cassent pas le silence");
    world.run(10.1);
    assert.ok(!enemy.has("silenced"));
    assert.ok(!enemy.has("immuneMez") && !enemy.effects.some((e) => e.kind.startsWith("immune")), "pas d'immunité");
  });

  it("Coup de pied : une attaque de mêlée qui peut être esquivée (ni dégâts ni silence)", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 0, Math.PI);
    world.cast(enemy, "evasion");
    world.rolls = [0.1];
    world.cast(lame, "kick", enemy);
    assert.equal(world.eventsOf("evaded").length, 1);
    assert.equal(enemy.state.hp, enemy.state.maxHp);
    assert.ok(!enemy.has("silenced"));
  });

  it("Sprint double la vitesse, sans se cumuler avec le chant du Barde", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, 0);
    world.cast(lame, "sprint");
    assert.ok(lame.has("sprint"));
    world.combat.setInput(lame.id, { ...NO_INPUT, up: true });
    const z = lame.state.z;
    world.run(1);
    assert.ok(Math.abs(lame.state.z - z - 2 * MOVE_SPEED) < 0.2, `distance ${lame.state.z - z}`);
    world.combat.setInput(lame.id, NO_INPUT);
    const barde = world.spawn("b", "barde", 0, 0, lame.state.z - OFFSET_X * 0, 0);
    barde.state.x = lame.state.x;
    world.cast(barde, "speedSong");
    // Le Sprint est une action : le chant n'accélère la Lame qu'après 5 s de calme.
    world.run(0.1);
    assert.ok(!lame.has("speed"));
    world.run(4);
    assert.ok(lame.has("speed"));
    world.combat.setInput(lame.id, { ...NO_INPUT, up: true });
    const z2 = lame.state.z;
    world.run(1);
    assert.ok(Math.abs(lame.state.z - z2 - 2 * MOVE_SPEED) < 0.2, "le plus fort compte, pas le cumul");
  });

  it("combo : Lame empoisonnée juste après une Attaque dans le dos qui a porté, puis Gangrène", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.cast(lame, "poisonBlade", enemy);
    assert.ok(world.errors.some((e) => e.code === "combo"), "pas de combo sans ouverture");
    world.cast(lame, "backstab", enemy);
    assert.equal(lame.state.comboAbility, "backstab");
    world.cast(lame, "poisonBlade", enemy);
    world.run(2.05);
    assert.ok(enemy.has("poisoned"));
    assert.equal(lame.state.comboAbility, "poisonBlade");
    world.cast(lame, "gangrene", enemy);
    world.run(2.05);
    assert.ok(enemy.has("gangrene"));
    // La Lame arrête de frapper, et la cible tient jusqu'au bout du poison.
    world.combat.attack(lame.id);
    enemy.state.hp = enemy.state.maxHp = 5000;
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "gangrene")[0]?.amount, 350);
    // Le poison : 300 en 10 s.
    world.run(8);
    const poison = world.eventsOf("damage").filter((e) => e.abilityId === "poisonBlade");
    assert.equal(poison.reduce((sum, e) => sum + (e.amount ?? 0), 0), 300);
  });

  it("combo sur un bouton : la case de l'Attaque dans le dos enchaîne Lame empoisonnée puis Gangrène", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    enemy.state.hp = enemy.state.maxHp = 5000;
    world.cast(lame, "backstab", enemy);
    world.run(2.05); // un coup d'arme entre les deux ne casse plus l'enchaînement
    assert.equal(lame.state.comboAbility, "backstab");
    world.cast(lame, "backstab", enemy);
    assert.ok(enemy.has("poisoned"), "Lame empoisonnée");
    world.run(1.55);
    world.cast(lame, "backstab", enemy);
    assert.ok(enemy.has("gangrene"), "Gangrène");
    world.run(1.55); // Backstab's own cooldown
    world.cast(lame, "backstab", enemy);
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "backstab").length, 2, "fin de la chaîne : on recommence");
  });

  it("combo sur un bouton : la suite ne vaut que pour la cible du combo", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    const other = world.spawn("o", "barde", 1, 0.5, 0, 0);
    world.cast(lame, "backstab", enemy);
    world.run(0.05);
    lame.cooldowns.delete("backstab");
    world.cast(lame, "backstab", other);
    assert.ok(!other.has("poisoned"));
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "backstab" && e.targetId === "o").length, 1);
  });

  it("combo : une ouverture esquivée n'ouvre pas le combo", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 0, 0);
    world.cast(enemy, "evasion");
    world.rolls = [0.1];
    world.cast(lame, "backstab", enemy);
    assert.equal(world.eventsOf("evaded").length, 1);
    assert.equal(lame.state.comboAbility, "");
  });

  it("combo sur un bouton : si le combo expire avant que la technique parte, c'est la première qui part", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    enemy.state.hp = enemy.state.maxHp = 5000;
    world.cast(lame, "backstab", enemy);
    enemy.state.z += 30; // la cible s'éloigne
    lame.cooldowns.delete("backstab");
    world.cast(lame, "backstab", enemy); // en attente du contact, combo encore actif
    assert.equal(lame.state.queuedAbility, "backstab");
    world.run(COMBO_WINDOW + 0.2);
    enemy.state.z = lame.state.z + 2; // de nouveau au contact, dos tourné
    enemy.state.x = lame.state.x;
    world.run(0.1);
    assert.ok(!enemy.has("poisoned"));
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "backstab").length, 2);
    assert.ok(!world.errors.some((e) => e.code === "combo"));
  });

  it("changer de cible abandonne la technique en attente", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const far = world.spawn("a", "barde", 1, 0, 20, Math.PI);
    const near = world.spawn("b", "barde", 1, 0, 2, Math.PI);
    world.cast(gardien, "shieldBash", far);
    assert.equal(gardien.state.queuedAbility, "shieldBash");
    world.combat.setTarget(gardien.id, near.id);
    world.run(0.5);
    assert.ok(!near.has("stun"), "pas de stun sur l'autre cible");
    assert.equal(gardien.state.queuedAbility, "");
  });

  it("bots : canUse vérifie l'étape que l'appui lancerait vraiment", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.cast(lame, "backstab", enemy);
    world.run(0.05);
    // Backstab itself is cooling down, but the button would throw its follow-up, Poison Blade, which is ready.
    assert.ok(!lame.isReady("backstab", world.combat.now));
    assert.equal(world.combat.canUse(lame.id, "backstab"), true, "la case lancerait Lame empoisonnée");
  });

  it("combo : perdu si la suite ne part pas dans les 3 s", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.cast(lame, "backstab", enemy);
    world.run(COMBO_WINDOW - 0.1);
    assert.equal(lame.state.comboAbility, "backstab");
    world.run(0.2);
    assert.equal(lame.state.comboAbility, "");
    world.cast(lame, "backstab", enemy);
    assert.ok(!enemy.has("poisoned"), "la case relance l'Attaque dans le dos");
  });

  it("Brise armure : après une Attaque de flanc, +25 % de dégâts de mêlée reçus", () => {
    const lame = world.spawn("l", "lame", 0, 2, 0, -Math.PI / 2);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    world.cast(lame, "flankStrike", enemy);
    world.cast(lame, "armorBreak", enemy);
    world.run(2.05);
    assert.ok(enemy.has("armorBroken"));
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "armorBreak")[0]?.amount, 250);
    world.run(2); // coup normal : 70 × 1,25
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "auto").at(-1)?.amount, Math.round(70 * 1.25));
  });

  it("Gangrène : les soins reçus sont réduits de moitié", () => {
    const pretre = world.spawn("p", "pretre", 1, 0, 5, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    enemy.state.hp = 500;
    lame.effects.length = 0;
    // Pose la Gangrène directement (le combo est testé plus haut).
    (world.combat as unknown as { applyEffect: (...args: unknown[]) => void }).applyEffect(
      lame,
      { id: "gangrene", melee: true, nature: "physical", effects: [] },
      enemy,
      { type: "debuff", debuff: "gangrene", duration: 10 },
    );
    world.cast(pretre, "instantHeal", enemy);
    assert.equal(world.eventsOf("heal").at(-1)?.amount, 100);
  });

  it("Gangrène : le Renouveau et le Soin de groupe sont réduits aussi", () => {
    const pretre = world.spawn("p", "pretre", 1, 0, 5, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    enemy.state.hp = 300;
    (world.combat as unknown as { applyEffect: (...args: unknown[]) => void }).applyEffect(
      lame,
      { id: "gangrene", melee: true, nature: "physical", effects: [] },
      enemy,
      { type: "debuff", debuff: "gangrene", duration: 30 },
    );
    world.cast(pretre, "renew", enemy);
    world.run(3.05);
    const ticks = world.eventsOf("heal").filter((e) => e.abilityId === "renew" && e.targetId === "e");
    assert.ok(ticks.length >= 1 && ticks.every((e) => e.amount === 33), `tics ${ticks.map((e) => e.amount)}`);
    world.run(10);
    enemy.state.hp = 300;
    world.cast(pretre, "groupHeal");
    world.run(3.05);
    const share = world.eventsOf("heal").filter((e) => e.abilityId === "groupHeal" && e.targetId === "e").at(-1);
    // Seule la cible est blessée (le Prêtre est plein) : sa part est de 900, plafonnée à ce qui lui manque, puis /2.
    assert.equal(share?.amount, Math.round(Math.min(900, enemy.state.maxHp - 300) / 2));
  });

  it("Coup de pied intercepté : le Gardien prend les dégâts et le silence, pas sa cible", () => {
    const gardien = world.spawn("g", "gardien", 1, 1, 0);
    const arcaniste = world.spawn("a", "arcaniste", 1, 0, 0, Math.PI);
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    world.cast(gardien, "intercept", arcaniste);
    world.cast(arcaniste, "firebolt", lame);
    world.run(0.5);
    world.cast(lame, "kick", arcaniste);
    assert.equal(world.eventsOf("intercepted").length, 1);
    assert.ok(!arcaniste.has("silenced"));
    assert.equal(arcaniste.state.hp, arcaniste.state.maxHp);
    assert.ok(gardien.has("silenced"));
    assert.equal(gardien.state.hp, gardien.state.maxHp - 50);
    assert.equal(arcaniste.state.castAbility, "firebolt", "l'incantation de la cible protégée continue");
  });

  it("combo : une ouverture interceptée n'ouvre pas le combo", () => {
    const gardien = world.spawn("g", "gardien", 1, 1, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    world.cast(gardien, "intercept", enemy);
    world.cast(lame, "backstab", enemy);
    assert.equal(world.eventsOf("intercepted").length, 1);
    assert.equal(lame.state.comboAbility, "");
  });

  it("combo : refusé sur une autre cible que celle de l'ouverture", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 0, 0);
    const other = world.spawn("o", "barde", 1, 0.5, -1, 0);
    world.cast(lame, "backstab", enemy);
    assert.equal(lame.state.comboTarget, "e");
    world.cast(lame, "poisonBlade", other);
    assert.ok(world.errors.some((e) => e.code === "combo"));
    assert.equal(lame.state.queuedAbility, "");
  });

  it("silence : une incantation sous Concentration va au bout, mais le sort suivant est impossible", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 0, Math.PI);
    world.cast(enemy, "concentration");
    world.cast(enemy, "firebolt", lame);
    world.run(0.5);
    world.cast(lame, "kick", enemy);
    assert.ok(enemy.has("silenced"));
    assert.equal(enemy.state.castAbility, "firebolt");
    world.run(1.6);
    assert.ok(world.eventsOf("damage").some((e) => e.abilityId === "firebolt"), "le sort part");
    world.cast(enemy, "firebolt", lame);
    assert.equal(enemy.state.castAbility, "");
  });

  it("silence : le chant du Barde se coupe et ne peut pas être relancé pendant l'effet", () => {
    const lame = world.spawn("l", "lame", 0, 0, -2, 0);
    const barde = world.spawn("b", "barde", 1, 0, 0, Math.PI);
    world.cast(barde, "speedSong");
    assert.equal(barde.state.song, "speedSong");
    world.cast(lame, "kick", barde);
    assert.equal(barde.state.song, "");
    world.cast(barde, "speedSong");
    assert.equal(barde.state.song, "");
    world.run(10.1);
    world.cast(barde, "speedSong");
    assert.equal(barde.state.song, "speedSong");
  });

  it("Sprint sous snare : vitesse × 2 × 0,6", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 2, 0, -Math.PI / 2);
    world.cast(enemy, "flankStrike", lame);
    assert.ok(lame.has("snare"));
    world.cast(lame, "sprint");
    world.combat.setInput(lame.id, { ...NO_INPUT, up: true });
    const z = lame.state.z;
    world.run(1);
    assert.ok(Math.abs(lame.state.z - z - 1.2 * MOVE_SPEED) < 0.2, `distance ${lame.state.z - z}`);
  });
});

describe("Immunités aux contrôles", () => {
  it("relancer un mez sur une cible déjà mezzée ne le prolonge pas", () => {
    const barde = world.spawn("b", "barde", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 15, Math.PI);
    world.cast(barde, "mez", enemy);
    world.run(2.1);
    assert.ok(enemy.has("mez"));
    barde.cooldowns.clear(); // the mez cooldown is not what is tested
    world.cast(barde, "mez", enemy);
    world.run(2.1);
    // Appliqué à t = 2 s, le mez se termine à t = 22 s, sans avoir été rafraîchi par le second.
    world.run(18);
    assert.ok(!enemy.has("mez"));
  });

  // Control the target this many times, each once the one before has ended; the lengths held.
  const repeat = (caster: PlayerRuntime, target: PlayerRuntime, abilityId: string, kind: "root" | "stun", wait: number, times: number) => {
    const held: number[] = [];
    for (let i = 0; i < times; i++) {
      target.effects.filter((e) => e.kind === "bleeding").forEach((e) => (e.remaining = 0));
      caster.cooldowns.clear();
      world.cast(caster, abilityId, target);
      world.run(0.5);
      const effect = target.getEffect(kind);
      held.push(effect ? effect.duration : 0);
      world.run(wait - 0.5);
    }
    return held;
  };

  it("each root holds half as long as the one before; after three, immune for 15 s, then it starts over", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 6, Math.PI);
    // At 0, 15, 30, 45 and 60 s: the pace of Frost Nova.
    assert.deepEqual(repeat(arcaniste, enemy, "frostNova", "root", 15, 5), [ROOT_DURATION, ROOT_DURATION / 2, ROOT_DURATION / 4, 0, ROOT_DURATION]);
    assert.equal(world.eventsOf("immune").length, 1);
  });

  it("after 15 s without a control, the next one holds its whole length again", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 6, Math.PI);
    assert.deepEqual(repeat(arcaniste, enemy, "frostNova", "root", ROOT_DURATION + 15.5, 3), [ROOT_DURATION, ROOT_DURATION, ROOT_DURATION]);
  });

  it("a root does not shorten the stun that follows, and a second caster does not start the count again", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const other = world.spawn("b", "arcaniste", 0, 1, 0, 0);
    const gardien = world.spawn("g", "gardien", 0, 0, 4, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 6, Math.PI);
    assert.deepEqual(repeat(arcaniste, enemy, "frostNova", "root", 9, 1), [ROOT_DURATION]);
    assert.deepEqual(repeat(other, enemy, "frostNova", "root", 5, 1), [ROOT_DURATION / 2]);
    world.combat.setTarget("g", "e");
    world.rolls = [1, 1, 1, 1, 1, 1];
    assert.deepEqual(repeat(gardien, enemy, "shieldBash", "stun", 1, 1), [STUN_DURATION]);
  });

  it("a root broken early counts from the moment it broke", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 6, Math.PI);
    repeat(arcaniste, enemy, "frostNova", "root", 1, 1);
    enemy.getEffect("root")!.remaining = 0.01;
    world.run(15.3);
    assert.deepEqual(repeat(arcaniste, enemy, "frostNova", "root", 1, 1), [ROOT_DURATION]);
  });

  it("a shorter control does not cut short the one in place", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 6, Math.PI);
    repeat(arcaniste, enemy, "frostNova", "root", 1, 2);
    assert.ok(Math.abs(enemy.getEffect("root")!.remaining - (ROOT_DURATION - 2)) < 0.6, `${enemy.getEffect("root")!.remaining} s left`);
  });
});

describe("Règles communes", () => {
  it("se tourne tout seul vers l'ennemi visé en lançant un sort ou en activant l'attaque, pas sous mez", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, Math.PI);
    const enemy = world.spawn("e", "pretre", 1, 0, 10, Math.PI);
    world.cast(arcaniste, "firebolt", enemy);
    assert.equal(arcaniste.state.castAbility, "firebolt");
    assert.ok(Math.abs(arcaniste.state.facing) < 1e-6, `orientation ${arcaniste.state.facing}`);

    // Dos tourné : l'ennemi est derrière la Lame.
    const lame = world.spawn("l", "lame", 0, 0, 12, 0);
    world.combat.setTarget(lame.id, enemy.id);
    world.combat.attack(lame.id);
    assert.ok(Math.abs(Math.abs(lame.state.facing) - Math.PI) < 1e-6, `orientation ${lame.state.facing}`);

    // Sous mez : l'attaque activée ne le tourne pas (ce chemin ne passe pas par checkCanUse).
    const gardien = world.spawn("g", "gardien", 0, -3, 0, Math.PI);
    addEffect(gardien, "mez", 10, "x");
    world.combat.setTarget(gardien.id, enemy.id);
    world.combat.attack(gardien.id);
    assert.equal(gardien.state.facing, Math.PI, "sous mez, pas de rotation");

    // Jamais vers un allié.
    const pretre = world.spawn("p", "pretre", 0, 0, -5, 0);
    world.cast(pretre, "heal", arcaniste);
    assert.equal(pretre.state.facing, 0);

    // Clic droit tenu : l'orientation demandée suit la rotation.
    const steer = world.spawn("s", "arcaniste", 0, 4, 0, Math.PI);
    world.combat.setInput(steer.id, { up: false, down: false, left: false, right: false, steer: true, yaw: Math.PI });
    world.cast(steer, "firebolt", enemy);
    world.run(2.05);
    assert.ok(world.eventsOf("damage").some((e) => e.sourceId === "s"), "le sort part malgré le clic droit");
  });

  it("le root arrête net, puis la vitesse remonte jusqu'à la normale ; il casse aux dégâts", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "pretre", 1, 0, 10, Math.PI);
    world.cast(arcaniste, "freeze", enemy);
    world.run(1.6);
    assert.ok(enemy.has("root"));
    const root = enemy.getEffect("root")!;
    // Avance pendant 0,2 s : au début presque à l'arrêt, puis à mi-durée à environ la moitié de la vitesse.
    const stride = () => {
      const start = enemy.state.z;
      world.combat.setInput(enemy.id, { up: true, down: false, left: false, right: false });
      world.run(0.2);
      world.combat.setInput(enemy.id, { up: false, down: false, left: false, right: false });
      return Math.abs(enemy.state.z - start);
    };
    const early = stride();
    world.run(root.remaining - root.duration / 2);
    const middle = stride();
    world.run(root.remaining);
    assert.ok(!enemy.has("root"));
    const free = stride();
    assert.ok(early < free * 0.1, `début ${early} contre ${free}`);
    assert.ok(Math.abs(middle / free - 0.5) < 0.1, `mi-durée ${middle} contre ${free}`);
  });

  it("le root casse aux dégâts", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "pretre", 1, 0, 10, Math.PI);
    world.cast(arcaniste, "freeze", enemy);
    world.run(1.6);
    assert.ok(enemy.has("root"));
    world.cast(arcaniste, "firebolt", enemy);
    world.run(2.6);
    assert.ok(!enemy.has("root"));
  });

  it("on ne peut pas attaquer un allié ni soigner un ennemi", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const ally = world.spawn("x", "arcaniste", 0, 0, 5, Math.PI);
    const enemy = world.spawn("e", "lame", 1, 0, 8, Math.PI);
    world.cast(ally, "firebolt", pretre);
    assert.equal(world.errors.at(-1)?.code, "notHostile");
    world.combat.setTarget(pretre.id, enemy.id);
    world.cast(pretre, "resurrect");
    assert.equal(world.errors.at(-1)?.code, "hostile");
  });
});

// Raccourci pour construire une commande de déplacement.
const keys = (pressed: Partial<MoveInput> = {}): MoveInput => ({ ...NO_INPUT, ...pressed });

describe("Contrôles", () => {
  it("Z avance dans la direction du personnage, Q et D le font pivoter sur place", () => {
    const lame = world.spawn("l", "lame", 1, 0, 0, 0);
    world.combat.setInput(lame.id, keys({ up: true }));
    world.run(1);
    assert.ok(lame.state.z > 5 && Math.abs(lame.state.x - OFFSET_X) < 1e-3);
    world.combat.setInput(lame.id, keys({ right: true }));
    const z = lame.state.z;
    world.run(0.5);
    assert.equal(lame.state.z, z);
    assert.ok(lame.state.facing > 1);
  });

  it("on recule moins vite qu'on n'avance", () => {
    const lame = world.spawn("l", "lame", 1, 0, 0, Math.PI);
    world.combat.setInput(lame.id, keys({ down: true }));
    world.run(1);
    assert.ok(Math.abs(lame.state.z - MOVE_SPEED * BACKWARD_SPEED_FACTOR) < 0.01, `z = ${lame.state.z}`);
  });

  it("clic droit maintenu : Q et D font un pas de côté sans tourner", () => {
    const lame = world.spawn("l", "lame", 1, 0, 0, 0);
    world.combat.setInput(lame.id, keys({ right: true, steer: true, yaw: 0 }));
    world.run(0.5);
    assert.ok(lame.state.x > OFFSET_X + 2 && Math.abs(lame.state.z) < 1e-3);
    assert.equal(lame.state.facing, 0);
  });

  it("pivoter n'interrompt pas une incantation, avancer si", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 20, Math.PI);
    world.cast(arcaniste, "firebolt", enemy);
    world.combat.setInput(arcaniste.id, keys({ left: true }));
    world.run(0.2);
    assert.equal(world.interrupts.length, 0);
    world.combat.setInput(arcaniste.id, keys({ up: true }));
    world.run(0.1);
    assert.equal(world.interrupts.at(-1)?.reason, "move");
  });

  it("activer l'attaque suit l'ennemi ciblé ; le pas de côté garde le suivi, avancer le lâche", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, Math.PI);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 10, Math.PI);
    world.combat.setTarget(lame.id, enemy.id);
    world.combat.attack(lame.id);
    world.run(2);
    const gap = Math.hypot(enemy.state.x - lame.state.x, enemy.state.z - lame.state.z);
    assert.ok(gap <= STICK_DISTANCE + 0.01, `encore à ${gap} m`);
    world.combat.setInput(lame.id, keys({ left: true, steer: true, yaw: 0 }));
    world.run(0.5);
    assert.equal(lame.state.lock, "stick");
    world.combat.setInput(lame.id, keys({ up: true }));
    world.run(0.05);
    assert.equal(lame.state.lock, "");

    // Un appui bref, lâché avant le tic suivant, lâche aussi le suivi : le personnage ne revient pas sur sa cible.
    world.combat.setInput(lame.id, keys({}));
    world.combat.attack(lame.id);
    world.run(2);
    assert.equal(lame.state.lock, "stick");
    world.combat.setInput(lame.id, keys({ down: true }));
    world.combat.setInput(lame.id, keys({}));
    assert.equal(lame.state.lock, "", "appui bref");

    // The attack still on, a press takes the following up again; one more, or ten, changes nothing.
    world.combat.attack(lame.id);
    assert.equal(lame.state.attacking, true);
    assert.equal(lame.state.lock, "stick", "réactiver reprend le suivi");
    for (let i = 0; i < 10; i++) world.combat.attack(lame.id);
    assert.equal(lame.state.attacking, true);
    assert.equal(lame.state.lock, "stick");

    // On the move too, without the following (let go at once).
    world.combat.setInput(lame.id, keys({ up: true }));
    world.combat.attack(lame.id);
    assert.equal(lame.state.attacking, true);
    assert.equal(lame.state.lock, "");
  });

  it("another enemy targeted in the middle of the attack is followed in turn; not once let go, nor after a death", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, 0);
    const first = world.spawn("e", "arcaniste", 1, 0, 10, Math.PI);
    const second = world.spawn("f", "arcaniste", 1, 10, 0, Math.PI);
    world.combat.setTarget(lame.id, first.id);
    world.combat.attack(lame.id);
    world.run(0.3);
    world.combat.setTarget(lame.id, second.id);
    assert.equal(lame.state.lock, "stick");
    world.run(2.5);
    assert.ok(second.state.hp < second.state.maxHp, "struck");
    world.combat.setInput(lame.id, keys({ up: true }));
    world.combat.setInput(lame.id, keys({}));
    world.combat.setTarget(lame.id, first.id);
    assert.equal(lame.state.lock, "", "let go by moving");
    assert.ok(lame.state.attacking);
    world.combat.attack(lame.id);
    world.combat.zoneDamage(first.id, 1e6);
    world.combat.setTarget(lame.id, second.id);
    assert.equal(lame.state.lock, "", "after a death");
  });

  it("a melee technique still recharging sticks to the enemy and goes off once ready", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 10, Math.PI);
    world.combat.setTarget(gardien.id, enemy.id);
    gardien.cooldowns.set("powerStrike", world.combat.now + 2);
    world.combat.useAbility(gardien.id, "powerStrike");
    assert.equal(gardien.state.lock, "stick", "it runs to the enemy");
    assert.equal(gardien.state.queuedAbility, "powerStrike", "the press waits");
    const strikes = () => world.eventsOf("damage").filter((e) => e.abilityId === "powerStrike").length;
    world.run(1.5);
    assert.equal(strikes(), 0, "not before its cooldown ends");
    world.run(1);
    assert.equal(strikes(), 1, "struck once ready");
    assert.equal(gardien.state.queuedAbility, "");
  });

  it("une technique de mêlée suit l'ennemi ; viser un allié ou couper l'attaque ne suit pas", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 10, Math.PI);
    world.combat.setTarget(gardien.id, enemy.id);
    world.combat.useAbility(gardien.id, "powerStrike");
    assert.equal(gardien.state.lock, "stick");
    world.run(2);
    const gap = Math.hypot(enemy.state.x - gardien.state.x, enemy.state.z - gardien.state.z);
    assert.ok(gap <= STICK_DISTANCE + 0.01, `encore à ${gap} m`);

    const pretre = world.spawn("p", "pretre", 0, 4, 0, 0);
    const allie = world.spawn("a", "lame", 0, 4, 10, 0);
    world.combat.setTarget(pretre.id, allie.id);
    world.combat.attack(pretre.id);
    assert.equal(pretre.state.lock, "", "pas de suivi sur un allié");

    // Couper l'attaque (les bots seulement) arrête le suivi.
    world.combat.stopAttack(gardien.id);
    assert.equal(gardien.state.attacking, false);
    assert.equal(gardien.state.lock, "", "couper l'attaque arrête le suivi");

    // Activer l'attaque pendant une incantation ne suit pas : le suivi la couperait.
    const mage = world.spawn("m", "arcaniste", 0, -4, 0, 0);
    world.combat.setTarget(mage.id, enemy.id);
    world.combat.useAbility(mage.id, "firebolt");
    assert.equal(mage.state.castAbility, "firebolt");
    world.combat.attack(mage.id);
    assert.equal(mage.state.lock, "");
    world.run(0.3);
    assert.equal(mage.state.castAbility, "firebolt", "incantation intacte");

    const bot = world.spawn("b", "lame", 0, 8, 0, 0);
    bot.state.isBot = true;
    world.combat.setTarget(bot.id, enemy.id);
    world.combat.attack(bot.id);
    assert.equal(bot.state.lock, "", "pas de suivi automatique pour un bot");
  });

  it("le stick tient sous root : face à la cible, il avance dès que le root le permet ; il se lâche à la mort de la cible", () => {
    const lame = world.spawn("l", "lame", 0, 0, 0, 0);
    const arcaniste = world.spawn("a", "arcaniste", 1, 0, 14, Math.PI);
    world.combat.setTarget(lame.id, arcaniste.id);
    world.cast(arcaniste, "freeze", lame);
    world.run(1.6);
    assert.ok(lame.has("root"));
    // Posé en étant rooté : accepté.
    world.combat.attack(lame.id);
    assert.equal(lame.state.lock, "stick");
    // L'arcaniste passe sur le côté : la Lame pivote pour lui faire face, sans encore avancer (root tout frais).
    arcaniste.state.x += 10;
    arcaniste.state.z = lame.state.z + 1;
    world.run(0.1);
    assert.equal(lame.state.lock, "stick");
    const wanted = facingTowards(lame.state, arcaniste.state);
    assert.ok(Math.abs(Math.atan2(Math.sin(lame.state.facing - wanted), Math.cos(lame.state.facing - wanted))) < 0.05, "face à la cible");
    assert.ok(Math.abs(lame.state.x - OFFSET_X) < 0.05, "presque immobile sous root");
    // Le root s'estompe : elle avance vers la cible.
    world.run(6);
    assert.equal(lame.state.lock, "stick");
    assert.ok(lame.state.x - OFFSET_X > 2, `avance sous root déclinant (${(lame.state.x - OFFSET_X).toFixed(2)} m)`);
    // Cible morte : le stick se lâche.
    arcaniste.state.hp = 0;
    assert.ok(!arcaniste.alive);
    world.run(0.1);
    assert.equal(lame.state.lock, "");
  });
});

describe("Suivi de cible, root et incantation", () => {
  it("recevoir un root interrompt l'incantation en cours, sauf sous Concentration", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const arcaniste = world.spawn("a", "arcaniste", 1, 0, 10, Math.PI);
    world.cast(pretre, "heal");
    world.cast(arcaniste, "freeze", pretre);
    world.run(1.6);
    assert.ok(pretre.has("root"));
    assert.equal(pretre.state.castAbility, "", "incantation interrompue par le root");
    assert.equal(world.interrupts.at(-1)?.reason, "cc");

    // Under Concentration: Frost Nova (instant, its roots at 0.39 s) roots the mage during its Fireball (1.5 s) without
    // interrupting it.
    // Within the Nova's 7 m (since 2026-12-20).
    const mage = world.spawn("m", "arcaniste", 0, 1, 5, 0);
    world.cast(mage, "concentration");
    world.cast(mage, "firebolt", arcaniste);
    world.cast(arcaniste, "frostNova");
    world.run(0.5);
    assert.ok(mage.has("root"), "rooté par la Nova");
    assert.equal(mage.state.castAbility, "firebolt", "incantation protégée");
  });

  it("un lanceur qui attaque reste où il est (trait à distance), et peut incanter", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const enemy = world.spawn("x", "lame", 1, 0, 12, 0);
    world.combat.setTarget(pretre.id, enemy.id);
    world.combat.attack(pretre.id);
    world.run(0.2);
    assert.ok(!pretre.isMoving, "no following: the bolt reaches from here");
    assert.equal(pretre.state.lock, "");
    world.combat.useAbility(pretre.id, "heal");
    assert.equal(pretre.state.castAbility, "heal", "l'incantation démarre");
    const z = pretre.state.z;
    world.run(2.1);
    assert.ok(Math.abs(pretre.state.z - z) < 1e-6, "plus d'avance pendant l'incantation");
    assert.ok(world.eventsOf("heal").some((e) => e.sourceId === "p"), "le soin part");
  });

  it("suivi (mêlée) : un sort refusé ne lâche pas le suivi ; une touche de déplacement empêche toujours d'incanter", () => {
    // A caster does not follow its target any more (ranged basic attack): the follow is set by hand here.
    const mage = world.spawn("m", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 40, Math.PI);
    world.combat.setTarget(mage.id, enemy.id);
    world.combat.attack(mage.id);
    mage.state.lock = "stick";
    world.run(0.2);
    world.combat.useAbility(mage.id, "firebolt");
    assert.equal(world.errors.at(-1)?.code, "outOfRange");
    assert.equal(mage.state.lock, "stick", "suivi conservé");
    assert.equal(mage.state.castAbility, "");
    // Pas de côté (garde le suivi) : on bouge soi-même, le sort est refusé et le suivi reste.
    enemy.state.z = mage.state.z + 15;
    world.combat.setInput(mage.id, keys({ left: true, steer: true, yaw: 0 }));
    world.run(0.1);
    world.combat.useAbility(mage.id, "firebolt");
    assert.equal(world.errors.at(-1)?.code, "castWhileMoving");
    assert.equal(mage.state.lock, "stick");
  });
});

describe("Gardien : nouvelles compétences", () => {
  // Accès aux méthodes internes pour préparer une situation (effet déjà posé).
  const addTestEffect = (p: PlayerRuntime, kind: EffectKind, duration: number) => addEffect(p, kind, duration, "test");

  it("la Charge fonce sur la cible, puis frappe et stun à l'arrivée", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 15, Math.PI);
    world.cast(gardien, "charge", enemy);
    assert.ok(gardien.state.charging);
    world.run(1);
    assert.ok(!gardien.state.charging);
    const gap = Math.hypot(gardien.state.x - enemy.state.x, gardien.state.z - enemy.state.z);
    assert.ok(gap <= 3 && gap >= 1.4, `arrêt au contact, sans traverser la cible (${gap.toFixed(2)} m)`);
    assert.ok(world.eventsOf("damage").some((e) => e.abilityId === "charge" && e.amount === 100));
    assert.ok(enemy.has("stun"));
    assert.ok(gardien.state.attacking, "la Charge lance l'attaque");
  });

  it("la Charge exige 10 m au moins", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 6, Math.PI);
    world.cast(gardien, "charge", enemy);
    assert.equal(world.errors.at(-1)?.code, "tooClose");
    assert.ok(!gardien.state.charging);
  });

  it("la Charge passe l'esquive ; sur une cible immunisée au stun, elle ne fait que ses dégâts", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 15, Math.PI);
    world.cast(enemy, "evasion");
    addTestEffect(enemy, "immuneStun", 30);
    world.rolls = [0, 0, 0, 0];
    world.cast(gardien, "charge", enemy);
    world.run(1);
    assert.equal(world.eventsOf("evaded").filter((e) => e.abilityId === "charge").length, 0);
    assert.ok(!enemy.has("stun"));
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "charge").length, 1);
  });

  it("Coup puissant : 65 dégâts quelle que soit la position", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 2, Math.PI); // face au Gardien
    world.strike(gardien, "powerStrike", enemy);
    assert.equal(enemy.state.hp, enemy.state.maxHp - 65);
  });

  it("Frappe handicapante : dans le dos, 100 dégâts et snare de 40 %", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const enemy = world.spawn("e", "barde", 1, 0, 2, 0); // dos tourné au Gardien
    world.strike(gardien, "cripplingStrike", enemy);
    assert.equal(enemy.state.hp, enemy.state.maxHp - 100);
    assert.equal(enemy.getEffect("snare")?.value, 0.4);
  });

  it("Provocation : interrompt, arrête, retourne la cible et réduit ses dégâts sur les autres", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const pretre = world.spawn("p", "pretre", 0, 0, 20, Math.PI);
    const enemy = world.spawn("e", "arcaniste", 1, 0, 10, 0); // regarde le Prêtre, dos au Gardien
    world.cast(enemy, "firebolt", pretre);
    world.run(0.5);
    world.cast(gardien, "taunt", enemy);
    assert.equal(world.interrupts.at(-1)?.reason, "taunt");
    assert.ok(enemy.has("taunted") && enemy.has("halted"));
    assert.ok(Math.abs(Math.abs(enemy.state.facing) - Math.PI) < 0.01, "tournée vers le Gardien");
    // Pendant la provocation, un Trait de feu sur le Prêtre fait moitié moins de dégâts.
    enemy.state.facing = 0;
    world.run(0.6);
    world.cast(enemy, "firebolt", pretre);
    world.run(2.6);
    assert.equal(pretre.state.hp, pretre.state.maxHp - 125);
  });

  it("Cri de ralliement : retire les contrôles magiques et en protège, pas des physiques", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 0, 3, 0, 0);
    const barde = world.spawn("b", "barde", 1, 3, 15, Math.PI);
    const ennemi = world.spawn("e", "gardien", 1, 3, 2, Math.PI);
    world.cast(barde, "mez", lame);
    world.run(2.1);
    assert.ok(lame.has("mez"));
    world.cast(gardien, "rallyCry");
    assert.ok(!lame.has("mez"));
    assert.ok(lame.has("magicImmune") && gardien.has("magicImmune"));
    // Un nouveau mez est résisté ; le Coup de bouclier (physique) passe.
    lame.effects = lame.effects.filter((e) => e.kind !== "immuneMez");
    barde.cooldowns.clear();
    world.cast(barde, "mez", lame);
    world.run(2.1);
    assert.ok(!lame.has("mez"));
    assert.ok(world.eventsOf("immune").some((e) => e.detail === "magic"));
    world.cast(ennemi, "shieldBash", lame);
    assert.ok(lame.has("stun"));
  });

  it("Rempart : le groupe proche ne subit aucune attaque de mêlée, le Gardien se fige", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const pretre = world.spawn("p", "pretre", 0, 0, 10, 0);
    const lointain = world.spawn("x", "pretre", 0, 0, 45, 0);
    const lame = world.spawn("l", "lame", 1, 0, 8, 0); // dans le dos du Prêtre
    world.cast(gardien, "rampart");
    world.run(0.1);
    assert.ok(pretre.has("meleeImmune") && gardien.has("meleeImmune"));
    assert.ok(!lointain.has("meleeImmune"));
    world.cast(lame, "backstab", pretre);
    assert.equal(pretre.state.hp, pretre.state.maxHp);
    assert.ok(world.eventsOf("immune").some((e) => e.detail === "melee"));
    world.cast(gardien, "taunt", lame);
    assert.equal(world.errors.at(-1)?.code, "incapacitated");
    // Un allié qui entre dans la zone est protégé aussi.
    lointain.state.z = 20;
    world.run(0.1);
    assert.ok(lointain.has("meleeImmune"));
  });

  it("Rempart : s'arrête si le Gardien est mez", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const barde = world.spawn("b", "barde", 1, 0, 15, Math.PI);
    world.cast(gardien, "rampart");
    world.cast(barde, "mez", gardien);
    world.run(2.1);
    assert.ok(gardien.has("mez"));
    assert.ok(!gardien.has("rampart"));
    world.run(0.1);
    assert.ok(!gardien.has("meleeImmune"));
  });

  it("Guard still blocks when the Guardian and the ally move", () => {
    const gardien = world.spawn("g", "gardien", 0, 1, 0);
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, -2, 0); // dans le dos du Prêtre
    world.cast(gardien, "guard");
    gardien.input = { ...NO_INPUT, left: true, steer: true };
    pretre.input = { ...NO_INPUT, left: true, steer: true };
    world.strike(lame, "backstab", pretre);
    assert.equal(world.eventsOf("blocked")[0]?.detail, "g");
    assert.equal(pretre.state.hp, pretre.state.maxHp);
  });
});

describe("Priest: 3v3 catalogue", () => {
  const gap = (a: PlayerRuntime, b: PlayerRuntime) => Math.hypot(a.state.x - b.state.x, a.state.z - b.state.z);

  it("Smite: after 2 s, three bolts of 120 fall one after the other; the next spell with a cast time is instant", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const ally = world.spawn("a", "lame", 0, 2, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 10, Math.PI);
    ally.state.hp = 500;
    world.cast(pretre, "smite", foe);
    assert.equal(pretre.state.castAbility, "smite");
    world.run(2.1);
    assert.equal(world.eventsOf("damage").filter((e) => e.abilityId === "smite").length, 1, "the first bolt");
    world.run(0.7);
    const bolts = world.eventsOf("damage").filter((e) => e.abilityId === "smite");
    assert.deepEqual(bolts.map((e) => e.amount), [120, 120, 120]);
    assert.ok(pretre.has("quickened"));
    world.cast(pretre, "heal", ally);
    assert.equal(pretre.state.castAbility, "", "no cast bar");
    assert.equal(ally.state.hp, 800);
    assert.ok(!pretre.has("quickened"), "one spell only");
    pretre.cooldowns.clear(); // the heal cooldown is not what is tested
    world.cast(pretre, "heal", ally);
    assert.equal(pretre.state.castAbility, "heal");
    // A Smite cast at once by the fervour gives none back.
    world.run(6);
    addEffect(pretre, "quickened", 5, pretre.id);
    const other = world.spawn("o", "lame", 1, 0, 12, Math.PI);
    world.cast(pretre, "smite", other);
    assert.ok(world.eventsOf("damage").some((e) => e.abilityId === "smite" && e.targetId === other.id));
    assert.ok(!pretre.has("quickened"));
  });

  it("Smite's fervour works on any spell with a cast time, is not spent by an instant one, and ends after 5 s", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const ally = world.spawn("a", "lame", 0, 2, 0, 0);
    addEffect(pretre, "quickened", 5, pretre.id);
    world.cast(pretre, "divineShield", ally);
    assert.ok(pretre.has("quickened"), "an instant spell does not spend it");
    world.cast(pretre, "buffHp", ally);
    assert.equal(pretre.state.castAbility, "", "the buff is instant");
    assert.ok(ally.has("buffHp"));
    assert.ok(!pretre.has("quickened"));
    addEffect(pretre, "quickened", 5, pretre.id);
    world.run(5.1);
    assert.ok(!pretre.has("quickened"));
  });

  it("Divine Shield absorbs 350 damage, then lets the rest through and is gone", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const ally = world.spawn("a", "lame", 0, 2, 0, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 10, Math.PI);
    world.cast(pretre, "divineShield", ally);
    assert.equal(ally.getEffect("divineShield")?.value, 350);
    world.combat.setTarget(foe.id, ally.id);
    let dealt = 0;
    for (let i = 0; i < 3 && ally.has("divineShield"); i++) {
      world.cast(foe, "firebolt", ally);
      world.run(4);
    }
    dealt = world.eventsOf("absorbed").reduce((sum, e) => sum + (e.amount ?? 0), 0);
    assert.equal(dealt, 350);
    assert.ok(!ally.has("divineShield"));
    const through = world.eventsOf("damage").filter((e) => e.targetId === ally.id).reduce((sum, e) => sum + (e.amount ?? 0), 0);
    assert.equal(ally.state.hp, ally.state.maxHp - through);
  });

  it("Divine Shield ends after 6 s, and a hit it takes whole does not interrupt a cast", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    world.cast(pretre, "divineShield", pretre);
    world.cast(pretre, "heal", pretre);
    foe.swingTimer = 0;
    world.combat.setTarget(foe.id, pretre.id);
    world.combat.attack(foe.id);
    world.run(0.2);
    assert.ok(world.eventsOf("absorbed").length > 0);
    assert.equal(pretre.state.castAbility, "heal");
    assert.equal(pretre.state.hp, pretre.state.maxHp);
    world.combat.stopAttack(foe.id);
    world.run(6);
    assert.ok(!pretre.has("divineShield"));
  });

  it("Pillar of Light, cast in 1 s, bursts 1.2 s later where the target stood: 250 damage and a toss, only for those still in it", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const stays = world.spawn("s", "lame", 1, 0, 12, Math.PI);
    const near = world.spawn("n", "arcaniste", 1, 3, 12, Math.PI);
    const leaves = world.spawn("l", "barde", 1, -3, 12, Math.PI);
    world.cast(pretre, "lightPillar", stays);
    // The cast (1 s), then the mark on the ground (1.2 s).
    world.run(1.05);
    world.run(1);
    assert.equal(world.eventsOf("damage").length, 0, "nothing before the burst");
    leaves.state.x -= 5;
    world.run(0.3);
    const hits = world.eventsOf("damage").filter((e) => e.abilityId === "lightPillar");
    assert.deepEqual(hits.map((e) => e.targetId).sort(), ["n", "s"]);
    assert.ok(hits.every((e) => e.amount === 250));
    assert.equal(stays.state.forced, "toss");
    assert.equal(near.state.forced, "toss");
    assert.equal(leaves.state.forced, "");
    assert.equal(world.combat.canUse(stays.id, "sprint"), false, "nothing to do in the air");
    const z = stays.state.z;
    world.run(0.9);
    assert.equal(stays.state.forced, "");
    assert.ok(Math.abs(stays.state.z - z) < 1e-6, "lands where it was");
  });

  it("blinded: weapon hits miss until it ends", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    addEffect(foe, "blinded", 3, pretre.id);
    foe.swingTimer = 0;
    world.combat.setTarget(foe.id, pretre.id);
    world.combat.attack(foe.id);
    world.run(2.5);
    assert.ok(world.eventsOf("missed").length >= 1);
    assert.equal(pretre.state.hp, pretre.state.maxHp);
    world.run(3);
    assert.ok(!foe.has("blinded"));
    assert.ok(pretre.state.hp < pretre.state.maxHp, "hits land again afterwards");
  });

  // (No ability pacifies yet: the effect is kept for the Dawn Blade's Contre-jour, see gdd-3v3.md.)
  it("pacified: the cast is cut, no attack nor ability, but it can walk, and damage does not end it", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const ally = world.spawn("a", "lame", 0, 1, 12, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 10, Math.PI);
    world.cast(foe, "firebolt", pretre);
    world.run(0.2);
    assert.equal(foe.state.castAbility, "firebolt");
    world.combat["applyEffect"](pretre, getAbility("smite")!, foe, { type: "pacify", duration: 4 });
    assert.ok(foe.has("pacified"));
    assert.equal(foe.state.castAbility, "", "its cast is cut");
    world.combat.useAbility(foe.id, "firebolt");
    assert.equal(world.errors.at(-1)?.code, "pacified");
    ally.swingTimer = 0;
    world.combat.setTarget(ally.id, foe.id);
    world.combat.attack(ally.id);
    world.run(0.2);
    assert.ok(foe.state.hp < foe.state.maxHp);
    assert.ok(foe.has("pacified"), "damage does not wake it");
    const z = foe.state.z;
    world.combat.setInput(foe.id, { ...NO_INPUT, up: true });
    world.run(0.5);
    assert.notEqual(foe.state.z, z, "it can walk");
    world.run(4);
    assert.ok(!foe.has("pacified"));
  });

  it("Holy Shockwave pushes the enemies within 5 m 12 m back, without stun", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const close = world.spawn("c", "lame", 1, 0, 3, Math.PI);
    const far = world.spawn("f", "lame", 1, 0, 9, Math.PI);
    world.cast(pretre, "holyShockwave");
    assert.equal(close.state.forced, "knockback");
    assert.equal(far.state.forced, "");
    world.run(0.9);
    assert.ok(Math.abs(gap(pretre, close) - 15) < 0.3, `12 m further (${gap(pretre, close).toFixed(2)} m)`);
    assert.ok(!close.has("stun"));
  });

  it("Call of Faith hauls an ally to 2 m from the Priest", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const ally = world.spawn("a", "lame", 0, 0, 15, 0);
    world.cast(pretre, "faithCall", ally);
    // Instant.
    assert.equal(ally.state.forced, "rescue");
    world.run(0.8);
    assert.equal(ally.state.forced, "");
    assert.ok(Math.abs(gap(pretre, ally) - 2) < 0.2, `2 m from the Priest (${gap(pretre, ally).toFixed(2)} m)`);
  });

  it("Step of Light leaves a halo that heals the allies within 5 m of the start for 3 s, then moves the Priest 8 m the way it faces", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const ally = world.spawn("a", "lame", 0, 4.5, 0, 0);
    const farAlly = world.spawn("b", "lame", 0, 0, 8, 0);
    ally.state.hp = 500;
    farAlly.state.hp = 500;
    pretre.state.hp = 500;
    world.cast(pretre, "lightStep");
    assert.equal(ally.state.hp, 550);
    assert.equal(pretre.state.hp, 550, "the Priest is healed once, as it leaves");
    assert.ok(Math.abs(pretre.state.z - 8) < 1e-6);
    world.run(1.1);
    assert.equal(ally.state.hp, 600);
    world.run(1);
    assert.equal(ally.state.hp, 650);
    world.run(2);
    assert.equal(ally.state.hp, 650, "the halo has faded");
    assert.equal(farAlly.state.hp, 500, "the halo is where the Priest left, not where it lands");
    assert.equal(pretre.state.hp, 550);
  });

  it("Step of Light goes the way the Priest is asked to move, not the way it faces", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    world.combat.setInput(pretre.id, { ...NO_INPUT, down: true });
    world.cast(pretre, "lightStep");
    assert.ok(pretre.state.z < -7.5, `backwards (${pretre.state.z.toFixed(2)})`);
  });

  it("Smite that kills still gives its fervour; reflected, it gives none to the Guardian", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 10, Math.PI);
    foe.state.hp = 50;
    world.cast(pretre, "smite", foe);
    world.run(2.1);
    assert.ok(!foe.alive);
    assert.ok(pretre.has("quickened"));
    const gardien = world.spawn("g", "gardien", 1, 0, 8, Math.PI);
    addEffect(gardien, "spellReflect", 5, gardien.id);
    pretre.cooldowns.clear();
    pretre.effects = [];
    pretre.state.effects.clear();
    world.cast(pretre, "smite", gardien);
    world.run(2.1);
    assert.ok(!gardien.has("quickened"));
    assert.ok(pretre.state.hp < pretre.state.maxHp);
  });

  it("Pillar of Light still bursts if the Priest died meanwhile", () => {
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const foe = world.spawn("f", "gardien", 1, 0, 15, Math.PI);
    world.cast(pretre, "lightPillar", foe);
    world.run(1.05);
    pretre.state.hp = 0;
    world.run(1.3);
    assert.ok(world.eventsOf("damage").some((e) => e.abilityId === "lightPillar" && e.targetId === foe.id));
  });

  it("Step of Light stops at a wall, and is refused while rooted", () => {
    const wall = { x: OFFSET_X, z: 4, ry: 0, minX: -4, maxX: 4, minZ: -0.3, maxZ: 0.3, bottom: 0, top: 3, move: true, sight: true };
    useArena(testArenaMap({ boxes: [wall] }));
    try {
      const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
      world.cast(pretre, "lightStep");
      assert.ok(pretre.state.z > 1 && pretre.state.z < 4, `in front of the wall (${pretre.state.z.toFixed(2)})`);
      pretre.cooldowns.clear();
      addEffect(pretre, "root", 5, "test");
      world.cast(pretre, "lightStep");
      assert.equal(world.errors.at(-1)?.code, "rooted");
    } finally {
      useArena(testArenaMap());
    }
  });
});

describe("Guardian: 3v3 catalogue", () => {
  const gap = (a: PlayerRuntime, b: PlayerRuntime) => Math.hypot(a.state.x - b.state.x, a.state.z - b.state.z);

  it("Battering Ram hits, then throws the target 13 m back in 1 s, unable to act meanwhile", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    world.cast(gardien, "batteringRam", foe);
    assert.equal(foe.state.forced, "", "the run-up first");
    world.run(0.41);
    assert.ok(world.eventsOf("damage").some((e) => e.abilityId === "batteringRam" && e.amount === 50));
    assert.equal(foe.state.forced, "knockback");
    world.run(0.5);
    assert.ok(Math.abs(gap(gardien, foe) - 8.5) < 0.7, `half way at mid-flight (${gap(gardien, foe).toFixed(2)} m)`);
    assert.equal(world.combat.canUse(foe.id, "kick"), false);
    world.run(0.6);
    assert.equal(foe.state.forced, "");
    assert.ok(Math.abs(gap(gardien, foe) - 15) < 0.2, `13 m further (${gap(gardien, foe).toFixed(2)} m)`);
    assert.ok(!foe.has("stun"), "no stun in the open");
  });

  it("Battering Ram is lost when its Guardian is stunned in the run-up, or the target far away; it needs the weapon", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    const swing = (during: () => void) => {
      gardien.effects = [];
      gardien.cooldowns.clear();
      world.cast(gardien, "batteringRam", foe);
      world.run(0.2);
      during();
      world.run(0.4);
    };
    swing(() => addEffect(gardien, "stun", 1, "f"));
    swing(() => (foe.state.z = 9));
    foe.state.z = 2;
    swing(() => (gardien.forced = { elapsed: 0, duration: 1, travelled: 0, direction: { x: 0, z: -1 }, progress: () => 0 } as unknown as NonNullable<typeof gardien.forced>));
    gardien.forced = null;
    assert.equal(foe.state.hp, foe.state.maxHp);
    assert.equal(foe.state.forced, "");
    foe.state.z = 2;
    gardien.effects = [];
    gardien.cooldowns.clear();
    addEffect(gardien, "disarmed", 4, "f");
    world.cast(gardien, "batteringRam", foe);
    assert.equal(world.errors.at(-1)?.code, "disarmed");
  });

  it("Battering Ram against a wall stuns 3 s", () => {
    // A wall 3 m behind the target.
    const wall = { x: OFFSET_X, z: 5.5, ry: 0, minX: -4, maxX: 4, minZ: -0.3, maxZ: 0.3, bottom: 0, top: 3, move: true, sight: true };
    useArena(testArenaMap({ boxes: [wall] }));
    try {
      const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
      const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
      world.cast(gardien, "batteringRam", foe);
      world.run(1.2);
      assert.equal(foe.state.forced, "");
      assert.ok(foe.state.z < 5.5, "stopped by the wall");
      assert.ok(foe.has("stun"));
      assert.ok(Math.abs(foe.getEffect("stun")!.duration - 3) < 1e-6);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("Battering Ram against an ice wall stuns too, where any other throw goes over it", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const pretre = world.spawn("p", "pretre", 0, 0, 0, 0);
    const mage = world.spawn("m", "arcaniste", 0, 0, 9, Math.PI);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    world.combat.useAbility(mage.id, "iceWall", false, { angle: Math.PI, at: { x: OFFSET_X, z: 5 } });
    world.run(0.5);
    world.cast(gardien, "batteringRam", foe);
    world.run(1.2);
    assert.ok(foe.state.z < 5, `stopped by the ice wall (${foe.state.z.toFixed(2)})`);
    assert.ok(foe.has("stun"));
    foe.effects.length = 0;
    world.cast(pretre, "holyShockwave");
    world.run(1);
    assert.ok(foe.state.z > 5, "over it");
    assert.ok(!foe.has("stun"));
  });

  it("a disarm repeated holds half as long each time, then the target is immune", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    const disarmed = [];
    for (let i = 0; i < 4; i++) {
      gardien.lastBlockAt = world.combat.now;
      gardien.cooldowns.clear();
      world.strike(gardien, "riposte", foe);
      disarmed.push(foe.getEffect("disarmed")?.duration);
      foe.effects = foe.effects.filter((e) => e.kind !== "disarmed");
      foe.state.hp = foe.state.maxHp;
      world.run(0.1);
    }
    assert.deepEqual(disarmed, [4, 2, 1, undefined]);
    assert.ok(foe.has("immuneDisarm"));
  });

  it("Chain hauls the target in jerks, up to 2 m from the Guardian", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 14, Math.PI);
    world.cast(gardien, "chainPull", foe);
    assert.equal(foe.state.forced, "", "the hook is still in the air");
    world.run(0.35);
    assert.equal(foe.state.forced, "pull");
    world.run(1);
    assert.equal(foe.state.forced, "");
    assert.ok(Math.abs(gap(gardien, foe) - 2) < 0.2, `2 m from the Guardian (${gap(gardien, foe).toFixed(2)} m)`);
  });

  it("Chain interrupts the cast of the target it catches, and is refused within 6 m", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 14, Math.PI);
    world.cast(foe, "firebolt", gardien);
    assert.ok(foe.state.castAbility);
    world.cast(gardien, "chainPull", foe);
    world.run(0.35);
    assert.equal(foe.state.castAbility, "");
    const near = world.spawn("n", "lame", 1, 0, 3, Math.PI);
    gardien.cooldowns.clear();
    world.cast(gardien, "chainPull", near);
    assert.equal(world.errors.at(-1)?.code, "tooClose");
  });

  it("Protective Leap lands next to the ally, then blocks melee hits on allies in its cone for 5 s", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const ally = world.spawn("a", "pretre", 0, 0, 10, 0);
    const foe = world.spawn("f", "lame", 1, 0, 12, Math.PI);
    world.cast(gardien, "protectiveLeap", ally);
    assert.equal(gardien.state.forced, "leap");
    assert.ok(!gardien.has("guardCone"), "the protection starts at landing");
    world.run(0.75);
    assert.equal(gardien.state.forced, "");
    assert.ok(Math.abs(gap(gardien, ally) - 1.5) < 0.2, `1.5 m from the ally (${gap(gardien, ally).toFixed(2)} m)`);
    assert.ok(gardien.has("guardCone"));
    foe.swingTimer = 0;
    world.combat.setTarget(foe.id, ally.id);
    world.combat.attack(foe.id);
    world.run(0.1);
    assert.ok(world.eventsOf("blocked").some((e) => e.targetId === ally.id && e.detail === gardien.id));
    assert.equal(ally.state.hp, ally.state.maxHp);
    world.run(8);
    assert.ok(!gardien.has("guardCone"));
    assert.ok(ally.state.hp < ally.state.maxHp, "hits land again once the cone is gone");
  });

  it("Protective Leap does not protect an ally outside the cone, nor the Guardian itself", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const behind = world.spawn("a", "pretre", 0, 0, -3, 0);
    const foe = world.spawn("f", "lame", 1, 0, -5, 0);
    addEffect(gardien, "guardCone", 5, gardien.id);
    foe.swingTimer = 0;
    world.combat.setTarget(foe.id, behind.id);
    world.combat.attack(foe.id);
    world.run(0.1);
    assert.ok(behind.state.hp < behind.state.maxHp);
    // The Guardian itself, hit from the front: its cone does not block for it (last roll: its own shield fails).
    const front = world.spawn("h", "lame", 1, 0, 2, Math.PI);
    front.swingTimer = 0;
    world.combat.setTarget(front.id, gardien.id);
    world.combat.attack(front.id);
    world.run(0.1);
    assert.ok(gardien.state.hp < gardien.state.maxHp);
  });

  it("a leap cut short by a Battering Ram still gives its guard cone", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const ally = world.spawn("a", "pretre", 0, 0, 15, 0);
    const foe = world.spawn("f", "gardien", 1, 0, -2, 0);
    world.cast(foe, "batteringRam", gardien);
    world.run(0.3);
    world.cast(gardien, "protectiveLeap", ally);
    assert.equal(gardien.state.forced, "leap");
    world.run(0.11);
    assert.equal(gardien.state.forced, "knockback");
    assert.ok(gardien.has("guardCone"));
  });

  it("the client is told while a block opens the Riposte: until it is used, its time is up, or the round ends", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "gardien", 1, 0, 2, Math.PI);
    const block = () => {
      foe.cooldowns.clear();
      foe.globalReadyAt = 0;
      world.rolls = [0];
      world.cast(foe, "shieldBash", gardien);
      assert.ok(gardien.state.blockOpen > 0);
    };
    assert.equal(gardien.state.blockOpen, 0);
    block();
    world.strike(gardien, "riposte", foe);
    assert.equal(gardien.state.blockOpen, 0);
    foe.effects.length = 0;
    block();
    world.run(REACTIVE_WINDOW - 0.2);
    assert.ok(gardien.state.blockOpen > 0);
    world.run(0.4);
    assert.equal(gardien.state.blockOpen, 0);
    block();
    world.combat.stopActions();
    assert.equal(gardien.state.blockOpen, 0);
  });

  it("Riposte needs a recent block, then hits and disarms: no weapon hit, no technique, until the weapons are picked up", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    world.strike(gardien, "riposte", foe);
    assert.equal(world.errors.at(-1)?.code, "needBlock");
    assert.equal(world.eventsOf("damage").length, 0);
    gardien.lastBlockAt = world.combat.now;
    world.strike(gardien, "riposte", foe);
    assert.ok(world.eventsOf("damage").some((e) => e.abilityId === "riposte"));
    assert.ok(foe.has("disarmed"));
    // One block, one Riposte.
    assert.equal(world.combat.canUse(gardien.id, "riposte"), false);
    assert.ok(Math.abs(foe.state.weaponsZ - 5) < 1e-4);
    // The weapons lie 3 m behind the target, away from the Guardian.
    assert.ok(Math.abs(foe.droppedWeapons!.z - 5) < 1e-6);
    const hp = gardien.state.hp;
    foe.swingTimer = 0;
    world.combat.setTarget(foe.id, gardien.id);
    world.combat.attack(foe.id);
    world.run(1);
    assert.equal(gardien.state.hp, hp, "no weapon hit while disarmed");
    world.combat.useAbility(foe.id, "poisonBlade");
    assert.equal(world.errors.at(-1)?.code, "disarmed");
    // Walking onto the weapons gives them back.
    foe.state.z = 4.5;
    world.run(0.1);
    assert.ok(!foe.has("disarmed"));
    assert.equal(foe.droppedWeapons, null);
  });

  it("the disarm ends by itself after 4 s", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    gardien.lastBlockAt = world.combat.now;
    world.strike(gardien, "riposte", foe);
    world.combat.attack(gardien.id);
    world.run(3.9);
    assert.ok(foe.has("disarmed"));
    world.run(0.2);
    assert.ok(!foe.has("disarmed"));
  });

  it("a shield block opens the Riposte", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "lame", 1, 0, 2, Math.PI);
    // First roll: the Guardian's shield blocks the hit.
    world.rolls = [0];
    foe.swingTimer = 0;
    world.combat.setTarget(foe.id, gardien.id);
    world.combat.attack(foe.id);
    world.run(0.05);
    assert.equal(world.eventsOf("blocked").length, 1);
    world.combat.setTarget(gardien.id, foe.id);
    assert.equal(world.combat.canUse(gardien.id, "riposte"), true);
  });

  it("Spell Reflect sends a spell back to its caster for 5 s, negative effects included", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 10, Math.PI);
    world.cast(gardien, "spellReflect");
    assert.ok(gardien.has("spellReflect"));
    world.cast(foe, "frostbolt", gardien);
    world.run(4);
    assert.equal(gardien.state.hp, gardien.state.maxHp);
    assert.ok(foe.state.hp < foe.state.maxHp, "the caster takes its own spell");
    assert.ok(foe.has("snare"), "with its negative effect");
    assert.ok(!gardien.has("snare"));
    assert.equal(world.eventsOf("reflected").length, 1);
    world.run(1.5);
    assert.ok(!gardien.has("spellReflect"));
  });

  it("Spell Reflect does not send back a zone spell", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 3, Math.PI);
    world.cast(gardien, "spellReflect");
    world.cast(foe, "blast");
    world.run(4);
    assert.ok(gardien.state.hp < gardien.state.maxHp);
    assert.equal(world.eventsOf("reflected").length, 0);
  });

  it("Weapon Throw starts at once, then hits and snares at the end of the gesture", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 15, Math.PI);
    world.cast(gardien, "weaponThrow", foe);
    world.run(1.2);
    assert.equal(foe.state.hp, foe.state.maxHp, "nothing before the weapon leaves");
    world.run(0.3);
    assert.ok(world.eventsOf("damage").some((e) => e.abilityId === "weaponThrow" && e.amount === 200));
    assert.ok(foe.has("snare"));
  });

  it("Weapon Throw is lost if the Guardian is stunned, or the target out of sight, when the weapon leaves", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 15, Math.PI);
    world.cast(gardien, "weaponThrow", foe);
    addEffect(gardien, "stun", 3, foe.id);
    world.run(2);
    assert.equal(foe.state.hp, foe.state.maxHp);
    assert.ok(!foe.has("snare"));
    const wall = { x: OFFSET_X, z: 7, ry: 0, minX: -4, maxX: 4, minZ: -0.3, maxZ: 0.3, bottom: 0, top: 5, move: true, sight: true };
    gardien.effects = [];
    gardien.state.effects.clear();
    gardien.cooldowns.clear();
    world.run(2);
    world.cast(gardien, "weaponThrow", foe);
    useArena(testArenaMap({ boxes: [wall] }));
    try {
      world.run(2);
      assert.equal(foe.state.hp, foe.state.maxHp);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("Weapon Throw is refused while disarmed, and does nothing if the Guardian dies during the gesture", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const foe = world.spawn("f", "arcaniste", 1, 0, 15, Math.PI);
    addEffect(gardien, "disarmed", 5, foe.id);
    world.cast(gardien, "weaponThrow", foe);
    assert.equal(world.errors.at(-1)?.code, "disarmed");
    gardien.effects = [];
    world.cast(gardien, "weaponThrow", foe);
    gardien.state.hp = 0;
    world.run(2);
    assert.equal(foe.state.hp, foe.state.maxHp);
  });
});

describe("Zone de jeu qui se resserre", () => {
  it("les dégâts de la zone de jeu tuent sans tueur", () => {
    const player = world.spawn("a", "gardien", 0, 0, 0, 0);
    world.combat.zoneDamage(player.id, player.state.maxHp + 10);
    assert.equal(player.state.hp, 0);
    assert.equal(world.kills[0]?.killerTeam, -1);
  });
});

describe("Arcanist 3v3 catalogue (2026-12-20)", () => {
  const walk = (p: PlayerRuntime, seconds: number) => {
    world.combat.setInput(p.id, { up: true, down: false, left: false, right: false });
    world.run(seconds);
    world.combat.setInput(p.id, NO_INPUT);
  };

  it("Frost Nova is instant: no cast, the enemies around are rooted when the hands strike", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "lame", 1, 0, 5, Math.PI);
    world.cast(arcaniste, "frostNova");
    assert.equal(arcaniste.state.castAbility, "");
    world.run(0.45);
    assert.ok(enemy.has("root"));
    assert.equal(arcaniste.state.castAbility, "");
  });

  // An Arcanist 8 m south raises its wall along z = 0, x from 0 to 10.
  const wallAlongX = (id = "a") => {
    const arcaniste = world.spawn(id, "arcaniste", 0, 5, -8, 0);
    world.combat.useAbility(id, "iceWall", false, { angle: 0, at: { x: OFFSET_X + 5, z: 0 } });
    return arcaniste;
  };

  it("Ice Wall rises at the staff's strike, across the aim where it points, and holds walkers for 10 s", () => {
    wallAlongX();
    assert.equal(world.walls.length, 0, "not before the staff strikes the ground");
    world.run(0.65);
    assert.equal(world.walls.length, 1);
    const line = world.walls[0].line;
    assert.ok(Math.abs(Math.min(line.x1, line.x2) - OFFSET_X) < 1e-6 && Math.abs(Math.max(line.x1, line.x2) - (OFFSET_X + 10)) < 1e-6);
    assert.ok(Math.abs(line.z1) < 1e-6 && Math.abs(line.z2) < 1e-6);
    // Someone walking across it from z = -3 towards +z stops against it, on its side.
    const lame = world.spawn("l", "lame", 1, 5, -3, 0);
    walk(lame, 1.5);
    assert.ok(lame.state.z < 0 && lame.state.z > -1.5, `held at ${lame.state.z.toFixed(2)}`);
    // A charge stops too.
    const gardien = world.spawn("g", "gardien", 1, 3, -12, 0);
    const target = world.spawn("t", "pretre", 0, 3, 5, 0);
    world.cast(gardien, "charge", target);
    world.run(2);
    assert.ok(gardien.state.z < 0, `charge held at ${gardien.state.z.toFixed(2)}`);
    // Gone after 10 s: walking goes through.
    world.run(10);
    assert.equal(world.walls.length, 0);
    walk(lame, 1);
    assert.ok(lame.state.z > 1, `through at ${lame.state.z.toFixed(2)}`);
  });

  it("Bat Swarm goes over an Ice Wall, and a Blade whole again above one is set down beside it", () => {
    wallAlongX();
    world.run(0.65);
    const over = world.spawn("l", "lame", 1, 5, -3, 0);
    world.cast(over, "batSwarm");
    walk(over, 1);
    assert.ok(over.state.z > 1, `over at ${over.state.z.toFixed(2)}`);
    const above = world.spawn("m", "lame", 1, 7, -3, 0);
    world.cast(above, "batSwarm");
    above.state.z = 0.1;
    world.run(0.5);
    assert.ok(Math.abs(above.state.z - 0.1) < 1e-6, "left alone while scattered");
    world.run(1.2);
    assert.ok(!above.has("batSwarm") && Math.abs(above.state.z) >= 0.4 + 0.5 - 1e-6, `down at ${above.state.z.toFixed(2)}`);
  });

  const middle = (line: { x1: number; z1: number; x2: number; z2: number }) => ({ x: (line.x1 + line.x2) / 2 - OFFSET_X, z: (line.z1 + line.z2) / 2 });

  it("Ice Wall stays where the player placed it, even if the Arcanist turns and walks before it rises", () => {
    // Facing +z, aimed 6 m towards +x.
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    world.combat.useAbility("a", "iceWall", false, { angle: Math.PI / 2, at: { x: OFFSET_X + 6, z: 0 } });
    assert.ok(Math.abs(arcaniste.state.facing - Math.PI / 2) < 1e-9, "turned that way");
    arcaniste.state.facing = Math.PI;
    arcaniste.state.z = -2;
    world.run(0.45);
    const line = world.walls[0].line;
    const at = middle(line);
    assert.ok(Math.abs(at.x - 6) < 1e-6 && Math.abs(at.z) < 1e-6, `${at.x} ${at.z}`);
    assert.ok(Math.abs(line.x1 - line.x2) < 1e-6 && Math.abs(Math.abs(line.z1 - line.z2) - 10) < 1e-6, "across the aim, 10 m");
  });

  it("Ice Wall rises ahead of an Arcanist that has run past where it aimed", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    world.combat.useAbility("a", "iceWall", false, { angle: 0, at: { x: OFFSET_X, z: 2 } });
    arcaniste.state.z = 3;
    world.run(0.45);
    assert.ok(Math.abs(middle(world.walls[0].line).z - 4.5) < 1e-6 && Math.abs(arcaniste.state.z - 3) < 1e-6);
  });

  it("Ice Wall goes no further than its reach, no closer than its foot, and a few meters ahead without a point", () => {
    for (const [i, [at, expected]] of ([[40, 11], [0.2, 1.5], [null, 4]] as const).entries()) {
      const id = `a${i}`;
      world.spawn(id, "arcaniste", 0, 0, 0, Math.PI / 2);
      world.combat.useAbility(id, "iceWall", false, at === null ? null : { angle: Math.PI / 2, at: { x: OFFSET_X + at, z: 0 } });
      world.run(0.45);
      const x = middle(world.walls[i].line).x;
      assert.ok(Math.abs(x - expected) < 1e-6, `aimed at ${at}: ${x}`);
    }
  });

  it("whoever stands where the wall rises is let out of it", () => {
    const lame = world.spawn("l", "lame", 1, 4, 0.2, 0);
    wallAlongX();
    world.run(0.65);
    assert.ok(Math.abs(lame.state.z) >= 0.4 + 0.5 - 1e-6, `out at ${lame.state.z.toFixed(2)}`);
  });

  it("Fire Elementals: three units after the cast, they fly to the target and burn it, any hit kills one, gone after 10 s", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "gardien", 1, 0, 15, Math.PI);
    world.cast(arcaniste, "fireElementals", enemy);
    world.run(1.55);
    const units = [...world.combat.players.values()].filter((p) => p.owner === "a");
    assert.equal(units.length, 3);
    assert.ok(units.every((u) => u.state.team === 0 && u.state.maxHp === 1 && u.state.classId === "fireElemental"));
    world.run(4);
    const burns = world.eventsOf("damage").filter((e) => e.abilityId === "elementalBolt" && e.targetId === "e");
    assert.ok(burns.length >= 6, `${burns.length} bolts`);
    assert.ok(arcaniste.stats.damage > 0, "their damage counts for the Arcanist");
    // One blow kills one, without a kill announcement.
    const prey = units[0];
    world.combat.setTarget(enemy.id, prey.id);
    world.cast(world.spawn("x", "arcaniste", 1, prey.state.x - OFFSET_X, prey.state.z - 10, 0), "firebolt", prey);
    world.run(2.6);
    assert.ok(!prey.alive);
    assert.equal(world.kills.length, 0);
    world.run(1);
    assert.equal([...world.combat.players.values()].filter((p) => p.owner === "a").length, 2, "the dead one is taken away");
    world.run(3);
    assert.equal([...world.combat.players.values()].filter((p) => p.owner === "a").length, 0, "gone after 10 s");
    assert.equal(world.units.size, 0);
  });

  it("the elementals leave when their target dies, even with another enemy at hand", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "gardien", 1, 0, 15, Math.PI);
    world.spawn("o", "gardien", 1, 3, 15, Math.PI);
    world.cast(arcaniste, "fireElementals", enemy);
    world.run(1.6);
    assert.equal(world.units.size, 3);
    enemy.state.hp = 0;
    world.run(0.1);
    assert.equal(world.units.size, 0);
  });

  it("the elementals leave when their summoner dies", () => {
    const arcaniste = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const enemy = world.spawn("e", "gardien", 1, 0, 15, Math.PI);
    world.cast(arcaniste, "fireElementals", enemy);
    world.run(1.6);
    assert.equal(world.units.size, 3);
    arcaniste.state.hp = 0;
    world.run(0.1);
    assert.equal(world.units.size, 0);
  });
});

describe("Guardian 3v3 catalogue: Rift and Idol (2026-12-29)", () => {
  const north = { up: true, down: false, left: false, right: false };
  const rift = (angle = Math.PI / 2, x = 0, z = 0) => {
    const gardien = world.spawn("g", "gardien", 0, x, z, 0);
    world.combat.useAbility("g", "rift", false, { angle, at: null });
    return gardien;
  };
  const plant = (gardien: PlayerRuntime) => {
    world.cast(gardien, "idol");
    return [...world.combat.players.values()].filter((p) => p.state.classId === "idol").at(-1)!;
  };

  it("Rift opens as the weapon comes down, 12 m straight along the aim, and holds walkers of both camps for 8 s", () => {
    rift();
    assert.equal(world.walls.length, 0);
    world.run(0.45);
    const { line, kind } = world.walls[0];
    assert.equal(kind, "rift");
    assert.ok(Math.abs(line.z1) < 1e-6 && Math.abs(line.z2) < 1e-6);
    assert.ok(Math.abs(line.x1 - OFFSET_X - 1) < 1e-6 && Math.abs(line.x2 - line.x1 - 12) < 1e-6);
    for (const [i, team] of [0, 1].entries()) {
      const walker = world.spawn(`w${i}`, "lame", team, 5 + i * 3, -3, 0);
      world.combat.setInput(walker.id, north);
    }
    world.run(1.5);
    for (const id of ["w0", "w1"]) assert.ok(world.combat.players.get(id)!.state.z < 0, id);
    world.run(6.6);
    assert.equal(world.walls.length, 0);
    world.run(0.5);
    assert.ok(world.combat.players.get("w0")!.state.z > 0, "through once closed");
  });

  it("Rift stops a charge, not the Battering Ram's throw, and stuns nobody", () => {
    rift();
    world.run(0.45);
    const charger = world.spawn("c", "gardien", 1, 5, -10, 0);
    const beyond = world.spawn("b", "pretre", 0, 5, 5, 0);
    world.cast(charger, "charge", beyond);
    world.run(2);
    assert.ok(charger.state.z < 0);
    const rammer = world.spawn("r", "gardien", 0, 9, -5, 0);
    const foe = world.spawn("f", "lame", 1, 9, -3, Math.PI);
    world.cast(rammer, "batteringRam", foe);
    world.run(1.2);
    assert.ok(foe.state.z > 5, `thrown over it (${foe.state.z.toFixed(2)})`);
    assert.ok(!foe.has("stun"));
  });

  it("whoever stands on the Rift is pushed to the nearest side; it needs the weapon, and stops at a wall", () => {
    const on = world.spawn("o", "lame", 1, 5, 0.2, 0);
    const gardien = rift();
    world.run(0.5);
    assert.ok(on.state.z >= 0.5 + PLAYER_RADIUS - 1e-6, `${on.state.z}`);
    addEffect(gardien, "disarmed", 4, "o");
    gardien.cooldowns.clear();
    world.cast(gardien, "rift");
    assert.equal(world.errors.at(-1)?.code, "disarmed");
    gardien.effects = [];
    const wall = { x: OFFSET_X, z: 5.5, ry: 0, minX: -4, maxX: 4, minZ: -0.3, maxZ: 0.3, bottom: 0, top: 3, move: true, sight: true };
    useArena(testArenaMap({ boxes: [wall] }));
    try {
      world.combat.useAbility("g", "rift", false, { angle: 0, at: null });
      world.run(0.5);
      assert.ok(world.walls.at(-1)!.line.z2 < 5.5);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("Idol: the enemies near walk to it and strike it, casts are cut, two hits each break it and free them", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 6, Math.PI);
    const mage = world.spawn("m", "arcaniste", 1, 4, 4, Math.PI);
    const far = world.spawn("f", "pretre", 1, 0, 12, Math.PI);
    world.cast(mage, "firebolt", gardien);
    assert.notEqual(mage.state.castAbility, "");
    const idol = plant(gardien);
    assert.equal(idol.state.maxHp, 4);
    assert.equal(mage.state.castAbility, "");
    assert.ok(lame.has("entranced") && mage.has("entranced") && !far.has("entranced"));
    // Neither walks nor uses anything of its own.
    world.combat.setInput("l", north);
    world.cast(lame, "lacerate", gardien);
    const at = { x: mage.state.x, z: mage.state.z };
    world.run(1);
    assert.ok(distance(lame.state, idol.state) <= MELEE_RANGE + 1e-6);
    assert.deepEqual({ x: mage.state.x, z: mage.state.z }, at, "a caster shoots from where it stands");
    assert.equal(gardien.state.hp, gardien.state.maxHp);
    world.run(2.5);
    assert.ok(!idol.alive, `${idol.state.hp} left`);
    assert.ok(!lame.has("entranced") && !mage.has("entranced"));
    assert.equal(world.kills.length, 0);
  });

  it("Idol: lasts 4 s at most, falls with its Guardian, and any enemy's blow counts whatever its strength", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 4, Math.PI);
    const friend = world.spawn("a", "arcaniste", 1, 0, 14, Math.PI);
    let idol = plant(gardien);
    addEffect(lame, "disarmed", 10, "g");
    world.run(3.9);
    assert.ok(idol.alive && lame.has("entranced"));
    world.run(0.3);
    assert.ok(!idol.alive && !lame.has("entranced"));
    gardien.cooldowns.clear();
    idol = plant(gardien);
    world.cast(friend, "frostbolt", idol);
    world.run(1.7);
    assert.equal(idol.state.hp, 1);
    gardien.state.hp = 0;
    world.run(0.2);
    assert.ok(!lame.has("entranced"));
  });

  it("Idol: those it holds go round a rift to it when there is time, and only push against what has no way round", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 6.8, Math.PI);
    // Across their way, its near end 2 m to the side.
    const digger = world.spawn("d", "gardien", 0, -2, 4.4, 0);
    world.combat.useAbility(digger.id, "rift", false, { angle: Math.PI / 2, at: null });
    world.run(0.45);
    assert.equal(world.walls.length, 1);
    const idol = plant(gardien);
    assert.ok(lame.has("entranced"));
    world.run(2.8);
    assert.ok(idol.state.hp < idol.state.maxHp || !idol.alive, `it reached it (${lame.state.x.toFixed(1)}, ${lame.state.z.toFixed(1)})`);
  });

  it("Idol: half as long the second time, then a quarter, then immune, on its own count", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 4, Math.PI);
    addEffect(lame, "disarmed", 100, "g");
    for (const expected of [4, 2, 1]) {
      gardien.cooldowns.clear();
      plant(gardien);
      assert.ok(Math.abs(lame.getEffect("entranced")!.duration - expected) < 1e-6);
      world.run(expected + 0.3);
      assert.ok(!lame.has("entranced"));
    }
    gardien.cooldowns.clear();
    plant(gardien);
    assert.ok(!lame.has("entranced") && lame.has("immuneEntranced"));
    assert.ok(!lame.has("immuneStun"));
  });

  it("Idol: keeps no state and stays put when a rift opens on it; a blinded blow misses it; it stays its 4 s whoever it holds", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 4, Math.PI);
    const other = world.spawn("o", "gardien", 1, 1, 3.5, Math.PI);
    addEffect(lame, "blinded", 1, "g");
    const idol = plant(gardien);
    const at = { x: idol.state.x, z: idol.state.z };
    world.combat.useAbility("g", "rift", false, { angle: 0.05, at: null });
    world.run(0.5);
    assert.deepEqual({ x: idol.state.x, z: idol.state.z }, at);
    assert.equal(idol.state.hp, 3, "only the Guardian's blow");
    removeEffect(other, other.getEffect("entranced")!);
    world.cast(other, "taunt", idol);
    assert.equal(idol.effects.length, 0);
    world.run(4);
    // The Blade's second time, 2 s: the idol stays on (the other one is out of its reach).
    other.state.z = 14;
    gardien.cooldowns.clear();
    lame.effects = [];
    addEffect(lame, "disarmed", 10, "g");
    lame.state.x = OFFSET_X;
    lame.state.z = 4;
    const again = plant(gardien);
    assert.ok(lame.has("entranced"));
    world.run(2.2);
    assert.ok(!lame.has("entranced") && again.alive);
    world.run(1.6);
    assert.ok(again.alive);
    world.run(0.4);
    assert.ok(!again.alive);
    // Nobody around: 4 s all the same.
    lame.state.z = other.state.z = 20;
    gardien.cooldowns.clear();
    const alone = plant(gardien);
    world.run(3.8);
    assert.ok(alone.alive);
    world.run(0.4);
    assert.ok(!alone.alive);
  });

  it("Idol: neither healed, controlled nor thrown; bats escape it", () => {
    const gardien = world.spawn("g", "gardien", 0, 0, 0, 0);
    const lame = world.spawn("l", "lame", 1, 0, 4, Math.PI);
    const other = world.spawn("o", "gardien", 1, 0, 9, Math.PI);
    world.cast(lame, "batSwarm");
    const idol = plant(gardien);
    assert.ok(!lame.has("entranced"));
    const at = idol.state.z;
    world.cast(other, "charge", idol);
    world.run(1);
    assert.ok(!idol.has("stun"));
    assert.equal(idol.state.z, at);
  });
});

describe("Arcanist 3v3 catalogue: Mirror Image and Toad (2026-12-30)", () => {
  const imageOf = (caster: PlayerRuntime) => [...world.combat.players.values()].find((p) => p.alive && p.owner === caster.id && p.state.classId === "mirrorImage");
  const east = { up: true, down: false, left: false, right: false, steer: true, yaw: Math.PI / 2 };
  const mirrored = (x = 0) => {
    const mage = world.spawn("a", "arcaniste", 0, x, 0, 0);
    world.cast(mage, "mirrorImage");
    return mage;
  };
  const walk = (mage: PlayerRuntime, seconds: number) => {
    world.combat.setInput(mage.id, east);
    world.run(seconds);
    world.combat.setInput(mage.id, NO_INPUT);
  };

  it("Mirror Image: a second press takes the Arcanist back to it, once, whatever recharges", () => {
    world.combat.globalCooldown = GCD;
    const mage = mirrored();
    const image = imageOf(mage)!;
    assert.equal(image.state.x, OFFSET_X);
    walk(mage, 0.5);
    assert.ok(mage.state.x > OFFSET_X + 3);
    assert.ok(world.combat.canUse(mage.id, "mirrorImage"), "during the global cooldown");
    world.cast(mage, "mirrorImage");
    assert.equal(mage.state.x, OFFSET_X);
    assert.ok(!imageOf(mage));
    assert.deepEqual(world.used.map((u) => u.abilityId), ["mirrorImage", "mirrorReturn"]);
    world.run(1);
    assert.equal(world.units.size, 0);
    // Its cooldown runs from the first press.
    world.cast(mage, "mirrorImage");
    assert.ok(!imageOf(mage));
    world.run(13.6);
    world.cast(mage, "mirrorImage");
    assert.ok(imageOf(mage));
  });

  it("Mirror Image: a double tap does not waste it, and coming back cuts a cast", () => {
    const mage = mirrored();
    const foe = world.spawn("e", "gardien", 1, 4, 15, Math.PI);
    world.cast(mage, "mirrorImage");
    assert.ok(imageOf(mage));
    walk(mage, 0.5);
    world.cast(mage, "firebolt", foe);
    world.run(0.2);
    world.cast(mage, "mirrorImage");
    assert.equal(mage.state.x, OFFSET_X);
    assert.equal(mage.state.castAbility, "");
    assert.equal(world.interrupts.length, 1);
  });

  it("Mirror Image: refused while rooted, stunned or silenced; the image stays", () => {
    const mage = mirrored();
    walk(mage, 0.5);
    for (const [kind, code] of [["root", "rooted"], ["stun", "incapacitated"], ["toad", "incapacitated"], ["silenced", "silenced"], ["pacified", "pacified"]] as const) {
      const effect = addEffect(mage, kind, 3, "e");
      world.cast(mage, "mirrorImage");
      assert.equal(world.errors.at(-1)?.code, code);
      assert.ok(!world.combat.canUse(mage.id, "mirrorImage"));
      removeEffect(mage, effect);
    }
    assert.ok(imageOf(mage) && mage.state.x > OFFSET_X + 3);
  });

  it("Mirror Image: gone after 5 s, at any enemy hit, and with its Arcanist", () => {
    const mage = mirrored();
    world.run(4.9);
    assert.ok(imageOf(mage));
    world.run(0.2);
    assert.ok(!imageOf(mage));
    mage.cooldowns.clear();
    world.cast(mage, "mirrorImage");
    const guard = world.spawn("g", "gardien", 0, 1, 0, 0);
    world.cast(guard, "guard");
    const blade = world.spawn("l", "lame", 1, 0, -2, 0);
    world.strike(blade, "backstab", imageOf(mage));
    assert.ok(!imageOf(mage), "no guard over it");
    assert.equal(world.kills.length, 0);
    mage.cooldowns.clear();
    world.cast(mage, "mirrorImage");
    mage.state.hp = 0;
    world.run(0.05);
    assert.ok(!imageOf(mage));
  });

  it("Mirror Image: neither thrown, held, healed nor shielded", () => {
    const mage = mirrored();
    const image = imageOf(mage)!;
    const priest = world.spawn("p", "pretre", 0, 0, -5, 0);
    const foe = world.spawn("e", "arcaniste", 1, 0, 5, Math.PI);
    world.cast(priest, "divineShield", image);
    assert.ok(priest.has("divineShield") && !image.has("divineShield"));
    world.cast(foe, "frostNova", image);
    world.run(0.5);
    assert.ok(mage.has("root") && !image.has("root") && image.alive);
  });

  const toaded = (classId: ClassId = "gardien") => {
    const mage = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const foe = world.spawn("e", classId, 1, 0, 15, Math.PI);
    mage.swingTimer = 1e9;
    foe.state.hp = 500;
    world.cast(mage, "toad", foe);
    world.run(1.5);
    assert.ok(foe.has("toad"));
    return { mage, foe };
  };

  it("Toad: 6 s of wandering near where it was, unable to act, growing back 5 % of its life a second", () => {
    const { mage, foe } = toaded();
    const start = { x: foe.state.x, z: foe.state.z };
    world.rolls = Array.from({ length: 40 }, (_, i) => (i * 0.37) % 1);
    let furthest = 0;
    let travelled = 0;
    let last = { ...start };
    world.combat.setInput(foe.id, east);
    for (let i = 0; i < 118; i++) {
      world.run(DT);
      furthest = Math.max(furthest, distance(foe.state, start));
      travelled += distance(foe.state, last);
      last = { x: foe.state.x, z: foe.state.z };
    }
    assert.ok(travelled > 5 && furthest <= 3.2, `${travelled.toFixed(1)} m, ${furthest.toFixed(1)} m away`);
    world.cast(foe, "shieldBash", mage);
    assert.equal(world.errors.at(-1)?.code, "incapacitated");
    assert.ok(foe.has("toad"));
    world.run(0.15);
    assert.ok(!foe.has("toad"));
    assert.equal(foe.state.hp, 500 + 6 * Math.round(foe.state.maxHp * 0.05));
    assert.equal(foe.stats.healing, 0);
    assert.equal(mage.stats.healing, 0);
  });

  it("Toad: the least damage frees it, a bleed and the shrinking zone too, not a hit its shield takes whole", () => {
    const { mage, foe } = toaded("pretre");
    const shield = addEffect(foe, "divineShield", 6, foe.id, { value: 350 });
    mage.swingTimer = 0;
    // (A bot: a player's attack holds itself back on a toad.)
    mage.state.isBot = true;
    mage.state.attacking = true;
    world.run(1);
    assert.ok(world.eventsOf("absorbed").length > 0 && foe.has("toad"));
    removeEffect(foe, shield);
    world.run(2);
    assert.ok(!foe.has("toad"));
    addEffect(foe, "toad", 6, mage.id);
    world.combat.zoneDamage(foe.id, 10);
    assert.ok(!foe.has("toad"));
    mage.state.attacking = false;
    world.run(1);
    addEffect(foe, "toad", 6, mage.id);
    addEffect(foe, "burning", 3, mage.id, { value: 5 }).ticks = { abilityId: "burn", done: 0, total: 3, kind: "damage" };
    world.run(1.1);
    assert.ok(!foe.has("toad"));
  });

  it("Toad: refused on summoned creatures: fire elementals, idol, Mirror Image", () => {
    const mage = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    for (const kind of ["fireElemental", "idol", "mirrorImage"]) {
      const unit = world.spawn(kind, "gardien", 1, 0, 15, Math.PI);
      unit.owner = "someone";
      unit.state.classId = kind as ClassId;
      world.errors.length = 0;
      world.cast(mage, "toad", unit);
      assert.deepEqual(world.errors.map((e) => e.code), ["summoned"]);
      assert.equal(mage.state.castAbility, "");
      world.combat.remove(kind);
    }
  });

  it("Toad: killed by a bleed as it would grow back, it stays dead", () => {
    const { mage, foe } = toaded();
    removeEffect(foe, foe.getEffect("toad")!);
    foe.state.hp = 5;
    addEffect(foe, "burning", 3, mage.id, { value: 10 }).ticks = { abilityId: "burn", done: 0, total: 3, kind: "damage" };
    addEffect(foe, "toad", 6, mage.id);
    world.run(1.2);
    assert.equal(world.kills.length, 1);
    assert.equal(foe.state.hp, 0);
  });

  it("Mirror Image: left in a pen closed since, it takes the Arcanist back outside", () => {
    const mage = mirrored();
    walk(mage, 1);
    world.combat.confine = (_, pos) => ({ x: Math.max(pos.x, OFFSET_X + 3), z: pos.z });
    world.cast(mage, "mirrorImage");
    assert.equal(mage.state.x, OFFSET_X + 3);
  });

  it("Toad: cuts a cast, its caster's attack holds itself back, and wears off: 6, 3, 1.5 s, then immune", () => {
    const mage = world.spawn("a", "arcaniste", 0, 0, 0, 0);
    const foe = world.spawn("e", "pretre", 1, 0, 15, Math.PI);
    world.combat.setTarget(mage.id, foe.id);
    for (const length of [6, 3, 1.5]) {
      // (No bolt before it: one in flight would free it.)
      mage.swingTimer = 1.5;
      mage.state.attacking = true;
      mage.cooldowns.clear();
      foe.cooldowns.clear();
      world.cast(mage, "toad", foe);
      world.run(1);
      world.cast(foe, "heal", foe);
      world.run(0.5);
      assert.equal(foe.getEffect("toad")?.duration, length);
      assert.equal(foe.state.castAbility, "");
      const bolts = () => world.eventsOf("damage").filter((e) => e.abilityId === "auto" && e.sourceId === "a").length;
      const before = bolts();
      world.run(length - 0.6);
      assert.ok(foe.has("toad"), "no bolt frees it");
      assert.equal(bolts(), before);
      world.run(0.7);
      assert.ok(!foe.has("toad"));
    }
    mage.cooldowns.clear();
    world.cast(mage, "toad", foe);
    world.run(1.6);
    assert.ok(!foe.has("toad"));
    assert.equal(world.eventsOf("immune").at(-1)?.detail, "toad");
    // (The mez shares its count.)
    assert.ok(foe.has("immuneMez"));
  });
});
