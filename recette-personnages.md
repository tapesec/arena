# Recette d'un personnage — Twilight Rift

La marche à suivre complète, de l'idée au personnage en jeu, telle qu'elle a servi pour les Ombres et les Nuées
(2026-12-23 et 24). Le **style** est dans `direction-artistique.md`, les **effets de sorts** dans
`direction-artistique-sorts.md` ; ici, la **méthode**. À tenir à jour à chaque personnage.

## 1. Ce que l'image doit déjà avoir

La caméra du jeu regarde d'en haut (46° de la verticale), de loin. Un personnage se juge donc à cette vue.

- **Exagérer la silhouette de la classe**, pas la même pour tous : Arcaniste grand, mince, élancé ; Gardien en
  triangle, larges épaules ; Prêtre rond et trapu, ou très droit. Coiffe, mains et armes environ 40 % plus grosses.
- **Une grande idée par personnage**, lisible d'en haut (la lune dans le dos, le planétaire, la crête). Peu de détails.
- **Une couleur de lumière par classe** chez les Ombres ; des cheveux de nuage, en une masse pleine, chez les Nuées.
- Pas de cape ni de chose qui pend ou flotte dans l'image : une cape, une lune, une flamme se font **en code**.
- **L'arme est une image à part**, bâton bien droit et vertical.

## 2. L'image propre (ElevenLabs)

1. Partir de la planche validée : découper le personnage, l'envoyer en référence.
2. `creative_edit_image`, modèle `gpt-image-2.5-sunburst` (environ 430 crédits, 675 avec deux références). Demander :
   même personnage, vue de face à hauteur des yeux, pose en A, **mains vides et ouvertes**, jambes un peu écartées,
   lumière plate, fond uni, aucun texte, aucun objet dans le dos.
3. Si le PNG a de la transparence, l'aplatir sur du blanc (seuil alpha 200) : sinon Tripo voit du noir.
4. Recadrer en carré de 1024. **Vérifier les proportions ici** : après, il est trop tard.

## 3. Le modèle (Tripo Studio)

- `image_to_model` : famille `hd`, `v3.1-20260211`, texture oui, PBR non, `delight` oui, 12 000 faces pour un
  personnage, 3 000 à 6 000 pour une arme.
- `rig_model` : `biped`, spécification `unreal`. Puis export GLB, texture 1024 ou 2048 (plus nette une fois peinte).
- Tout ranger dans `~/devProject/tripo-out/<travail>/`.

```sh
node scripts/decode-meshopt.mjs rig.glb decode.glb
node scripts/align-tripo-skeleton.mjs decode.glb \
  packages/client/public/dev-models/appearance/custom/Arcaniste_DA.glb aligne.glb <hauteur> clean-arms
```

Hauteurs, coiffe comprise : Arcaniste d'Ombre 2,05 à 2,1 m ; Arcaniste des Nuées 2,4 m (dont 0,65 m de cheveux) ;
Gardiens 2,25 à 2,3 m ; Prêtre à la lune 1,72 m. `clean-arms` : sans lui, les pans du manteau suivent les mains.
Regarder ensuite le modèle sous toutes ses faces, de dessus aussi.

## 4. L'arme

```sh
node scripts/prepare-tripo-weapon.mjs tripo.glb sortie.glb <hammer|shield|staff|ladle> <taille> [options]
```

- `haft` : redresse le **manche** quand une tête de travers fait pencher l'ensemble. `grip=` : où est la main.
- `stretch=A:B:F` : allonge une partie du manche. Une arme doit **dépasser** du personnage : trop courte, elle disparaît.
- `depth=` : épaisseur d'un bouclier (Tripo le fait deux fois trop épais).
- `noglow` : l'or et le bois ne sont pas des braises, rien ne brille.
- `turning=H` : ce qui est au-dessus de cette part de la hauteur devient une pièce qui **tourne** (`TURNING_HEADS`).

## 5. La lumière peinte dans la texture

Dans cet ordre, toujours depuis l'original **non peint** (gardé dans `tripo-out/avant-peinture/`, armes dans `armes/`) :

1. Lumière propre (Ombres) : `node scripts/paint-shadow-glow.mjs aligne.glb out.glb <teinte min> <teinte max> […]`.
   Ce qui est sous un bord de chapeau ou dans une capuche ne se voit pas : `brim=`, `band=`, `tip=` la mettent dessus.
