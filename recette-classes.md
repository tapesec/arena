# Recette d'une classe jouable (3v3) — Twilight Rift

De l'idée à la mise en ligne, telle que les deux Lames ont été faites (2026-12-24 et 25, PR #94 à #97). Le **personnage**
(image, modèle, arme, poses) a sa propre recette, `recette-personnages.md` ; ici, les **compétences**, les règles, les bots,
les effets et l'équilibrage. À tenir à jour à chaque classe.

## Où on en est

| Classe | Aube | Crépuscule |
|---|---|---|
| Gardien, Prêtre, Arcaniste | jouables, personnage refait | jouables, personnage refait ; **mêmes compétences dans les deux camps** |
| Lame | jouable, compétences propres | jouable, compétences propres |
| Barde | **à faire** : ancien personnage, compétences jamais adaptées au 3v3 | **à faire**, de même (lumière ambre prévue) |

Trois travaux possibles, du plus court au plus long :

1. **Un jeu de compétences par camp** pour une classe qui n'en a qu'un : `CAMP_ABILITIES`, le reste de la recette ne change pas.
2. **Une classe qui existe hors du 3v3** (le Barde) : personnage, compétences, puis l'ajouter à `SKIRMISH_CLASSES`.
3. **Une classe neuve** : en plus, un nouvel identifiant (§ 7). En ajouter une se décide avec le concepteur, et se note dans
   `gdd-3v3.md` (section 2).

Les prochaines sont choisies (2026-12-29) : Tireur, Bâtisseur et Nécromancien, voir `gdd-3v3.md` (section 2) et l'ordre dans `handoff.md`.

## 1. L'idée, avant tout code

- **Quatre compétences**, plus l'attaque de base (décidé le 2026-12-24).
- **Une phrase** dit comment elle se joue : « elle fait saigner, puis elle boit », « elle attend, puis elle punit ». Les quatre
  compétences la servent : une qui **prépare**, une qui **récolte**, une qui **déplace ou protège**, une qui fait un **grand moment**.
- **Les deux camps d'une même classe se jouent différemment**, et leur personnage l'annonce.
- **Une faiblesse que l'adversaire peut apprendre** : les flancs de l'Ombrelle, la Morsure refusée sans saignement.
- **Ce qui se compte se voit** sur le personnage ou la cible (Éclats qui tournent, entailles), pas seulement dans une case.
- **Proposer, puis faire choisir** : trois à cinq idées par compétence, en mots simples, avec ce que le joueur ressent. Le concepteur
  tranche, remplace, renomme ; on ne code qu'après son accord.

Règles fixées par le concepteur :

- **aucune recharge au-dessus de 15 s**, et une seule durée par type de contrôle (stun 3 s, root 8 s : `gdd-3v3.md`, « Contrôles répétés ») ;
- une compétence qui ne fait que **frapper** se recharge en **2 s au plus** ; on équilibre par les dégâts, pas par la recharge ;
- les autres : 6 s pour la Morsure (10 était trop long), 8 à 15 s pour une défense ou un déplacement, 15 s pour un grand moment ;
- pas de secousse de l'image ;
- pas de sort générique : la source, la forme et la couleur sont celles du personnage.

## 2. L'ordre du travail

1. Idée validée (§ 1), et personnage validé en image (`recette-personnages.md`, premier point d'arrêt).
2. Règles sur le serveur et leurs tests (§ 3). Jouable tout de suite, sans effets.
3. En parallèle, sans se gêner : le modèle 3D, les bots (§ 4), les effets et les sons (§ 5).
4. Équilibrage entre bots (§ 6), puis essai du concepteur.
5. Contrôles, revue par un agent, publication (§ 8).

**Modèle à copier** : la Lame de l'Aube (ressource à accumuler, parade, bond) ou celle du Crépuscule (saignements, forme
intouchable). Leur code entier : `git show cf8fbec` et `git show 13141ed`.

## 3. Les règles (`packages/shared`, `packages/server`)

