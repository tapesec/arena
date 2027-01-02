// Films a real 3v3 fight for the background of the home page: bots only, all at their best, no interface, seen as
// in play but closer (its own server and page, headless Chrome: the dev servers are left alone).
//
//   npx tsx scripts/film-fight.mts [seconds=30] [class=lame] [out=~/devProject/tripo-out/accueil-combat/fight.mp4]
//
// For a trailer: dawn=gardien,lame,pretre dusk=... (the three of each camp), radius=20 (m), aside=0 (action centred),
// follow=lame1 (keeps to that fighter and the nearest foe), deaths=1 (they can die). The angle never changes.
//
// The page joins as a player whose character is taken off the field at once (dead, hidden, replaced by a bot). Writes the
// raw film and, beside it, a .json: the blows, casts and kills, in seconds of the film, to pick the
// moments worth keeping. One film at a time: two at once starve the graphics card, and the video encoder gives up.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GAME_CAMERA } from "../packages/client/src/game/CameraController";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// The view of the match (same tilt, same fixed heading), a little closer: 37.4 m in play, too far behind a title and a form.
const DEFAULT_RADIUS = 25;
// The action stands right of the middle (share of the width): the title and the form are on the left.
const DEFAULT_ASIDE = 0.2;
// The fighters are kept this close to the centre (m): the action stays in the picture, the camera out of the stands.
const RING = 7;
const options = Object.fromEntries(process.argv.slice(2).map((option) => option.split("=") as [string, string]));
const SERVER_PORT = 2586;
const WEB_PORT = 5186;
const seconds = Number(options.seconds ?? 30);
const RADIUS = Number(options.radius ?? DEFAULT_RADIUS);
const ASIDE = Number(options.aside ?? DEFAULT_ASIDE);

if (process.env.FILM_SERVER) await serve();
else await film();

