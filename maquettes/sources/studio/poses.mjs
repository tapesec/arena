// planche d'essai : node poses.mjs classe:camp clip,clip turn,turn sortie
import { execFileSync } from "node:child_process"; import { writeFileSync } from "node:fs";
const [job, clips, turns, out] = process.argv.slice(2); const [c, t] = job.split(":");
const ev = (js) => { const r = JSON.parse(execFileSync("agent-browser", ["--session", "studio", "--json", "eval", js], { maxBuffer: 1e9 }).toString()); if (!r.success) throw new Error(JSON.stringify(r).slice(0, 600)); return r.data.result; };
ev(`load("${c}",${t})`); if (clips === "list") { console.log(ev("clips()").join(" ")); process.exit(); }
const K = +t ? 1 : -1; let f = [];
for (const cl of clips.split(",")) for (const tu of turns.split(",")) { const [clip, at] = cl.split("@");
 const u = ev(`shot(${JSON.stringify({ clip, at: +(at ?? 0), turn: +tu, line: 0, w: 420, h: 480, target: [0, 1.4, 0], dist: 9, fov: 0.42, above: 3, settle: 350, key: [[K, -0.8, -0.45], 3.6, "#ffe6c0"], rim: [[K * 0.7, -0.3, 1], 3, "#ffd9a0"], rim2: [[-K, -0.3, 0.9], 1.4, "#9fb0e8"], fill: [0.16, "#8d95ab", "#2a2018"], contrast: 1.15, exposure: 1.1 })})`);
 const p = `/tmp/st/t${f.length}.png`; writeFileSync(p, Buffer.from(u.split(",")[1], "base64")); f.push("-label", `${clip} ${at ?? 0} / ${tu}`, p); }
execFileSync("magick", ["montage", ...f, "-tile", `${turns.split(",").length}x`, "-geometry", "420x480+3+3", "-background", "#0b0b0d", "-fill", "white", "-quality", "85", out]);
