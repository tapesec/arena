import assert from "node:assert/strict";
import { test } from "node:test";
import { Encoder } from "@colyseus/schema";
import { UNRELEASED_CLASSES, isSkirmishClass, barKey, bestPlayer, botBars, ROUND_RUNNING, SKIRMISH, SKIRMISH_CLASSES, skirmishClasses, skirmishWinner, startZoneOf } from "@arena/shared";
import { SkirmishRoom, benches } from "./SkirmishRoom";

const DT = 1 / 20;

// A room without a server: bots only, time advanced by hand.
function openRoom() {
  const room = new SkirmishRoom() as any;
  const sent: { type: string; message: any }[] = [];
  let update: ((ms: number) => void) | null = null;
  room.setSimulationInterval = (fn: (ms: number) => void) => (update = fn);
  room.setPatchRate = () => {};
  room.lock = async () => {};
  room.broadcast = (type: string, message: unknown) => sent.push({ type, message });
  room.disconnect = async () => {};
  room.clock = { setTimeout: () => {}, setInterval: () => {}, clear: () => {} };
  room.roomId = "test";
  room.onCreate();
  const step = (seconds: number, until?: () => boolean) => {
    for (let t = 0; t < seconds; t += DT) {
      update!(DT * 1000);
      if (until?.()) return true;
    }
    return false;
  };
  return { room, state: room.state, sent, step };
}

const classesOf = (state: any, team: number): string[] => [...state.players.values()].filter((p: any) => p.team === team).map((p: any) => p.classId);

test("a team of bots plays other classes from match to match; beside a player, the usual ones", () => {
  // (Ten pairs of classes to go without, out of five.)
  const benched = Array.from({ length: 10 }, () => {
    const { room, state } = openRoom();
    room.onJoin({ sessionId: "me" }, { name: "Me" });
    const team = state.players.get("me").team;
    assert.deepEqual(classesOf(state, team).sort(), ["arcaniste", "gardien", "pretre"]);
    const foes = classesOf(state, 1 - team);
    // Changing one's mind in the lobby does not change them.
    room.lobbyChanged();
    assert.deepEqual(classesOf(state, 1 - team), foes);
    return SKIRMISH_CLASSES.filter((c) => !foes.includes(c)).join();
  });
  assert.equal(new Set(benched).size, 10);
});

test("the match goes to the first team with four rounds", () => {
  assert.equal(skirmishWinner(3, 0), -1);
  assert.equal(skirmishWinner(3, 3), -1);
  assert.equal(skirmishWinner(4, 0), 0);
  assert.equal(skirmishWinner(3, 4), 1);
});

test("a room of bots: pens, gates, rounds, and a winner with four rounds", () => {
  const { room, state, sent, step } = openRoom();
  assert.equal(state.players.size, 6);
  for (const team of [0, 1]) {
    assert.equal(new Set(classesOf(state, team)).size, 3);
  }
  // Lobby, then loading (bots have nothing to load), then the first round.
  assert.ok(step(SKIRMISH.lobby + 5, () => state.phase === "preparation"));
  assert.equal(state.round, 1);
  assert.equal(state.intro, true);
  assert.equal(state.gatesOpen, false);
  // Everyone in the pen of their camp, with one of the bars prepared for the bots only.
  for (const runtime of room.combat.players.values()) {
    const zone = startZoneOf(runtime.state.team);
    assert.ok(Math.hypot(runtime.state.x - zone.x, runtime.state.z - zone.z) <= zone.radius + 0.01);
    assert.deepEqual(runtime.classDef.abilities, room.botBars[barKey(runtime.classDef.id, runtime.state.team)]);
    assert.ok(botBars(runtime.classDef.id, runtime.state.team).some((bar) => bar.join() === runtime.classDef.abilities.join()));
  }
  // The camera over the arena, then the gates rise: no shop before the first round, the money is kept.
  assert.ok(!step(SKIRMISH.intro - 0.2, () => state.shop || state.gatesOpen));
  assert.ok(step(0.4, () => state.gatesOpen));
  assert.deepEqual([state.intro, state.shop, state.phase], [false, false, "preparation"]);
  assert.ok([...state.purses.values()].every((p: any) => p.money === 300 && !p.jewel && !p.potion && !p.crowd));
  // Still confined during the countdown.
  for (const runtime of room.combat.players.values()) {
    const zone = startZoneOf(runtime.state.team);
    assert.ok(Math.hypot(runtime.state.x - zone.x, runtime.state.z - zone.z) <= zone.radius + 0.01);
  }
  assert.ok(step(SKIRMISH.countdown + 1, () => state.phase === "fighting"));
  // The bots fight: the round ends, by the shrinking zone at the latest.
  assert.ok(step(SKIRMISH.roundSeconds + SKIRMISH.shrinkSeconds + 30, () => state.roundWinner !== ROUND_RUNNING));
  const firstWinner = state.roundWinner;
  assert.equal(state.wins0 + state.wins1, firstWinner === 2 ? 0 : 1);
  // Its best player, of either team; nobody any more once the next round begins.
  const statsOf = (id: string) => room.combat.players.get(id).stats;
  assert.equal(state.roundBest, bestPlayer([...state.players.keys()].map((id) => ({ id, ...statsOf(id) }))));
  // Next round: no camera on the gates, everyone alive again.
  assert.ok(step(SKIRMISH.roundEnd + 1, () => state.phase === "preparation" || state.phase === "ended"));
  if (state.phase === "preparation") {
    assert.equal(state.round, 2);
    assert.equal(state.intro, false);
    assert.equal(state.roundBest, "");
    assert.ok([...state.players.values()].every((p: any) => p.hp === p.maxHp));
  }
  // To the end of the match.
  assert.ok(step(40 * 60, () => state.phase === "ended"));
  assert.equal(Math.max(state.wins0, state.wins1), SKIRMISH.rounds);
  assert.equal(state.winner, state.wins0 > state.wins1 ? 0 : 1);
  const summary = sent.find((entry) => entry.type === "summary")!.message;
  assert.equal(summary.rounds.length, state.round);
  assert.deepEqual([0, 1].map((team) => summary.rounds.filter((winner: number) => winner === team).length), [state.wins0, state.wins1]);
  // What a team took, its opponents dealt (apart from the shrinking zone); what is given back was received.
  const total = (key: string) => summary.players.reduce((sum: number, p: any) => sum + p[key], 0);
  assert.ok(total("damageTaken") >= total("damage"));
  assert.ok(total("damage") > 0);
  console.log(`rounds: ${state.round}, score ${state.wins0}-${state.wins1}`);
});

