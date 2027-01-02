// Measures the smoothness of a real 3v3 fight as a phone would play it: bots only around an idle player, the built
// client (not the dev server), a phone's screen and touch controls, a slowed processor. Says which pictures were late, and
// what held them: shaders compiled, textures sent, code.
//
//   npx tsx scripts/perf-fight.mts [dawn=pretre,lame,tireur] [dusk=pretre,arcaniste,necromancien] [seconds=45] [slow=4]
//     [built=<folder>]   the client already built (by default, builds it in a temporary folder, kept: its path is printed)
//     [out=<file.json>]  every picture measured
//     [late=50]          a picture is late past this time (ms)
//
// The player is the first of its camp. Nobody dies for good, so the fight never stops. The graphics card is the
// computer's: the time a phone's own takes to draw is not in there. Close the heavy programs; one measure at a time.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const options = Object.fromEntries(process.argv.slice(2).map((option) => [option.slice(0, option.indexOf("=")), option.slice(option.indexOf("=") + 1)]));
const SERVER_PORT = 2588;
const WEB_PORT = 5188;
const seconds = Number(options.seconds ?? 45);
const LATE = Number(options.late ?? 50);
const CAMPS = [(options.dawn ?? "pretre,lame,tireur").split(","), (options.dusk ?? "pretre,arcaniste,necromancien").split(",")];

