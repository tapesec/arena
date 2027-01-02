import assert from "node:assert/strict";
import { test } from "node:test";
import { PARTY_GRACE, SKIRMISH, cleanPartyCode, newPartyCode } from "@arena/shared";
import { announcements } from "./announcements";
import { openParty } from "./party";
import { PartyRoom, SkirmishRoom } from "./SkirmishRoom";
import { skirmishBotLevel } from "./bots/skirmishBots";

const CONSENTED = 4000;
const LOST = 1006;
const token = (n: number) => n.toString(16).padStart(32, "0");
let rooms = 0;

// A room without a server, time advanced by hand; code: a private one, opened by the player `opener`.
function openRoom(code?: string, opener = 1) {
  const room = new (code ? PartyRoom : SkirmishRoom)() as any;
  let update: (ms: number) => void = () => {};
  room.setSimulationInterval = (fn: (ms: number) => void) => (update = fn);
  room.setPatchRate = () => {};
  room.lock = async () => {};
  room.broadcast = () => {};
  room.disconnect = async () => {};
  room.clock = { setTimeout: () => {} };
  room.roomId = `room${++rooms}`;
  const clients: any[] = [];
  Object.defineProperty(room, "clients", { value: Object.assign(clients, { getById: (id: string) => clients.find((c) => c.sessionId === id) }) });
  room.onCreate(code ? { code, token: token(opener) } : { isPrivate: true, isParty: true, code: newPartyCode(), token: token(opener) });
  const leave = (client: any, reason = CONSENTED) => {
    clients.splice(clients.indexOf(client), 1);
    room.onLeave(client, reason);
  };
  const join = (n: number) => {
    const client: any = { sessionId: `${room.roomId}-${n}-${clients.length}`, received: [] as string[], send: (type: string) => client.received.push(type) };
    client.leave = (reason: number) => leave(client, reason);
    room.onJoin(client, { name: `P${n}`, code, token: token(n) });
    clients.push(client);
    return client;
  };
  const step = (seconds: number, until?: () => boolean) => {
    for (let t = 0; t < seconds && !until?.(); t += 0.05) update(50);
  };
  const members = () => [...room.state.partyMembers.values()].map((m: any) => ({ name: m.name, place: m.place, leader: m.leader }));
  return { room, state: room.state, join, leave, step, members };
}

test("codes: easy to read out, and nothing else is taken", () => {
  const code = newPartyCode();
  assert.equal(cleanPartyCode(code), code);
  assert.equal(cleanPartyCode(` ${code.toLowerCase()} `), code);
  for (const wrong of ["", "ABC", `${code}2`, "ABCDEFG0", 12345678, { $ne: 1 }, null]) assert.equal(cleanPartyCode(wrong), null);
});

test("the public lobby stays open to everyone: no party, a countdown, and a start once everyone is ready", () => {
  const { room, state, join, step } = openRoom();
  const me = join(1);
  assert.equal(state.party, "");
  assert.equal(state.partyMembers.size, 0);
  // Commands of a private room do nothing there.
  room.messages.launch(me);
  assert.equal(state.phase, "classSelect");
  const before = state.phaseTimeLeft;
  step(1);
  assert.ok(state.phaseTimeLeft < before);
  room.messages.ready(me, { ready: true });
  assert.equal(state.phase, "loading");
});

test("private room: no countdown, only the host starts, ready or not", () => {
  const code = newPartyCode();
  const { room, state, join, step, members } = openRoom(code);
  const host = join(1);
  const guest = join(2);
  step(120);
  assert.equal(state.phase, "classSelect");
  assert.deepEqual(members(), [
    { name: "P1", place: "lobby", leader: true },
    { name: "P2", place: "lobby", leader: false },
  ]);
  room.messages.ready(host, { ready: true });
  room.messages.ready(guest, { ready: true });
  room.messages.launch(guest);
  assert.equal(state.phase, "classSelect");
  room.messages.launch(host);
  assert.equal(state.phase, "loading");
});

