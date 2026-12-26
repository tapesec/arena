# Direction artistique des décors et de la lumière — Twilight Rift

Écrite le 2026-12-26, d'après l'arène 3v3 telle qu'elle est en ligne. **À lire avant de concevoir une nouvelle scène** ou de retoucher
l'arène, pour garder la même main. Complète `direction-artistique.md` (personnages) et `direction-artistique-sorts.md` (sorts) ;
ce que l'arène contient est décrit dans `gdd-3v3.md`, « Arène ». Les réglages cités sont dans `packages/client/src/`.

## Le principe

**Un décor peint à la main, une lumière calculée une fois, un combat qui reste la chose la plus visible.**

1. **Le combat d'abord.** Le sol est calme au centre et riche aux bords ; rien de lumineux sur le sable. Les murs sont sobres ; la richesse
   va aux piliers, portes, statues et tentures.
2. **La lumière est dans la peinture.** Ombres, arêtes claires et plis sont peints dans les textures, en aplats francs, pas calculés
   par des reliefs ou des reflets.
3. **La couleur porte le sens.** Aube à gauche : or, crème, soleils, orange. Crépuscule à droite : bleu-gris, violet, argent, lunes.
   Chaque camp est peint dans ses propres couleurs, pas teinté après coup.
4. **Un détail fort par zone**, qui raconte quelque chose (lame brisée, mosaïque, compte des victoires), plutôt que des détails partout.
5. **On ne dépense que là où la caméra regarde.** Elle ne tourne pas : ce qu'elle ne voit jamais reste simple.
6. **Tout doit être beau sur téléphone.** Les lueurs ajoutées sur ordinateur sont un plus, jamais ce qui fait tenir l'image.

## La lumière, couche par couche

Dans l'ordre où l'image se construit. Reprendre cet ordre pour une nouvelle scène.

| Couche | Ce qu'elle fait | Où |
|---|---|---|
| 1. Une seule lumière de scène | Soleil bas de fin de journée, orangé (hauteur 0,5 rad), et ciel violet froid : chaud contre froid | `game/skyHour.ts` (`KEYS`) |
| 2. Heure par moitié | La couleur éclairée est **multipliée** par une teinte : jour `[1.2, 1.45, 1.7]`, coucher 1, nuit `[0.43, 0.54, 0.8]`. Fondu de quelques mètres au milieu | `hourGrade`, `game/halfLight.ts` |
| 3. Ombres du décor précalculées | Une petite image (320 × 448, 31 Ko) : ombre du soleil aux bords doux, ciel caché au pied des murs, ombre de la grille à part, qui glisse quand elle monte | `scripts/bake-arena-light.py`, `game/arenaLight.ts` |
| 4. Ombres en direct | Les combattants seulement. Violettes et claires, jamais noires : `vec3(0.8, 0.79, 0.94)` | `game/groundPaintMaterial.ts` (`ARENA_SHADOW_FLOOR`) |
| 5. Pied des murs assombri | Les murs sont plus sombres en bas (`0.6, 0.56, 0.7`) : ils se posent sur le sol | `game/halfLight.ts` (`MODEL_CODE`) |
| 6. Le regard de l'image | Contraste autour d'un pivot sombre (0,28 à 0,18) et noirs qui tirent vers le bleu ou le violet. Dans les matériaux, sans filtre plein écran | `LOOK` |
| 7. L'arrière-plan recule | Gradins, public et tentures : saturation 0,62, lumière 0,74 | `STANDS` |
| 8. Les combattants ressortent | Ils échappent à 65 % de l'assombrissement ; liseré bleu pâle, le même pour les deux camps, dès le coucher du soleil | `CHARACTER_LIGHT` |
| 9. Les sorts éclairent | Flaques de couleur sur le sol (6 au plus) et 3 vraies lumières pour les personnages ; plus fort quand il fait sombre | `direction-artistique-sorts.md` |
| 10. Halos peints | Un disque doux autour de chaque flamme et amas de cristaux, un seul dessin pour tous. **Ordinateur seulement** | `game/arenaGlow.ts` |
| 11. Lueur des sorts | Les sorts seuls, redessinés dans une image de 270 px de haut, floutée, posée par-dessus. Force **0,8**. **Ordinateur seulement** | `game/spellGlow.ts` |

