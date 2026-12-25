// Calibration of the 3v3 bot levels (see gdd-3v3.md, "Difficulté des bots adverses"): plays whole 3v3 matches between
// bots, without network, team 0 at one skill and team 1 at another (the bots at their best by default), and prints the
// matches and rounds won by each team. Series shorter than 20 matches are mostly noise.
//
//   npx tsx scripts/calibrate-skirmish-bots.mts <skill> [matches=20] [opponent skill=1]
//   npx tsx scripts/calibrate-skirmish-bots.mts 0.3 30 0.4
import { ROUND_RUNNING } from "../packages/shared/src/index";
import { SkirmishRoom } from "../packages/server/src/SkirmishRoom";
import { skirmishBotLevel } from "../packages/server/src/bots/skirmishBots";

const DT = 1 / 20;
const skill = Number(process.argv[2]);
const games = Number(process.argv[3] ?? 20);
const other = Number(process.argv[4] ?? 1);
if (!Number.isFinite(skill)) throw new Error("usage: calibrate-skirmish-bots.mts <skill> [matches] [opponent skill]");

const wins = [0, 0];
const rounds = [0, 0];
let unfinished = 0;
for (let g = 0; g < games; g++) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const room = new SkirmishRoom() as any;
  let update: (ms: number) => void = () => {};
  room.setSimulationInterval = (fn: (ms: number) => void) => (update = fn);
  room.setPatchRate = () => {};
  room.lock = async () => {};
  room.disconnect = async () => {};
  room.broadcast = () => {};
  const brain = room.botBrain.bind(room);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  room.botBrain = (runtime: any) => {
    const bot = brain(runtime);
    bot.setLevel(skirmishBotLevel(runtime.state.team === 0 ? skill : other));
    return bot;
  };
  // Always the same classes: only the skill is measured (the room changes those of its bots from match to match).
  room.assignBotClasses = () => {
    for (const team of [0, 1]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      [...room.state.players.values()].filter((p: any) => p.team === team).forEach((p: any, i: number) => (p.classId = ["gardien", "pretre", "arcaniste"][i]));
    }
  };
  room.clock = { setTimeout: () => {} };
  room.roomId = `calibration-${g}`;
  room.onCreate();
  const state = room.state;
  let last = ROUND_RUNNING;
  for (let t = 0; state.phase !== "ended" && t < 3600; t += DT) {
    update(DT * 1000);
    if (state.roundWinner !== last) {
      if (state.roundWinner === 0 || state.roundWinner === 1) rounds[state.roundWinner]++;
      last = state.roundWinner;
    }
  }
  if (state.winner >= 0) wins[state.winner]++;
  else unfinished++;
}
console.log(`skill ${skill} against ${other}: matches ${wins.join("-")}, rounds ${rounds.join("-")}${unfinished ? `, ${unfinished} unfinished` : ""}`);
