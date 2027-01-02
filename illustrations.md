# Illustrations peintes : la recette

Style adoré par le concepteur le 2026-12-27, pour l'aperçu des liens (`packages/client/public/link-preview.jpg`). À reprendre pour
toute image de communication (annonces, soirées, bannières). **Pas de montage de captures 3D** : essayé le même jour, refusé.

## Ce qui fait le style

- Peinture 2D aux coups de pinceau visibles, jamais un rendu 3D ; décor simplifié, silhouettes fortes.
- Une action, saisie à l'instant du choc : caméra basse, diagonales, un seul centre d'intérêt, étincelles au contact.
- Or chaud à gauche (l'Aube), violet froid à droite (le Crépuscule), séparés par la faille lumineuse ; lumière de contour.
- Personnages fidèles aux modèles du jeu : silhouette, couleurs, armes. Trois contre trois.

## Méthode

1. **Planche des personnages** : captures des modèles actuels au repos, en grille sur fond gris (`#8a8a90`), Aube en haut, Crépuscule en
   bas (`ref-cast.jpg`). Ne mettre que ceux de la scène. Captures : `~/devProject/tripo-out/discord/sources/h/` ; les refaire si un modèle change.
2. **Planche du monde** : les deux fonds du lobby côte à côte (`ref-world.jpg`), pour la palette et le décor.
3. **Génération** : ElevenLabs, `creative_edit_image`, modèle `gpt-image-2.5-sunburst`, 16:9, les deux planches en `connect_from`, dans cet
   ordre (675 crédits, environ 12 centimes, une minute et demie). Réussie du premier coup.
4. **Titre** : jamais demandé au modèle. Lui faire garder un ciel calme en haut, puis poser le titre en HTML (Cinzel 700, « Twilight »
   en or, « Rift » en lilas, contour `#1d1530`) : `T.ogP` dans `~/devProject/tripo-out/discord/sources/kit.js`, dont les chemins sont à adapter.
5. **Contrôles** : regarder en grand et à 400 px de large ; compter les personnages, vérifier armes et visages ; exporter en JPEG
   (qualité 86), sans palette réduite, qui ternit les couleurs.
6. **Aperçu des liens** : 1200×630, et un nouveau nom de fichier à chaque image, car Discord et les autres sites gardent l'ancienne.

Sources : `~/devProject/tripo-out/interface-3v3/partage/` (`illustration-1.png` sans titre, planches dans `sources/`).

## Le prompt utilisé

Garder les paragraphes « Painting » et « Composition » ; changer les personnages et la scène.

```text
Hand-painted key art for a fantasy 3v3 arena game, wide format, used as the preview picture of a web link, so it must read clearly when very small.

The first image is the cast sheet: six characters. Top row, the Dawn team: a stocky golden-haired dwarf guardian with hammer and sun shield; a young arcanist with tall lilac cloud hair, purple coat and an orrery staff; a porcelain-masked blade fighter with a wide golden straw hat, red tunic, green leggings and two folded parasols used as weapons. Bottom row, the Dusk team: a dark-skinned shadow guardian with a white flame crest, dark plate armour, cracked glowing mace and round shield with a white ring; a shadow witch with a wide purple-rimmed hat and crescent staff; a shadow blade fighter in black and red with a long red ponytail and two red curved swords. Keep each design, colours, proportions and weapons faithful. The second image gives the world and the palette: warm marble sanctuary at sunrise on the left, ruined violet moonlit temple on the right.

Scene: the instant both teams collide. In the centre foreground the two blade fighters clash: the Dawn one has one parasol opened wide like a shield, red and gold, and the red swords strike it, throwing a burst of gold and violet sparks. Behind them on the left the dwarf charges with his hammer raised and the arcanist hurls a ball of fire; behind on the right the shadow guardian braces behind his shield and the witch casts an arc of ice and violet light. Round arena floor of cracked stone with a sun and moon mosaic. A jagged crack of light, the rift, splits the sky and the ground between the two worlds.

Painting: visible confident brush strokes, simplified background, strong silhouettes, dramatic rim light, gold light from the left and cold violet light from the right, deep warm shadows; a 2D illustration, not a 3D render. Low dynamic camera, strong diagonals.

Composition: characters fill the lower two thirds. The upper third is calm sky with no character, weapon or bright effect in its middle, reserved for a title added later. All six characters fully recognisable, none cut at the head. Exactly six characters. No text, no letters, no logo, no frame, no blood.
```

## Bandeaux des annonces de salons (2026-12-28)

Un duel par classe, or à gauche, violet à droite, le choc au centre : `~/devProject/tripo-out/discord/13-annonces-salons/`. Même recette, avec une
planche par duel (`sources/cast-*.jpg`, deux vues par personnage, en grand) et cette consigne en plus : garder visages, armes et choc dans les deux
tiers du milieu, car l'image est recadrée en bandeau (1200 × 450, WebP). Réussis du premier coup ; seul le gardien de l'Aube a perdu son bouclier.

## Icônes des compétences (2026-12-30)

L'attaque de base du Nightrunner a la sienne (`crossbowAttack`, peinte seule : `ALONE` dans `pack-interface.mjs`). Refaite le 2026-12-30 sans lueur verte (son carreau n'est pas magique) : retouche par `icones-2026-12-30/carreau-reel.py`, le générateur ayant refusé l'image (filtre de contenu).
Celle de la Mirage aussi (`slingAttack`), prise avec la nouvelle Bille de verre, ambre, dans `planche-fronde.png` (deux propositions de chaque ; restent une fronde lancée et une bille qui se brise).