test("six places: a seventh is refused, one who left on purpose frees theirs, one who lost the connection keeps it", () => {
  const code = newPartyCode();
  const { room, join, leave, state } = openRoom(code);
  const clients = [1, 2, 3, 4, 5, 6].map(join);
  assert.throws(() => join(7), /full/);
  // Never a second lobby with the same code.
  assert.throws(() => openRoom(code, 7), /full/);
  // Full, but the page of a member is reloaded before their old connection is seen as lost.
  assert.ok(room.maxClients > 6);
  clients[5] = join(6);
  leave(clients[5], LOST);
  assert.throws(() => join(7), /full/);
  join(6);
  leave(clients[4]);
  join(7);
  assert.equal(state.humans0 + state.humans1, 6);
});

test("the link alone opens a private room: a wrong code or no token is refused", () => {
  const code = newPartyCode();
  const { room } = openRoom(code);
  const client = { sessionId: "x" };
  assert.throws(() => room.onJoin(client, { code: newPartyCode(), token: token(9) }), /badLink/);
  assert.throws(() => room.onJoin(client, { code }), /badLink/);
  assert.throws(() => openRoom("nope"), /badLink/);
});

test("without its code, no seat is even reserved in a private room", async () => {
  const code = newPartyCode();
  assert.equal(await PartyRoom.onAuth("", { code, token: token(1) }), true);
  for (const options of [undefined, {}, { code }, { token: token(1) }, { code: code.toLowerCase(), token: token(1) }]) await assert.rejects(PartyRoom.onAuth("", options), /badLink/);
});

test("page reloaded: the last connection takes the place, the first one goes", () => {
  const { join, state, members } = openRoom(newPartyCode());
  const first = join(1);
  join(1);
  assert.deepEqual(first.received, ["elsewhere"]);
  assert.equal(state.humans0 + state.humans1, 1);
  assert.equal(state.players.size, 6);
  assert.equal(members().length, 1);
});

// Six players, three in each camp; ask(a, b): a wants the place of b.
function fullRoom() {
  const it = openRoom(newPartyCode());
  const clients = [1, 2, 3, 4, 5, 6].map(it.join);
  const memberId = (client: any) => [...it.state.partyMembers].find(([, m]: any) => m.session === client.sessionId)![0];
  const team = (client: any) => it.state.players.get(client.sessionId).team;
  return {
    ...it,
    dawn: clients.filter((c) => team(c) === 0),
    dusk: clients.filter((c) => team(c) === 1),
    team,
    memberId,
    ask: (from: any, to: any) => it.room.messages.askSwap(from, { id: to ? memberId(to) : "" }),
    answer: (client: any, from: any, accept: boolean) => it.room.messages.answerSwap(client, { id: memberId(from), accept }),
    asks: (client: any) => it.state.partyMembers.get(memberId(client)).asks,
  };
}

test("full room: two players trade places when the one asked accepts, and keep their class", () => {
  const { room, state, dawn, dusk, team, memberId, ask, answer, asks } = fullRoom();
  assert.deepEqual([dawn.length, dusk.length], [3, 3]);
  const [a, b] = [dawn[1], dusk[1]];
  room.messages.selectTeam(a, { team: 1 });
  assert.equal(team(a), 0);
  room.messages.selectClass(a, { classId: "arcaniste" });
  room.messages.ready(a, { ready: true });
  ask(a, b);
  assert.equal(asks(a), memberId(b));
  // Only the player asked can answer.
  answer(dusk[2], a, true);
  answer(a, a, true);
  assert.equal(team(a), 0);
  answer(b, a, true);
  assert.deepEqual([team(a), team(b)], [1, 0]);
  assert.equal(state.players.get(a.sessionId).classId, "arcaniste");
  assert.equal(state.players.get(a.sessionId).ready, false);
  assert.equal(asks(a), "");
  assert.deepEqual([state.humans0, state.humans1, state.players.size], [3, 3, 6]);
  // (Answered: nothing left to accept.)
  answer(b, a, true);
  assert.deepEqual([team(a), team(b)], [1, 0]);
});