| Fichier | Ce qu'on y met |
|---|---|
| `shared/src/abilities.ts` | la compétence (`AbilityDef`) ; un nouveau type dans `AbilityEffect` si aucun ne convient |
| `shared/src/classes.ts` | son identifiant dans `unlockable` de la classe (sa barre de huit, `abilities`, ne sert plus en jeu) |
| `shared/src/skirmish.ts` | la barre : `STARTER_ABILITIES` (deux camps) ou `CAMP_ABILITIES[classe][camp]` (0 Aube, 1 Crépuscule) ; les compétences en plus au catalogue : `MORE_ABILITIES` |
| `client/src/i18n/abilityLines.ts` | une phrase courte par langue, pour le catalogue du salon |
| `shared/src/effects.ts`, `errors.ts` | état laissé (libellé, bienfait ou méfait) ; raison d'un refus |
| `shared/src/combat.ts`, `locomotion.ts` | constantes, événement de combat nouveau ; vitesse |
| `server/src/CombatSystem.ts` | la résolution ; `PlayerRuntime.ts` pour ce qu'un combattant retient, `combat/targeting.ts` pour les cibles permises |
| `server/src/<kit>.test.ts` | un fichier de tests par jeu de compétences, sur le modèle de `dawnBlade.test.ts` |

- **Mettre la classe dans `SKIRMISH_CLASSES` avant de mesurer ou de filmer** : sinon la salle la remplace par un Gardien, sans rien dire.
- **Classe codée avant ses visuels** : la laisser dans `UNRELEASED_CLASSES` (`skirmish.ts`) : ni le salon ni les bots ne la proposent, ses tests tournent quand même. En développement
  (`npm run dev`, `film-ability.mts` : `UNRELEASED=1`), elle se choisit et se filme ; l'en retirer pour la sortir (liste `HELD_BACK`), lui donner son icône (`icons/classes/`), puis **republier les assets** : ses images ne partent qu'une fois la classe sortie.
- Un sort qui vole prend `bolt` dans sa fiche : son effet vient à l'arrivée, l'affichage suit seul. Le **bon moment** se déclare avec `timely` (contre une
  incantation ou une Charge) ; le bot le saisit avec `this.seizes(...)`.
- `release` (moment où le coup part) doit suivre le geste réglé à 0,05 s près (`visualTuning.test.ts`).
- **Un contrôle que les dégâts brisent** (mez, root) : aujourd'hui seule l'attaque de base des lanceurs évite une cible endormie. Les
  compétences et la mêlée des bots alliés la réveilleraient : en tenir compte dans les notes et dans la cible commune.
- Dans les tests et les outils, prendre `skirmishClass(id, camp)` : `CLASSES[id]` a l'ancienne barre de huit compétences.
- Tester aussi : la Garde, l'Ombrelle, l'esquive, la mort du lanceur ou de la cible en cours de route, la fin de manche, la zone qui rétrécit.
- Un effet de contrôle ou de dégâts nouveau dit ce qu'il fait **contre l'Ombrelle** (`parried`, `strikesBack`) et contre la Garde.
- Le client applique les mêmes refus pour griser la case : `client/src/abilityStatus.ts` (et son test).

## 4. Les bots (`server/src/bots/`)

- `skirmishBots.ts` : une classe `Skirmish…`, choisie dans `createSkirmishBrain` (deux camps différents se distinguent par leur barre).
  Sans elle, une classe inconnue joue comme un Gardien.
- Toujours des **actions notées** (`this.choose([{ name, score, urgent, act }], urgentOnly)`), jamais de liste « si… sinon ». Une demande
  nouvelle devient une note, un bonus ou une condition d'un choix noté.
- Chaque action n'existe que si la compétence est sur la barre (`this.has("…")`). Un bot reprend la barre d'un joueur parti : il doit se battre avec n'importe quelle barre du catalogue.
- Barres préparées des bots : `PREPARED_BARS` (`shared/src/skirmish.ts`), trois par classe en plus de celle de départ, une tirée au sort par match. Une compétence ajoutée au catalogue doit être sur l'une d'elles
  (`botBars.test.ts` le vérifie). Mesurer chaque barre **dans les deux camps** : la même donne 57 % au Crépuscule et 73 % à l'Aube.
