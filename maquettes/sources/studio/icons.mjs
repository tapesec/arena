// Icônes tirées des vrais modèles : le geste de la compétence, cadré serré. node icons.mjs <dossier>
import { execFileSync } from "node:child_process"; import { writeFileSync, mkdirSync } from "node:fs";
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const ev = (js) => { const r = JSON.parse(execFileSync("agent-browser", ["--session", "studio", "--json", "eval", js], { maxBuffer: 1e9 }).toString()); if (!r.success) throw new Error(JSON.stringify(r).slice(0, 600)); return r.data.result; };
const L = [{ key: [[-1, -0.75, -0.5], 3.3, "#ffe9cc"], rim: [[-0.5, -0.3, 1], 2.6, "#ffd49a"], rim2: [[1, -0.25, 0.8], 2, "#7f8fd8"], fill: [0.24, "#8f8fc4", "#241a30"], contrast: 1.2, exposure: 1.08 },
 { key: [[1, -0.75, -0.5], 3.9, "#d9dcff"], rim: [[0.6, -0.3, 1], 4.8, "#b9a6ff"], rim2: [[-1, -0.25, 0.8], 3.2, "#7a6fe0"], fill: [0.4, "#8f8fd0", "#241c44"], contrast: 1.18, exposure: 1.3 }];
// clip, moment, orientation, centre à l'écran x, hauteur y, taille du cadre (m)
const G = { attack: ["Yes", 0, 14, -0.72, 1.5, 1.3], powerStrike: ["Sword_Regular_A", .35, 0, -.85, 1.85, 1.6], charge: ["Sprint_Loop", .3, 0, -.1, 1.5, 2.3], shieldBash: ["Shield_Dash", .4, 42, -.45, 1.2, 1.9], guard: ["Idle_Shield_Loop", 0, -20, 0, 1.3, 1.75] };
const JOBS = { "gardien:0": G, "gardien:1": { ...G, powerStrike: ["Sword_Regular_A", .35, 0, -.85, 1.45, 1.6] }, "pretre:0": { lightStep: ["Idle_Loop", 0, 22, -.05, 1.75, 2.7] }, "pretre:1": { lightStep: ["Idle_Loop", 0, -8, .1, 1.55, 2.4] },
 "lame:0": { parasol: ["Sword_Block", .5, 10, .35, 1.25, 1.9], thrust: ["Sword_Dash", .35, 65, -.3, 1.25, 1.8], soar: ["Sword_UpperCut", .4, -40, .1, 1.75, 1.6] } };
for (const [job, set] of Object.entries(JOBS)) { const [c, t] = job.split(":"); ev(`load("${c}",${t})`);
 for (const [id, [clip, at, turn, x, y, s]] of Object.entries(set)) {
  const u = ev(`shot(${JSON.stringify({ ...L[t], clip, at, turn, line: 0, w: 512, h: 512, target: [-x, y, 0], dist: 9, fov: 2 * Math.atan(s / 18), above: 3, settle: 700 })})`);
  writeFileSync(`${out}/${id}-${t}.png`, Buffer.from(u.split(",")[1], "base64")); } }
