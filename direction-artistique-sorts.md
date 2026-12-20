# Direction artistique des sorts — Twilight Rift

Décidée le 2026-12-20 avec le trait de base des lanceurs (Prêtre, Arcaniste, Barde), d'après les effets du jeu
étudiant Candellum (ISART Digital, itch.io), que l'utilisateur trouve « parfaits ». **Tous les prochains sorts, et les
sorts existants à reprendre, suivent cette base.** Référence de code : `packages/client/src/game/boltFx.ts`.

## Le principe

- **Aplats et lueur**, pas de réalisme : peu de couleurs franches par effet (un cœur pâle, la couleur de la classe ou du
  sort, une lueur douce), des formes nettes et lisibles à la distance de jeu, sur téléphone compris.
- **Une tête pleine et une traîne lumineuse bien distinctes** : on lit d'un coup d'œil où est le sort et d'où il vient.
- **Le geste raconte le sort** : la magie naît dans la main, s'y charge, part avec un élan visible, et la main reste
  allumée tant que le sort n'a pas touché. Le sort semble propulsé depuis la main.
- **Chaque classe a sa signature** dans la trajectoire et la forme, pas seulement dans la couleur.
- **La lumière du sort éclaire le monde** : le sable, les personnages ; c'est ce qui rend la nuit belle.
- **Pas de système de particules** : quelques maillages simples (plans face caméra, sphère, ruban) et des shaders.
  Peu de draw calls, tout est réutilisé (pool).

## Les temps d'un sort (modèle : le trait de base)

1. **Charge dans la main** : une petite flamme (la goutte de feu des braseros, `flames.ts`) et son halo grandissent
   pendant le geste, se resserrent juste avant le lancer (pic à 70 % du geste), puis restent allumés en palpitant
   (75 % de leur taille) jusqu'à l'impact, et s'éteignent en 0,25 s.
2. **Départ** : six langues de feu jaillissent vers l'avant hors de la main (0,16 s), et la tête part **étirée**
   (×2,2 le long du vol, revenue ronde en 0,12 s). Elle part vite et garde son élan (vitesse plus forte au départ,
   arrivée au même instant).
3. **Vol** : la tête est une sphère au rendu de Fresnel (cœur presque blanc, milieu mêlé de blanc, bord à la couleur
   de la classe) avec un halo additif. Derrière elle, un **ruban** suit exactement sa trajectoire jusqu'à la main
   (6 m au plus, 32 points) : épais à la tête, fin et effacé au bout, cœur pâle, couleur, lueur douce sur les bords.
   La tête s'oriente selon la tangente de la trajectoire.
4. **Trajectoire propre à la classe** : le Prêtre monte en arc doux en se balançant lentement, l'Arcaniste tourne en
   spirale, le Barde ondule comme une note. Le ruban montre la forme.
5. **Impact** : une étoile à quatre branches éclate (0,2 s), et un petit nuage de bouffées blanches à deux tons, teintées
   de la classe dans leur ombre, gonfle puis s'éteint (0,42 s). L'impact est placé **devant** la cible, côté lanceur
   (0,45 m), sinon il est caché dans son corps. Le ruban se résorbe dans la cible.

## Méthodes techniques

- **Shaders dans `Effect.ShadersStore`**, un `ShaderMaterial` par type d'élément et par classe :
  - flamme (goutte, palpitation) ;
  - tête (Fresnel : bord à la couleur ×0,8, milieu `mix(couleur, blanc, 0,4)` au-delà de 0,3, cœur
    `mix(couleur, blanc, 0,92)` au-delà de 0,62) ;
  - halo (radial, mélange additif `ALPHA_ADD`) ;
  - étoile (quatre branches, `discard` hors forme) ;
  - bouffées (deux tons) ;
  - ruban (sommets déjà dans le monde, `uv.x` en travers, `uv.y` le long ; mélange `ALPHA_COMBINE`, sans écriture de
    profondeur).
- **Plans face caméra** pour halos, étoile et bouffées ; **ruban** reconstruit à chaque image
  (`updateVerticesData("position", …, true)` : le dernier argument met à jour la boîte englobante, sinon le tri de
  transparence se trompe).
- **Pool** de maillages, clé `type:classe` dans `mesh.metadata.pool` ; rendus à la fin, sans doublon.
- **Pas d'allocation par image** : `scaleAndAddToRef`, vecteurs réutilisés, listes parcourues à l'envers pour
  retirer en place.
