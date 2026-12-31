// Checks characters of the game before they are delivered: poses each one in every clip its class plays, measures how
// deep its weapons and its forearms go into its body, and draws two contact sheets (all round and hands; every pose at
// its worst moment). It works on the characters as the game loads them: run npm run build-appearances first.
// Usage: node scripts/check-character.mjs <class> <1|2: camp> [more pairs...] | all  [look=3] [fix=6] [out=<folder>] [url=http://localhost:5173] [film=1]
//   film: instead of the measures, a film of its run, its shots and its stops (film.mp4 and film.jpg; needs ffmpeg).
//   look, fix: depths (cm) from which a pose is to be looked at, and to be corrected.
// Needs the client's dev server (npm run dev:client) and Chrome (CHROME: its path, if it is elsewhere).
// Writes <out>/<class>-<camp>/{tour,poses,membres}.jpg and rapport.md; out: ~/devProject/tripo-out/controles unless told.
// Exits with 1 when a pose often on screen is to be corrected.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

// (The last ones exist in one camp only.)
const ONE_CAMP = { batisseur: "1", necromancien: "2", golem: "2", retiaire: "2", mirmillon: "2" };
const CLASSES = ["gardien", "pretre", "arcaniste", "lame", "barde", "tireur", ...Object.keys(ONE_CAMP)];
const set = { look: "3", fix: "6", out: path.join(homedir(), "devProject/tripo-out/controles"), url: "http://localhost:5173", film: "" };
const names = [];
for (const arg of process.argv.slice(2)) {
  const at = arg.indexOf("=");
  if (at < 0) names.push(arg);
  else if (arg.slice(0, at) in set && arg.length > at + 1) set[arg.slice(0, at)] = arg.slice(at + 1);
  else throw new Error(`Unknown option: ${arg}`);
}
const jobs = names[0] === "all" ? CLASSES.flatMap((id) => (ONE_CAMP[id] ? [[id, ONE_CAMP[id]]] : [[id, "1"], [id, "2"]])) : names.flatMap((id, i) => (i % 2 ? [] : [[id, names[i + 1]]]));
const [look, fix] = [Number(set.look), Number(set.fix)];
if (!jobs.length || !jobs.every(([id, camp]) => CLASSES.includes(id) && /^[12]$/.test(camp ?? "")) || !(look >= 0 && fix >= look))
  throw new Error("Usage: node scripts/check-character.mjs <class> <1|2> [more pairs...] | all [look=3] [fix=6] [out=<folder>] [url=<dev server>]");

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!existsSync(CHROME)) throw new Error(`Chrome not found: ${CHROME} (set CHROME)`);
if (!(await fetch(set.url).then((r) => r.ok, () => false))) throw new Error(`No dev server at ${set.url}: npm run dev:client`);

