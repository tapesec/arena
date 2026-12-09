// Envoie dans un bucket S3 privé, ou en récupère, les dossiers d'assets que git ne suit pas, pour les retrouver depuis
// n'importe quel poste de développement :
//   - assets-source (assets bruts extraits des archives téléchargées, environ 5 Go) ;
//   - packages/client/public, sans les fichiers que git suit déjà (icônes, cartes, illustrations : ils viennent avec le
//     dépôt, et une copie plus ancienne du bucket ne doit pas les écraser).
// Ce sont des assets sous licence : le bucket est privé (infra/main/dev_assets.tf), ce n'est pas celui des assets de
// production que sert Cloudflare (npm run deploy-assets).
//
// Usage : npm run assets:push [-- options] | npm run assets:pull [-- options]
//   push : du poste vers le bucket ; pull : du bucket vers le poste, aux mêmes emplacements.
//   --dry-run : liste ce qui serait copié, sans rien copier.
//   --delete : supprime aussi, à l'arrivée, les fichiers absents du départ (miroir exact). Sans cette option, rien
//   n'est jamais supprimé, ni dans le bucket ni sur le poste.
//   --only assets-source | public : un seul des deux dossiers.
// Seuls les fichiers nouveaux ou modifiés sont copiés (taille différente, ou plus récents au départ).
//   AWS_PROFILE (défaut lionnel-perso), AWS_REGION (défaut eu-west-3), DEV_ASSETS_BUCKET (défaut
//   arena-dev-assets-<numéro du compte>). Outil requis : la CLI AWS, connectée (aws login --profile lionnel-perso).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Dossier du dépôt, et son préfixe dans le bucket.
const FOLDERS = [
  { name: "assets-source", local: "assets-source", prefix: "assets-source" },
  { name: "public", local: "packages/client/public", prefix: "public" },
] as const;

// Une erreur d'usage ou de connexion se lit en une ligne, sans pile d'appels.
process.on("uncaughtException", (error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

const [direction, ...options] = process.argv.slice(2);
if (direction !== "push" && direction !== "pull") {
  console.error("Usage : sync-dev-assets.ts push|pull [--dry-run] [--delete] [--only assets-source|public]");
  process.exit(1);
}
const known = new Set(["--dry-run", "--delete", "--only"]);
const onlyIndex = options.indexOf("--only");
const only = onlyIndex >= 0 ? options[onlyIndex + 1] : undefined;
for (const [index, option] of options.entries()) {
  const onlyValue = onlyIndex >= 0 && index === onlyIndex + 1;
  if (!known.has(option) && !onlyValue) throw new Error(`Option inconnue : ${option}`);
}
if (onlyIndex >= 0 && !FOLDERS.some((folder) => folder.name === only)) throw new Error("--only demande assets-source ou public");
const DRY_RUN = options.includes("--dry-run");
const DELETE = options.includes("--delete");

const PROFILE = process.env.AWS_PROFILE ?? "lionnel-perso";
const REGION = process.env.AWS_REGION ?? "eu-west-3";
const aws = (args: string[]) => ["--profile", PROFILE, "--region", REGION, ...args];

function bucketName(): string {
  if (process.env.DEV_ASSETS_BUCKET) return process.env.DEV_ASSETS_BUCKET;
  try {
    const account = execFileSync("aws", aws(["sts", "get-caller-identity", "--query", "Account", "--output", "text"]), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    return `arena-dev-assets-${account}`;
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr?.trim() ?? String(error);
    throw new Error(`Compte AWS illisible avec le profil ${PROFILE} (session expirée ? aws login --profile ${PROFILE}) : ${detail}`);
  }
}

// Fichiers du dossier que git suit : laissés de côté dans les deux sens (chemins relatifs au dossier).
function tracked(local: string): string[] {
  const out = execFileSync("git", ["ls-files", "-z", "--", local], { cwd: ROOT, encoding: "utf8" });
  return out.split("\0").filter(Boolean).map((file) => path.relative(local, file));
}

const bucket = bucketName();
console.log(`${direction === "push" ? "Envoi vers" : "Récupération depuis"} s3://${bucket} (profil ${PROFILE}, ${REGION})${DRY_RUN ? ", à blanc" : ""}${DELETE ? ", avec suppressions" : ""}`);
for (const folder of FOLDERS) {
  if (only && folder.name !== only) continue;
  const local = path.join(ROOT, folder.local);
  const remote = `s3://${bucket}/${folder.prefix}/`;
  if (direction === "push" && !existsSync(local)) {
    console.log(`\n${folder.local} : absent du poste, rien à envoyer.`);
    continue;
  }
  if (direction === "pull") mkdirSync(local, { recursive: true });
  // Les caractères spéciaux des motifs de la CLI (* ? [ ]) sont neutralisés dans les noms de fichiers.
  const excludes = [".DS_Store", "*/.DS_Store", ...tracked(folder.local).map((file) => file.replace(/[*?[\]]/g, "?"))].flatMap((pattern) => ["--exclude", pattern]);
  const [from, to] = direction === "push" ? [local, remote] : [remote, local];
  console.log(`\n${from} → ${to}`);
  const args = aws(["s3", "sync", from, to, "--no-progress", ...excludes, ...(DRY_RUN ? ["--dryrun"] : []), ...(DELETE ? ["--delete"] : [])]);
  const result = spawnSync("aws", args, { stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`\nÉchec de la copie de ${folder.local} (code ${result.status ?? result.signal}).`);
    process.exit(result.status ?? 1);
  }
}
console.log(DRY_RUN ? "\nÀ blanc : rien n'a été copié." : "\nTerminé.");
