# Game Design Document — Arène 3v3 (Twilight Rift)

> Document de référence du mode 3v3, jouable depuis le 2026-12-19 et seul mode du jeu. Il complète
> `gdd.md`, qui décrit le lore et les règles communes (ciblage, contrôles, classes, état des
> personnages…). Il sépare ce qui est **construit**, ce qui est **décidé mais pas encore construit**, ce qui est
> **proposé sans être tranché** et ce qui reste **ouvert**. Les valeurs chiffrées sont provisoires.
>
> Code : `SkirmishRoom` (serveur), règles dans `packages/shared/src/skirmish.ts`, carte `packages/shared/src/maps/arene3v3.json`, bots
> dans `packages/server/src/bots/skirmishReading.ts` et `skirmishBots.ts`. Effets des sorts : `direction-artistique-sorts.md`.
> Mesure des performances : `deploy/README.md`.
>
> Historique : réflexion des 2026-12-15 et 2026-12-16 (sous le nom `format-3v3.md`), prototype le 2026-12-19, document
> renommé et réorganisé le 2026-12-21.

## Intention

Un format accessible : du **3v3 sur
une petite carte**, avec peu de boutons et un combat plus dynamique. Le joueur gagne de l'expérience en jouant,
débloque des compétences et des artefacts.

Le jeu vise un mélange : la **profondeur tactique du combat de groupe** (rôles, synergie de groupe, interruptions, contrôles), avec
un **catalogue de compétences à la WoW ou à la Guild Wars**, dans lequel on choisit un nombre limité de compétences.

**Public visé** : d'abord les joueurs qui aiment le combat de groupe tactique, avec des rôles marqués (2026-12-26 : DAoC n'est
plus qu'une inspiration parmi d'autres, ni le modèle du jeu ni son public de départ). Le tab-target et les rôles marqués sont gardés ; ce qui a vieilli est modernisé (pertes de contrôle longues, dépendance
totale à un autre joueur, rythme lent).

---

# 1. Construit

## Arène

- **Arène ronde de 40 × 40 m**, comme une arène de gladiateurs, avec **2 portes**, une de chaque côté. La **zone
  d'apparition** de chaque équipe est la petite salle (l'enclos) derrière sa porte.
- **Grilles** : elles se referment dès que plus aucun personnage vivant n'est dans un enclos. Qui n'est pas sorti 3 s
  après la trompette est sorti d'office, à 3 m devant la grille. Grilles baissées, on ne rentre plus dans un enclos.
