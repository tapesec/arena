import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import manifest from "./assets-manifest.json" with { type: "json" };
import { productionPictures } from "./pictures";
import { productionAmbience, productionModels, productionVoices } from "./productionAssets";

// Le jeu publié charge ses assets depuis le bucket d'après le manifeste : un fichier absent y serait demandé au serveur
// du jeu, qui ne l'a pas. Après un changement de modèles ou d'objets, lancer npm run deploy-assets et commiter le
// manifeste. (Ce test ne voit pas un fichier modifié sans changer de nom : deploy-assets reste à lancer dans ce cas.)
describe("Manifeste des assets", () => {
  it("contient chaque modèle, chaque image, chaque son d'ambiance et chaque voix du jeu", () => {
    const published = new Set(Object.keys(manifest));
    const missing = [...productionModels(), ...productionPictures(), ...productionAmbience(), ...productionVoices()].filter((file) => !published.has(file));
    assert.deepEqual(missing, []);
  });

  // (The Tripo elemental is only shown with ?elemental=tripo, in development.)
  it("lists every summoned model the code of the game names", () => {
    const game = new URL("./game/", import.meta.url);
    const named = readdirSync(game).filter((file) => /(?<!\.test)\.ts$/.test(file))
      .flatMap((file) => [...readFileSync(new URL(file, game), "utf8").matchAll(/"(?:models\/)?(summons\/[\w-]+\.glb)"/g)].map((match) => `models/${match[1]}`))
      .filter((file) => file !== "models/summons/fire-elemental.glb");
    const listed = new Set(productionModels());
    assert.ok(named.length >= 12);
    assert.deepEqual(named.filter((file) => !listed.has(file)), []);
  });
});