async function serve() {
  const { SKIRMISH } = await import("../packages/shared/src/index");
  const { SkirmishRoom } = await import("../packages/server/src/SkirmishRoom");
  const { SKIRMISH_BOT_LEVELS } = await import("../packages/server/src/bots/skirmishBots");
  Object.assign(SKIRMISH, { intro: 1.5, shop: 0, firstShop: 0, shopEnter: 0, countdown: 1, rounds: 99 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const room = SkirmishRoom.prototype as any;
  const { onJoin, startMatch, assignBotClasses, closeGates, updateFight } = room;
  room.onJoin = function (...args: unknown[]) {
    onJoin.apply(this, args);
    // (The place taken by the page is given back to a bot.)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const me = [...this.state.players.values()].find((p: any) => !p.isBot) as any;
    this.addBot(me.team);
    this.lobbyChanged();
  };
  // (Those facing the page's player would play at their skill, low on a new profile.)
  room.botLevel = () => SKIRMISH_BOT_LEVELS.normal;
  // Different classes on each side: the bots beside a player would be Guardians past the first two.
  room.assignBotClasses = function () {
    assignBotClasses.call(this);
    if (this.phase !== "classSelect") return;
    for (const team of [0, 1]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const bots = [...this.state.players.values()].filter((p: any) => p.isBot && p.team === team) as any[];
      const chosen = (team ? options.dusk : options.dawn)?.split(",") ?? [options.class ?? "lame", "pretre", "arcaniste"];
      chosen.forEach((id, i) => {
        if (!bots[i]) return;
        bots[i].classId = id;
        this.giveBotBar(bots[i]);
      });
    }
  };
  room.closeGates = function () {
    closeGates.call(this);
    const { confine } = this.combat;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.combat.confine = (runtime: any, pos: any) => {
      const held = confine(runtime, pos);
      const far = Math.hypot(held.x, held.z) / RING;
      return far > 1 ? { ...held, x: held.x / far, z: held.z / far } : held;
    };
  };
  // Nobody dies while filming: a fight of six for the whole film, no bodies on the ground.
  room.updateFight = function (dt: number) {
    if (!options.deaths) for (const p of this.combat.players.values()) if (!p.owner && p.state.hp < p.state.maxHp * 0.5) p.state.hp = Math.round(p.state.maxHp * 0.7);
    updateFight.call(this, dt);
  };
  room.startMatch = function () {
    const { combat } = this;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [meId, me] = [...this.state.players.entries()].find(([, p]: any) => !p.isBot) as [string, any];
    const reset = combat.resetForRound.bind(combat);
    combat.resetForRound = (id: string, ...more: unknown[]) => id !== meId && reset(id, ...more);
    const add = combat.add.bind(combat);
    combat.add = (runtime: { id: string }) => runtime.id !== meId && add(runtime);
    const emit = combat.emit.bind(combat);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    combat.emit = (event: any) => {
      const name = (id: string) => this.state.players.get(id)?.classId + (this.state.players.get(id)?.team ?? "");
      console.log("EVENT", Date.now(), event.kind, event.abilityId || "-", name(event.sourceId), name(event.targetId), event.amount ?? "");
      emit(event);
    };
    startMatch.call(this);
    Object.assign(me, { hp: 0, x: 0, z: 0 });
  };
  process.chdir(path.join(ROOT, "packages/server"));
  await import("../packages/server/src/index");
}

async function film() {
  const out = options.out ?? path.join(homedir(), "devProject/tripo-out/accueil-combat/fight.mp4");
  const profile = mkdtempSync(path.join(tmpdir(), "film-"));
  const downloads = path.join(profile, "downloads");
  mkdirSync(downloads);
  mkdirSync(path.dirname(out), { recursive: true });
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
      ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1920,1080", "--mute-audio", "--no-first-run", "about:blank"],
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
    // Chrome gone: every answer awaited comes back empty, so that the script ends and stops what it started.
    socket.onclose = () => (errors.push("Chrome closed"), calls.forEach((answer) => answer({})));
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(String(data));
      if (message.id) calls.get(message.id)?.(message.result ?? message);
      else if (message.method === "Runtime.exceptionThrown") errors.push(String(message.params.exceptionDetails.exception?.description).slice(0, 300));
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const send = (method: string, params: object = {}) => new Promise<any>((resolve) => socket.readyState !== WebSocket.OPEN ? resolve({}) : (calls.set(++count, resolve), socket.send(JSON.stringify({ id: count, method, params }))));
    const run = async (expression: string) => {
      const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (answer.exceptionDetails) errors.push(JSON.stringify(answer.exceptionDetails).slice(0, 400));
      return answer.result?.value;
    };
    const until = async (expression: string, ms: number, what: string) => {
      for (const end = Date.now() + ms; Date.now() < end; await wait(150)) if (await run(expression)) return console.log(`${what} (${process.uptime().toFixed(0)} s)`);
      throw new Error(`${what}: nothing after ${ms / 1000} s\n${errors.join("\n")}\n${log.slice(-1500)}`);
    };
    const click = (label: string) => `(()=>{const b=[...document.querySelectorAll("button")].find(b=>${label}.test(b.innerText));b?.click();return !!b})()`;
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    await send("Page.navigate", { url: `http://localhost:${WEB_PORT}/?tournage` });
    await until(click("/^(play|jouer)$/i"), 15_000, "home page");
    await until(click("/^(ready|pr[êe]t|start|lancer)/i"), 20_000, "lobby");
    await until("window.players&&[...players.values()].filter(p=>p.model&&p.state.isBot).length>=6&&!!scene.activeCamera", 30_000, "match");
    for (let i = 0; i < 80 && !/EVENT \d+ (damage|cast)/.test(log); i++) await wait(100);
    // The camera, placed after the game has placed its own, and the recording of the canvas alone.
    const start: number = await run(`(async()=>{
      const V=scene.activeCamera.target.constructor,c=scene.activeCamera,focus=new V(0,0,0);
      window.frames=0;let last=performance.now(),placed=false,t0=last;
      const goal=()=>{const all=[...players.values()].filter(p=>p.state.isBot&&p.isAlive&&!p.state.owner);if(!all.length)return focus.clone();
        const star=all.find(p=>p.state.classId+p.state.team===${JSON.stringify(options.follow ?? "")});
        if(star){const at=star.root.position,foes=all.filter(p=>p.state.team!==star.state.team).sort((a,b)=>V.Distance(a.root.position,at)-V.Distance(b.root.position,at));
          return foes[0]&&V.Distance(foes[0].root.position,at)<9?V.Lerp(at,foes[0].root.position,0.4):at.clone()}
        const v=new V(0,0,0);all.forEach(p=>v.addInPlace(p.root.position));v.scaleInPlace(1/all.length);return v};
      scene.onBeforeRenderObservable.add(()=>{const now=performance.now(),dt=(now-last)/1000;last=now;window.frames++;
        for(const p of players.values())if(!p.state.isBot)p.root.setEnabled(false);
        const g=goal();if(!placed){placed=true;focus.copyFrom(g)}else{const e=1-Math.exp(-1.6*dt);focus.addInPlace(g.subtract(focus).scale(e))}
        c.fov=${GAME_CAMERA.fov};c.beta=${GAME_CAMERA.beta};c.alpha=-Math.PI;c.radius=${RADIUS};c.target.copyFrom(focus);c.targetScreenOffset.x=${ASIDE}*2*c.radius*Math.tan(c.fov/2)*16/9;c.getViewMatrix(true)});
      const canvas=scene.getEngine().getRenderingCanvas();
      const type=["video/mp4;codecs=avc1.640034","video/webm;codecs=vp9"].find(t=>MediaRecorder.isTypeSupported(t));
      const r=new MediaRecorder(canvas.captureStream(60),{mimeType:type,videoBitsPerSecond:40e6}),parts=[];
      r.ondataavailable=e=>parts.push(e.data);r.onerror=e=>{window.failed=String(e.error)};
      window.finish=()=>new Promise(done=>{if(r.state!=="recording")return done("");r.onstop=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(parts,{type}));a.download="film";a.click();done(type+" "+canvas.width+"x"+canvas.height+" "+Math.round(frames/((performance.now()-t0)/1000))+" fps")};r.stop()});
      r.start(1000);t0=last=performance.now();placed=false;frames=0;return Date.now()})()`);
    if (!start) throw new Error(errors.join("\n"));
    await wait(seconds * 1000);
    const made = await run("finish()");
    if (!made) throw new Error(`the recording stopped by itself: ${await run("window.failed")}`);
    console.log(made);
    for (let i = 0; i < 200 && !readdirSync(downloads).some((f) => !f.endsWith(".crdownload")); i++) await wait(100);
    const file = readdirSync(downloads).find((f) => !f.endsWith(".crdownload"));
    if (!file) throw new Error(`no film\n${errors.join("\n")}`);
    renameSync(path.join(downloads, file), out);
    const events = [...log.matchAll(/^EVENT (\d+) (\S+) (\S+) (\S+) (\S+) ?(\S*)$/gm)].map(([, t, kind, ability, source, target, amount]) => ({ at: (Number(t) - start) / 1000, kind, ability, source, target, amount: Number(amount) || undefined }));
    writeFileSync(out.replace(/\.\w+$/, ".json"), JSON.stringify({ events }, null, 1));
    console.log(`${events.length} events, page errors: ${errors.length ? errors.join("\n") : "none"}\n${out}`);
    socket.close();
  } finally {
    await stop();
  }
  process.exit(0);
}