async function serve() {
  const { SKIRMISH, getAbility } = await import("../packages/shared/src/index");
  const { SkirmishRoom } = await import("../packages/server/src/SkirmishRoom");
  const { SKIRMISH_BOT_LEVELS } = await import("../packages/server/src/bots/skirmishBots");
  // (The opening keeps its length: what is made ready meanwhile does not count.)
  Object.assign(SKIRMISH, { rounds: 99 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const room = SkirmishRoom.prototype as any;
  const { startMatch, assignBotClasses, updateFight, startLoading } = room;
  room.botLevel = () => SKIRMISH_BOT_LEVELS.normal;
  room.updateShrink = () => {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fighters = (self: any, team: number) => ([...self.state.players.values()] as any[]).filter((p) => p.team === team).sort((a, b) => Number(a.isBot) - Number(b.isBot));
  const deal = (self: unknown, humans: boolean) => {
    for (const team of [0, 1])
      fighters(self, team).forEach((p, i) => {
        if (p.isBot !== !humans) return;
        p.classId = CAMPS[team][i];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        if (p.isBot) (self as any).giveBotBar(p);
      });
  };
  room.startLoading = function () {
    deal(this, true);
    return startLoading.call(this);
  };
  room.assignBotClasses = function () {
    assignBotClasses.call(this);
    if (this.phase === "classSelect") deal(this, false);
  };
  room.startMatch = function () {
    const emit = this.combat.emit.bind(this.combat);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.combat.emit = (event: any) => {
      if (event.abilityId && event.kind === "cast") console.log("EVENT", Date.now(), event.kind, event.abilityId);
      emit(event);
    };
    startMatch.call(this);
  };
  let clock = 0;
  let next = 1;
  let turn = 0;
  room.updateFight = function (dt: number) {
    const { combat } = this;
    if (!clock) console.log("FIGHT", Date.now());
    clock += dt;
    for (const p of combat.players.values()) if (!p.owner && p.state.hp < p.state.maxHp * 0.4) p.state.hp = Math.round(p.state.maxHp * 0.8);
    if (clock > next) {
      // The player uses its bar in turn on the nearest foe, or on itself.
      next = clock + 1.6;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const all = [...combat.players.values()] as any[];
      const me = all.find((p) => !p.state.isBot && !p.owner);
      const near = me && all.filter((p) => p.state.team !== me.state.team && !p.owner).sort((a, b) => Math.hypot(a.state.x - me.state.x, a.state.z - me.state.z) - Math.hypot(b.state.x - me.state.x, b.state.z - me.state.z))[0];
      const ability = me && getAbility(me.classDef.abilities[turn++ % me.classDef.abilities.length]);
      if (ability && near) {
        me.targetId = /self|ally/i.test(ability.target) ? me.id : near.id;
        console.log("EVENT", Date.now(), "player", ability.id);
        combat.useAbility(me.id, ability.id, false, { angle: Math.atan2(near.state.x - me.state.x, near.state.z - me.state.z), at: null });
      }
    }
    updateFight.call(this, dt);
  };
  process.chdir(path.join(ROOT, "packages/server"));
  await import("../packages/server/src/index");
}

// In the page, before its own code: the time between two pictures, and in each the calls that wait for the graphics card.
const PROBE = `(()=>{
  const frames=window.__frames=[],shaders=window.__shaders=[];let gl={},draws=0,last=0;
  const P=WebGL2RenderingContext.prototype;
  for(const n of ["compileShader","linkProgram","getProgramParameter","getShaderParameter","getProgramInfoLog","getUniformLocation","texImage2D","texSubImage2D","compressedTexImage2D","generateMipmap","bufferData","readPixels","getError","getBufferSubData","clientWaitSync","finish","checkFramebufferStatus"]){const f=P[n];if(f)P[n]=function(...a){const t=performance.now(),r=f.apply(this,a),e=gl[n]??=[0,0];e[0]++;e[1]+=performance.now()-t;return r}}
  for(const n of ["drawElements","drawArrays","drawElementsInstanced","drawArraysInstanced"]){const f=P[n];P[n]=function(...a){draws++;return f.apply(this,a)}}
  const source=P.shaderSource;P.shaderSource=function(shader,text){if(text.includes("gl_FragColor")||text.includes("glFragColor"))shaders.push({t:performance.timeOrigin+performance.now(),name:/SHADER_NAME\\s+(\\S+)/.exec(text)?.[1]??"?",defines:[...text.slice(0,20000).matchAll(/^#define (\\w+ ?[^\\n]*)$/gm)].map(m=>m[1].trim()),size:text.length});return source.call(this,shader,text)};
  const tick=(t)=>{if(last)frames.push({t:performance.timeOrigin+last,dt:t-last,draws,gl});gl={};draws=0;last=t;requestAnimationFrame(tick)};requestAnimationFrame(tick);
  window.__mark=function perfMark(){const t=performance.now();while(performance.now()-t<40);return performance.timeOrigin+t};
})()`;

interface Frame {
  t: number;
  dt: number;
  draws: number;
  gl: Record<string, [number, number]>;
}

async function measure() {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const bin = path.join(ROOT, "node_modules/.bin");
  const client = path.join(ROOT, "packages/client");
  const built = options.built ?? mkdtempSync(path.join(tmpdir(), "perf-client-"));
  if (!options.built) {
    // (Not minified: the code keeps its names.)
    const build = spawnSync(path.join(bin, "vite"), ["build", "--minify", "false", "--outDir", built, "--emptyOutDir"], { cwd: client, env: { ...process.env, VITE_LOCAL_PREVIEW: "1" }, encoding: "utf8" });
    if (build.status !== 0) throw new Error(build.stderr);
    console.log(`built=${built}`);
  }
  const profile = mkdtempSync(path.join(tmpdir(), "perf-"));
  const started: ChildProcess[] = [];
  let log = "";
  const stop = async () => {
    started.forEach((child) => child.kill());
    await wait(500);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => void stop().then(() => process.exit(1)));
  try {
    const server = spawn(path.join(bin, "tsx"), [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { env: { ...process.env, PERF_SERVER: "1", PORT: String(SERVER_PORT) } });
    for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => (log += data));
    const web = spawn(path.join(bin, "vite"), ["preview", "--outDir", built, "--port", String(WEB_PORT), "--strictPort"], { cwd: client, env: { ...process.env, VITE_LOCAL_PREVIEW: "1", GAME_SERVER_URL: `http://localhost:${SERVER_PORT}` }, stdio: "ignore" });
    const chrome = spawn(
      process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=900,500", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--no-first-run", "about:blank"],
      { stdio: "ignore" },
    );
    started.push(server, web, chrome);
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
      if (message.id) calls.get(message.id)?.(message.result ?? {});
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
    await send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 3, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: PROBE });
    await send("Page.navigate", { url: `http://localhost:${WEB_PORT}/` });
    await until(click("/^(play|jouer)$/i"), 15_000, "home page");
    await until(click("/^(ready|pr[êe]t|start|lancer)/i"), 20_000, "lobby");
    await send("Profiler.enable");
    await send("Profiler.setSamplingInterval", { interval: 1000 });
    for (let i = 0; i < 400 && !/^FIGHT/m.test(log); i++) await wait(150);
    if (!/^FIGHT/m.test(log)) throw new Error(`no fight\n${log.slice(-1500)}`);
    console.log(`fight (${process.uptime().toFixed(0)} s)`);
    await send("Emulation.setCPUThrottlingRate", { rate: Number(options.slow ?? 4) });
    await send("Profiler.start");
    const mark: number = await run("__mark()");
    await wait(seconds * 1000);
    const { profile: cpu } = await send("Profiler.stop");
    const frames: Frame[] = (await run("__frames")).filter((f: Frame) => f.t > mark + 300 && f.t < mark + seconds * 1000 - 300);
    console.log(`rehearsal of the spells: ${await run("performance.getEntriesByName('rehearsal').map((m) => Math.round(m.duration)).join()")} ms`);
    report(frames, cpu, mark, log, errors);
    compiled(await run("__shaders"), mark);
    if (options.out) writeFileSync(options.out, JSON.stringify({ frames, log: log.split("\n").filter((l) => l.startsWith("EVENT")) }));
    socket.close();
  } finally {
    await stop();
  }
  process.exit(0);
}

interface Shader {
  t: number;
  name: string;
  defines: string[];
  size: number;
}

