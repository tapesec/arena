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
2. `CUSTOM_MODELS` (`game/appearance.ts`), l'arme dans `appearanceCatalog.json`, `mounts` (la prise) et `skins` dans
   `game/appearances.json`, les noms `skin.<classe>.<id>` dans `i18n/fr.ts` et `en.ts`.
3. `npm run build-appearances`.

**Le visage vers le haut** est automatique (`lookUp.ts`) : buste +6°, tête +14° de plus.

## 7. L'arme ne traverse jamais le corps

- **Bâton plus grand que le personnage** : une entrée dans `STAFF_CARRIES` (`staffCarry.ts`) place la main et la
  direction du bâton au repos, en déplacement, et pour les pas de côté. `side: "l"` pour un bâton en main gauche.
- **Pendant un sort** : `stow` (dans le dos, l'Arcaniste lance de la main du bâton) ou `casting` (il reste planté,
  l'autre main lance).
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
| Gardien des Nuées | 2.3 | aucune | `hammer 1.2 grip=0.22 haft noglow`, `shield 1.05 depth=0.13 noglow` |

Pour les Ombres précédentes (chapeau, capuche, crête), les réglages sont dans `direction-artistique.md`.