- **Points d'ancrage** : la main du personnage (os de la main), sinon le centre du torse (`BODY_CENTER`).
- **Vitesse** : 30 m/s (0,4 s à 12 m, 0,8 s à 25 m), partagée avec le serveur (`autoShotFlight`).
- **Son** : un son de lancer par classe (ElevenLabs pour l'Arcaniste et le Prêtre, groupe `traitLanceur`), joué au
  lâcher.

## L'éclairage des sorts

Chaque effet déclare sa lumière (`SpellLight` : position, rayon, force, couleur ; voir `spellLights.ts`) :

- trait : la flamme dans la main (rayon 3 m, force 0,7), la tête en vol (4,5 m, 1), l'impact (5,5 m, 1,4, qui
  décroît) ;
- effets réglés de `SpellEffects` : projectile, impulsion, zone, rayon, coup ; éclair bref aux impacts ;
- objets 3D réglés (`objects3d.ts`) : chacun déclare sa lumière (`light`, `lightRadius`, réglables dans l'onglet
  « Objets 3D »), qui suit son opacité, à chaque fois qu'il apparaît (l'éclair tombé du ciel : 7 m, très fort) ;
- incantation en cours : les mains du lanceur brillent de la couleur du sort, en palpitant.

Ces lumières vont à deux endroits :

- **Sur le sol** : des flaques de couleur peintes dans le shader du sol (6 à la fois, les plus fortes), sans vraie
  lumière : quasi gratuit.
- **Sur les personnages** : 3 vraies `PointLight` (chute linéaire, sans reflet spéculaire) données aux sorts les plus
  forts près de la caméra, limitées aux maillages des personnages (`spellLighting.ts`).

