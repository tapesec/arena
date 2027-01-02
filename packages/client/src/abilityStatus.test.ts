import assert from "node:assert/strict";
import { test } from "node:test";
import { getAbility, spellRange, type AbilityDef, type EffectKind } from "@arena/shared";
import { abilityStatus, errorText } from "./abilityStatus";
import type { SelfFrame, TargetFrame } from "./store";

const ability = (id: string): AbilityDef => {
  const def = getAbility(id);
  assert.ok(def, id);
  return def;
};

function self(overrides: Partial<SelfFrame> = {}, effects: EffectKind[] = []): SelfFrame {
  return {
    id: "me",
    name: "Moi",
    isBot: false,
    hp: 1000,
    maxHp: 1000,
    lostHp: 0,
    cast: null,
    effects: effects.map((kind) => ({ kind, remaining: 5, duration: 5, sourceId: "x", source: "x" }) as SelfFrame["effects"][number]),
    classId: "arcaniste",
    attacking: false,
    attackHeld: false,
    song: "",
    queuedAbility: "",
    comboAbility: "",
    blockOpen: 0,
    image: 0,
    charging: false,
    mirror: false,
    traps: 0,
    pillar: false,
    dead: -1,
    ...overrides,
  };
}

function enemy(overrides: Partial<TargetFrame> = {}): TargetFrame {
  return {
    name: "Cible",
    isBot: false,
    hp: 1000,
    maxHp: 1000,
    lostHp: 0,
    cast: null,
    effects: [],
    classId: "lame",
    isSelf: false,
    isAlly: false,
    distance: 10,
    distanceUp: 10,
    inMeleeRange: false,
    inLineOfSight: true,
    smoked: false,
    position: "front",
    ...overrides,
  };
}

const state = (...args: Parameters<typeof abilityStatus>) => abilityStatus(...args).state;

test("un sort offensif part sur un ennemi vivant, à portée et en vue", () => {
  assert.equal(state(ability("firebolt"), self(), enemy()), "ready");
  assert.equal(abilityStatus(ability("firebolt"), self(), enemy()).reason, null);
});

test("mort, neutralisé ou en Charge : rien ne part", () => {
  const firebolt = ability("firebolt");
  assert.equal(state(firebolt, self({ hp: 0 }), enemy()), "disabled");
  for (const kind of ["mez", "stun", "rampart"] as const) assert.equal(state(firebolt, self({}, [kind]), enemy()), "disabled");
  assert.equal(state(firebolt, self({ charging: true }), enemy()), "disabled");
  assert.equal(state(firebolt, self({}, ["silenced"]), enemy()), "disabled");
});

test("pas de cible qui convienne", () => {
  const firebolt = ability("firebolt");
  assert.equal(state(firebolt, self(), null), "noTarget");
  assert.equal(state(firebolt, self(), enemy({ isAlly: true })), "noTarget");
  assert.equal(state(firebolt, self(), enemy({ hp: 0 })), "noTarget");
  assert.equal(state(ability("resurrect"), self(), enemy({ isAlly: true })), "noTarget");
});

test("hors de portée, trop près ou hors de vue", () => {
  const firebolt = ability("firebolt");
  const charge = ability("charge");
  const cases = [
    [firebolt, enemy({ distance: firebolt.range + 1 }), "outOfRange"],
    [firebolt, enemy({ inLineOfSight: false }), "noLineOfSight"],
    [charge, enemy({ distance: (charge.minRange ?? 0) - 1 }), "tooClose"],
  ] as const;
  for (const [def, target, code] of cases) {
    assert.deepEqual(abilityStatus(def, self(), target), { state: "range", reason: errorText(code) });
  }
});

test("technique de dos : refusée de face, prête dans le dos", () => {
  const backstab = ability("backstab");
  assert.equal(backstab.position, "back");
  assert.equal(state(backstab, self(), enemy({ inMeleeRange: true, position: "front" })), "position");
  assert.equal(state(backstab, self(), enemy({ inMeleeRange: true, position: "back" })), "ready");
  assert.equal(state(backstab, self(), enemy({ inMeleeRange: false, position: "back" })), "range");
});

