// Envoie les assets de production (modèles, images, sons, musique) dans le bucket servi par Cloudflare, puis écrit
// packages/client/src/assets-manifest.json (à commiter) : le jeu publié les y charge (voir src/assets.ts).
//
// Seuls les fichiers que le jeu utilise partent : les modèles et musiques d'après les données du jeu
// (src/productionAssets.ts), les groupes de sons nommés dans le code du jeu (pages de développement exclues), les sons
// des compétences réglées (public/sounds/tuned). Le reste de public/ et le catalogue complet restent sur le poste.
//
// Chaque fichier est envoyé sous un nom à empreinte (« lame.3f9a1c0b2d4e5f60.glb ») : un fichier modifié change de
// nom, le CDN et les navigateurs le gardent donc en cache pour toujours. Rien n'est supprimé du bucket : une ancienne
// version du jeu encore ouverte trouve toujours ses fichiers.
//
// Usage : npm run deploy-assets [-- --dry-run | --local <dossier>]
//   --dry-run : liste ce qui serait envoyé, sans rien envoyer ni écrire.
//   --local <dossier> : copie les fichiers publiés dans ce dossier au lieu du bucket, et écrit le manifeste (essai du
//   jeu publié avec un serveur local ; remettre ensuite le manifeste avec git restore).
//   AWS_PROFILE (défaut lionnel-perso ; sans AWS_PROFILE, AWS_ACCESS_KEY_ID et AWS_SECRET_ACCESS_KEY sont pris dans
//   l'environnement s'ils y sont, comme l'utilisateur des orbs Amp, voir infra/main/assets.tf), ASSETS_BUCKET (défaut
//   assets.winorwipe.com). Outil requis : la CLI AWS.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants as zlib } from "node:zlib";
import { type Document, Logger, NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, quantize } from "@gltf-transform/functions";
import { productionPictures } from "../packages/client/src/pictures";
import { productionAmbience, productionModels, productionMusic, productionVoices } from "../packages/client/src/productionAssets";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLIENT = path.join(ROOT, "packages/client");
const PUBLIC = path.join(CLIENT, "public");
const SRC = path.join(CLIENT, "src");
const MANIFEST = path.join(SRC, "assets-manifest.json");

const DRY_RUN = process.argv.includes("--dry-run");
const LOCAL_FLAG = process.argv.indexOf("--local");
const LOCAL_DIR = LOCAL_FLAG >= 0 ? process.argv[LOCAL_FLAG + 1] : undefined;
if (LOCAL_FLAG >= 0 && !LOCAL_DIR) throw new Error("--local demande un dossier");
// Un profil de la CLI, ou des clés d'accès dans l'environnement (la CLI les lit alors d'elle-même).
const KEYS = !process.env.AWS_PROFILE && !!process.env.AWS_ACCESS_KEY_ID;
const PROFILE = KEYS ? null : (process.env.AWS_PROFILE ?? "lionnel-perso");
const BUCKET = process.env.ASSETS_BUCKET ?? "assets.winorwipe.com";

// Type de chaque extension (la CLI AWS ne connaît pas toutes) ; un fichier d'un autre type arrête le script.
const CONTENT_TYPES: Record<string, string> = {
  ".glb": "model/gltf-binary",
  ".fbx": "application/octet-stream",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
  ".bin": "application/octet-stream",
};
const CACHE_CONTROL = "public, max-age=31536000, immutable";
// Types sent Brotli-compressed (stored compressed in the bucket, with Content-Encoding: br): Cloudflare does not
// compress models or binary files by itself, and they shrink by 60 to 85 %. Images and audio are already compressed.
// Every browser the game targets (iOS 15+, Chrome 90+…) reads Brotli (over HTTPS, which the CDN always is).
const BROTLI_TYPES = new Set([".glb", ".fbx", ".bin", ".json"]);

// Models are published with quantized vertex attributes (KHR_mesh_quantization, read natively by Babylon): normals
// and tangents on 10 bits, UVs on 12, vertex colors on 8, instead of 32-bit floats. Only models without a skeleton (the
// decor: most of the weight), and positions stay as they are: quantizing positions moves each mesh into its own integer space, undone by an offset and a scale
// written on its node (sometimes on a new node around it), and the game sets or drops those transforms itself (decor
// pieces are re-centred on their anchor, see MapStage; characters are found by node name). Nodes, names, skins and
// bounds are therefore untouched; a model that would change in structure is published as it is.
// With Brotli on top, a decor library goes from 6.7 MB to about 1.6 MB (measured 2026-12-13). The files of public/
// stay untouched: development serves the originals.
const QUANTIZED = /^(NORMAL|TANGENT|TEXCOORD_\d+|COLOR_\d+)$/;
const gltf = new NodeIO().registerExtensions(ALL_EXTENSIONS);
function structure(document: Document): string {
  const root = document.getRoot();
  return [root.listNodes().map((node) => node.getName()).join("|"), root.listMeshes().length, root.listSkins().length, root.listMaterials().length, root.listAnimations().length].join(" ");
}
async function quantizeModel(asset: Asset): Promise<Buffer> {
  const document = await gltf.readBinary(asset.data);
  document.setLogger(new Logger(Logger.Verbosity.ERROR));
  // Skinned models (characters) are left alone: quantize also reorders the bone influences of each vertex.
  if (document.getRoot().listSkins().length > 0) return asset.data;
  const before = structure(document);
  // Only the replaced accessors are pruned: quantize's own cleanup would also drop skins and materials that no node
  // references, which the game may still look up by name.
  await document.transform(quantize({ pattern: QUANTIZED, cleanup: false }), prune({ propertyTypes: [PropertyType.ACCESSOR] }));
  const out = Buffer.from(await gltf.writeBinary(document));
  // A model that does not shrink (animation libraries without geometry) is published as it is.
  return structure(document) === before && out.length < asset.data.length ? out : asset.data;
}