- Une note sous 85 passe après l'attaque simple du Gardien quand son équipe domine : la compétence ne partirait jamais.
- Mesurer une barre : `BARS='{"gardien-1":[…quatre compétences…]}'` devant `scripts/balance-skirmish-teams.mts`. Au moins 400 manches : à 140, on a lu 37 % pour un match miroir.
- `skirmishReading.ts` : compter ses dégâts et ses soins, sinon l'équipe se trompe de cible.
- `SkirmishRoom.assignBotClasses` : une équipe de bots joue toutes les classes de `SKIRMISH_CLASSES` sauf une, **trois places** seulement. À
  cinq classes il en restera quatre et la dernière de la liste ne jouerait jamais : revoir le tirage, et son test dans `SkirmishRoom.test.ts`.
  À côté d'un joueur, les bots alliés sont toujours Prêtre, Arcaniste, puis Gardien : décider avec le concepteur si la nouvelle y entre.

## 5. Ce qu'on voit et ce qu'on entend (`packages/client/src`)

Lire d'abord `direction-artistique-sorts.md`.

| Fichier | Ce qu'on y met |
|---|---|
| `game/<nom>Fx.ts` | les effets propres au personnage (`dawnFx.ts`, `bloodFx.ts`) ; formes à plat : `spriteLayer.ts`, une seule passe de dessin |
| `game/boltFx.ts`, `game/meleeFx.ts` | projectiles ; coups au contact (`MELEE_SPELLS`, ton, élan) |
| `game/SpellEffects.ts`, `game/Game.ts` | brancher l'effet : création, mise à jour, lumières, événements, `clear`, `dispose` |
| `game/spellFx.ts` | couleur et forme par défaut (`ABILITY_FX`) |
| `game/characterAssets.ts` | le geste de chaque compétence (`CLASS_ANIMATIONS`) ; calage dans `animation-lab.html`, enregistré dans `animationTuning.json` |
| `game/abilityAnimations.ts` | l'état laissé par un nouveau type d'effet |
| `game/hudFrames.ts` | le nombre affiché sur l'icône d'un état qui se compte |
| `icons/<compétence>.svg`, `icons/SOURCES.txt`, `effectIconMap.ts` | icône de game-icons.net, en `currentColor`, source notée (icônes d'état, barre d'incantation au-dessus des têtes) |
| `public/pictures/abilities/<compétence>.webp`, `scripts/pack-interface.mjs` | icône peinte (bouton, salon, annonce d'élimination, récapitulatif de mort) : `illustrations.md`, « Icônes des compétences ». Demandée pour **toute** compétence du catalogue (`pictures.ts`) : sans son fichier, la case est vide |
| `i18n/content.en.ts`, `fr.ts`, `en.ts` | textes anglais des compétences et des états, refus, mots flottants (le français des compétences est dans `shared`) |
| `game/GameAudio.ts`, `commonSounds.ts` (`MELEE_ABILITIES`), `codeSounds.ts` | sons ; réglés dans `animation-lab.html`, puis `node scripts/build-sounds.mjs --tuned` |
| `public/pictures/cards/<classe>-<camp>.webp` et `-buste.webp` | portraits du salon (432×592 et 300×354) |

**Quand on invente plus qu'une compétence**, d'autres listes sont à compléter :

- un **événement de combat** (comme `parried`) : `INFO_LABELS` et `SWING_EVENTS` (`Game.ts`), `MISSED` ou `LANDED` (`targetVisuals.ts`),
  `STRIKE_OUTCOMES` (`holyFx.ts`), `BLOW_OUTCOMES` (`meleeFx.ts`), `GameAudio.ts` ; un **contrôle** : `FLOATING_EFFECTS` (`Game.ts`) ; s'il se répète,
  `RepeatedControl` et son état d'immunité ; si le serveur mène le personnage, l'exclure de la prédiction (`predictSelf`) ;
- une **unité invoquée** : `SUMMONS` (`classes.ts`), `combat/Summons.ts`, `SUMMON_NAMES_EN`, son modèle dans `PlayerVisual.ts`, et la façon dont les bots adverses la visent (`elemental()`) ;
- un **type de cible** (comme `otherAnyone`) : `targeting.ts`, `abilityStatus.ts`, le ciblage automatique de `Game.ts`,
  `canHaveProjectile` (`abilityAnimations.ts`) ;
- le **salon** : `CHARACTER_NAMES`, `SALUTES`, `fighters.json` et ses images (`shoot-fighters.mjs`, puis `pack-interface.mjs`), `abilityLines.ts` ; le **signe du crapaud** (`keepsakes.ts`) ; les **répliques** (`KILL_LINES`, à enregistrer) ;
- une couleur de trait de base : `BOLT_COLORS` (`spellFx.ts`), une par **classe** et non par camp ; une voix aussi (`voiceOf`, `commonSounds.ts`, qui peut dépendre du camp).

**Voir le résultat** dans un vrai match, sans toucher aux serveurs de développement (40 s, une seule prise à la fois) :

```sh
npx tsx scripts/film-ability.mts lame 1 lacerate,bite
npx tsx scripts/film-ability.mts lame 0 parasol foe=pretre answer=smite gap=6
npx tsx scripts/film-ability.mts necromancien 1 raiseDead corpse=2         # un mort à relever ; crowd=<m> : ennemis groupés ; watch=self, every=<s>
npx tsx scripts/film-ability.mts pretre 0 divineShield on=self answer=auto   # toute compétence du catalogue ; sur soi
FILM_SHIFT=1 npx tsx scripts/film-ability.mts gardien 1 batteringRam watch=foe   # suit l'ennemi ; un second film en même temps
npx tsx scripts/film-ability.mts arcaniste 1 mirrorImage again=1100   # s'écarte puis rappuie (ms) : compétence à deux appuis
```

Une planche d'images dans `~/devProject/tripo-out/controles/film.jpg`, une ligne par lancer, et la liste de ce que le serveur a compté.
**Répétition des effets** : tout nouvel effet de sort (matériau, shader, modèle posé) donne un `rehearse()` (`rehearsal.ts`), ajouté à la liste de `SpellEffects.rehearsals()` ; sans cela son
shader se compile au premier lancer et le match se fige sur téléphone. Contrôle : `npx tsx scripts/perf-fight.mts dawn=… dusk=…`, qui liste les shaders compilés pendant le combat.

Ce que l'image ne montre pas : le son, la fluidité, la lisibilité à six dans la mêlée. Là, c'est au concepteur de juger.

## 6. L'équilibrage

```sh
npx tsx scripts/balance-skirmish-teams.mts gardien,pretre,arcaniste lame,pretre,arcaniste 28
npx tsx scripts/balance-skirmish-teams.mts gardien,pretre,arcaniste lame,pretre,arcaniste 28 '{"bite":{"cooldown":8}}'
```

- Premier argument : l'équipe de l'Aube ; second : celle du Crépuscule. Une classe de mêlée se mesure à la place du Gardien, un lanceur
  à la place de l'Arcaniste, un soutien à la place du Prêtre ; contre l'équipe habituelle, puis contre l'autre camp.
- Le dernier argument **essaie des chiffres** sans modifier le code. Lancer quatre à six séries en même temps, pas plus.
- Viser **45 à 55 %** des manches, sur **200 manches au moins** : en dessous, quelques points d'écart ne veulent rien dire.
- Regarder aussi les dégâts, les soins et le nombre d'emplois par manche : une compétence jamais employée est un défaut du bot ou de l'idée.
- Les bots ne valent pas des joueurs (ils frappent dans une Ombrelle ouverte) : le noter dans `gdd-3v3.md` avec le chiffre.
- Chiffres du 2026-12-25 : Lame du Crépuscule 51 % et Lame de l'Aube 48 % contre l'équipe au Gardien ; Aube 59 % contre Crépuscule.

## 7. En plus, pour une classe neuve

- `ClassId` et la fiche dans `shared/src/classes.ts` : TypeScript signale ensuite les tables obligatoires (`CLASSES_EN`).
- Ce qu'il ne signale pas : `SKIRMISH_CLASSES` ; `CLASS_ANIMATIONS` et les tables de `characterAssets.ts` ; `commonSounds.ts` (coup de base,
  voix) ; `MELEE_CLASSES` dans `meleeFx.ts` et `BotBrain.ts` si elle se bat au contact, sinon `CASTER_CLASSES` (`BotBrain.ts`),
  `BOLT_COLORS` et `STYLES` (`boltFx.ts`) ; `variants` dans `appearances.json` ;
  `icons/classes/` ; `CLASSES` dans `scripts/check-character.mjs`.
