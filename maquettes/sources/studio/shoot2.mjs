// node shoot2.mjs <dossier> <classe:camp,...|all> [interface|jeu]
// Même pose, même cadre et même échelle : seule la lumière change entre "interface" et "jeu" (GAME_LIGHTING du jeu).
import { execFileSync } from "node:child_process"; import { writeFileSync, mkdirSync } from "node:fs";
const [out, list = "all", light = "interface"] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const ev = (js) => { const r = JSON.parse(execFileSync("agent-browser", ["--session", "studio", "--json", "eval", js], { maxBuffer: 1e9 }).toString()); if (!r.success) throw new Error(JSON.stringify(r).slice(0, 600)); return r.data.result; };
const LIGHT = [
 { key: [[-1, -0.75, -0.42], 3.1, "#ffe9cc"], rim: [[-0.5, -0.3, 1], 2.4, "#ffd49a"], rim2: [[1, -0.25, 0.8], 1.7, "#7f8fd8"], fill: [0.2, "#8f8fc4", "#241a30"], contrast: 1.2, exposure: 1.0 },
 { key: [[1, -0.75, -0.42], 3.6, "#d9dcff"], rim: [[0.6, -0.3, 1], 4.6, "#b9a6ff"], rim2: [[-1, -0.25, 0.8], 3.0, "#7a6fe0"], fill: [0.34, "#8f8fd0", "#241c44"], contrast: 1.18, exposure: 1.2 }];
const GAME = { key: [[-0.5, -1, -0.3], 1.5, "#ffedcc"], rim: [[0, -1, 0], 0, "#ffffff"], rim2: [[0, -1, 0], 0, "#ffffff"], fill: [0.95, "#cce0ff", "#596b47"], contrast: 1, exposure: 1 };
const POSE = { "gardien:0": { clip: "Yes", turn: 14 }, "gardien:1": { clip: "Yes", turn: 14 }, "pretre:0": { clip: "Idle_Loop", turn: 22 }, "pretre:1": { clip: "Idle_Loop", turn: -8 }, "arcaniste:0": { clip: "Idle_Loop", turn: 8 }, "arcaniste:1": { clip: "Idle_Loop", turn: 8 }, "lame:0": { clip: "Sword_Idle", turn: -22 }, "lame:1": { clip: "Sword_Idle", turn: -12 } };
const FRAME = { w: 1440, h: 1500, target: [0, 1.62, 0], dist: 11, fov: 0.4, above: 3, settle: 1500 };
for (const job of list === "all" ? Object.keys(POSE) : list.split(",")) {
  const [c, t] = job.split(":"); ev(`load("${c}",${t})`);
  for (const l of light === "deux" ? ["interface", "jeu"] : [light]) {
    const url = ev(`shot(${JSON.stringify({ ...(l === "jeu" ? GAME : LIGHT[t]), ...(l === "jeu" ? {} : { line: 0 }), ...FRAME, ...POSE[job] })})`);
    writeFileSync(`${out}/${c}-${t}-${l}.png`, Buffer.from(url.split(",")[1], "base64")); console.log(job, l);
  }
}
