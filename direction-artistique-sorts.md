# Direction artistique des sorts — Twilight Rift

Décidée le 2026-12-20 avec le trait de base des lanceurs (Prêtre, Arcaniste, Barde), d'après les effets du jeu
étudiant Candellum (ISART Digital, itch.io), que l'utilisateur trouve « parfaits ». **Tous les prochains sorts, et les
sorts existants à reprendre, suivent cette base.** Référence de code : `packages/client/src/game/boltFx.ts`.

**Références vidéo :**
- Candellum, bande-annonce : https://www.youtube.com/watch?v=k2mtBU1pDWE (la boule de feu du personnage vers 0:24 à
  0:26, la référence de la Boule de feu de l'Arcaniste ; un autre passage à 1:02 a aussi servi). Page du jeu :
  https://isart-digital.itch.io/candellum
- Nova de glace de Path of Exile 2 (style réaliste, à adapter en aplats, voir la section Nova de givre) :
  https://www.youtube.com/shorts/6y70tS3L21E (vers 0:05).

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
- **Vitesse** : 30 m/s (0,4 s à 12 m, 0,8 s à 25 m), partagée avec le serveur (`autoShotFlight`) ; 50 m/s pour les Tireurs (`MARKSMAN_SHOT_SPEED`).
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
l'arène 3v3, voir `gdd-3v3.md`). De jour, l'effet reste discret ; la nuit, il porte la scène, comme dans Candellum.

Dans l'arène 3v3, **sur ordinateur seulement**, les sorts ont en plus une lueur floue qui suit leur forme
(`spellGlow.ts`, 2026-12-26). Un nouvel effet la reçoit par le nom de son matériau (`bolt-…`, `fx-…`, `dawn`…) ; ce qui reste
longtemps à l'écran (élémentaires, givre du mur, boucliers) n'en a pas. L'effet doit rester beau sans elle : le téléphone ne l'a pas.

## Le cœur dit l'élément, le bord dit le camp (2026-12-23, à l'essai)

Dans une mêlée, il faut savoir d'un coup d'œil de quel camp vient un sort. Le cœur et le corps gardent la couleur de
l'élément (feu orange, trait violet de l'Arcaniste) ; le **bord** prend celle du camp du lanceur : or pour l'Aube,
violet pour le Crépuscule (`CAMP_EDGES`). Cela touche la lueur du ruban, le tour du halo et le contour de la tête.
Un effet demande sa palette par `campPalette(palette, camp)` ; la lumière jetée sur le sol reste celle de l'élément.
- Pour ces sorts seulement : traits de base, Boule de feu (avec le bord de son anneau au sol), élémentaires de feu et leurs
  tirs. Pas les autres (décision du concepteur, 2026-12-23).
- Le blanc est réservé aux instants (impact, tête en vol) : un corps qui reste à l'écran l'adoucit (`pale`, 0,45 pour les
  élémentaires).

## Voir les combattants à travers le sort (2026-12-23)

Un effet de zone garde un **bord vif et un centre transparent** : jamais un disque plein, même un instant. La lumière jetée
sur le sol est plafonnée en douceur dans le shader du sol (au-delà de 0,45 elle ne monte presque plus, 0,75 au plus),
même quand plusieurs sorts tombent au même endroit.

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
  montre projetés. Les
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

### Les coups de la Lame (2026-12-24, `meleeFx.ts`)

Même système que le Gardien, à la place des anciens croissants lumineux (retirés des réglages) :

- **Une traînée par arme** : les deux sabres, ou les deux parapluies. Acier, bord à la couleur du camp.
- **Attaque dans le dos, Attaque de flanc** : étoile et bouffées d'acier au contact, arrêt de 0,05 s.
- **Lame empoisonnée, Gangrène** : traînée et éclat **vert venin** (palette `venin`) ; la Gangrène a son anneau au sol.
- **Coup de pied** : l'éclat part du pied, avec un anneau debout comme le Coup de bouclier.
- **Brise armure** : comme le Coup puissant.
- L'impact attend le vrai coup (`from` dans `LOOKS`) : la mise en garde est rapide aussi et le faisait partir trop tôt.
- Pas repris : les effets qui durent (poison sur la cible, Rage, Évasion).

## Le sang de la Lame du Crépuscule (2026-12-24, `bloodFx.ts`)

Rouge sang (`BLOOD`, palette `sang`), aplats et lueur, aucun système de particules. Tout, sauf les chauves-souris, tient
dans **un seul maillage** (un carré répété, sa forme choisie par exemplaire dans le shader) : un seul appel de dessin.

- **Saignement** : une **entaille lumineuse par saignement** en travers du buste (1, 2 ou 3 : on compte d'un coup d'œil), face à
  la caméra. À chaque battement elles flambent, des gouttes plates tombent et laissent de petites taches qui s'effacent en 2,6 s.
  Dessinées 1,1 m vers la caméra : au même endroit à l'écran, mais hors du corps, montures comprises.
