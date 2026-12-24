# Passation — état au 2026-12-24

> À lire en début de session, puis à **mettre à jour en fin de session** (supprimer ce qui est fait, ajouter ce qui
> reste). Ce fichier ne décrit pas le jeu : il dit où en est le travail et renvoie aux vrais documents.

## Où en est le dépôt

- Branche **`guardian-catalogue`** : 3v3 seul à l'accueil, une apparence par classe et par camp, ménage du code
  (2026-12-24). Pas de PR ouverte ; `main` est la branche des PR.
- **Assets** : **bucket de développement pas encore à jour** (session AWS expirée le 2026-12-24) : `aws login --profile
  lionnel-perso`, puis `npm run assets:push`. **Reste aussi le CDN de production** :
  `npm run deploy-assets` puis commiter `assets-manifest.json`, quand on publiera (pas encore approuvé) ; d'ici là, le
  test client « Manifeste des assets » échoue.
- Serveurs de dev : `npm run dev:server` (2567) et `npm run dev:client` (5173). Labo des sorts :
  `http://localhost:5173/animation-lab.html`.
- Tests : serveur 334/334, client 155/156 (le manifeste des assets, voir plus haut), shared 42/42 (`npm test -w packages/<paquet>`).
  Un test de bot est aléatoire (« Lame : elle achève un ennemi presque mort », environ 1 échec sur 10, déjà avant le 24).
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

## Dernière session (2026-12-24)

- **Accueil** : seul le bouton « Arène 3v3 » ; nouvelle illustration (`home-art.webp`, `home-art-portrait.webp` pour un
  fenêtre plus haute que large ; un téléphone tenu droit affiche « Tourne ton téléphone »). Trois propositions dans `~/devProject/tripo-out/accueil-3v3/gen/`, à arbitrer.
- **8v8 et tutoriel** : code gardé, sans bouton. En développement, `?8v8` et `?tutorial` ; un lien d'invitation 8v8 marche.
- **Personnages** : Nuées (Aube) et Ombres (Crépuscule) pour Gardien, Prêtre et Arcaniste, dans `variants` de
  `appearances.json`. Skins, choix du salon et effets des anciens veilleurs retirés. Les modèles sources restent sur le poste
  (`dev-models/appearance/custom/`, non versionnés) et dans `tripo-out/`. **Ne pas lancer `prepare-appearance-lab.mjs` sans
  sauvegarde** : il efface tout `dev-models/appearance/`.
- **Performances** : un personnage ne reçoit que les animations de sa classe (`classClips`, 87 → 39 à 44). Création des six
  personnages : 3,1 s → 1,0 s la première fois, 264 → 72 ms ensuite ; mémoire 513 → 482 Mo. L'accueil précharge
  l'arène 3v3 et ses trois classes (`arenaPrefetch.ts`), plus la carte 8v8. Coût par image inchangé.
- **Ménage** : `noUnusedLocals` activé dans `tsconfig.base.json` ; ancien chemin des modèles par classe retiré de
  `characterAssets.ts` ; `bones.ts`, `labParts.tsx` et `inputSeq` réunissent des morceaux recopiés.
- **Restes** : 5 armes FBX pas repeintes ; la Frappe puissante du Gardien d'Ombre amène la masse sur le bouclier dans
  quelques poses ; bruits de sabots de l'âne ; rien vu sur un vrai téléphone.

## Essais d'image du 3v3 (2026-12-22 et 23)

- **Personnages lisibles la nuit (3v3)** : `CHARACTER_LIGHT` dans `game/halfLight.ts`. Les combattants des
  deux camps ne prennent qu'un tiers de l'assombrissement du décor, et un liseré bleu pâle dessine leur silhouette dès
  le coucher du soleil ; rien en plein jour, rien pour les spectateurs. Coût dans le bruit sur Mac. Le 8v8 n'est pas concerné.

- **Image du 3v3 (DA), à l'essai** : gradins, public et tentures plus ternes et plus sombres que le sable (`STANDS`),
  contraste et teinte des ombres par ambiance (`LOOK`, tous deux dans `game/halfLight.ts` : calculés dans les
  matériaux, pas de filtre plein écran) ; coins assombris (`.game-view::after`, tous les modes) ; anneaux du joueur et de la cible
  plus fins (tous les modes). Halo sur les lumières : laissé de côté tant qu'un
  téléphone n'a pas été mesuré.