test("combo : ne part qu'après son ouverture", () => {
  const poison = ability("poisonBlade");
  assert.equal(poison.after, "backstab");
  assert.equal(state(poison, self(), enemy({ inMeleeRange: true })), "combo");
  assert.equal(state(poison, self({ comboAbility: "backstab" }), enemy({ inMeleeRange: true })), "ready");
});

test("sous Near sight, un sort hors de la portée réduite est grisé, comme le serveur le refuserait", () => {
  const firebolt = ability("firebolt");
  const reduced = spellRange(firebolt, true);
  const near = self({}, ["nearSight"]);
  assert.equal(state(firebolt, near, enemy({ distance: reduced })), "ready");
  assert.deepEqual(abilityStatus(firebolt, near, enemy({ distance: reduced + 1 })), {
    state: "range",
    reason: errorText("outOfRangeNearSight"),
  });
  // Sans Near sight, la même distance est à portée.
  assert.equal(state(firebolt, self(), enemy({ distance: reduced + 1 })), "ready");
  // Une technique de mêlée n'est pas concernée.
  const backstab = ability("backstab");
  assert.equal(state(backstab, near, enemy({ inMeleeRange: true, position: "back" })), "ready");
});

test("the Riposte is greyed until a block opens it, then only its reach holds it back", () => {
  const foe = enemy({ distance: 2, distanceUp: 2, inMeleeRange: true });
  const closed = abilityStatus(ability("riposte"), self({ classId: "gardien" }), foe);
  assert.equal(closed.state, "combo");
  assert.equal(closed.reason, errorText("needBlock"));
  assert.equal(state(ability("riposte"), self({ classId: "gardien", blockOpen: 3 }), foe), "ready");
  assert.equal(state(ability("riposte"), self({ classId: "gardien", blockOpen: 3 }), enemy()), "range");
});

test("the Metamorphosis is refused on a summoned creature, not the other spells", () => {
  for (const summon of ["fireElemental", "idol", "mirrorImage", "mirror"]) {
    // (The state of a summoned unit carries its kind as its class.)
    const classId = summon as TargetFrame["classId"];
    assert.equal(abilityStatus(ability("toad"), self(), enemy({ classId })).reason, errorText("summoned"));
    assert.equal(state(ability("firebolt"), self(), enemy({ classId })), "ready");
  }
});

test("the Nightrunner: no third trap while two are laid", () => {
  const trap = ability("wolfTrap");
  assert.equal(state(trap, self({ classId: "tireur", traps: 1 }), null), "ready");
  assert.equal(abilityStatus(trap, self({ classId: "tireur", traps: 2 }), null).reason, errorText("trapsLaid"));
});

test("the Marksman: no mirror, no Passage nor High Noon; smoke hides an enemy; no Contract on a mirror", () => {
  for (const id of ["passage", "highNoon"]) {
    assert.equal(abilityStatus(ability(id), self({ classId: "tireur" }), null).reason, errorText("needMirror"));
    assert.equal(state(ability(id), self({ classId: "tireur", mirror: true }), null), "ready");
  }
  const mine = self({ classId: "tireur" });
  assert.equal(abilityStatus(ability("buckshot"), mine, enemy({ smoked: true })).reason, errorText("smoke"));
  assert.equal(state(ability("buckshot"), mine, enemy()), "ready");
  assert.equal(abilityStatus(ability("contract"), mine, enemy({ classId: "mirror" as TargetFrame["classId"] })).reason, errorText("summoned"));
});

test("the second abilities: Heavy Blow on a pillar at hand, Raise the Dead on any dead within reach", () => {
  const builder = (overrides: Partial<SelfFrame>) => self({ classId: "batisseur", ...overrides });
  assert.equal(state(ability("heavyBlow"), builder({}), null), "noTarget");
  assert.equal(state(ability("heavyBlow"), builder({ pillar: true }), null), "ready");
  const range = ability("raiseDead").range;
  assert.equal(abilityStatus(ability("raiseDead"), self({ classId: "necromancien" }), null).reason, errorText("noDead"));
  assert.equal(state(ability("raiseDead"), self({ classId: "necromancien", dead: range }), null), "ready");
  assert.equal(state(ability("raiseDead"), self({ classId: "necromancien", dead: range + 1 }), null), "range");
});