- **Morsure** : deux rangées de crocs, cernés de sombre, claquent sur la proie ; un ruban rouge par saignement bu revient à la Lame.
- **Nuée** : le personnage disparaît, 26 chauves-souris noires au bord de la couleur du camp tournent autour de sa place
  (battement d'ailes dans le shader).
- **Lune de sang** : une lune rouge se lève derrière elle un instant, puis un anneau reste à ses pieds, centre transparent. Un ruban
  fin revient vers elle quand elle blesse.
- **Traque** (2026-12-30) : une flaque s'ouvre sous elle, un trait de sang court au ras du sol, une seconde flaque la rend dans le dos de la proie.
- **Pacte de sang** : elle s'entaille le buste, un ruban de son sang va ouvrir la proie.
- **Plaie ouverte** : une grande plaie noire aux lèvres claires, en travers et **sous** les entailles (on doit encore les compter), qui goutte tant que les soins sont réduits ;
  elle s'ouvre quand la lame arrive (0,32 s), pas à l'annonce du serveur.
- **Appel du sang** : le sang de la proie jaillit jusqu'à la main de la Lame, lien épais et noueux qui la tire.
- **Lumières** : faibles (le ruban du Pacte et celui de la Traque n'en ont pas). Le rouge sature vite le sable orangé ; les premiers réglages, deux fois plus forts, le noyaient.

## La lumière de la Lame de l'Aube (2026-12-25, `dawnFx.ts`)

Or du soleil (`SUN`, palette `soleil`) : la porcelaine réparée à l'or. Même méthode que le sang, dont elle partage le maillage
unique (`spriteLayer.ts` : on lui donne un shader de formes et une couleur).

- **Éclats** : un losange de porcelaine cerné d'or par Éclat, qui tourne autour d'elle ; un nouveau flambe.
- **Ombrelle** : un parapluie s'ouvre devant elle et l'autre dans son dos (2026-12-27), chacun avec sa roue de lumière à baleines face à la caméra (en
  travers d'elle, on la voyait souvent par la tranche), à 1,3 m pour ne pas la cacher ; les deux secteurs abrités sont tracés au sol, bord vif et centre transparent. Chaque arrêt y
  allume une étoile du côté d'où vient le coup. Ce qu'elle renvoie se voit : un projectile fait demi-tour avec sa propre forme, bordé de la
  couleur de son camp à elle ; un coup, ou un sort sans projectile, revient en trait de soleil. La Boule de feu n'éclate pas sur elle. Les éclairs
  du Châtiment repartent de l'ombrelle en ligne droite sur le Prêtre, jamais par le ciel (décidé le 2026-12-25).
- **Estoc** : un trait de lumière droit, de la poitrine à la cible : il montre la portée.
- **Coup de soleil** : les Éclats partent dans la cible, puis un soleil à flammes courbes y éclate, plus grand avec leur nombre.
- **Envol** : pendue au parapluie droit, des pétales de papier derrière elle ; à l'arrivée, un anneau aussi large que le ralentissement.
- **Ombrelle lancée** (2026-12-30, `umbrellasAway.ts` ; reprise le même jour à la demande du concepteur) : **sans son manche** ni sa lame, elle part à plat comme une scie circulaire. Trajectoire légèrement sinueuse (à l'image seulement : les coups
  suivent la ligne droite du serveur), du roulis dans chaque virage, un léger sillage derrière (`sawTrail.ts`), une roue de lumière discrète au sol. Sa main droite est vide jusqu'au retour. Une étoile et un bruit de taillade sur chaque ennemi traversé.
- **Contre-jour** : elle ouvre son ombrelle, un soleil y flambe, trois rayons filent aux yeux de la cible où éclate une grande étoile ; puis les éclats blancs `dazzle` au-dessus de sa tête.
- **Ombrelle plantée** : une grande ombrelle tombe, se fiche dans le sol, le craquelle et claque ; la roue de lumière à baleines couvre exactement la zone abritée et flambe à chaque projectile arrêté, qui éclate à son bord. L'ombrelle est **au
  milieu de sa zone**, et la zone un pas devant la Lame (1,2 m), sinon son nom et son corps la cachaient.
- **Craquelures** (`groundCracks.ts`) : tout ce qui se plante craquelle un peu le sol (ombrelle, idoles) : un petit creux, des fentes sombres qui s'affinent et fourchent, une lèvre claire ; et un bruit de plantage (ombrelle : frappe de tambour à languettes étouffée et toc de bois, choisie à l'écoute par le concepteur ; idole : pierre qui claque, choisie à l'écoute par le concepteur, le premier jet était trop mat et couvert par le grondement) ; elles s'effacent après.
- **Aurore** (reprise le 2026-12-30 à la demande du concepteur), en trois temps : les Éclats rentrent en elle et un **soleil couchant**, boule ronde orange **sans rayons** (le soleil à flammes est celui du Coup de soleil), monte au-dessus de sa tête (0,45 s) ;
  il éclate en traits qui retombent autour d'elle en **virant de l'orange au vert** ; puis le soin, en vert (`soin`) comme ceux du Prêtre : un rideau d'aurore ondule dans son dos, des croix montent autour d'elle, un anneau par Éclat se referme à ses pieds.
- **Lumières** : très faibles. L'or sature le sable orangé encore plus vite que le rouge.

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
- **Blocage (3C)** : un grand bouclier de lumière (1,9 m, 0,65 s) jaillit devant l'allié et le suit, **toujours face à la
  caméra** et décalé du côté du coup, avec un anneau de lumière qui s'ouvre autour (2026-12-24 : tourné vers l'attaquant et
  plus petit, on le voyait souvent par la tranche ; assez peu blanc pour garder la couleur du camp et les runes), des étincelles d'acier (l'étoile seule, sans les bouffées du trait) et un éclair. Le choc, large et vif, remonte le ruban en 0,28 s, et le bouclier du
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
trait de base (petit trait en spirale). Quatre couleurs (palettes de `BoltFx`) : `feu` (orange : corps, ruban, halo),
`feuRouge` (les langues du lancer, l'anneau au sol), `feuCoeur` (or : la tête, au cœur presque blanc), `feuBlanc` (la
boule dans les mains).
- **Geste** (2026-12-20) : le bâton passe dans le dos, l'Arcaniste charge la boule dans la **main droite**
  (`KI_MagicAttackDirect1H01_R_Load`, 1,3 s) puis la lance de cette main (`KI_MagicAttackDirect1H01_R_Cast`), la
  poussée tombant au départ du sort (1,5 s).
- **Charge** (pendant l'incantation ; revue le 2026-12-20 : pas de flammes en pointe) : une **boule blanche**
  (palette `feuBlanc`, à peine chaude) grossit dans la main droite, un peu devant elle, dans un halo doré. De
  **fines étincelles incandescentes** (de fins traits dorés de 5 cm de large) en jaillissent dans tous les sens sauf
  vers le bas. Elle atteint sa taille à 82 % de l'incantation, se resserre un peu pour le lancer, et sa lumière
  (4,5 m) éclaire le lanceur. Après le lancer, une petite boule blanche reste dans la main jusqu'à l'impact.
  L'ancienne lueur générique des mains en incantation n'est plus ajoutée pour ce sort.
- **Lancer** : deux gerbes de langues de feu (orange et rouge) et une petite étoile jaillissent des mains ; la tête
  part étirée (×2,2), vite puis en gardant son élan.
- **Vol** (30 m/s depuis le 2026-12-29, comme sur le serveur : l'impact tombe avec le chiffre de dégâts), redessiné le
  2026-12-20 d'après la boule de feu de la bande-annonce de Candellum : une **goutte de flamme**, pas une boule. La tête
  jaune pâle (0,6 m, 1,6 fois plus longue dans le sens du vol) s'étire en une flamme d'or, entourée d'une flamme orange
  plus longue, avec un halo modéré (2,4 m). Derrière elle, un **long ruban qui ondule comme un serpent** (1,25 m de
  large, jusqu'à 14 m, avec des vagues de 3,4 m qui courent le long du ruban, immobile au départ et juste derrière la
  tête), qui reste un instant (0,12 s) puis s'efface (0,38 s). Elle sème des **petites braises rondes** qui restent en
  l'air, montent un peu et s'éteignent (0,75 s). Lumière de 6 m.
- **Impact** (devant la cible, 0,6 m) : une **bulle de feu** translucide (2,8 m), orange, transparente au centre et
  au bord jaune vif, qui gonfle en 0,1 s puis s'efface en grandissant encore un peu. Seize **éclats de flamme plats**
  (des feuilles pointues, jaunes au cœur, orange au bord) sont projetés hors d'elle en tournoyant et ralentissent.
  S'y ajoutent une petite étoile sans bouffées (×1,3), un éclat de halo de 4,2 m, un anneau au sol de 5,5 m (cœur or,
  bord rouge) et un éclair de lumière de 8,5 m. Pas de brûlure ensuite : le sort n'a pas de dégâts sur la durée.

Le réglage de la Boule de feu ne garde que son geste et ses sons ; les anciennes particules (charge, traînées de feu
et de fumée, orbe, explosion, brûlure) sont retirées. Pour la suivre en mouvement, `BoltFx.streak` accepte maintenant
une fin qui suit la cible (`follow`), un élan (`ease`) et une ondulation (`wave`).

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
- **La fissure** : une lueur de givre s'ouvre au sol du milieu du mur vers ses deux bouts (0,18 s), une marque `FxMarks`
  étirée sur le mur (cœur pâle, frange givrée, éclats de lumière en travers).
- **La montée** : une haie de cristaux jaillit de la fissure, l'un après l'autre du milieu vers les deux bouts (0,55 s),
  en dépassant un peu avant de se poser ; chaque cristal sort blanc et prend sa couleur. Des bouffées de givre
  éclatent aux deux bouts (`burst` de la palette `glace`).
- **Debout** : cristaux en aplats (bleu profond à l'ombre, cyan pâle, bords et pointes blancs), un reflet qui court le
  long de la haie de temps en temps, une lueur froide au sol à leur pied, une lumière bleue sur le sol et les
  personnages (forte à la montée, douce ensuite).
- **La fin** : la haie rentre dans le sol en 0,9 s, sa lueur s'éteint, une dernière bouffée de givre.
- Les cristaux forment un seul mesh par mur, tiré du numéro du mur : tout le monde voit la même haie.

- **La visée** (`wallAim.ts`, refaite le 2026-12-28) : l'emprise du mur, bleue bordée de blanc, est posée au sol là où il
  sortirait, et une ligne en cloche en pointillés de lumière y va depuis les mains. Toutes deux sont peintes par-dessus
  l'image, avec un bord sombre, et non ajoutées à elle : une lumière ajoutée se perdrait sur le sable clair.

## La Nova de givre (2026-12-20, `frostNovaFx.ts`, redessinée le même jour)

D'après une référence choisie par l'utilisateur (la Nova de glace de Path of Exile 2, réaliste,
https://www.youtube.com/shorts/6y70tS3L21E vers 0:05), adaptée en aplats :

- **Le geste** : la fin de `Mixamo_2H_Area_Attack_02`, les mains qui frappent ; la nova part à ce moment (0,39 s).
- **L'éclatement** (`FxMarks`, shader `frostNovaBurst`) : un éclair bleu-blanc et une bouffée de givre aux pieds de
  l'Arcaniste, puis un disque blanc de traînées de givre qui part du centre jusqu'au bord de la zone (7 m depuis le 2026-12-20) en 0,25 s,
  un front vif sur son pourtour ; le blanc retombe en 0,4 s en sol givré strié vers l'extérieur. Un **anneau dentelé
  de lumière bleue** marque le bord de la zone.
- **Le blizzard** (repris le même jour à la demande : plus de flocon) : quand le front atteint le bord, un mur de
  blizzard bleu velouté jaillit tout autour, comme une onde de flammes mais froide : un cylindre ouvert de 4,5 m qui
  s'évase vers l'extérieur, des langues de brume qui montent et ondulent (bruit), blanches au pied, cyan, puis bleu
  profond vers leurs pointes, en mélange additif ; il monte en 0,3 s puis s'éteint avec le givre.
- **La glace qui se brise** (même jour, à la demande) : derrière le front, le sol devient une plaque de glace givrée,
  presque blanche, piquetée de grains plus clairs, avec de larges reflets, qui se brise aussitôt (revu à la demande) : des craquelures de lumière partent du
  centre avec le front, jusqu'au bord en 0,25 s (quelques longues fissures et le craquelage entre elles, une lueur blanche là où elles s'ouvrent), et 40 petits
  galets de glace (instances d'une boule à facettes, aplatie chacune à sa façon, aplats du Mur) jaillissent en tournoyant au passage des fissures, retombent
  et rebondissent sur le sol de plus en plus bas, puis disparaissent (1,3 s). Le blizzard est bref : il jaillit en
  0,25 s et s'éteint en 0,45 s.
- **Les lames** : une couronne de 90 petites lames de glace (0,45 à 1,2 m ; les cristaux du Mur, `buildCrystals`) sur
  le bord de la zone seulement, très couchées vers l'extérieur ; chacune pousse du sol sous elle. Elles rentrent vite
  (0,45 s après l'arrivée du front, en 0,35 s).
- **Durées** : l'ensemble tient 1,2 s puis fond en 0,8 s ; une lumière bleue forte au départ.
- **Les entraves** (`statusFx.ts`, `updateRoot`) : chaque ennemi enraciné porte un anneau de petits cristaux aux
  chevilles, ceux du Mur de glace (`buildCrystals`, aplats), qui se referme d'un coup (0,22 s), se fissure dans la
  dernière seconde et demie (un frisson), et éclate en bouffée de givre (`burst` de la palette `glace`)
  à la libération : dégâts, fin de l'effet ou mort. Elles remplacent la brume en particules.

## Les élémentaires de feu (2026-12-20, `elementalModel.ts`)

Le corps est fait des pièces du trait (tête, halo, flammes de `takePiece`, palette `flamme`) : voir
`direction-artistique.md`. Leur boule de feu est un trait de base (`basicBolt`, palette `flamme`) qui part de devant
leur visage ; une bouffée de flammes à leur apparition et à leur mort.

## Les lumières portées (`wornLights.ts`)

Ce qui luit sur un personnage ou son arme. (Les flammes, faisceaux et projecteurs des anciens veilleurs, Brasero, Bocal et
Phare, ont été retirés avec eux le 2026-12-24 ; ils restent dans l'historique git, `wornFlames.ts` au commit `4318d5f`.)

- **Reflet de lune** (`BLADE_MOONS`, `game/bladeMoon.ts`, sabres de la Lame du Crépuscule) : de l'acier, et magique. Un éclat argenté
  court de la garde à la pointe, y finit en petite étoile ; derrière lui la magie se réveille, des courants rouges clairs qui
  montent et s'éteignent en 1,3 s. De temps en temps et à chaque coup, plus fort la nuit ; plus discret qu'un sort. Une
  seconde peau de la lame, avancée de 6 cm vers la caméra : la coque du contour sombre la cacherait.
- **Lueur d'un objet** (`ITEM_GLOWS`, lentille du bâton du Phare) : un halo violet pâle qui respire lentement, retenu sur la
  lentille pour qu'elle garde ses couleurs, plus fort autour. Il s'éteint, la
  partie lumineuse de la texture comprise, quand l'objet est rangé dans le dos.

## Les sorts de la lune (2026-12-24, `moonFx.ts` et `backMoon.ts`)

Le Prêtre d'Ombre ne lance pas ses sorts de la main : ils sortent de la **lune qu'il porte sur le dos**.
- **Incantation** : la lune prend la couleur du sort (or pour Châtiment, vert pour les soins), grossit de 10 % et
  s'éclaire, son halo avec elle. Ni flamme ni lueur dans les mains.
- **Départ** : un rayon quitte le haut de la lune **droit vers le ciel**, 0,24 s avant la fin de l'incantation, pour que
  la suite tombe à l'heure du serveur ; la lune a un éclat, puis revient à son vert d'eau.
- **Châtiment** : la foudre s'abat (la même que celle des autres Prêtres), jamais avant que le rayon soit arrivé en haut.
- **Soins** (Soin, Renouveau, soin instantané, soin de groupe) : une large traînée verte **retombe** sur l'allié, avec
  quelques traits fins autour, puis étoile, anneau au sol et lumière. Le soin de groupe tombe sur chaque allié qui regagne de la vie.
- Une incantation coupée dans le dernier quart de seconde montre un rayon qui n'amène rien : accepté.

## Les sorts de l'ermite (2026-12-24, `hermitFx.ts` et `starHorn.ts`)

Le Prêtre des Nuées, sur son âne, ne lance pas non plus ses sorts de la main. On doit voir d'où ils partent :
- **Soins** (Soin, Renouveau, soin instantané, soin de groupe) : le **soleil pendu à sa crosse** passe du doré au vert,
  se remplit et luit, puis lance une flamme verte **en cloche** jusqu'à l'allié (0,3 à 0,55 s). Étoile, anneau et lumière à
  l'arrivée, comme les soins de la lune. Un soin incanté part un peu avant la fin, pour atterrir à l'heure du serveur.
- **Châtiment** : il se canalise dans la **corne** de l'âne. La corne et les yeux s'allument, la tête se baisse pour viser,
  de petits éclairs crépitent autour de la pointe. Puis chaque coup est un éclair **droit de la corne à la cible**, sans rayon
  vers le ciel. Le cercle de runes sous la cible reste.
- Les autres sorts du Prêtre donnent leur couleur au soleil. Pour les soins et Châtiment, les lueurs réglées sur ses mains sont retirées, pas les sons.
- Le petit soleil qui flottait entre les oreilles de l'âne est retiré : la corne prend sa place.

## Le Bouclier divin et la Colonne de lumière (2026-12-29, `divineFx.ts`)

Demandés « au niveau de la nouvelle DA » ; ils remplacent la bulle dorée et les particules du premier jet. Or sacré
(palette `pretre`), un maillage chacun en plus des briques du trait.
- **Bouclier divin, « l'armure de plumes »** : un ruban d'or file de la main du Prêtre (ou de sa lune, ou du soleil de sa crosse)
  à l'allié, et une coquille de lumière se referme sur lui depuis le sol (0,34 s). Elle est faite de plumes posées comme des
  écailles : contour vif, centre presque transparent. Chaque coup encaissé l'allume du côté d'où il vient, puis une onde
  court sur les plumes. Brisée, elle éclate vers l'extérieur ; à la fin de sa durée, les plumes s'éteignent une à une.
- **Colonne de lumière, « le ciel s'ouvre »** : la flamme du Châtiment pendant l'incantation, puis un rayon vers le ciel. Un
  soleil à runes se dessine au sol, à la taille exacte de la zone ; un anneau part de son centre et touche le bord quand
  la colonne tombe : on lit le temps qui reste pour sortir. De fins rayons tombent de plus en plus vite, puis un trait de
  lumière s'ouvre d'un coup à toute la zone (bord vif, centre transparent, brins de lumière) et se referme en trait. Pour
  l'équipe visée, l'anneau rouge des zones ennemies reste jusqu'à la chute.
- La coquille et la colonne sont peintes par-dessus l'image (`ALPHA_COMBINE`), pas ajoutées : l'or ajouté se perd sur le sable.
- **Lumières modérées** : au premier jet (2,6 pour la colonne) l'éclair noyait le sable et cachait le combattant.

## Projeté en l'air (2026-12-29, `fallGesture.ts`)

Un combattant projeté malgré lui (Coup de bélier, Onde de choc sacrée, Colonne de lumière) bat l'air de ses deux bras tant qu'il vole,
par-dessus l'animation en cours. Pas pour un saut voulu ni pour l'Appel de la foi.

**Coup de bélier, swing de golf** (demande du concepteur, 2026-12-30 ; `golfSwing.ts`) : le bouclier file dans le dos, l'arme s'allonge jusqu'à 2 m, les deux mains la mènent loin en
arrière, puis elle rase le sol et remonte en emportant la cible. Geste codé, posé par-dessus l'animation, réglé par quelques poses clés (`KEYS`) : il vaut pour les deux Gardiens malgré leurs
proportions. Seule la frappe laisse une traînée (`blow` dans `meleeFx.ts`), pas l'élan ni le retour.

## L'Appel de la foi : la main céleste (2026-12-29, `skyHandFx.ts`)
Idée choisie par l'utilisateur parmi trois (ailes de lumière, main céleste, fil de foi). Un rai monte du Prêtre ; une grande main de lumière
tombe sur l'allié, se referme sur lui, l'emporte, le pose près du Prêtre, s'ouvre et remonte. Le serveur déplace l'allié, la main le suit.
- Un seul maillage fait en code (tubes), dans deux poses, ouverte et fermée, que le shader mélange.
- **Leçon** : pas de nom `fx-…` pour une forme qui doit se lire. Sous la lueur des sorts, les doigts se fondaient en une tache blanche. Ici : trois tons
  d'or éclairés depuis la gauche de l'écran, contour ambre, petite lumière.

## Les armes à ramasser (2026-12-29, `disarmMark.ts`)
**Montré à la victime seulement** (décision du 2026-12-29) : les autres joueurs voient les armes s'envoler et le signe au-dessus de sa tête, rien de plus.
Sur les armes éjectées par la Riposte : un cercle de la taille exacte du ramassage, qui se vide avec le temps restant ; deux anneaux qui se resserrent ;
une flèche qui rebondit au-dessus ; des éclats sur les armes. Ivoire et or à bord sombre (`SOLID_MARKS`) : lisible sur le sable clair comme côté nuit,
et aux couleurs d'aucun camp. Le signe au-dessus de la tête (`icons/disarmed.svg`) est un médaillon à l'épée barrée ; ce dessin 2D ne lit que des
tracés `<path>`, sans dégradé ni rotation.

## Pour un nouveau sort

1. Partir des mêmes briques (flamme, tête Fresnel, halo, ruban, étoile, bouffées) plutôt que de nouvelles particules.
2. Donner une **signature** à la classe ou au sort : trajectoire, forme de la tête ou de l'impact, rythme.
3. Toujours un **départ** lisible depuis la main et un **impact** placé devant la cible.
4. Déclarer sa **lumière** (`SpellLight`) pour qu'il éclaire le sol et les personnages.
5. Le régler et le vérifier dans la page de réglage des animations, de jour et de nuit.

## Faille et Idole du Gardien (2026-12-29)

- **Faille** (`riftFx.ts`) : un gouffre presque noir, bords pâles en dents de scie, une mince veine de feu au fond à la couleur du camp, plaques du sol cassé qui basculent le long des lèvres, et éclats de roche qui giclent, rebondissent et restent au sol. Premier
  essai trop doré : il se lisait comme un éclair. Un trou se dit par le noir, la couleur ne sert que de rappel. Les plaques restent basses : la Faille ne coupe pas la vue.
  Des prismes debout en rang (premières dalles) faisaient grossier, comme une palissade (retour du 2026-12-30) : un sol qui casse, ce sont des plaques couchées, irrégulières, de la
  couleur du sol, avec des vides entre elles.
- **Idole** (`idolModel.ts`) : **chaque camp plante la caricature de l'autre** (choisi par le concepteur le 2026-12-30, « juste parfait », à la place d'un totem en facettes jugé trop simpliste).
  L'Aube : un épouvantail de Gloam (yeux en boutons, mèche molle, couvercle de casserole en bouclier) ; le Crépuscule : une Nuée en mouton idiot (laine dorée, clochette, soleil boudeur).
  Deux modèles Tripo (`models/summons/idol-dawn.glb`, `idol-dusk.glb`), bougés en code : ils jaillissent, se dandinent, sursautent aux coups, éclatent. Le visage se tourne vers la caméra de
  chacun et se penche en arrière (davantage pour le mouton, caché par sa laine vu d'en haut). Des anneaux se resserrent vers elle sur 6 m pendant 1,2 s, le moment où elle prend.
  En la plantant, le Gardien ricane (`IDOL_LAUGHS`, une voix par camp, trois prises tirées au hasard, ElevenLabs). Au-dessus de chaque ennemi pris, la tête de l'idole
  dans le médaillon du désarmement (`entrancedDawn.svg`, `entrancedDusk.svg`). Dessins et sources : `~/devProject/tripo-out/idoles/`.

## Bulle, Reflet et Crapaud de l'Arcaniste (2026-12-30)

- **Bulle** (`arcaneFx.ts`, revue par le concepteur le 2026-12-30) : une boule de verre arcanique, claire sur son contour, transparente au centre, parcourue de rubans de lumière. Elle gonfle au
  lancement, reste 0,6 s, puis **rentre dans l'Arcaniste**. Tant qu'elle est active, deux perles de lumière tournent autour de lui avec leur traînée. **À chaque coup reçu elle réapparaît**,
  s'illumine du côté du coup, puis rentre à nouveau ; elle éclate quand elle cède. À ne pas confondre avec les plumes dorées du Bouclier divin.
- **Reflet** : l'image est le personnage du camp (chapeau, cheveux, bâton), tout en lumière violette (voile de couleur, pas de transparence : elle montrerait l'intérieur du modèle). Un anneau et des
  bouffées quand elle se pose ; au retour, un ruban de lumière relie les deux endroits, bouffées au départ et à l'arrivée.
- **Crapaud** (`toadModel.ts`) : construit en code, trapu, yeux globuleux, lèvre boudeuse ; vert et orange pour un personnage de l'Aube, violet et rose pour le Crépuscule. Il avance par bonds, s'écrase à
  chaque réception, et sa gorge gonfle à l'arrêt. Une bouffée à la transformation et au retour. Pas de modèle Tripo : à proposer si le concepteur le trouve trop simple.
  **Deux créatures, selon le lanceur** (choisies et modélisées avec Tripo le 2026-12-30, `toadModel.ts`) : le **crapaud** grognon de Cirra bondit et gonfle sa gorge en coassant (`coassement`) ;
  la **boule d'ombre** furieuse de Vesper marche à petits pas rageurs et se hérisse en ronchonnant (`ronchonnement`). Un cri à la transformation, puis toutes les 2 s environ.
  **Un signe de qui est transformé** reste sur la tête, modélisé en code (`keepsakes.ts`), un par classe et par camp : crinière d'or, chignon et planète, chapeau conique, halo et barbe pour l'Aube ;
  crête blanche, chapeau à éclipse, queue-de-cheval rouge, lune sarcelle pour le Crépuscule. **Une nouvelle classe a besoin du sien.** Planche : `tripo-out/crapaud/4-huit-transformations.png`.

## Le Trait de givre (2026-12-30, `fireballFx.ts` et `iceShards.ts`)

Même vol que la Boule de feu (`HURLED`, un réglage par sort), en glace : **même geste d'incantation que la Boule de feu** (concepteur, 2026-12-30 ; charge accélérée pour tenir en 1 s), une **lance de cristal** se forme devant la main droite (décalée en avant, sinon le chapeau la cache), file en tournant sur un ruban qui ondule (`FROST_WAVE` ; droit, il paraissait trop rigide),
puis **éclate** sur la cible : neuf pointes qui jaillissent et se retirent, vingt-quatre éclats qui volent, rebondissent et restent un instant au sol, un nuage de givre.
Leçon : une lumière bleue forte brûle le sable en blanc ; garder l'éclair d'impact d'un sort de glace très faible.

## Le Tireur (2026-12-30, `marksmanFx.ts`, `mirrorModel.ts`, `smokeFx.ts`)

- **Mirage** : verre ambre et or (Passage reste vert de mer). Bille et rayons des miroirs droits, sans arc ; le miroir s'ouvre comme un éventail, brille quand il tire, éclate en morceaux. Sa glace se tourne vers la caméra : vu par la tranche, il ne serait qu'un bâton.
  Passage : deux rubans croisés entre elle et le miroir. Plein midi : un anneau doré à la taille exacte de la zone.
- **Lancer de la Mirage** : bras tendu en arrière, par-dessus la tête, fouetté tendu vers la cible, retombée en travers du corps (vidéo de référence dans `slingThrow.ts`). Un geste ample se pose ainsi par clés quand aucun clip ne convient.
- **Nightrunner** : ses armes ne sont **pas magiques** (concepteur, 2026-12-30 ; `powderFx.ts`). Décharge : flammes déchiquetées à la gueule du tromblon, plombs chauds, étincelles, fumée brève. Arbalète : un vrai carreau (bois, acier, plumes de jade) qui vole droit et reste planté 1 s.
  Fumigène : couronne de volutes ombrées (`billows.ts`, image dessinée au chargement), qui roule hors de la bombe, bouillonne, puis s'effiloche ; intérieur presque clair. Contrat : un carreau, puis un sceau jade aux pieds de la proie, dont le bord s'épuise avec le temps.
- **Bille de la Mirage** (concepteur, 2026-12-30 ; `beadFx.ts`) : une vraie bille de verre ambre, comme ses fioles, pour l'attaque de base et la Bille de verre. Elle rebondit entière sur sa cible, tombe, refait un petit saut au sol et disparaît (`BOUNCE`), sans éclats : choix final du concepteur, après l'avoir essayée brisée en éclats. Contour sombre, ambre profond et reflet blanc : sans eux, l'orange se perd sur le sable. Taille : 0,32 m (0,58 puis 0,44 m jugées trop grosses). **La Bille de verre est une rafale** (concepteur, 2026-12-30 : on ne la distinguait pas de l'attaque de base) : moulinet du poignet au-dessus de la tête, dix tours par seconde (`slingWhirl`), puis trois billes, une par tour (`VOLLEY`). À cette vitesse l'objet seul semble trembler : une traînée ambre dessine le cercle (`WAKE`). Un seul appel de dessin. Les rayons des miroirs sont de la même couleur (`ambre`).
- **Affiche « Wanted »** (concepteur, 2026-12-30 ; `wantedPoster.ts`) : au-dessus du nom de la proie d'un Contrat, son portrait en sépia, clouée d'un couteau, avec le temps qui reste. En HTML : nette à toute distance (sans ombre portée sur téléphone, où la redessiner coûterait). Les chiffres de dégâts passent à côté.
- **Tromblon à deux mains** (concepteur, 2026-12-30) : canon allongé de 22 cm et fût en bois ; `braced` (`slingThrow.ts`) pose le corps, `supportArm` (`marksmanGear.ts`) amène l'autre main sur le fût. Réutilisable pour toute arme tenue à deux mains le temps d'un geste.
- **Coût du fumigène**, mesuré en Full HD sur un Mac M4 : environ 0,8 ms de carte graphique par nuage (sur 7 à 8 ms par image), rien de mesurable côté processeur ; environ 2 ms quand deux nuages se recouvrent. Les grandes images rondes se dessinent en octogone (`round` de `SpriteLayer`). Pas mesuré sur téléphone.
- **Fumigène** : nuages violets à plat, denses au bord et clairs au centre, pour voir où s'arrête la fumée et qui est dedans. Le premier essai, en petites boules espacées, ressemblait à des buissons : des bouffées larges, sur deux hauteurs, qui se recouvrent.

## Le Bâtisseur et la Nécromancienne (2026-12-30, `worksFx.ts`, `netFx.ts`, `graveFx.ts`, `thrownWeaponFx.ts`)

**Tolla : blanc d'os, contours prune, lueur violette, et la cloche.** Sa signature : la cloche de sa tête sonne (deux anneaux pâles) à chacun de ses sorts.

- **Flétrissure** (refaite le 2026-12-30, le concepteur voulait « un nuage de mouches » et « une fumée de puanteur » à la place des papillons) : pendant la seconde d'incantation, trente mouches sortent du livre une à une et se resserrent autour du bout de la baguette (elles se dispersent si on la coupe) ; au lâcher elles partent en flot et grouillent autour de la cible tant qu'elle pourrit ; elles se resserrent à chaque morsure. Une puanteur vert-jaune monte d'elle (nuées de `billows.ts`), surtout au-dessus de la tête pour laisser voir le combattant. Le sol se fane sous ses pas. Sons : `rassembleMouches` (incantation, arrêté si on la coupe), `mouches` (envol), `nueeMouches` (bourdonnement repris toutes les 2,5 s là où est la cible, arrêté avec l'effet). Pendant l'incantation, le bout de la baguette brûle d'un vert acide de plus en plus vif, et lance un éclat au lâcher (`ember`, formes de `soulSprites.ts`).
- **Effroi** (refait le 2026-12-30, idée du concepteur ; `spectreFx.ts`) : pendant l'incantation, deux spectres sortent du livre et s'enroulent autour d'elle, un coup de cloche toutes les 0,5 s ; au lâcher ils fondent sur la cible, puis tournoient en sens contraires devant et derrière elle tant qu'elle fuit, bouche grande ouverte, en criant (`effroiSpectres`, relancé toutes les 1,1 s). Un visage face caméra, et un linceul en ruban qui suit sa vraie trajectoire (2,3 m au plus), déchiré au bout. Incantation coupée : ils s'effacent.
- **Filet** (rendu magique le 2026-12-30, `netFx.ts` ; c'était une corde éclairée comme le sol, « pas assez magique » pour le concepteur) : un **filet d'âmes** tendu entre deux squelettes possédés.
  - Apparition : le sol se fend en violet, deux colonnes de lumière, ils en sortent en 0,3 s ; le filet se tisse des deux bords vers le milieu.
  - Mailles dessinées par un shader : cœur pâle, bord prune (lisible sur le sable), lumière qui court d'un squelette à l'autre, nœuds plus vifs, voile léger, pied effiloché. On voit les combattants à travers.
  - Squelettes : flammes aux yeux et au crâne, lueur dans les côtes, chaînes de lumière des mains au filet, fumée derrière eux.
  - Au contact d'un ennemi, il s'enfonce, s'illumine et crépite. À la fin, il se défait en éclats et les squelettes tombent en os et en poussière.
  - **Inclinaison** : la caméra regarde de haut ; un filet vertical vu de côté est une ligne. Son pied traîne donc loin derrière, sauf quand il vient vers la caméra, où il pend droit.
  - Lumière au sol faible : trop forte, elle noyait les mailles.
- **Yeux de Tolla** : deux halos jaune pâle (`mountLitEyes`, `ringerGear.ts`), plus vifs quand elle incante, plus faibles vus de face (salon, portraits).
- **Golem** : le sol se fend, des os volent, il en sort en 0,55 s ; mort, il s'écroule en morceaux. Ses pas sont ceux d'un colosse, au son seulement (demande du concepteur, 2026-12-31 : ni la caméra ni le sol ne tremblent) : `golemPas`, joué quand un pied touche terre (`footfall.ts`, partagé avec le sable des pas), un toutes les 0,4 s à la course.
- **Trait de base** : palette `necromancien`, trajectoire en vague. Il part du **bout de la baguette** (`mountWand`), comme tous ses sorts.
- Un maillage de sprites (`SpriteLayer`) pour presque tout, un pour la puanteur, deux pour les spectres, un pour le bout de la baguette, et les craquelures du golem. Le Filet : deux maillages de sprites pour tous les filets, plus un par filet.

**Jabal : la pierre, la poussière, l'ambre.** Pas de magie : ce sont des objets.

- **Pilier** : jaillit avec craquelures et poussière ; au bout de 2 s, son ombre noire marque le sol 1 s, il penche puis tombe d'un coup.
- **Tunnel** : cinq coups de pioche en 1 s, la terre vole d'un côté puis de l'autre, il s'enfonce dans le sol ; à la sortie, gerbe de terre, éclats d'ambre et craquelures. Un trou reste 2,5 s à chaque bout (`WorksFx`). Son : cinq coups calés sur le geste.
- **Dynamite** : dix bâtons empilés, liés de deux cordes, et une longue mèche en boucle (`fuse.ts`) qui brûle de son bout libre jusqu'aux bâtons, exactement le temps qui reste : étincelles, flamme et fumée au point qui brûle. Anneau à la portée de l'explosion (ambre pour les siens, rouge pour l'ennemi), qui bat plus vite à la fin.
- **Pioche lancée** : sa vraie pioche tournoie, sillage d'ambre, éclats de roche à l'impact, et revient dans sa main par le même chemin.

## Les compétences en plus de Jabal, Tolla, Zahra et Knave (2027-01-01, `siegeFx.ts`, `baleFx.ts`, `duneFx.ts`, `trapFx.ts`)

Chacun sa matière, pour qu'on sache d'un coup d'œil qui agit : **bois, fer et pierre** pour Jabal (rien de magique, étincelles ambre, poussière, éclats), **vert des morts**
pour Tolla (palette `malefique`), **sable, or et verre** pour Zahra, **fer, poison et plumes** pour Knave. Briques communes dans `fxBits.ts` : `Bits` (étincelles et
volutes lancées), `Puffs` (bouffées en quatre aplats d'une seule couleur), `GroundHits` (anneau à la taille de la zone et craquelures), `Later` (ce qui vient un peu après).

- **Baliste** : tombe d'un bloc, s'écrase un peu, recule à chaque tir ; carreaux plus gros, à plumes rouges, plantés dans la cible. **Wagonnet** : il sort du sable sous Jabal,
  qui s'y tient debout ; gerbes d'étincelles aux roues ; au choc, le nez à terre, puis le sable l'avale. **Coup puissant** et **Secousse** : vrai coup de pioche, tout part à l'instant où elle
  touche le sol (`PICK_LANDS`) ; la Secousse repart du pied de chaque pilier. **Bouffée de cigare** : sort de sa bouche, remplit exactement le cône.
- **Trait maléfique, Dépérissement, Relève** : feu froid qui se ramasse au bout de la baguette pendant l'incantation. Dépérissement : trois fils de vie tirés de la cible vers elle, puis le crâne (ci-dessous). Relève : puits de lumière, sol fendu, puis le **vrai personnage mort** en silhouette verte, qui flotte.
  - **Dépérissement sur la cible** (retours du concepteur, 2027-01-01 : les flammèches autour du corps ne disaient rien, les dessins plats faisaient
    « symboles 2D »). Un **petit crâne coiffé d'une cloche**, vrai objet de la scène au-dessus de la flèche de cible (`consumeSign.ts`, `skullProp.ts`) :
    modelé par le code, sans fichier, cerné et éclairé comme les personnages. **Deux fils verts** montent des flancs de la cible à sa bouche, gonflés par
    des pulsations qui arrivent quand il l'ouvre ; il grossit pendant 10 s, mâchonne 5 s, puis recrache tout. Un cierge qui fond a été essayé et écarté.
  - **Lien maléfique** (retour du même jour : trop simple, pulsations peu visibles) : deux brins tressés qui tournent, deux boucles autour du torse de la cible, des
    pulsations de Tolla vers elle. Quand des dégâts y passent, un petit crâne fantôme file vers celui qui les prend.
  - **Fils des morts** (`soulThread.ts`, formes `THREAD`, `PULSE`, `GHOST` de `soulSprites.ts`) : aplat vert à bords sombres et cœur pâle. Une pulsation se voit de loin si elle
    **gonfle** le fil (trois fois sa largeur) avec un bord sombre ; un simple éclat de lumière dessus ne se voit pas.
  - **Vie maximale perdue** (accord du concepteur, même jour) : hachurée en violet au bout de la barre de la cible et de l'anneau des
    portraits, qui gardent leur pleine longueur (`lostLife`, hudFrames.ts).
- **Mirage** : sable et lumière ; son camp la voit en transparence, l'ennemi ne voit plus rien du tout (`PlayerVisual.unseen` : ni nom, ni marque, ni pas). Pour son camp, elle est à demi transparente et court courbée, genoux
  fléchis, fronde au repos (`sneak.ts`, retour du concepteur). **Bille assommante** : sa fronde tourne lentement au-dessus de sa tête pendant l'incantation (`slowWhirl`). La bille s'y charge (`chargeAt`, `BeadFx.charge`) : petite et terne, elle grossit et s'allume, son ruban ferme presque le cercle ; éclat et tintement 0,6 s avant le tir, pour laisser le temps de contrer (concepteur) ; incantation coupée, elle s'éteint et le ruban retombe. **Bond des voiles** : salto arrière (`somersault.ts`, retour du concepteur) : bras levés, corps groupé genoux dans les mains, ouverture voiles déployées, réception basse ; calé sur la durée du vol donnée par le serveur, il se termine plus vite si le saut est coupé. **Tornade** : deux entonnoirs de
  sable en aplats, cercle au sol doré pour son camp, rouge pour l'ennemi. **Ricochet** : la même bille d'un corps à l'autre.
- **Piège** : mâchoires ouvertes, visibles de son camp ; l'ennemi le voit s'enfoncer dans le sable, puis plus rien, jusqu'à ce qu'il claque. **Corbeau** : oiseau en facettes qui tourne à 4,3 m
  au-dessus de sa cible et fond sur elle à chaque coup, ailes repliées, puis remonte de l'autre côté (`ravenFlight.ts` ; calé sur les dégâts du serveur, retour du concepteur). **Haut les mains !** : mire sur la cible, du jade au rouge à mesure que le temps passe, ligne pointillée depuis le canon.

Appris : des volutes à moins de 0,7 m de l'axe disparaissent dans les gros corps ; un shader neuf met une demi-seconde à se compiler, le dessiner une fois hors de vue au départ (`SpriteLayer.warm`).

Retours du concepteur, le même jour :
- **Rails du wagonnet** (`cartRails.ts`) : fer sur traverses, ils sortent du sable sous les roues et jusqu'à un mètre devant le nez, puis s'enfoncent derrière lui. Leur sortie suit la **distance** au wagonnet, pas le temps : à 12 m/s, une sortie de 0,14 s arrivait trop tard.
- **Coup de pioche** (`pickSwing.ts`), d'après https://www.youtube.com/watch?v=wMzuli7enQ0 de 2:25 à 2:27 : un grand cercle sur le côté. Mains écartées, le fer tombe derrière la hanche, remonte dans le dos jusqu'à la verticale, bras tendus ; la main haute glisse vers l'autre pendant la descente et le buste se plie en deux. Jamais armé derrière la tête, mains serrées, comme une épée. Il touche à 0,46 s. À l'arrêt, les jambes travaillent aussi : appui sur la jambe arrière quand le fer recule, il se redresse, puis un pas du pied avant, le bassin tourne et le talon arrière se lève. En course, sa foulée garde les jambes.
- **Aveuglé et vision réduite** : médaillons comme « désarmé » (œil barré ; paupière mi-close), à la place des deux yeux fermés violets. Un seul signe à la fois au-dessus d'une tête. Le nom d'un dessin doit différer de celui de `icons/effects/`, sinon c'est ce dernier qui s'affiche.

## Objets de la boutique (2027-01-02, `potionFx.ts`, `drinkGesture.ts`, `crowdFx.ts`)

- **Boire une potion** (1 s, demandé par le concepteur) : la main libre porte une fiole agrandie (0,58 m) aux lèvres, la tête part en arrière, sans arrêter la course ni l'attaque. Un
  bouclier tenu dans cette main s'efface pendant le geste. Les sels sont seulement respirés. À 0,3 s, des rubans de la couleur de la potion s'enroulent autour du corps, qui reste visible au
  milieu : rouges, larges, deux fois vers le haut (vie) ; verts, vers le bas, le poison sort par les pieds (antidote) ; fins et clairs, rapides (sels). Lumière au sol faible (0,45) : plus forte, elle blanchit le sable.
  Son (concepteur, 2027-01-02) : trois gorgées (`gorgee`, deux variantes), à la place du verre et du son de soin du catalogue ; les sels, seulement respirés, gardent le leur. Prises ElevenLabs et montage (`assemble.py`) dans `tripo-out/boutique/sons-deglutition`.
- **Gants, coup doublé** (`gloveFx.ts`, demandé par le concepteur) : une flamme dorée dans le poing (ou à l'arme à distance) dès que le coup part, traînée de lame dorée ; à l'impact, étoile, langues de feu et
  étincelles dorées, sans bouffées blanches (elles cachaient le corps), anneau au sol, arrêt de 0,07 s, son lourd. Chiffre plus gros, doré, avec « ×2 » ; subi, il reste rouge. Lumière au sol à 0,8 : au-delà, elle jaunit tout le sable de l'Aube.
- **Caillou et banane** : un ruban lumineux derrière eux (ambre, or). Le caillou finit en étoile, anneau large comme son étourdissement, et fissure. La peau est modelée dans le code, avec des couleurs
  par sommet : cinq lanières inégales, jaunes dehors, crème dedans, deux retournées, bouts bruns, tige verte.
