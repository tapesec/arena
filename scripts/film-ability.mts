// Films abilities in a real 3v3 match, to judge an effect as the game draws it (its own server and page, headless Chrome:
// the dev servers are left alone). The player's character stands before an enemy and uses each ability in turn; the
// result is one image, a row per use, a column per moment.
//
//   npx tsx scripts/film-ability.mts <class> <0 Dawn|1 Dusk> <ability,ability…> [options]
//   npx tsx scripts/film-ability.mts lame 1 lacerate,bite
//   npx tsx scripts/film-ability.mts lame 0 parasol foe=pretre answer=smite gap=6
//
//   foe=<class>       the enemy in front (gardien)
//   answer=<ability>  what the enemy does to the player 0.3 s later, at once whatever its cast time ("auto": a caster's bolt; a shield goes to itself)
//   before=<ability>  what the enemy starts for real 0.3 s before the use, to break it at the right moment (a cast, a Charge)
//   gap=<m>           how far it stands (2)
//   at=<ms,ms…>       the moments shown after the use (by default two during the cast, then 100 to 1700 ms after it)
//   ally=<m>          how far aside the ally stands (2)
//   watch=foe|self    follows the enemy (thrown away…) or the player (a minecart…) instead of the middle of the scene
//   corpse=<m>        a teammate of the enemy lies dead this far beside it (to be raised)
//   also=<ability,…>  on the bar too, not used (to press its key from a probe: the aim)
//   every=<s>         time between two uses (longer, to see the end of a minecart)
//   uses=<n>          how many uses are filmed (4, or one of each)
//   query=<a:b,…>     added to the address of the game (?a=b), for what is chosen by it in development
//   crowd=<m>         the other enemies stand this far beside it, one on each side (a ricochet, an area)
//   on=self           an ability for an ally goes to the player itself
//   again=<ms>        the player runs aside meanwhile, then uses it again after that time (Mirror Image)
//   runs=<degrees>    which way it runs then (90: away from the camera; 180: across the picture, to the enemy)
//   zoom=<times>      closer than usual, to look at the hands (1)
//   sound=<file>      also records what the game plays (webm), and prints each sound with its volume
//   probe=<file.js>   an expression run in the page as the filming starts (a promise is waited for); its value is printed
//   out=<file>        the image (~/devProject/tripo-out/controles/film.jpg)
//
// The ability is used as a player would: cast time, range and refusals included; an ability for an ally goes to one
// standing aside, and a technique that needs a block has had it. Everyone is put back in place at each use, at 60 % life; effects last until the list starts again (Lacerate
// then Bite works, a second Frost Nova is not met by an immunity). Prints what the server resolved or refused, and the
// page's errors. About 40 seconds, more with cast times; one at a time (or with FILM_SHIFT: see below). A label is the time just before
// the picture, which may be a tenth of a second later. A Guardian in front blocks a blow now and then.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BAR_SIZE, getAbility, isSkirmishClass, skirmishCatalogue, skirmishClass, writeBar } from "../packages/shared/src/index";

// (Classes not released yet are filmed too: see UNRELEASED_CLASSES. Read as the shared package loads, hence the new start.)
if (process.env.UNRELEASED !== "1") {
  const again = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, UNRELEASED: "1" } });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => again.kill(signal));
  process.exit(await new Promise<number>((resolve) => again.once("exit", (code) => resolve(code ?? 1))));
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// (FILM_SHIFT=1, 2…: other ports, to film two abilities at the same time.)
const SHIFT = Number(process.env.FILM_SHIFT ?? 0);
const SERVER_PORT = 2584 + SHIFT;
const WEB_PORT = 5184 + SHIFT;