test("the bots keep the bars drawn for their match, whoever comes, changes class or leaves", () => {
  const { room, state, step } = openRoom();
  // (None of them the starter one, but for the Marksman, who has no other.)
  for (const team of [0, 1]) for (const classId of skirmishClasses(team)) room.botBars[barKey(classId, team)] = botBars(classId, team).slice(0, 2).at(-1)!;
  const client: any = { sessionId: "me", send: () => {} };
  room.onJoin(client, { name: "Me" });
  room.clients.push(client);
  const me = state.players.get("me");
  const check = () => {
    for (const p of state.players.values()) if (p.isBot) assert.equal(p.bar, botBars(p.classId, p.team).slice(0, 2).at(-1)!.join(), `${p.classId} ${p.team}`);
  };
  check();
  for (const classId of ["pretre", "arcaniste", "gardien"]) {
    room.messages.selectClass(client, { classId });
    check();
    assert.equal(me.bar, "", "a player keeps the starter bar until they compose one");
  }
  room.messages.selectTeam(client, { team: 1 - me.team });
  check();
  room.messages.ready(client, { ready: true });
  assert.equal(state.phase, "loading");
  // The bot that takes the place of a player gone while loading.
  room.onLeave(client);
  assert.equal(state.players.size, 6);
  check();
  assert.ok(step(60, () => state.phase === "preparation"));
  for (const { state: p, classDef } of room.combat.players.values()) assert.deepEqual(classDef.abilities, botBars(p.classId, p.team).slice(0, 2).at(-1)!);
});

test("a composed bar follows the class and the camp, and is the one played; what is not valid is left out", () => {
  const { room, state, step } = openRoom();
  const client: any = { sessionId: "me", send: () => {} };
  room.onJoin(client, { name: "Me" });
  room.clients.push(client);
  const me = state.players.get("me");
  const guardian = ["riposte", "charge", "batteringRam", "guard"];
  room.messages.bars(client, { bars: { [`gardien-${me.team}`]: guardian, [`pretre-${me.team}`]: ["heal", "heal", "smite", "renew"], [`arcaniste-${me.team}`]: ["bite", "iceWall", "firebolt", "frostNova"] } });
  assert.equal(me.classId, "gardien");
  assert.equal(me.bar, guardian.join());
  // Twice the same ability, or one of another class: the starter bar.
  for (const classId of ["pretre", "arcaniste"]) {
    room.messages.selectClass(client, { classId });
    assert.equal(me.bar, "");
  }
  room.messages.selectClass(client, { classId: "gardien" });
  assert.equal(me.bar, guardian.join());
  const team = me.team;
  room.messages.selectTeam(client, { team: 1 - team });
  assert.equal(me.bar, "", "composed for the other camp");
  room.messages.selectTeam(client, { team });
  for (const wrong of [null, 3, { bars: 4 }, { bars: { "gardien-0": "riposte" } }]) room.messages.bars(client, wrong);
  assert.equal(me.bar, "");
  room.messages.bars(client, { bars: { [`gardien-${team}`]: guardian } });
  room.messages.ready(client, { ready: true });
  room.messages.loadProgress(client, { progress: 100 });
  assert.ok(step(40, () => state.phase === "preparation"));
  assert.deepEqual(room.combat.players.get("me").classDef.abilities, guardian);
});