function brotli(data: Buffer): Buffer {
  return brotliCompressSync(data, { params: { [zlib.BROTLI_PARAM_QUALITY]: 9, [zlib.BROTLI_PARAM_SIZE_HINT]: data.length } });
}

// Asset à publier : son chemin dans public/ et son contenu.
interface Asset {
  path: string;
  data: Buffer;
}

// Fichiers du client chargés par le jeu : ceux qu'on atteint par les imports depuis src/main.tsx (les pages de
// développement ont leurs propres points d'entrée).
function gameSources(): Map<string, string> {
  const sources = new Map<string, string>();
  const pending = [path.join(SRC, "main.tsx")];
  while (pending.length) {
    const file = pending.pop()!;
    if (sources.has(file)) continue;
    const text = readFileSync(file, "utf8");
    sources.set(file, text);
    if (file.endsWith(".json")) continue;
    for (const match of text.matchAll(/(?:from\s+|import\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
      const resolved = resolveImport(path.resolve(path.dirname(file), match[1]));
      if (resolved) pending.push(resolved);
    }
  }
  return sources;
}

// Seuls le code et les JSON comptent (pas les feuilles de style ni les images, ni leur suffixe « ?raw »).
function resolveImport(specifier: string): string | null {
  const base = specifier.replace(/\?.*$/, "");
  const ext = path.extname(base);
  if (ext && ![".ts", ".tsx", ".json"].includes(ext)) return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`Import introuvable : ${path.relative(ROOT, base)}`);
}

// Groupes de sons enregistrés (src/audio/samples.json) nommés dans le code du jeu (« "hit" ») ou dans une piste de
// compétence (« jeu:hit »). Les noms de sons sont typés (SoundName) : ils figurent toujours en toutes lettres.
function usedSoundGroups(variantCounts: Record<string, number>): { used: string[]; unused: string[] } {
  const texts = [...gameSources()].filter(([file]) => path.basename(file) !== "samples.json").map(([, text]) => text);
  const used: string[] = [];
  const unused: string[] = [];
  for (const id of Object.keys(variantCounts)) {
    const quoted = new RegExp(`["'\`](?:jeu:)?${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'\`]`);
    (texts.some((text) => quoted.test(text)) ? used : unused).push(id);
  }
  return { used, unused };
}

function readPublic(file: string): Asset {
  const full = path.join(PUBLIC, file);
  if (!existsSync(full)) throw new Error(`Asset introuvable : public/${file}`);
  return { path: file, data: readFileSync(full) };
}

function collect(): { assets: Asset[]; unusedSounds: string[]; unusedModels: string[] } {
  const assets: Asset[] = [];
  const models = productionModels();
  for (const file of models) assets.push(readPublic(file));
  for (const file of productionPictures()) assets.push(readPublic(file));

  for (const id of productionMusic()) assets.push(readPublic(`music/${id}.m4a`));
  assets.push(readPublic("music/index.json"));
  // Sons d'ambiance de la carte (foule, braseros).
  for (const file of productionAmbience()) assets.push(readPublic(file));
  // Lines of the announcers.
  for (const file of productionVoices()) assets.push(readPublic(file));

  // Variantes des groupes de sons utilisés, et leur index réduit à ces groupes (le jeu télécharge tout ce qu'il liste).
  const variantCounts = JSON.parse(readFileSync(path.join(PUBLIC, "sounds/index.json"), "utf8")) as Record<string, number>;
  const { used, unused } = usedSoundGroups(variantCounts);
  const index: Record<string, number> = {};
  for (const id of used) {
    index[id] = variantCounts[id];
    for (let i = 0; i < variantCounts[id]; i++) assets.push(readPublic(`sounds/${id}_${i}.m4a`));
  }
  assets.push({ path: "sounds/index.json", data: Buffer.from(`${JSON.stringify(index, null, 2)}\n`) });

  for (const file of readdirSync(path.join(PUBLIC, "sounds/tuned")).sort()) {
    if (!file.startsWith(".")) assets.push(readPublic(`sounds/tuned/${file}`));
  }

  const allModels = listFiles(path.join(PUBLIC, "models")).map((file) => `models/${file}`);
  const unusedModels = allModels.filter((file) => !models.includes(file));
  return { assets, unusedSounds: unused, unusedModels };
}

function listFiles(dir: string, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.name.startsWith(".")
      ? []
      : entry.isDirectory()
        ? listFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`)
        : [`${prefix}${entry.name}`],
  );
}

// « sounds/hit_3.m4a » -> « sounds/hit_3.<empreinte>.m4a ».
// The stored encoding is part of the name: a file that is now stored Brotli-compressed gets a new name even when its
// content did not change, so that neither the CDN nor a browser keeps serving the uncompressed copy cached under the
// old name (immutable for a year).
function publishedName(asset: Asset): string {
  const hash = createHash("sha256").update(asset.data).update(BROTLI_TYPES.has(path.extname(asset.path)) ? "br" : "").digest("hex").slice(0, 16);
  const ext = path.extname(asset.path);
  return `${asset.path.slice(0, -ext.length)}.${hash}${ext}`;
}

function megabytes(bytes: number): string {
  return `${(bytes / 1e6).toFixed(1)} Mo`;
}

async function main() {
  const { assets, unusedSounds, unusedModels } = collect();
  const sourceBytes = assets.reduce((sum, asset) => sum + asset.data.length, 0);
  for (const asset of assets) if (asset.path.endsWith(".glb")) asset.data = await quantizeModel(asset);
  const manifest: Record<string, string> = {};
  for (const asset of assets) {
    const ext = path.extname(asset.path);
    if (!CONTENT_TYPES[ext]) throw new Error(`Type de fichier non prévu (${ext}) : ${asset.path}`);
    manifest[asset.path] = publishedName(asset);
  }

  // What travels: the Brotli size for the compressed types, the file itself for the others.
  const sent = new Map<Asset, Buffer>();
  for (const asset of assets) sent.set(asset, BROTLI_TYPES.has(path.extname(asset.path)) ? brotli(asset.data) : asset.data);
  const byFolder = new Map<string, { count: number; bytes: number }>();
  for (const asset of assets) {
    const folder = asset.path.split("/")[0];
    const total = byFolder.get(folder) ?? { count: 0, bytes: 0 };
    total.count++;
    total.bytes += sent.get(asset)!.length;
    byFolder.set(folder, total);
  }
  for (const [folder, { count, bytes }] of byFolder) console.log(`${folder.padEnd(8)} ${String(count).padStart(4)} fichiers  ${megabytes(bytes)}`);
  const total = [...sent.values()].reduce((sum, data) => sum + data.length, 0);
  console.log(`total    ${String(assets.length).padStart(4)} fichiers  ${megabytes(total)} (${megabytes(sourceBytes)} avant quantification et Brotli)`);
  console.log(`Groupes de sons non utilisés par le jeu (${unusedSounds.length}) : ${unusedSounds.join(", ") || "aucun"}`);
  console.log(`Modèles non utilisés par le jeu (${unusedModels.length}) : ${unusedModels.join(", ") || "aucun"}`);

  if (DRY_RUN) {
    console.log("\n--dry-run : rien n'a été envoyé ni écrit.");
    return;
  }

  // Copie locale sous les noms publiés, puis envoi type par type (seuls les fichiers absents du bucket partent). The
  // Brotli types are staged compressed for the bucket; --local keeps them readable and adds a ".br" file next to each
  // (served with Content-Encoding by scripts/perf-assets-server.mjs).
  const staging = LOCAL_DIR ? path.resolve(LOCAL_DIR) : mkdtempSync(path.join(tmpdir(), "arena-assets-"));
  try {
    for (const asset of assets) {
      const target = path.join(staging, manifest[asset.path]);
      const compressed = BROTLI_TYPES.has(path.extname(asset.path));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, compressed && !LOCAL_DIR ? sent.get(asset)! : asset.data);
      if (compressed && LOCAL_DIR) writeFileSync(`${target}.br`, sent.get(asset)!);
    }
    for (const [ext, type] of Object.entries(LOCAL_DIR ? {} : CONTENT_TYPES)) {
      if (!assets.some((asset) => asset.path.endsWith(ext))) continue;
      execFileSync(
        "aws",
        ["s3", "sync", staging, `s3://${BUCKET}/`, ...(PROFILE ? ["--profile", PROFILE] : []), "--size-only", "--exclude", "*", "--include", `*${ext}`,
          "--content-type", type, ...(BROTLI_TYPES.has(ext) ? ["--content-encoding", "br"] : []), "--cache-control", CACHE_CONTROL, "--only-show-errors"],
        { stdio: "inherit" },
      );
    }
  } finally {
    if (!LOCAL_DIR) rmSync(staging, { recursive: true, force: true });
  }

  // Écrit après l'envoi : le manifeste ne désigne jamais un fichier absent du bucket.
  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(MANIFEST, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`\n${LOCAL_DIR ? `Copié dans ${staging}` : `Envoyé dans s3://${BUCKET}/`} ; manifeste écrit : ${path.relative(ROOT, MANIFEST)} (à commiter).`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
