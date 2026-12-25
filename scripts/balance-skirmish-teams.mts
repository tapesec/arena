// Balance of the 3v3 teams: plays whole matches between bots at their best, without network, with the classes given for
// each camp, and prints the rounds won, their length, and per class the damage and healing of a round and how often it
// is alive at the end. Under a hundred rounds is mostly noise (about 5 points either way at 400).
//
//   npx tsx scripts/balance-skirmish-teams.mts <dawn classes> <dusk classes> [matches=20]
//   npx tsx scripts/balance-skirmish-teams.mts gardien,pretre,arcaniste lame,pretre,arcaniste 40
import { ROUND_RUNNING } from "../packages/shared/src/index";
import { SkirmishRoom } from "../packages/server/src/SkirmishRoom";

const DT = 1 / 20;
const teams = [process.argv[2], process.argv[3]].map((list) => (list ?? "").split(","));
const games = Number(process.argv[4] ?? 20);
if (teams.some((t) => t.length !== 3)) throw new Error("usage: balance-skirmish-teams.mts <class,class,class> <class,class,class> [matches]");

const rounds = [0, 0, 0];
let seconds = 0;
const alive = new Map<string, number>();
const stats = new Map<string, { damage: number; healing: number }>();
const used = new Map<string, number>();
const bump = (map: Map<string, number>, key: string, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
for (let g = 0; g < games; g++) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const room = new SkirmishRoom() as any;
  let update: (ms: number) => void = () => {};
  room.setSimulationInterval = (fn: (ms: number) => void) => (update = fn);
  room.setPatchRate = () => {};
  room.lock = async () => {};
  room.disconnect = async () => {};
  room.broadcast = () => {};
  room.assignBotClasses = () => {
    for (const team of [0, 1]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      [...room.state.players.values()].filter((p: any) => p.team === team).forEach((p: any, i: number) => (p.classId = teams[team][i]));
    }
  };
  room.clock = { setTimeout: () => {} };
  room.roomId = `balance-${g}`;
  room.onCreate();
  const out = room.combat.out;
  const send = out.broadcast.bind(out);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  out.broadcast = (type: string, message: any, involved: string[]) => {
    if (type === "ability") bump(used, message.abilityId);
    send(type, message, involved);
  };
  const state = room.state;
  let last = ROUND_RUNNING;
  for (let t = 0; state.phase !== "ended" && t < 3600; t += DT) {
    update(DT * 1000);
    if (state.phase === "fighting" && state.roundWinner === ROUND_RUNNING) seconds += DT;
    if (state.roundWinner === last) continue;
    last = state.roundWinner;
    if (last === ROUND_RUNNING) continue;
    rounds[last]++;
    for (const p of room.combat.players.values()) if (!p.owner && p.alive) bump(alive, `${p.state.team ? "dusk" : "dawn"} ${p.state.classId}`);
  }
  for (const p of room.combat.players.values()) {
    if (p.owner) continue;
    const key = `${p.state.team ? "dusk" : "dawn"} ${p.state.classId}`;
    const s = stats.get(key) ?? { damage: 0, healing: 0 };
    s.damage += p.stats.damage;
    s.healing += p.stats.healing;
    stats.set(key, s);
  }
}
const total = rounds[0] + rounds[1] + rounds[2];
console.log(`dawn ${teams[0]} ${rounds[0]} - ${rounds[1]} dusk ${teams[1]} (${rounds[2]} draws): dusk ${((100 * rounds[1]) / Math.max(1, rounds[0] + rounds[1])).toFixed(0)} %, ${(seconds / total).toFixed(0)} s a round`);
for (const [key, s] of stats) console.log(`  ${key.padEnd(16)} ${(s.damage / total).toFixed(0)} damage, ${(s.healing / total).toFixed(0)} healing a round, alive at the end ${((100 * (alive.get(key) ?? 0)) / total).toFixed(0)} %`);
console.log("  used a round: " + [...used].filter(([id]) => id !== "auto").map(([id, n]) => `${id} ${(n / total).toFixed(1)}`).join(", "));
