# Direction artistique des personnages — Twilight Rift

Choix validés en novembre 2026 sur le casting des 10 personnages (5 classes × 2 camps). À relire **avant de générer tout nouveau personnage**, pour qu'il appartienne au même jeu que les autres.

## Le principe : un même jeu, des personnages singuliers

Tous les personnages partagent le **même style**, mais chacun doit être **reconnaissable au premier coup d'œil** par sa **classe** (sa silhouette) et par son **camp** (son peuple et sa palette). Un nouveau personnage ne doit jamais être une variante de couleur d'un autre : il doit avoir sa propre identité.

En vue de dessus, en pleine mêlée, un joueur doit savoir **qui est quoi** et **dans quel camp** sans lire de nom.

## Le style commun

- Aplats de couleur peints à la main, avec des dégradés doux ; aspect 3D low-poly stylisé ; matières mates.
- Très peu de petits détails, pas de textures bruitées : seules les grandes formes comptent en vue de dessus.
- Palette limitée à 3 ou 4 couleurs par personnage.
- Équipement surdimensionné et lisible (casques, épaulières, chapeaux, cols).
- Proportions **exagérées selon la classe** depuis le 2026-12-23 (voir `recette-personnages.md`, § 1). Celles d'avant, encore
  celles du Barde, étaient les mêmes pour tous :
  - jambes courtes, environ un tiers de la hauteur (entrejambe vers 63 % depuis le haut de la tête) ;
  - mains et bottes un peu grosses, tête un peu grosse mais pas « chibi » ;
  - personnages jeunes (ados ou jeunes adultes) côté camp 1.
- Visage neutre et calme, bouche fermée : les expressions viendront des animations, pas du modèle.
- **Pas de cape** ni rien qui pende dans le dos ou entre les jambes (sinon ça se déforme avec les animations). Les robes longues jusqu'au mollet sont acceptées.

## Une silhouette par classe

| Classe | Rôle | Silhouette |
|---|---|---|
| Gardien | tank | **Bloc** massif : épaules très larges, grosses mains, jambes courtes |
| Arcaniste | mage dégâts | **Cône** : épaules étroites, vêtement qui s'évase vers le bas |
| Lame | dégâts au corps à corps | **V** : épaules larges, taille très fine, agile |
| Prêtre | healer | **Rond**, doux, enveloppé (cols de fourrure, ponchos, robes) |
| Barde | contrôle | **Léger** et vif, vêtements courts et près du corps |

Deux personnages de classes différentes ne doivent pas avoir la même silhouette, même dans le même camp. Un nouveau personnage d'une classe existante reprend la silhouette de sa classe.

## Une identité par camp

| | Camp 1 | Camp 2 |
|---|---|---|
| Peuple | Les **Nuées** (cheveux de nuage) ; Lame de porcelaine ; Barde encore humain | Les **Ombres** (peau bleu-noir, yeux ronds lumineux) ; Barde encore diablotin |
| Ton | Jeune, héroïque, avenant | Sauvage, inquiétant, rusé |
| Couleurs | Franches et nobles : bleu, violet, rouge, crème, or | Peau bleu-noir mate, une couleur de lumière par classe. (Os et fourrure : l’ancien style, abandonné. La peau verte est celle des Nightrunners du public.) |

Casting actuel :

| Classe | Camp 1 | Camp 2 |
|---|---|---|
| Gardien | **Nuée** : trapu, crinière et barbe de cumulus dorés | **Ombre** : colosse à crête blanche, lune noire |
| Arcaniste | **Nuée** : élancée, chignon de nuage mauve, bâton planétaire | **Ombre** : élancée, grand chapeau à éclipse violette |
| Lame | Porcelaine fêlée d'or, chapeau conique, jupe plissée vermillon, deux parapluies de papier huilé | **Ombre** : femme à longue queue-de-cheval rouge lumineuse, deux sabres courbes |
| Prêtre | **Nuée** : vieil ermite sur son âne couleur de nuit | **Ombre** : trapu, lune sarcelle sur le dos |
| Barde | Ado blond, tunique crème brodée de vert, écharpe rouge | Diablotin violet à capuche sarcelle, petites ailes repliées |