const [classId, camp, list, ...rest] = process.argv.slice(2);
if (!classId || !/^[01]$/.test(camp ?? "") || !list) throw new Error("usage: film-ability.mts <class> <0|1> <ability,ability…> [foe=] [answer=] [gap=] [at=] [zoom=] [watch=foe] [on=self] [again=] [out=]");
const options = Object.fromEntries(rest.map((option) => option.split("=") as [string, string]));
const abilities = list.split(",");
const foeClass = options.foe ?? "gardien";
const gap = Number(options.gap ?? 2);
if (!isSkirmishClass(classId, Number(camp)) || !isSkirmishClass(foeClass, 1 - Number(camp))) throw new Error(`${classId} or ${foeClass} is not played in 3v3 in its camp (see SKIRMISH_CLASSES)`);
// A bar with those asked for, then the starter one's.
const barOf = (id: string, team: number, wanted: string[]) => {
  for (const ability of wanted) if (!skirmishCatalogue(id, team).includes(ability)) throw new Error(`${ability} is not in the 3v3 catalogue of ${id} in this camp`);
  if (new Set(wanted).size > BAR_SIZE) throw new Error(`a bar holds ${BAR_SIZE} abilities: film the others apart`);
  return writeBar([...new Set([...wanted, ...skirmishClass(id, team).abilities])].slice(0, BAR_SIZE));
};
const bar = barOf(classId, Number(camp), [...new Set([...abilities, ...(options.also?.split(",") ?? [])])]);
if (options.before && !getAbility(options.before)) throw new Error(`no ability ${options.before}`);
if (options.answer && options.answer !== "auto" && !getAbility(options.answer)) throw new Error(`no ability ${options.answer}`);
// Between two uses (seconds).
const every = Number(options.every ?? 0) || (2.6 + Math.max(...abilities.map((id) => getAbility(id)!.castTime)));

if (process.env.FILM_SERVER) await serve();
else await film();