**Plus il fait sombre, plus les sorts éclairent** : force et halos suivent l'obscurité de l'endroit (la moitié nuit de
l'arène 3v3, voir `format-3v3.md`). De jour, l'effet reste discret ; la nuit, il porte la scène, comme dans Candellum.

## Les briques réutilisables

`BoltFx` les offre aux autres sorts (une palette = une clé de ses couleurs, `pretre` pour l'or sacré) :

- `burst(palette, centre, direction, taille)` : l'étoile, les bouffées et leur lumière ;
- `tonguesAt(palette, point, direction)` : les langues de feu ;
- `streak(palette, de, à, durée, options)` : un ruban qui file en ligne droite (largeur, traîne, maintien, effacement),
  ou en zigzag (`jag` : un éclair, redessiné 22 fois par seconde) ;
- `takePiece` / `placeFlame` / `givePiece` : une flamme et son halo tenus par un autre effet (dans une main).

Les marques au sol propres à un sort sont de petits shaders sur un plan, en mélange additif, sans écriture de
profondeur (voir `holyFx.ts` : cercle de runes, anneau, halo).

## Premiers sorts repris (2026-12-20, `holyFx.ts`)

- **Châtiment, « le cercle de jugement »** : pendant les 2 s d'incantation, une flamme dorée grandit dans la main
  levée (celle du bâton) puis se resserre, et un cercle de runes se dessine sous la cible en s'allumant (la cible
  d'une incantation est envoyée par le serveur : `castTarget`). Au lâcher, un fin rayon monte de la main vers le ciel.
  Chaque frappe (événement de combat du serveur, donc au rythme des dégâts) : un éclair en zigzag tombe au centre du
  cercle, l'étoile et les bouffées dorées devant la cible, un anneau au sol, un éclair de lumière de 7 m. Tant que le
  prochain Châtiment est accéléré, une petite flamme reste dans la main.
- **Pas de lumière, « la comète »** : le Prêtre part en une traînée debout, un ruban file au ras du sol jusqu'à
  l'arrivée (0,2 s), une étoile à l'arrivée ; au départ, un halo au sol (cœur pâle, bord doré, lueur) et une flaque de
  lumière de 5 m pendant 3 s, qui pulsent à chaque soin, avec un éclat sur chaque allié soigné.

- **Onde de choc sacrée, « le sceau et l'onde »** (instantanée) : les deux mains du Prêtre s'embrasent (0,35 s), le
  cercle de runes du Châtiment s'allume d'un coup sous lui (0,5 s), et un anneau de lumière file jusqu'au bord de sa
  portée (5 m en 0,18 s, puis s'efface en 0,25 s), avec un éclair de 7 m. Sur chaque ennemi repoussé (12 m depuis le
  2026-12-20) : l'étoile et les bouffées du côté du Prêtre quand il part (et une petite étoile dans sa main si son
  incantation est coupée) ; quand il retombe, un ruban file au ras du sol de son départ à l'endroit où il s'est
  vraiment arrêté (un mur peut couper le vol), et une couronne de poussière s'il est sur le sable. Le serveur n'envoie
  pas d'événement pour la poussée : les ennemis à portée au lancer sont suivis, et dessinés seulement si le serveur les
  montre projetés (le Kraken et les personnages protégés à l'apparition ne bougent pas). Les
  anciens effets réglés (soleil de l'Aube, phases de lune du Crépuscule, onde de particules) sont retirés ; leurs
  marques restent dans `groundMarks.ts`. Le sceau et l'anneau sont faits tous les deux pour choisir (le sceau pourra
  partir si c'est trop).

Ces trois sorts sont dessinés en entier par `HolyFx` (leurs réglages ne gardent que les gestes et les sons) ; la page
de réglage des animations les montre aussi.

## La mêlée du Gardien (2026-12-20, `meleeFx.ts`)

- **Couleurs (A3)** : acier blanc doré au cœur (palette `acier` de `BoltFx`), bord à la couleur du camp du Gardien
  (or de l'Aube, violet du Crépuscule).
- **Traînée d'arme (B1)** : un ruban plat balayé par la lame elle-même (du quart de la lame jusqu'à la pointe), qui ne
  se dessine que là où la pointe va vite. Chaque geste a donc la sienne sans réglage : coup de base, Coup puissant
  (plus longue et plus pleine), coup d'arrivée de la Charge. Cœur blanc sur le tranchant, acier, couleur du camp à
  l'arrière.
- **Impact au contact** : l'événement du serveur arrive avant le geste. L'impact attend donc que la lame (ou le
  bouclier) passe près de la cible et éclate à ce point. Au plus tard, il part 0,6 s après l'événement (0,45 s pour le
  bouclier), devant la cible.
- **Coup de base** : petite étoile, bouffées, lumière de 3,5 m, sans arrêt. Un coup paré ou esquivé donne une étoile
  plus petite, sans lumière.
- **Coup puissant** : grosse étoile, anneau au sol de 3,2 m, éclair de 5 m, arrêt de 0,06 s des deux corps (C2).
- **Coup de bouclier** : la face du bouclier s'illumine, un anneau debout part vers la cible, avec l'étoile et les
  bouffées ; arrêt de 0,07 s.
- **Charge** : un ruban au ras du sol derrière le Gardien pendant la course, avec sa lueur. À l'arrivée, la plus
  grosse étoile, un anneau de 5 m, un éclair de 6 m et un arrêt de 0,07 s.

Ces techniques sont dessinées en entier par `MeleeFx`. Leurs réglages ne gardent que les gestes, les sons et la
réaction de la cible. La Charge remplace Bond protecteur dans la barre de départ du 3v3.

## La Garde (2026-12-20, `guardFx.ts`)

Nouvelle règle le même jour : une zone de 8 m autour du Gardien (4 m au premier jet) pendant 5 s, où tous les coups au corps à corps sur
ses alliés sont bloqués, même en mouvement. Couleurs : cœur pâle, couleur du camp du Gardien (palettes `gardeAube`,
`gardeCrepuscule` de `BoltFx`), acier pour le choc.
- **Lancement** : le bouclier du Gardien s'allume (flamme et halo, 0,45 s) pendant que son bouclier de lumière
  grandit, avec un anneau au sol jusqu'au bord de la zone (8 m) et un éclair de 6 m. Un grand bouclier de lumière
  (1,2 m, face à la caméra) sort de sa poitrine et monte au-dessus de sa tête en grandissant, puis s'efface (0,8 s). Les éclairs de lumière lancés
  tout autour au premier jet sont retirés (le même jour).
- **Tant qu'elle dure** : un ruban part du bouclier jusqu'à la poitrine de chaque allié dans la zone (un par allié ; il
  naît et s'éteint en douceur quand l'allié entre ou sort). Sa lumière coule du bouclier vers l'allié. Un tourbillon
  de vent entoure chaque allié protégé, large et détaché du corps (2 m de diamètre au pied, 2,6 m en haut) : quatre
  arcs presque à plat, chacun sur une partie du tour, montent du sol en tournant et s'effacent en haut (au premier
  jet, des volutes en diagonale collées au corps, retirées le même jour).
- **Blocage (3C)** : un bouclier de lumière se dresse 0,32 s devant l'allié, du
  côté du coup, avec des étincelles d'acier (l'étoile seule, sans les bouffées du trait) et un éclair. Le choc, large et vif, remonte le ruban en 0,28 s, et le bouclier du
  Gardien (de lumière tant que la Garde dure) s'illumine à son arrivée.

