// Prépare les décors de l'éditeur de carte (onglet « Carte » de animation-lab.html), en développement seulement : toutes
// les pièces du village, de la nature et des accessoires, réunies en trois bibliothèques (chaque pièce sous un nœud à son
// nom, textures partagées) dans packages/client/public/dev-models/decor/ (non versionné), plus leur catalogue dans
// packages/client/src/mapCatalog.json (versionné : des noms, des catégories et des dimensions, pas de contenu sous
// licence).
// Usage : node scripts/prepare-map-lab.mjs [--only pack1,pack2]   (après import-assets.sh, import-decor-assets.sh et
// import-decor-kits.sh). --only : ne refait que ces bibliothèques, les autres restent au catalogue telles quelles.
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, prune, textureCompress, unpartition } from "@gltf-transform/functions";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "assets-source");
const OUT = path.join(ROOT, "packages/client/public/dev-models/decor");
const CATALOG = path.join(ROOT, "packages/client/src/mapCatalog.json");
// Comme les décors du jeu (build-assets.mjs) : textures réduites à 1024 px, en WebP.
const TEXTURE_SIZE = 1024;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ sharp });

// Bibliothèques : dossier source (assets-source/) et fichier produit (dans dev-models/decor/). Quaternius : des .gltf à
// plat ; Hearthfold (scripts/import-decor-assets.sh) : des .glb rangés par catégorie, préfixés « HF_Xxx_ ». KayKit et
// LowPoly (scripts/import-decor-kits.sh) : « ext » (extension des fichiers), « scale » (échelle appliquée : KayKit est à
// la taille de ses tuiles hexagonales, une maison y fait moins d'un mètre), « opaque » (opacité des matériaux remise à 1 :
// les FBX convertis l'ont à 0), « kaykit » (catégories d'après le dossier).
const LIBRARIES = [
  { pack: "village", dir: "village" },
  { pack: "nature", dir: "nature" },
  { pack: "props", dir: "props" },
  ...["village", "market", "building", "castle", "temple", "harbor", "nature", "dungeon"].map((name) => ({
    pack: `hf-${name}`,
    dir: `hearthfold-decor/${name}`,
    hearthfold: true,
  })),
  { pack: "kk-hex", dir: "kaykit-hex", ext: ".gltf", scale: 4, kaykit: true },
  { pack: "lp-env", dir: "lowpoly-env", ext: ".glb", opaque: true },
  // Structure of the 3v3 sky arena (seating, walls, pillar, starting pen), modelled to exact sizes by
  // scripts/build-arena-kit.py, which writes them in assets-source/arena-kit/.
  { pack: "arena-kit", dir: "arena-kit", ext: ".glb", arena: true },
  // Décors générés avec Tripo AI (tripo-out/, copiés dans assets-source/tripo-decor/ sous le nom de la pièce) : modèles
  // d'environ 1 m, centrés sur leur pivot. « tripo » : posés sur le sol (pivot ramené sous la pièce), taille réglée dans
  // l'éditeur ; un pont se marche dessus.
  {
    pack: "tripo",
    dir: "tripo-decor",
    ext: ".glb",
    tripo: true,
    // Une seule texture par pièce, étalée sur une grande pièce (le pont : 28 m) : gardée en 2048 px, peu compressée.
    textureSize: 2048,
    quality: 95,
    // Modèles Tripo retenus (dans tripo-out/, à côté du dépôt), copiés ici sous le nom de la pièce s'ils sont présents.
    sources: {
      Pont_Aube_Crepuscule: "../tripo-out/pont-aube-crepuscule/modele/model.glb",
      // Châteaux de l'illustration d'accueil : l'Aube (intact) et le Crépuscule (en ruine).
      Chateau_Aube: "../tripo-out/chateau-aube/modele/model.glb",
      Forteresse_Crepuscule: "../tripo-out/forteresse-crepuscule/modele/model.glb",
    },
  },
];

