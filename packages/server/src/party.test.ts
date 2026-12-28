import assert from "node:assert/strict";
import { test } from "node:test";
import { PARTY_GRACE, cleanPartyCode, newPartyCode } from "@arena/shared";
import { openParty } from "./party";
import { PartyRoom, SkirmishRoom } from "./SkirmishRoom";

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