test("the Builder and the Necromancer: each in its own camp only", () => {
  const { room, state } = openRoom();
  const client = { sessionId: "me" };
  room.onJoin(client, { name: "Me" });
  const me = () => state.players.get("me");
  const usual = me().classId;
  assert.deepEqual(UNRELEASED_CLASSES, []);
  assert.ok(isSkirmishClass("batisseur", 0) && !isSkirmishClass("batisseur", 1));
  assert.ok(isSkirmishClass("necromancien", 1) && !isSkirmishClass("necromancien", 0));
  const seen = [new Set<string>(), new Set<string>()];
  for (let i = 0; i < 40; i++) for (const team of [0, 1]) for (const classId of classesOf(openRoom().state, team)) seen[team].add(classId);
  assert.deepEqual(seen.map((s) => [...s].sort()), [0, 1].map((team) => skirmishClasses(team).sort()));
  const [mine, theirs] = me().team === 0 ? ["batisseur", "necromancien"] : ["necromancien", "batisseur"];
  room.messages.selectClass(client, { classId: theirs });
  assert.equal(me().classId, usual);
  room.messages.selectClass(client, { classId: mine });
  assert.equal(me().classId, mine);
  // The other camp does not have it.
  room.messages.selectTeam(client, { team: 1 - me().team });
  assert.equal(me().classId, SKIRMISH_CLASSES[0]);
});

test("a team leaves out as many classes as it has too many", () => {
  assert.equal(benches(["gardien", "pretre", "arcaniste", "lame", "tireur"]).length, 10);
  assert.equal(benches(["gardien", "pretre", "arcaniste", "lame", "tireur", "batisseur"]).length, 20);
  assert.deepEqual(benches(["gardien", "pretre", "arcaniste"]), [[]]);
});

// A match with one human, in its first shop: that of the second round, after a draw, with the money of the start.
function shopping() {
  const opened = openRoom();
  const { room, state, step } = opened;
  // (Without it, a StateView keeps nothing.)
  new Encoder(state);
  const client: any = { sessionId: "me", send: () => {} };
  room.onJoin(client, { name: "Me" });
  room.clients.push(client);
  room.messages.ready(client, { ready: true });
  room.messages.loadProgress(client, { progress: 100 });
  assert.ok(step(60, () => state.phase === "fighting"));
  for (const runtime of room.combat.players.values()) room.combat.zoneDamage(runtime.id, runtime.state.hp);
  assert.ok(step(SKIRMISH.roundEnd + 1, () => state.shop));
  assert.equal(state.round, 2);
  state.purses.forEach((purse: any) => (purse.money = 300));
  const mine = () => state.purses.get("me");
  const mates = () => [...state.players.entries()].filter(([id, p]: any) => id !== "me" && p.team === state.players.get("me").team).map(([id]: any) => id as string);
  const foes = () => [...state.players.entries()].filter(([, p]: any) => p.team !== state.players.get("me").team).map(([id]: any) => id as string);
  const kill = (...ids: string[]) => {
    for (const id of ids) {
      const runtime = room.combat.players.get(id);
      room.combat.zoneDamage(id, runtime.state.hp);
    }
  };
  return { ...opened, client, mine, mates, foes, kill };
}

test("shop: bought while it is open only, and everyone ready starts the countdown", () => {
  const { room, state, step, client, mine } = shopping();
  const team = state.players.get("me").team;
  for (const wrong of [null, {}, { item: 4 }, { item: "sword" }]) room.messages.buy(client, wrong);
  assert.equal(mine().money, 300);
  room.messages.shopReady(client, { ready: true });
  room.messages.buy(client, { item: "talisman" });
  assert.deepEqual([mine().money, mine().jewel, mine().ready], [100, "talisman", false]);
  // Bought for good: pressed again, or what one cannot pay, nothing changes (one stays ready too).
  room.messages.shopReady(client, { ready: true });
  for (const again of ["talisman", "armor"]) room.messages.buy(client, { item: again });
  assert.deepEqual([mine().money, mine().jewel, mine().ready], [100, "talisman", true]);
  room.messages.shopReady(client, { ready: false });
  // Over another: that one is lost.
  mine().money = 260;
  room.messages.buy(client, { item: "gloves" });
  assert.deepEqual([mine().money, mine().jewel], [100, "gloves"]);
  mine().money = 300;
  room.messages.buy(client, { item: "talisman" });
  assert.deepEqual([mine().money, mine().jewel], [100, "talisman"]);
  // The other team's purchases are not told yet.
  const sees = (id: string) => client.view.has(state.purses.get(id));
  const other = [...state.players.entries()].find(([, p]: any) => p.team !== team)![0] as string;
  step(0.1);
  assert.deepEqual([sees("me"), sees(other)], [true, false]);
  room.messages.shopReady(client, { ready: true });
  step(0.1);
  assert.deepEqual([state.shop, state.gatesOpen, state.phase], [false, true, "preparation"]);
  assert.ok(state.phaseTimeLeft <= SKIRMISH.countdown);
  assert.ok(sees(other));
  // The bots had time to buy all the same.
  assert.ok([...state.purses.values()].every((p: any) => p.money < 300));
  assert.equal(room.combat.players.get("me").jewel, "talisman");
  room.messages.buy(client, { item: "talisman" });
  assert.equal(mine().jewel, "talisman");
});