// Catégories des dossiers Hearthfold (menu de l'éditeur). Les plantes se rangent d'après leur nom (CATEGORIES).
const HEARTHFOLD_CATEGORIES = {
  Buildings: "bâtiments",
  Landmarks: "bâtiments",
  KeepBailey: "bâtiments",
  BuildingParts: "pièces de bâtiment",
  Extras: "pièces de bâtiment",
  WallsPlasterLogBrick: "murs",
  WallsStoneTimber: "murs",
  Modular: "murs",
  RoofsThatch: "toits",
  RoofsTileSlate: "toits",
  Doors: "portes et fenêtres",
  WallsBody: "remparts",
  WallsCore: "remparts",
  WallsTop: "remparts",
  TowersRound: "tours",
  TowersSquare: "tours",
  GatesMoat: "portes et douves",
  DefenceFlags: "défense et drapeaux",
  HallProps: "intérieur",
  AltarInterior: "intérieur",
  Yard: "cour et jardin",
  Props: "accessoires",
  Goods: "marchandises",
  SignsDecor: "enseignes et décor",
  Stalls: "étals",
  Shrines: "sanctuaires",
  StatuesTombs: "statues et tombeaux",
  ChapelModular: "chapelle",
  Graves: "tombes",
  CryptFenceGates: "cimetière",
  SpookySpirit: "lugubre",
  Docks: "pontons et quais",
  DockFittings: "pontons et quais",
  QuaysSeaWall: "pontons et quais",
  Boats: "bateaux",
  AnchorsRopeCargo: "cargaison et pêche",
  FishingGear: "cargaison et pêche",
  CoastRocksShells: "rivage",
  CoastPlants: "rivage",
  Ground: "sol et bois mort",
  Rocks: "rochers",
  Trees: "arbres",
};

// Catégorie d'une pièce (menu de l'éditeur), d'après son nom ; la première qui correspond l'emporte.
const CATEGORIES = [
  ["arbres", /Tree|Pine/],
  ["buissons", /Bush|Fern|Plant/],
  ["rochers", /Rock_|RockPath/],
  ["herbes et fleurs", /Grass|Flower|Clover|Petal|Mushroom|Pebble/],
  ["murs", /^Wall|^Corner|^Overhang/],
  ["toits", /^Roof|^Overhang_Roof/],
  ["portes et fenêtres", /Door|Window|Shutters|Balcony/],
  ["sols et escaliers", /^Floor|Stair|HoleCover/],
  ["clôtures", /Fence|ExteriorBorder/],
  ["marché", /Stall|Cart|Crate|Barrel|Bag|Banner|Torch|Lantern|Bench/],
  ["accessoires", /./],
];

// Collision proposée par défaut à la pose : ce qui est bas ou fin ne bloque rien ; les arbres, rochers, murs et gros
// objets bloquent le passage et la vue. Modifiable objet par objet dans l'éditeur.
// Pièces suspendues ou plaquées contre un mur (plantes grimpantes, tentures, lustres, lanternes murales) : rien.
const HANGING = /Vine|_Cloth|Chandelier|Lantern_Wall/;
// Ce qui se marche dessus ou se traverse (taches de sol, chemins, tapis, plantes basses).
const FLAT = /GroundPatch|Path_|PathDirt|Cobble_|Sand_Patch|Carpet|RugFlat|Floor_|Grass_|Reeds|Cattail|LilyPad|Seaweed|Twigs|Wisp|Hill_|Balcony/;
// Pontons et passerelles : on marche dessus (leurs piliers descendent sous le pivot, dans l'eau).
const WALKWAY = /^Dock_(Straight|Corner|End|TJunction|Wide|Broken|Ramp|Stairs)|Boardwalk|Floating_Dock|Gangplank/;
function defaultCollision(name, category, size, min, max, hearthfold, kit) {
  if (category === "herbes et fleurs" || HANGING.test(name) || FLAT.test(name) || WALKWAY.test(name)) return "none";
  // KayKit et LowPoly : rien ne pend sous le pivot (ponts, moulins, rochers en partie enterrés descendent sous le sol).
  if (kit) {
    if (/fence/i.test(name)) return "move";
    // Ponts : on marche dessus.
    if (/bridge|^Pont/i.test(name)) return "none";
    // Châteaux Tripo : faits à 1 m, agrandis dans l'éditeur ; des bâtiments, qui bloquent passage et vue.
    if (/^(Chateau|Forteresse)_/.test(name)) return "both";
    if (size[1] < 0.3) return "none";
    if (size[1] < 1.2) return size[0] < 0.6 && size[2] < 0.6 ? "none" : "move";
    return "both";
  }
  // Ce qui pend sous son point d'origine ne touche pas le sol : pivot en haut pour Hearthfold (géométrie tout entière
  // sous le pivot), géométrie loin sous le pivot pour Quaternius.
  if (hearthfold ? max[1] < 0.5 : min[1] < -0.5) return "none";
  // Pièces plates sur lesquelles on marche (sols, trappes, dalles, marches basses).
  if (size[1] < 0.3 || category === "sols et escaliers" || /RockPath/.test(name)) return "none";
  if (category === "portes et fenêtres" || category === "toits") return "none";
  // Clôtures et portails : on ne passe pas, mais on voit à travers ou par-dessus.
  if (/Fence|Gate_Wood|Gate_Iron|Railing/.test(name)) return "move";
  // Objets bas (sous la taille d'un personnage) : on ne passe pas, mais on voit par-dessus.
  if (size[1] < 1.2) return size[0] < 0.6 && size[2] < 0.6 ? "none" : "move";
  return "both";
}