test("a request to trade places: refused, taken back, replaced, too old, or asked by both", () => {
  const { state, step, dawn, dusk, team, memberId, ask, answer, asks } = fullRoom();
  const [a, b, c] = [dawn[0], dusk[0], dusk[1]];
  ask(a, b);
  answer(b, a, false);
  assert.deepEqual([asks(a), team(a)], ["", 0]);
  // Refused: told so, and not the same one again for a while.
  const refusedBy = () => state.partyMembers.get(memberId(a)).refusedBy;
  assert.equal(refusedBy(), memberId(b));
  ask(a, b);
  assert.equal(asks(a), "");
  ask(a, c);
  assert.equal(asks(a), memberId(c));
  step(11);
  assert.equal(refusedBy(), "");
  ask(a, b);
  ask(a, null);
  answer(b, a, true);
  assert.equal(team(a), 0);
  ask(a, b);
  ask(a, c);
  assert.equal(asks(a), memberId(c));
  answer(b, a, true);
  assert.equal(team(a), 0);
  step(21);
  assert.equal(asks(a), "");
  answer(c, a, true);
  assert.equal(team(a), 0);
  // Not with one's own camp.
  ask(a, dawn[1]);
  assert.equal(asks(a), "");
  ask(a, b);
  ask(b, a);
  assert.deepEqual([team(a), team(b), asks(a), asks(b)], [1, 0, "", ""]);
});

test("a request to trade places is dropped when a place gets free, or when the match starts", () => {
  const { room, state, leave, step, dawn, dusk, team, ask, answer, asks } = fullRoom();
  const [a, b] = [dawn[1], dusk[1]];
  ask(a, b);
  leave(dusk[2]);
  step(0.1);
  assert.equal(asks(a), "");
  ask(a, b);
  assert.equal(asks(a), "");
  room.messages.selectTeam(a, { team: 1 });
  assert.equal(team(a), 1);
  ask(dawn[0], b);
  room.messages.launch(dawn[0]);
  assert.equal(state.phase, "loading");
  assert.equal(asks(dawn[0]), "");
  answer(b, dawn[0], true);
  assert.equal(team(b), 1);
});

test("three members at most in each camp, those still in the match included", () => {
  const code = newPartyCode();
  const first = openRoom(code);
  const host = first.join(1);
  first.join(2);
  first.room.messages.selectTeam(host, { team: 1 });
  first.join(3);
  first.step(0.1);
  first.room.messages.launch(host);
  // The Dusk: two of its three places are held by players in the match.
  const second = openRoom(code, 4);
  const [d, e, f] = [4, 5, 6].map(second.join);
  const team = (client: any) => second.state.players.get(client.sessionId).team;
  assert.deepEqual([d, e, f].map(team).sort(), [0, 0, 1]);
  const dawn = [d, e].find((c) => team(c) === 0) ?? f;
  second.room.messages.selectTeam(dawn, { team: 1 });
  assert.equal(team(dawn), 0);
});

test("the host gone, the oldest member takes over", () => {
  const { join, leave, step, members } = openRoom(newPartyCode());
  const host = join(1);
  join(2);
  join(3);
  leave(host);
  step(0.1);
  assert.deepEqual(members().map((m) => m.leader), [true, false]);
});

test("from one match to the next: same camp and class, the score kept, and no start before the end of the match", () => {
  const code = newPartyCode();
  const first = openRoom(code);
  const host = first.join(1);
  const guest = first.join(2);
  const camp = first.state.players.get(guest.sessionId).team;
  first.room.messages.selectClass(guest, { classId: "arcaniste" });
  first.step(0.1);
  first.room.messages.launch(host);
  first.room.messages.loadProgress(host, { progress: 100 });
  first.room.messages.loadProgress(guest, { progress: 100 });
  first.step(60, () => first.state.phase === "fighting");
  assert.equal(first.state.phase, "fighting");

  // A friend comes during the match: they wait in the next lobby, and cannot start it.
  const second = openRoom(code, 3);
  const friend = second.join(3);
  second.step(0.1);
  assert.equal(second.state.partyRound, 1);
  assert.deepEqual(second.members(), [
    { name: "P1", place: "match", leader: false },
    { name: "P2", place: "match", leader: false },
    { name: "P3", place: "lobby", leader: true },
  ]);
  second.room.messages.launch(friend);
  assert.equal(second.state.phase, "classSelect");

  first.room.endMatch(1);
  assert.equal(first.state.partyWins1, 1);
  first.leave(guest);
  first.leave(host);
  const back = second.join(2);
  second.join(1);
  second.step(0.1);
  const again = second.state.players.get(back.sessionId);
  assert.equal(again.team, camp);
  assert.equal(again.classId, "arcaniste");
  assert.equal(second.state.partyRound, 0);
  assert.equal(second.state.partyWins1, 1);
  // The host leads again.
  assert.deepEqual(second.members().filter((m) => m.leader).map((m) => m.name), ["P1"]);
});