2. Contraste : `node scripts/paint-light.mjs out.glb final.glb` (armes : `size=512 feet=0.85 head=1.15`). Creux sombres
   et froids, arêtes claires, tête plus claire que les pieds. Ne coûte rien à l'affichage.

## 6. L'entrée dans le jeu

1. Fichiers dans `packages/client/public/dev-models/appearance/custom/` et `…/weapons/TwilightRift/` (hors git).
2. `CUSTOM_MODELS` (`game/appearance.ts`), l'arme dans `appearanceCatalog.json`, `mounts` (la prise) et `variants` (une
   apparence par classe et par camp) dans `game/appearances.json`. Il n'y a plus de choix de skin dans le salon.
3. `npm run build-appearances`.
4. La vignette du salon : `public/cards/<classe>-<camp>.webp` (432×592) et `-buste.webp` (300×354, téléphone).

Un personnage ne reçoit que les animations que sa classe joue (`classClips` dans `characterAssets.ts`) : un nouveau geste passe par
`CLASS_ANIMATIONS` ou par le réglage du labo, sinon il manque en jeu (test « animation catalog »).

**Le visage vers le haut** est automatique (`lookUp.ts`) : buste +6°, tête +14° de plus.

### Un manche tient dans une main

- Manche de **5 à 6 cm** (8 au plus pour une grosse main), et long : Tripo les fait presque toujours deux fois trop épais.
  `scripts/reshape-weapon.mjs <arme> <sortie>` affiche les largeurs ; `thin=A:B:F` affine, `longer=A:B:M` allonge, sans
  toucher à la texture peinte. Tout le manche d'un coup, pas seulement la poignée. Modèles d'avant : `tripo-out/avant-affinage/`.
- Placement : le manche passe **dans** le poing, entre le pouce et les doigts. À vérifier de près et de deux côtés dans
  l'onglet Placement ; le chiffre d'un autre personnage n'est qu'un départ (la main du Gardien des Nuées est bien plus grosse).
- Une arme allongée déplace ce qui brille à son bout : reprendre `ITEM_GLOWS` (`wornLights.ts`).

- Une main clouée à côté d'un corps trapu qui se balance étire le bras (il semble déboîté) : `follow` dans `staffCarry.ts`
  la fait suivre l'épaule.
- Éclairer une seule partie d'une arme : `scripts/split-part.mjs` en fait un maillage à part (le soleil de la crosse,
  `pendant`). Modèle d'avant : `tripo-out/avant-etoile/`. À relancer après une retouche de l'arme.

### Nuages vivants (peuple des Nuées)

`scripts/cloud-hair-bones.mjs` en **dernier**, sur le modèle peint : trois os dans la masse de cheveux (ou la barbe) et une
carte de lumière. Le mouvement, la lumière et les éclats sont dans `cloudSway.ts` (`CLOUD_SWAYS`). Repeindre un personnage :
repartir du modèle sans os (`tripo-out/avant-os-nuages/`), puis relancer le script.

## 6 bis. Un personnage sur une monture

Exemple : le Prêtre des Nuées, en amazone sur son âne. **Trois modèles séparés** : la monture, le cavalier, l'arme. Seule
l'apparence change : même vitesse, même zone touchée que les autres.

1. **Images** (à partir de la planche choisie) : la monture seule, de trois quarts, les quatre pattes bien séparées ; le
   cavalier **déjà assis** (demander « cuisses à l'horizontale, genoux pliés » : sinon l'image le montre debout), bras écartés,
   mains vides ; l'arme seule, verticale.
2. **Monture** : `rig_model` en `quadruped`. Tripo s'est trompé d'os (une patte arrière prise pour la queue) :
   `scripts/rig-mount.mjs` ne garde que ses poids de tête, d'oreilles et de queue et refait les pattes selon leur place. Ces
   places sont écrites pour l'âne : à revoir pour un autre animal. Le script allège aussi le modèle (8 000 triangles).