- **Caméra de côté**, la même pour les deux camps (l'Aube à gauche, le Crépuscule à droite) : aucun ne voit plus loin
  devant lui que l'autre.
- **Pas de décompte des survivants** (six joueurs en tout : c'est évident, décidé le 2026-12-20).
- **Lumière de l'arène selon le score et lumière des sorts** (décidées le 2026-12-20) : chaque moitié de l'arène a sa
  lumière. À **égalité** (et donc en début de partie), **coucher du soleil** partout : soleil bas et orangé côté Aube,
  longues ombres, ciel orange, rose puis violet. Le camp qui **mène** gagne sa moitié du ciel : **plein jour** côté Aube
  quand l'Aube mène, **nuit** côté Crépuscule quand le Crépuscule mène ; l'autre moitié reste au coucher du soleil. Les
  deux lumières se fondent sur quelques mètres au milieu, et passent de l'une à l'autre en quelques secondes. Plus une
  moitié est sombre, plus les braséros et les sorts y éclairent : un trait, une flamme dans la main, un impact, une
  zone, une incantation en cours peignent une flaque de leur couleur sur le sable (6 à la fois, dans le shader du sol),
  et les trois plus forts près de la caméra éclairent les personnages. Les halos des traits grossissent dans le noir.
  Pour rester lisibles, les combattants des deux camps s'assombrissent bien moins que le décor, et un liseré bleu pâle,
  le même pour tous, dessine leur silhouette dès le coucher du soleil (2026-12-23, à l'essai).
  Les gradins, leur public et leurs tentures sont plus ternes et plus sombres que le sable, pour que l'œil reste sur
  le combat (2026-12-23, à l'essai).
  Le sol est **une seule grande peinture** (`scripts/paint-arena-floor.py`, 2026-12-25, à l'essai) : dalles usées à demi enfouies
  le long des murs et devant les portes, **emblème dallé** au centre, sur la trappe (soleil côté Aube, phases de la lune côté
  Crépuscule), sable de chaque camp qui se mêle au milieu, traces de combat. Calme au centre, plus riche aux bords.
  Au pied des murs (`game/arenaDressing.ts`, sans collision, à l'essai) : pierres éboulées partout, lierre fleuri et herbes
  sèches côté Aube, lianes et cristaux côté Crépuscule. L'usure du mur (fissures, mousse, joints qui se perdent)
  est dans sa peinture, plus des coulures de pluie ; les gradins ont des assises claires qui détachent chaque rangée, avec tapis et coussins aux
  couleurs du camp ; les six tentures de la piste que la caméra regarde sont peintes une à une
  (`game/arenaDrapes.ts`, image faite par `scripts/paint-arena-drapes.py`), les six d'en face restent simples. Du côté que la caméra regarde, le décor raconte
  de petites histoires (`game/arenaStories.ts`) : deux mosaïques du même duel, où chaque camp montre son champion vainqueur ;
  le compte des victoires gravé par les supporters (le Crépuscule s'en donne une de plus) ; une lame brisée, un
  impact de sort qui couve ; six tentures qui ont chacune vécu ; des traces de pas ; une fleur. Un détail fort par zone, rien
  de lumineux sur le sable du combat.
  Rien ne bouge au vent, ni tentures ni auvents (décision 2026-12-25). Les auvents, leurs poteaux et leurs pointes sont peints
  eux aussi (`game/arenaAwnings.ts`, image faite par `scripts/paint-arena-awnings.py`) ; avec les
  arcades, ils s'effacent seulement là où ils cacheraient un combattant, et restent pleins devant les gradins (2026-12-26,
  `game/halfLight.ts`).
  La pierre est peinte à la main elle aussi (2026-12-25, à l'essai). Murs, gradins et escaliers restent **sobres**, pour la lecture des
  combats (`game/arenaStone.ts`, `scripts/paint-arena-stone.py`). La richesse va aux piliers, aux arches des portes, aux
  braseros et aux deux statues (`game/arenaCarvings.ts`, `scripts/paint-arena-carvings.py`) : soleils levants et or
  côté Aube, phases de lune et étoiles d'argent côté Crépuscule ; les clés de voûte portent les deux emblèmes, coupés par la frontière.
  Le sable du Crépuscule a sa propre couleur, un gris bleuté (avant, un rouge sombre qui se confondait avec les murs) ;
  la nuit est un peu moins noire, et les ombres sur le sable sont plus claires et violettes, pour que celle de la grille
  attire moins l'œil (2026-12-25, à l'essai).
  Réglage « Score » dans l'éditeur de carte (arène 3v3) pour juger les trois cas.
  L'ombre des murs, du portique et de la grille est calculée d'avance, avec des bords doux, comme l'assombrissement du sable
  au pied des murs (`scripts/bake-arena-light.py`) ; celle de la grille glisse quand elle monte. Seuls les combattants ont une
  ombre en direct (2026-12-25, à l'essai). Le décor derrière les gradins ne projette rien : ses
  grands blocs sombres cachaient l'emblème (2026-12-23, à l'essai).
- **Spectateurs** dans les gradins : six peuples peints (Nuées, Réparés, Carats, Mirages ; Ombres, Nightrunners), voir
  `direction-artistique.md`. Quand un combattant tombe, c'est le camp adverse qui exulte : beaucoup se lèvent, chacun à sa façon.

## Interface

Refaite le 2026-12-27 d'après des maquettes validées (retirées depuis).

- **Accueil** : un vrai combat filmé dans l'arène, sans interface ni son, derrière le titre (à l'essai en local, 2026-12-29 : à la première visite, l'arène se dessine
  d'abord sur le papier avec la musique et un narrateur, les combats, le nom du jeu et les logos des outils, puis les combats seuls tournent en boucle) ; un pseudo, « Jouer » et, à côté, « Créer une
  partie » et la liste des parties ouvertes (voir Salons). Son et langue en haut à droite.
- **Salle d'attente** : les deux camps en haut, une phrase qui dit quoi faire maintenant, son équipe au
  milieu, compétences en hexagone ; nacre pour l'Aube, obsidienne pour le Crépuscule. Les personnages y sont en 3D, au
  repos, et font **un geste quand on choisit leur classe** (un par classe et par camp : `hud/lobby/salutes.ts`) : le Gardien
  de l'Aube se frappe la poitrine, celui du Crépuscule défie, bras ouverts ; le Prêtre de l'Aube bénit, celui du Crépuscule danse
  sous sa lune ; l'Arcaniste de l'Aube appelle ses planètes, celle du Crépuscule flotte ; la Lame de l'Aube ouvre ses deux
  ombrelles, celle du Crépuscule danse avec ses sabres. Sur téléphone, seul le sien est en 3D (mémoire), ses alliés sont des images.
- **Chargement** : les deux camps face à face, chaque joueur avec sa barre ; le sien à gauche avec les portraits, les
  adversaires par leur nom seulement (le serveur ne donne pas encore leur classe). Il dure 1 min au plus ; un joueur qui n'a toujours
  pas fini au début du premier combat est remplacé par un bot et revient à l'accueil.
- **Réglages** (accueil, ordinateur seulement) : touches des quatre compétences, de l'attaque automatique et du ciblage le plus
  proche. Gardées par le navigateur (`keyBindings.ts`).
- **Noms des personnages** (en ligne depuis le 2026-12-29 ; liste dans `direction-artistique.md`, code `characters.ts`) : le nom d'abord, la classe bien plus petite à côté ou dessous
  (« Bront, le Gardien »). Le pseudo d'un joueur suit en petit ; celui d'un bot n'apparaît plus que sur l'écran de chargement et dans le tableau de fin. Au-dessus des têtes : le
  pseudo d'un allié joueur, sinon le nom du personnage, avec la classe pour un ennemi.
- **Combat**, style Éclipse : portraits ronds, barre ronde, score des manches en haut. Ses alliés en haut à gauche, l'équipe adverse
  en miroir en haut à droite (2026-12-27) : vie, incantation, effets ; un clic ou un appui cible. Pas de journal des éliminations, pas
  d'annonce écrite du dernier survivant (la voix salue seulement celui qui gagne la manche seul debout).
- **Élimination** : le portrait du vaincu se fend et s'éteint, avec qui l'a tué et avec quoi.
- **Mort** : un bandeau dit qui, avec quoi, les trois derniers coups reçus et leur part des dégâts, et les PV soignés dans la manche.
- **Entre deux manches** : gagnée ou perdue, le score, le meilleur joueur des deux équipes et, depuis le 2027-01-02, l'argent gagné.
- **Fin de partie** : manches gagnées et perdues, puis pour les six joueurs éliminations, dégâts infligés et subis, soins reçus.
  Tout est sur les côtés, le centre de l'arène reste libre. L'XP gagnée n'y est pas encore.
- **Infobulle d'une compétence** au doigt : dans la salle d'attente et avant le combat seulement, jamais pendant.
- **Préparation** : dès l'accueil, une fois la vidéo lancée, l'arène se prépare en arrière-plan (fichiers, carte, shaders ; voir
  `game/arenaKit.ts`).

## Salle d'attente

- Choix du camp (Aube ou Crépuscule, parmi les places encore tenues par des bots), de la classe (Gardien, Prêtre,
  Arcaniste ou Lame) et bouton « Prêt ». Une seule apparence par classe et par camp : Nuées pour l'Aube, Ombres pour le Crépuscule
  (2026-12-24, le choix de skin est retiré). C'est l'hôte qui lance (voir Salons).
- Les bots d'une équipe prennent d'abord le Prêtre et l'Arcaniste qu'aucun de ses joueurs ne joue, puis des Gardiens
  (2026-12-20 : chaque camp a son Arcaniste). Une équipe **entièrement de bots** joue trois des quatre classes, et celle qui manque
  change à chaque partie (2026-12-25) : la Lame est donc en face trois fois sur quatre, et une fois sur quatre il n'y a pas de Prêtre.
- Un nouveau venu rejoint le camp qui a le moins de joueurs. Une équipe peut avoir plusieurs fois la même classe, et ne voit pas les
  classes choisies en face. Un joueur qui part pendant le chargement est remplacé par un bot de la même classe.
- Choix de la **difficulté des bots**, par l'hôte (voir Bots).

## Salons (construits le 2026-12-28)

Toute partie se joue dans un salon, qui garde ses joueurs d'un match à l'autre. **Dans l'interface, un salon s'appelle une « partie »** (« game » en
anglais). Code : `packages/server/src/party.ts` (membres, hôte, score, choix du salon), `rooms.ts` (liste et entrée) ; chaque match reste une `SkirmishRoom`.
La salle `arena3v3`, à compte à rebours, n'est plus proposée par le jeu : elle sert aux scripts.

- **Jouer** entre dans le salon sans mot de passe, avec une place libre, qui a le plus de joueurs ; à égalité, le plus ancien. Un match en
  cours compte aussi. Aucun : il en crée un, ouvert à tous, où sont aussi envoyés ceux qui appuient dans les 15 s.
- **Créer une partie**, à l'accueil et dans la liste, ouvre toujours la sienne, dont on est l'hôte, ouverte à tous au départ (2026-12-28 : remplace « Jouer avec des
  amis », dont le nom laissait croire à un mode à part). Son lien (`/?party=CODE`) suffit pour entrer, même s'il y a un mot de passe. Un vieux lien rouvre le
  salon, avec un mot de passe tiré au hasard.
- **Liste** (bouton « Parties (n) » à l'accueil, s'il y en a) : hôte, places par camp, état et score, cadenas. Les plus remplis d'abord, les complets en bas. Elle ne
  donne jamais le code d'un salon. Code : `hud/RoomList.tsx`.
- **Mot de passe** : l'hôte le met, l'enlève ou le change en salle d'attente (`hud/lobby/RoomAccess.tsx`). Sur téléphone, il ne peut que le mettre ou l'enlever. Lettres et chiffres, sans tenir compte des accents ni des majuscules.
  Essais limités, en mémoire : 20 erreurs en 10 min sur un salon, refus 10 min ; 5 depuis une adresse, 1 min d'attente.
- **Exclure** : l'hôte, depuis la salle d'attente, même un joueur encore au combat. Son onglet et son adresse internet sont refusés tant que le salon existe ; l'adresse
  seulement si aucun joueur resté ne la partage.
- **Pas de compte à rebours** : l'hôte attend du monde ou lance. S'il ne fait rien pendant 60 s alors qu'un autre joueur est prêt, celui-ci (le plus ancien) devient l'hôte.
  Si l'hôte est encore sur l'écran de fin, seul son remplaçant change : il retrouve son rôle en revenant.
- **Onglet oublié** : 10 min sans une action en salle d'attente, le salon sort de la liste ; 30 min, il se ferme.
- **6 places** : un joueur garde la sienne jusqu'à ce qu'il parte, un bot cède toujours la sienne. Un septième est refusé.
- **Départ** : quitter exprès (salle d'attente ou combat) libère la place aussitôt ; onglet fermé, connexion perdue ou écran de fin, elle est
  gardée 60 s.
- **L'hôte** (le premier arrivé) lance la partie quand il veut, sans compte à rebours, même si tous ne sont pas prêts. Il règle le niveau des
  bots. S'il part, le plus ancien prend sa suite ; s'il
  est seulement absent de la salle d'attente, le plus ancien présent décide en attendant.
- **Tableau des équipes** (maquette B, choisie le 2026-12-28), en haut de la salle d'attente : les deux camps côte à côte, les victoires
  de chacun au milieu. Chez les alliés, pseudo, personnage et ses quatre compétences en petites icônes (couronne pour l'hôte, coche pour qui est prêt) ; en face, pseudo et état seulement, jamais la classe ni les compétences. Code :
  `hud/lobby/PartyTable.tsx`.
- **Inviter** : un seul bouton pour tout le salon, visible tant qu'il reste une place, dans l'un ou l'autre camp.
- **Changer de camp**, c'est cliquer en face : une place libre se prend aussitôt (« Rejoindre ») ; si le camp est complet, on propose à
  un joueur d'échanger les places. Il répond Oui ou Non ; sans réponse, la demande tombe après 20 s ou au lancement. Après un Non, on ne redemande pas
  au même joueur pendant 10 s. Une cloche l'annonce. Reçue sur un
  autre onglet, ou dans un autre programme, elle change aussi le titre du jeu et fait clignoter son icône en rouge, et la cloche se répète, jusqu'au retour du joueur ou à la
  fin de la demande. Une seule
  demande à la fois. Chacun garde sa classe et doit se remettre prêt.
- **Trois membres au plus par camp**, en comptant ceux qui sont encore au combat : chacun retrouve son camp à la partie suivante.
- **Au lancement**, un cor de guerre sonne et, pour qui est sur un autre onglet, l'onglet l'appelle jusqu'à son retour : titre changé, icône rouge qui clignote.
- **Rejouer** ramène au même salon, avec le même camp et la même classe.
- **Partie en cours** (2026-12-28) : qui arrive passe par la salle d'attente, où le score des manches s'affiche, choisit son camp et sa classe,
  puis « Entrer ». Il charge l'arène, regarde le combat avec une caméra libre, et **prend la place d'un bot de son camp au début de la manche
  suivante**, à neuf (statistiques à zéro). Le bot remplacé est celui de la même classe, sinon l'équipe garde si possible son Prêtre et son
  Arcaniste. Arène pas encore chargée : à la manche d'après. Partie finie avant : il voit le résultat, puis « Rejouer ». C'est aussi le chemin de retour
  après une connexion perdue ou une page rechargée. On ne lance pas la partie suivante avant la fin de celle en cours.
- **Annonce sur Discord** (2026-12-28) : l'hôte, et lui seul, peut annoncer son salon dans `pvp-meetups`, et retirer l'annonce. Le message donne le pseudo
  de celui qui a annoncé, tant qu'il est là (aucun autre), les places prises par camp, l'état de la partie, un bouton pour entrer et une peinture tirée au hasard parmi quatre (un duel par classe). Il se met à jour, perd son lien quand le salon est plein, et disparaît
  quand le salon se vide, après 3 h, ou à l'arrêt du serveur. Un salon n'est jamais annoncé sans cette demande. Une minute entre deux annonces d'un
  même salon, cinq salons annoncés à la fois et dix annonces par 10 min pour tout le jeu. Code : `packages/server/src/announcements.ts`.
- **Victoires** : parties gagnées par chaque camp, dans le tableau des équipes et à la fin de la partie. Oublié 30 min après le départ du dernier, ou au redémarrage du serveur.

## Spectateurs (construits le 2026-12-28)

- **Regarder** une partie en combat depuis la liste, sans mot de passe, ou depuis l'écran « complet » d'un lien. Un joueur exclu ne peut pas regarder. Voir les deux camps
  n'est pas un risque de triche : l'arène est petite, tout le monde s'y voit. L'état d'un match ne contient ni le code ni le mot de passe du salon.
- **Dans les gradins** : le spectateur prend la place d'un personnage du public (premiers rangs, stand vu de face), avec son pseudo au-dessus, petit et pâle, doré pour soi. La place est la
  même sur tous les écrans. À l'arrivée, la caméra montre sa place puis glisse vers l'arène.
- **Caméra libre**, celle d'un joueur mort. Pas de vue derrière un joueur (jeu isométrique) ni depuis les gradins. L'Aube est en or, le Crépuscule en violet.
- **Entrer dans la partie** : « Rejoindre », s'il y a une place. Il faut le mot de passe, sauf si l'on est venu par le lien.
- **Entre deux matchs**, un écran d'attente ; le match suivant s'affiche seul. De l'écran de fin, on y passe après 20 s.
- **12 au plus par partie** (`MAX_WATCHERS`). Mesuré en local : 72 spectateurs sur 6 matchs ajoutent moins de 4 % d'un cœur.
- **Plus aucun joueur** dans le match : il s'arrête, les spectateurs ne le font pas durer.
- Code : `rooms.ts` (`watchRoom`), `SkirmishRoom.ts` (`receiveWatcher`), `hud/Watching.tsx`, `spectatorSeats.ts` (`watcherPlaces`).

## Chat du salon (construit le 2026-12-28)

- **Dans le salon seulement** : pas en combat, ni pour les spectateurs.
- **Tous ou Équipe** : le choix est collé au champ (Tab passe de l'un à l'autre), « Tous » au départ, puis le dernier choix. Le serveur n'envoie pas les messages d'équipe à l'autre camp.
- **Phrases toutes prêtes**, lues par chacun dans sa langue. Celles qui disent ce qu'on joue partent toujours à l'équipe, quel que soit le choix.
- **Rien n'est gardé par le serveur.** Chaque navigateur conserve les 50 derniers messages reçus, même entre deux matchs ; ils se perdent en rechargeant la page, et qui arrive ne voit pas ce qui s'est dit avant.
- **Ordinateur** : champ sous les personnages (Entrée), les 3 derniers messages au-dessus pendant 12 s, tout le fil quand on écrit, à remonter à la molette. **Téléphone** : bouton bulle avec les non-lus, à la place du ping.
- **Contre les abus** : 120 caractères, 4 messages de suite puis un toutes les 2 s, pas de lien cliquable, insultes courantes masquées (français et anglais, mots entiers), un clic sur un pseudo masque ses messages, exclusion par l'hôte.
- Code : `shared/src/chat.ts` (règles, phrases, insultes), `SkirmishRoom.ts` (`chat`), `hud/lobby/LobbyChat.tsx`.

## Manches et victoire

- **Des manches en match à mort**, sans objectif à prendre. Une manche se gagne en éliminant toute l'équipe adverse ;
  tout le monde revient ensemble à la manche suivante.
- **Victoire à 4 manches gagnantes depuis le 2027-01-02** (voir « Boutique entre les manches »). Avant : 2 manches d'avance (demande du 2026-12-19, à la place des « 2 manches gagnantes » décidées le
  2026-12-16) : 2-0, 3-1, 4-2… Une manche où les derniers meurent ensemble ne compte pour personne : elle est en
  somme rejouée.
- **2 minutes de combat libre au plus par manche** ; passé ce délai, la **zone se resserre** sur le centre en 30 s, pour qu'une manche ne dépasse pas 2 min 30 et une partie en trois manches 8 min. Ce
  resserrement empêche de fuir ou de se cacher : hors de la zone, on perd 10 % de sa vie par seconde, ce qui finit par dépasser les soins.
- **Remise à neuf entre les manches** (vie, recharges), 4 s de pause après la dernière élimination ; chacun revient
  dans son enclos, grilles baissées.
- **Déroulé (depuis le 2027-01-02)** : chargement, puis l'ouverture, 10 s à la première manche seulement : Tyler souhaite la bienvenue aux créatures d'Evenmark pendant que la
  caméra s'approche de toute l'arène (7 s), puis elle revient sur l'enclos, la foule rugit et les grilles se lèvent pendant le décompte 3, 2, 1, puis trompette. Pas de boutique à la première
  manche. Qui arrive en cours d'accueil ne l'entend pas. Durées : `SKIRMISH.intro`, `firstShop`, `shop`, `shopEnter` et `countdown`. Aux manches suivantes, la boutique puis le décompte. Les
  joueurs sont retenus dans leur enclos jusqu'à la trompette.
- **Sons des manches** : quand le combat part, une annonce propre à son camp (fanfare pour l'Aube, thème plus sombre pour le Crépuscule), puis de temps en temps un cor
  de guerre (le premier entre 18 et 30 s, puis toutes les 25 à 50 s), jusqu'à la fin de la manche. Sous tout cela, une **musique de combat** joue sans coupure de
  l'ouverture à la fin du match (demandé le 2026-12-29, à la place des tambours) ; elle baisse quand un commentateur parle. Sons et musique viennent d'ElevenLabs.
- **Fin du match** (2026-12-29, demandé par le concepteur) : la dernière mort est annoncée, puis Cora ou Tyler nomme le camp vainqueur (« Dawn wins the match! »), et
  seulement alors viennent ensemble la musique de victoire ou de défaite et le tableau (5 à 6 s après la dernière mort ; 2 s sans son, 11 s au plus). Code : `Game.endMatch`, `Commentary.matchWon`.
- **Haut de l'écran** : le score des manches ; l'annonce d'une mort, puis le résultat de la manche, dessous (voir Interface).
- **Expérience** : 100 XP à l'équipe gagnante, 40 à la perdante, pour qui est encore là à la fin. Le total est gardé
  par le navigateur en attendant les comptes : il ne débloque encore rien.
- **Quitter un match commencé avant sa fin** (bouton, onglet fermé, connexion perdue, remplacé par un bot) compte comme
  une défaite pour le niveau auto des bots, et ne rapporte pas d'XP. Le navigateur note le match au début et efface la
  note à la fin ; une note restante est comptée au départ ou à la visite suivante.

## Classes et barres

Quatre classes jouables dans les deux camps du 3v3 : **Gardien, Prêtre, Arcaniste** et **Lame** (au Crépuscule le
2026-12-24, à l'Aube le 2026-12-25 ; ses compétences changent avec le camp, voir plus bas). Chacune a **quatre compétences**, plus son attaque de
base (2026-12-19 à trois, deux au premier jet ; la quatrième le 2026-12-20). Ce sont les barres de départ : chacun
compose la sienne en salle d'attente (2026-12-29, section 2, « Choisir ses compétences »).

- **Gardien** : Coup puissant, Charge, Coup de bouclier (geste `Shield_Dash`), Garde (une zone autour de lui). La
  Charge a repris le 2026-12-20 la place du Bond protecteur, qui l'avait remplacée la veille.
- **Coups de base** (décision du 2026-12-25) : une compétence qui ne fait que frapper ne se recharge **jamais en plus de 2 s** ; on
  équilibre par les dégâts. Coup puissant 100 → 65, Entaille 100 → 70 (saignement inchangé), Estoc 220 → 170, tous de 3 s à 2 s.
- **Recharges** (décision du 2026-12-27, demande des joueurs) : **aucune compétence des barres du 3v3 au-dessus de 15 s**. Baissées ce jour-là, avec
  un effet réduit quand il serait devenu presque permanent : Charge 20 → 15 s (stun 4 → 3 s), Garde 20 → 15 s (5 → 4 s), Onde de choc
  sacrée 20 → 15 s, Envol 16 → 12 s, Lune de sang 30 → 15 s (6 → 4 s), Nova de givre 30 → 15 s (root 12 → 8 s), Mur de glace 30 → 15 s
  (toujours 10 s : contourné, il ne gêne plus), Élémentaires 45 → 15 s (20 → 10 s).
- **Vitesse de course** (2026-12-27, demande des joueurs) : 6 → 7,2 m/s (+20 %, `MOVE_SPEED`) ; Nuée, Lune de sang et
  élémentaires, qui la multiplient, accélèrent d'autant. La Charge a sa propre vitesse depuis le 2026-12-29 (40 m/s).
- **Contrôles répétés** (décision du 2026-12-27, à la place de l'immunité de 30 s) : pour chaque type (stun, root, mez), chaque contrôle reçu tient
  **moitié moins** que le précédent, qui que ce soit qui le lance ; après le **3e**, la cible est **immunisée 15 s**, puis le cycle recommence. Il
  recommence aussi après 15 s sans contrôle de ce type (depuis la fin réelle du dernier, brisé ou non). Un contrôle plus court n'écourte
  jamais celui en place, mais il compte. `CONTROL_STEPS` et `CONTROL_RESPITE` dans `combat.ts`, `applyControl` dans `CombatSystem.ts`.
- **Une seule durée par type de contrôle**, quels que soient la compétence et le personnage (même jour) : **stun 3 s** (3, 1,5, 0,75 s), **root 8 s**
  (8, 4, 2 s), `STUN_DURATION` et `ROOT_DURATION`. On équilibre par la recharge, la portée, l'incantation ou une condition ; une exception se
  justifie. La Charge n'ignore plus l'immunité (elle garde ses dégâts et son déplacement). Le Coup de bélier est à 3 s depuis le 2026-12-29 ;
  le Gel (10 s), hors catalogue, est à aligner s'il y entre. Projections, ralentissements et aveuglements : sans limite.
- **Équilibre entre bots** du 2026-12-27 (victoires de l'équipe du Crépuscule ; environ 300 manches par case ou plus, à 6 points près ; Prêtre et
  Arcaniste dans chaque équipe). « Après » : recharges, vitesse et contrôles.

  | Aube contre Crépuscule | Avant | Après, stun 2 s | Après, stun 3 s (retenu) |
  |---|---|---|---|
  | Gardien contre Lame | 53 % | 72 % | 52 % |
  | Lame contre Gardien | 50 % | 49 % | 55 % |
  | Lame contre Lame | 39 % | 56 % | 55 % |

  Le Gardien vit de ses stuns : à 2 s, baisser les dégâts de la Lame du Crépuscule ne suffisait pas. Sans Prêtre, une équipe perd plus
  souvent contre une équipe complète (68 %, contre 58 %).

- **Prêtre** : Soin, Châtiment, Pas de lumière, Onde de choc sacrée (règles détaillées au catalogue du Prêtre,
  section 2).
- **Arcaniste** (entré dans le 3v3 le 2026-12-20) : Boule de feu, Mur de glace, Élémentaires de feu, Nova de givre,
  plus son trait de base. Règles écrites sur le serveur (tests dans `CombatSystem.test.ts`).

| Compétence | Effet | Recharge | Geste |
|---|---|---|---|
| **Boule de feu** (`firebolt`, ex-« Trait de feu ») | 1,5 s d’incantation (2 s jusqu’au 2026-12-20), 250 dégâts. Effet redessiné dans la DA des sorts (`fireballFx.ts`) ; bâton rangé dans le dos, boule préparée puis lancée de la main droite. | — | `KI_MagicAttackDirect1H01_R_Load` puis `_R_Cast` |
| **Mur de glace** (`iceWall`) | Instantané, **visé** : un mur de 10 m se dresse **en travers** de la visée, là où le joueur le pose (de 1,5 à 10 m de lui), pour 10 s (0,8 m d'épaisseur). (Jusqu'au 2026-12-28, il partait des pieds, droit devant.) Personne ne le traverse en marchant (les bots le contournent : il entre dans leur recherche de chemin) ; une téléportation, un bond, une projection ou la Nuée de chauves-souris passent par-dessus. | 15 s | `Sword_GroundPound` (le mur sort à l'impact, 0,36 s) |
| **Élémentaires de feu** (`fireElementals`) | 1,5 s d'incantation : 3 élémentaires foncent sur la cible, la suivent en tournant autour d'elle à 3 m et lui lancent des boules de feu (5 m au plus, 30 dégâts, une par seconde). Ils durent 10 s et disparaissent si leur cible meurt ; un coup quelconque tue un élémentaire. | 15 s | `Mixamo_2H_Magic_Attack_04` |
| **Nova de givre** (`frostNova`) | Instantanée depuis le 2026-12-20 : root 8 s des ennemis à 7 m (15 m, puis 10 m, jusqu’au 2026-12-20) : arrêt net, puis la vitesse remonte régulièrement (la moitié à 4 s, 80 % à 6,4 s) ; les dégâts le brisent ; les racines prennent quand les mains frappent (0,39 s). Effet refait dans la DA (`frostNovaFx.ts`). | 15 s | fin de `Mixamo_2H_Area_Attack_02` |

- **Visée du Mur de glace** (refaite le 2026-12-28, retour Discord « Let us rotate Ice Wall ») : le mur est toujours en travers, le
  joueur choisit la direction et la distance, 10 m au plus. L'emprise du mur s'allume au sol et une ligne en cloche y mène
  depuis l'Arcaniste ; lui seul les voit. Sur ordinateur, la touche (ou la case) ouvre la visée, la souris place le mur, un
  clic gauche (ou la touche à nouveau) le pose, Échap renonce. Sur mobile, le pouce reste posé sur le bouton et glisse :
  plus il va loin, plus le mur est loin (10 m à 95 px) ; le relâcher le pose. Un simple toucher le pose droit devant, à 4 m.
  Le serveur reçoit la direction (`aim`) et le point (`at`), le ramène à portée (1 m de marge pour le retard du réseau), et
  le mur sort à cet endroit même si l'Arcaniste se tourne ou marche avant ; s'il l'a dépassé en courant, le mur
  sort 1,5 m devant lui, jamais sur lui ni dans son dos.
  La visée s'ouvre dès 0,5 s avant la fin de la recharge et pendant une incantation ; plus tôt, un message dit pourquoi, et rien
  ne part. Validée trop tôt, le serveur refuse le mur sans dépenser sa recharge.
- **Le Gel** reste tel qu'il était (incantation de 1,5 s, root 10 s), hors de la barre du 3v3.
- **Les élémentaires** existent en deux versions : dessinés en code dans la DA des sorts (par défaut), ou le modèle
  Tripo Studio (`?elemental=tripo` dans l'adresse). Voir `direction-artistique.md`.
- **Choix faits, à confirmer** :
  - *Mur* : il bloque le déplacement seulement, **pas la ligne de vue** (les sorts passent au-dessus). Il arrête une
    Charge ; il arrête aussi les élémentaires. Qui se trouve là où il surgit est poussé dehors, du côté le plus proche.
  - *Élémentaires* : renvoyés si l'Arcaniste meurt et à la fin de la manche ; ni annonce de mort ni comptés parmi les
    vivants de la manche ; leurs dégâts comptent pour l'Arcaniste. Sans cible, ils prennent celle de l'Arcaniste, ou
    l'ennemi le plus proche de lui (20 m).

### La Lame du Crépuscule : « elle fait saigner, puis elle boit » (2026-12-24)

Les deux Lames ont des compétences différentes, choisies par le camp (`CAMP_ABILITIES` dans `shared/src/skirmish.ts`).

| Compétence | Effet | Recharge |
|---|---|---|
| **Entaille** (`lacerate`) | 70 dégâts, et un saignement : 150 dégâts en 6 s. Jusqu'à 3 saignements ; chaque nouveau relance la durée de tous. | 2 s |
| **Morsure** (`bite`) | Boit tous ses saignements sur la cible : pour chacun, 120 dégâts d'un coup et 120 points de vie rendus. Refusée si la cible ne saigne pas d'elle. | 6 s |
| **Nuée de chauves-souris** (`batSwarm`) | 1,5 s : rien ne la touche, 1,6 fois plus rapide, sort des roots et des ralentissements. Elle passe au-dessus des murs de glace. Chaque ennemi traversé (2 m) saigne une fois. Elle ne peut rien lancer pendant ce temps. | 10 s |
| **Lune de sang** (`bloodMoon`) | 4 s : la moitié de ses dégâts la soigne, saignements compris ; 20 % plus rapide. | 15 s |

- La **Garde** n'arrête pas un saignement déjà ouvert ; elle bloque l'Entaille et la Morsure (bloquée, celle-ci laisse
  les saignements en place).
- La zone qui rétrécit blesse aussi la nuée ; le Mur de glace ne l'arrête plus (2026-12-27).
- **Équilibrage entre bots** (`scripts/balance-skirmish-teams.mts`, plus de 300 manches, Morsure à 6 s au lieu de 10 depuis le 2026-12-25) : à la place du Gardien, son équipe gagne 51 % des
  manches contre l'équipe habituelle. À revoir avec de vrais joueurs.

### La Lame de l'Aube : « elle attend, puis elle punit » (2026-12-25)

| Compétence | Effet | Recharge |
|---|---|---|
| **Estoc** (`thrust`) | 170 dégâts à 5 m. Donne un **Éclat** si la cible incante, ou a frappé ou lancé un sort depuis moins d'une seconde. | 2 s |
| **Ombrelle** (`parasol`) | 1,5 s : ses deux parapluies, l'un devant et l'autre dans le dos (150° chacun, décidé le 2026-12-27), arrêtent les coups **et** les sorts et **renvoient leurs dégâts** à leur auteur ; un Éclat par arrêt. Seuls ses flancs restent découverts (30° de chaque côté). | 10 s |
| **Coup de soleil** (`sunstroke`) | Dépense tous ses Éclats : 170 dégâts pour chacun ; avec 3, aveugle aussi la cible 2 s. Refusé sans Éclat. | 8 s |
| **Envol** (`soar`) | Un bond de 12 m au plus vers un ennemi **ou un allié** ; à l'arrivée, les ennemis à 4 m sont ralentis de 40 % pendant 2,5 s. | 12 s |

- **Éclats** : 3 au plus, 12 s ; chaque nouveau relance la durée. Ils se voient : autant de losanges d'or tournent autour d'elle.
- **Renvoi** (2026-12-25) : l'auteur reçoit les dégâts directs que son coup aurait faits, sans critique ni esquive ; ni les
  contrôles, ni les saignements ne sont renvoyés. **Une exception : la Métamorphose** (décidé le 2026-12-30), qui change alors Vesper en sa propre boule d'ombre, pour toute sa durée, comme si la Lame l'avait lancée. Un coup de mêlée revient aussitôt. Un projectile (trait de base, Boule de feu, boule des
  Élémentaires) **fait demi-tour**, et ses dégâts tombent quand il atteint son lanceur ; il se perd si celui-ci est passé derrière
  un obstacle, ou si elle meurt avant. Les trois éclairs du Châtiment repartent un par un, en ligne droite, sur le Prêtre (120 chacun). Élimination et dégâts comptent pour elle, au nom de l'Ombrelle.
- **L'Ombrelle n'abrite pas les alliés** placés derrière elle (décidé le 2026-12-27) : la seconde protège son dos.
- **Contre l'Ombrelle** : frapper son flanc, ou attendre. Agir la referme, et elle ne donne pas de coup d'arme pendant ce
  temps. Elle n'arrête ni les saignements et poisons déjà posés, ni ce qui surgit sous ses pieds, ni l'invocation des Élémentaires
  (leurs coups, si). Une Charge est arrêtée à l'arrivée.
- **Équilibrage entre bots** (plus de 200 manches par mesure, avec le renvoi) : à la place du Gardien, son équipe gagne 48 % des
  manches contre l'équipe habituelle et 59 % contre celle de la Lame du Crépuscule (Morsure à 6 s ; avec Morsure à 10 s, 63 %, et 55 % avant le renvoi ; Coup de soleil baissé de
  200 à 170 pour compenser). Les bots frappent dans l'Ombrelle ouverte sans se retenir : un joueur attendra.
  Avec l'ombrelle dans le dos (2026-12-27, environ 200 à 250 manches par mesure) : 46 % et 60 %, soit pas de changement mesurable.

## Le « bon moment » (construit le 2026-12-29)

Une compétence de chaque classe donne plus si elle part au bon moment ; ratée, elle garde son effet normal. Principe et suite (nouvelles
classes) : section 2, « Le bon moment ». Règle dans la fiche de la compétence (`timely`, `shared/src/abilities.ts`), récompense dans
`CombatSystem.rewardTiming`, tests dans `goodTiming.test.ts`.

| Classe | Compétence | Le bon moment | Récompense |
|---|---|---|---|
| Gardien | Coup de bouclier | Le coup interrompt une incantation (rien sur une cible immunisée au stun, qui continue d'incanter) | Recharge 10 → 5 s |
| Gardien | Faille | Ouverte pendant une Charge ou la course d'un wagonnet, elle l'arrête (concepteur, 2027-01-01) ; déjà là, sans récompense | Aussitôt relançable (recharge 15 → 0 s) ; la première fissure reste ouverte |
| Prêtre | Onde de choc sacrée | Un ennemi touché incantait | Le prochain sort à incantation est instantané (5 s) |
| Arcaniste | Mur de glace | Dressé pendant une Charge, il l'arrête (un mur déjà là aussi, sans récompense) | Aussitôt relançable |
| Arcaniste | Nova de givre | Son root arrête une Charge, piétinement compris | Aussitôt relançable |
| Lame du Crépuscule | Nuée | Un projectile ou une Charge arrive sur elle, ou une incantation qui la vise se termine | L'auteur saigne une fois (une fois par auteur et par Nuée) |
| Nécromancien | Effroi | Il coupe une incantation | Recharge 15 → 10 s |
| Nécromancien | Filet | Dressé pendant une Charge, il l'arrête (concepteur, 2026-12-31 ; un filet déjà là aussi, sans récompense) | Aussitôt relançable |
| Bâtisseur | Pilier | Dressé à temps, il fait échouer un sort en cachant sa cible, ou arrête une Charge (concepteur, 2026-12-31) | Ce pilier ne compte pas dans la limite de deux : trois à la fois, jamais plus (concepteur, 2026-12-31) |
| Bâtisseur | Wagonnet | Il coupe une incantation en chemin (concepteur, 2027-01-01) | Le choc contre l'obstacle ne l'étourdit pas |
| Lame de l'Aube | Estoc | La cible incante, ou vient de frapper ou de lancer un sort | Un Éclat (depuis le 2026-12-25) |

- **On le sent** (refait le 2026-12-29 : une étoile sur le personnage passait inaperçue) : pour celui qui réussit seulement, la case de la compétence s'illumine
  par-dessus le voile de sa recharge (éclat, anneau, reflet), un mot claque sur son portrait, dans l'esprit du « combo breaker » de Killer Instinct (« Spell Breaker! », « Charge Breaker! », « Untouchable! » ; « Brise-sort ! », « Brise-charge ! », « Intouchable ! »), et la commentatrice le dit. Après une Onde
  de choc réussie, les sorts devenus instantanés s'illuminent aussi. L'Estoc garde son propre signe : l'Éclat gagné. Un élémentaire évité saigne, sans signal.
- **Les mots et la foule** (2026-12-29) : une voix d'annonceuse (Cora ou Tyler, au hasard, voir « Les deux commentateurs ») dit
  le mot, toujours en anglais, à la place des deux notes du début ; seul celui qui réussit l'entend. Toute l'arène entend un « whoa ! » bref du public (trois prises, au
  plus un toutes les 4 s, jamais dans les 6 s qui suivent la clameur d'une mort, qui le coupe). La foule ne baisse pas quand la voix parle (essayé, retiré). Code : `game/announcer.ts`, `ambienceAudio.ts`.
- **Le mot s'entend mieux** (2026-12-31 ; le concepteur ne l'entendait jamais) : il est plus fort (`WORD_VOLUME`, avec un limiteur), le « whoa ! » attend qu'il soit dit pour celui qui réussit, et il passe avant une mort pas encore
  annoncée. Il se tait encore si un commentateur parle déjà. Il reste rare : entre bots, de 0,02 à 0,9 coup au bon moment par manche et par compétence.
- **Les deux commentateurs** (en ligne depuis le 2026-12-29) : Cora et Tyler, à égalité, toujours en anglais, jamais ensemble ; la voix est tirée au hasard. Tout le monde entend les morts :
  chaque personnage a sa façon d'abattre, en deux phrases (« Bront flattens Gloam! »), jamais deux fois de suite la même pour une même paire. Si plusieurs morts arrivent ensemble,
  seule la plus importante est dite ; pendant une phrase, la suivante attend 3,5 s au plus. Les grands moments remplacent la phrase, du plus fort au moins fort : dernier debout (la manche est gagnée par
  le seul combattant encore en vie), équipe éliminée (la dernière mort, par qui en a déjà abattu un autre dans la manche), doublé (deux morts en 10 s), premier sang
  (une fois par match). Une mort due à la zone n'a pas de phrase. Phrases : `game/announcerLines.ts` ; choix : `game/commentary.ts` ; grands moments : `CombatSystem.featOf`.
- **Briser une Charge rend la compétence** (concepteur, 2027-01-01) : recharge remise à zéro aussitôt, pour toutes celles qui brisent une Charge ; le ralentissement du Mur et du Filet et la demi-recharge de la Nova ont disparu. Un même obstacle ne rend sa recharge qu'une fois. Le Pilier, à 1 s de recharge, garde sa récompense. Entre bots (environ 800 manches chacune) : Gardien avec la Faille contre le même avec la Garde 58 % (49 % à la mesure du 2026-12-30, adversaire de départ) ; Arcaniste avec Mur et Nova 48 % contre Gardien, Prêtre, Prêtre ; Tolla avec le Filet 62 % contre Gardien, Prêtre, Arcaniste.
- **Le Wagonnet compte comme une Charge** (concepteur, 2027-01-01) : un Mur de glace, un Filet, un Pilier ou une Faille dressé pendant sa course (incantation comprise) et qui l'arrête récompense son auteur, même si Jabal meurt du choc ; déjà là, non. Passé à travers la Nuée, Jabal saigne. Les bots cherchent aussi à l'arrêter (`wallAgainstCart`).
- **Charge** : 0,4 s de piétinement sur place (course sur place, sable projeté en arrière), 0,2 s d'accélération, puis 40 m/s : 0,75 s à 10 m, 1 s à 20 m,
  1,2 s à 30 m. Un Mur de glace l'arrête dès qu'elle le touche (elle glissait le long avant).
- **Boule de feu et boules des élémentaires** : leur effet vient à l'arrivée, à 30 m/s comme le trait de base (`bolt` dans la fiche). Perdues si le lanceur meurt,
  si la vue est coupée ou si la cible est intouchable à l'arrivée. Pas comptés comme évités par la Nuée : les éclairs du Châtiment déjà lancé et les zones.
- **Bots** : devant un bon moment, six chances sur dix au mieux, presque nulle au plus bas niveau (`SEIZE`, tirée une fois par incantation ou par Charge). Depuis le 2026-12-31, Tolla et Jabal arrêtent aussi les Charges, du Filet et du Pilier, visée plus ou moins juste selon le niveau :
  sur 36 à 123 Charges par mesure, arrêtées par le Pilier 40 % au mieux, 21 % au niveau 0,7, 6 % au niveau 0,3 ; par le Filet 13 %, 13 % et 3 %. Ils le réussissent
  aussi par hasard : par manche, 1,3 à 2,5 Coups de bouclier, 0,3 à 0,5 Mur, 0,6 Nuée ; presque jamais l'Onde ni la Nova.
- **Équilibre entre bots** (part des manches du Crépuscule, environ 400 manches par mesure, avant → après) : équipes identiques avec Gardien 53 → 47 % ; Lame du Crépuscule contre Gardien
  47 → 53 % ; Gardien contre Lame de l'Aube 49 → 50 %. Dans la marge de hasard (5 points). L'Arcaniste fait 15 à 30 % de dégâts en moins contre une équipe avec Gardien.

## Bots

- **Décision** (2026-12-19, `bots/skirmishReading.ts` et `bots/skirmishBots.ts`) : une décision par notes
  (`BotBrain`), avec une lecture commune à l'équipe. Deux chronomètres : le temps qu'il faudrait pour tuer chaque ennemi
  (dégâts possibles de l'équipe, d'après les barres et les derniers coups, moins les soins qu'il reçoit) et le temps
  avant la mort de chaque allié. Le plus court des deux décide entre attaquer et sauver. Une cible commune (la mort la
  plus rapide, le soigneur un peu avant, gardée tant qu'aucune autre n'est nettement plus rapide). Chaque note n'existe
  que si la compétence est sur la barre du bot.
- **Gardien** : il charge qui frappe un allié en danger, ou la cible de l'équipe, de 10 à 30 m ; il lève sa Garde dès
  qu'un allié à 8 m de lui est frappé au corps à corps (d'autant plus vite qu'ils sont nombreux).
- **Prêtre** : il repousse d'une Onde de choc la mêlée collée à lui ou l'ennemi qui incante à 5 m, avant de s'en
  échapper d'un Pas de lumière.
- **Arcaniste** : Nova de givre sur la mêlée qui arrive ou qui tue un allié proche (sa portée est lue sur le rayon du
  sort, moins 1 m), fuite de la mêlée, Boule de feu sur la cible commune. Ses **élémentaires** vont plutôt sur un
  lanceur de sorts ennemi (la cible commune si c'en est un) : un Gardien les écrase d'un coup. Le **Mur de glace**
  coupe la route d'un ennemi de mêlée qui court vers l'allié en danger, ou vers un allié lanceur de sorts qu'il vise.
  Depuis le 2026-12-28, aussi devant lui-même, quand un ennemi de mêlée le vise à 11 m ou moins. Le mur est toujours en travers de
  sa visée : il coupe un chemin vu dans l'axe, pas de côté (`wallCut`, au moins 3,4 m devant un ennemi qui court) ; sinon
  l'Arcaniste va se placer derrière l'allié en danger (`wallSpot`). Équilibre entre bots inchangé (environ 3 500 manches avant
  et après, contre une équipe avec la Lame), pour deux à cinq fois plus de murs levés.
- **Lame de l'Aube** (`SkirmishDawnLame`) : elle garde l'Estoc pour le moment où l'ennemi frappe ou incante (elle le donne tout de suite
  s'il ne fait rien, ou si elle a déjà 3 Éclats), ouvre l'Ombrelle face à ce qui arrive et avance derrière, dépense ses Éclats à 3, pour
  achever ou avant qu'ils ne s'éteignent. Depuis le 2026-12-30, elle lance son ombrelle sur la ligne qui touche le plus d'ennemis (jamais à travers un crapaud ou une nuée), garde le Contre-jour pour couper un sort (sauf celui qu'elle peut
  renvoyer) ou arrêter qui tue, plante son ombrelle quand on tire sur ses proches, et prend l'Aurore quand sa vie est basse. L'Envol la porte sur sa cible, sur qui tue un allié, ou, blessée, près d'un allié loin
  des ennemis.
- **Prêtre et Arcaniste** fuient un ennemi de mêlée à 5 m ou moins, jamais pendant une incantation.
- **Erreur humaine**, même au mieux : un bot remarque un ennemi après 0,3 à 0,8 s et saute 15 % de ses décisions.
- **Les élémentaires ennemis** sont abattus par tous les bots (2026-12-20) : le Prêtre et l'Arcaniste à l'attaque
  automatique (un trait suffit), le Gardien d'un coup. Ils visent ceux qui sont proches ou qui poursuivent leur équipe,
  d'autant plus vite qu'ils frappent le bot ou l'allié en danger ; les soins urgents passent avant. Dans les matchs
  de bots, un élémentaire vit 2 à 13 s au lieu de 20.
- **La mêlée attend la fin du temps de recharge global** ; les bots gardent un petit retard après lui (pas de file).

### Difficulté des bots

Décidée le 2026-12-20 (remplace la règle des 500 XP) : chaque joueur a un niveau de 0 à 1.

- **Le même niveau pour tous les bots, alliés et adverses** (2027-01-02, décision du concepteur : des alliés au mieux contre
  des adversaires faciles, c'était trop avantageux). En auto, la moyenne des niveaux des joueurs présents, les deux camps
  confondus ; si l'hôte choisit un niveau, celui-là pour tous. Recalculé au début de chaque manche, selon qui est arrivé ou
  parti. Entre bots seulement : au mieux. Le niveau auto d'un joueur ne bouge qu'après une partie en auto, selon le réglage de
  l'hôte et non le sien. Code : `updateBotSkill` (`SkirmishRoom.ts`).
- **Auto** (par défaut) : on commence à 0,3 ; une défaite enlève 0,1, une victoire ajoute 0,05, soit un niveau et un
  demi-niveau de l'affichage sur 10, et le niveau reste sur ces pas (0,15 et 0,1 jusqu'au 2026-12-21 : un dixième d'écart
  était un trop grand saut pour un seul match, voir le calibrage). Le navigateur garde
  ce niveau, comme l'XP.
- **Au choix dans le salon** : Facile (0,1), Normal (0,5), Difficile (1, les bots au mieux), fixes quels que soient
  les résultats. Le salon affiche le niveau auto sur 10, avec des demi-niveaux (« 6,5/10 ») depuis le 2026-12-21. Ci-dessous, les niveaux
  sont donnés en valeur brute, de 0 à 1.
- **Ce que le niveau change** (`skirmishBotLevel`) : plus il est bas, plus les bots réagissent lentement, réfléchissent
  moins souvent, hésitent (urgences comprises), ignorent la cible commune, s'acharnent sur un ennemi tiré au hasard et
  secourent tard. À 0,1 (Facile) : 1,9 à 5 s pour remarquer un ennemi, une décision toutes les 0,6 s, trois
  sur quatre manquées et, dans la moitié de ces cas, le bot est distrait (même son attaque automatique s'arrête :
  jusqu'à la décision suivante pour un lanceur de sorts, environ 2 s pour un combattant de mêlée) ; six manches sur dix
  sur un ennemi tiré au hasard.
- **Erreurs d'exécution** (2026-12-21, `misjudge`, de 0 au mieux à presque 1 à 0,1) : les notes de ses
  décisions sont brouillées (jusqu'à 25 points, il choisit parfois une action moins bonne), le Mur de glace part de
  travers (jusqu'à 30°), la Nova part sur une mêlée encore hors de portée (jusqu'à 1,6 fois sa portée, et 15 s de
  recharge perdues), et le Prêtre voit plus tard qu'un allié meurt (urgence ramenée de 5 s à 1,5 s environ). Depuis le
  2026-12-21 aussi : le Gardien lit mal la distance pour sa Charge (jusqu'à 30 % d'erreur, la même pour un ennemi
  toute la manche : il manque des charges possibles, ou en tente une de trop près ou de trop loin, refusée, et reste
  planté jusqu'à sa décision suivante) et charge parfois un autre ennemi à portée que celui choisi (jusqu'à 35 % des
  fois) ; le Prêtre lance son Onde de choc sur des ennemis encore hors de portée (jusqu'à 1,6 fois son rayon) et prend
  parfois son Pas de lumière sans s'être détourné de la mêlée (jusqu'à une fois sur deux).
- **Échelle nettement abaissée le 2026-12-20** : le concepteur a mis 16 manches à battre le niveau 0,1. La courbe tombe
  vite depuis le sommet ; le haut de l'échelle (1, les bots au mieux) n'a pas changé.
- **Calibrage** (2026-12-21, avec les erreurs d'exécution). Des séries de 6 à 8 matchs se sont révélées bien trop
  courtes (le niveau 1, les bots au mieux, contre lui-même gagnait 3 matchs sur 8) ; les chiffres ci-dessous sont sur 20 à 30 matchs.
  - *Contre les bots au mieux*, part des manches gagnées : moins de 10 % jusqu'à 0,65, puis 12 % à 0,7, 21 % à 0,75,
    30 % à 0,8, 34 % à 0,85, 38 % à 0,9, 42 % à 0,95 (55 % pour 1 contre lui-même). Cette mesure sature en bas : elle
    ne distingue pas les bas niveaux entre eux.
  - *Chaque niveau contre celui d'un dixième au-dessus* : le plus faible prend 20 à 40 % des manches selon les
    paliers (de 0 contre 0,1 à 0,9 contre 1), sans palier nettement plus brutal que les autres une fois le hasard
    écarté. La courbe est donc régulière ; c'est le pas d'un dixième qui était trop grand, d'où le pas réduit de
    moitié (affichés en demi-niveaux sur 10).
  - Pour refaire la mesure : `npx tsx scripts/calibrate-skirmish-bots.mts <niveau> [matchs] [niveau adverse]`
    (`SkirmishRoom` sans réseau, une équipe à chaque niveau).
- **Pas encore dégradé par le niveau** : le Coup puissant, le Coup de bouclier et la Garde du Gardien, le Soin et le Châtiment du Prêtre,
  la Boule de feu et les élémentaires de l'Arcaniste (choisis moins bien, mais exécutés parfaitement).

---

# 2. Décidé, pas encore construit

## Habitués des Failles (2027-01-02)

Pour que le jeu ne paraisse pas vide tant qu'il y a peu de joueurs : des bots à personnalité, présents dans des parties permanentes.

- **Décidé par le concepteur** : 3 ou 4 parties en permanence, en attente ou en combat, toutes publiques ; niveau des bots comme
  partout (« Difficulté des bots ») ; des blagues de temps en temps, écrites pour chaque langue, jamais traduites.
- **Proposé** : quatre parties (deux en attente, deux en combat), chaque partie ouverte par un joueur en remplaçant une, sans jamais fermer
  celle où il y a quelqu'un ; douze habitués, six par camp (pseudo, caractère, classe favorite), 2 à 4 par salon, qui arrivent
  toutes les 10 à 40 s et repartent après 2 à 4 matchs. Un joueur qui entre devient l'hôte ; un habitué lui cède toujours sa place. « Jouer »
  préfère un salon où il y a un joueur.
- **Toujours reconnaissables** (proposé) : un petit engrenage près du pseudo (liste, salon, chat, combat), « Habitué des Failles, joué par le jeu » au
  survol ou au toucher. Jamais comptés comme joueurs, ni dans les mesures, ni annoncés sur Discord.
- **Chat** (proposé) : sans IA. Répliques écrites à l'avance, sur les événements du salon et sur quelques intentions reconnues par mots-clés
  (bonjour, « es-tu un bot ? », auquel ils répondent oui, on lance, bien joué, au revoir) ; sinon, silence. Une réplique toutes les 15 s
  au plus par salon, une blague toutes les 3 à 5 min, jamais juste après une défaite. Le concepteur relit les textes.
- **À mesurer avant la mise en ligne** : la charge de deux combats permanents. Trop lourds : en pause quand personne n'est sur le site.
  Aujourd'hui, un match sans joueur s'arrête.

## Barre, catalogue et artefacts (2026-12-16)

- **Barre du 3v3 : 4 compétences + 1 relique**, soit 5 boutons. Les 4 compétences sont en place ; la relique non.
- **Catalogue accumulé** : le joueur débloque des compétences avec de l'expérience et compose sa barre parmi celles
  qu'il possède.
- **Pas de taille limite au catalogue** : de nouvelles compétences à débloquer s'ajoutent au fil du temps.
- **Plus d'ultime** : la notion disparaît. Jusqu'ici, les ultimes n'ont rien apporté de particulier : ce sont des
  compétences comme les autres. Une compétence peut toujours avoir une longue recharge, sans statut à part. À
  répercuter le moment venu dans `gdd.md` (règle « un ultime au plus » de la progression du 2026-11-09) et dans
  l'interface (liseré doré et étoile de la touche 8, infobulle « Ultime », écran de choix des classes).
- **Orientation des compétences** : le catalogue doit apporter, par rapport aux kits actuels, plus de compétences à
  **déclenchement instantané**, plus de **mobilité** et plus de **moyens de défense**.
- **Artefacts** : deux emplacements, une **arme** (passive) et une **relique** (active, le cinquième bouton), choisies
  dans un catalogue accumulé comme les compétences. Un artefact peut donner un **bonus chiffré simple** (par exemple
  +5 % de dégâts). Le nombre d'emplacements étant limité, le prendre, c'est renoncer à un autre : le choix reste
  tactique. Le but est le choix, pas la montée en puissance verticale. **Pas d'armure en artefact** : on se contente
  des armes.
- **Apparences** (skins) : **cosmétiques**, elles remplacent le **personnage entier** (un nouvel asset complet, comme
  dans League of Legends), pas une pièce d'armure isolée.
- **Classes** : trois nouvelles depuis le 2026-12-29, Tireur, Bâtisseur et Nécromancien (voir plus bas), à la place des « mêmes 5 classes pour
  le moment ». Le Barde reste écarté. Le catalogue des classes en place s'étoffe aussi.
- **Contrôles** : les **immunités** seront plutôt **raccourcies** qu'allongées, et les durées (le stun de la
  Charge, passé de 4 à 3 s le 2026-12-27, par exemple) s'ajusteront au fur et à mesure des essais.

## Quatre nouveaux personnages (2026-12-29, réglages provisoires)

Décidés avec le concepteur, à construire. **Tous les chiffres sont provisoires** : la règle du « bon moment » (ci-dessous) peut changer
l'équilibrage et les recharges. Tous les ralentissements sont de 40 %.

| Classe | Aube | Crépuscule |
|---|---|---|
| **Tireur** | la Mirage | le Nightrunner |
| **Bâtisseur** | **Jabal**, un Mirage | — |
| **Nécromancien** | — | **Tolla**, la Sonneuse, une Nightrunner |

- **Une classe exclusive par camp**, pour éviter les classes miroir : le Bâtisseur n'existe qu'à l'Aube (l'ordre bâtit), le Nécromancien qu'au
  Crépuscule (la ruine relève les morts).
- Les peuples des Mirages et des Nightrunners, réservés jusqu'ici aux gradins, deviennent aussi des combattants. Apparence et armes : `direction-artistique.md`, « Quatre personnages à venir ».
- **Avant de valider une nouvelle classe**, savoir esquisser 12 compétences autour d'une mécanique centrale (miroirs, Contrat, piliers…). Elle sort avec 4.

**La Mirage** : « elle place ses miroirs, puis tire dedans ». 1 000 PV ; fronde, 40 dégâts à 25 m toutes les 2 s.

| Compétence | Effet | Règles | Recharge |
|---|---|---|---|
| **Bille de verre** | Une rafale de trois billes de 40 dégâts, plus 60 par miroir qui tire aussi | Moulinet de fronde de 0,4 s, puis une bille tous les 0,1 s, chacune avec ses dégâts (concepteur, 2026-12-30) : on peut n'en arrêter qu'une partie. Une rafale ne recule une incantation qu'une fois, et chaque bille affiche son propre « 40 » (concepteur, 2026-12-30). Instantanée, 25 m, même en courant. Un miroir tire s'il est à 12 m de la cible et la voit | 2 s |
| **Miroir** | Pose un miroir | Visé, à 12 m au plus. Dure 14 s, deux à la fois. Un coup le casse | 2 charges, 7 s chacune |
| **Passage** | Échange sa place avec un miroir | Refusé sans miroir | 10 s |
| **Plein midi** | Ses miroirs éclatent : 150 dégâts à 4 m de chacun, et ralentissement 3 s | Refusé sans miroir. Les dégâts des deux miroirs se cumulent, pas le ralentissement | 15 s |

**Sa fronde vit** (concepteur, 2026-12-30) : elle tourne sans arrêt tant que la Mirage se déplace ; quand elle s'arrête, la poche finit par un léger balancement, de plus en plus petit, avant de s'immobiliser,
pendue au bout du manche.

**Le Nightrunner** : « il choisit sa proie, puis l'abat à bout portant ». 1 150 PV ; pistolet-arbalète, 40 dégâts à 15 m toutes les 2 s.

| Compétence | Effet | Règles | Recharge |
|---|---|---|---|
| **Décharge** | 200 dégâts à moins de 5 m, 90 à 15 m (160 et 70 jusqu'au 2026-12-30, trop faible en jouant) | Instantanée, baisse avec la distance. Un tir bien plus gros que l'attaque de base | 2 s |
| **Contrat** (sa mécanique centrale) | Marque une proie 6 s ; à la fin, elle reçoit 20 % des dégâts que l'équipe lui a faits | 20 m, une proie à la fois, marque visible de tous (affiche « Wanted » au-dessus de la tête, sceau aux pieds) | 8 s |
| **Grappin** | Le tire jusqu'à un ennemi ou un allié | 15 m, en ligne de vue | 10 s, 5 s sur sa proie |
| **Fumigène** | Nuage de 5 m pendant 4 s : on ne vise plus un ennemi à travers | Vaut pour les deux camps, mais les soins aux alliés passent et lui voit toujours sa proie | 15 s |

**Le Bâtisseur** : « il construit, puis fait tout s'écrouler ». 1 350 PV ; pioche à deux mains, 100 dégâts au contact toutes les 2 s.

| Compétence | Effet | Règles | Recharge |
|---|---|---|---|
| **Pilier** | Bloque le passage et la vue 2 s, puis tombe sur 6 m : 100 dégâts et stun 3 s | Visé en deux temps : l'endroit, à 15 m au plus, puis le côté où il tombera. Debout 2 s, 2 m de large, puis 1 s d'ombre au sol avant la chute ; il reste 5 s couché et bloque le passage, plus la vue. Deux à la fois. Gêne aussi ses alliés. (Concepteur, 2026-12-31 : Abattre fusionné dans le Pilier ; recharge et portée renforcées le même jour, avant 6 s et 10 m) | 1 s |
| **Tunnel** | Creuse 1 s à ses pieds, puis ressort où il a visé | De 3 à 15 m (concepteur, 2026-12-31). Passe sous les murs, mais ressort toujours là où l'on peut marcher. Les coups ne le retardent pas, un contrôle l'arrête, impossible enraciné (validé) | 12 s (validé) |
| **Pioche lancée** | 120 dégâts et ralentissement 3 s | 15 m. Il ne frappe plus tant qu'elle n'est pas revenue. (Reprendre la base du Lancer d'arme, qui ne va donc plus au Gardien) | 8 s |
| **Dynamite** | 250 dégâts à 4 m, et fait tomber les piliers proches | Un appui la pose : sa mèche brûle 5 s, puis elle explose ; un second appui la déclenche tout de suite. Visible des ennemis. Un pilier tombe à l'opposé de l'explosion (posée à son pied, à l'opposé du Bâtisseur), avec la même ombre et le même stun | 12 s |

**Le Nécromancien** : « il ferme les issues, puis il laisse pourrir ». 950 PV ; trait magique, 40 dégâts à 25 m toutes les 2 s.

| Compétence | Effet | Règles | Recharge |
|---|---|---|---|
| **Filet** | Visé et posé comme le Mur de glace (de 1,5 à 10 m ; au toucher, 4 m, ou 1,5 m si un ennemi est plus près que 4 m devant elle, depuis le 2026-12-31), puis les deux squelettes marchent **tout droit**, le filet tendu entre eux : il pousse les ennemis (demande du concepteur, 2026-12-30) | 8 m de large, 4 s, 5 m/s. On ne peut pas frapper les squelettes : on contourne, on passe par-dessus (bond, téléportation), ou un Mur de glace ou un pilier l'arrête | 12 s |
| **Golem** | Fonce sur la cible, bloque le passage aux ennemis (pas aux alliés), 30 dégâts et ralentissement bref | 450 PV, un seul à la fois, jusqu'à sa mort ; peut être soigné. Cible morte : celle du Nécromancien, sinon l'ennemi le plus proche du Golem. Rappuyer l'envoie sur une autre cible, sans recharge | 15 s après sa mort |
| **Flétrissure** | 320 dégâts magiques en 8 s (240 jusqu'au passage à 1 s d'incantation) | 1 s d'incantation (concepteur, 2026-12-30 : trois compétences sur quatre étaient instantanées), 25 m, une par cible ; relancée, elle repart de zéro | 2 s |
| **Effroi** | La cible fuit 3 s sans contrôle | 1,5 s d'incantation, 20 m. Les dégâts ne le brisent pas. Suit la règle des contrôles répétés | 15 s |

- **Contrat** : compte les dégâts de toute l'équipe, les siens compris, et tombe d'un coup à la fin ; il s'arrête si la proie meurt.
- **Bille de verre** et rayons des miroirs partent ensemble, chacun de son point de départ. Un miroir sans ligne de vue ne tire pas.
- **Pilier couché ou debout** : qui se trouve là où il arrive est poussé dehors, comme avec le Mur de glace. Jamais coincé : si la sortie la plus proche donne contre le décor ou dans un recoin fermé, il sort ailleurs. La dynamite prise dessous roule à côté. La limite de deux compte tous les piliers, debout, en chute ou couchés : un couché disparaît d'abord, sinon le plus ancien, et sa chute avec lui. Exception : celui dressé au bon moment ne compte pas, même couché.
- **Golem** : proposé, 1,5 s de ralentissement par coup, un coup toutes les 2 s ; il court à 6 m/s.
- **Filet** : pousse l'ennemi devant lui sans dégât ; les alliés le traversent (proposé).
- **Mort du lanceur ou fin de manche** : miroirs, piliers, dynamite et invocations disparaissent.
- **À surveiller** : la seconde d'ombre du Pilier (touche-t-on assez ?) ; un stun de 3 s par Pilier avec 1 s de recharge (mesures ci-dessous) ; le ralentissement du Golem, qui doit cesser avant son coup suivant ; le Golem
  ne doit coincer personne dans un angle ; Flétrissure brise le root de la Nova de givre d'un allié ; Bâtisseur contre Nécromancien, à mesurer.
- **Pilier et Tunnel, mesures du 2026-12-31** (Jabal, Prêtre, Arcaniste, bots, 46 à 84 manches chacune, donc à une dizaine de points près), manches gagnées avec une recharge du Pilier
  de 1 s, puis de 3 s : contre Gardien, Prêtre, Arcaniste 64 et 36 % ; contre Nécromancien, Prêtre, Arcaniste 60 et 40 % ; contre Lame, Prêtre, Arcaniste 20 et 15 %. Avec la limite de deux, 1 s ne fait pas pleuvoir les stuns : le troisième annule le plus ancien.
  Remesuré à 1 s avec celui du bon moment en plus (78 à 124 manches) : 66 % contre le Gardien, 53 % contre le Nécromancien, 12 % contre la Lame.
- **Construit le 2026-12-30, sorti le 2027-01-01** (PR 130, décision du concepteur) : le Bâtisseur (Aube seulement) et le Nécromancien (Crépuscule seulement) se choisissent au salon et les bots les jouent. Une Charge s'arrête au premier golem ennemi sur sa route. Un ennemi collé à la Nécromancienne est pris par le Filet.
- **Choix faits en codant** (les trois premiers validés par le concepteur le 2026-12-30 : chute imparable, troisième pilier, dynamite sur tous les piliers à 4 m ; les autres proposés) : la chute d'un pilier ne s'esquive, ne se bloque et ne se pare pas, on sort de l'ombre. L'explosion de la dynamite est arrêtée
  par une ombrelle tournée vers elle (250 renvoyés) et par un pilier debout, pas par la Garde ; au bout de ses 5 s de mèche, elle explose et se recharge aussi. Pioche lancée : l'ombrelle la
  pare, la Garde non . Coup du Golem : un coup de mêlée, arrêté par la Garde et l'ombrelle. Le Golem empêche d'avancer mais ne pousse
  personne, et arrête une Charge dont il n'est pas la cible. Le Golem se lance à 25 m, le Filet se vise ; tous deux sans incantation. Le filet va tout droit, coupe l'incantation de qui il pousse,
  et passe quand quelqu'un est coincé contre un mur. Effroi : magique, le Cri de ralliement en protège ; il fait tomber ombrelle et Rempart.
- **Nouveau dans le code** : obstacles temporaires qui coupent la vue, charges d'une compétence, corps qui bloquent, obstacle mobile, soin d'une invocation, fuite forcée.

## Compétences en plus pour Jabal, Tolla, Zahra et Knave (2027-01-01)

**Construites le 2027-01-01** avec ces chiffres (règles, bots, effets, sons, icônes peintes, textes), à essayer par le concepteur. *(proposé)* : pas encore validé.

| Perso | Compétence | Effet | Portée | Incantation | Recharge |
|---|---|---|---|---|---|
| Jabal | **Baliste** | Tourelle de 300 PV, 12 s, 60 dégâts toutes les 2 s à 20 m sur sa cible | posée à 8 m | 1 s | 15 s |
| Jabal | **Coup puissant** | 150 dégâts *(proposé)* ; abat un pilier au contact, du côté où il frappe | 3 m | — | 2 s |
| Jabal | **Wagonnet** | Jabal est dedans. File à 12 m/s jusqu'au premier mur ou obstacle. Au passage : 100 dégâts, projeté de côté, incantation coupée. Là où il s'écrase : 150 dégâts et stun 3 s à 3 m, **Jabal compris**. Aucun contrôle ne l'arrête, seulement un obstacle (pilier, Mur de glace…) | toute l'arène | 0,5 s | 15 s |
| Jabal | **Bouffée de cigare** | Coups d'arme ratés 2 s, portée des sorts réduite 3 s | cône 6 m | — | 12 s |
| Jabal | **Secousse** | 80 dégâts, interrompt, ralentit 2 s ; chaque pilier debout la relaie à 4 m autour de lui | 5 m | — | 12 s |
| Tolla | **Trait maléfique** | Projectile vert : 160 dégâts, 220 sur une cible sous Flétrissure | 25 m | 1,5 s | — |
| Tolla | **Dépérissement** (*Wasting* ; `consumption` dans le code) | 25 % de vie maximale en moins, perdus en 10 s ; 15 s en tout, ou jusqu'à sa mort | 25 m | 1,5 s | 15 s |
| Tolla | **Relève** | Un joueur mort, allié ou ennemi, revient en spectre volant phosphorescent : 300 PV, 8 s, 50 dégâts toutes les 2 s. Jamais sans joueur mort ; le Golem ne compte pas | 20 m | 1,5 s | 15 s |
| Tolla | **Lien maléfique** | 5 s. Tolla frappée : la moitié passe à la cible. La cible frappée prend tout, Tolla en subit 25 % en plus. Casse au-delà de 15 m (variable de réglage). Lien spectral bien visible entre les deux | 15 m | — | 15 s |
| Zahra | **Mirage** | Invisible 3 s, ou jusqu'à sa prochaine action | soi | — | 15 s |
| Zahra | **Bille assommante** | 60 dégâts, stun 3 s | 20 m | 1,5 s | 15 s |
| Zahra | **Bond des voiles** | 8 m en arrière, libère des ralentissements | soi | — | 10 s |
| Zahra | **Ricochet** | 120 dégâts, puis 80 et 50 sur deux ennemis proches | 25 m | — | 2 s |
| Zahra | **Tornade de sable** | Avance lentement, au hasard autour de la direction visée. *(Proposé : 2,5 m de rayon, 3 m/s, 6 s ; dedans, 40 dégâts par seconde, ralenti, portée des sorts réduite)* | devant elle | 1 s | 15 s |
| Knave | **Carreau empoisonné** | 150 dégâts en 6 s, soins reçus réduits de 50 % | 20 m | — | 6 s |
| Knave | **Haut les mains !** | 3 s : la première compétence de la cible est coupée et lui coûte 200 dégâts ; son attaque automatique attend (2027-01-02). Sans lien avec le Contrat | 20 m (10 m avant le retour du concepteur, 2027-01-01) | — | 12 s |
| Knave | **Coup de crosse** | 60 dégâts, repousse de 10 m, interrompt | 3 m | — | 10 s |
| Knave | **Piège à loup** | 60 dégâts et root 8 s au plus. Légère animation à la pose, puis invisible pour les ennemis. Deux en réserve, posés sans attendre ; refusé tant que les deux sont là. Une cible déjà enracinée n'en déclenche pas un autre | posé à 7,5 m (5 m avant le retour du concepteur, 2027-01-01 ; aucun effet entre bots) | — | 15 s par piège, à partir du moment où il se referme |
| Knave | **Corbeau voleur** | Harcèle 6 s (25 dégâts par seconde). Dès qu'une protection est sur la cible, il la vole et la rapporte aussitôt à Knave | 20 m | — | 15 s |

- **Zahra** : deux compétences au plus liées aux miroirs, pour que Miroir ne soit pas obligatoire. Ses miroirs deviennent infranchissables **pour tout le monde**, elle comprise : on les contourne.
- **Corbeau** : il ne vole que des protections (Bouclier divin et Bulle aujourd'hui), pas le Renouveau ; la boutique en ajoutera.
- **Choix faits en codant, à confirmer par le concepteur** :
  - Dépérissement : à la fin, la vie maximale revient, pas la vie perdue avec elle.
  - Haut les mains ! : une incantation déjà commencée déclenche le tir à sa fin (et elle est coupée).
  - Mirage : sa prochaine attaque ou compétence la montre ; une zone, un piège ou un wagonnet peut toujours la toucher. Un ennemi qui la ciblait perd sa cible, et rien ne trahit sa place (chiffres de dégâts, sons, corbeau, carreau planté). Le serveur envoie pourtant sa position et celle des pièges à tous : un client modifié les verrait.
  - Wagonnet : un miroir l'arrête aussi, même allié. Il prend toujours les 150 dégâts du choc, même quand il évite le stun.
  - Secousse : les 4 m du relais se comptent depuis le bord du pilier.
  - Corbeau : si Knave porte déjà un bouclier volé, le plus gros des deux reste.
  - Relève : sans mort ciblé, le plus proche à portée se relève.
- **Barres préparées des bots et mesures** (Prêtre et Arcaniste avec chacun ; 400 matchs par barre) :

| Personnage | Barre | Manches gagnées |
|---|---|---|
| Zahra (en face : Lame, Prêtre, Arcaniste) | Bille de verre, Ricochet, Bille assommante, Bond des voiles | 76 % |
| | Bille de verre, Miroir, Plein midi, Mirage | 35 % |
| | Bille de verre, Ricochet, Tornade de sable, Bond des voiles | 77 % |
| Knave (en face : Gardien, Prêtre, Arcaniste) | Décharge, Contrat, Grappin, Carreau empoisonné | 68 % (carreau à 6 s) |
| | Décharge, Haut les mains !, Coup de crosse, Piège à loup | 86 % (crosse à 10 m, deux pièges en réserve, en joue à 20 m ; 79 % en joue à 15 m, 75 à 76 % à 10 m) |
| | Décharge, Contrat, Corbeau voleur, Fumigène | 63 % |
| Jabal (en face : Lame, Prêtre, Arcaniste) | Pilier, Coup puissant, Secousse, Dynamite | 34 % |
| | Pilier, Coup puissant, Baliste, Bouffée de cigare | 31 % |
| | Coup puissant, Wagonnet, Tunnel, Secousse | 43 % |
| Tolla (en face : Gardien, Prêtre, Arcaniste) | Trait maléfique, Flétrissure, Golem, Effroi | 67 % |
| | Trait maléfique, Flétrissure, Dépérissement, Filet | 72 % |
| | Trait maléfique, Filet, Relève, Lien maléfique | 49 % |

  À lire avec les barres de départ, dans les mêmes conditions : Zahra 28 %, Knave 49 %, Jabal 19 %, Tolla 55 %. « Haut les mains ! », Coup de crosse et Piège à loup ensemble (86 %) dépassent ce qui a été écarté ailleurs. **Le Ricochet change tout pour Zahra** (120 dégâts toutes les 2 s, sans incantation) : à régler avec le concepteur.
- **Boutique entre les manches** : voir « Boutique entre les manches ». Pas de compétence du Prêtre contre les afflictions en attendant.

## Choisir ses compétences (2026-12-29)

- En salle d'attente, chaque joueur compose sa barre : **quatre compétences libres**, sans compétence imposée (l'attaque de base reste à tout le monde).
- Tout est ouvert pour l'instant, sans déblocage. Choix gardé par classe et par camp dans le navigateur, barre de départ par défaut (décidé).
- **Construit le 2026-12-29** (maquette B, le grand catalogue) : « Changer » ouvre toutes les compétences de la classe côte à côte ; on en choisit une, puis la case où
  elle va. Deux compétences de la barre s'échangent. Prêt, on ne change plus rien. Code : `hud/lobby/AbilityBook.tsx`, `skirmishCatalogue` et `validBar` (`shared/src/skirmish.ts`).
- Les coéquipiers voient les compétences choisies sous le nom du personnage ; l'adversaire ne voit rien au salon (décidé).
- **Barres bancales** (décidé : prévenir, sans interdire) : le catalogue du salon dit quelles compétences ne partiraient jamais, faute de saignement (Morsure, Traque, Appel du sang) ou
  d'Éclat (Coup de soleil, Aurore, sans Estoc, ni Ombrelle, ni Ombrelle lancée) sur la barre (`idleAbilities`).
- **Bots** : ils savent se servir de toutes les compétences du catalogue, y compris quand ils reprennent la barre d'un joueur parti ; désarmés, ceux de mêlée vont ramasser leurs armes.
- **Barres préparées des bots** (construit le 2026-12-30, choix provisoires, à essayer par le concepteur) : à chaque match, une barre tirée au sort par classe et par camp, la barre de départ ou
  l'une des trois préparées (`botBars`, `drawBotBars`, `shared/src/skirmish.ts`). Même chance pour chacune, alliés comme adversaires, à tous les niveaux ; elle ne change pas pendant le match.
  Part des manches gagnées entre bots, à l'Aube puis au Crépuscule (environ 750 à 1 700 manches par essai) :

| Personnage | Barre de départ | Barres préparées |
|---|---|---|
| Gardien | 54, 47 % | Coup puissant, Charge, Coup de bouclier, Faille : 52, 45 %. Coup puissant, Charge, Coup de bouclier, Coup de bélier : 58, 50 %. Charge, Riposte, Idole, Garde : 65, 43 % |
| Prêtre | 54, 47 % | Soin, Châtiment, Renouveau, Appel de la foi : 65, 48 %. Soin, Colonne de lumière, Bouclier divin, Pas de lumière : 63, 53 %. Soin, Châtiment, Appel de la foi, Bouclier divin : 58, 49 % |
| Arcaniste | 54, 47 % | Boule de feu, Mur de glace, Nova de givre, Métamorphose : 60, 58 %. Boule de feu, Trait de givre, Mur de glace, Reflet : 47, 44 %. Boule de feu, Mur de glace, Élémentaires, Bulle : 57, 44 % |
| Lame de l'Aube | 49 % | Estoc, Ombrelle, Coup de soleil, Ombrelle plantée : 55 %. Estoc, Ombrelle lancée, Coup de soleil, Envol : 50 %. Estoc, Contre-jour, Coup de soleil, Aurore : 53 % |
| Lame du Crépuscule | 51 % | Entaille, Morsure, Nuée, Traque : 53 %. Entaille, Morsure, Nuée, Pacte de sang : 54 %. Entaille, Plaie ouverte, Nuée, Appel du sang : 47 % |

  En vrais matchs de bots (360 matchs, environ 1 340 manches), l'équilibre des camps ne bouge pas : le Crépuscule gagne 46 % des manches avec les barres tirées, 46 % avec celles de départ, et une manche dure autant (30 à 31 s).
  Écartées, trop fortes : Boule de feu, Élémentaires, Reflet, Métamorphose (81 % au Crépuscule) ; Soin, Châtiment, Renouveau, Bouclier divin (73 % à l'Aube) ; Coup puissant, Charge, Riposte, Idole (72 % à l'Aube) ;
  Coup puissant, Charge, Faille, Idole (71 % à l'Aube). Trop faibles : Coup puissant, Charge, Riposte, Garde (29 %) ; Entaille, Nuée, Traque, Pacte de sang (33 %).
  Rares chez les bots même quand elles sont sur la barre : Appel de la foi (0,2 par manche) et Ombrelle plantée (0,4).
- **Mesuré entre bots le 2026-12-29** (Gardien, Prêtre, Arcaniste des deux côtés ; un seul personnage du Crépuscule change de barre ; environ 400 à 550 manches chacune ; barre de départ :
  47 %). Victoires du Crépuscule : Gardien à trois stuns 38 % (44 % avec le bélier à 13 m, 450 manches, contre 35 % à 8 m le même jour), avec Riposte à la place du Coup puissant 35 % ; Prêtre Soin, Châtiment, Renouveau, Bouclier 57 %, sans Soin ni Châtiment 48 % (61 % sur 150 manches après
  retouche de ses bots, à remesurer) ;
  Arcaniste **avec les deux traits (sans Mur de glace) 69 %**, Trait de givre à la place de la Boule de feu 23 %. À lire avec prudence : les bots jouent mal certaines compétences, et un joueur se
  sert mieux du Mur. Les deux traits ensemble ne sont pas trop forts : on n'y touche pas (décidé par le concepteur le 2026-12-30).

### Nouvelles compétences des classes actuelles (2026-12-29)

Liste validée par le concepteur : **quatre de plus par classe**, soit huit pour quatre cases. Chiffres provisoires. « Codée » : au catalogue du jeu
depuis le 2026-12-29, avec ces chiffres ; icônes peintes le 2026-12-30.

| Classe | Compétence | Effet | Recharge |
|---|---|---|---|
| Gardien | Riposte (codée) | Après un blocage au bouclier : 120 dégâts et désarme 4 s au plus (4, 2, 1 s, puis immunité, comme les autres contrôles) | 10 s |
| Gardien | Coup de bélier (codée) | 50 dégâts, projette 13 m en arrière ; contre un obstacle (mur, Mur de glace, pilier), stun 3 s | 15 s |
| Gardien | Faille (codée) | Son arme fend le sol droit devant : une fissure de 12 m pendant 8 s, que personne ne traverse en marchant ni en chargeant (bonds et téléportations passent). Ne coupe pas la vue. Qui est dessus est poussé du côté le plus proche | 15 s |
| Gardien | Idole scandaleuse (codée) | La caricature de l'autre camp plantée devant lui : les ennemis à 6 m perdent le contrôle et l'attaquent, à l'attaque de base, jusqu'à la détruire. Elle reste 4 s, ou se brise après 2 coups par ennemi pris ; suit la règle des contrôles répétés | 15 s |
| Prêtre | Bouclier divin (codée) | Absorbe 350 dégâts sur un allié, 6 s au plus | 15 s |
| Prêtre | Colonne de lumière (codée) | 1,2 s après la marque au sol : 250 dégâts et projeté en l'air | 15 s |
| Prêtre | Appel de la foi (codée) | Tire un allié jusqu'à lui (20 m), instantané | 15 s |
| Prêtre | Renouveau (codée) | 400 PV en 6 s, instantané | 8 s |
| Arcaniste | Trait de givre (codée) | 1 s d'incantation : 150 dégâts et ralentissement 4 s | 3 s |
| Arcaniste | Reflet (codée) | Laisse une image ; un second appui l'y ramène. Elle disparaît après 5 s, et un coup la détruit | 15 s |
| Arcaniste | Bulle (codée) | Sur soi, instantanée : absorbe 350 dégâts, 5 s au plus ; un coup absorbé ne fait pas reculer l'incantation | 15 s |
| Arcaniste | Métamorphose (`toad`, « Crapaud » jusqu'au 2026-12-30, codée) | 1,5 s d'incantation, 25 m : la cible, changée en crapaud (Cirra) ou en boule d'ombre (Vesper), erre 6 s sans pouvoir agir et regagne 5 % de sa vie par seconde ; le moindre dégât la libère. Une cible à la fois ; suit la règle des contrôles répétés (6, 3, 1,5 s) | 15 s |
| Lame du Crépuscule | Traque (codée) | Surgit derrière un ennemi qui saigne, à 15 m au plus | 12 s |
| Lame du Crépuscule | Pacte de sang (codée) | Perd 100 PV, ouvre un saignement sur un ennemi à 15 m | 8 s |
| Lame du Crépuscule | Plaie ouverte (codée) | 100 dégâts ; soins reçus réduits de moitié pendant 5 s | 12 s |
| Lame du Crépuscule | Appel du sang (codée) | Attire sur elle une seule cible qui saigne, à 15 m au plus | 15 s |
| Lame de l'Aube | Ombrelle lancée (codée) | Part tout droit sur 12 m et revient : 100 dégâts à chaque passage ; un Éclat par ennemi pris en pleine action | 8 s |
| Lame de l'Aube | Contre-jour (codée) | Éclair à 10 m : 2 s sans pouvoir toucher ni lancer de sort ; coupe l'incantation | 12 s |
| Lame de l'Aube | Ombrelle plantée (codée) | 4 s, zone de 4 m : arrête les projectiles, magiques ou physiques, qui viennent du dehors | 15 s |
| Lame de l'Aube | Aurore (codée) | Dépense ses Éclats : 100 PV rendus pour chacun | 8 s |

**Précisions** (validées par le concepteur le 2026-12-29) :
- *Riposte* : la cible désarmée ramasse ses armes 3 m derrière elle, ou les retrouve à la fin. Seul le blocage au bouclier l'ouvre (30 % des coups au contact),
  pas la Garde. Avant réglage, elle désarmait presque sans arrêt : d'où l'effet dégressif (`wornDuration`,
  compteur à part) et les 10 s.
- *Coup de bélier* : codé contre un mur, un pilier de l'arène ou un Mur de glace (les autres projections passent par-dessus) ; contre un pilier du Bâtisseur aussi, debout ou couché. Le stun contre un obstacle suit la règle des contrôles répétés. Avec Charge et Coup de bouclier, trois stuns possibles : barre à mesurer en premier.
  **Swing de golf depuis le 2026-12-30** (retour du concepteur, à la place du coup de bouclier) : le coup porte 0,4 s après l'appui (`release`), à l'arme : impossible désarmé.
  Perdu si le Gardien est contrôlé pendant l'élan, ou si la cible s'est éloignée à plus de 5,5 m.
- *Idole* : deux coups **par ennemi pris**, car avec un total fixe elle durerait moins quand elle attrape plus de monde. Les ennemis de mêlée vont à elle, les lanceurs tirent d'où ils sont ;
  les incantations sont coupées. Tout coup ennemi compte (décidé), même d'un joueur qui n'est pas pris : une rafale de billes en compte trois, comme le Châtiment (confirmé le 2026-12-30).
- *Faille* : reprendre l'ancien Mur de glace, qui partait des pieds droit devant (avant la PR #111). Elle ne blesse pas et arrête aussi les alliés (décidé).
  **Construit le 2026-12-29** : `riftLine` (`iceWalls.ts`), rangée avec les Murs de glace (`kind: "rift"`). On vise sa direction ; elle part 1 m devant les pieds, 0,4 s après
  l'appui, et s'arrête au premier mur ou pilier. Il faut l'arme en main. Le Coup de bélier projette par-dessus (pas de stun) ; les Élémentaires la survolent.
- *Idole, construite le 2026-12-29* : plantée 1,8 m devant le Gardien (`Summons.plant`, `CombatSystem.entrance`, état `entranced`). Elle prend les ennemis à 6 m **qui la voient**.
  Tout coup adverse retire un coup, quelle que soit sa force ; un saignement ne compte pas. Rien ne la soigne, ne la contrôle ni ne la déplace. Elle tombe avec son Gardien. **Elle reste toujours ses 4 s**
  si on ne la brise pas, même sans personne à tenir (retour du concepteur, 2026-12-30 : à 1,5 s, elle semblait ne pas marcher) ; elle ne prend que ceux qui sont là quand elle se plante. Un désarmé pris ne peut pas la frapper : il attend la fin. Entre bots (environ 300 manches par barre, à la place de la Garde, même trio en face) :
  départ 46 %, Faille 49 %, **Idole 61 %**, à surveiller. Un même ennemi repris est tenu 4 s, puis 2, puis 1. **Équilibrage remis à plus tard** (concepteur, 2026-12-30).
  **Obstacle en travers (décidé le 2026-12-30)** : un ennemi pris contourne une Faille, un Mur de glace ou un pilier s'il existe un chemin (`combat/idolPaths.ts`, joueurs comme bots) ;
  sinon il reste contre l'obstacle, tenu les 4 s entières. L'enchaînement Faille puis Idole est voulu.
- *Métamorphose* : refusée sur les créatures invoquées (décidé le 2026-12-30) : élémentaires, idole, reflet. Bulle et Métamorphose ensemble : pas de changement avant de vraies parties (décidé).
- *Métamorphose* : saignements, Flétrissure et Élémentaires le libèrent ; les bots doivent éviter de le frapper.
  *Construit le 2026-12-30* (`toad`) : le serveur le mène (`CombatSystem.hopAbout`), à 40 % de la vitesse, à 3 m au plus de l'endroit où il a été changé ; il ne passe ni mur ni Faille. La zone
  qui se referme le libère aussi. Un coup absorbé en entier par un bouclier ne le libère pas. Il survit à la mort de son lanceur. Il partage le compteur de contrôles répétés du mez.
  Les bots le laissent tranquille, sauf s'il ne reste que lui en vie (une Lame en nuée compte : elle va revenir).
- *Reflet, construit le 2026-12-30* (`mirrorImage`, `Summons.mirror`, `CombatSystem.returnToImage`) : le retour ignore la recharge et le temps de recharge global, sans distance maximale, et coupe
  l'incantation en cours. **À confirmer** : refusé enraciné (comme le Pas de lumière), réduit au silence ou neutralisé. Un second appui avant 0,4 s ne compte pas (double appui).
  L'image a 1 point de vie, ne se soigne pas, ne se protège pas, et tombe avec son Arcaniste. La recharge part du premier appui. Laissée dans l'enclos de départ, elle ramène devant la grille refermée. La case reste allumée tant que l'image tient.
- *Contre-jour* : la cible peut bouger. Partir de l'effet `pacify`, gardé dans le code pour cela (ni attaque ni sort, incantation
  coupée), pas de `blind`, dont Coup de soleil se sert.
  Dessin de l'état : `dazzle` (`overlays2d.ts`). La colombe `peaceDove` reste prête et sans emploi.
- *Bulle* : remplace l'ancienne (`bubble` : prochain coup de mêlée seulement, 2 s d'incantation). Construite le 2026-12-30 ; elle arrête coups, sorts et saignements. Avec un Bouclier divin, seul le plus gros des deux reste.
- *Arcaniste, mesuré entre bots le 2026-12-30* (Gardien, Prêtre, Arcaniste des deux côtés, 400 à 640 manches par essai ; barre de départ : 56 % pour l'Aube, 44 % pour le Crépuscule). À la place de la Nova de givre,
  à l'Aube puis au Crépuscule : Bulle 57 et 45 %, Reflet 49 et 39 %, Métamorphose 58 et 53 %. Boule de feu, Élémentaires, **Bulle et Métamorphose : 67 et 80 %** ;
  Boule de feu et les trois nouvelles : 62 et 62 %. Bulle et Métamorphose ensemble : à surveiller. Les bots reviennent peu à leur reflet : un joueur en tirera plus.
- *Colonne de lumière* : garde son incantation d'1 s.
- *Ombrelle plantée* : protège les alliés dedans, seulement de ce qui vient du dehors ; un ennemi qui entre peut y tirer. Ni les éclairs du Châtiment ni les zones ne sont arrêtés (décidé).
- *Ombrelle lancée* : boomerang en ligne droite, 200 dégâts si les deux passages touchent. « En pleine action » : même règle que l'Estoc.
- *Appel du sang* et *Traque* sont complémentaires : l'un fait venir la cible, l'autre y va. Aucun des deux ne dépense les saignements (décidé).
- *Pacte de sang* : il ne peut pas la tuer (décidé).
- *Lame du Crépuscule, construit le 2026-12-30* (`stalk`, `bloodPact`, `openWound`, `bloodCall`), validé par le concepteur après essai, avec ces choix faits en codant :
  *Traque* la pose à 1,5 m dans le dos de la cible (sur un côté si un mur, un Mur de glace ou une Faille prend la place), tournée vers elle, attaque lancée ; refusée enracinée ;
  l'Ombrelle ne l'arrête pas, car elle ne fait rien à la cible.
  *Pacte* : les 100 PV sont dus même si l'Ombrelle arrête le saignement ; aucun bouclier ne les paie ; il lui laisse toujours 1 PV ; refusé sur une idole, qui ne saigne pas.
  *Plaie ouverte* ne se cumule pas avec la Gangrène ; bloquée, elle n'ouvre rien.
  *Appel du sang* : 0,2 s le temps que le sang arrive, puis la cible est tirée en 0,4 s jusqu'à 1,5 m, incantation coupée, même si elle est déjà au contact ; ce n'est pas un contrôle répété ; l'Ombrelle l'arrête. Il passe par-dessus
  un Mur de glace et une Faille, comme toute projection.
- *Lame du Crépuscule, mesurée entre bots le 2026-12-30* (à la place du Gardien, contre Gardien, Prêtre, Arcaniste ; Traque et Appel du sang à 15 m, Pacte à un saignement ; 400 matchs par barre, à 3 points près :
  60 matchs ne suffisent pas). Barre de départ 50 %. À la place de la Lune de sang : Traque 50 %, Plaie ouverte 53 %, Pacte de sang 55 %, Appel du sang 57 %.
  Le Pacte ouvrait d'abord deux saignements : 62 %, et ni 10 ou 12 s de recharge ni 150 ou 200 PV ne descendaient sous 58 % ; **un seul saignement** (décidé le 2026-12-30).
  **Sans la Nuée, elle s'effondre** : Traque à sa place 18 %, Pacte et Plaie ouverte 26 %, Pacte et Traque 25 %, Traque et Appel 20 %, les quatre nouvelles 7 %. Sans l'Entaille, remplacée par le Pacte : 14 %.
  La Nuée presque obligatoire est **acceptée pour le moment** ; des séances d'équilibrage dédiées viendront plus tard. Repère : Gardien contre Gardien, le Crépuscule gagne 45 % des manches.
- *Lame de l'Aube, construit le 2026-12-30* (`thrownParasol`, `backlight`, `plantedParasol`, `daybreak` ; règles communes au serveur et au client : `shared/src/umbrellas.ts`), **essayé et validé par le concepteur**, avec ces choix faits en codant :
  *Ombrelle lancée* : visée au sol comme la Faille ; elle quitte la main à 0,25 s, vole à 18 m/s et touche à 1,2 m de sa ligne. Elle fait demi-tour au premier mur ou pilier, passe par-dessus un Mur de glace et une Faille, et revient
  vers l'endroit où la Lame se trouve. Ni esquivée ni bloquée ; perdue si la Lame meurt ; refusée désarmée. Un Éclat par ennemi et par lancer, jamais pour une créature invoquée.
  *Contre-jour* : un compteur de contrôles répétés à lui (2 s, 1 s, 0,5 s, puis immunisé 15 s). Il coupe aussi une Charge. Les armes restent en main. L'Ombrelle et le Cri de ralliement l'arrêtent comme un sort ; refusé sur une idole.
  *Ombrelle plantée* : plantée 1,2 m devant la Lame (moins si un mur est là), au milieu de sa zone ; elle reste où elle est plantée, même si la Lame s'éloigne ou meurt, et tombe à la fin de la manche. Elle arrête les traits de base, Boule de feu, Trait de givre et boules des Élémentaires, y compris ceux qui ne font
  que **traverser** la zone vers un allié placé derrière (confirmé par le concepteur le 2026-12-30). La Métamorphose, le Pacte et l'Appel du sang ne sont pas des projectiles : ils passent.
- *Lame de l'Aube, mesurée entre bots le 2026-12-30* (mêmes conditions que celle du Crépuscule, 400 matchs par barre ; part des manches gagnées par la Lame). Barre de départ 49 %. À la place de l'Envol : Ombrelle plantée 53 %, Aurore 57 %,
  **Contre-jour 66 %, Ombrelle lancée 67 %**. Les deux ensemble, sans l'Ombrelle ni l'Envol : 68 %. Ombrelle lancée à la place de l'Ombrelle : 50 %.
  **Sans l'Estoc, elle s'effondre** (Ombrelle lancée à sa place 20 %, les quatre nouvelles 20 %) ; Aurore à la place du Coup de soleil : 30 %. Décidé par le concepteur le 2026-12-30 : on laisse l'Ombrelle lancée et le Contre-jour tels quels.
  Le même jour, après le premier retour du concepteur, l'Ombrelle lancée passe de 120 à **100 dégâts par passage** : elle reste à **67 à 68 %** (400 matchs) ; Ombrelle plantée 51 %.
  À savoir : lancée contre un mur tout proche, l'ombrelle revient aussitôt et ses deux coups tombent presque ensemble (200) ; décidé le même jour : on laisse.
- *Plaie ouverte* : risque d'être obligatoire contre un Prêtre, à surveiller. La Gangrène, déjà codée, réduit déjà les soins.

Refusés : Chaîne, Bond protecteur, Défi et Étendard (Gardien), Déflagration et Astre errant (Arcaniste). Écarté : Renvoi de sort (Gardien), trop proche de l'Ombrelle. Proposé aussi : Gardien, Prêtre
et Arcaniste gardent pour l'instant le même catalogue dans les deux camps ; la barre se choisit en salle d'attente et se fige au lancement du match.

## Le « bon moment » : une part de réflexe (2026-12-29)

> **Construit** pour les classes en jeu, avec la Charge, la Boule de feu et les boules des élémentaires (section 1, « Le bon moment »). Reste à faire : les
> lignes des nouvelles classes et les autres projectiles.

- **Une compétence de chaque classe est meilleure si elle part au bon moment**, sans bouton de plus. Ratée, elle garde son effet normal. Modèle : l'Estoc,
  déjà en jeu. La réussite se sent aussitôt (une voix, un éclat sur la case de la compétence, un mot sur le portrait) ; les récompenses restent modestes, et les bots ratent souvent.

| Classe | Compétence | Le bon moment | Récompense |
|---|---|---|---|
| Gardien | Coup de bouclier | Le coup interrompt une incantation (rien sur une cible immunisée au stun, qui continue d'incanter) | Recharge divisée par deux (10 → 5 s) |
| Gardien | Faille | Ouverte pendant une Charge ou la course d'un wagonnet, elle l'arrête (concepteur, 2027-01-01) ; déjà là, sans récompense | Aussitôt relançable (recharge 15 → 0 s) ; la première fissure reste ouverte |
| Prêtre | Onde de choc sacrée | Au moins un ennemi touché incantait | Son prochain sort à incantation, quel qu'il soit, est instantané dans les 5 s (la Ferveur du Châtiment) |
| Arcaniste | Mur de glace | Dressé **pendant** une Charge, il l'arrête. Un mur déjà là l'arrête aussi, sans récompense | Aussitôt relançable |
| Arcaniste | Nova de givre | Son root arrête une Charge en cours, piétinement compris | Aussitôt relançable |
| Lame de l'Aube | Estoc | L'ennemi incante, ou a frappé ou lancé depuis moins d'1 s | Un Éclat (déjà en jeu) |
| Lame du Crépuscule | Nuée | Un coup ou un sort tombe sur elle pendant la Nuée et ne la touche pas | Son auteur saigne une fois (une fois par auteur et par Nuée) |
| Mirage | Passage | Un projectile vole vers elle, ou une Charge la vise | Le projectile se perd ; le miroir venu à sa place éclate (150 dégâts à 4 m), ou à l'arrivée de la Charge |
| Nightrunner | Décharge | Sa proie sous Contrat incante | Contrat prolongé d'1 s (3 s en plus au total) |
| Bâtisseur | Pilier | Il coupe la vue entre un ennemi qui incante et sa cible : le sort échoue ; ou, dressé pendant une Charge, il l'arrête | Ce pilier ne compte pas dans la limite de deux : trois à la fois, jamais plus (concepteur, 2026-12-31) |
| Nécromancien | Effroi | La cible incante quand il part (l'Effroi coupe l'incantation) | Recharge 15 → 10 s |
| Nécromancien | Filet | Dressé pendant une Charge, il l'arrête | Aussitôt relançable |

Décidés par le concepteur : le principe, les compétences et le type de récompense. **Les durées, les seuils et les cas précis de ce tableau sont proposés**, à régler
à l'essai. La règle suit la compétence : qui ne la prend pas sur sa barre n'a pas ce bonus. Plus tard, Riposte, Bulle, Contre-jour et Appel de la foi
sont aussi des compétences de réflexe, sans récompense en plus.

- **Un projectile fait son effet à l'arrivée**, pour qu'on puisse réagir pendant son vol (Ombrelle, Nuée, obstacle qui coupe la vue). La Boule de feu
  vole à 30 m/s, comme le trait de base. Billes, carreaux et rayons des miroirs des Tireurs volent à 50 m/s (concepteur, 2026-12-30) ; ce qu'une Ombrelle renvoie reste à 30 m/s. Les coups au contact, le Châtiment et la Décharge restent immédiats.
- **Charge** : elle piétine d'abord sur place, comme un dérapage (0,4 s), puis accélère jusqu'à presque sa vitesse d'aujourd'hui (40 m/s au lieu
  de 43). Durée : environ 0,7 s à 10 m, 1 s à 20 m, 1,2 s à 30 m (0,2, 0,4 et 0,7 s aujourd'hui). Stun et dégâts à l'arrivée, comme déjà.
- **Ce qui est un projectile** : traits de base, Boule de feu, boules des Élémentaires, Trait de givre, Bille de verre et rayons des miroirs, Pioche lancée, carreau
  du Nightrunner, Ombrelle lancée. En vol, il suit sa cible (sauf l'Ombrelle lancée, qui va tout droit) : courir ne suffit pas. Il se perd si la vue est coupée à l'arrivée ou si la
  cible est intouchable. Proposé : si le lanceur meurt, il se perd aussi, comme le trait de base aujourd'hui.
- **Écarté** : des signes ajoutés à tous les gros coups ; l'effet d'un sort en préparation prévient déjà assez.

## Précisions tranchées avec le concepteur (2026-12-29)

Elles priment sur ce qui est marqué « proposé » plus haut.

- **Nuée** : compte comme évité un projectile en vol, une Charge en cours, ou une incantation qui la visait et qui **se termine** pendant la Nuée.
- **Contrôles nouveaux** (Idole, Effroi, Contre-jour, désarmement) : un compteur de contrôles répétés chacun. La Métamorphose partage celui du mez.
- **Bulle et Bouclier divin** ne se cumulent pas : le plus gros des deux reste.
- **Lien de sacrifice, Aveuglement et Mot de repos** : abandonnés, retirés du code le 2026-12-29.
- **Bots** : plusieurs barres préparées par classe, et ils savent jouer chaque compétence selon la barre qu'ils ont.
- **Passage** pendant une Charge : le chargeur finit au miroir, qui éclate sur lui.
- **Contrat** posé avant la fin du précédent : le premier tombe aussitôt, avec les dégâts déjà comptés.
- **Attaque de base du Nightrunner** : un pistolet-arbalète ; le carreau vole comme un trait de base. L'arme pend à sa ceinture et n'est en main que pour tirer (demande du concepteur, 2026-12-30).
- **Voiles de la Mirage** : chaque miroir au sol en retire une de son dos, la gauche d'abord ; elle y revient quand ce miroir disparaît.
- **Tireur, règles construites le 2026-12-30** (serveur, bots, effets, salon : jouable, essayé et validé par le concepteur). Une équipe de bots joue trois des cinq classes, d'autres à chaque match. Points que la fiche ne disait pas, **décidés avec le concepteur le 2026-12-30** :
  - Passage choisit le miroir visé ; sans viser, le plus éloigné. Impossible enraciné, comme Pas de lumière.
  - Le miroir laissé à un chargeur éclate comme à Plein midi (150 dégâts à 4 m, ralentissement 3 s).
  - Un troisième miroir casse le plus ancien. Un miroir cassé avant l'arrivée de son rayon perd ce rayon.
  - Fumigène : 5 m de rayon, autour de lui. On vise toujours au contact (3 m), et tout ce qui vise un allié passe : soins, protections, grappin (d'abord bloqué, changé par le concepteur). Un sort déjà en vol arrive ; une incantation qui finit à travers la fumée est perdue. Fasciné par une Idole, on la frappe même à travers.
  - Contrat : ne compte que la vie vraiment perdue (pas ce qu'un bouclier absorbe) ; s'efface si le Nightrunner meurt ; ne se pose pas sur une invocation.
  - Contre l'Ombrelle : la rafale de billes donne un seul Éclat et ses rayons aucun, chaque bille parée repart avec ses 40 dégâts, Plein midi un seul en tout ; un rayon renvoyé casse son miroir.
- **Dynamite** : posée à 8 m au plus, explose d'elle-même après 5 s (demande du concepteur, 2027-01-01 ; avant, elle était perdue après 15 s) ; la recharge part à l'explosion.
- **Filet** : 8 m de large. Un bout accroché par un mur, un pilier ou une Faille lâche : les squelettes se resserrent sur la partie qui passe. Il ne tombe que si moins de la moitié peut avancer (avant le 2026-12-30, il tombait au premier contact, d'où des arrêts immédiats). Un ennemi coincé contre un mur ne l'arrête plus : le filet passe. Visé là où il ne pourrait pas avancer d'un mètre (contre un mur, un Mur de glace, un pilier, une Faille, ou sur moins de 2 m de large), il est refusé sans recharge et l'aperçu est rouge (`netPlace` dans `iceWalls.ts`, partagé par le serveur, l'aperçu et les bots).

## Ciblage (2026-12-16)

**Le besoin** : pouvoir cibler l'ennemi **le plus proche même quand on a déjà une cible**. Aujourd'hui, une compétence
lancée sans cible en choisit une d'office, mais elle garde la cible déjà choisie ; et Tab (ou l'icône de cible sur
téléphone) parcourait les ennemis à partir de la cible en cours, sans revenir au plus proche (avant le 2026-12-21).

**Décidé, construit le 2026-12-21 : Tab et l'icône de cible ciblent le plus proche d'abord**
(`tabTarget` dans `game/targeting.ts`, appelé par `Game.cycleTarget`). Un appui cible l'ennemi le plus proche (en
ligne de vue d'abord) ; s'il est déjà la cible, le suivant. Des appuis rapprochés (moins de 1,5 s d'écart environ) continuent le parcours vers les
suivants. Une seule touche garde les deux usages, comme le Tab de WoW.

Écarté : **changer de cible automatiquement en lançant une compétence** alors qu'une cible ennemie est choisie. Le jeu
frapperait un ennemi que le joueur n'a pas voulu, un ennemi sous Mez par exemple, dont il casserait le contrôle.

## Catalogue du Gardien : six compétences à débloquer (2026-12-16, règles écrites le 2026-12-17)

> Règles telles qu'elles sont **codées**. Ce qui entre au catalogue, et avec quels chiffres, est décidé dans « Nouvelles compétences des classes
> actuelles » (2026-12-29), qui prime.

Le Gardien est un tank qui défend, mais qui peut aussi se projeter pour étourdir et faire des dégâts, et projeter les
autres. Sa Charge le fait déjà ; six compétences s'ajoutent à son catalogue. Leurs **règles sont écrites sur le
serveur** (`packages/server/src/CombatSystem.ts`, tests dans `CombatSystem.test.ts`) et la page de réglage les liste,
mais elles ne sont **pas encore sur la barre du Gardien** : elles restent « à débloquer » (`unlockable`), en attendant
que le joueur puisse en choisir certaines. Toutes les valeurs sont provisoires.

| Compétence | Effet | Recharge | Icône | Geste de départ |
|---|---|---|---|---|
| **Coup de bélier** (`batteringRam`) | 50 dégâts, projette la cible 13 m en arrière (8 m au premier essai, trop court), en cloche (3,5 m de haut au plus, 1 s de vol, les bras qui battent l'air), interrompt. Contre un mur, un pilier ou un Mur de glace : stun 3 s. Au contact. | 15 s | tête de bélier | swing de golf codé (`golfSwing.ts`), avant : `Shield_Dash` (charge, bouclier en avant ; le même clip que le Coup de bouclier) |
| **Chaîne** (`chainPull`) | Lance un grappin au bout d'une chaîne sur un ennemi entre 6 et 20 m (0,3 s de vol) et le ramène en 3 à-coups (0,9 s) jusqu'à 2 m du Gardien. | 30 s | chaîne et crochet | `Spell_Simple_Shoot` (bras projeté en avant) |
| **Bond protecteur** (`protectiveLeap`) | Saute vers un allié (20 m, en cloche : 2,5 m de haut, 0,7 s) et atterrit à 1,5 m de lui, face à lui. Pendant 5 s, un cône devant le Gardien (90°, 5 m, il tourne avec lui) : tout coup au corps à corps porté à un allié dont le corps est dans le cône, même en partie, est bloqué. | 15 s | saut | `Sword_Dash` (ruée en avant), accéléré |
| **Renvoi de sort** (`spellReflect`) | 5 s : tout sort qui vise le Gardien repart sur son lanceur, dégâts et effets négatifs compris (stun, mez, ralentissement, poison…). | 30 s | bouclier et éclairs | `Sword_Block` (parade) |
| **Riposte** (`riposte`) | Après un blocage : 120 dégâts et désarme. Les armes de la cible sont éjectées de ses mains et retombent 3 m derrière elle : ni coup d'arme ni technique tant qu'elle n'a pas marché dessus (à 1 m), sinon elles lui reviennent seules au bout de 4 s (2 puis 1 si on recommence, puis immunité). Technique de mêlée. | 10 s | épée brisée | `Sword_UpperCut` (coup de bas en haut) |
| **Lancer d'arme** (`weaponThrow`) | 20 m, instantané : 200 dégâts et snare 4 s. L'arme du Gardien vole en tournoyant puis revient dans sa main. | 12 s | épée qui tournoie | `OverhandThrow` (lancer par-dessus l'épaule) |

- « Bond protecteur » est le nom retenu pour l'idée appelée « Intervention » dans la discussion : le Prêtre a déjà
  une « Intervention divine » et le Gardien une « Interception ».
- **Autres gestes du catalogue à essayer** : `Sprint_Shield_Loop` (course bouclier levé) pour le bond ;
  `Mixamo_Shield_Block` pour le renvoi de sort et `Mixamo_Shield_Impact` pour un coup encaissé (fichiers Mixamo pas
  encore publiés) ; `Hit_Knockback` (projeté en arrière) pour la cible du Coup de bélier ; `Sword_GroundPound` ou
  `Idle_Shield_Break` (garde brisée) pour la cible désarmée.
- **Écartée le 2026-12-16** : la Bascule (faire passer la cible derrière soi), jugée peu convaincante.
- **Écarté le 2026-12-17** : le Mur de bouclier (6 s de blocage de face).
- **Règles écrites sur le serveur (2026-12-17)**, avec ces choix à confirmer :
  - *Déplacement forcé* (projeté, tiré, bond) : mené par le serveur, avec les collisions ; la cible ne peut rien faire
    pendant le trajet ; les incantations sont interrompues. Pas d'immunité
    propre pour l'instant.
  - *Bond protecteur* : le cône commence à l'atterrissage ; il ne protège que les alliés (pas le Gardien lui-même) et
    bloque entièrement le coup ; un Gardien étourdi ne protège plus. Un blocage du cône ouvre aussi la Riposte.
  - *Riposte* : utilisable dans les 5 s qui suivent un blocage (bouclier ou cône). Sa case est grisée le reste du temps ; un blocage l'allume en or, avec un
    contour qui se vide en 5 s (2026-12-29). Désarmé : ni coup d'arme ni
    technique de mêlée, ni Lancer d'arme ; les sorts restent possibles.
  - *Renvoi de sort* : tous les sorts magiques à cible unique pendant 5 s (pas les zones, pas les techniques
    physiques) ; le sort renvoyé frappe son lanceur avec le Gardien pour auteur.
  - *Lancer d'arme* : coût et recharge pris tout de suite, dégâts et snare à la fin du geste (1,33 s, `release`) ; rien
    si le Gardien meurt entre-temps. Le Gardien peut bouger pendant le geste, et la portée n'est pas revérifiée.
- **Avant qu'elles deviennent jouables** : reconstruire les bibliothèques d'animations
  (`node scripts/build-assets.mjs --animations`, quatre animations ajoutées à la liste) et publier les assets.

## Catalogue du Prêtre : six compétences (2026-12-17, règles écrites le 2026-12-18)

> Règles telles qu'elles sont **codées**. Ce qui entre au catalogue, et avec quels chiffres, est décidé dans « Nouvelles compétences des classes
> actuelles » (2026-12-29), qui prime.

Le Prêtre ne faisait que soigner, buffer et relever, presque toujours à l'arrêt. Six compétences s'ajoutent à son
catalogue pour lui donner des dégâts, du contrôle et du mouvement. Leurs **règles sont écrites sur le serveur** (tests
dans `CombatSystem.test.ts`) et la page de réglage les liste avec textes, geste et effets de départ. **Châtiment, Pas
de lumière et Onde de choc sacrée sont sur la barre du 3v3** (section 1) ; les autres restent « à débloquer »
(`unlockable`). Toutes les valeurs sont provisoires.

| Compétence | Effet | Recharge | Geste de départ |
|---|---|---|---|
| **Châtiment** (`smite`) | 2 s d'incantation, 25 m : trois éclairs tombent du ciel sur la cible, 120 dégâts chacun (un toutes les 0,3 s). Le prochain sort à incantation lancé dans les 5 s est instantané. | 6 s | `Mixamo_Cast_1H` |
| **Bouclier divin** (`divineShield`) | Instantané, sur un allié : absorbe 350 points de dégâts, 6 s au plus. | 15 s | `Mixamo_Cast_1H` |
| **Colonne de lumière** (`lightPillar`) | Incantation de 1 s : marque le sol sous un ennemi (25 m) ; 1,2 s plus tard la colonne éclate sur 4 m : 250 dégâts, ennemis projetés en l'air 0,8 s. On peut en sortir. | 15 s | `Spell_Double_Enter` puis `Spell_Double_Exit` |
| **Onde de choc sacrée** (`holyShockwave`) | Instantanée : repousse de 12 m (6 m avant le 2026-12-20) les ennemis à 5 m autour du Prêtre, interrompt. | 15 s | `Mixamo_2H_Cast_01` |
| **Appel de la foi** (`faithCall`) | Instantané : attire un allié (20 m) en cloche jusqu'à 2 m du Prêtre. Une main de lumière descend du ciel, le saisit et le dépose. | 15 s | `Mixamo_Cast_1H` |
| **Pas de lumière** (`lightStep`) | Instantané : téléportation de 8 m dans la direction du déplacement ; un halo reste 3 s au départ et rend 50 points de vie par seconde aux alliés à 5 m (150 en tout). | 15 s | `Jump_Start` puis `Jump_Land` |

- **Écartée le 2026-12-17** : la Marque du jugement (les coups des alliés sur la cible marquée les soignent),
  remplacée par le Bouclier divin.
- **Le jeu n'a pas de ciblage au sol** : la Colonne de lumière se pose là où se tient l'ennemi ciblé au lancer.
- **Icônes** (game-icons.net, voir `icons/SOURCES.txt`) : symbole sacré, bouclier à échos, rayons de soleil,
  explosion de rayons, main qui tire, téléportation.
- **Règles écrites sur le serveur (2026-12-18)**, avec ces choix à confirmer :
  - *Châtiment* (revu le 2026-12-18) : la Ferveur rend instantané le prochain sort à incantation, quel qu'il soit
    (soins, buffs, résurrections, Intervention divine, un autre Châtiment), même en mouvement.
  - *Bouclier divin* : absorbe tous les dégâts (coups, sorts, tics) jusqu'à 500 ; un coup entièrement absorbé
    n'interrompt pas et ne réveille pas.
  - *Colonne de lumière* : frappe les ennemis encore dans la zone à l'éclatement ; elle éclate même si le Prêtre est mort
    entre-temps. La projection en l'air empêche d'agir 0,8 s et interrompt.
  - *Appel de la foi* : l'allié ne peut rien faire pendant le vol (0,7 s) et son incantation est coupée.
  - *Pas de lumière* : refusé sous root ; un mur arrête la téléportation ; le halo soigne aussi le Prêtre.

---

## Boutique entre les manches (2027-01-02, construite)

Avant chaque manche, on achète des objets avec l'argent gagné pendant le match, à la manière de Counter-Strike. Cet argent ne sort pas du match.

**Décidé par le concepteur**

- **Match en 4 manches gagnantes** (4 à 7 manches), à la place des 2 manches d'avance, pour laisser à l'argent le temps de compter.
- **Caillou de la foule** : visé au sol, sans cible ; un spectateur du premier rang, **du camp du joueur**, le lance à **15 m** au plus (60 % du sable couvert ; 25 m en couvraient 94 %) ; rayon de 1 m ; 300 ms de vol, sans geste d'annonce (pour garder le côté réactif), stun 3 s.
- **Peau de banane** : visée, lancée dans l'arène ; qui marche dessus tombe, allié compris.
- **Potion de vie** : 50 % de la vie. **Antidote** : retire les afflictions. Une potion qui retire les contrôles (nom à trouver).
- **Mourir fait perdre tous ses objets** ; qui survit à la manche garde ceux qu'il n'a pas consommés, passifs compris.
- **Un mort peut encore lancer** le caillou ou la banane qu'il a achetés, jusqu'à la fin de la manche. Les bots morts aussi (2027-01-02) ; leur banane protège alors n'importe quel allié poursuivi.
- **Pas de boutique à la première manche** (à l'essai, 2027-01-02) : la faire surgir après l'arrivée dans l'arène était brutal. On se bat d'abord ; les 300 pièces de départ s'ajoutent au gain de la
  manche (500 à 700 pièces à la manche 2). Entre deux manches, l'arène passe au noir, puis le marchand monte, salue, et les objets arrivent (1 s, hors décompte). 15 s la première fois, 10 ensuite.
- **Tous les objets sont montrés tout de suite**, ceux qui coûtent trop cher grisés. Pas de version réduite pour les nouveaux joueurs : leur prise en
  main sera pensée plus tard, avec la boucle de rétention.
- **De l'argent même en perdant** la manche ; les éliminations en rapportent.

- **Chacun achète ce qu'il veut tant qu'il a l'argent** (2027-01-02), bots compris : plus de limite d'un caillou par équipe.
- **Cailloux à la suite sur la même personne** : la règle commune des étourdissements s'applique (3 s, puis 1,5 s, puis 0,75 s, puis immunité). Un bot ne fait pas lancer le sien là où celui d'un allié est déjà en vol.
- **Aides en combat** (2027-01-02) : la potion bat en vert quand elle sert (vie à 50 % ou moins, affliction, contrôle) et reste éteinte tant qu'elle serait refusée ; le caillou bat en or quand un ennemi à portée incante ou est immobilisé (`potionUse`, `crowdUse`). Pas de limite dans le temps pour l'instant. Rien pour la banane.
- **À chaque lancer** : « Le public est du côté de Lull » sous le score, et un commentateur le dit au premier caillou du match et à la première banane du match (`CROWD_LINES`), une fois chacun ; si une mort a pris la parole, au lancer suivant du même objet (concepteur, 2027-01-02). Les trois phrases de glissade enregistrées ne servent plus.
- **Trois emplacements** : une action du public (caillou ou banane), une potion (vie, antidote ou sels de réveil), un bijou passif. Ils remplacent la relique et l'arme prévues plus haut.
- **Banane** : visible de tous, glissade de 3 m puis 1,5 s au sol. **Potion de vie** : rachetable à chaque manche, comme tous les consommables et les actions du public (une par match jusqu'au 2027-01-02). **Sels de réveil** : utilisables sous contrôle, sans immunité ensuite.
- **Bijoux** : talisman (+10 % de tous les dégâts), gants (une attaque de base sur trois frappe double : poing en flamme dorée, éclat et anneau dorés à l'impact, chiffre doré « ×2 »), armure (-10 % de tous les dégâts reçus).
- **Argent** : 300 au départ ; manche gagnée 200, perdue 300, puis 350 et 400 pour des défaites d'affilée ; 50 à toute l'équipe par ennemi éliminé ; 800 au plus.
- **Prix** (baissés de 35 % par le concepteur le 2027-01-02) : antidote 100, banane 130, sels 130, gants 160, talisman 200, armure 200, potion de vie 260, caillou 290.
- **Manches suivantes** : résultat 4 s (avec l'argent gagné), boutique 10 s dans l'enclos (15 s à la manche 2), décompte 3 s ; tous les joueurs humains prêts, on passe au décompte.
- **Achats** (concepteur, 2027-01-02) : un bouton « Acheter » sous chaque objet, absent s'il est trop cher ; un achat est définitif, jamais remboursé, et fait un bruit de pièces d'or ; acheter par-dessus un objet de la même catégorie est toujours possible (bouton « Remplacer »), l'ancien est perdu ; ceux des alliés en direct ; un objet conseillé mis en valeur, rien d'acheté d'office. Ceux des adversaires se voient
  près de leurs portraits quand les grilles se lèvent.

**Décidé (2027-01-02)** : un marchand différent par camp.

**Interface choisie (2027-01-02)** : l'éclipse, avec ses icônes à lueur sombre (`a-*.webp`). Huit médaillons au pied de l'arène, en
trois groupes. Demandé en plus par le concepteur : le marchand du camp au-dessus du bouton « Je suis prêt », un peu animé en 2D (au
Crépuscule, un Nightrunner contrebandier qui joue avec un tas de pièces ; à l'Aube, un Carat en riche joaillier, troisième œil au front et grosses
bagues, jamais en drapé de moine), un compte à rebours de 10 secondes, et sur téléphone aucun texte qui suppose un survol. Le premier groupe s'appelle « Acheter le public ».
Bulle du marchand qui réagit aux achats, placée près de son visage sur ordinateur et décollée du bord de l'écran sur téléphone ; anneau qui se vide et passe au rouge sur les 3 dernières
secondes ; effet court écrit sous chaque objet. Maquettes : canevas « Boutique de l'arène » (https://claude.ai/artifact/W8YtzTXppMXaXCB2ap5ECf) ; images et
scripts : `~/devProject/tripo-out/boutique/`.

**Voix (concepteur, 2027-01-02)** : à la boutique de la manche 2 seulement, chaque marchand dit « Take a boost before the next round! », en anglais comme les annonceurs, la bulle dans la langue du joueur. Voix ElevenLabs :
« Christian » (Aube), « Grimsby » (Crépuscule) ; coupée si la boutique se ferme. Aux manches suivantes il se tait, mais sa bulle accueille avec d'autres mots à chaque manche (3 à 6, puis « Dernière manche » à 3 partout ; `shop.say.hello*`, textes validés). Prises : `~/devProject/tripo-out/boutique/voix-marchands/` ; fichiers `voices/merchants/`.

**Construit (2027-01-02, branche `arena-shop`)** : tout ce qui précède. Règles communes dans `shared/src/shop.ts`, bourses et argent dans `SkirmishRoom.ts`,
effets dans `CombatSystem.ts`, écran dans `client/src/hud/skirmish/Shop.tsx`. Touches : 1 à 8 et Entrée dans la boutique ; A (potion) et E (public) en combat, modifiables dans les réglages.

**Choix faits en codant, à confirmer par le concepteur**

- Tout ennemi mort rapporte 50, même tué par la zone. Une manche nulle paie 300 et ne change pas la série de défaites.
- Une potion inutile (vie pleine, rien à soigner, aucun contrôle) est refusée, pas consommée. Sous contrôle, seuls les sels se boivent.
- Le caillou n'étourdit que les ennemis. On ne glisse qu'en marchant sur la peau, pas en restant dessus.
- Visé trop loin, le public lance aussi loin qu'il peut dans cette direction.
- Si tous sont prêts avant la fin de l'accueil de Tyler, sa voix est coupée quand les grilles se lèvent.
- Les 15 m couvrent un peu plus de la moitié du sable (54 %), pas 60 %.

**Bots** : ils notent chaque objet selon leur classe et l'équipe adverse (`shopNotes`, aussi utilisé pour l'objet conseillé au joueur) et l'achètent s'il en vaut la peine, sinon
ils gardent l'argent. En combat, leurs objets entrent dans leurs notes comme le reste.

**Mesuré entre bots (2027-01-02, aux anciens prix, avant le rachat libre à chaque manche et les bots plus prompts à lancer le caillou : à refaire avant de régler les prix)** : 5 manches par match en moyenne, 30 s de combat par manche au meilleur niveau, 50 s au plus bas. Les potions servent le plus, le caillou le moins (450 pièces, et il faut
une cible immobile). L'Aube gagne 60 % des matchs avec la boutique et 62 % sans (180 matchs chacun, meilleur niveau) : l'écart existait avant elle.

# 3. Proposé, non tranché

- **Écartée le 2026-12-29 : une esquive commune à toutes les classes** (saut, roulade ou téléportation). Elle effacerait les faiblesses des classes et
  affaiblirait surtout les contrôles. L'ancienne Roulade avait été retirée le 2026-12-11 : personne ne s'en servait. Remplacée par le « bon moment ».

- **Variante de l'Envol de la Lame de l'Aube, *Midi*** : 5 s d'une zone de lumière où chaque parade renvoie les dégâts.

- **Plus tard, si le besoin se confirme : « cibler celui qui me frappe »**, comme le « dernier attaquant » de DAoC.
- **Armes propres à chaque classe, reliques communes à toutes** : la relique porte l'autonomie (esquive, purge, petit
  soin) qui rend une classe spécialisée viable à trois.
- **Soigneur** : depuis le 2026-12-25, une équipe de bots se passe de Prêtre une partie sur quatre ; la zone qui rétrécit borne
  les manches.
- **Changement d'artefact entre deux manches**, pour s'adapter à la composition adverse.
- **Techniques réactives** (après une parade, une esquive, un blocage), pour qu'une défense réussie ouvre une attaque.
- **Premières parties** : 1 humain et 2 bots contre 3 bots, puis des humains.

**Écarté pour l'instant (2026-12-16), à reprendre peut-être comme second mode** : un **objectif au milieu** qui
rapporte des points, le premier camp au seuil empêchant l'autre de réapparaître, avec réapparition simultanée de
l'équipe entièrement morte. Pistes d'objectif évoquées : un astre à porter (le camp marque tant qu'il le porte, passe
à un allié ciblé), une relique à emporter à la porte adverse, un rituel interruptible sur un autel, des éclats à
garder sur soi. Piège relevé : une équipe en tête a intérêt à ne pas achever le dernier adversaire.

---

## Des arènes dans le ciel (vision du concepteur, 2026-12-29)

L'Aube et le Crépuscule comme mondes célestes volants (îles, cités et ruines au-dessus des nuages, comme les décors peints du lobby), et plus tard de
nouvelles arènes dans le ciel, chacune avec son thème. Direction voulue ; thèmes, règles propres à chaque arène et calendrier restent à définir.

# 4. Ouvert, à surveiller, à vérifier

## Questions ouvertes

- **Incantation interrompue par le mouvement** : gardée telle quelle en 3v3, ou assouplie ?
- **Expérience** : ce qui en rapporte (partie jouée, victoire), le rythme des déblocages, par compte ou par classe.
- **Comptes** : aujourd'hui, seulement un pseudo retenu par le navigateur. Une progression demande une identité
  durable (au minimum un compte invité lié à l'appareil) et une base de données.
- **Bots** : chaque compétence et chaque relique ajoutée est une action de plus à noter pour eux.

## À surveiller en jeu

- **La Lame du Crépuscule** : ses saignements brisent le root de la Nova de givre de son propre Arcaniste (tout dégât le
  brise). Et la Nuée toutes les 10 s : trop insaisissable ?
- **La Lame de l'Aube** : 48 % contre l'équipe habituelle entre bots, mais 59 % contre la Lame du Crépuscule ; trop forte aux mains d'un joueur qui
  pare bien ?
- **Le Gardien** : en élimination pure, personne n'est obligé de le frapper. Il doit peser par la protection d'un
  allié (Garde, Charge sur qui le frappe) et par ses contrôles (Coup de bouclier), sinon il sera délaissé.
- **Le Prêtre** : une équipe qui en a un contre une équipe qui n'en a pas.
- **Le premier mort** : à 3 contre 2, la manche est souvent pliée ; des manches courtes rendent cela supportable.
- **Performances sur mobile** : les gros effets de sorts font des pics
  (voir `deploy/README.md`).

## À vérifier

- **Où les joueurs décrochent** (chargement, première partie, retour) : à lire dans la télémétrie, qui ne mesure pas encore le chargement. Si la
  perte est avant la première partie, le 3v3 ne la règle pas.
- **Le 3v3 est-il amusant en tab-target** : critère, après une manche perdue, le joueur sait-il ce qu'il aurait pu
  faire autrement ?
- **Artefacts dominants** : si un artefact est pris par une large majorité des joueurs d'une classe, le sacrifice n'en
  est plus un.

## Références citées

- **Guild Wars 1** : barre limitée choisie dans un catalogue débloqué ; les mêmes compétences en petites arènes et en
  8v8.
- **Final Fantasy XIV, Crystalline Conflict** : tab-target, kits réduits à quelques boutons, matchs de 5 min.
- **Guild Wars 2** : tab-target avec esquive et zones au sol.
- **WoW Arena 3v3** : trinité en tab-target ; méta « soigneur + 2 dégâts », matchs longs corrigés par la baisse
  progressive des soins ; piliers et ligne de vue au cœur du jeu.
- **Battlerite** : manches courtes sans réapparition, zone qui rétrécit, orbe au centre ; mort faute de progression.
- **Brawl Stars** : 3v3, 3 boutons, modes débloqués par paliers ; progression verticale critiquée.
- **DAoC, Trials of Atlantis** : artefacts obligatoires et longs à obtenir, l'écueil à éviter.