// The shaders compiled once the fight is on, and what sets each apart from the nearest one that was ready.
function compiled(shaders: Shader[], mark: number) {
  const before = shaders.filter((s) => s.t < mark);
  const during = shaders.filter((s) => s.t >= mark);
  console.log(`\nShaders: ${before.length} before the fight, ${during.length} during it`);
  for (const s of during) {
    const same = shaders.filter((o) => o !== s && o.t < s.t && o.name === s.name);
    const gap = same.map((o) => [...s.defines.filter((d) => !o.defines.includes(d)).map((d) => `+${d}`), ...o.defines.filter((d) => !s.defines.includes(d)).map((d) => `-${d}`)]).sort((a, b) => a.length - b.length)[0];
    console.log(`  ${((s.t - mark) / 1000).toFixed(1)} s ${s.name}: ${gap ? gap.slice(0, 14).join(" ") || "same defines" : "first of its name"}`);
  }
}

interface CpuProfile {
  nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] }[];
  samples: number[];
  timeDeltas: number[];
  startTime: number;
}

function report(frames: Frame[], cpu: CpuProfile, mark: number, log: string, errors: string[]) {
  const sorted = frames.map((f) => f.dt).sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.floor(sorted.length * share)].toFixed(0);
  const total = frames.reduce((sum, f) => sum + f.dt, 0);
  const late = frames.filter((f) => f.dt > LATE);
  console.log(`${frames.length} pictures in ${(total / 1000).toFixed(0)} s: ${((frames.length * 1000) / total).toFixed(0)} per second; time between two: median ${at(0.5)}, 95 % ${at(0.95)}, 99 % ${at(0.99)}, longest ${at(0.9999)} ms; over 100 ms: ${frames.filter((f) => f.dt > 105).length}`);
  console.log(`late (> ${LATE} ms): ${late.length}, ${late.reduce((sum, f) => sum + f.dt - LATE, 0).toFixed(0)} ms lost; draw calls: mean ${(frames.reduce((s, f) => s + f.draws, 0) / frames.length).toFixed(0)}, most ${Math.max(...frames.map((f) => f.draws))}`);
  // The profile on the clock of the pages: through the mark, whose function is found in it.
  const nodes = new Map(cpu.nodes.map((n) => [n.id, n]));
  const parents = new Map<number, number>();
  for (const n of cpu.nodes) for (const child of n.children ?? []) parents.set(child, n.id);
  let clock = cpu.startTime;
  const times = cpu.timeDeltas.map((d) => (clock += d));
  const first = cpu.samples.findIndex((id) => nodes.get(id)!.callFrame.functionName === "perfMark");
  const shift = mark - times[first] / 1000;
  const name = (id: number) => nodes.get(id)!.callFrame.functionName || "(anonymous)";
  const within = (from: number, to: number) => {
    const self = new Map<string, number>();
    const all = new Map<string, number>();
    for (let i = 0; i < times.length; i++) {
      const t = times[i] / 1000 + shift;
      if (t < from || t > to) continue;
      const ms = cpu.timeDeltas[i] / 1000;
      self.set(name(cpu.samples[i]), (self.get(name(cpu.samples[i])) ?? 0) + ms);
      const seen = new Set<string>();
      for (let id: number | undefined = cpu.samples[i]; id !== undefined; id = parents.get(id)) if (!seen.has(name(id))) seen.add(name(id)), all.set(name(id), (all.get(name(id)) ?? 0) + ms);
    }
    return { self, all };
  };
  const top = (map: Map<string, number>, n: number, least = 1) => [...map].filter(([k, ms]) => ms >= least && !/^\((root|program|idle)\)$/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, ms]) => `${k} ${ms.toFixed(0)}`).join(", ");
  const events = [...log.matchAll(/^EVENT (\d+) (\S+) (\S+)/gm)].map(([, t, , id]) => ({ t: Number(t), id }));
  const gl = (f: Frame) => Object.entries(f.gl).filter(([, [, ms]]) => ms >= 1).map(([k, [n, ms]]) => `${k} ×${n} ${ms.toFixed(0)}`).join(", ");
  for (const f of [...late].sort((a, b) => b.dt - a.dt).slice(0, 25)) {
    const { self, all } = within(f.t, f.t + f.dt);
    const near = [...new Set(events.filter((e) => e.t > f.t - 1500 && e.t < f.t + f.dt).map((e) => e.id))].join(" ");
    console.log(`\n${((f.t - mark) / 1000).toFixed(1)} s: ${f.dt.toFixed(0)} ms, ${f.draws} draws | GL ${gl(f) || "-"}\n  after ${near || "-"}\n  self ${top(self, 6)}\n  in ${top(all, 22, 4)}`);
  }
  const { self, all } = within(0, Infinity);
  console.log(`\nWhole fight, self: ${top(self, 30)}\nin: ${top(all, 60)}`);
  console.log(`page errors: ${errors.length ? errors.join("\n") : "none"}`);
}

if (process.env.PERF_SERVER) await serve();
else await measure();