3. **Cavalier** : `rig_model` en `biped`, puis `scripts/seat-rider.mjs … turn=0` (poids des jambes au bassin), puis
   `align-tripo-skeleton.mjs` **sans** `clean-arms` si les manches se trouent. **Ne pas tordre le maillage** pour que le
   buste regarde devant (`turn=45`) : la barbe et la robe se vrillaient. Le cavalier est assis de biais d'un bloc
   (`turn` dans `MOUNTS`), et le haut du dos, le cou et la tête reviennent vers l'avant (`LOOK_UPS`).
   - **Mains modélisées paume vers l'avant** (bras ouverts) : option `level-hands`, sinon les doigts se plient de travers
     et le pouce se tord. Le script affiche de combien il les a tournées ; près de 0, elle ne sert à rien.
   - **Barbe** (`cloud-hair-bones.mjs`) : elle suit le cou d'un bloc (`whole`), s'arrête aux genoux et ses bords sont
     adoucis (`eased`), sinon elle entraîne la robe.
4. **En jeu** : `MOUNT_FILES` (`mountFiles.ts`), `MOUNTS` (`mount.ts` : place de la selle, petit soleil, auréole),
   `steady: true` dans `STAFF_CARRIES`. Le pas et le galop sont calculés d'après la vitesse
   réelle (`mountGait.ts`) ; à la mort, la monture se couche et le cavalier s'affaisse sur elle.

## 6 ter. Les mains, à vérifier sur chaque modèle

Tripo se trompe souvent sur les os des mains, et rien ne le signale. Les regarder **en gros plan, arme en main**, avant de
livrer. Dans nos poses, bras en croix, la paume est vers le sol et l'index devant l'auriculaire.

- **Main tournée d'un quart de tour** (paume vers l'avant) : `align-tripo-skeleton.mjs … level-hands` ; sur un modèle déjà
  fini dont l'autre main est bonne, `scripts/level-hand.mjs`.
- **Os de la main n'importe où** (poignet au milieu de l'avant-bras, doigts emmêlés) sur un personnage qui ne lâche jamais
  ses armes : `scripts/gauntlet-fists.mjs` (le Gardien des Nuées). Places relevées sur des rendus du modèle décodé ; il
  referme les doigts autour d'un manche et fait de chaque main un seul bloc. Puis alignement avec `level-hands`.
- **Bouclier** : si une poignée est modélisée au dos, le poing vient dessus.
- **Main libre** : entrouverte au repos et en déplacement pour qui porte un grand bâton (`staffCarry.ts`), le coude un peu
  plié (`animationEdits.json`) : poing serré et bras droit font raide.

## 7. L'arme ne traverse jamais le corps

- **Bâton plus grand que le personnage** : une entrée dans `STAFF_CARRIES` (`staffCarry.ts`) place la main et la
  direction du bâton au repos, en déplacement, et pour les pas de côté. `side: "l"` pour un bâton en main gauche.
- **Pendant un sort** : `stow` (dans le dos, l'Arcaniste lance de la main du bâton) ou `casting` (il reste planté,
  l'autre main lance). La main qui le tient garde le poing du repos dans toutes ces animations (les sorts l'ouvrent).
- **Gaucher** : `LEFT_HANDED` (`mirrorClips.ts`) retourne les gestes des sorts, l'attaque de base part de la main droite.
- **Marteau et bouclier** : poignets retouchés dans `animationEdits.json` ; au repos le marteau est parallèle au sol.
- **Mesurer** la distance entre l'arme et le corps sur **tous** les déplacements et les sorts, pas seulement le repos.
  Viser plus de 0 partout ; 2 à 5 cm dans un pan de manteau sur un pas de côté ne se voient pas.

## 8. Ce qui se vérifie en jeu

Repos, course, pas de côté, chaque sort, attaque de base, de face, de dos et à la caméra du jeu ; de jour et de nuit ;
à côté des autres personnages pour la taille ; au salon. Puis types, tests, revue par un agent, documentation.

## Exemples

| Personnage | Hauteur | Lumière propre | Arme |
|---|---|---|---|
| Prêtre d'Ombre à la lune | 1.72 | `130 185 from=0.72 full=0.86 gain=0.55` | `staff 1.95 grip=0.5 haft noglow` |
| Arcaniste des Nuées | 2.4 | aucune | `staff 2.25 grip=0.45 haft noglow turning=0.705` |
| Prêtre des Nuées | 1.5 assis, âne à l'échelle 1.7 | aucune | `staff 1.9 grip=0.45 haft noglow` |
| Gardien des Nuées | 2.3 | aucune | `hammer 1.2 grip=0.22 haft noglow`, `shield 1.05 depth=0.13 noglow` |

Pour les Ombres précédentes (chapeau, capuche, crête), les réglages sont dans `direction-artistique.md`.
