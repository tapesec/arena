# Passation — état au 2026-12-21

> À lire en début de session, puis à **mettre à jour en fin de session** (supprimer ce qui est fait, ajouter ce qui
> reste). Ce fichier ne décrit pas le jeu : il dit où en est le travail et renvoie aux vrais documents.

## Où en est le dépôt

- Branche **`guardian-catalogue`**, dernier commit de travail `2ababeb`, **pas poussée**. `main` est la branche des
  PR.
- Copie de travail propre au moment de la passation.
- Serveurs de dev : `npm run dev:server` (2567) et `npm run dev:client` (5173). Labo des sorts :
  `http://localhost:5173/animation-lab.html`.
- Tests : serveur 333/333, client 135/135, shared 42/42 (`npm test -w packages/<paquet>`).
- Calibrage des bots du 3v3 : `npx tsx scripts/calibrate-skirmish-bots.mts <niveau> [matchs] [niveau adverse]`
  (20 matchs au moins par mesure, sinon c'est surtout du hasard).

## Où lire quoi

| Sujet | Document |
|---|---|
| Règles du projet (Terraform, revue, conventions) | `CLAUDE.md` |
| Mode 3v3 : construit, décidé, proposé, ouvert | `gdd-3v3.md` |
| 8v8 et ce qui est commun aux modes | `gdd.md` |
| DA des sorts (méthode, briques, vidéos Candellum et PoE2) | `direction-artistique-sorts.md` |
| DA des personnages, planches dans `~/devProject/tripo-out/` | `direction-artistique.md` |
| Mise en ligne, assets, mesure des performances 3v3 contre 8v8 | `deploy/README.md` |

## Dernière session (2026-12-20 et 21)

- Nova de givre refaite dans la DA, zone ramenée à **7 m**.
- Boule de feu : bâton rangé dans le dos, `KI_MagicAttackDirect1H01_R_Load` puis `_R_Cast`, lancée de la main droite ;
  les deux clips sont publiés sur le CDN.
- Bots adverses du 3v3 : échelle nettement abaissée (le concepteur avait mis 16 manches à battre le niveau 0,1),
  erreurs d'exécution selon le niveau (notes brouillées, Mur de travers, Nova et Onde de choc de trop loin, Charge
  mal jugée ou sur un autre ennemi, Pas de lumière vers la mêlée, Prêtre qui voit tard l'urgence), pas du mode auto réduits de moitié (demi-niveaux affichés sur 10), calibrage refait sur 20 à 30 matchs.
- Tab du 3v3 : l'ennemi le plus proche d'abord, des appuis rapprochés descendent la liste.
- `format-3v3.md` devenu `gdd-3v3.md` ; mesure des performances 3v3 contre 8v8.

## Fils ouverts

**À essayer en jeu par le concepteur (priorité)**
- **Difficulté des bots** : les bas niveaux sont-ils enfin battables, la montée en demi-niveaux est-elle progressive ?
  La Charge, l'Onde de choc et le Pas de lumière sont maintenant imprécis selon le niveau (2026-12-21) ; restent
  exécutés parfaitement le Coup puissant, le Coup de bouclier, la Garde, le Soin, le Châtiment, la Boule de feu et
  les élémentaires (voir `gdd-3v3.md`, Difficulté).
- **Tab** : le plus proche d'abord convient-il ? Un clic sur une cible moins de 1,5 s après un Tab compte comme un
  enchaînement (le Tab suivant repart de cette cible).
- **Nova de givre** : rendu final, éclat du flash sur un sol clair (jamais vérifié de jour).

**Jeu (3v3), à construire**
- **Relique et catalogue à débloquer** : décidés, pas construits (`gdd-3v3.md`, section 2) ; avec eux, le choix de la
  barre parmi les compétences possédées.
- **Catalogue du Prêtre** : décider quelles compétences actuelles les nouvelles remplacent dans le choix du joueur.
- **Catalogue du Gardien** : avant qu'il soit jouable, reconstruire les bibliothèques d'animations
  (`node scripts/build-assets.mjs --animations`) et publier les assets.
- **Cadres de l'équipe adverse** (trois portraits ciblables) : proposé, non tranché.
- **Barde et Lame** ne sont pas encore dans le 3v3.

**Sorts et animations**
- Les **sons de la Boule de feu** ne sont pas recalés sur le nouveau geste.
- **Coup de bouclier et Coup de bélier** utilisent le même clip, `Shield_Dash` : à différencier si le Coup de bélier
  arrive sur une barre.
- Prochains sorts à reprendre dans la DA : voir `direction-artistique-sorts.md`, section « Pour un nouveau sort ».

**Performances (avant le mobile)**
- Mesurer sur un vrai téléphone, et le temps du GPU (`EXT_disjoint_timer_query_webgl2`).
- Pics d'appels de dessin et transparences des gros effets (Nova, Mur de glace, élémentaires) : premier poste à
  optimiser ; les craquelures et le blizzard de la Nova coûtent cher en pixels.
- Mémoire JavaScript de 600 à 900 Mo dans les deux modes : à comprendre.

**Technique**
- Test instable côté serveur : « Lame : elle achève un ennemi presque mort tout près avant sa cible habituelle »
  échoue de temps en temps (aléatoire, sans lien avec les derniers changements).
- Images du site (cartes, illustration d'accueil) à passer par le bucket S3 avec empreinte, plus tard.
- Pousser `guardian-catalogue` et ouvrir la PR quand le concepteur le demande.