À retenir :

- **Les ombres ne sont jamais grises ni noires** : toujours tirées vers le violet ou le bleu.
- **Changer d'heure ne change pas la lumière**, seulement la teinte. Les ombres précalculées restent donc justes toute la partie.
- **Les effets de sorts ne passent pas par les couches 2, 6 et 7** : c'est ce qui les détache du décor.
- **La couleur des halos** est celle de la flamme, un peu plus rouge (`HALO_TONES`), et violet pour les cristaux.

## Peindre un décor

Les images ne viennent pas d'un générateur : elles sont peintes par des scripts (`scripts/paint-arena-*.py`, numpy), donc reproductibles
et modifiables trait par trait. Les pinceaux communs sont dans `scripts/arena_brushes.py`.

1. **Trois tons francs par matière** (sombre, moyen, clair), avec le bord net que laisse un pinceau chargé, puis un trait de lumière sur
   les crêtes : `tones()`. Les ombres d'une matière changent de teinte (pierre dorée : ombre prune), pas seulement de clarté.
2. **Peindre deux fois plus grand** que l'image livrée, puis réduire : les bords deviennent doux.
3. **Une image par famille**, tout côte à côte (pierre sculptée, auvents, tentures) : un seul matériau, donc un seul dessin une fois
   le décor fusionné.
4. **Casser la répétition** : deux tours de blocs différents qui se suivent dans n'importe quel ordre. Pour la pierre des murs, des joints doux qui
   se perdent par endroits et des blocs de teintes proches (version D, choisie par le concepteur).
5. **Le sol est une seule grande peinture**, pas une texture répétée (45 px par mètre). Aucune lumière dedans : elle vient de la couche 3.
6. **L'usure se place, elle ne se sème pas** : dalles à demi enfouies le long des murs et devant les portes, coulures sous la corniche.
7. Au-dessus de la peinture, le shader ajoute de grandes taches chaudes et froides et le pied sombre de chaque gradin
   (`STONE_PAINT`), pour que les rangées se détachent les unes des autres.

**La géométrie** des éléments peints est refaite dans le code (`game/arenaAwnings.ts`, `arenaCarvings.ts`, `arenaDrapes.ts`) et prend la place des pièces
du kit, aux mêmes endroits de la carte. Les petits éléments (pierres, lierre, cristaux, coussins) sont construits dans
`game/arenaDressing.ts`, en deux matériaux, un mat et un lumineux ; les histoires dans `game/arenaStories.ts`.

## Le public : des images, pas de la 3D

Comme la caméra ne tourne pas, un spectateur est une image dans son angle : environ 300 triangles pour toute la foule au lieu de 150 000.

- **Personne en double** dans le gradin d'en face ; plusieurs peuples, hommes, femmes et enfants, chapeaux, lunettes, accessoires.
- **Une attitude propre à chacun** (calme, assis excité, debout), sinon la foule bouge comme un seul bloc.
- **De dos dans le gradin proche**, sans jambes, cachées par le banc.
- Ce qui luit (yeux, peau des Nightrunners) est dans une seconde petite image.

Méthode complète : `recette-personnages.md`, « Public des gradins ». Peuples : `direction-artistique.md`.

## Ce qui cache le combat s'efface

Un élément entre la caméra et le sable disparaît **seulement là où il cacherait un combattant**, enclos de départ compris ; devant les
gradins il reste plein (`NEAR_AWNINGS_CODE`, `halfLight.ts`). L'effacement est un tramage de pixels, pas de la transparence : rien à trier. À
réserver aux matériaux concernés, car il coûte cher aux téléphones.

## Une lumière qui court sur une arme