- **Son nom** (`characters.ts`, un par camp, `undefined` dans le camp qui n'a pas la classe ; `CLASS_TITLES_FR` dans `i18n/content.ts` pour « le Gardien ») et **ses phrases** (`game/announcerLines.ts`), dans les deux
  voix : deux façons d'abattre chacun des adversaires, quatre grands moments, et **les phrases des autres quand ils l'abattent**. Mêmes voix, même traitement (`handoff.md`) ;
  sources dans `assets-source/voices/<voix>/`, puis `node scripts/build-voices.mjs`. Le test `commentary.test.ts` dit ce qui manque.
  Une phrase s'enregistre d'un trait, deux par paire : les composer de morceaux (début, nom, fin) a été essayé et refusé à l'écoute (2026-12-31).
- Retrouver tous les endroits : `grep -rn '"lame"\|lame:' packages/*/src scripts`.

## 7 bis. Le Barde, à trancher d'abord avec le concepteur

- **Son rôle à trois** : contrôle, soutien ou dégâts ? Ses chants (sans recharge) et son mez de 10 s, conçus pour de plus grandes équipes, y ont-ils une place ?
- **Son personnage** : quel peuple et quelle couleur à l'Aube (ambre prévu au Crépuscule ; son trait est rose aujourd'hui, dans les deux
  camps) ? Quel instrument, et une arme en plus ?