// The game server, whose fight is replaced by the scene.
async function serve() {
  const { SKIRMISH } = await import("../packages/shared/src/index");
  const { SkirmishRoom } = await import("../packages/server/src/SkirmishRoom");
  const { removeEffect } = await import("../packages/server/src/combat/effectStore");
  Object.assign(SKIRMISH, { intro: 1.5, shop: 0, firstShop: 0, shopEnter: 0, countdown: 1 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const room = SkirmishRoom.prototype as any;
  const { humans, onJoin, assignBotClasses, startLoading, updateFight } = room;
  let joining = false;
  room.humans = function (team: number) {
    return joining ? (team === Number(camp) ? 0 : 9) : humans.call(this, team);
  };
  room.onJoin = function (...args: unknown[]) {
    joining = true;
    // (A private room counts the places of its party: the player goes to the camp asked for.)
    if (this.party) this.party.count = (team: number) => (team === Number(camp) ? 0 : 9);
    try {
      return onJoin.apply(this, args);
    } finally {
      joining = false;
      if (this.party) delete this.party.count;
    }
  };
  room.startLoading = function () {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const players = [...this.state.players.values()] as any[];
    const me = players.find((p) => !p.isBot);
    if (me) Object.assign(me, { classId, bar });
    return startLoading.call(this);
  };
  // (The room deals the classes of the bots again as it starts loading.)
  room.assignBotClasses = function () {
    assignBotClasses.call(this);
    // (The starter bars: the same scene from one take to the next.)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const p of this.state.players.values() as Iterable<any>) if (p.isBot) p.bar = "";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const foes = ([...this.state.players.values()] as any[]).filter((p) => p.isBot && p.team !== Number(camp));
    if (foes.length && !foes.some((p) => p.classId === foeClass)) foes[0].classId = foeClass;
  };
  room.updateShrink = () => {};
  let clock = 0;
  let next = 2;
  let turn = 0;
  let answerAt = Infinity;
  let againAt = Infinity;
  let useAt = Infinity;
  let use = () => {};
  room.updateFight = function (dt: number) {
    const { combat } = this;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const all = [...combat.players.values()] as any[];
    const me = all.find((p) => !p.state.isBot && !p.owner);
    const foe = me && all.find((p) => p.state.team !== me.state.team && !p.owner && p.state.classId === foeClass);
    if (!me || !foe) return updateFight.call(this, dt);
    if (!combat.filmed) {
      combat.filmed = true;
      combat.globalCooldown = 0;
      const refuse = combat.sendError.bind(combat);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      combat.sendError = (player: any, code: string, ...more: unknown[]) => {
        console.log("EVENT", clock.toFixed(2), player === me ? "player" : "enemy", "refused", code);
        refuse(player, code, ...more);
      };
      const emit = combat.emit.bind(combat);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      combat.emit = (event: any) => {
        console.log("EVENT", clock.toFixed(2), event.sourceId === me.id ? "player" : "enemy", event.kind, event.abilityId, event.amount ?? "", event.detail ?? "");
        emit(event);
      };
    }
    clock += dt;
    if (clock >= answerAt) {
      answerAt = Infinity;
      foe.cooldowns.clear();
      if (options.answer === "auto") combat.shoot(foe, me);
      else combat.resolveAbility(foe, getAbility(options.answer!), /self|ally/i.test(getAbility(options.answer!)!.target) ? foe.id : me.id);
    }
    if (options.again) me.input = clock < againAt && againAt < Infinity ? { up: true, down: false, left: false, right: false, steer: true, yaw: (Number(options.runs ?? 90) * Math.PI) / 180 } : { up: false, down: false, left: false, right: false };
    if (clock >= againAt) {
      againAt = Infinity;
      combat.useAbility(me.id, abilities[(turn - 1) % abilities.length]);
    }
    if (clock >= useAt) {
      useAt = Infinity;
      use();
    }
    if (clock >= next) {
      next = clock + every;
      const ally = all.find((p) => p !== me && p.state.team === me.state.team && !p.owner);
      let others = 0;
      for (const p of all.filter((p) => !p.owner)) {
        const at = p === me ? { x: 0, z: 6, facing: Math.PI } : p === foe ? { x: 0, z: 6 - gap, facing: 0 } : p === ally ? { x: Number(options.ally ?? 2), z: 6, facing: Math.PI } : p.state.team !== me.state.team && (options.crowd || options.corpse) ? { x: (others++ ? -1 : 1) * Number(options.crowd ?? options.corpse), z: 6 - gap, facing: 0 } : { x: -14, z: -8 };
        Object.assign(p.state, at, { hp: Math.round(p.state.maxHp * 0.6), attacking: false, lock: "", queuedAbility: "" });
        p.cooldowns.clear();
        if (options.corpse && others === 1 && p.state.team !== me.state.team && p !== foe) p.state.hp = 0;
        if (turn % abilities.length === 0) {
          // (What the last turn left on the ground.)
          combat.clearWalls();
          this.summons.clear();
          p.controls = {};
        }
        if (turn % abilities.length === 0) for (const effect of [...p.state.effects]) removeEffect(p, effect);
      }
      const ability = getAbility(abilities[turn++ % abilities.length])!;
      me.targetId = (/ally/i.test(ability.target) ? (options.on === "self" ? me : ally) : foe).id;
      use = () => {
        if (options.answer) answerAt = clock + 0.3;
        if (options.again) againAt = clock + Number(options.again) / 1000;
        if (ability.reactive === "block") combat.noteBlock(me);
        console.log("USE", ability.id, Date.now());
        combat.useAbility(me.id, ability.id, false, { angle: Math.PI, at: null });
      };
      if (options.before) {
        combat.setTarget(foe.id, me.id);
        combat.useAbility(foe.id, options.before);
        useAt = clock + 0.3;
      } else use();
    }
    // (A melee technique also starts the weapon's own blows: not filmed.)
    me.state.attacking = false;
    this.summons.update(dt);
    combat.tick(dt);
  };
  process.chdir(path.join(ROOT, "packages/server"));
  await import("../packages/server/src/index");
}

async function film() {
  const momentsOf = (id: string) => {
    if (options.at) return options.at.split(",").map(Number);
    const cast = getAbility(id)!.castTime * 1000;
    return cast ? [cast * 0.4, cast * 0.85, ...[100, 250, 450, 700, 1100, 1700].map((t) => cast + t)] : [100, 250, 400, 550, 750, 1000, 1300, 1700];
  };
  const out = options.out ?? path.join(homedir(), `devProject/tripo-out/controles/film${SHIFT || ""}.jpg`);
  const profile = mkdtempSync(path.join(tmpdir(), "film-"));
  const started: ChildProcess[] = [];
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const bin = path.join(ROOT, "node_modules/.bin");
  let log = "";
  const stop = async () => {
    started.forEach((child) => child.kill());
    await wait(500);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => void stop().then(() => process.exit(1)));
  try {
    const server = spawn(path.join(bin, "tsx"), [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { env: { ...process.env, FILM_SERVER: "1", PORT: String(SERVER_PORT) } });
    for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => (log += data));
    const web = spawn(path.join(bin, "vite"), ["--port", String(WEB_PORT), "--strictPort"], { cwd: path.join(ROOT, "packages/client"), env: { ...process.env, GAME_SERVER_URL: `http://localhost:${SERVER_PORT}` }, stdio: "ignore" });
    const chrome = spawn(
      process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=900,640", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--no-first-run", "about:blank"],
      { stdio: "ignore" },
    );
    started.push(server, web, chrome);
    for (const child of started) child.on("error", (error) => (log += `${error}\n`));
    const portFile = path.join(profile, "DevToolsActivePort");
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await wait(100);
    await wait(2500);
    if (server.exitCode !== null || !existsSync(portFile)) throw new Error(`the game server or Chrome did not start:\n${log}`);
    const debug = readFileSync(portFile, "utf8").split("\n")[0];
    const tab = (await (await fetch(`http://127.0.0.1:${debug}/json/new?about:blank`, { method: "PUT" })).json()) as { webSocketDebuggerUrl: string };
    const socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve) => (socket.onopen = resolve));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const calls = new Map<number, (result: any) => void>();
    const errors: string[] = [];
    let count = 0;
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(String(data));
      if (message.id) calls.get(message.id)?.(message.result);
      else if (message.method === "Runtime.exceptionThrown") errors.push(String(message.params.exceptionDetails.exception?.description).slice(0, 300));
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const send = (method: string, params: object = {}) => new Promise<any>((resolve) => (calls.set(++count, resolve), socket.send(JSON.stringify({ id: count, method, params }))));
    const run = async (expression: string) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
    const until = async (expression: string, ms: number, what: string) => {
      for (const end = Date.now() + ms; Date.now() < end; await wait(150)) if (await run(expression)) return console.log(`${what} (${process.uptime().toFixed(0)} s)`);
      throw new Error(`${what}: nothing after ${ms / 1000} s\n${errors.join("\n")}\n${log.slice(-1500)}`);
    };
    const click = (label: string) => `(()=>{const b=[...document.querySelectorAll("button")].find(b=>${label}.test(b.innerText));b?.click();return !!b})()`;
    await send("Runtime.enable");
    await send("Page.enable");
    // Each sound that starts, and the whole mix as it goes to the speakers.
    if (options.sound) await send("Page.addScriptToEvaluateOnNewDocument", { source: `(()=>{const start=AudioBufferSourceNode.prototype.start,connect=AudioNode.prototype.connect,from=new WeakMap();window.heard=[];
      AudioNode.prototype.connect=function(to,...more){if(to instanceof AudioNode)from.set(this,to);if(to instanceof AudioDestinationNode&&!window.tape){const d=this.context.createMediaStreamDestination();connect.call(this,d);window.tape=new MediaRecorder(d.stream);window.tapes=[];tape.ondataavailable=e=>tapes.push(e.data)}return connect.call(this,to,...more)};
      AudioBufferSourceNode.prototype.start=function(...a){let n=this,g=1;for(let i=0;i<5&&(n=from.get(n));i++)if(n instanceof GainNode)g*=n.gain.value;heard.push([Date.now(),this.buffer?.duration.toFixed(2),g.toFixed(2),this.context.state]);return start.apply(this,a)}})()` });
    await send("Page.navigate", { url: `http://localhost:${WEB_PORT}/${options.query ? `?${options.query.replaceAll(":", "=").replaceAll(",", "&")}` : ""}` });
    await until(click("/^(play|jouer)$/i"), 15_000, "home page");
    await until(click("/^(ready|pr[êe]t|start|lancer)/i"), 20_000, "lobby");
    const me = "[...players.values()].find(p=>!p.state.isBot&&!p.state.owner)";
    await until(`window.players&&!!${me}?.model`, 40_000, "match");
    for (let i = 0; i < 40 && !log.includes("USE"); i++) await wait(250);
    if (!log.includes("USE")) throw new Error(`the scene did not start\n${log.slice(-1500)}`);
    await run(`(()=>{const c=scene.activeCamera;Object.defineProperty(c,"fov",{get:()=>${0.42 / Number(options.zoom ?? 1)},set(){}});c.getProjectionMatrix(true)})()`);

    if (options.sound) await run("tape?.start();window.tapeFrom=Date.now()");
    const probed = options.probe ? run(readFileSync(options.probe, "utf8")) : null;
    // Pictures one after the other, each with its time and where the middle of the scene is on it.
    await send("Page.captureScreenshot", { format: "jpeg" }); // (the first one is slow)
    const shots: { t: number; x: number; y: number; data: string }[] = [];
    // (The first use is over before the filming starts; the last one is filmed to its last moment.)
    const length = (Number(options.uses) || Math.max(4, abilities.length)) * every + Math.max(2, Math.max(...abilities.flatMap(momentsOf)) / 1000 + 1);
    for (const end = Date.now() + length * 1000; Date.now() < end; ) {
      const at = await run(`(()=>{const f=${options.watch === "foe"}&&[...players.values()].find(p=>p.state.team!==${me}.state.team&&p.state.classId===${JSON.stringify(foeClass)})?.root.position||${options.watch === "self"}&&${me}.root.position,v=f||{x:0,y:${me}.root.position.y,z:${6 - gap / 2}},m=scene.getTransformMatrix().m,w=v.x*m[3]+(v.y+1)*m[7]+v.z*m[11]+m[15];return{t:Date.now(),x:((v.x*m[0]+(v.y+1)*m[4]+v.z*m[8]+m[12])/w+1)/2*innerWidth,y:(1-(v.x*m[1]+(v.y+1)*m[5]+v.z*m[9]+m[13])/w)/2*innerHeight}})()`);
      shots.push({ ...at, data: (await send("Page.captureScreenshot", { format: "jpeg", quality: 85 })).data });
    }
    if (probed) console.log("PROBE", JSON.stringify(await probed));
    if (options.sound) {
      const tape: string = await run(`new Promise(done=>{tape.onstop=async()=>{const b=new Uint8Array(await new Blob(tapes).arrayBuffer());let s="";for(let i=0;i<b.length;i+=30000)s+=String.fromCharCode(...b.subarray(i,i+30000));done(btoa(s))};tape.stop()})`);
      writeFileSync(options.sound, Buffer.from(tape, "base64"));
      const [from, heard]: [number, [number, string, string, string][]] = await run("[tapeFrom,heard.filter(h=>h[0]>tapeFrom)]");
      for (const [t, length, volume, state] of heard) console.log(`HEARD ${((t - from) / 1000).toFixed(2)} s: ${length} s long, volume ${volume}, ${state}`);
      for (const [, id, t] of log.matchAll(/^USE (\S+) (\d+)$/gm)) if (Number(t) > from) console.log(`USED ${((Number(t) - from) / 1000).toFixed(2)} s: ${id}`);
    }
    const uses = [...log.matchAll(/^USE (\S+) (\d+)$/gm)].map(([, id, t]) => ({ id, t: Number(t) })).filter(({ id, t }) => t > shots[0].t - 100 && t < shots.at(-1)!.t - momentsOf(id).at(-1)!);
    if (!uses.length) throw new Error("no use of the ability on the pictures");
    const cells = uses.flatMap((use, row) =>
      momentsOf(use.id).map((moment, column) => {
        const shot = shots.reduce((a, b) => (Math.abs(b.t - use.t - moment) < Math.abs(a.t - use.t - moment) ? b : a));
        return { row, column, label: `${use.id} ${shot.t - use.t} ms`, ...shot };
      }),
    );
    // Wide enough for the two of them and some room.
    const zoom = Math.max(1.15, (gap + 3) / 5, (Math.abs(Number(options.ally ?? 2)) + 3) / 4.2);
    const image: string = await run(`(async()=>{const cells=${JSON.stringify(cells)};const W=300,H=266,c=document.createElement("canvas");Z=${zoom};c.width=W*${momentsOf(abilities[0]).length};c.height=H*${uses.length};const g=c.getContext("2d");
      for(const k of cells){const i=new Image();i.src="data:image/jpeg;base64,"+k.data;await i.decode();g.drawImage(i,k.x-W*Z/2,k.y-H*Z*.6,W*Z,H*Z,k.column*W,k.row*H,W-3,H-3);g.fillStyle="#fff";g.font="13px sans-serif";g.fillText(k.label,k.column*W+5,k.row*H+15)}
      return c.toDataURL("image/jpeg",.85).split(",")[1]})()`);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(image, "base64"));
    console.log(log.split("\n").filter((line) => /^(USE|EVENT)/.test(line)).slice(0, 60).join("\n"));
    console.log(`${uses.length} uses, ${shots.length} pictures, page errors: ${errors.length ? errors.join("\n") : "none"}\n${out}`);
    socket.close();
  } finally {
    await stop();
  }
  process.exit(0);
}
