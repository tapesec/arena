# Passation — état au 2026-12-21

> À lire en début de session, puis à **mettre à jour en fin de session** (supprimer ce qui est fait, ajouter ce qui
> reste). Ce fichier ne décrit pas le jeu : il dit où en est le travail et renvoie aux vrais documents.

## Où en est le dépôt

- Branche **`guardian-catalogue`**, dernier commit de travail `4ad4efd` (suivi de celui de ce fichier), **pas poussée**. `main` est la branche des PR.
- Copie de travail propre au moment de la passation.
- Serveurs de dev : `npm run dev:server` (2567) et `npm run dev:client` (5173). Labo des sorts :
  `http://localhost:5173/animation-lab.html`.
- Tests : serveur 333/333, client 134/134 (`npm test -w packages/<paquet>`).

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

- Nova de givre refaite dans la DA (onde de givre, sol qui se craquelle, blizzard au bord, lames qui rentrent vite,
  galets de glace, entraves), zone ramenée à **7 m**.
- Boule de feu : bâton rangé dans le dos, `KI_MagicAttackDirect1H01_R_Load` puis `_R_Cast`, lancée de la main droite ;
  les deux clips sont publiés sur le CDN.
- Bots adverses du 3v3 : échelle de difficulté nettement abaissée (le concepteur avait mis 16 manches à battre le
  niveau 1) ; calibrage dans `gdd-3v3.md`. **À faire valider en jeu** par le concepteur.
- `format-3v3.md` devenu `gdd-3v3.md`.

## Fils ouverts

**Jeu (3v3)**
- **Bots** : échelle abaissée (2026-12-20) puis erreurs d'exécution ajoutées (2026-12-21) ; **à faire valider en
  jeu** par le concepteur. Au calibrage, tout niveau sous 0,9 perd tout contre les bots au mieux : surveiller que
  l'écart entre 0,9 et 1 n'est pas trop brutal.
- **Tab qui cible d'abord le plus proche** : construit le 2026-12-21 (3v3 seulement), à essayer en jeu.
- **Relique et catalogue à débloquer** : décidés, pas construits (voir `gdd-3v3.md`, section 2).

**Sorts et animations**
- Les **sons de la Boule de feu** ne sont pas recalés sur le nouveau geste.
- **Coup de bouclier et Coup de bélier** utilisent le même clip, `Shield_Dash` : à différencier si le Coup de bélier
  arrive sur une barre.
- Prochains sorts à reprendre dans la DA : voir `direction-artistique-sorts.md`, section « Pour un nouveau sort ».

**Performances (avant le mobile)**
- Mesurer sur un vrai téléphone, et le temps du GPU (`EXT_disjoint_timer_query_webgl2`).
- Pics d'appels de dessin des gros effets (Nova, Mur de glace, élémentaires) : premier poste à optimiser.
- Mémoire JavaScript de 600 à 900 Mo dans les deux modes : à comprendre.

**Technique**
- Test instable côté serveur : « Lame : elle achève un ennemi presque mort tout près avant sa cible habituelle »
  échoue de temps en temps (aléatoire, sans lien avec les derniers changements).
- Pousser `guardian-catalogue` et ouvrir la PR quand le concepteur le demande.