function categoryOf(name) {
  return CATEGORIES.find(([, pattern]) => pattern.test(name))[0];
}

// Catégorie d'une pièce KayKit (noms en minuscules), d'après son dossier et son nom.
function kaykitCategory(folder, name) {
  const colors = { blue: "bleus", green: "verts", neutral: "neutres", red: "rouges", yellow: "jaunes" };
  if (folder.startsWith("buildings/")) return `bâtiments ${colors[folder.slice("buildings/".length)] ?? folder.slice(10)}`;
  if (folder === "decoration/props") return "accessoires";
  if (/tree/i.test(name)) return "arbres";
  if (/rock|stone|mountain|hill/i.test(name)) return "rochers et collines";
  if (/bush|plant|grass|flower|mushroom/i.test(name)) return "buissons et herbes";
  return "nature";
}

const round = (v) => Math.round(v * 1000) / 1000;

// Pieces whose own box would block too much: their blocking parts instead (centre and turn in the frame of the piece,
// corners before the size of the decor; see mapWalk.ts, decorBoxes). The starting pen of the arena kit is open to the
// sand: its two side walls, along the edges of its 30° sector, and its back wall (figures from build-arena-kit.py:
// TRACK 12, PEN_ANGLE 30°, PEN_WALL 0.5, outer wall from 16.06 to 16.66).
const PEN_EDGE = (15 * Math.PI) / 180;
const COLLISION_PARTS = {
  "arena-kit/Enclos_Depart": [
    ...[-1, 1].map((side) => ({ x: round(side * 3.468), z: -1.906, ry: round(-side * PEN_EDGE), min: [-0.25, 0, -2.33], max: [0.25, 3.18, 2.33] })),
    { x: 0, z: 0, ry: 0, min: [-4.312, 0, -4.66], max: [4.312, 3.18, -4] },
  ],
};

// Regroupe le contenu d'une scène sous un nœud portant le nom de la pièce (comme build-assets.mjs).
function wrapScene(doc, scene, name) {
  const node = doc.createNode(name);
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    node.addChild(child);
  }
  scene.addChild(node);
  return node;
}

async function buildLibrary({ pack, dir, hearthfold, ext, scale = 1, opaque, kaykit, tripo, arena, textureSize = TEXTURE_SIZE, quality = 90 }) {
  const files = (await readdir(path.join(SOURCE, dir), { recursive: true }))
    .filter((f) => f.endsWith(ext ?? (hearthfold ? ".glb" : ".gltf")))
    .sort();
  let doc = null;
  const items = [];
  for (const file of files) {
    const name = path.basename(file, path.extname(file)).replace(/^HF_[A-Za-z]+_/, "");
    let part;
    try {
      part = await io.read(path.join(SOURCE, dir, file));
    } catch (error) {
      // Fichier incomplet dans le pack (texture manquante) : la pièce est écartée.
      console.warn(`${pack}/${name} écarté : ${error.message}`);
      continue;
    }
    // Dimensions de la pièce (boîte englobante, avant fusion), dans le repère où Babylon l'affiche : son chargeur glTF
    // retourne l'axe x (rotation de 180° autour de y puis z inversé).
    if (opaque) {
      for (const material of part.getRoot().listMaterials()) {
        const [r, g, b] = material.getBaseColorFactor();
        material.setBaseColorFactor([r, g, b, 1]).setAlphaMode("OPAQUE");
      }
    }
    const gltf = getBounds(part.getRoot().listScenes()[0]);
    // Tripo : la pièce est centrée sur son pivot ; on la remonte pour que son pied soit au pivot (posée sur le sol).
    const lift = tripo ? -gltf.min[1] * scale : 0;
    const bounds = {
      min: [-gltf.max[0] * scale, gltf.min[1] * scale + lift, gltf.min[2] * scale],
      max: [-gltf.min[0] * scale, gltf.max[1] * scale + lift, gltf.max[2] * scale],
    };
    const size = bounds.max.map((v, i) => round(v - bounds.min[i]));
    const folder = path.dirname(file);
    let category = arena
      ? "arène"
      : tripo
      ? "créations Tripo"
      : kaykit
      ? kaykitCategory(folder, name)
      : hearthfold && HEARTHFOLD_CATEGORIES[folder]
        ? HEARTHFOLD_CATEGORIES[folder]
        : categoryOf(name);
    // LowPoly Environment : bûches, montagnes et plaques de terrain, que les catégories par nom rangeraient en accessoires.
    if (opaque && /^Log_/.test(name)) category = "sol et bois mort";
    if (opaque && /^(Mounting|Terrain|Environment)_/.test(name)) category = "collines et terrains";
    if (opaque && /^Stone_/.test(name)) category = "rochers";
    // Plantes Hearthfold : herbes et fleurs d'après le nom, buissons pour le reste (haies, roseaux, lierre…).
    if (hearthfold && folder === "Plants" && category === "accessoires") category = "buissons";
    // Clôtures et portails Hearthfold (rangés avec les accessoires) : dans « clôtures », comme ceux de Quaternius.
    if (hearthfold && /Fence|^Gate_(Wood|Iron)/.test(name)) category = "clôtures";
    items.push({
      id: `${pack}/${name}`,
      pack,
      name,
      category,
      min: bounds.min.map(round),
      max: bounds.max.map(round),
      collision: defaultCollision(name, category, size, bounds.min, bounds.max, hearthfold, kaykit || opaque || tripo || arena),
      ...(COLLISION_PARTS[`${pack}/${name}`] && { parts: COLLISION_PARTS[`${pack}/${name}`] }),
    });
    if (!doc) {
      doc = part;
      wrapScene(doc, doc.getRoot().listScenes()[0], name).setScale([scale, scale, scale]).setTranslation([0, lift, 0]);
      continue;
    }
    const scene = doc.getRoot().listScenes()[0];
    const partScene = part.getRoot().listScenes()[0];
    const map = mergeDocuments(doc, part);
    const merged = map.get(partScene);
    wrapScene(doc, merged, name).setScale([scale, scale, scale]).setTranslation([0, lift, 0]);
    for (const child of merged.listChildren()) scene.addChild(child);
    merged.dispose();
  }
  await doc.transform(
    dedup(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [textureSize, textureSize], quality }),
    unpartition(),
  );
  const file = `${pack}.glb`;
  await io.write(path.join(OUT, file), doc);
  console.log(`${file.padEnd(12)} ${items.length} pièces`);
  return { pack, file, items };
}