Depuis le 2026-12-24, chaque classe n'a plus qu'**une apparence par camp**. Retirés du jeu : les tenues d'origine du Gardien, du Prêtre et de l'Arcaniste, le Moulin, le Brasero, le Bocal, le Phare et l'Arcaniste d'Ombre à capuche (modèles gardés dans `~/devProject/tripo-out/` et dans l'historique).

**Illustration d'accueil** (2026-12-24, remplacée le 2026-12-27 par un combat filmé, voir `gdd-3v3.md`, Interface) : les deux équipes 3v3 face à face dans l'arène (`home-art.webp`) ; dans une fenêtre plus haute que large, le choc des deux Gardiens (`home-art-portrait.webp`). Troisième proposition, l'arène vue d'en haut, avec les sources dans `tripo-out/accueil-3v3/gen/`.

**Illustration peinte de référence** (2026-12-27, style aimé par le concepteur) : l'aperçu des liens partagés
(`packages/client/public/link-preview.jpg`, 1200×630), les deux trios au moment du choc, la faille entre les deux mondes. À reprendre
pour toute nouvelle illustration : méthode, références et prompt complet dans **`illustrations.md`**.

Un nouveau personnage du camp 1 doit pouvoir figurer dans l'illustration d'accueil ; un nouveau du camp 2 doit avoir l'air d'en être l'adversaire.

Dans le lore, le camp 1 est l'**Aube** (soleil, ordre et lumière) et le camp 2 le **Crépuscule** (lune, ruine et obscurité) : voir « Lore » dans `gdd.md`.

## Les noms (choisis par le concepteur le 2026-12-29)

Chaque personnage a un nom, le même dans toutes les langues ; sa classe reste affichée, bien plus petite. Dans le code : `packages/client/src/characters.ts`.

| Classe | Aube | Crépuscule |
|---|---|---|
| Gardien | **Bront** (le tonnerre ; lourd à l'oreille) | **Gloam** (*the gloaming*, le crépuscule) |
| Arcaniste | **Cirra** (le cirrus) | **Vesper** (le soir) |
| Lame | **Kasa** (en japonais, le parapluie et le chapeau conique) | **Rue** (*you'll rue the day* : le regret) |
| Prêtre | **Ambrose** (« immortel » ; un vieux sage) | **Lull** (l'accalmie, *lullaby* la berceuse : apaisant et un peu inquiétant) |
| Tireur (2026-12-30) | **Zahra** (prénom arabe lié à l'éclat, à la lumière) | **Knave** (vieux mot anglais pour « fripouille » ; le K ne se prononce pas) |

Pour un nouveau nom : pensé d'abord pour l'oreille d'un anglophone, court, distinct des autres dans la mêlée, chaleureux à l'Aube, mot de nuit ou d'ombre au
Crépuscule ; vérifier qu'aucun personnage connu d'un jeu proche ne le porte (Hush, d'abord retenu, a été écarté : c'est un agent de Valorant).

## Quatre personnages à venir (2026-12-29)

Choisis avec le concepteur, à dessiner ; le choix définitif se fait sur image. **Deux peuples seulement**, pour ne pas les multiplier : Mirages à l'Aube, Nightrunners
au Crépuscule (les Carats sont écartés pour l'instant). Planches de départ dans `tripo-out/spectateurs/` ; Tireurs : `tripo-out/tireur/concepts/`.

| Personnage | Décidé | Proposé, à valider sur image |
|---|---|---|
| **Tireuse de l'Aube** (Mirage) | Femme agile, fronde et billes de verre en fusion. **Choisie sur image le 2026-12-30** : énorme turban turquoise et sable, grosses lunettes d'ambre (en verre depuis le 2026-12-31 : reflets qui glissent et petite étincelle, `lensShine.ts`), plutôt grande et mince ; dans le dos, deux voiles en éventail de verre-miroir, bien séparées ; fioles d'ambre à la ceinture. Voiles et fioles modélisées à part | Ses deux voiles sont ses deux miroirs : en poser un en retire une de son dos |
| **Tireur du Crépuscule** (Nightrunner) | Tromblon à **un seul canon** ; pistolet-arbalète pour l'attaque de base. Foulard sur le nez, peau qui luit. **Choisi sur image le 2026-12-30** : grand chapeau noir dont le bord remonte en croissant de lune, manteau noir et prune, cartouchière. Armes modélisées à part | Pistolet-arbalète tenu de la main gauche ; le grappin part du tromblon |
| **Jabal, Bâtisseur** (Mirage, Aube seulement) | **Choisi sur image le 2026-12-30** (`batisseur/concepts/2-mineur.png`, à droite) : mineur noir bodybuildé, gros bras un peu exagérés, moustache, cigare à la bouche ; casque à lampe-miroir, foulard et ceinture turquoise, débardeur sable ; pioche tenue à deux mains ; dans le dos, les deux voiles de miroirs de son peuple | Voiles, cigare et pioche modélisés à part ; piliers de grès aux bandes turquoise |
| **Tolla, Nécromancienne** (Nightrunner, Crépuscule seulement ; nom choisi le 2026-12-30, de *toll*, le glas) | **Choisie sur image le 2026-12-30** (`necromancien/concepts/3-vieille.png`, à droite) : petite vieille toute ronde, cloche de bronze fêlée sur la tête, lunettes, gros nez à verrue, peau verte ; grimoire dans une main, baguette d'os dans l'autre | Ses morts : golem d'os coiffé d'une cloche fêlée ; filet tendu entre un squelette rétiaire (trident) et un mirmillon (casque à crête, grand bouclier) |

Contraintes : rien qui pende dans le dos ni entre les jambes ; les gestes des deux Mirages (la pioche surtout) ne traversent pas leurs voiles ; le Bâtisseur ne doit pas se confondre avec le
Gardien de l'Aube, trapu lui aussi.

## Les spectateurs de l'arène 3v3

**Remplacés le 2026-12-25** par les six peuples ci-dessous (Aube : Nuées, Réparés, Carats, Mirages ; Crépuscule : Ombres,
Nightrunners), **peints** et non modélisés : la caméra d'un match ne tourne jamais, chaque spectateur est donc une image dans son
angle. **Chacun est unique** : 74 personnages (hommes, femmes, enfants, vieillards), tous avec leurs habits, leurs accessoires
(chapeaux, lunettes, foulards, livre, éventail, lanterne…) et trois attitudes : calme, et deux façons d'acclamer. Fabrication : `recette-personnages.md`.
- Personne n'est assis deux fois dans le gradin que montre un match ; plutôt une place vide qu'un double.
- Assis par petits groupes d'un même peuple. Ils se lèvent pour acclamer (certains restent assis), sautent, se balancent ou battent la
  mesure ; entre deux exploits, quelques-uns se lèvent d'eux-mêmes. Quand un combattant tombe, le camp qui
  marque exulte, presque personne en face ; les voiles des Mirages s'ouvrent, les nuages des Nuées gonflent, la peau des
  Nightrunners et les yeux des Ombres s'éclairent (un peu plus la nuit aussi).
- Plus grands que nature (28 %) et plus clairs que la pierre, pour être reconnus de loin, mais plus ternes que le sable.
- Dans le gradin du côté de la caméra, on les voit **de dos** (2026-12-26) : 42 des 74 personnages ont deux images de dos, calme et
  acclamation, toujours assis pour ne pas cacher le combat. Chacun peut y être deux fois, loin l'un de l'autre.

Recherche, planches dans `~/devProject/tripo-out/spectateurs/` :
- **Retenus** : Nuées et Porcelaine (celle de la Lame) pour l'Aube, Ombres pour le Crépuscule.
- **Noms des peuples** (Lionnel, 2026-12-25). Aube : **Nuées** (cheveux de nuage), **Carats** (marchands chauves à la peau dorée),
  **Mirages** (nomades aux voiles-miroirs). Crépuscule : **Ombres**, **Nightrunners** (contrebandiers à la peau verte). Le peuple de
  porcelaine : **Réparés** (Aube). En anglais : Cloudborn (Nuées), the Mended (Réparés), Shades (Ombres) ; Carats, Mirages et
  Nightrunners ne changent pas.
- **Écartés** : les objets, plantes ou aliments à la place de la tête, puis les humains dont seule la matière change (Marbre, Éclipse…) :
  Lionnel les trouve trop proches de l'existant.
- **Écartés aussi** : les créatures non humanoïdes de `planches-3/` (essaim, monolithes, fenêtres de ciel…). Lionnel veut des humanoïdes,
  dans l'esprit des champions de LoL, sans les copier.
- **Proposés, à choisir** (2026-12-25, `planches-4/`), Aube puis Crépuscule : Porte-soleil et Doubles d'ombre ; Vitraux et Tailleurs de
  nuit ; Géants de l'aurore et Moitiés d'ombre ; Lève-tôt et Veilleurs ; Danseurs de rayons et Cour du soir ; Marins du ciel et Mineurs
  de lune.
  Lionnel les trouve intéressants **pour de futures classes** ; la recherche continue.
- **Inspiration 40K et Star Wars, sans copier** (2026-12-25, `planches-5/`), Aube puis Crépuscule : Porteurs de cathédrale et Gardiens des
  cloches ; Prêtres des lentilles et Forgerons d'éclipse ; Légion du levant et Légion creuse ; Ordre de l'horizon et Non-vus ; Nomades
  du désert de verre et Contrebandiers d'ombre ; peuples du côté jour et du côté nuit.
- **Aimés par Lionnel dans `planches-5/`** (2026-12-25) : les **Contrebandiers d'ombre à la peau verte** (Crépuscule), les **Nomades du
  désert de verre**, humains aux voiles-miroirs dans le dos, et le **Marchand doré** de la planche 6 (Aube). Le style de dessin de ces
  planches ne lui plaît pas. Creusés dans `planches-6/` : chaque peuple, quatre versions en combattant (1 à 6, au style des cartes de
  classe), puis un personnage de chaque dans quatre styles (7 à 9 : figurine, peint à contours, aplats, encre étirée). **Style à choisir.**
- **À l'essai dans `planches-7/`** (2026-12-25) : une seule grande forme exagérée par peuple, corps aux proportions du jeu, rendu mat de
  figurine. Nightrunners : col en croissant de lune et manteau évasé doublé de nuit. Mirages : éventail de voiles-miroirs plus large
  que le corps. Carats : corps rond, gros bijoux. À corriger pour les Carats : peau jaune, yeux plissés et drapé orange évoquent un moine
  bouddhiste, voire une caricature ; aller vers un or de métal, d'autres yeux et un autre habit.
- **Nightrunners plus sombres** (Lionnel, 2026-12-25 : le rendu de `planches-7/` fait « beaucoup trop pixar ») : visages durs, noir, prune
  et jade, une **peau qui luit la nuit**. Trois planches dans `planches-8/`, dont quatre façons de luire, à choisir. Idée proposée : le
  manteau fermé cache leur lumière, ouvert il la montre.
- **Choix de Lionnel (2026-12-25)** : lueur 1 (toute la peau luit doucement), avec parfois des taches noires sur le corps ; un foulard sur
  la bouche et le nez, comme les braqueurs de banque des westerns. Réservés d'abord au public des gradins ; depuis le 2026-12-29,
  Mirages et Nightrunners deviennent aussi des combattants (voir « Quatre personnages à venir »).

Ce qui suit décrit les **anciens** spectateurs, retirés de l'arène ; leurs modèles sont gardés et pourront inspirer de futurs combattants.

Choix de décembre 2026, d'après trois planches de concepts (une pour l'Aube, deux pour le Crépuscule). Les planches sont gardées dans `~/devProject/tripo-out/spectateurs/planches/` (`aube.jpg`, `crepuscule-nuit.jpg`, `crepuscule-sauvage.jpg`). Les gradins de l'arène des dieux accueillent des **civils des deux camps** : même style et mêmes proportions que les combattants, mais **habits de tous les jours**, sans arme, armure ni casque.

Principe de fabrication : **un personnage de base par peuple**, puis on fait seulement **varier les tenues et la corpulence** (gros, maigres, grands, petits, enfants). Un peuple se reconnaît à sa tête et à sa peau, pas à son costume.

Contraintes communes : celles des combattants (pose A, mains vides, rien qui pende dans le dos), palette de 3 ou 4 couleurs, petit emblème du camp (soleil ou croissant de lune). Chaque peuple doit passer par le squelette et les animations communs : les sabots, antennes, oreilles et ailes repliées restent collés au corps.

### Peuples de l'Aube

Palette : bleu roi, violet, rouge, crème, or, bruns chauds. Ton : avenant, soigné, bourgeois ou artisan.

| Peuple | Description |
|---|---|
| **Humains** | Le peuple des combattants de l'Aube. Citadins et artisans : boulangère grande et maigre en tablier et foulard, marchand très gros à large ceinture et petit bonnet, fillette à tresses en robe crème et écharpe rouge. |
| **Solfaunes** (nouveau) | Faunes du soleil : trapus, petites cornes de bélier dorées, oreilles pointues et velues, bas des jambes couvert de poils et terminé par des sabots. Tunique courte qui laisse voir les jambes. Peau hâlée, poil fauve, touches d'or. |
| **Nains** (nouveau) | Petits, larges et barbus, artisans de la cité : tablier de cuir, manches retroussées, grosses mains. Bruns chauds et cuir, une touche de bleu ou de rouge. |

### Peuples du Crépuscule

Deux familles se partagent les gradins : les **peuples de la nuit**, qui donnent au camp ses couleurs (bleu nuit, indigo, violet sombre, ardoise, argent, blanc lunaire, quelques touches cyan lumineuses), et les **peuples sauvages**, ceux des anciens combattants (peaux vertes, os, fourrure, vert mousse, cuir sombre, rouge terne). Ton : étrange, calme, un peu inquiétant.

| Peuple | Famille | Description |
|---|---|---|
| **Sélènes** (nouveau) | Nuit | Les « touchés par la lune » : peau blanc lunaire ou gris-bleu pâle, deux petites cornes en croissant. Deux corpulences vues : très gros, placide, crâne rond et chauve ; très grand et très maigre, longs cheveux blancs. Tuniques ou robes bleu sombre ou sarcelle, écharpe d'argent. |
| **Vespertins** (nouveau) | Nuit | Peuple chauve-souris : petits et secs, très grandes oreilles, nez plat, pelage ras indigo, petits crocs, petites ailes repliées serrées contre le dos. Veste courte violette et pantalon. |
| **Phalènes** (nouveau) | Nuit | Peuple papillon de nuit : élancés, peau duveteuse gris-bleu, col de fourrure pâle, deux antennes plumeuses, grands yeux sombres. Robe bleu poussiéreux à motifs pâles en forme d'ocelles. |
| **Ombres** (nouveau) | Nuit | Ombres vivantes : larges et lourds, peau noir-bleu mate et lisse, pour tout visage deux yeux ronds cyan lumineux. Tunique d'ouvrier ardoise et ceinture, très simples. |
| **Mycéliens** (nouveau) | Sauvage | Peuple champignon : petits et trapus, large chapeau de champignon tacheté en guise de sommet de tête, peau pâle, tout petits yeux sombres. Tunique de toile de sac. |
| **Ogres** (nouveau) | Sauvage | Énormes et gras, peau vert mousse, petites défenses, gros ventre rond. Gilet de fourrure rapiécé et pantalon court. |
| **Gobelins** | Sauvage | Spectateurs seulement (les combattants sont des Ombres). Gobeline en robe rapiécée et foulard ; enfant minuscule aux oreilles trop grandes, tunique trop grande. |
| **Barbares** | Sauvage | Spectateurs seulement. Humains du Crépuscule. Costauds, tresses rousses, col de fourrure, kilt de laine. |

### Peuples écartés

- **Peuple alouette** (Aube) et **peuple chouette** (Crépuscule) : les têtes d'oiseau ne plaisent pas.
- **Nyctes** (Crépuscule) : les « peau-de-nuit », peau bleu nuit étoilée, cheveux argentés et oreilles pointues ; trop proches d'elfes.

### Méthode des planches

Planches générées avec le modèle nano-banana-3, la planche du casting des dix combattants (`tripo-out/casting/planche-casting.png`) en seule référence de style, et le bloc de prompt habituel adapté à une rangée de sept personnages. Les planches servent à choisir les peuples ; chaque personnage de base sera ensuite généré seul, selon la méthode ci-dessous.

## Les élémentaires de feu de l'Arcaniste (2026-12-20)

Invocation de l'Arcaniste (3v3). Design retenu : le n° 4 de la planche
(`~/devProject/tripo-out/elementaires-feu/planche-1.jpg`, image de face `elementaire-4.jpg`) : **une boule de feu
ronde et renfrognée**, sourcils épais en V, petits bras trapus, **minuscules ailes de flamme** dans le dos, une
crinière de flammes qui part vers l'arrière. Il vole à hauteur de poitrine et tourne autour de sa cible.

Deux versions à comparer :
- **dessinée en code** (`elementalModel.ts`, par défaut), avec les pièces des sorts : le corps est la tête d'un trait
  (cœur pâle, bord de feu, halo), une couronne de flammes qui vacillent, deux bras en boules de feu, deux ailes de
  flamme qui battent vite, le visage renfrogné en aplats sombres ; il ondule, penche dans sa course, éclaire le sol
  autour de lui et éclate en flammes à sa mort ;
- **modèle Tripo Studio** (HD v3.1, 8000 faces, `models/summons/fire-elemental.glb`, à publier), affiché avec
  `?elemental=tripo` dans l'adresse. Pas encore animé : modélisation des ailes et animation à faire ensuite.

## Où sont les planches et les images générées

Tout ce qui a été généré (images, planches, modèles, rigs) est rangé dans `~/devProject/tripo-out/<travail>/`, hors du
dépôt. Les principaux dossiers :

- `casting/planche-casting.png` : la planche du casting des dix combattants, **référence de style de toutes les
  générations suivantes** ; un dossier par combattant généré (`barde-camp1/`, `pretre-camp1/`, `arcaniste-camp2/`,
  `gardien-camp2/`, `lame-camp2/`, `barde-camp2/`, `pretre-camp2/` : image générée, aperçu, rig) et
  `editeur-5-nouveaux.png`.
- `arcaniste-da/`, `gardien-da/`, `lame-da/` : les personnages de base de l'Aube dans la DA actuelle (`image*/` pour
  les images, `modele/`, `rig/`) ; `lame-da/reference-accueil.png`.
- `cartes-classes/` : les illustrations des cartes de classe, `planche-pied.png` et `planche-buste.png`, les références
  par camp et par classe dans `references/` (`aube-arcaniste.png`… `crepuscule-pretre.png`, `planche.png`), un
  dossier par carte.
- `spectateurs/planches/` : les planches des peuples (`aube.jpg`, `crepuscule-nuit.jpg`, `crepuscule-sauvage.jpg`), les
  planches de contrôle (`controle-serie-1.jpg` à `3`, `controle-modeles-1.jpg`) et les découpes par peuple
  (`*-crop.png`) ; un dossier par spectateur (`nain/`, `gobeline/`, `ogre/`…).
- `peuple-ombre/` : recherche du 2026-12-23 sur les **Ombres** en combattants du Crépuscule et sur deux peuples de l'Aube,
  les **Nuées** (cheveux de nuage, retenues) et les **Réparés** (porcelaine et or). Voir « Les Ombres et les Nuées ». Mood board : `moodboard/index.html` ; images : `planches/`.
- `lame-etude/` (2026-12-24) : la **Lame** dans le nouveau style. Retenus : pour l'Ombre, la femme à longue queue-de-cheval rouge lumineuse et ses deux
  grandes lames courbes rougeoyantes (`ombre-choisie.png`) ; pour l'Aube, la porcelaine fêlée d'or en tunique rouge (première
  de `aube-persos.png`), sans cheveux, coiffée du chapeau conique (à gauche de `aube-coiffes-1.png`). Armes : deux
  parapluies de papier huilé (yóuzhǐsǎn) qui s'ouvrent et se ferment selon l'animation, à la place des lames ailées : gestes dans
  `aube-yuzhisan-poses.png`, objet dans `aube-yuzhisan-papier.png`. Couleurs choisies (`aube-couleurs.png`, à droite) :
  rouge vermillon dominant, **safran et bleu canard** en second, porcelaine et or. Image de face pour Tripo : `aube-face.png`.
  Parapluie construit en code (`game/umbrella.ts`, page `umbrella-lab.html`), pas avec Tripo : la lame du sommet et la pointe
  de chaque baleine doivent rester visibles **ouvert comme fermé** (testé). Lumière et ombres peintes dessus (demande du
  2026-12-24, « ça fait plat ») : dégradés, creux entre les baleines, traits de pinceau, facettes de la lame ; les mêmes tout autour, car il tourne.
  Modèle fait le 2026-12-24 (`Aube_Lame`, 2,02 m, fichiers dans `lame-etude/aube-modele/`). Gestes dans `game/heldUmbrellas.ts` : parade derrière
  l'un, roulade et rage avec les deux, dernier coup de la Gangrène en tournant.
  **Tenue refaite le même jour** (l'armure ne plaisait qu'à moitié) : jupe plissée courte sur collant bleu canard, escarpins ouverts
  (`aube-jupe.png` à gauche, `aube-escarpins-face.png`, fichiers dans `aube-escarpins-modele/`) ; l'ancienne est dans `aube-modele/`.
  Tête bien plus levée que les autres (`LOOK_UPS`, 58° au total) : son grand chapeau cachait tout le visage à la caméra du jeu.
  **Lame du Crépuscule** modélisée (`Ombre_Lame`, 2,0 m, `ombre-modele/`) : deux sabres `Sabre_Ombre` de 1,45 m, tête levée (`LOOK_UPS`),
  queue-de-cheval qui flotte à la course et fouette pendant les coups (`game/hairSway.ts`, demande du concepteur).
- `elementaires-feu/` : `planche-1.jpg`, le design retenu `elementaire-4.jpg` et les modèles.
- Autres : `boss-kraken/`, `avatar-troll/`, `essai-style/`, les décors (`chateau-aube/`, `forteresse-crepuscule/`,
  `pont-aube-crepuscule/`, `stele-*`), les insignes (`insigne-aube/`, `insigne-crepuscule/`), l'accueil et itch.io
  (`accueil-aube-crepuscule/`, `references-accueil/`, `itch-banniere/`, `itch-fond/`), `animations-studio/`, les
  anciens essais d'Arcaniste (`arcaniste*/`).

## Contraintes techniques des modèles

- Pose A : bras tendus vers le bas, écartés d'environ 40°, jambes un peu écartées, vue de face à hauteur des yeux, fond uni clair, sans ombre (consigne complète : `recette-personnages.md`, § 2).
- **Mains vides** : les armes sont des objets séparés, ajoutés et placés dans l'éditeur d'apparence.
- Les accessoires collés au corps passent (petites ailes repliées contre le dos), tout ce qui flotte ou pend ne passe pas.

## Méthode de génération (Tripo)

> La marche à suivre actuelle, pas à pas, est dans **`recette-personnages.md`**. Ce qui suit garde l'historique et les réglages.

1. **Image** : génération image à partir d'images (modèle banana_pro), avec en références de style le Gardien, l'Arcaniste et la Lame du camp 1 (image[1] à image[3]), plus une image d'inspiration pour le design (image[4]). Le prompt commence toujours par le même bloc :

   > image[1], image[2] and image[3] show three characters of the same game in ONE shared art style and proportions: hand-painted flat color areas with soft gradients, low-poly stylized 3D look, matte materials, slightly stylized proportions (slightly big hands and head, rather short legs), very little fine detail, neutral calm faces, front view, A-pose, plain white background. Draw a NEW character of this game in EXACTLY that style and proportions.

   puis décrit le design (en précisant « ignore its cartoon style and expression » pour l'image d'inspiration), la silhouette de la classe, l'équipement, la palette limitée, et finit par :

   > NO cape, nothing hanging behind the back. Full body, straight FRONT view at eye level, neutral A-pose with both arms straight down and slightly away from the body at about 30 degrees, both hands open and EMPTY, legs slightly apart, plain white background, no shadow.

2. **Vérifier les proportions** sur l'image avant la 3D. Le générateur refuse souvent de raccourcir les jambes : on les raccourcit alors localement en écrasant la bande du pantalon (gratuit).
3. **3D** : image_to_3d v3.1, smart low poly, 12 000 faces, texture v3.5, éclairage retiré.
4. **Squelette** : rig v3.0, biped, spécification unreal, puis `node scripts/align-tripo-skeleton.mjs <rig> <corps de référence> <sortie> <hauteur>`.
5. **Dans l'éditeur d'apparence**, en Vue de jeu : armes et placements, luminosité, écart des bras. Puis « applique ».

**Variante avec le compte Tripo Studio** (utilisée pour la deuxième série de spectateurs) : l'image est générée ailleurs (nano-banana-3, avec une planche des personnages déjà faits en référence de style), envoyée à Studio, puis image_to_model HD v3.1 à 12 000 faces avec texture et éclairage retiré, rig biped unreal, export GLB. L'export Studio est compressé : `node scripts/decode-meshopt.mjs <export>.glb <sortie>.glb` avant `align-tripo-skeleton.mjs`.

**Lumière peinte et regard vers la caméra** (décidé le 2026-12-23, d'après ce que fait Riot pour League of Legends) :

- Dernière étape pour chaque personnage, une fois aligné et sa lumière propre faite : `node scripts/paint-light.mjs <entrée>.glb <sortie>.glb`. Les textures de Tripo sont molles et plates ; le script assombrit les creux (vers le bleu), éclaircit les arêtes et ce qui regarde le ciel, durcit les détails peints, et éclaircit du bas vers la tête, où l'œil doit aller. La luminosité moyenne et ce qui brille ne changent pas. Toujours repartir du fichier **non peint** (gardés dans `tripo-out/avant-peinture/`), jamais d'un fichier déjà peint.
- Réglages par défaut pour tous, franchement contrastés, sauf le Gardien d'Ombre (`texture=…/gardien/rig-2048.glb`, l'export Tripo 2048, plus net).
- Le jeu relève de lui-même le buste (6°) et la tête (14° de plus) au repos et en déplacement (`game/lookUp.ts`), les bras gardant leur angle : le visage se voit d'en haut. `LOOK_UPS` pour un modèle qui demande un autre angle.
- **Armes** (2026-12-24) : repeintes aussi, originaux dans `tripo-out/avant-peinture/armes/`. Celles de Tripo : `feet=0.85 head=1.15` (et `size=512` pour les trois armes d'Ombre). Celles à palette de couleurs (Hearthfold, Quaternius) n'ont pas de texture à elles : `vertex feet=0.8 head=1.2` peint la lumière sur leurs sommets. Pas faites (fichiers FBX) : la faux, les deux haches, le livre et le sabre doré.


**Personnages « objets »** (tour, phare, bocal) : le rig de Tripo plie leur corps rigide et étire la matière entre les bras et le tronc. On rend donc le corps rigide et on en détache les membres, avec des bouchons aux coupes : `scripts/split-rigid-limbs.py` quand les membres sont rigides eux aussi (le Phare), `scripts/split-soft-limbs.py` quand ils restent souples (manches et jambes du Bocal). Le second passe **avant** `align-tripo-skeleton.mjs`, dans la pose d'origine : la mise en T entraînerait sinon la mante et le ventre avec les bras. Commandes en tête des scripts.

**Vignettes du salon** : `public/pictures/cards/<classe>-<camp>.webp` (432×592) et `-buste` (300×354). Faites par ElevenLabs (`gemini-nano-banana-3`) d'après une capture du jeu et une carte existante pour le style.

**Les Ombres et les Nuées** (choix du concepteur, 2026-12-23) : depuis le 2026-12-24, ce sont **les** personnages du Gardien, du Prêtre et de l'Arcaniste.
- **Une couleur de lumière par classe** chez les Ombres (cheveux, yeux, liserés) : blanc Gardien, violet Arcaniste, cramoisi Lame, vert d'eau Prêtre, ambre Barde. Peau bleu-noir mate, pas de bouche, yeux parfaitement ronds.
- **Proportions exagérées** pour la vue d'en haut : on exagère **la silhouette de la classe**, pas la même recette pour tous (retour du concepteur, 2026-12-23 : l'Arcaniste trapu perdait son allure). Partout : coiffe, mains et armes plus grosses d'environ 40 %, très peu de détails. La caméra (46° de la verticale) laisse voir 72 % des hauteurs : les longues jambes se lisent bien.
  - **Arcaniste** : grand, mince, longues jambes, taille fine, chapeau ou col très large, long manteau évasé (6 têtes, 2,05 à 2,1 m avec la coiffe).
  - **Gardien** : colosse en triangle, épaules deux fois plus larges que les hanches (4,5 têtes, 2,35 m avec la crête, aligné à 2,25 m : à 1,95 m il paraissait petit à côté du Gardien de l’Aube, dont le casque et les épaules sont plus gros).
  - Planches : `planches/ombre-6-elances.jpg` (retenue), `ombre-5-exageres.jpg` (trapue, écartée sauf le Prêtre).
- **La lumière doit se voir d'en haut** : sous un bord de chapeau ou dans une capuche, elle est invisible en jeu. `scripts/paint-shadow-glow.mjs` la peint dans la texture (sans lampe, sans coût) : `brim=` pour un bord de chapeau, `band=` et `tip=` pour une capuche.
- **Arcaniste d'Ombre** (au chapeau ; l'essai à capuche est retiré du jeu), avec le **Bâton éclipse** de la planche `ombre-3-armes.jpg` (anneau ouvert à pointes, lune au centre, lumière violette de la classe ; `peuple-ombre/baton-eclipse/` ; `staff 2.37 stretch=0.12:0.29:2.2 stretch=0.54:0.66:2.8 grip=0.415`, soit 50 % de plus que le Bâton croissant, lumière `235 300 from=0.6 full=0.8 gain=0.95`) ; tenue dans `staffCarry.ts` : bras écarté et bâton planté au repos, dressé en course (l'attaque de base part de la main libre), en travers du dos sous le chapeau pendant un sort ; fichiers `peuple-ombre/arcaniste-chapeau/` et `arcaniste-capuche/`. Les premiers essais trapus sont gardés dans leurs dossiers `trapu/`. Long manteau : `align-tripo-skeleton.mjs … clean-arms` obligatoire, sinon les pans suivent les mains. Lumière : `250 330 gain=0.75 brim=1.68:0.86:0.24` (0.24 : la pente du bord, sinon l'anneau coupe le chapeau en son milieu) et `250 330 from=0.47 full=0.62 gain=0.9 band=1.84:1.9 tip=-0.2:1.79`.
- **Gardien d'Ombre** : un **homme**, crête punk blanche, épaulières en éclipse, Bouclier éclipse et Masse lune noire ; pas de disque dans le dos. Fichiers `peuple-ombre/gardien/` ; crête agrandie pour la vue de haut (`grow-crest.mjs … 1.94 2.06 1.45 1.4`, après l'alignement) ; lumière `0 360 white=0.25 from=0.68 full=0.85 gain=0.9` (corps), armes : masse ronde craquelée à petites pointes et manche fin, celle de la planche `ombre-3-armes.jpg` (`hammer 1.755 stretch=0.34:0.58:2.25`, manche allongé de 40 cm, lumière `150 210 from=0.6 full=0.8 gain=0.95`), bouclier `shield 0.95 depth=0.15` (Tripo le fait deux fois trop épais ; lumière `0 360 white=0.45 from=0.62 full=0.8 gain=0.95`). Au repos, la masse est tenue parallèle au sol, ouverte de 35° vers l'extérieur pour passer à côté du bouclier : poignet retouché dans `animationEdits.json` (`Idle_Shield_Loop`, `hand_r`) ; en course (les huit `Jog_*_Loop` et `Sprint_Loop`) elle part devant et vers l'extérieur, pour ne pas cacher le visage ni toucher le bouclier.
- **Prêtre d'Ombre à la lune** (2026-12-24) : trapu, tête nue bleu-noir, yeux vert d'eau, col de fourrure, manteau matelassé sarcelle, d'après `planches/ombre-5-exageres.jpg`. Il porte sur le dos une **lune faite en code** (`game/backMoon.ts`), tenue par une sangle : elle prend la couleur du sort et grossit pendant l'incantation ; le sort en sort (voir `direction-artistique-sorts.md`). Simple **bâton de bois noueux** dans la main **gauche**, jamais rangé ; l'attaque de base part de la main droite. Fichiers `peuple-ombre/pretre-lune/`.
- **Nuées** (Aube) : cheveux en une seule masse pleine, dans le modèle (ni fumée ni transparence). Depuis le 2026-12-24 ils **vivent** : ils penchent derrière le mouvement, reviennent en souplesse, respirent, avec une lumière douce à l'intérieur (plus forte la nuit) et de rares éclats. Discret : c'est un nuage, pas une lampe.
  - **Arcaniste** (2026-12-24) : fine et élancée comme celle du Crépuscule, chignon de nuage mauve et rose, manteau violet à liseré d'or, sans planètes autour d'elle. **Bâton planétaire** : long manche sombre, un planétaire en tête qui **tourne**, plus vite pendant un sort. Fichiers `nuees/arcaniste/`.
  - **Gardien** : trapu, crinière et barbe de cumulus dorés, armure crème et or, Marteau et Bouclier au soleil. Fichiers `nuees/gardien/`.
  - **Prêtre** (2026-12-24) : le vieil ermite à longue barbe de cumulus, crème et or, une auréole de nuage dressée derrière le crâne (elle laisse la tête visible de dessus). Il **monte en amazone** un petit âne couleur de nuit qui vire à l'aube, crinière et queue de nuage rose, oreilles en croissants d'or, une corne d'or au front. L'âne marche, galope oreilles en arrière, remue la queue au repos et se couche à la mort. **Crosse** de bois à soleil suspendu, brandie pendant les sorts. Fichiers `nuees/pretre-ane/`.

Les spectateurs de l'arène sont vus de loin et nombreux : une fois alignés, `node scripts/lighten-spectators.mjs <modèle.glb>…` les ramène à 3 000 triangles et une texture de 512 px (un modèle déjà allégé est laissé tel quel).

Les modèles générés ne sont pas versionnés (dépôt public) : ils vont dans le bucket S3 des assets.
