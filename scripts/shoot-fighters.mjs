// Pictures of the characters of the 3v3 (lobby while they load, loading screen, portraits), taken in the scene of the
// lobby itself (packages/client/src/hud/lobby/heroes.ts), at rest. To run again when a character changes; then check the
// faces in fighters.json, run scripts/pack-interface.mjs, and publish.
//
//   node scripts/shoot-fighters.mjs [url=http://localhost:5173] [out=~/devProject/tripo-out/interface-3v3] [only=tireur,lame]
// Needs the client's dev server (npm run dev:client) and Chrome (CHROME: its path, if it is elsewhere).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

const set = { url: "http://localhost:5173", out: path.join(homedir(), "devProject/tripo-out/interface-3v3"), only: "" };
for (const arg of process.argv.slice(2)) {
  const [key, ...value] = arg.split("=");
  if (!(key in set) || !value.length) throw new Error(`Unknown option: ${arg}`);
  set[key] = value.join("=");
}
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FIGHTERS = JSON.parse(readFileSync(new URL("../packages/client/src/hud/lobby/fighters.json", import.meta.url), "utf8"));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const profile = mkdtempSync(path.join(tmpdir(), "shoot-fighters-"));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--mute-audio", "--no-first-run", "about:blank"], { stdio: "ignore" });
const gone = new Promise((resolve) => chrome.once("exit", resolve));
try {
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; !existsSync(portFile); i++) {
    if (i > 100) throw new Error("Chrome did not start");
    await wait(100);
  }
  await wait(200);
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(set.url)}`, { method: "PUT" })).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve) => (socket.onopen = resolve));
  let id = 0;
  const calls = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    calls.get(message.id)?.(message.result);
  };
  const run = async (expression) => {
    const { result, exceptionDetails } = await new Promise((resolve) => {
      calls.set(++id, resolve);
      socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  await wait(2500);
  for (const [classId, { feet, scale }] of Object.entries(FIGHTERS)) {
    if (set.only && !set.only.split(",").includes(classId)) continue;
    for (const camp of [0, 1]) {
      // (A class of one camp only.)
      if (feet[camp] === null) continue;
      const picture = await run(`(async () => {
        const { Heroes } = await import("/src/hud/lobby/heroes.ts");
        const canvas = document.createElement("canvas");
        let heroes;
        await new Promise((resolve, reject) => {
          setTimeout(() => reject(new Error("not loaded in 25 s")), 25000);
          heroes = new Heroes(canvas, ${camp}, 1100, 1120, (ready) => ready.length && resolve());
          // Drawn larger, then reduced: smooth edges.
          heroes.inner.engine.setSize(2200, 2240);
          heroes.show([{ id: "self", classId: "${classId}", x: 550, y: ${feet[camp]}, height: ${1050 / scale}, behind: false }]);
        });
        await new Promise((resolve) => setTimeout(resolve, 1200));
        heroes.inner.scene.render();
        const url = canvas.toDataURL("image/png");
        heroes.dispose();
        return url;
      })()`);
      const file = path.join(set.out, `${classId[0]}${camp}.webp`);
      await sharp(Buffer.from(picture.split(",")[1], "base64")).resize(1100, 1120).webp({ quality: 86 }).toFile(file);
      console.log(file);
    }
  }
} finally {
  chrome.kill();
  await gone;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
