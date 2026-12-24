# Passation — état au 2026-12-24

> À lire en début de session, puis à **mettre à jour en fin de session** (supprimer ce qui est fait, ajouter ce qui
> reste). Ce fichier ne décrit pas le jeu : il dit où en est le travail et renvoie aux vrais documents.

## Où en est le dépôt

- Branche **`guardian-catalogue`**, dernier commit : les skins du Gardien (Moulin, Brasero), **pas poussée**. `main`
  est la branche des PR.
- Copie de travail propre au moment de la passation.
- **Assets** : le bucket de dev est à jour (`npm run assets:push` fait le 2026-12-23 : Moulin, Brasero, Phare, armes, `UAL2.glb`
  avec `Sword_Heavy_B`). **Reste le CDN de production** : `npm run deploy-assets` puis commiter
  `assets-manifest.json`, quand on publiera ; d'ici là, le test client « Manifeste des assets » échoue (7 fichiers
  de skins y manquent, dont les 2 du Phare ; plus les 2 du Bocal). Bocal envoyé aussi le 2026-12-23.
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

## Ombres et Nuées en jeu (2026-12-24)

- **Faits, en local** : Prêtre d'Ombre à la lune (`ombre-lune`), Arcaniste, Gardien et Prêtre des Nuées (`nuee`), avec leurs
  armes. Le Prêtre monte un âne en amazone (`mount.ts`, « 6 bis » de la recette).
  Leurs cheveux de nuage bougent et luisent (`cloudSway.ts`). Manches affinés et allongés (`scripts/reshape-weapon.mjs`).
  L'ermite soigne depuis le soleil de sa crosse et châtie depuis la corne de son âne (`starHorn.ts`, `hermitFx.ts`).
  Remodelé le 24 sans torsion du buste : assis de biais d'un bloc, tête relevée, mains redressées, barbe d'un bloc.
  Mains refaites aussi pour le Gardien des Nuées et la gauche du Bocal (« 6 ter » de la recette).
  Méthode dans `recette-personnages.md`, effets dans `direction-artistique-sorts.md` (« Les sorts de la lune »).
- **Modèles pas envoyés au bucket de dev** : 4 personnages, l'âne et 5 armes, plus ceux repeints le 23 (`npm run assets:push`
  après accord ; production jamais approuvée).
- **Restes** : cartes du salon des skins Ombre et Nuée ; 5 armes FBX pas repeintes ; la Frappe puissante du Gardien
  d'Ombre amène la masse sur le bouclier dans quelques poses ; pas vu de nuit ni sur un vrai téléphone.

## Retouches de DA des trois veilleurs (2026-12-23)

- Carte blanche du concepteur ; résumé dans `direction-artistique.md` (« Les trois veilleurs du Crépuscule »). Aucun remodelage Tripo.
- **Modèles changés en local, pas encore envoyés au bucket de dev** : `gardien-2-brasero.glb`, `arcaniste-2-phare.glb`,
  `pretre-2-bocal.glb`, `Louche_Braises.glb` (`npm run assets:push` après accord).
- **Pour revenir en arrière** (`~/devProject/tripo-out/veilleurs-braise/`) : `bocal-tripo/Pretre_Bocal_ambre-jeu.glb`,
  `arme-bocal/Louche_Braises_ambre-jeu.glb`, `phare-tripo/Arcaniste_Phare_pourpre.glb`, `brasero-tripo/Gardien_Braise.glb`.
- **Deuxième lot** : geste de la louche et liquide à la couleur du sort (Bocal), nouvelle louche, Phare qui glisse, flammes et
  marteau du Brasero recentrés, carte du Moulin ; voir « Gestes propres aux veilleurs » dans `direction-artistique.md`.
  Ancienne louche verte : `arme-bocal/Louche_Braises_follet.glb`.
- **Bâton des Arcanistes d'Ombre** (2026-12-24) : Bâton éclipse (planche des armes, 2,37 m), tenue calculée à la création
  du personnage (`staffCarry.ts`), anneau du chapeau réparé, armes repeintes (`paint-light.mjs`, option `vertex`). Modèles
  en local seulement, pas envoyés au bucket de développement.
- **Lisibilité des personnages vus de haut** (2026-12-23, voir « Lumière peinte et regard vers la caméra » dans
  `direction-artistique.md`) : buste et tête relevés (`game/lookUp.ts`), textures des 17 personnages repeintes avec des
  volumes contrastés (`scripts/paint-light.mjs`). Vu en local ; modèles pas encore envoyés (`assets:push` à demander).
  Originaux non peints dans `~/devProject/tripo-out/avant-peinture/`. Une texture 2048 ne se voyait pas à la distance
  de jeu : on reste en 1024.
- **Nouveaux peuples** (voir « Les Ombres et les Nuées » dans `direction-artistique.md`) : deux Arcanistes d'Ombre élancés
  (skins `ombre-chapeau`, `ombre-capuche`) et le Gardien d'Ombre (`ombre-crete`), jouables en local. Manquent : leurs cartes du
  salon, l'envoi des modèles dans le bucket. Ensuite : Prêtre à la lune, une première Nuée (`cloudHair.ts`).
- À voir : geste de sort propre au Phare (encore celui de la classe), rendu sur un vrai téléphone.

## Dernière session (2026-12-22)

