# Temps pour atteindre le seuil de 1 000 (contrôle de zones)

Analyse du 2026-12-08. Question : combien de temps de combat faut-il, en moyenne, pour qu'un camp atteigne le seuil de
victoire (1 000), et d'où viennent ses points ?

## Méthode

- **Simulation** : `scripts/simulate-matches.ts` fait jouer des parties de 16 bots (8 contre 8) en accéléré avec le vrai code du
  serveur (`ArenaRoom`, `ControlSystem`, cerveaux des bots, Kraken compris), sans client. Il relève, pour chaque partie,
  le moment où chaque camp atteint le seuil, l'origine de ses points à ce moment (revenu des zones, éliminations,
  soleils et lunes), la fin de la partie et le sort du Kraken. Environ 1 s réelle par partie.
- **Production** : la télémétrie (`match_end`, CloudWatch `/arena/events`) ne donne que la durée totale de chaque
  partie (préparation de 15 s et finale comprises), pas le moment du seuil.
- **Réglages** (`controlRules.json`) : seuil 1 000 ; 100 par minute et par zone tenue (3 zones) ; 25 par élimination ;
  un soleil ou une lune de 25 toutes les 12 s par zone (5 au plus) ; prise d'une zone en 30 s seul ; Kraken à 2 min.

Relancer (depuis `packages/server`, pour ses dépendances) :

```
NODE_ENV=production npx tsx ../../scripts/simulate-matches.ts 500 resultats.json
```

## Résultats (500 parties par règle)

Temps de combat, depuis la fin de la préparation.

| | Vagues de réapparition toutes les 60 s | Réapparition 60 s après sa mort |
|---|---|---|
| Seuil atteint : moyenne | **3 min 56** (236 s) | **4 min 01** (241 s) |
| Médiane | 3 min 54 | 4 min 02 |
| 10 % des parties sous / 90 % sous | 3 min 14 / 4 min 36 | 3 min 07 / 4 min 51 |
| Plus rapide / plus lente | 2 min 31 / 5 min 52 | 2 min 33 / 5 min 56 |
| Fin de la partie (moyenne) | 4 min 49 | 4 min 51 |
| Durée de la finale (médiane) | 41 s | 33 s |
| Adversaire au moment du seuil | 665 | 623 |
| Le premier camp au seuil perd quand même | 19 % | 25 % |
| Kraken achevé par un camp | jamais | jamais |

Répartition du moment du seuil :

| | moins de 3 min | 3 – 4 min | 4 – 5 min | plus de 5 min |
|---|---|---|---|---|
| Vagues | 3 % | 53 % | 41 % | 3 % |
| Réapparition individuelle | 5 % | 41 % | 47 % | 7 % |

### D'où viennent les 1 000 points du premier camp

| Source | Vagues | Réapparition individuelle |
|---|---|---|
| Zones tenues | 464 (46 %) | 526 (52 %) |
| Éliminations (25 chacune) | 454 (45 %) : 18,2 éliminations | 379 (38 %) : 15,2 éliminations |
| Soleils et lunes (25 chacun) | 88 (9 %) : 3,5 ramassages | 100 (10 %) : 4,0 ramassages |

L'autre camp a fait, au même moment, 9,8 éliminations (vagues) et 8,5 (réapparition individuelle).

### Production

Parties terminées depuis le 2026-12-05 (soleils et lunes toutes les 12 s) : 4 min 46 en moyenne, préparation comprise,
soit environ 4 min 31 de combat, contre 4 min 49 – 4 min 51 en simulation. Les parties réelles (un humain, des bots)
suivent donc la simulation.

## Ce qu'on en retient

- Un camp atteint 1 000 **en 4 minutes de combat environ** ; la partie dure environ 5 minutes. La limite de 15 minutes
  n'est jamais atteinte.
- **Les éliminations pèsent presque autant que les zones.** Tenir 2 zones sans interruption donnerait 1 000 en 5 min,
  les 3 zones en 3 min 20 ; ce sont les éliminations qui ramènent la partie à 4 minutes.
- **Le Kraken n'est jamais achevé** : les bots ne l'attaquent pas ; il retourne au fond quand la zone se resserre.
- **Les soleils et lunes comptent peu** (moins de 10 %), parce que les bots en ramassent peu : une zone en produit
  jusqu'à 125 par minute, plus qu'une zone tenue (100). Des humains qui les ramassent accéléreraient la partie.
- **Réapparition individuelle** (décidée le 2026-12-08) : même durée moyenne, un peu plus de dispersion. Moins
  d'éliminations (les morts reviennent un par un au lieu d'arriver en groupe dans une vague), plus de points de zones,
  une finale plus courte et un peu plus souvent renversée.

## Limites

- Bots contre bots : des humains se battent, prennent les zones et ramassent autrement.
- La télémétrie de production ne note pas le moment du seuil ni l'origine des points.
