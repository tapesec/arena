# Recette d'un personnage — Twilight Rift

La marche à suivre complète, de l'idée au personnage en jeu, telle qu'elle a servi pour les Ombres et les Nuées
(2026-12-23 et 24). Le **style** est dans `direction-artistique.md`, les **effets de sorts** dans
`direction-artistique-sorts.md`, les **compétences, bots et équilibrage** dans `recette-classes.md` ; ici, la **méthode**. À tenir à jour à chaque personnage.

## L'essentiel

1. **Une silhouette exagérée selon la classe**, pensée pour la caméra du jeu (§ 1).
2. **Une grande idée et une couleur de lumière**, visibles d'en haut (§ 1).
3. **Une image propre** : de face, pose en A, mains vides, arme à part (§ 2).
4. **Des mains justes** : l'erreur la plus fréquente de Tripo (§ 6 ter).
5. **La lumière peinte dans la texture** : creux sombres, arêtes claires, tête plus claire que les pieds (§ 5).
6. **Le visage tourné vers le haut** : automatique en jeu (§ 6).
7. **Des poses adaptées à ce modèle** : ni bras ni arme dans le corps, dans aucune animation (§ 7).
8. **Une arme longue au manche fin**, tenue dans le poing (§ 4 et 6).
9. **Des sorts qui partent d'un endroit à lui** : sa lune, sa crosse, la corne de sa monture (§ 6 quater).
10. **Jugé en jeu**, à la taille réelle, de jour, de nuit, à côté des autres (§ 8).

**Trois points d'arrêt.** On ne passe à la suite que si c'est bon, car corriger après coûte beaucoup plus cher :

| Arrêt | On vérifie |
|---|---|
| Avant Tripo | L'image réduite à 100 px de haut : classe et camp reconnus ? proportions bonnes ? mains vides ? vide entre bras et corps ? |
| Avant de peindre | Le modèle aligné, de face, de dos, de dessus : ni trou, ni main tournée, ni vêtement qui suit les mains |
| Avant de livrer | La liste du § 8, en entier |

## 1. Ce que l'image doit déjà avoir

La caméra du jeu regarde d'en haut (46° de la verticale), de loin. Un personnage se juge donc à cette vue.