test("a party left by all is forgotten after a while, its places after the grace delay", () => {
  const code = newPartyCode();
  const party = openParty(code, 0);
  party.enter(token(1), "s", "r");
  party.leave(token(1), "s", true, 0);
  party.sweep(PARTY_GRACE * 1000 - 1);
  assert.equal(party.members.size, 1);
  party.sweep(PARTY_GRACE * 1000);
  assert.equal(party.members.size, 0);
  assert.equal(openParty(code, 60_000), party);
  // (Even if no other party was opened meanwhile.)
  assert.notEqual(openParty(code, 3 * 3_600_000), party);
});

test("a party whose last players closed their tab is forgotten too, even if nothing happened since", () => {
  const code = newPartyCode();
  const party = openParty(code, 0);
  party.enter(token(1), "s", "r");
  party.leave(token(1), "s", true, 0);
  assert.equal(openParty(code, 20 * 60_000), party);
  assert.notEqual(openParty(code, 3 * 3_600_000), party);
});

// A match under way with P1 (Dawn), and the lobby of the next one, whose players can go into it.
function runningMatch() {
  const code = newPartyCode();
  const match = openRoom(code);
  const host = match.join(1);
  match.room.messages.launch(host);
  match.room.messages.loadProgress(host, { progress: 100 });
  match.step(60, () => match.state.phase === "fighting");
  const party = openParty(code);
  party.match!.reserve = async (options) => ({ options }) as never;
  const lobby = openRoom(code, 2);
  // Goes from the lobby to the match, as the client does: out of the lobby, then into the match.
  const enter = async (client: any, n: number) => {
    await lobby.room.messages.enterMatch(client);
    assert.ok(client.received.includes("matchSeat"));
    lobby.leave(client);
    assert.ok(openParty(code).members.has(token(n)));
    return match.join(n);
  };
  // Ends the round being played: `loser` falls.
  const endRound = (loser: number) => {
    match.state.players.forEach((p: any) => p.team === loser && (p.hp = 0));
    const round = match.state.round;
    match.step(60, () => match.state.phase === "ended" || (match.state.round > round && match.state.phase === "fighting"));
  };
  const team = (t: number) => [...match.state.players.entries()].filter(([, p]: any) => p.team === t);
  return { match, lobby, host, party, enter, endRound, team };
}

test("a match under way: who comes takes the place of a bot when the next round begins, with their camp and class", async () => {
  const { match, lobby, party, enter, endRound, team } = runningMatch();
  const late = lobby.join(2);
  lobby.room.messages.selectClass(late, { classId: "arcaniste" });
  const bar = ["frostbolt", "iceWall", "firebolt", "frostNova"];
  lobby.room.messages.bars(late, { bars: { "arcaniste-1": bar } });
  const camp = lobby.state.players.get(late.sessionId).team;
  assert.equal(camp, 1);
  const entrant = await enter(late, 2);
  const id = entrant.sessionId;
  assert.equal(match.state.players.has(id), false);
  assert.deepEqual({ ...match.state.entrants.get(id).toJSON() }, { name: "P2", team: 1, classId: "arcaniste", bar: bar.join() });
  assert.equal(party.members.size, 2);
  match.room.messages.loadProgress(entrant, { progress: 100 });
  // Commands sent meanwhile do nothing.
  match.room.messages.cast(entrant, { abilityId: "firebolt" });
  match.room.messages.input(entrant, { up: true, seq: 1 });
  match.step(1);
  assert.equal(match.state.players.has(id), false);
  endRound(0);
  const player = match.state.players.get(id);
  assert.equal(match.state.entrants.size, 0);
  assert.deepEqual([player.name, player.team, player.classId, player.isBot], ["P2", 1, "arcaniste", false]);
  assert.deepEqual(match.room.combat.players.get(id).classDef.abilities, bar);
  assert.ok(player.hp > 0 && player.hp === player.maxHp);
  assert.deepEqual([team(0).length, team(1).length], [3, 3]);
  assert.equal(match.room.combat.players.size, 6);
  assert.equal(match.room.bots.length, 4);
  // Left on purpose: a bot takes over, the place is free again.
  match.leave(entrant);
  assert.equal(player.isBot, true);
  assert.equal(match.room.bots.length, 5);
  assert.equal(party.members.size, 1);
});

