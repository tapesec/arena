# Maquettes de l'interface

Quatre pages HTML autonomes : ouvre-les dans un navigateur, sans serveur. Rien de tout cela n'est codé dans le jeu.

Les liens en ligne ne s'ouvrent que pour Lionel, tant que les artefacts ne sont pas partagés.

| Fichier | Contenu | Version en ligne |
|---|---|---|
| `interface-lumiere-obscurite.html` | Trois directions à portraits peints : Éclipse, Clair-obscur, Obsidienne | [artefact 1](https://ampcode.com/artifacts/interface-lumiere-et-ombre-97dcce7d-e186-40e7-9d83-ed02be4f9c5b) |
| `interface-raccord.html` | Personnages et icônes rendus depuis les modèles du jeu | [artefact 2](https://ampcode.com/artifacts/interface-raccord-avec-le-jeu-d4dd8ea2-1964-403c-a199-cb8f77ea3596) |
| `interface-eclipse-3d.html` | Trois lobbys avec les personnages du jeu, dont « Nacre et obsidienne » (`#obsidienne-salon-aube`), et le combat | [artefact 3](https://ampcode.com/artifacts/eclipse-avec-persos-3d-208b69cb-d476-44b2-8bfc-32c748aa9e2a) |
| `ecrans-nacre-obsidienne.html` | Accueil, mort, résultat et stats en nacre et obsidienne | [artefact 4](https://ampcode.com/artifacts/accueil-mort-et-resultat-8be5fe19-4551-4525-917a-6a75f282c921) |

L'état du travail et les choix ouverts sont dans `handoff.md`.

## Reconstruire les pages

Modifie les fichiers de `sources/`, jamais les quatre pages, puis (Python 3 et npm suffisent) :

```bash
cd maquettes/sources
npm install --no-package-lock        # les polices, une seule fois
python3 build1.py                    # page.html   -> interface-lumiere-obscurite.html
python3 build2.py                    # page2.html  -> interface-raccord.html
python3 mix.py && python3 build3.py  # page.html + page2.html -> page3.html -> interface-eclipse-3d.html
python3 ecrans.py                    # ecrans.html + style de page3.html -> ecrans-nacre-obsidienne.html
```

`ecrans.py` a besoin de `page3.html` : lance `mix.py` avant. Le lobby nacre et obsidienne se règle dans `mix.py`.

## Refaire les images des personnages

`sources/studio/` contient la page qui éclaire les vrais modèles du jeu et les scripts qui la photographient. Elle a besoin des
assets (`npm run assets:pull`) et d'`agent-browser`.

1. Copie `studioTmp.ts` dans `packages/client/src/` et `studio.html` dans `packages/client/` sous le nom `studio-tmp.html`.
2. Lance `npm run dev:client`, puis `agent-browser --session studio open http://localhost:5173/studio-tmp.html`.
3. `node shoot2.mjs <dossier> all` photographie les huit personnages, `node icons.mjs <dossier>` les gestes.
4. Convertis en WebP (commandes ci-dessous, avec ImageMagick), puis supprime les deux copies du client.

```bash
# personnages : gardien-0-interface.png -> w2/g0.webp (classe en une lettre, 0 = Aube, 1 = Crépuscule)
magick gardien-0-interface.png -crop 1100x1120+170+280 +repage -quality 84 w2/g0.webp
cp w2/g0.webp w3/
# version grise pour les classes à venir (bouton « 10 classes »)
magick w3/g0.webp -modulate 85,0 -quality 78 w3/xg0.webp
```

Avec la lumière du jeu (`node shoot2.mjs <dossier> all jeu`), le nom prend un `j` : `w2/g0j.webp`. `poses.mjs`, la planche
d'essai des poses, écrit dans `/tmp/st` : crée ce dossier avant.

Les textures `nacre.webp` et `obsidian.webp`, l'éclipse, les portraits de `w/` et les icônes ont été générés par IA ; il n'y a
pas de script pour les refaire.

## Crédits

Les icônes de compétences sont repeintes d'après celles du jeu, tirées de [game-icons.net](https://game-icons.net)
(CC BY 3.0, auteurs dans `CREDITS.md`). Les polices viennent de Fontsource, sous licence SIL Open Font License.