- **Bouclier de lumière** (décidé le même jour : le vrai bouclier, même allumé, ne brillait pas assez) : tant que la
  Garde dure, le vrai bouclier du Gardien est remplacé par un bouclier de lumière de sa forme, un tiers plus grand, qui
  suit son bras, avec un halo fixe et une lumière de 3,5 m (il ne bat plus : il ne flashe qu'à un blocage). Sans bouclier en main (désarmé, pacifié), il se tient
  devant sa poitrine.

Le réglage de la Garde garde son geste et un son au lancement, `garde_lancement` (un coup lourd et magique ElevenLabs, sur la poitrine ; le son de bois est retiré, le 2026-12-20). Ses blocages sonnent comme tous les blocages au bouclier (son commun `bouclier_blocage_sourd`, remplacé par `Trap_00` dans les sons communs) ; l'ancien trait entre le
protégé et son Gardien est retiré.

Le bouclier de lumière (blocage, bras, lancement) a la même forme partout, redessinée le même jour : un écu au bord
supérieur légèrement bombé, aux coins arrondis, dont les flancs descendent sans cassure jusqu'à une pointe ; un
liseré épais en double trait (bande claire, sillon, filet), éclairé d'en haut à gauche comme un relief ; au centre, un
cercle de huit runes autour d'un glyphe (losange traversé d'un trait, deux chevrons), fixes. La croix du
premier jet est retirée.

## La Boule de feu (2026-12-20, `fireballFx.ts`)