test("a match under way: who has not loaded the arena yet waits for another round", async () => {
  const { match, lobby, enter, endRound } = runningMatch();
  const entrant = await enter(lobby.join(2), 2);
  match.room.messages.loadProgress(entrant, { progress: 60 });
  endRound(0);
  assert.equal(match.state.players.has(entrant.sessionId), false);
  match.room.messages.loadProgress(entrant, { progress: 100 });
  endRound(1);
  assert.equal(match.state.players.has(entrant.sessionId), true);
});

test("a match under way: five come in, every bot gives way, and a team never has more than three", async () => {
  const { match, lobby, enter, endRound, team } = runningMatch();
  const inLobby = [2, 3, 4, 5, 6].map((n) => [n, lobby.join(n)] as const);
  for (const [n, client] of inLobby) match.room.messages.loadProgress(await enter(client, n), { progress: 100 });
  assert.equal(match.state.entrants.size, 5);
  endRound(0);
  assert.equal(match.state.entrants.size, 0);
  assert.equal(match.room.bots.length, 0);
  for (const camp of [0, 1]) assert.deepEqual(team(camp).map(([, p]: any) => p.isBot), [false, false, false]);
});

test("a match under way: one who lost the connection comes back into it, and the same tab never plays twice", async () => {
  const { match, lobby, host, party, enter, endRound } = runningMatch();
  match.leave(host, LOST);
  assert.equal(match.room.bots.length, 6);
  const back = await enter(lobby.join(1), 1);
  match.room.messages.loadProgress(back, { progress: 100 });
  endRound(0);
  assert.equal(match.state.players.get(back.sessionId).isBot, false);
  assert.equal(party.members.size, 1);
  // Again, from another tab opened with the same secret, while the first one still plays.
  const twice = match.join(1);
  assert.ok(back.received.includes("elsewhere"));
  assert.equal(match.state.entrants.size, 1);
  assert.equal([...match.state.players.values()].filter((p: any) => !p.isBot).length, 0);
  assert.equal(party.members.size, 1);
  assert.ok(twice);
});

test("a match under way: a stranger, or a public match, takes no one", async () => {
  const { match } = runningMatch();
  assert.throws(() => match.join(9), /started/);
  const open = openRoom();
  open.room.messages.ready(open.join(1), { ready: true });
  assert.throws(() => open.join(2), /started/);
});

test("a match that ends before the next round: who waited keeps their place in the room", async () => {
  const { match, lobby, party, enter, endRound } = runningMatch();
  for (let won = 1; won < SKIRMISH.rounds; won++) endRound(1);
  const entrant = await enter(lobby.join(2), 2);
  endRound(1);
  assert.equal(match.state.phase, "ended");
  assert.ok(entrant.received.includes("xp") === false);
  match.leave(entrant);
  assert.equal(party.members.size, 2);
});

test("page reloaded while the match loads, in a team of three players: their old place is free at once", () => {
  const code = newPartyCode();
  const { room, state, join } = openRoom(code);
  const clients = [1, 2, 3, 4, 5, 6].map(join);
  room.messages.launch(clients[0]);
  // The old connection only closes later.
  clients[2].leave = () => {};
  const back = join(3);
  assert.equal(state.entrants.has(back.sessionId), true);
  assert.equal(state.players.size, 6);
  assert.equal([...state.players.values()].filter((p: any) => p.isBot).length, 1);
  assert.equal(state.loading.size, 6);
});