test("shop: everyone buys what they can pay, the same object as a teammate included", () => {
  const { room, state, client, mine, mates } = shopping();
  const [mate] = mates();
  state.purses.forEach((p: any) => (p.money = 800));
  state.purses.get(mate).crowd = "stone";
  room.messages.buy(client, { item: "stone" });
  assert.deepEqual([mine().crowd, mine().money, state.purses.get(mate).crowd], ["stone", 510, "stone"]);
});

test("shop: money by round and by kill, the fallen lose their objects, the survivors keep them", () => {
  const { room, state, step, client, mine, mates, foes, kill } = shopping();
  room.messages.buy(client, { item: "gloves" });
  room.messages.shopReady(client, {});
  assert.ok(step(5, () => state.phase === "fighting"));
  const [mate] = mates();
  const [first] = foes();
  const before = { mine: mine().money, foe: state.purses.get(first).money };
  kill(mate);
  kill(...foes());
  step(0.1);
  assert.equal(state.roundWinner, state.players.get("me").team);
  assert.equal(mine().money, before.mine + 3 * 50 + 200);
  assert.equal(mine().earned, 350);
  assert.equal(state.purses.get(first).money, Math.min(800, before.foe + 50 + 300));
  assert.equal(mine().jewel, "gloves");
  for (const id of [mate, ...foes()]) {
    const { crowd, potion, jewel } = state.purses.get(id);
    assert.deepEqual([crowd, potion, jewel], ["", "", ""]);
  }
  // The next round opens on the shop; losing twice in a row pays more.
  assert.ok(step(SKIRMISH.roundEnd + 1, () => state.round === 3));
  assert.deepEqual([state.shop, state.intro, state.gatesOpen, mine().earned], [true, false, false, 0]);
  room.messages.shopReady(client, {});
  assert.ok(step(5, () => state.phase === "fighting"));
  const poor = state.purses.get(first);
  poor.money = 0;
  kill(...foes());
  step(0.1);
  assert.equal(poor.money, 350);
});

test("shop: a potion is drunk once, in the fight only; the dead still have the crowd", () => {
  const { room, state, step, client, mine, kill } = shopping();
  mine().money = 800;
  room.messages.buy(client, { item: "lifePotion" });
  room.messages.buy(client, { item: "banana" });
  const me = room.combat.players.get("me");
  room.messages.useItem(client, { slot: "potion" });
  assert.equal(mine().potion, "lifePotion");
  room.messages.shopReady(client, {});
  assert.ok(step(5, () => state.phase === "fighting"));
  me.state.hp = 100;
  room.messages.useItem(client, { slot: "potion" });
  assert.equal(mine().potion, "");
  assert.ok(me.state.hp >= 100 + me.state.maxHp / 2);
  kill("me");
  const side = me.state.team === 0 ? 1 : -1;
  for (const wrong of [null, {}, { x: "a", z: 3 }, { x: NaN, z: 1 }, { x: 0, z: -18 * side }]) room.messages.useItem(client, { slot: "crowd", at: wrong });
  assert.equal(mine().crowd, "banana");
  room.messages.useItem(client, { slot: "crowd", at: { x: 8, z: 14 * side } });
  assert.equal(mine().crowd, "");
  step(0.8);
  assert.equal(state.peels.size, 1);
  // What was used or lost can be bought, and used, again in the next round.
  kill(...[...state.players.entries()].filter(([, p]: any) => p.team !== me.state.team).map(([id]: any) => id));
  assert.ok(step(20, () => state.shop));
  mine().money = 800;
  room.messages.buy(client, { item: "lifePotion" });
  room.messages.buy(client, { item: "banana" });
  assert.deepEqual([mine().potion, mine().crowd], ["lifePotion", "banana"]);
  room.messages.shopReady(client, {});
  assert.ok(step(8, () => state.phase === "fighting"));
  me.state.hp = 100;
  room.messages.useItem(client, { slot: "potion" });
  assert.equal(mine().potion, "");
  assert.ok(me.state.hp > 100);
});