L'Arcaniste lance une grosse boule de feu (sort `firebolt`, 1,5 s d’incantation, 250 dégâts), bien distincte de son
trait de base (petit trait en spirale). Trois couleurs (palettes de `BoltFx`) : `feu` (orange : corps, ruban, halo),
`feuRouge` (les langues qui lèchent vers l'arrière), `feuCoeur` (or : la tête, au cœur presque blanc).
- **Charge** (pendant l'incantation) : une boule d'or grossit entre les deux mains, un peu devant elles, avec une
  flamme qui monte d'elle, trois langues rouges qui tournent autour en se tordant, un halo et des étincelles qui
  s'envolent. Elle atteint sa taille à 82 % de l'incantation, se resserre un peu pour le lancer, et sa lumière
  (4,5 m) éclaire le lanceur. L'ancienne lueur générique des mains en incantation n'est plus ajoutée pour ce sort.
- **Lancer** : deux gerbes de langues de feu (orange et rouge) et une petite étoile jaillissent des mains ; la tête
  part étirée (×2,6, ronde en 0,1 s), vite puis en gardant son élan. Une petite flamme reste dans les mains jusqu'à
  l'impact.
- **Vol** (0,3 s, le temps de vol des projectiles du jeu : l'impact tombe avec le chiffre de dégâts) : tête ronde de
  0,85 m (cœur pâle, bord doré) et grand halo, une grande flamme de comète orange derrière elle, quatre langues rouges
  qui tournent en léchant vers l'arrière, un ruban épais (1,6 m, 7 m au plus) qui suit la cible jusqu'à l'arrivée, des
  braises qui tombent. Lumière de 6 m.
- **Impact** (devant la cible, 0,6 m) : grande étoile et bouffées du trait (×2,1), une gerbe de neuf flammes orange et
  rouges qui jaillit surtout vers le lanceur et vers le haut, un éclat de halo de 5 m, des braises projetées, un
  anneau au sol de 5,5 m (cœur or, bord rouge) et un éclair de lumière de 8,5 m. Pas de brûlure ensuite : le sort n'a
  pas de dégâts sur la durée.

Le réglage de la Boule de feu ne garde que son geste et ses sons ; les anciennes particules (charge, traînées de feu
et de fumée, orbe, explosion, brûlure) sont retirées. Pour la suivre en mouvement, `BoltFx.streak` accepte maintenant
une fin qui suit la cible (`follow`) et un élan (`ease`).

## La poussière du sable (2026-12-20, `sandDust.ts`)

Sur le sable de l'arène, des bouffées de sable à la manière de celles du trait : deux tons francs (clair côté
soleil, ombre plus foncée à peine teintée de la couleur du camp), qui gonflent puis se résorbent. Pas de lueur, mais
elles prennent la lumière de la scène (ciel, soleil désaturé, la nuit) et celle des sorts.
- **Pas** : une petite bouffée à chaque vrai pas (l'os du pied touche le sol), lancée un peu vers l'arrière ; deux
  plus grosses en courant. La trace au sol et les grains restent (`mapStage`).
- **Charge** : un sillage de bouffées repoussées des deux côtés tous les 1,2 m, et un nuage épars laissé derrière
  tous les 1,1 m (tailles et durées inégales, 0,7 à 1,1 s).
- **Arrêts brusques** : freinage ou demi-tour après une course, couronne de 6 bouffées au ras du sol ; arrivée de la
  Charge, couronne de 9 plus grosses.
- **Tailles** (revues le 2026-12-20, les premières étaient trop grosses) : 17 à 24 cm pour un pas, 28 cm pour le
  sillage, jusqu'à 40 cm pour le nuage et la couronne d'arrivée. La lumière reçue est plafonnée : un éclair voisin
  ne les blanchit pas.
- **Coût** : un seul maillage en instances fines (un appel de dessin), opaque, 160 bouffées au plus.

## Le Mur de glace (2026-12-20, `iceWallFx.ts`)

- **Le geste** : l'Arcaniste saute et frappe le sol (`Sword_GroundPound`) ; le mur sort à l'impact (0,36 s).
- **La fissure** : une lueur de givre file droit devant au sol sur toute la longueur (0,18 s), une marque `FxMarks`
  étirée sur le mur (cœur pâle, frange givrée, éclats de lumière en travers).
- **La montée** : une haie de cristaux jaillit de la fissure, l'un après l'autre de l'Arcaniste vers le bout (0,55 s),
  en dépassant un peu avant de se poser ; chaque cristal sort blanc et prend sa couleur. Des bouffées de givre
  éclatent aux deux bouts (`burst` de la palette `glace`).
- **Debout** : cristaux en aplats (bleu profond à l'ombre, cyan pâle, bords et pointes blancs), un reflet qui court le
  long de la haie de temps en temps, une lueur froide au sol à leur pied, une lumière bleue sur le sol et les
  personnages (forte à la montée, douce ensuite).
- **La fin** : la haie rentre dans le sol en 0,9 s, sa lueur s'éteint, une dernière bouffée de givre.
- Les cristaux forment un seul mesh par mur, tiré du numéro du mur : tout le monde voit la même haie.

- **La visée** : pendant qu'on vise, la lueur de givre du mur est posée au sol là où il sortirait, et palpite.

## La Nova de givre (2026-12-20, `frostNovaFx.ts`)

- **Le geste** : la fin de `Mixamo_2H_Area_Attack_02`, les mains qui frappent ; la nova part à ce moment (0,39 s).
- **L'onde** : un éclair bleu-blanc et une bouffée de givre aux pieds de l'Arcaniste ; un anneau de givre court
  jusqu'au bord de la zone (15 m) en 0,35 s, un second plus fin derrière lui.
- **Le sol gelé** : derrière le front, un disque givré (`FxMarks`) avec des fissures de lumière qui partent du centre,
  qui s'efface en 1,6 s.
- **Les pointes** : 70 cristaux de glace (ceux du Mur, `buildCrystals`) répartis sur la zone sortent du sol au passage
  du front, penchés vers l'extérieur, puis rentrent ; une lumière bleue forte au départ.

## Les élémentaires de feu (2026-12-20, `elementalModel.ts`)

Le corps est fait des pièces du trait (tête, halo, flammes de `takePiece`, palette `flamme`) : voir
`direction-artistique.md`. Leur boule de feu est un trait de base (`basicBolt`, palette `flamme`) qui part de devant
leur visage ; une bouffée de flammes à leur apparition et à leur mort.

## Pour un nouveau sort

1. Partir des mêmes briques (flamme, tête Fresnel, halo, ruban, étoile, bouffées) plutôt que de nouvelles particules.
2. Donner une **signature** à la classe ou au sort : trajectoire, forme de la tête ou de l'impact, rythme.
3. Toujours un **départ** lisible depuis la main et un **impact** placé devant la cible.
4. Déclarer sa **lumière** (`SpellLight`) pour qu'il éclaire le sol et les personnages.
5. Le régler et le vérifier dans la page de réglage des animations, de jour et de nuit.