const profile = mkdtempSync(path.join(tmpdir(), "check-character-"));
// No pipe to Chrome: a helper it leaves behind would keep it open, and this script waiting.
const quiet = ["--mute-audio", "--no-first-run", "--disable-breakpad", "--disable-crash-reporter", "--disable-component-update", "--disable-background-networking"];
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=700,600", ...quiet, "about:blank"], { stdio: "ignore" });
const gone = new Promise((resolve) => chrome.once("exit", resolve));
const close = async () => {
  chrome.kill();
  await gone;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
};
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void close().finally(() => process.exit(130)));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let bad = 0;
try {
  // Chrome writes its port in its profile.
  const portFile = path.join(profile, "DevToolsActivePort");
  let port = "";
  for (const until = Date.now() + 20_000; !port; await wait(100)) {
    if (Date.now() > until || chrome.exitCode !== null) throw new Error("Chrome did not start");
    if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0];
  }
  const tab = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json());
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("Chrome refused the connection"));
  });
  let id = 0;
  const waiting = new Map();
  // Chrome gone: what waits for it fails, instead of waiting for ever.
  let closed = false;
  socket.onclose = () => {
    closed = true;
    for (const answer of waiting.values()) answer({ exceptionDetails: { text: "Chrome stopped" } });
  };
  const errors = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) waiting.get(message.id)?.(message.result ?? { exceptionDetails: { text: message.error?.message } });
    else if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      if (closed) return resolve({ exceptionDetails: { text: "Chrome stopped" } });
      waiting.set(++id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const run = async (expression) => {
    const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    return answer.result.value;
  };
  await send("Runtime.enable");
  await send("Page.enable");
  for (const [classId, camp] of jobs) {
    const started = Date.now();
    // A fresh page for each: nothing left from the one before.
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: `${set.url}/character-check.html` });
    for (const until = Date.now() + 40_000; !(await run("location.pathname.endsWith('character-check.html') && !!window.checkCharacter").catch(() => false)); ) {
      if (Date.now() > until) throw new Error(["The page did not start.", ...errors].join("\n"));
      await wait(100);
    }
    if (set.film) {
      const { frames, marks, rate } = await run(`filmCharacter(${JSON.stringify(classId)}, ${Number(camp) - 1})`);
      if (errors.length) throw new Error(errors.join("\n"));
      const folder = path.join(set.out, `${classId}-${camp}`);
      mkdirSync(folder, { recursive: true });
      const shots = mkdtempSync(path.join(tmpdir(), "film-character-"));
      frames.forEach((url, i) => writeFileSync(path.join(shots, `${String(i).padStart(4, "0")}.jpg`), Buffer.from(url.split(",")[1], "base64")));
      const input = ["-y", "-loglevel", "error", "-framerate", String(rate), "-i", path.join(shots, "%04d.jpg")];
      execFileSync("ffmpeg", [...input, "-pix_fmt", "yuv420p", "-crf", "20", path.join(folder, "film.mp4")]);
      execFileSync("ffmpeg", [...input, "-vf", `select='not(mod(n,5))',scale=450:-1,tile=6x${Math.ceil(frames.length / 30)}`, "-frames:v", "1", "-update", "1", path.join(folder, "film.jpg")]);
      rmSync(shots, { recursive: true });
      console.log(`${classId} ${camp} : ${frames.length} images, un geste aux images ${marks.join(", ")} -> ${path.join(folder, "film.mp4")}`);
      continue;
    }
    const { model, turnaround, poses, limbs, reports, missing, ungauged } = await run(`checkCharacter(${JSON.stringify(classId)}, ${Number(camp) - 1}, ${JSON.stringify({ look, fix })})`);
    const folder = path.join(set.out, `${classId}-${camp}`);
    mkdirSync(folder, { recursive: true });
    const jpeg = (name, url) => writeFileSync(path.join(folder, name), Buffer.from(url.split(",")[1], "base64"));
    jpeg("tour.jpg", turnaround);
    jpeg("poses.jpg", poses);
    rmSync(path.join(folder, "membres.jpg"), { force: true });
    if (limbs) jpeg("membres.jpg", limbs);

    const rows = reports.flatMap(({ clip, uses, rare, findings }) => findings.filter((f) => f.depth >= look).map((f) => ({ clip, rare, uses: uses.join(", "), ...f }))).sort((a, b) => b.depth - a.depth);
    const wrong = rows.filter((r) => r.depth >= fix && !r.rare);
    const small = rows.filter((r) => r.depth < fix && !r.rare);
    const rare = rows.filter((r) => r.rare);
    bad += wrong.length;
    // One line for each fault, its worst animation first.
    const table = (list) => {
      if (!list.length) return "Rien.";
      const faults = Map.groupBy(list, (r) => `${r.what} dans ${r.where}`);
      return [...faults].map(([fault, poses]) => `- **${poses[0].depth.toFixed(1)} cm : ${fault}**\n${poses.map((r) => `  - ${r.depth.toFixed(1)} cm, \`${r.clip}\` (${r.uses})`).join("\n")}`).join("\n");
    };
    const strained = reports.flatMap(({ clip, uses, rare, strains }) => strains.map((what) => `- ${what}, \`${clip}\` (${uses.join(", ")})${rare ? ", pose rare" : ""}`));
    writeFileSync(
      path.join(folder, "rapport.md"),
      `# Contrôle : ${classId}, camp ${camp} (${model})\n\n${reports.length} animations mesurées. Images : \`tour.jpg\` (sous toutes ses faces, mains), \`poses.jpg\` (le pire moment de chacune).\n\n## À corriger (${fix} cm et plus)\n\n${table(wrong)}\n\n## À regarder (${look} à ${fix} cm)\n\n${table(small)}\n\n## Dans des poses rares (marche ralentie, roulade, coup reçu, étourdi, mort)\n\n${table(rare)}\n\n## Membres tordus et prise de l'arme, à regarder (\`membres.jpg\`)\n\n${strained.length ? strained.join("\n") : "Rien."}${ungauged.length ? `\n\nPrise non mesurée (doigts sans os) : ${ungauged.join(", ")}.` : ""}\n\nLes mains, le visage, les vêtements étirés et l'allure se jugent sur les images.\n`,
    );
    console.log(`${classId} ${camp} (${model}) : ${wrong.length} à corriger, ${small.length} à regarder, ${rare.length} dans des poses rares, ${strained.length} membres ou prises à regarder, ${reports.length} animations, ${Math.round((Date.now() - started) / 1000)} s -> ${folder}`);
    if (missing.length) console.log(`  Animations absentes, non mesurées : ${missing.join(", ")}`);
    for (const r of [...wrong, ...small].slice(0, 6)) console.log(`  ${r.depth.toFixed(1).padStart(5)} cm  ${r.what} dans ${r.where} · ${r.clip} (${r.uses})`);
  }
  socket.close();
} finally {
  await close();
}
process.exitCode = bad ? 1 : 0;