- **Sol de l'arène 3v3, à l'essai** (`game/arenaFloor.ts`) : emblème dallé, sable tassé, sable contre les murs ; une texture
  dessinée au démarrage, code du shader derrière le `define` `ARENA_FLOOR` (absent des autres cartes). Coût dans le bruit
  sur Mac, téléphone non mesuré.
- **Bords des sorts à la couleur du camp, à l'essai** (`campPalette`, `BoltLook` dans `game/boltFx.ts`) : traits de base,
  Boule de feu, élémentaires (corps moins blanc). Le concepteur ne veut pas l'étendre aux autres sorts (2026-12-23).
- **Interface de combat dans le style de l'écran de fin, à l'essai** (tous les modes) : noms, chiffres, cadres, cases, barre
  d'incantation, score et annonces de manche. Fenêtre de groupe comprise. Les élémentaires n'ont de nom que ciblés, dans les deux camps.

- **Lisibilité du combat, à l'essai** : ombres de l'arène 3v3 cadrées sur la plateforme (`Shadows.fitTo`, pixels plus fins,
  plus de scintillement en courant) et décor derrière les gradins sans ombre (`MapStage.casts`) ; lumière ajoutée au sol
  plafonnée en douceur (shader du sol, tous les modes : plus de disque de couleur plein) ; Nova de givre au centre clair,
  blizzard moins blanc ; noms qui s'écartent en mêlée (`game/nameLayout.ts`, la cible puis soi d'abord). Suite proposée :
  fin de manche au ralenti, mesure sur un vrai téléphone. (Secousse de l'image sur les gros coups : essayée le
  2026-12-23 et retirée, jugée inutile par l'utilisateur ; ne pas la reproposer.)

## Session précédente (2026-12-20 et 21)

- Nova de givre refaite dans la DA, zone ramenée à **7 m**.
- Boule de feu : bâton rangé dans le dos, `KI_MagicAttackDirect1H01_R_Load` puis `_R_Cast`, lancée de la main droite ;
  les deux clips sont publiés sur le CDN.
- Bots adverses du 3v3 : échelle nettement abaissée (le concepteur avait mis 16 manches à battre le niveau 0,1),
  erreurs d'exécution selon le niveau (notes brouillées, Mur de travers, Nova et Onde de choc de trop loin, Charge
  mal jugée ou sur un autre ennemi, Pas de lumière vers la mêlée, Prêtre qui voit tard l'urgence), pas du mode auto réduits de moitié (demi-niveaux affichés sur 10), calibrage refait sur 20 à 30 matchs. **Difficulté validée en jeu par le concepteur le 2026-12-21.**
- Tab du 3v3 : l'ennemi le plus proche d'abord, des appuis rapprochés descendent la liste.
- `format-3v3.md` devenu `gdd-3v3.md` ; mesure des performances 3v3 contre 8v8.

## Fils ouverts

**À essayer en jeu par le concepteur (priorité)**
- **Nova de givre de jour** : flash et sol gelé allégés le 2026-12-23 ; en plein jour (heure forcée en 3v3), le sol
  reste très clair le temps du flash, combattants lisibles ; pas revu en 8v8.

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
- Mémoire JavaScript d'environ 480 Mo en 3v3 (développement, après ramasse-miettes) : un tiers vient des copies de personnages
  et du public (os, nœuds, positions recalculées à chaque copie de maillage par Babylon).

**Technique**
- **Poids de l'accueil** : la carte du 8v8 (`maps/arene.json`) fait à elle seule environ la moitié du premier paquet JavaScript
  (629 Ko compressés), alors que l'accueil n'y mène plus. La charger à part (seulement sur un lien d'invitation 8v8) : proposé, pas
  fait, car `MATCH_MAP` est la carte par défaut de `arenaMap.ts`, partagée avec le serveur.
- Test instable côté serveur : « Lame : elle achève un ennemi presque mort tout près avant sa cible habituelle »
  échoue de temps en temps (aléatoire, sans lien avec les derniers changements).
- Images du site (cartes, illustration d'accueil) à passer par le bucket S3 avec empreinte, plus tard.
- Ouvrir la PR de `guardian-catalogue` quand le concepteur le demande.