await mkdir(OUT, { recursive: true });
const onlyFlag = process.argv.indexOf("--only");
const only = onlyFlag >= 0 ? new Set((process.argv[onlyFlag + 1] ?? "").split(",").filter(Boolean)) : null;
if (only && !only.size) throw new Error("--only attend une liste de bibliothèques (ex. --only kk-hex,lp-env)");
if (only) for (const pack of only) if (!LIBRARIES.some((l) => l.pack === pack)) throw new Error(`bibliothèque inconnue : ${pack}`);
// Bibliothèques non refaites (--only) : reprises du catalogue actuel.
const previous = only ? JSON.parse(await readFile(CATALOG, "utf8")) : { libraries: [], items: [] };
const libraries = [];
for (const library of LIBRARIES) {
  if (!only || only.has(library.pack)) {
    // Modèles à recopier dans assets-source/ (Tripo) ; dossier source absent ou vide : la bibliothèque garde son entrée
    // du catalogue (ou est laissée de côté), avec un avertissement, au lieu d'arrêter tout le script.
    for (const [name, from] of Object.entries(library.sources ?? {})) {
      const source = path.resolve(ROOT, from);
      if (!existsSync(source)) continue;
      await mkdir(path.join(SOURCE, library.dir), { recursive: true });
      await copyFile(source, path.join(SOURCE, library.dir, `${name}${library.ext}`));
    }
    const dir = path.join(SOURCE, library.dir);
    const empty = !existsSync(dir) || !(await readdir(dir, { recursive: true })).some((f) => f.endsWith(library.ext ?? (library.hearthfold ? ".glb" : ".gltf")));
    if (empty) {
      const catalog = JSON.parse(await readFile(CATALOG, "utf8"));
      const kept = catalog.libraries.find((l) => l.pack === library.pack);
      console.warn(`${library.pack} : aucun fichier dans assets-source/${library.dir}, ${kept ? "entrée du catalogue gardée" : "laissée de côté"}`);
      if (kept) libraries.push({ ...kept, items: catalog.items.filter((item) => item.pack === library.pack) });
      continue;
    }
    libraries.push(await buildLibrary(library));
    continue;
  }
  const kept = previous.libraries.find((l) => l.pack === library.pack);
  if (!kept) throw new Error(`${library.pack} absente du catalogue : relancer sans --only, ou l'ajouter à --only`);
  libraries.push({ ...kept, items: previous.items.filter((item) => item.pack === library.pack) });
}
const catalog = {
  libraries: libraries.map(({ pack, file }) => ({ pack, file })),
  items: libraries.flatMap((library) => library.items),
};
await writeFile(CATALOG, `${JSON.stringify(catalog, null, 1)}\n`);
console.log(`Catalogue : ${catalog.items.length} décors`);
