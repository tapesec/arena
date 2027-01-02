# Passation — état au 2027-01-01

> À lire en début de session, puis à **mettre à jour en fin de session** (supprimer ce qui est fait, ajouter ce qui
> reste). Ce fichier ne décrit pas le jeu : il dit où en est le travail et renvoie aux vrais documents.

> **Où on en est** (2027-01-01) : le choix des compétences et le Tireur sont en ligne (PR 128). **Le Bâtisseur (Jabal) et le Nécromancien (Tolla) sortent avec la PR 130**, à la demande du concepteur (`UNRELEASED_CLASSES` est vide ; pour cacher une prochaine classe : `HELD_BACK`, `skirmish.ts`).
>
> **1. PR 129** (cigare, lampe, coup de pioche, dynamite de Jabal) : assets publiés le 2027-01-01 et sauvegardés dans le bucket de développement ; fusion faite le même jour, à l'accord du concepteur, une fois la CI verte (à vérifier avec `gh pr view 129` en cas de doute).
>
> **2. Les 19 nouvelles compétences de Jabal, Tolla, Zahra et Knave : ÉCRITES le 2027-01-01**, branche `jabal-abilities`, poussée en PR 130, brouillon, à fusionner avec l'accord du concepteur (les retours du concepteur sur les quatre personnages sont appliqués ; lot de Tolla et salto de Zahra validés). Complètes : règles et tests, bots et barres préparées, effets, modèles, sons, icônes peintes, textes. Chiffres, choix faits en codant et mesures : `gdd-3v3.md`, « Compétences en plus pour Jabal, Tolla, Zahra et Knave » ; dessin : `direction-artistique-sorts.md`, dernière section. Filmées une par une. **Premiers retours du concepteur sur Jabal appliqués le 2027-01-01, à revoir par lui** : rails du wagonnet, geste de la pioche, bon moment du wagonnet, « Brise-charge » qui rend aussitôt la compétence (Faille, Mur, Filet, Nova), signes « aveuglé » et « vision réduite ». Repères :
>    - le Tireur est déjà en ligne : à la fusion, celles de Zahra et de Knave arrivent chez les joueurs ; Jabal et Tolla sortent en même temps ;
>    - **assets publiés le 2027-01-01** (production, 897 fichiers, et bucket de développement), manifeste commité dans la PR 130. Les GLB du piège, de la baliste et du wagonnet manquaient à `productionModels()` : ajoutés, un test surveille désormais tout modèle de `summons/` nommé dans le jeu ;
>    - sons générés par ElevenLabs et mesurés, jamais écoutés ; visée à la souris vérifiée dans Chrome sans fenêtre, au pouce jamais essayée ;
>    - sources : icônes `~/devProject/tripo-out/interface-3v3/icones-2026-12-30/planche-*-2.png` et `planche-tireur-3.png`, films `~/devProject/tripo-out/controles/comp2/` ;
>    - réglé avec lui le 2027-01-01 : Dépérissement (ex-Consomption, `consumption` dans le code) = crâne 3D et deux fils verts, lien maléfique tressé, vie maximale perdue hachurée. **Lot de Tolla validé.** Knave : Carreau empoisonné à 6 s, Coup de crosse à 10 m, Haut les mains ! à 20 m, Piège à loup posé à 7,5 m, deux en réserve (la charge part quand il se referme : `storeReadyAt`). Corbeau : tourne plus haut et fond sur sa cible à chaque coup (`ravenFlight.ts`). Livre des compétences du salon : la liste défile sous son titre. Zahra : Mirage translucide (les matériaux des modèles se disent opaques, `seeThrough` l'enlève le temps qu'il faut) et course furtive ; fronde qui tourne pendant la Bille assommante, bille qui se charge, éclat 0,6 s avant le tir. Bond des voiles : salto arrière (`somersault.ts`). (`updateCrafts` lisait deux fois un itérateur : les grains d'or et le sable du retour du Mirage ne se voyaient pas.)
>
> **En ligne depuis le 2027-01-01 (PR 130)** : Jabal, Tolla et les 19 compétences. **Débordements du salon corrigés**, branche `lobby-card-overflow` : texte d'une compétence tenu dans la carte (`AbilityText.tsx` : il rétrécit, puis défile), rangées du livre qui grandissent avec leur texte, rôle de la classe retiré sur téléphone quand le nom est long. Mesuré sur toutes les compétences, en français et en anglais, ordinateur et format téléphone.
>
> **Annonce des deux classes** : textes et images prêts dans `~/devProject/arena-community-manager/2027-01-01/` (article et fiche itch.io, message Discord). Message publié sur Discord (`news`) le 2027-01-01 ; itch.io : le concepteur colle les textes lui-même, à vérifier.
>
> **Fluidité sur téléphone et taches noires d'Ambrose** (2027-01-01), **en ligne** (PR 134) : les sorts sont répétés derrière les écrans d'attente (`rehearsal.ts`), mesure `scripts/perf-fight.mts` (`deploy/README.md`, « Rendering performance »). Ambrose : contours reculés (`outlineDepth.ts`) et pli sombre de la barbe repeint (`scripts/pale-beard-creases.mjs`, modèle d'avant dans `~/devProject/tripo-out/avant-plis-barbe/`) ; son modèle est publié. Reste : jamais mesuré sur un vrai téléphone, le concepteur doit essayer. Bulle noire géante autour de lui (2027-01-02, corrigée sur `arena-shop`) : autre cause, son auréole réduite à 1 % une fois mort, et son contour recalculé à cette taille quand la souris passait dessus (`outline` dans `characterAssets.ts`, `outlineScale.test.ts`).
>
> **Boutique entre les manches : construite** (2027-01-02, branche `arena-shop`), images, sons et voix publiés et mise en ligne demandée par le concepteur le même jour. Règles, choix à confirmer et bots : `gdd-3v3.md`, « Boutique entre les manches ». Reste : remesurer les bots avec les nouveaux prix, puis régler les prix. Geste de boire, traînées et peau de banane faits. Chacun achète ce qu'il peut payer, à chaque manche (ni caillou unique par équipe, ni potion de vie unique par match). Boutons qui s'allument au bon moment, « Le public est du côté de… », quatorze phrases de commentateurs, dites au premier caillou et à la première banane du match (sources et découpe : `~/devProject/tripo-out/voix-foule-2027-01-02/`). Boutons « Acheter », achat définitif (par-dessus un autre objet : l'ancien est perdu), bruit de pièces (prises : `tripo-out/boutique/sons-pieces`) ; coup doublé des gants en doré. À l'essai : pas de boutique à la manche 1, entrée en douceur du marchand ensuite. Essai tout gratuit : `FREE_SHOP=1` sur `dev:server` et `dev:client`.
>
> **Attaque automatique refaite** (2027-01-02, branche `steady-attack`) : appuyer = attaquer, jamais arrêter ; elle se retient seule sur une cible
> sous contrôle ; sur téléphone, glisser depuis son bouton choisit l'ennemi (les deux boutons de cible sont partis). Règles : `gdd.md`, « Attaque
> automatique ». Une compétence lancée sur un ennemi l'allume. Mise en ligne demandée par le concepteur le même jour. Reste :
> ses retours sur le glissé au pouce ; les ombrelles de la Lame de l'Aube (un tir automatique lui donne un Éclat, laissé ainsi) ; branche `bots-hold-fire` : la même retenue pour les bots, mise en ligne le même jour à sa demande. Leurs compétences cassent encore les contrôles d'un allié : à voir avec lui.
>
> **Tunnel de conversion** (2027-01-02), branche `conversion-funnel`, mise en ligne le même jour à la demande du concepteur :
> de l'accueil à la partie relancée, en haut du tableau CloudWatch et dans `npm run retention` (`deploy/README.md`, Observabilité).
> Reste : vérifier l'affichage en barres dans la console, jamais vu, et les premières visites. Le concepteur doit ouvrir une fois
> `?src=dev` dans chacun de ses navigateurs, téléphone compris, pour ne pas être compté (branche `dev-exclusion`, 2027-01-02 :
> l'ouverture suffit, et les tableaux par jour, classes, fins de partie et navigateurs écartent aussi ces visites).
>
> **Robots des liens YouTube écartés des mesures** (2027-01-02), branche `robot-visits`, à mettre en ligne avec l'accord du concepteur :
> reconnus à leur réseau (`robots.ts`, `deploy/README.md`, Observabilité). Reste : vérifier au prochain Short que le tableau « Robots
> écartés des mesures » se remplit et que le tunnel ne bouge pas.
>
> **Même niveau pour tous les bots** (2027-01-02), branche `same-bot-level`, mise en ligne demandée par le concepteur le même jour, à essayer : alliés et adverses jouent au même niveau,
> en auto comme en niveau choisi (`gdd-3v3.md`, « Difficulté des bots »). Les niveaux auto déjà gardés par les navigateurs ont été gagnés avec
> des alliés au mieux : ils vont baisser en quelques défaites. **Ensuite : les habitués des Failles** (`gdd-3v3.md`, section 2).
>
> **À la reprise** : faire essayer par le concepteur le Pilier en deux temps et le Tunnel (dont un vrai téléphone, et leurs sons). Partir d'une nouvelle branche depuis `main`.

## Prochain chantier : bon moment, choix des compétences, nouvelles classes (plan du 2026-12-29)

Conçu avec le concepteur. À lire dans `gdd-3v3.md`, section 2 : « Le bon moment », « Choisir ses
compétences » (avec les 20 nouvelles) et « Quatre nouveaux personnages ». Peuples et armes : `direction-artistique.md`, « Quatre personnages à venir ». Tous les
chiffres sont provisoires ; ce qui est marqué « proposé » n'a pas été tranché. Lire aussi « Précisions tranchées avec le concepteur » (même section). Méthode : `recette-classes.md`.

1. **Le bon moment : FAIT**, en ligne depuis le 2026-12-29 (PR 126 et 127), avec les noms des personnages, les deux commentateurs, l'ouverture et la fin du match, les musiques et
   le film d'accueil. Règles et chiffres : `gdd-3v3.md`, section 1. Références pour y revenir : « Voix, musiques et bande-annonce », plus bas.
2. **FAIT, en ligne avec la PR 128 : nouvelles compétences des classes actuelles**, branche `ability-choice` (poussée, PR 128 en brouillon). Règles et chiffres : `gdd-3v3.md`, section 2.
   - **Étape 1, écrite** : choix de la barre au salon (maquette B, validée) et sept compétences déjà codées au catalogue (Riposte, Coup de bélier, Bouclier divin,
     Colonne de lumière, Appel de la foi, Renouveau, Trait de givre). Essayé dans Chrome sans fenêtre (ordinateur et format téléphone), jamais sur un vrai téléphone.
   - **Retours du concepteur après essai (2026-12-29), faits, à essayer** : Coup de bélier à 13 m (8 avant) et bras qui battent l'air en vol (`fallGesture.ts`) ; Riposte allumée ou grisée ;
     Bouclier divin et Colonne de lumière redessinés (`divineFx.ts`). Deuxièmes retours faits aussi : Appel de la foi en main céleste (`skyHandFx.ts`),
     armes à terre signalées (`disarmMark.ts`), nouveau signe de désarmement.
   - **Gardien : TERMINÉ, validé en jeu par le concepteur le 2026-12-30** : Faille (`riftFx.ts`), Idole scandaleuse (`idolModel.ts`, caricature de l'autre camp, ricanement à la pose,
     toujours 4 s, `combat/idolPaths.ts` pour contourner un obstacle), Coup de bélier en swing de golf (`golfSwing.ts`, coup à 0,4 s, il faut l'arme). Faille puis Idole : enchaînement voulu.
     Équilibrage de l'Idole (61 % entre bots) : à voir plus tard.
   - **Arcaniste : TERMINÉ, validé en jeu par le concepteur le 2026-12-30** : Reflet (`mirrorImage`), Bulle (`bubble`), Métamorphose (`toad` ; `toadModel.ts`, `keepsakes.ts` : crapaud pour Cirra,
     boule d'ombre pour Vesper, un signe de qui est transformé), effets dans `arcaneFx.ts` ; Trait de givre redessiné (`iceShards.ts`). Règles et décisions : `gdd-3v3.md`, section 2 ;
     dessin : `direction-artistique-sorts.md`. L'Ombrelle de Kasa renvoie la Métamorphose ; refusée sur les invocations. Bulle et Métamorphose ensemble (67 à 80 % entre bots) : attendre de vraies parties.
     Idée proposée, non retenue pour l'instant : un Reflet qui trompe vraiment (couleur, nom et vie du vrai).
   - **Lame du Crépuscule : TERMINÉE, validée par le concepteur le 2026-12-30** : Traque (`stalk`) et Appel du sang (`bloodCall`) à 15 m, Pacte de sang (`bloodPact`) à un seul saignement, Plaie ouverte (`openWound`) ;
     effets dans `bloodFx.ts`, tests dans `duskCatalogue.test.ts`. Le catalogue du salon prévient quand rien dans la barre ne fait saigner (`idleAbilities`, `AbilityBook.tsx`). Règles et mesures : `gdd-3v3.md`, section 2.
     Équilibrage dans des séances dédiées, plus tard : l'Appel du sang est un peu haut (57 %), la Nuée presque obligatoire (acceptée pour le moment).
     Comportements connus, laissés tels quels : après la Traque, une touche de déplacement tenue la fait repartir aussitôt dans ce sens ; l'Appel du sang sur une Image miroir est accepté sans rien tirer (le refuser démasquerait l'image).
   - **Lame de l'Aube : TERMINÉE le 2026-12-30, essayée et validée par le concepteur** : Ombrelle lancée (`thrownParasol`), Contre-jour (`backlight`), Ombrelle plantée (`plantedParasol`), Aurore (`daybreak`). Règles communes `shared/src/umbrellas.ts`, effets
     `dawnFx.ts` et `umbrellasAway.ts`, tests `dawnCatalogue.test.ts`. Filmée, relue par un agent, corrigée. Choix faits en codant et mesures : `gdd-3v3.md`, section 2.
     Retours du concepteur appliqués le même jour : ombrelle lancée en scie sans manche, 100 dégâts, sillage et taillade ; ombrelle plantée au milieu de sa zone, 1,2 m devant elle, craquelures (`groundCracks.ts`, aussi sous les idoles) ;
     Aurore en trois temps (soleil couchant sans rayons, éclats qui virent au vert, soin vert) ; bruits de plantage choisis à l'écoute (ombrelle : tambour ; idoles : pierre). Aurore et nouveaux sons validés en jeu par lui.
     Décidé par lui le 2026-12-30 : on laisse le Contre-jour (66 %) et l'Ombrelle lancée (67 %) tels quels, et ses deux coups presque ensemble contre un mur.
     Pas vus à l'écran : la visée de l'ombrelle (souris et pouce), le Contre-jour sur une cible qui court, l'Aurore à 3 Éclats. Taillade et sons de l'Aurore : jamais écoutés à part.
   - Mesurer avec 400 matchs par barre (`BARS='{"lame-0":[…]}' npx tsx scripts/balance-skirmish-teams.mts <Aube> <Crépuscule> 200`, deux moitiés en même temps, six processus au plus) : à 60 matchs, la même barre donne 46 ou 54 %.
   - **Barres préparées des bots : FAITES le 2026-12-30, à essayer par le concepteur** : une barre tirée par classe et par camp à chaque match, parmi quatre. Liste, mesures et barres écartées : `gdd-3v3.md`, section 2. Changer une barre : `PREPARED_BARS` (`shared/src/skirmish.ts`).
     Pas encore vu à l'écran. À voir avec lui : les bots se servent peu de l'Appel de la foi et de l'Ombrelle plantée.
   - Faire écouter un son au concepteur : mélange `ffmpeg` des fichiers de `public/dev-sounds` avec les vitesses et volumes du réglage, joué par `afplay`, chaque variante annoncée par `say` ; il choisit, puis on règle `animationTuning.json`.
     Ne pas lancer `build-sounds.mjs --tuned` en même temps que les tests du client (faux échec). Films (`film-ability.mts`) : deux à la fois au plus.
   - **Sons des gestes du salon : essayés et refusés en bloc** (concepteur, 2026-12-30 ; quinze bruitages ElevenLabs, un jeu par geste). Le salon reste sans son de geste ; ne pas les remettre, repartir de ce qu'il a en tête.
     Le branchement (sons calés sur le geste) se retrouve dans le commit `93ffd6d2`, annulé.
   - **PR 128 : fusion demandée par le concepteur le 2026-12-31**, CI verte (il la retenait depuis le 2026-12-30).
   - **Assets publiés le 2026-12-30** (CDN de production, manifeste commité ; de nouveau le soir avec tout le Tireur, 691 fichiers) et sauvegardés avec leurs sources dans le bucket de développement (`assets:push`). À refaire après tout nouveau modèle, son ou icône.
   - Sons : `build-sounds.mjs --only=<groupe>` fabrique un groupe seul, `--tuned` les sons des compétences. Un son qui n'est ni dans un groupe ni réglé s'ajoute à `soundCatalog.json`, avec sa copie dans `public/dev-sounds` pour le jeu en développement.
   - Reste ouvert : vrai téléphone jamais essayé ; la page de réglage des animations ne montre pas le swing.
   - **Icônes peintes des 20 : TERMINÉES, validées par le concepteur le 2026-12-30** (avec une nouvelle Charge, le taureau). Recette et prompt : `illustrations.md`, « Icônes des compétences ». Sources :
     `~/devProject/tripo-out/interface-3v3/icones-2026-12-30/`.
   - Décidé par le concepteur le 2026-12-30 : les deux traits de l'Arcaniste ensemble ne sont pas trop forts, on n'y touche pas.
   - Effets : 18 des 20 ont le leur. La Riposte (coup de mêlée commun, armes éjectées) et le Renouveau (traînée verte commune aux soins) n'ont pas d'effet propre : pas la peine pour le moment (concepteur, 2026-12-30).
   - **Ensuite** : équilibrage (trio de stuns du Gardien en premier), seulement quand le concepteur aura joué des parties avec des humains (décidé le 2026-12-30).
   - Maquette : `~/devProject/tripo-out/interface-3v3/choix-competences-2026-12-29/`.
3. **Tireur : TERMINÉ pour le moment, validé en jeu par le concepteur le 2026-12-30**. **Zahra** (Mirage, Aube, fronde) et **Knave** (Nightrunner, Crépuscule, tromblon et arbalète). Règles et décisions : `gdd-3v3.md` ; effets :
   `direction-artistique-sorts.md` ; fabrication des corps et des armes : `recette-personnages.md`. **Fichiers publiés et sauvegardés** (`deploy-assets`, `assets:push`) ; la classe n'arrive chez les joueurs qu'à la fusion de la PR 128.
   - **Reste ouvert** :
     - équilibrage : la force de Zahra convient au concepteur (2026-12-30), la Décharge de Knave aussi : rien à régler sans nouveau retour. Décharge montée de 160 / 70 à 200 / 90 (le concepteur la trouvait faible en jeu ; validé). Entre bots, 40 matchs, Knave avec Prêtre et Arcaniste (place de la Lame) ou Gardien et Prêtre (place du Gardien), contre Gardien, Prêtre et Arcaniste de l'Aube, manches gagnées :
       30 puis 44 % à la place de la Lame, 41 puis 54 % à la place du Gardien (230 / 100 : 60 et 64 %, trop) ;
     - **jamais essayé sur téléphone** : surtout la fumée de Knave (coût dans `direction-artistique-sorts.md` ; son image se dessine au chargement, 90 ms sur l'ordinateur) ;
     - à regarder si l'occasion se présente : premier grappin d'une partie (le crochet doit apparaître tout de suite), manteau de Knave à la course, semelles de Zahra (remontées de 3 cm, `lift` dans `FOOT_TURNS`) ;
     - la bille quitte la poche de la fronde au lancer et y revient 0,5 s plus tard (`RELOAD`, `marksmanGear.ts`) : vérifié en match, pas encore vu par le concepteur. Icônes en retard sur le jeu : `glassBead` montre une bille qui se brise (elle rebondit) ; `buckshot` garde ses billes vertes (décidé par le concepteur).
   - **Code** : serveur, classe `tireur`, `marksman.test.ts`, vie et portée par camp dans `CAMP_STATS` (`skirmish.ts`), miroir = une unité (`mirror`, `Summons.placeMirror`), fumée `shared/smoke.ts`, `state.smokes`, `CombatSystem.hidden`, charges `AbilityDef.charges`, rafale `bolt.volley`.
     Client : `marksmanFx.ts`, `beadFx.ts`, `powderFx.ts`, `smokeFx.ts`, `grappleFx.ts` et `moonHook.ts`, `mirrorModel.ts`, `marksmanGear.ts` (armes, voiles, `Holster`, `carryArm`), `slingThrow.ts` (lancer d'après une vidéo de frondeur des Baléares), `MODEL_SHOTS`.
     Bots : `SkirmishMirage`, `SkirmishNightrunner` ; une équipe de bots se passe de deux classes sur cinq, d'autres à chaque match (`BENCHES`, `SkirmishRoom.ts`).
   - **Sources**, dans `~/devProject/tripo-out/` : `tireur/concepts/` (`3` et `4` corps, `5` et `6` équipement), `tireur/corps/` (`-rig`, `-decode`, `-aligne`, `-peint`), `tireur/objets/` (faits par `scripts/build-marksman-gear.py` ; anciennes versions en `-court`, `-courte`), `tireur/voix-2026-12-30/` (`cut.py`),
     `interface-3v3/sons-tireur-2026-12-30/` (quatre prises par son, `lot2/`, `lot3/` et `mix.py`). Knave, dans l'ordre : `-aligne`, `tilt-nightrunner-hat.mjs`, `paint-shadow-glow.mjs … 110 175 from=0.35 full=0.75 gain=0.55`, `paint-light.mjs`. Zahra : aligner avec `toes-up=6`, puis `paint-light.mjs`.
     Flows ElevenLabs : concepts `YuHILiG6VNnBkOpbayrW`, sons `YLRp3FctY1nLQz0ai437`, icônes `tbEdeq1ANw42WKbBY4Hp` ; environ 109 000 crédits restants, recharge le 2027-01-23.
   - **Appris** : un son bref doit avoir du corps, comparer son volume réel (LUFS), pas sa crête. `film-ability.mts` : `sound=<fichier.webm>` enregistre le mixage et liste les sons joués, `probe=<fichier.js>` exécute une mesure dans la page, `foe=tireur answer=auto` filme les attaques de base.
   - Lame de l'Aube, deux défauts d'affichage rares lus dans le code, jamais reproduits : par à-coup du réseau, un trait arrêté par l'Ombrelle plantée semble toucher ; ouvrir l'Ombrelle pendant que l'autre vole fait disparaître un instant celle de devant.
   - Pieds : semelles à plat corrigées dans `align-tripo-skeleton.mjs` (nouveaux modèles) et `levelFeet.ts` (`FOOT_TURNS`, pointes relevées de Cirra, Vesper, Kasa, Rue, Gloam) ; à regarder en jeu par le concepteur, surtout à la course.
4. **Bâtisseur** (Aube seulement) et **Nécromancien** (Crépuscule seulement), livrés ensemble.
   - **Jouables en développement depuis le 2026-12-30, pas sortis** (`UNRELEASED_CLASSES`, `skirmish.ts` ; `npm run dev` les propose, la production jamais). Personnages validés sur image par le concepteur : **Jabal** (Bâtisseur ; mineur noir bodybuildé,
     moustache, cigare, voiles de miroirs) et **Tolla** (Nécromancienne ; vieille, ronde, cloche fêlée, gros nez à verrue). Golem à la cloche, filet porté par un squelette rétiaire et un mirmillon (confirmé).
   - **Code** : règles, bots et tests (`builder.test.ts`, `necromancer.test.ts`), `shared/src/sight.ts` et `iceWalls.ts` ; dessin des piliers et de la dynamite dans `worksFx.ts`, du filet dans `netFx.ts`, sorts de Tolla dans `graveFx.ts`, pioche lancée dans `thrownWeaponFx.ts` ; tenue de la pioche à deux mains, `PICK_CARRY` dans `marksmanGear.ts`. Filmés en vrai match, relus par deux agents, corrigés.
   - **Dynamite refaite** (2027-01-01, demande du concepteur) : elle explose d'elle-même après 5 s (avant : perdue après 15 s), ou au second appui. Modèle de dix bâtons empilés (`build-digger-gear.py`), longue mèche qui brûle jusqu'à l'explosion (`fuse.ts`). `models/summons/dynamite.glb` publié le 2027-01-01. Les bots ne s'écartent pas encore d'une dynamite ennemie.
   - **Fabrication** : `scripts/build-digger-gear.py` (objets, sur `gear_shapes.py`), `scripts/assemble-digger-gear.mjs`. Sources dans `~/devProject/tripo-out/batisseur/` et `necromancien/` (`concepts/`, `corps/`, `objets/`). Flow ElevenLabs : `Q602wcY3kNPAotnEAO5v`.
   - **Fait le 2026-12-30** : effets, sons (flow ElevenLabs `LOrW4fE2wc6lP8ofRTY4`, essais dans `interface-3v3/sons-batisseur-necromancien-2026-12-30`), voix de Tolla, huit icônes, portraits, signe du crapaud.
   - **Premiers retours du concepteur sur Tolla (2026-12-30), faits** : Filet visé comme le Mur de glace puis tout droit, il se resserre au lieu de tomber au premier contact ; attaque de base depuis la baguette ; livre posé sur la main ouverte, tête relevée (`ringerGear.ts`, `LOOK_UPS`) ; peau plus lumineuse
     (`sonneuse-peint-2.glb` : `paint-shadow-glow.mjs … 85 175 from=0.3 full=0.8 gain=0.95`, puis `paint-light.mjs … head=1.7 hollow=1.4 detail=3`) ; Flétrissure en nuage de mouches et puanteur, Effroi en deux spectres (sons et icônes refaits). **À revoir en jeu par le concepteur.** Squelettes du Filet : on ne peut pas les frapper ; à changer s'il le souhaite. Relu par un agent, corrigé. Au téléphone, un simple appui pose le filet à 4 m : il ne prend pas un ennemi au contact (glisser court pour cela) ; à essayer.
   - **Fait ensuite (2026-12-30)** : Filet d'âmes (`netFx.ts`), Flétrissure à 1 s d'incantation avec sa nuée sonore. **Mesures** (bots, 200 manches environ par ligne, victoires du Crépuscule avec Tolla à la place de l'Arcaniste, contre Gardien, Prêtre, Arcaniste) :
     incantation 0 s 52 %, 1 s 36 %, 1,5 s 29 % ; à 1 s avec 280 dégâts 40 %, 320 : 50 %, 360 : 48 % ; Filet à 9 s de recharge 42 %. Contre Lame, Prêtre, Arcaniste (125 manches) : 23 % à 240, 27 % à 320. **Retenu par le concepteur : 1 s et 320 dégâts.** Remesuré ensuite avec un bot qui fuit la mêlée avant d'incanter (165 à 215 manches) : contre Gardien, Prêtre, Arcaniste 38 % à 240, 56 % à 320 ; contre Lame, Prêtre, Arcaniste 24 % et 30 % (42 % avec un Arcaniste à la place de Tolla). Reste sa faiblesse face à la Lame, à traiter à part.
   - **Fait ensuite (2026-12-30)** : bourdonnement de la nuée plus fort, bout de la baguette qui brille pendant la Flétrissure, yeux de Tolla allumés, peau fluo de Tolla et de Knave essayée puis retirée (« encore trop fluo » ; `paint-fluo-skin.mjs`, modèles gardés : `sonneuse-essai-fluo.glb`, `nightrunner-essai-fluo.glb`). Tolla a pris à la place le vert jade de Knave (`sonneuse-peint-3.glb` : `recolor-model-hues.mjs sonneuse-peint-2.glb … "72-168=#589168" glow`), et ses images du salon sont refaites.
   - **2026-12-31** : pas lourds du golem (`golemPas`, au son seulement) ; verres des lunettes de Zahra (`lensShine.ts`) et son portrait refait (l'ancien : `interface-3v3/t0-avant-verre.webp`). Attention : `t0.webp` et `t1.webp` ont été pris avec les pieds à 1040 et l'échelle 1,10, pas avec les valeurs de `fighters.json`.
   - **Décidé par le concepteur le 2026-12-31** : on ne touche pas à la force de Tolla contre la Lame pour le moment (rien de choquant en jeu) ; le Filet ne se casse pas en frappant les squelettes ; Tolla désarmée garde Flétrissure (seule une riposte la désarme, et elle ne frappe pas au corps à corps). Pas lourds du golem et verres de Zahra validés. Voix des commentateurs : phrases composées de morceaux (début + nom + fin) essayées et **refusées à l'écoute** (`interface-3v3/voix-composees-2026-12-31`) ; on enregistre chaque phrase d'un trait.
   - **Voix des commentateurs pour Jabal et Tolla, faites le 2026-12-31** : 52 phrases en deux voix (environ 2 400 crédits), textes validés, dans le jeu en développement. Prises et découpe : `batisseur/voix-2026-12-31/` (`cut.py`, `ECOUTE-cora.mp3`, `ECOUTE-tyler.mp3`). **Validées à l'écoute.**
   - **Bon moment (2026-12-31)** : Filet et Pilier récompensés quand ils arrêtent une Charge ; mot du Pilier corrigé (« Spell Breaker », il disait « Untouchable ») ; mot des commentateurs plus fort et moins souvent avalé (`gdd-3v3.md`, « Le bon moment »). **Validé en jeu par le concepteur.** Les bots le cherchent aussi (`acrossCharge`), selon leur niveau. `film-ability.mts` : `before=<compétence>` fait commencer l'ennemi avant.
   - **Reste** : écoute des sons par le concepteur (mesurés, jamais écoutés), barres des bots. Fait le 2026-12-31, à essayer par le concepteur : au téléphone, un simple appui pose le Filet devant elle si un ennemi est au contact (`netTapped`) ; les bots contournent le Filet (`outOfNet`, `BotBrain.roundNets`, selon leur niveau : poussés de 5 m par filet au lieu de 11).
   - **Pilier et Tunnel (demande du concepteur, 2026-12-31), codés, à essayer par lui** : Abattre n'existe plus ; le Pilier se vise en deux temps (l'endroit, puis le côté de la chute ; au téléphone, deux glissers, le second dans les 5 s, ou un simple appui) et tombe seul au bout de 2 s ; Tunnel prend la place libre (`tunnelExit`, `shared/src/tunnel.ts`).
     Règles, ce qui est proposé et mesures : `gdd-3v3.md`. Relu par un agent, corrigé, corrections relues. La recharge de 1 s tient (66 % contre le Gardien, 53 % contre Tolla, 12 % contre la Lame du Crépuscule). Validé par le concepteur : Tunnel à 12 s, ses règles d'interruption ; un pilier dressé au bon moment ne compte pas dans la limite de deux (`extra`), donc trois à la fois. Sons du Tunnel mesurés, jamais écoutés ; icône faite.
     Modèles, images, sons et voix des deux classes **publiés et sauvegardés le 2026-12-31** (`deploy-assets`, `assets:push`), à la demande du concepteur, avant leur sortie.
   - **Cigare de Jabal (demande du concepteur, 2026-12-31), branche `jabal-cigar`** : bout incandescent rouge, plus vif quand il tire dessus, et filet de fumée qui reste derrière lui (`cigar.ts`, réglages en tête de fichier ; éteint à la mort, pas de fumée en crapaud ni sous terre). Dessiné par le jeu : aucun asset à publier. À voir en jeu par le concepteur.
   - **Lampe et coup de pioche de Jabal (demandes du concepteur, 2026-12-31), même branche** : lampe du casque allumée (`headlamp.ts` : verre, faisceau, flaque de lumière à 2,7 m devant lui, bien plus forte dans le noir) ; son attaque de base est un vrai coup de pioche à deux mains, de haut en bas, par-dessus la course (refait le même jour, le premier « pas naturel » : le buste s'arme et part d'abord, les mains suivent, la tête de la pioche arrive en dernier, les genoux plient ; `pickSwing.ts` pour les courbes, `mountPickaxe` et `crouch.ts` pour les os ; plus de clip : `attacks: []`). Contrôles : `controles/pioche-course.jpg`, `pioche-arret.jpg`, `lampe-nuit.jpg`. À voir en jeu par le concepteur.

Ordre validé par le concepteur. Images des quatre personnages : possibles pendant le lot 2, choix sur image par le concepteur. À prévoir : changement de camp avec une
classe exclusive, salon à six classes par camp, crédits Tripo pour quatre personnages. Tailleur de nuit (fils entre personnages) :
idée gardée pour une future classe de soutien.

## Voix, musiques et bande-annonce (références, lot 1)

- **Enregistrer d'autres phrases** : ElevenLabs, modèle `eleven_v4`, voix Cora `u2wkVgwUc370otuP3Znh` et Tyler `GyIXYY876myKNtA1j8NI`, flow `J3qZ73R7VEAILX5ETtwm`. Même
  traitement pour les deux : gain à -16 dB, graves +3 dB à 180 Hz, `aecho=0.9:0.5:70|150|260:0.22|0.14|0.08`, +7 dB, limiteur 0,89. Tyler n'imite ni une personne réelle ni sa phrase
  déposée. Une prise par groupe de phrases séparées par `[long pause]` (consignes de ton dans le flow), découpée par `tripo-out/tireur/voix-2026-12-30/cut.py`, environ 0,5 crédit par caractère. Garder environ 1,1 s de fin après le dernier mot (`pad_dur=0.7`) : `announcer.ts` compte dessus (`ECHO`). Un nouveau personnage a besoin d'un nom (`characters.ts`) et de ses phrases (`announcerLines.ts`). Sources : `assets-source/voices/`, converties par `scripts/build-voices.mjs`.
- **Musiques** : `node scripts/build-sounds.mjs --music`, sources dans `assets-source/music` ; reprise de la boucle : `loopStart` dans `public/music/index.json`. Le film d'accueil
  est calé sur le début exact de celle de l'accueil.
- **Bande-annonce et film d'accueil** : `~/devProject/tripo-out/accueil-intro` (`bande-annonce-finale.mp4`, sources dans `sources/bande-annonce/`), page `HomeFilm.tsx`. Une mesure = 2,5 s.
  Toujours l'angle isométrique du jeu ; jamais « une seule arène » dans les textes. Voix du narrateur : Obsidian `acrqYoDVmcpJemOxjC39`. Rushes : `scripts/film-fight.mts`, à lancer seul.
- **Logos** : accord d'Anthropic pour celui de Claude obtenu (dit par le concepteur, 2026-12-29) ; Tripo accepté tel quel ; Babylon.js permis sans le modifier.
- Sources des voix et des musiques sauvegardées dans le bucket de développement (2026-12-29). **Reste** : essai du film sur le téléphone du concepteur, qui publie lui-même
  l'article itch.io et le message Discord (`~/devProject/arena-community-manager/2026-12-29/good-timing/`).
- **Idées, pas tranchées** : jauge d'excitation de la foule ; version longue de la musique de combat (extrait de 44 s aujourd'hui).

## Retours des joueurs

Ils sont dans le forum `game-feedbacks` du serveur Discord, pas ici. Les lire : `python3 -I ~/devProject/tripo-out/discord/sources/retours.py list`.
Quand un retour est en ligne dans le jeu : `retours.py done "<titre>" "<réponse en anglais>"`, après avoir montré la réponse au concepteur.

## Où en est le dépôt

- `main` : 3v3 seul à l'accueil, une apparence par classe et par camp (PR #92, fusionnée et en ligne le 2026-12-24).
- PR #93 (`recette-personnages.md`, contrôle automatique `scripts/check-character.mjs`) : fusionnée et en ligne.
- PR #94 (les deux Lames, et celle du Crépuscule jouable en 3v3) : fusionnée et en ligne le 2026-12-25.
- PR #95 (Lame de l'Aube, bots qui alternent entre les 4 classes, frappes pures à 2 s) : fusionnée et en ligne le 2026-12-25.
- PR #96 (l'Ombrelle renvoie les dégâts et les projectiles) et PR #97 (Morsure à 6 s) : fusionnées et en ligne le 2026-12-25.
- Branche `class-recipe` (PR ouverte et fusionnée le 2026-12-25, documents et outils seulement) : `recette-classes.md`, `scripts/film-ability.mts`, essais de chiffres dans
  `balance-skirmish-teams.mts`. Les gradins du 3v3 (essai) sont à part, branche `stands-items`.
- PR #104 (Ombrelle des deux côtés, portraits adverses) et PR #105 (nouvelle image des liens partagés) : fusionnées et en ligne le 2026-12-27.
- **Assets** : CDN de production et bucket de développement à jour (2026-12-30, 541 fichiers).
- Serveurs de dev : `npm run dev:server` (2567) et `npm run dev:client` (5173). Labo des sorts :
  `http://localhost:5173/animation-lab.html`.
- Tests : serveur 412, client 178, shared 35 (`npm test -w packages/<paquet>`).
- Calibrage des bots du 3v3 : `npx tsx scripts/calibrate-skirmish-bots.mts <niveau> [matchs] [niveau adverse]`
  (20 matchs au moins par mesure, sinon c'est surtout du hasard). Équilibre entre deux compositions :
  `npx tsx scripts/balance-skirmish-teams.mts <aube> <crépuscule> [matchs] [chiffres à essayer]`. Filmer une compétence dans un vrai
  match : `npx tsx scripts/film-ability.mts <classe> <0|1> <compétences>`.

## Où lire quoi

| Sujet | Document |
|---|---|
| Règles du projet (Terraform, revue, conventions) | `CLAUDE.md` |
| Mode 3v3 : construit, décidé, proposé, ouvert | `gdd-3v3.md` |
| Lore et règles communes | `gdd.md` |
| Fabriquer un personnage (image, modèle, arme, poses) | `recette-personnages.md` |
| Fabriquer une classe jouable (compétences, bots, effets, équilibrage) | `recette-classes.md` |
| Illustrations peintes (méthode, prompt) | `illustrations.md` |
| Textes publics : dev blog, itch.io, Discord | `communication.md` |
| DA des sorts (méthode, briques, vidéos Candellum et PoE2) | `direction-artistique-sorts.md` |
| DA des personnages, planches dans `~/devProject/tripo-out/` | `direction-artistique.md` |
| Mise en ligne, assets, mesure des performances | `deploy/README.md` |

## Chat du salon (2026-12-28, étape 5, PR 123, en ligne)

- Règles dans `gdd-3v3.md`, « Chat du salon ». Pas encore essayé sur un vrai téléphone (clavier de l'iPhone à vérifier).

## Spectateurs (2026-12-28, étape 4, PR 122, en ligne)

- Règles dans `gdd-3v3.md`, « Spectateurs ». Même branche : « Créer une partie » remplace « Jouer avec des amis » à l'accueil (partie ouverte à tous au départ).
- Pendant un combat, la caméra au centre ne montre pas les gradins : on voit les spectateurs quand elle remonte. Applaudir ou se lever à la demande : idée pour plus tard.

## Parties ouvertes (2026-12-28, étape 3)

- **Tout est un salon** : « Jouer » entre dans le meilleur salon ouvert ou en crée un, liste à l'accueil, mot de passe, exclusion, hôte absent remplacé, onglet oublié fermé.
  Règles dans `gdd-3v3.md`, « Salons ». Maquette validée : https://claude.ai/artifact/1PtMXPsKReNPEutUS5A2NW. En ligne (PR 121). Essayé avec quatre navigateurs simulés, pas entre vrais joueurs.
- L'ancienne salle publique (`arena3v3`) n'est plus dans l'interface ; le serveur la garde pour les scripts.
- Bouton du son refait (`SoundButton` dans `HudWidgets.tsx`) : rond, volume au survol, rangé avec les boutons de chaque écran.
- Retour Discord « Add private lobbies » : répondu et marqué « Done » le 2026-12-28. Les cinq étapes sont en ligne.

## Salons privés (2026-12-28, PR 116)

- **Lot 1 construit** : « Jouer avec des amis », lien unique, hôte qui lance, « Rejouer » dans le même salon, score de la soirée. Règles dans
  `gdd-3v3.md`, « Salons privés ». (Le salon public a disparu à l'étape 3.) La suite validée par le concepteur (liste, spectateurs, chat) est construite.
- **Tableau des équipes** (maquette B de https://claude.ai/artifact/7cUQfD9HUbD6GyEzcaSJWU) : remplace les boutons et la liste ; bouton « Inviter »
  unique, échange de places entre camps complets, exclusion retirée. Une demande d'échange sonne (cloche) et
  appelle un onglet caché : titre, icône rouge qui clignote, cloche répétée. Écrans d'état refaits dans la DA (`hud/StatusScreens.tsx`).
- Essayé avec deux navigateurs et six clients réseau, revue par un agent et corrigé ; pas encore sur un vrai téléphone ni entre vrais joueurs.
- **Onglet caché** au lancement (le joueur est sur Discord) : un cor de guerre et le titre de l'onglet qui clignote le rappellent
  (`game/departure.ts`). S'il ne revient pas à temps, un bot le remplace et un bouton le ramène au salon. Sur téléphone, un onglet caché peut
  être suspendu par le navigateur : pas de signal.
- Une mise en ligne coupe les salons ouverts et oublie leur score ; le même lien les rouvre.
- **Icône** : le « W » est remplacé par le soleil et la lune du serveur Discord, simplifiés pour l'onglet (`favicon.svg`), tels quels sur téléphone.
- **Entrer en cours de partie** (PR 117, en ligne) : à la place d'un bot, à la manche suivante (`entrants`, `seatEntrants` dans `SkirmishRoom.ts`,
  `EnteringBand.tsx`). Le mode « je regarde en attendant » (caméra libre sans personnage) est la base des spectateurs (étape 4).
- **Annonce sur Discord** (PR 117) : en ligne. Webhook « Twilight Rift » dans `pvp-meetups`, adresse dans le paramètre SSM `/arena/discord/rooms-webhook`.
  Le bot n'a plus le droit de gérer les webhooks (retiré exprès). Présentation refaite (PR 118), essayée et acceptée par le vrai Discord : composants Discord,
  peintures `pictures/announcements/` ; en remplacer une oblige à mettre son nouveau nom dans `ANNOUNCEMENT_PICTURES` (`announcements.ts`, un test le vérifie).
- **Lien ouvert dans Discord sur téléphone** : son navigateur intégré ne tourne pas (constaté par le concepteur, iPhone). L'écran « Tournez votre téléphone »
  (`hud/RotateHint.tsx`, volontairement sobre : version dans le style du salon jugée trop chargée) propose de copier le lien, d'ouvrir Safari sur iPhone (`x-safari-https`, essayé depuis Discord) et Chrome sur Android (ce bouton n'a jamais été essayé sur un vrai Android).

## 8v8 et tutoriel retirés (2026-12-28, branche `remove-8v8`)

- **8v8 et tutoriel abandonnés** par le concepteur, retirés du code et des documents. Dernière version : commit 7f07412. `controlRules`
  s'appelle `combatRules`. Le lore est passé dans `gdd.md`, section « Lore ».
- **Gardé exprès** : le Barde et les compétences hors des barres du 3v3 (matière pour les catalogues).
- **Éditeur de carte réduit à l'arène** : plus de rivière, berges, végétation dispersée, couronne, chemins, gomme, pluie, musiques de rive,
  ni de peinture du sol (le sol de l'arène est une image, `paint-arena-floor.py` ; la peinture gardée dans la carte ne sert qu'aux bruits de
  pas et au sable, mais ses textures `flat-*.webp` restent chargées et publiées). `GameMap` n'a plus `zones`, `waterLevel`, `scatter` ni `music`, et l'eau ne ralentit plus (chemins des bots inchangés).
- **Mesures de performance** : le client n'envoie plus ses images/s (le serveur les jetait) ; `?stats` et `?bench` les affichent à l'écran.
  `SkirmishRoom` garde deux gestionnaires vides, `perf` et `bench`, pour les onglets ouverts sur une ancienne version (Colyseus
  déconnecte un client dont le message n'a pas de gestionnaire) ; à retirer après quelques mises en ligne.
- **Simplifications proposées, pas commencées** : couper `mapStage.ts` en deux (arène du jeu, éditeur) ; remplacer la peinture du sol par
  une grille de matières ; fusionner `BotBrain` et `SkirmishBot`. À décider : retirer ou non le Barde.
- **Assets du 8v8** retirés du manifeste (2026-12-28, 376 → 293 fichiers), sons compris. Vérifié en match : aucun fichier retiré n'est
  encore demandé. Ils restent dans le bucket, pour les versions du jeu encore ouvertes.

## Retours de la communauté (2026-12-27, PR #107, #108 et #109)

- **Bouton Discord à l'accueil** (plaque d'obsidienne, en bas à droite) : invitation permanente `DmHTTNBtA9`, qui arrive sur `game-feedbacks`
  (adresse dans `HomeScreen.tsx`). Clics comptés dans `home_click` (`discord`), une fois le serveur mis à jour.
- **Description du Prêtre** corrigée dans le salon 3v3 (il promettait la résurrection et des renforcements, absents de sa barre).
- **Bouton d'aide « i » retiré du 3v3** : il ouvrait l'aide d'un ancien mode. Une aide propre au 3v3 reste
  à décider.
- Idée proposée, pas décidée : le même bouton sur l'écran de fin de partie.

- **Recharges, vitesse et contrôles** (PR #109, en ligne) : 15 s de recharge au plus, course +20 %, contrôles répétés moitié moins longs puis
  immunité après le 3e, Nuée au-dessus du Mur de glace, élémentaires 10 s et partis avec leur cible. Règles et mesures dans `gdd-3v3.md`.
- **Discord** : huit retours traités marqués « Done », premier message publié dans `news` (journal des changements, écrit à la première personne).
  Restent : obstacles, nouvelles compétences, économie façon CS:GO, impact des coups de mêlée, salons privés.

- **Mur de glace posé en travers** (2026-12-28, PR #111, en ligne) : visée refaite (`gdd-3v3.md`, « Visée du Mur de
  glace »), bots compris. Reste à essayer sur un vrai téléphone, et la visée pendant
  une incantation. Retour Discord répondu et marqué « Done ».

- **Icône d'attaque des lanceurs de sorts** (2026-12-28, en ligne) : une main et une boule d'énergie violette (`spellAttack`) à la place des épées pour le Prêtre et
  l'Arcaniste : bouton, annonce d'élimination, récapitulatif de mort. Source : `~/devProject/tripo-out/interface-3v3/icones-2026-12-28/`. La première version, sombre, a été refusée.
- **Dev blog itch.io** (2026-12-28) : article sur la refonte de l'arène et captures sans HUD dans `~/devProject/arena-community-manager/2026-12-28/`,
  à coller par le concepteur.
- **Page itch.io** (2026-12-28) : nouvelles images, GIF, description 3v3 et page de lancement (`twilight-rift-itch.zip`) dans
  `~/devProject/arena-community-manager/2026-12-28/itch-page/` ; à mettre en ligne par le concepteur. Le cadre de jeu fait 960 × 540 et
  itch.io n'y réduit pas l'image de fond.

- **Lobby fluide** (PR #110, en ligne) : l'arène du 3v3 ne se prépare plus derrière le lobby (gel de 2 à 8 s après le choix
  d'une classe) mais sur l'écran de chargement ; ses fichiers se téléchargent pendant le lobby. Personnages 3D allégés d'eux-mêmes si
  l'image ralentit, images peintes en dernier recours (`hud/lobby/heroes.ts`). Compteur d'un effet sorti de son icône ronde.
  « Chargement… » à la place d'un personnage pas encore là (l'image et la 3D ne se superposent pas). Un canvas neuf à chaque montage :
  partagé, il donnait en développement une table des matériaux vide et pas de 3D.

## Finitions du combat (2026-12-27, branche `fight-finishes`, fusionnée et en ligne)

- **Ombrelle des deux côtés** : un parapluie devant, un dans le dos (150° chacun), les flancs restent ouverts. Équilibre entre bots inchangé
  (46 % et 60 %). Validée en jeu par le concepteur le 2026-12-27.
- **Portraits de l'équipe adverse** en haut à droite, en miroir de la sienne ; un clic ou un appui cible. Sur téléphone, portraits à la même hauteur que ceux de l'équipe (le son est sous les coéquipiers).
- **Six icônes repeintes** (Estoc, Ombrelle, Envol, Charge, Garde, Pas de lumière) : sources et anciennes dans
  `~/devProject/tripo-out/interface-3v3/icones-2026-12-27/`. Celles que les deux camps partagent ne montrent plus de personnage.
  Publiées le 2026-12-27 (CDN et bucket de développement).
- **Personnages tout blancs** : le contrôle de la table des matériaux sert aussi au combat (`game/materialTable.ts`), à la création de
  l'arène, quand la partie la prend, et quand la carte graphique revient. Essayé en vidant la table en plein combat. Ce qui l'a vidée n'est pas connu.
- **Erreur `halfAxis`** : cause trouvée. Babylon ajoutait le code de lumière à des shaders encore en préparation, qui n'en déclarent pas les
  variables ; ce code a maintenant sa propre condition (`HALF_LIGHT`), test dans `halfLight.test.ts`.
- `film-ability.mts` et `film-fight.mts` passent de nouveau l'accueil ; `film-ability.mts` a une option `zoom`.
- Rien n'a été essayé sur un vrai téléphone.

## Lobby vivant (2026-12-27, PR #103, en ligne)

- Personnages du lobby en 3D (repos et geste au choix), pieds à plat (en combat aussi), écran de chargement du 3v3, page Réglages (touches),
  visage du Gardien de l'Aube repeint (`scripts/paint-guardian-face.mjs`).
- **Serveur Discord ouvert** (kit dans `~/devProject/tripo-out/discord/`, en anglais) : salons, emojis, autocollants, rôles, bienvenue et règles
  en place. Reste : annonce d'ouverture dans `news` (vérifier d'abord le son de la vidéo et ses droits), première soirée 3v3 (date à choisir).
- **Suite proposée** après le premier test à 4 joueurs (1 h 15, retours plutôt positifs) : le lobby qui rame (appareils concernés à demander),
  puis les réglages rapides (recharges, vitesse, immunités), puis les salons privés. Pas encore validée par le concepteur.

## Gros chantiers, pour plus tard

- **Progression** : XP en fin de partie, relique et compétences à débloquer ; il faut d'abord des comptes et une base de données.
- **Barde en 3v3** : personnage à refaire dans les deux camps.
- **Compétences propres à chaque camp** pour le Gardien, le Prêtre et l'Arcaniste, comme pour la Lame.
- **Animation des ambulanciers** en fin de partie.

## Dernière session (2026-12-27)

- **Interface du 3v3 refaite dans le jeu**, d'après les maquettes validées (combat, élimination, mort, résultat, fin, salle d'attente,
  accueil), PR #102, fusionnée le 2026-12-27. Les maquettes sont supprimées : le jeu fait référence. Ce que chaque écran montre : `gdd-3v3.md`, section Interface. Code :
  `hud/skirmish/` (combat), `hud/lobby/` et `SkirmishLobby.tsx`, `HomeScreen.tsx`.
- **Chargement préparé depuis l'accueil** (`game/arenaKit.ts`, `homeWarmup.ts`) : la partie reprend le canvas, la scène, la carte et les
  shaders déjà prêts. Mesuré sur le Mac, fichiers en local, version compilée : 3,4 s → 2,1 s (dont environ 2 s imposées par le serveur) ;
  processeur ralenti 4 fois, 20 s → 2,5 s ; vidéo de l'accueil sans image perdue (1 sur 664 au ralenti). Un téléphone ne prépare pas les
  personnages, et seulement avant la première partie (mémoire). Rien n'a été essayé sur un vrai téléphone.
- **Images de l'interface** : `node scripts/pack-interface.mjs` les fabrique à partir de
  `~/devProject/tripo-out/interface-3v3/` (hors git, dans `public/pictures/`), puis `npm run deploy-assets` les publie.
- **Vidéo de l'accueil** : 18 s, 1280x720, 4,1 Mo, angle du jeu à 25 m ; filmée par `scripts/film-fight.mts`, montée par un script
  retiré depuis (remplacée par la bande-annonce).
- **Bug corrigé** : sur téléphone, l'infobulle d'une compétence pouvait s'ouvrir en combat et rester toute la partie.
- Contraintes de Lionel : aucun motif propre à une arène, jeu de lumière et d'obscurité, moins cartoon, vrais personnages du jeu.
- `gdd.md` et `gdd-3v3.md` : DAoC n'est plus qu'une inspiration parmi d'autres.
- Progression (niveaux, monnaie, tutoriel, PvE) : discutée, rien de décidé, sauf que le jeu reste PvP d'abord.

## Session du 2026-12-25

- **Lame de l'Aube** : Estoc, Ombrelle, Coup de soleil, Envol (règles, chiffres et équilibrage dans `gdd-3v3.md`, effets `dawnFx.ts`, bot
  `SkirmishDawnLame`, tests `dawnBlade.test.ts`), portrait du salon refait.
- **Bots d'en face** : une équipe entièrement de bots joue trois des quatre classes, la manquante change à chaque partie (`SkirmishRoom.assignBotClasses`).

## Session du 2026-12-24

- **Lame du Crépuscule** : Entaille, Morsure, Nuée de chauves-souris, Lune de sang (règles et chiffres dans `gdd-3v3.md`, effets
  `bloodFx.ts`, bot `SkirmishLame`, tests `duskBlade.test.ts`). Modèles envoyés sur le CDN et dans le bucket de développement le 2026-12-25.

- **Contrôle des personnages** : passé sur les dix (rapports dans `~/devProject/tripo-out/controles/`, avant/après dans
  `avant-apres.jpg`). Prêtre d'Ombre et les deux Gardiens retouchés aux épaules et aux poignets (`animationEdits.json`).
  Défauts de 6 cm et plus, hors poses rares : 16 → 2, 46 → 3 ou 4, 19 → 4 environ (à une unité près d'un passage à l'autre).
  - Reste sur eux : frappe puissante des deux Gardiens (8 à 10 cm), riposte du Gardien d'Ombre (7), impact de charge et
    course gauche du Gardien des Nuées (8), soin de groupe et course arrière droite du Prêtre d'Ombre (8).
  - Prêtre des Nuées : crosse redressée en déplacement (`staffCarry.ts`), son pied entrait dans l'âne (13 cm). Son avant-bras
    gauche sous le drapé (11) ne se voit pas.
    Elle le touche encore pendant deux sorts (pas de lumière 10 à 11, appel de la foi 7).
  - Mains et boucliers : poing fermé sur l'arme et bouclier qui suit le bras dans toutes les animations (`heldItems.ts`), sauf les
    Arcanistes, dont le bâton passe dans le dos pendant les sorts.
  - `membres.jpg`, à juger à l'œil : poignet du Prêtre d'Ombre (course avant droite, pilier de lumière), bras des Arcanistes
    (mur de glace, bulle, trait de feu).
  - Pas touchés : Arcaniste des Nuées (avant-bras dans la tête sur deux sorts, 12 à 13), Lame et Barde (épée dans la tête
    à la course). Ni les poses rares (roulade, coups reçus, mort).
- **Accueil** (remplacé le 2026-12-27) : seul le bouton « Arène 3v3 » ; nouvelle illustration (`home-art.webp`, `home-art-portrait.webp` pour un
  fenêtre plus haute que large ; un téléphone tenu droit affiche « Tourne ton téléphone »). Face-à-face validé par le concepteur ; les autres propositions restent dans `~/devProject/tripo-out/accueil-3v3/gen/`.
- **Personnages** : Nuées (Aube) et Ombres (Crépuscule) pour Gardien, Prêtre et Arcaniste, dans `variants` de
  `appearances.json`. Skins, choix du salon et effets des anciens veilleurs retirés. Les modèles sources restent sur le poste
  (`dev-models/appearance/custom/`, non versionnés) et dans `tripo-out/`. **Ne pas lancer `prepare-appearance-lab.mjs` sans
  sauvegarde** : il efface tout `dev-models/appearance/`.
- **Performances** : un personnage ne reçoit que les animations de sa classe (`classClips`, 87 → 39 à 44). Création des six
  personnages : 3,1 s → 1,0 s la première fois, 264 → 72 ms ensuite ; mémoire 513 → 482 Mo. L'accueil précharge
  l'arène 3v3 et ses trois classes (`arenaPrefetch.ts`). Coût par image inchangé.
- **Ménage** : `noUnusedLocals` activé dans `tsconfig.base.json` ; ancien chemin des modèles par classe retiré de
  `characterAssets.ts` ; `bones.ts`, `labParts.tsx` et `inputSeq` réunissent des morceaux recopiés.
- **Restes** : 5 armes FBX pas repeintes ; la Frappe puissante du Gardien d'Ombre amène la masse sur le bouclier dans
  quelques poses ; bruits de sabots de l'âne ; rien vu sur un vrai téléphone.

## Essais d'image du 3v3 (2026-12-22 et 23)

- **Décor du 3v3, lot 1 : couleurs et ombres, à l'essai** (2026-12-25, branche `arena-light`, pas poussée) : `GRADE_NIGHT` (`skyHour.ts`), `ARENA_SHADOW_FLOOR` (`groundPaintMaterial.ts`). Avant/après
  (lots 1 et 2) : `~/devProject/tripo-out/decor-3v3/lumiere-avant-apres.jpg`. Suite proposée, après comparaison avec LoL :
  - lot 2, fait, à l'essai : ombres et occlusion du décor précalculées sur le sable (`arenaLight.webp`, 31 Ko, sur le CDN) et pied
    des murs assombri (`halfLight.ts`). **Un décor de l'arène déplacé : relancer `bake-arena-light.py` puis
    `pack-arena-light.mts`** (un test échoue sinon ; une pièce remodelée, elle, n'est pas détectée). L'éditeur de carte garde les
    ombres en direct. Effets voulus : l'ombre des murs n'assombrit plus les combattants, et les
    décors ne se font plus d'ombre entre eux ;
  - lot 3, fait, à l'essai : sol peint d'un seul tenant (`arenaFloor.webp`, sur le CDN, fait par `paint-arena-floor.py` puis
    `pack-arena-light.mts`). Il remplace dans l'arène 3v3 les couches peintes de la carte : les peindre dans l'éditeur n'y change
    plus que les bruits de pas. `DUSK_SAND` a disparu, la couleur du Crépuscule est dans la peinture ;
  - lot 4, fait, à l'essai : pierres, plantes et cristaux au pied des murs (`arenaDressing.ts`, construits dans le code, deux
    appels de dessin, rien à publier sur le CDN), auvents et arcades effacés là où ils cachent le sable (`halfLight.ts`, `NEAR_CUT` :
    reconnus au nom de leur matériau et à leur place) ; le vent, essayé, est retiré ;
  - lot 5, fait, à l'essai (2026-12-25) : gradins meublés (`arenaDressing.ts` : `furnishStands` ; l'usure du mur, plate, est retirée depuis que la pierre est peinte),
    ombres peintes par le shader sur le mur et les marches (`halfLight.ts` : `STONE_PAINT`, d'après la place : **à revoir si
    le mur ou les gradins bougent**). Lierre, tentures et pierres s'effacent
    maintenant avec le mur qui les porte (en jeu ; pas dans l'éditeur) ;
  - lot 6, fait, à l'essai (2026-12-25) : détails racontés, chacun à une place choisie (`arenaStories.ts`, liste en tête de
    fichier ; pas dans le sable dans `paint-arena-floor.py`) ;
  - tentures peintes, à l'essai (2026-12-25) : une image pour les six que la caméra regarde (`arenaDrapes.ts`, repérées par
    leur identifiant sur la carte : une tenture dupliquée ou ajoutée garde le modèle simple ; `paint-arena-drapes.py` puis `pack-arena-light.mts`) ; ni vent ni plis calculés ;
  - auvents, poteaux, barres et pointes peints, à l'essai (2026-12-25) : une image, une géométrie faite dans le code qui prend
    la place des modèles du kit dans l'arène (`arenaAwnings.ts`, `paint-arena-awnings.py`) ;
  - pierre peinte, à l'essai (2026-12-25) : les images des murs, gradins et escaliers du kit sont remplacées au chargement
    (`arenaStone.ts` : deux tours de blocs, alternés selon le numéro de la pièce, en jeu seulement) ; piliers, encadrements des portes,
    braseros, appliques et statues sont refaits dans le code avec une seule image (`arenaCarvings.ts`). Le Crépuscule y est peint
    dans ses couleurs : la teinte de la carte n'est pas ajoutée à ces pièces (`colorOf`, `decorMerge.ts`). Rien à publier sur le CDN ;
  - **spectateurs peints** (2026-12-25) : premier jet validé par Lionnel, puis variété demandée, **à valider** : 74 personnages de six
    peuples, trois attitudes chacun, dont une debout au moins ; personne n'est deux fois dans le gradin d'en face ; 42 peints aussi de dos pour le gradin proche
    (`spectators.ts`, `spectatorSeats.ts`, `pack-spectators.mjs`) ; environ 300 triangles au lieu de 150 000, image de 2 Mo. Des modèles 3D restent possibles (les planches sont prêtes, le
    compte Tripo est à court de crédits). Les anciens modèles et leur script sont gardés. Rien à publier sur le CDN ;
  - pierre des murs : version D choisie par Lionnel (2026-12-25), joints doux qui se perdent par endroits, blocs de teintes proches ;
  - plus tard (vu avec Lionnel le 2026-12-25) : « Jouer » dans l'éditeur de carte prendrait le rendu du jeu (ombres précalculées,
    auvents estompés), sauf si un décor a bougé depuis le dernier calcul ; l'édition garde les ombres en direct ;
  - reste : mesure sur téléphone.

- **Personnages lisibles la nuit (3v3)** : `CHARACTER_LIGHT` dans `game/halfLight.ts`. Les combattants des
  deux camps ne prennent qu'un tiers de l'assombrissement du décor, et un liseré bleu pâle dessine leur silhouette dès
  le coucher du soleil ; rien en plein jour, rien pour les spectateurs. Coût dans le bruit sur Mac.

- **Image du 3v3 (DA), à l'essai** : gradins, public et tentures plus ternes et plus sombres que le sable (`STANDS`),
  contraste et teinte des ombres par ambiance (`LOOK`, tous deux dans `game/halfLight.ts` : calculés dans les
  matériaux, pas de filtre plein écran) ; coins assombris (`.game-view::after`, tous les modes) ; anneaux du joueur et de la cible
  plus fins (tous les modes).
- **Lueur autour des lumières du 3v3** (choix du 2026-12-26, `game/arenaGlow.ts`) : halos peints autour des flammes et des
  cristaux (un seul dessin), et lueur des sorts seuls (`game/spellGlow.ts` : redessinés dans une petite image floutée posée
  par-dessus ; le sable ne brûle pas, contrairement au bloom essayé puis retiré). **Sur ordinateur seulement** : rien sur
  téléphone ni tablette (`IS_TOUCH`). Coût sur Mac : environ 1 ms par image en plein combat. Force de la lueur des sorts : 0,8
  (`STRENGTH`), choisie en jouant.
- **Reflet de lune sur les sabres de la Lame du Crépuscule** (2026-12-26, `game/bladeMoon.ts`) : armes magiques en acier. Un éclat
  argenté monte de la garde à la pointe (0,6 s, toutes les 3,6 s, un sabre après l'autre ; plus vite à chaque coup), y finit en
  étoile, et réveille derrière lui des courants rouges. Plus fort la nuit, présent aussi sur téléphone (coût non mesuré). Validé le 2026-12-26.
- **En ligne le 2026-12-26** (PR 99) : décor du 3v3, public en images, lueurs, reflet des sabres. Reste à essayer un 3v3 sur un vrai téléphone.
- **Images du jeu sur le CDN** (2026-12-26, branche `pictures-on-cdn`) : décor peint et public du 3v3, cartes des classes, accueil et Kraken
  sont dans `public/pictures/`, hors git, nommées par `src/pictures.ts`. Après en avoir changé une : `npm run deploy-assets` (commiter le
  manifeste) et `npm run assets:push -- --only public` (copie de travail). Restent dans git : icônes et `link-preview.jpg` (aperçu des liens).
- **Bords des sorts à la couleur du camp, à l'essai** (`campPalette`, `BoltLook` dans `game/boltFx.ts`) : traits de base,
  Boule de feu, élémentaires (corps moins blanc). Le concepteur ne veut pas l'étendre aux autres sorts (2026-12-23).
- **Interface de combat dans le style de l'écran de fin, à l'essai** (tous les modes) : noms, chiffres, cadres, cases, barre
  d'incantation, score et annonces de manche. Portraits des alliés compris. Les élémentaires n'ont de nom que ciblés, dans les deux camps.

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
- `format-3v3.md` devenu `gdd-3v3.md` ; mesure des performances.

## Fils ouverts

**À essayer en jeu par le concepteur (priorité)**
- **Lame** : les deux sont en 3D (`Aube_Lame` en jupe plissée avec ses parapluies, `Ombre_Lame` avec ses sabres et ses cheveux au vent ; `game/pairedBlades.ts`, `heldUmbrellas.ts`, `hairSway.ts`). Leurs coups passent par `meleeFx.ts`, comme ceux du Gardien.
- **Nova de givre de jour** : flash et sol gelé allégés le 2026-12-23 ; en plein jour (heure forcée en 3v3), le sol
  reste très clair le temps du flash, combattants lisibles.

**Jeu (3v3), à construire**
- **Relique et déblocage par l'expérience** : décidés, pas construits (`gdd-3v3.md`, section 2). Le choix de la barre vient avant, sans déblocage (prochain chantier).
- **Nouvelles compétences du Gardien** : avant qu'elles soient jouables, reconstruire les bibliothèques d'animations
  (`node scripts/build-assets.mjs --animations`) et publier les assets.
- **Barde** : pas encore dans le 3v3, personnage à refaire dans les deux camps. **Gardien, Prêtre, Arcaniste** : mêmes compétences dans
  les deux camps, contrairement à la Lame. Voir `recette-classes.md`, « Où on en est ».
- **À surveiller, Lames** : la Nuée toutes les 10 s ; un saignement brise la Nova de givre d'un allié ; l'Aube devant le Crépuscule entre
  bots (59 %) ; les bots frappent dans l'Ombrelle ouverte (leur apprendre à se retenir : proposé). Jamais vus à l'écran : le retour des boules
  d'élémentaires.

**Sorts et animations**
- **Boule de feu** : son de départ recalé sur le lancer, son d'impact à l'arrivée (2026-12-29), à écouter.
- Prochains sorts à reprendre dans la DA : voir `direction-artistique-sorts.md`, section « Pour un nouveau sort ».

**Performances (avant le mobile)**
- Mesurer sur un vrai téléphone, et le temps du GPU (`EXT_disjoint_timer_query_webgl2`).
- Pics d'appels de dessin et transparences des gros effets (Nova, Mur de glace, élémentaires) : premier poste à
  optimiser ; les craquelures et le blizzard de la Nova coûtent cher en pixels.
- Mémoire JavaScript d'environ 480 Mo en 3v3 (développement, après ramasse-miettes) : un tiers vient des copies de personnages
  et du public (os, nœuds, positions recalculées à chaque copie de maillage par Babylon).

**Technique**
- Images du site (cartes, illustration d'accueil) à passer par le bucket S3 avec empreinte, plus tard.