test("only the host may have the room announced, not who stands in for them", () => {
  const { match, lobby, host, party } = runningMatch();
  const guest = lobby.join(2);
  assert.equal(party.leader()?.name, "P2");
  assert.equal(lobby.state.partyHost, "m1");
  const asked: string[] = [];
  const { open, close } = announcements;
  announcements.open = () => void asked.push("open");
  announcements.close = async () => void asked.push("close");
  try {
    lobby.room.messages.announce(guest, { on: true });
    lobby.room.messages.announce(guest, { on: false });
    assert.deepEqual(asked, []);
    match.leave(host);
    lobby.room.messages.announce(guest, { on: true });
    assert.deepEqual(asked, ["open"]);
  } finally {
    Object.assign(announcements, { open, close });
  }
});

test("going into the match: the seat carries the visitor known in the lobby, if there is one", async () => {
  const { lobby, party } = runningMatch();
  const client = lobby.join(2);
  const asked: any[] = [];
  party.match!.reserve = async (options) => (asked.push(options), { options }) as never;
  await lobby.room.messages.enterMatch(client);
  assert.equal(asked[0].visitor, undefined);
  lobby.room.entering.clear();
  const visitor = { id: "123e4567-e89b-42d3-a456-426614174000", since: 20_800, src: "amis" };
  lobby.room.browsers.set(client.sessionId, { browser: "Chrome", mobile: false, visitor: visitor.id, since: visitor.since, src: visitor.src });
  await lobby.room.messages.enterMatch(client);
  assert.deepEqual(asked[1].visitor, visitor);
});

// The levels of the bots of a camp.
const levels = (room: any, team: number) => room.bots.filter((b: any) => b.player.state.team === team).map((b: any) => b.level);

function playing(...skills: { skill: number; fixed?: number | null }[]) {
  const game = openRoom(newPartyCode());
  const clients = skills.map((skill, i) => {
    const client = game.join(i + 1);
    game.room.messages.skill(client, skill);
    return client;
  });
  game.room.startLoading();
  game.room.startMatch();
  return { ...game, clients };
}

test("bots: one level for both camps, the mean skill of the players", () => {
  const alone = playing({ skill: 0.3 });
  assert.deepEqual([levels(alone.room, 0).length, levels(alone.room, 1).length], [2, 3]);
  for (const level of [0, 1].flatMap((team) => levels(alone.room, team))) assert.deepEqual(level, skirmishBotLevel(0.3));
  const two = playing({ skill: 0.25 }, { skill: 0.75 });
  for (const level of [0, 1].flatMap((team) => levels(two.room, team))) assert.deepEqual(level, skirmishBotLevel(0.5));
});

test("bots: the level picked by the host goes for both camps, that of a guest counts for nothing", () => {
  const hosted = playing({ skill: 0.9, fixed: 0.1 }, { skill: 0.7 });
  for (const level of [0, 1].flatMap((team) => levels(hosted.room, team))) assert.deepEqual(level, skirmishBotLevel(0.1));
  assert.equal(hosted.state.botsAuto, false);
  const guest = playing({ skill: 0.25 }, { skill: 0.75, fixed: 1 });
  assert.equal(guest.state.botsAuto, true);
  for (const level of [0, 1].flatMap((team) => levels(guest.room, team))) assert.deepEqual(level, skirmishBotLevel(0.5));
});

test("bots: a player gone, all change level together at the next round", () => {
  const { room, clients, leave } = playing({ skill: 0.25 }, { skill: 0.75 });
  leave(clients[1]);
  assert.equal(room.bots.length, 5);
  for (const bot of room.bots) assert.deepEqual(bot.level, skirmishBotLevel(0.5));
  room.beginRound();
  for (const bot of room.bots) assert.deepEqual(bot.level, skirmishBotLevel(0.25));
});

test("bots: a player who never finished loading no longer counts once the fight starts", () => {
  const { room, clients } = playing({ skill: 0.25 }, { skill: 0.75 });
  room.loadProgress.set(clients[0].sessionId, 100);
  room.startFight();
  assert.equal(room.bots.length, 5);
  for (const bot of room.bots) assert.deepEqual(bot.level, skirmishBotLevel(0.25));
});