Peintes par planches de quatre (2 × 2, une classe par planche), découpées par `node scripts/pack-interface.mjs` (`ON_SHEETS`) en 168 px. Environ 580 crédits par planche, 820 avec une seconde
référence, au lieu de 580 par icône. Sur vingt icônes, dix-huit gardées du premier coup ; les huit du Tireur aussi (`planche-tireur-*.png`). ElevenLabs, `creative_edit_image`, `gpt-image-2.5-sunburst`, `aspect_ratio` 1:1.

Bâtisseur et Nécromancien : `planche-batisseur.png` et `planche-necromancien.png`, les huit gardées du premier coup, avec leur planche d'équipement en seconde référence (822 crédits chacune).
Le Tunnel (2026-12-31), peint seul du premier coup : `tunnel.png` (822 crédits aussi). Il remplace Abattre, dont la peinture reste sur la planche.

- **Référence** : `icones-2026-12-30/sources/ref-style.png` (huit icônes du jeu, sans texte). En ajouter une seconde si l'icône montre un objet précis (ombrelles, crapaud).
- **Style** : fond presque noir, un seul sujet qui remplit le cadre, lueur forte, silhouette lisible à 48 px. Couleur de l'école : or (Gardien, Prêtre, Aube), vert (soins), violet vif (arcane ; une version sombre a été refusée),
  bleu glace, rouge sang (Crépuscule). Quatre silhouettes bien différentes par planche.
- **Une compétence partagée par les deux camps ne montre aucun personnage reconnaissable.** Rien d'important dans les coins : le salon découpe en hexagone.
- **Montrer ce que la compétence fait**, pas un coup ou un objet de la classe (retours du concepteur, 2026-12-30) : Riposte, une main vide et l'épée qui s'envole (pas un choc de marteau) ; Charge, un taureau lancé (pas un
  bouclier) ; Reflet, deux mages entiers côte à côte, bien éclairés (deux capuches sombres de dos ne se lisaient pas). Un animal est permis.
- **Contrôle** : regarder toutes les icônes ensemble à 48 px, puis **découpées en hexagone** comme dans le salon : une première Riposte y perdait son épée. `ROOM` (marge ajoutée) et `BRIGHTER` (éclaircir), dans `pack-interface.mjs`, règlent un petit écart sans repeindre.

```text
The attached image is the style reference: eight existing ability icons of a fantasy arena game. Paint FOUR NEW icons in exactly the same style: dark fantasy digital painting, near-black background, one single bold subject filling the frame, dramatic glow, crisp silhouette readable at 48 pixels.

Layout: a square sheet divided into a perfect 2 by 2 grid of four equal square paintings, separated by a thin straight pure white line exactly in the middle horizontally and vertically. Each painting is independent, its subject centred, with nothing important near its edges or corners (they will be cropped to a hexagon).

Top left, <NAME>: <one subject, its action, its light>. Top right, … Bottom left, … Bottom right, …

No faces, no text, no letters, no frame, no border ornaments.
```

## Boutique de l'arène (2027-01-02)

Icônes et marchands : `~/devProject/tripo-out/boutique/`. Chaque marchand est une peinture fixe, avec la même peinture aux yeux fermés et un objet à part (pièce, gemme). `sources/atlas.py`
les range sur une planche par camp et l'écrit, avec les huit icônes, dans `packages/client/public/pictures/shop/`. Le mouvement (souffle, tête, clignement, pièce lancée) est refait par le jeu,
dans `hud/skirmish/merchant.ts` : 100 Ko par marchand au lieu de 2 Mo de WebP animé.