Modèle : les sabres de la Lame du Crépuscule (`game/bladeMoon.ts`), « des armes magiques en acier ». Un éclat argenté va de la garde à la pointe,
finit en petite étoile et réveille derrière lui des courants de la couleur de l'arme. Toutes les 3,6 s, une lame après l'autre, et à chaque
coup ; plus fort la nuit ; toujours plus discret qu'un sort.

## Pièges déjà rencontrés

- **Bloom plein écran** : essayé, retiré. Un sort éclaire le sable, le sable passe le seuil et brûle. D'où la lueur des sorts seuls.
- **Un halo rond par lumière de sort** : voile les personnages. Abandonné.
- **Vent sur les tentures et les auvents** : essayé, retiré (décision du 2026-12-25). Le décor ne bouge pas.
- **Trop de détails** : griffures retirées, cristaux et lierre réduits. En mettre moins que prévu, puis juger à la distance de jeu.
- **Contour des personnages** : il remplit la profondeur d'une coque de 1,4 cm. Un effet posé sur une arme doit être avancé vers la
  caméra (6 cm dans `bladeMoon.ts`), sinon il est caché.
- **Un sable sombre et rouge** se confondait avec les murs et avalait les personnages sombres : garder le sol plus clair que ce qui se bat dessus.
- **Une courbe de contraste en S** assombrit le sol : utiliser le pivot sombre de la couche 6.
- **Un décor déplacé** rend l'ombre précalculée fausse : un test échoue. Une pièce seulement remodelée n'est **pas** détectée.

## Ce que ça coûte

- **Dessiner peu de fois** : une image par famille, décor fusionné, halos et foule en très peu de dessins.
- **Calculer dans les matériaux** plutôt que par des passes plein écran, que les téléphones paient cher.
- **Lueur des sorts** : environ 1 ms par image en plein combat sur Mac ; rien n'est dessiné quand aucun sort n'est en cours.
- **Pas encore mesuré** : l'arène sur un vrai téléphone, un PC, et le reflet des sabres.

## Pour une nouvelle scène

1. **Décider** : l'heure et la direction du soleil, les deux couleurs opposées, ce que la caméra voit et ne voit jamais, l'endroit du combat.
2. **Poser les volumes** dans l'éditeur de carte avec des pièces simples ; régler les couches 1, 2, 6 et 7 et juger **à la distance de jeu**.
3. **Précalculer l'ombre** du décor, puis peindre le sol par-dessus cette lumière.
4. **Peindre** les grandes surfaces, sobres, puis les pièces riches, puis les détails du pied des murs.
5. **Placer les histoires**, une par zone.
6. **Ajouter la vie** : public, flammes ; les halos en dernier, sans qu'ils soient nécessaires.
7. **Vérifier** : un combat chargé de jour et de nuit, un personnage sombre dans l'ombre, chaque élément proche de la caméra, un téléphone.
8. **Montrer** au concepteur un avant/après à la distance de jeu, un lot à la fois, et des variantes côte à côte pour ce qui se discute.

**Ce qui est écrit pour l'arène 3v3 et ne se réutilise pas tel quel** : ses mesures sont en dur dans `NEAR_AWNINGS_CODE` et `STONE_PAINT` (mur à
18 m, haut de 3 m, marches), dans l'étendue du sol (40 × 56 m : `game/arenaFloor.ts`, `bake-arena-light.py`, `paint-arena-floor.py`) et dans `GATE_SHADOW_SLIDE`
(hauteur du soleil). Pour une autre scène, en faire des paramètres plutôt que de les copier.

## Fabriquer et publier

```sh
# une image (ou la lumière : bake-arena-light.py), puis son rangement
/Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/paint-arena-stone.py
npx tsx scripts/pack-arena-light.mts
npm run deploy-assets                    # publie sur le CDN ; commiter assets-manifest.json
npm run assets:push -- --only public     # copie de travail dans le bucket privé
```

Les images vont dans `packages/client/public/pictures/`, **jamais dans git** ; une nouvelle image s'ajoute à `src/pictures.ts`. Captures de référence :
`~/devProject/tripo-out/decor-3v3/` (avant/après, variantes de pierre), `halos/`, `lame-etude/reflet-lune/`.