- **Bots** : prend-il la place d'un allié à côté d'un joueur ?
- À savoir : seul l'objet `Weapon_Lute` est reconnu comme instrument (`isInstrument`) et n'est pris en main que pendant
  `Mixamo_Guitar_Playing` ; un nouvel instrument demande les deux. Cinq cartes
  dans le salon sur téléphone : jamais vu.

## 8. Avant de livrer

- [ ] Tests et types des trois paquets, lancés en même temps ; `git diff --check`.
- [ ] `film-ability.mts` sur chaque compétence, `check-character.mjs` sur le personnage.
- [ ] Jouée en vrai dans les deux rôles : par le joueur, et en face par un bot. Salon sur ordinateur et sur téléphone.
- [ ] Les textes disent les chiffres du code, dans les deux langues (un chiffre changé à l'équilibrage se corrige partout).
- [ ] Revue par un agent, corrections.
- [ ] `gdd-3v3.md` (règles, chiffres, bot, équilibrage), `direction-artistique-sorts.md`, `recette-personnages.md`, cette page, `handoff.md`.
- [ ] Avec l'accord du concepteur : `npm run deploy-assets` et le commit de `assets-manifest.json` si des sons ou des modèles
      sont nouveaux, **puis** la fusion, qui met en ligne.

**Crapaud et boule d'ombre** : une nouvelle classe jouable a besoin de son signe distinctif dans `keepsakes.ts` (un par camp), sinon rien ne dit qui est transformé.

## Volume des sons (2026-12-30)

Les fichiers sont ramenés à la même crête : un claquement bref y paraît très faible. Viser, pour un tir, environ -17 LUFS (momentané, `ffmpeg ebur128`), -12 pour une détonation, avec de la matière au-dessus de 250 Hz
(haut-parleurs d'ordinateur et de téléphone ; filtrer une prise toute en graves, comme celles de la Flétrissure). Prise très crêtée, donc faible : la monter puis `alimiter` avant `build-sounds.mjs --only=<groupes>` ; puis vérifier dans une partie avec `film-ability.mts … sound=`.

Un son lié à un objet du décor (pilier, dynamite, filet, golem, cloche) part de l'endroit où l'objet est dessiné (`sounds` de `worksFx.ts` et `graveFx.ts`, branché sur `GameAudio.heard`), pas de la liste des compétences. Un son très grave se perd sur un portable ou un téléphone : mesurer la part sous 60 Hz et lui donner du corps entre 100 et 300 Hz (pas du golem). Les prises : ElevenLabs
`eleven_text_to_sound_v3`, quatre essais par son pour 2 crédits l'essai environ.

**Classe d'un seul camp** : `null` pour l'autre camp dans `fighters.json` ; `node scripts/shoot-fighters.mjs only=<classe>` ne photographie qu'elle.