- **Skins du Gardien** (`appearances.json` → `skins`, `npm run build-appearances` → `gameSkins.json`) : choix dans le
  salon. Aube : **Moulin** (tour, ailes qui tournent, cape bleue au soleil). Crépuscule : **Brasero** (panier de braises
  sur la tête, bouclier porte de poêle, marteau brasero, cape violette en lambeaux).
- **Feux portés** (`game/wornFlames.ts`) : flammes en aplats qui traînent derrière les mouvements, ombres au sol,
  braises qui montent, yeux en phares ; décrits dans `direction-artistique-sorts.md`.
- **Mouvements par modèle** (`game/modelMotion.ts`) : trot rigide de la tour ; marche lourde et attaque auto
  `Sword_Heavy_B` (vitesse 0,85) du Brasero. Capes en code : `game/swingingCape.ts`.
- **Retouche** des animations dans le labo (`retouchLab.tsx`, enregistrées dans `game/animationEdits.json`).

- **Arcaniste du Crépuscule (Phare), en cours** : modèle `custom:Arcaniste_Phare` réparé (jambes et bras sans trous).
  Options ajoutées : `clean-arms` (`align-tripo-skeleton.mjs`) et `hem`, `shoulder`, `elbow`, `elbow-joint`
  (`split-rigid-limbs.py`, commande du Phare en tête du script). Ancien modèle et planches de contrôle dans
  `~/devProject/tripo-out/veilleurs-braise/phare-tripo/`. Vu dans
  l'onglet Retouche du labo et en 3v3 local. **Il glisse** (`glide`, entrée `Arcaniste_Phare` de
  `MODEL_MOTIONS`) : le trot du Moulin, essayé puis jugé ridicule, est abandonné. Allure à valider par le concepteur.
  **Projecteur tournant** (`LAMP_BEAMS`, `wornFlames.ts`) : deux faisceaux opposés et leurs taches au sol ; vus en 3v3 local (coût mesuré le 2026-12-23 : dans
  le bruit sur Mac, 8 appels de dessin par Phare ; téléphone non mesuré) ; le labo ne montre pas la tache au sol. **Bâton-lentille** (`TwilightRift/Baton_Croissant`, main droite) :
  croissant de fer et cristal bleu-violet lumineux ; images et modèle dans `tripo-out/veilleurs-braise/arme-phare/`,
  préparé par `prepare-tripo-weapon.mjs` (type `staff`, commande en tête du script). **Petits faisceaux des yeux** (`EYE_BEAMS`) et **lueur violette de la
  lentille** (`ITEM_GLOWS`, éteinte quand le bâton est dans le dos). **Cape violette du Brasero** (`CAPES`, taillée pour
  la tour ; le bâton rangé se pose par-dessus) et **tunique pourpre** (`recolor-model-hues.mjs`, commande en tête du
  script ; la version bleue reste `phare-tripo/Arcaniste_Phare.glb`, la pourpre `Arcaniste_Phare_pourpre.glb`). **Skin « Phare »** au choix dans le salon
  (camp Crépuscule) ; le Cultiste reste l'apparence « Classique ». **Ne pas lancer
  `prepare-appearance-lab.mjs` sans sauvegarde** : il efface tout `dev-models/appearance/`, dont `custom/` (modèles non
  versionnés). Reste : placement du bâton à valider (au repos il passe devant le buste ; rangé dans le dos pendant la
  Boule de feu), puis la
  production comme en tête de ce fichier (deux fichiers nouveaux : `arcaniste-2-phare.glb`, `Baton_Croissant.glb`).

- **Prêtre du Crépuscule (Bocal)** : modèle `custom:Pretre_Bocal` réparé par
  `split-soft-limbs.py` (corps d'un bloc, bras et jambes souples détachés dans la pose d'origine), puis
  `align-tripo-skeleton.mjs` (hauteur 1.7), puis `paint-ember-jar.mjs` (verre ambré tout autour, lit de braises dans
  l'embouchure, carte lumineuse) ; commandes en tête des scripts. Ancien modèle :
  `tripo-out/veilleurs-braise/bocal-tripo/Pretre_Bocal-avant-reparation.glb`. Démarche sautillante **à l'essai** (`trot.hop` de
  `MODEL_MOTIONS` ; la première, dandinante, est notée en commentaire à côté ; un bond coupé par un
  sort retombe en 0,16 s, `softLanding`),
  feu dans l'embouchure (`BODY_FIRES`), cape courte bleu-gris, **louche à braises** (`TwilightRift/Louche_Braises`, main droite,
  images et modèle dans `tripo-out/veilleurs-braise/arme-bocal/`). Les braises peintes (ventre, louche, marteau du
  Brasero) s'éteignent à la mort avec le feu. **Skin « Bocal »** au salon ; le Chaman reste « Classique ». Vu dans le labo et en 3v3
  local ; allure à valider par le concepteur, téléphone non mesuré. La copie de l'arme servie par le labo est réduite
  à la main (textures 1024 en webp, comme `writeOptimized` de `prepare-appearance-lab.mjs`).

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

**Skins du Gardien, questions ouvertes**
- Les retouches des bras de `Jog_Fwd_Loop` ont été faites pour l'ancien trot du Brasero (avant la marche lourde).
- Ombre des flammes inscrite dans la carte d'ombres, pas encore vue à l'écran au soleil.
- Feux et yeux du Brasero éteints en fondu à sa mort (`setLit`), rallumés s'il revient : pas encore vu en jeu.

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