- **Exagérer la silhouette de la classe**, pas la même pour tous. Grosse tête et larges épaules partout tasseraient tout le
  monde : l'Arcaniste trapu a été refusé. On choisit **une ou deux** zones à grossir, le reste reste simple.

  | Classe | On grossit | On garde fin | Repères des modèles en jeu |
  |---|---|---|---|
  | Gardien | épaules, avant-bras, mains, arme | taille | écart des épaules 27 à 31 % de la hauteur |
  | Arcaniste | coiffe (chapeau, cheveux), bas du manteau, bâton | épaules, taille | épaules 10 à 12 % ; coiffe large de 27 à 41 % |
  | Prêtre | tête, col, mains | jambes, courtes | épaules jusqu'à 46 % ; hanches à 31 % de la hauteur |
  | Lame | cheveux ou coiffe, armes (deux) | taille, bras, jambes | Aube 2,02 m (porcelaine), Crépuscule 2 m ; voir `direction-artistique.md` |
  | Barde | à refaire dans ce style | | ancien modèle : épaules 21 à 25 %, tête large de 24 % |

  (Épaules : distance entre les deux articulations, sans l'armure. Mesuré le 2026-12-24.)
- **Mains et armes** plus grosses que nature pour tous, d'environ 40 %.
- **Une grande idée par personnage**, lisible d'en haut (la lune dans le dos, le planétaire, la crête). Peu de détails.
- **Trois ou quatre couleurs**, et du contraste avec le **sable clair** de l'arène comme avec la nuit.
- **Une couleur de lumière par classe** chez les Ombres ; des cheveux de nuage, en une masse pleine, chez les Nuées. Ce qui
  brille se voit **d'en haut** : rien sous un bord de chapeau ni au fond d'une capuche.
- **Pas de jumeau** : posé à côté du même rôle dans l'autre camp et des autres classes du sien, on ne le confond pas.
- Pas de cape ni de chose qui pend ou flotte dans l'image : une cape, une lune, une flamme se font **en code**.
- **L'arme est une image à part**, bâton bien droit et vertical.
- **Partir de deux ou trois propositions** sur une même planche et faire choisir le concepteur avant de modéliser.

## 2. L'image propre (ElevenLabs)

1. Partir de la planche validée : découper le personnage, l'envoyer en référence.
2. `creative_edit_image`, modèle `gpt-image-2.5-sunburst` (environ 430 crédits, 675 avec deux références). Demander :
   même personnage, vue de face à hauteur des yeux, pose en A, **mains vides et ouvertes**, jambes un peu écartées,
   lumière plate, fond uni, aucun texte, aucun objet dans le dos.
3. Si le PNG a de la transparence, l'aplatir sur du blanc (seuil alpha 200) : sinon Tripo voit du noir.
4. Recadrer en carré de 1024. **Vérifier les proportions ici** : après, il est trop tard.

**Consigne qui a marché** (en anglais ; remplacer ce qui est entre crochets) :

> Redraw this exact character as a clean model sheet for 3D modelling, same design, same colours, same hand-painted stylized
> look: [description, silhouette of the class]. CHANGES: remove [the weapon and whatever floats or hangs] completely; both hands
> are empty and relaxed. Pose: standing straight, facing the viewer exactly from the front, symmetrical A-pose, arms straight
> and held 40 degrees away from the body with a clear gap between arms and body, legs slightly apart with a clear gap between
> them. The face is tilted slightly up. Proportions exaggerated to read from above: [the one or two areas of the class]. Few
> details, big simple shapes, flat even light, matte. Whole body visible with margins, plain light grey background, no shadow,
> no text, one character only.

- Pour changer la **carrure** en gardant le personnage : deux références, la première pour le dessin, la seconde pour les
  proportions, en le disant clairement (« The second image only gives the body proportions and the pose »).
- Ce qui doit rester se dit aussi (« Keep EXACTLY the same hairstyle ») : sinon le modèle d'image le réinvente.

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

**Les pieds** : Tripo les pose à plat, ou presque (talon de la Mirage en l'air : `toes-up=6`, à juger de côté, talon et pointe à la même hauteur) ; c'était notre alignement qui relevait les pointes (jusqu'à 30°) et roulait les pieds. Corrigé dans `align-tripo-skeleton.mjs` le 2026-12-30 : un modèle aligné depuis
n'a pas besoin de `FOOT_TURNS` (`levelFeet.ts`), qui redresse ceux d'avant en jeu. En réaligner un : retirer son entrée.

## 4. L'arme

```sh
node scripts/prepare-tripo-weapon.mjs tripo.glb sortie.glb <hammer|shield|staff> <taille> [options]
```

- `haft` : redresse le **manche** quand une tête de travers fait pencher l'ensemble. `grip=` : où est la main.
- `stretch=A:B:F` : allonge une partie du manche. Une arme doit **dépasser** du personnage : trop courte, elle disparaît.
- **Longueurs finales** en jeu, par rapport au personnage : bâton 95 à 125 %, masse ou marteau 65 à 80 %, bouclier 40 à 45 %
  (de large ou de haut). La tête de l'arme est grosse, le manche fin.
- `depth=` : épaisseur d'un bouclier (Tripo le fait deux fois trop épais).
- `noglow` : l'or et le bois ne sont pas des braises, rien ne brille.
- **Épée** : `staff <taille> grip=0.13 haft noglow`, puis `scripts/flatten-blade.mjs` (Tripo fait la lame aussi épaisse que large).
- `turning=H` : ce qui est au-dessus de cette part de la hauteur devient une pièce qui **tourne** (`TURNING_HEADS`).

### Une arme faite dans Blender, sans Tripo (les Tireurs, 2026-12-30)

Pour un objet aux formes simples : `scripts/build-marksman-gear.py`, `build-digger-gear.py` et `build-siege-gear.py` (baliste, wagonnet, piège), tous trois sur `gear_shapes.py` (Blender sans fenêtre, 10 s, usage en tête du fichier). Chaque forme est tracée **en pixels sur le dessin**, qui est ensuite projeté
sur elle, devant et derrière : elle garde la peinture. 600 à 1 500 triangles, 40 à 90 Ko, manche et prise justes du premier coup. Demander un dessin bien de face, objets séparés, fond gris uni.
Les trous de l'objet, où le gris se voit, se notent dans `HOLES`, sinon du gris bave sur les bords.
Ce qui se porte sur le corps (voiles, fioles) : `scripts/assemble-marksman-gear.mjs` réunit les pièces dans le repère de l'os (placement à zéro dans `mounts`), chacune un nœud qui bouge seul.
Dans le catalogue, une arme va dans `weapons`, le reste dans `accessories`.

### Une arme à deux mains, bras de Tripo trop gros (Jabal, 2026-12-30)

Tenue d'une seule main, la pioche traversait la tête et les cuisses. `mountPickaxe` (`marksmanGear.ts`) tient l'arme devant le buste, l'autre main posée sur le manche, au repos et à la course ; pendant les coups, l'animation reprend la main.
Régler `PICK_CARRY` (place du poignet depuis le milieu des épaules, en mètres, et direction de l'arme) puis relancer `check-character.mjs` : 10 cm plus haut et 6 cm plus en avant, et les défauts sont passés de 12 à 6.

### Un tireur : il tire par-dessus sa course (2026-12-30)

- `MODEL_SHOTS` (`shotGesture.ts`) : pour l'attaque de base et chaque compétence, l'animation, le bras qui tire et l'instant du tir. Seuls le bras et le buste jouent, les jambes courent toujours. Dans `CLASS_ANIMATIONS`, ces compétences valent `""`.
- `ringerGear.ts` : le livre de Tolla posé sur la main gauche ouverte, paume vers le haut (`mountGrimoire` : le bras est placé par code, les doigts reprennent leur pose de repos, droits), et sa baguette (`mountWand`), dont le bout sert de départ à ses sorts.
- `marksmanGear.ts` : les armes à feu pointent vers la cible (`mountGuns`) ; la fronde tourne en course puis se balance à l'arrêt (`mountSling`, réglages `WHIRL`, `LET_GO`, `DAMPING`) ; voiles et fioles suivent la course (`mountSway`). Le Nightrunner porte son tromblon à deux mains, en travers du torse, à l'arrêt comme en course (`CARRY`, `CARRIES`) ; il ne le lâche de la main gauche que pour l'arbalète, le grappin et le fumigène, projeté en l'air, en roulade ou mort. Une pose posée par code sur une allure se juge dans **toutes** les directions (`poses.jpg`) : le buste y tourne de plus d'un quart de tour.
- **Voir le mouvement** : `node scripts/check-character.mjs <classe> <1|2> film=1` filme course, tirs et arrêts (`film.mp4`, `film.jpg`). Les planches ne montrent que le pire instant de chaque pose.

## 4 bis. Un objet posé au sol (les idoles du Gardien, 2026-12-30)

Une image de concept de trois quarts, un objet par image, suffit : `image_to_model` directement (HD v3.1, 8 000 faces, `delight`), export GLB en texture 1024. Puis
`decode-meshopt.mjs`, `paint-light.mjs`, et `node scripts/prepare-prop.mjs <peint>.glb <sortie>.glb glow=0.3` : tourne la face vers +z (Tripo la met vers +x) et donne un peu de lumière propre pour la
nuit. En jeu : `CharacterAssets.prop` (contour et ombre comme un personnage), **et ajouter le fichier à `productionModels()`** (`productionAssets.ts`), sinon il n'est jamais publié et l'objet est invisible en ligne. Environ 400 Ko. Penser à la vue de dessus : un visage sous une coiffure doit se pencher en arrière. Si la face regarde un peu de côté, `turn=<degrés>` (22 pour la boule d'ombre).

## 5. La lumière peinte dans la texture

Dans cet ordre, toujours depuis l'original **non peint** (gardé dans `tripo-out/avant-peinture/`, armes dans `armes/`) :

1. Lumière propre (Ombres) : `node scripts/paint-shadow-glow.mjs aligne.glb out.glb <teinte min> <teinte max> […]`.
   Ce qui est sous un bord de chapeau ou dans une capuche ne se voit pas : `brim=`, `band=`, `tip=` la mettent dessus.
2. Contraste : `node scripts/paint-light.mjs out.glb final.glb` (armes : `size=512 feet=0.85 head=1.15`). Creux sombres
   et froids, arêtes claires, tête plus claire que les pieds. Ne coûte rien à l'affichage.
3. Une peau d'une autre teinte (Tolla au vert jade de Knave) : `recolor-model-hues.mjs peint.glb out.glb "72-168=#589168" glow` ; `glow` recolore aussi la lumière propre, sauf les yeux. Le vert des Nightrunners et de Tolla : teinte 136°, médiane 98, 160, 115.
4. Peau fluo (essayée sur Tolla et Knave le 2026-12-30, puis **retirée** : « encore trop fluo » pour le concepteur ; à ne reprendre qu'à sa demande) : `node scripts/paint-fluo-skin.mjs peint.glb fluo.glb <teinte min> <teinte max>`, en dernier. La peau est reconnue à sa teinte, recolorée
   du vert profond au vert-jaune selon sa lumière, et éclaire par elle-même : la lumière orange de l'arène ne la ternit plus. `gain=` règle l'éclat (0,5 : au-dessus, « un poil trop fluo »), `curve=` garde le relief,
   `eye=x:y:z:rayon` peint un œil jaune pâle dans une orbite sombre (un œil vert s'y perd). Tolla : `75 160 eye=-0.057:1.225:0.177:0.02 eye=0.061:1.2245:0.177:0.02`, depuis `sonneuse-peint-2.glb` ; Knave : `85 175`, depuis `nightrunner-peint.glb`.

**Ne pas repeindre un fichier déjà peint** : le contraste s'ajoute à lui-même. Garder une copie à chaque étape. Ordre complet :

1. `decode-meshopt.mjs` ;
2. au besoin `gauntlet-fists.mjs` (mains, § 6 ter) ou `seat-rider.mjs` (cavalier, § 6 bis) ;
3. `align-tripo-skeleton.mjs`, avec `clean-arms` et `level-hands` s'il le faut ;
4. lumière propre, puis contraste, puis peau fluo s'il y a lieu ;
5. `cloud-hair-bones.mjs` en dernier.

`level-hand.mjs` ne sert qu'à rattraper un modèle déjà fini.

**Visage du Gardien de l'Aube** : `node scripts/paint-guardian-face.mjs <fini>.glb <non peint>.glb <sortie>.glb`, tout à la fin (mèches,
sourcils, yeux, nez, peints selon la place sur le modèle). Avant/après dans `tripo-out/gardien-aube/visage/` ; toujours repartir de
`Nuee_Gardien-avant.glb`. Puis `npm run build-appearances` : le jeu charge `models/appearances/`, pas le fichier de l'éditeur.

**Luminosité en jeu** : `brightness` dans `appearances.json` (1 à 1,15 pour les Nuées, 1,2 à 1,7 pour les Ombres, plus
sombres). À régler de jour **et** de nuit, à côté des autres.

## 6. L'entrée dans le jeu

1. Fichiers dans `packages/client/public/dev-models/appearance/custom/` et `…/weapons/TwilightRift/` (hors git).
2. `CUSTOM_MODELS` (`game/appearance.ts`), l'arme dans `appearanceCatalog.json`, `mounts` (la prise) et `variants` (une
   apparence par classe et par camp) dans `game/appearances.json`. Il n'y a plus de choix de skin dans le salon.
3. `npm run build-appearances`.
4. La vignette du salon : `public/pictures/cards/<classe>-<camp>.webp` (432×592) et `-buste.webp` (300×354, téléphone).

Un personnage ne reçoit que les animations que sa classe joue (`classClips` dans `characterAssets.ts`) : un nouveau geste passe par
`CLASS_ANIMATIONS` ou par le réglage du labo, sinon il manque en jeu (test « animation catalog »).
Un clip du catalogue qui n'a encore jamais servi doit aussi entrer dans les fichiers du jeu : `node scripts/build-assets.mjs --animations`,
puis `deploy-assets` à la publication. Aucun test ne le signale : regarder le geste en jeu.

**Le visage vers le haut** est automatique au repos et en déplacement (`lookUp.ts`) : buste +6°, tête +14° de plus, les bras gardant leur angle.
`LOOK_UPS` pour un modèle qui en demande plus (24° pour la tête de l'ermite, basse sur sa barbe), et `always: true` pour l'avoir aussi pendant les sorts.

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
4. **En jeu** : `MOUNT_FILES` (`mountFiles.ts`), `MOUNTS` (`mount.ts` : place de la selle, corne, yeux, auréole),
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

## 6 quater. D'où partent ses sorts

Un sort qui sort d'une main vide est le même pour tous. Donner au personnage **sa** source, visible d'en haut, qui réagit
pendant l'incantation (couleur, taille, lumière) puis lance : la lune du Prêtre d'Ombre, le soleil de la crosse et la corne de
l'âne pour l'ermite, le planétaire qui s'emballe. Lire `direction-artistique-sorts.md` avant. L'effet montre le sort, il n'en
change ni la durée ni la portée.

## 7. L'arme ne traverse jamais le corps

Les animations sont communes à la classe et faites pour un corps moyen : un corps large, un manteau évasé ou un grand bâton
les met en défaut. On **adapte la pose au modèle**, dans cet ordre :


- **Bâton plus grand que le personnage** : une entrée dans `STAFF_CARRIES` (`staffCarry.ts`) place la main et la
  direction du bâton au repos, en déplacement, et pour les pas de côté. `side: "l"` pour un bâton en main gauche.
- **Nom de l'arme** : seule une arme nommée « Baton », « Staff » ou « Scythe » peut se ranger dans le dos (`STOWED_ITEMS`).
- **Pendant un sort** : `stow` (dans le dos, l'Arcaniste lance de la main du bâton) ou `casting` (il reste planté,
  l'autre main lance). La main qui le tient garde le poing du repos dans toutes ces animations (les sorts l'ouvrent).
- **Gaucher** : `LEFT_HANDED` (`mirrorClips.ts`) retourne les gestes des sorts, l'attaque de base part de la main droite.
- **Mains qui tiennent** : `heldItems.ts` garde le poing du repos sur une arme dans toutes les animations (sauf un bâton qui se range dans le dos), et le poignet du
  bouclier dans celles qui le tordent (`BENT`). Rien à régler par personnage ; la pose de repos doit donc être bonne.
- **Deux armes** : les animations n'ont qu'une épée, la main gauche y est ouverte. `closeLeftHand` (`pairedBlades.ts`) lui donne le
  poing de la droite, et `aimOf` fait pivoter les armes dans le poing hors des coups (sinon elles traversent un grand chapeau).
- **Longue queue-de-cheval** : `scripts/ponytail-bones.mjs` en dernier (os le long de la mèche), réglages dans `HAIR_SWAYS` (`hairSway.ts`). Le bout que Tripo a collé au dos est reconnu à sa couleur (`lock`) : vérifier qu'aucun point ne reste tenu par la tête ou le corps.
- **Marteau et bouclier** : poignets retouchés dans `animationEdits.json` ; au repos le marteau est parallèle au sol.
- **Bras dans un corps large** : `armSpread` (`appearances.json`) écarte les bras au repos et en déplacement, pas pendant
  les sorts ni les coups (là, l'onglet Retouche) ; 0 si le modèle est déjà bon. Trop écartés, ils font raides.
- **Une seule animation qui cloche** : l'onglet Retouche de `animation-lab.html`, image par image, pour ce modèle seulement.
- **Une démarche ridicule** se voit à la course : la regarder de face et de haut avant tout le reste.
- **Mesurer**, sur toutes les animations et pas seulement au repos : `node scripts/check-character.mjs <classe> <1|2>`
  (1 : Aube, 2 : Crépuscule), avec `npm run dev:client` lancé, après `npm run build-appearances`. Une demi-minute à une
  minute par personnage ; `all` les fait tous. Dans `~/devProject/tripo-out/controles/<classe>-<camp>/` :
  `poses.jpg` (chaque animation à son pire moment, avec un gros plan du défaut), `tour.jpg` (toutes ses faces, les deux
  mains, la taille en jeu) et `rapport.md` (de combien l'arme ou l'avant-bras entre dans le corps ; les poses rares à part).
  - Rouge à partir de 6 cm, jaune à partir de 3 cm. **Le chiffre dit où regarder, l'image décide** : une main posée sous
    une manche ou un drapé compte, sans se voir ; une épée dans la tête à la course se voit toujours.
  - `membres.jpg` (s'il y a lieu) : coude ou genou replié, poignet cassé ou vrillé, main ouverte sur son arme, bouclier
    traversé par le bras qui le tient. À regarder seulement : beaucoup de poignets très tournés passent bien à l'image.
  - Il ne mesure pas les passages d'une animation à l'autre, la forme des doigts, le tissu étiré ni l'allure.

## 8. Ce qui se vérifie en jeu

- [ ] **Reconnu en une seconde** à la caméra du jeu : classe, camp, et pas confondu avec un autre.
- [ ] `check-character.mjs` (§ 7) : chaque ligne rouge est corrigée, ou acceptée après avoir regardé l'image.
- [ ] Repos, course, pas de côté, recul, chaque sort, attaque de base, garde, mort : rien ne traverse, rien ne s'étire.
- [ ] Les deux mains en gros plan, arme en main, de deux côtés.
- [ ] Le visage visible d'en haut.
- [ ] **Les semelles à plat**, de face et de côté (voir § 3, « Les pieds »).
- [ ] La salle d'attente du 3v3 : son geste (`hud/lobby/salutes.ts`), puis ses images : `node scripts/shoot-fighters.mjs`, vérifier
      le cadre du visage dans `fighters.json`, `node scripts/pack-interface.mjs`.
- [ ] De jour et de nuit, sur le sable et dans l'ombre des murs.
- [ ] La taille, à côté des cinq autres. Elle ne change que l'apparence, jamais les règles.
- [ ] Les lumières faites en code (`ITEM_GLOWS`, lune, nuage, monture) s'éteignent à la mort, celle de l'arme aussi quand elle
      est rangée. La lumière peinte dans la texture, elle, reste.
- [ ] Le salon, sur ordinateur et sur téléphone (vignette et buste).
- [ ] Le poids : environ 12 000 triangles et une texture de 1024 (2048 si le visage le demande) ; une arme, 6 000 au plus.
- [ ] Types, tests, revue par un agent, `npm run assets:push`, documentation. En production, `npm run deploy-assets`
      puis le commit de `assets-manifest.json`, **avant** de fusionner, avec l'accord du concepteur.

## Les erreurs déjà faites

| Ce qu'on voit | La cause | Ce qu'on fait |
|---|---|---|
| Le personnage paraît tassé, sans allure | mêmes proportions exagérées pour tous | § 1, une ou deux zones par classe |
| Doigts tordus, pouce à l'envers | os de la main mal placés par Tripo | § 6 ter |
| Le manteau suit les mains | poids des bras sur le tissu | `clean-arms` (§ 3) |
| Barbe ou robe vrillée | maillage tordu pour tourner le buste | tourner les os, pas le maillage (§ 6 bis) |
| Épaule déboîtée | main clouée, corps qui se balance | `follow` (§ 6) |
| Lumière invisible en jeu | sous un bord ou dans une capuche | `brim=`, `band=`, `tip=` (§ 5) |
| Arme qui disparaît | trop courte ou cachée par le corps | l'allonger, l'écarter (§ 4 et 7) |
| Bouclier ou manche trop épais | Tripo double les épaisseurs | `depth=`, `reshape-weapon.mjs` |

## Exemples

| Personnage | Hauteur | Lumière propre | Arme |
|---|---|---|---|
| Lame d'Ombre | 2.0 | `340 12 from=0.7 full=0.95 gain=0.22` | sabre `staff 1.45 grip=0.13 haft noglow`, `flatten-blade from=0.2 thick=0.024` |
| Lame de l'Aube | 2.02 | aucune | parapluies en code |
| Prêtre d'Ombre à la lune | 1.72 | `130 185 from=0.72 full=0.86 gain=0.55` | `staff 1.95 grip=0.5 haft noglow` |
| Arcaniste des Nuées | 2.4 | aucune | `staff 2.25 grip=0.45 haft noglow turning=0.705` |
| Prêtre des Nuées | 1.5 assis, âne à l'échelle 1.7 | aucune | `staff 1.9 grip=0.45 haft noglow` |
| Gardien des Nuées | 2.3 | aucune | `hammer 1.2 grip=0.22 haft noglow`, `shield 1.05 depth=0.13 noglow` |

La taille donnée est celle de la première commande : le marteau (1,54 m), la crosse (2,2 m) et le bâton noueux (2,15 m) ont
ensuite été allongés avec `reshape-weapon.mjs`.

Pour les Ombres précédentes (chapeau, capuche, crête), les réglages sont dans `direction-artistique.md`.

## Public des gradins (images peintes, pas de 3D)

La caméra du 3v3 ne tourne jamais : un spectateur est une image dans son angle, deux triangles au lieu de 3 000.
1. Une planche de référence par groupe de 2 ou 3 personnages (style des cartes de classe).
2. Une planche de poses par groupe, sur fond transparent (`gpt-image-2.5-sunburst`, 3:2, `background: transparent`, la planche de
   référence en entrée) : une colonne par personnage, trois rangées (assis calme, assis excité, debout qui acclame) ; assis sur un
   banc invisible, vus d'en haut à 40°, tournés vers la droite pour l'Aube, vers la gauche pour le Crépuscule. Décrire **une attitude
   propre à chaque figure**, sinon tous lèvent les bras pareil. Demander de larges vides : une botte qui touche le chapeau du dessous
   se sépare à la main (`CUTS` dans le script).
   De dos (`<planche>-back.png`, deux rangées : calme, acclamation) : planche de face en entrée, tournés aux trois quarts vers le
   fond, sans jambes (cachées par le banc) ; ajouter leurs noms à `BACKS` (`spectatorSeats.ts`).
3. `node scripts/pack-spectators.mjs <dossier des planches>` : découpe, met à l'échelle (les rangées du bas sont dessinées plus
   petites, le script le rattrape) et range tout dans `public/pictures/arena/spectators.webp`, `spectatorsGlow.webp` (ce qui luit) et
   `game/spectatorAtlas.json`. Un nouveau groupe s'ajoute dans `PEOPLES` du script (nom de la planche, tailles assis), puis le nombre de
   personnages du peuple change dans `PEOPLES` de `spectatorSeats.ts` (un test compare les deux).

Planches actuelles : `~/devProject/tripo-out/spectateurs/serie-4/poses/`.
