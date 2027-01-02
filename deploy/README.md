# Mise en ligne

Le jeu tourne sur un serveur EC2 (eu-west-3) derrière Cloudflare ; ses assets (modèles, images, sons, musique) sont dans le
bucket S3 `assets.winorwipe.com`, servis par Cloudflare. L'infrastructure est décrite en Terraform :

- `infra/bootstrap` : socle (bucket de l'état, accès OIDC de GitHub Actions, alerte de budget), appliqué à la main
  depuis le poste ;
- `infra/main` : réseau, serveur, buckets des assets et des versions, réglages de la zone Cloudflare (DNS, SSL,
  règles), appliqué par la pipeline.

## Pipeline (GitHub Actions)

- `ci.yml` : typage et tests sur chaque pull request.
- `terraform-plan.yml` : plan de `infra/main` en lecture seule sur les pull requests qui le touchent.
- `deploy.yml` : à chaque push sur `main`, tests puis plan (affiché dans le résumé du run), puis, sans validation
  manuelle, apply de `infra/main` dans l'environnement `production`, build du client et installation du serveur
  (`deploy/install.sh`, lancé par Session Manager : Node 22, nginx en HTTPS, service systemd `arena`, mises à jour
  automatiques).

## Mises à jour du serveur

Amazon Linux 2023 suit les dépôts `latest` (`/etc/dnf/vars/releasever`) ; `deploy/maintenance/` :

- chaque nuit à 3 h 30 (heure de Paris), `dnf-automatic` installe les correctifs de sécurité ;
- à 4 h, `arena-maintenance` redémarre la machine si une mise à jour l'exige (noyau, glibc, systemd…), sinon
  seulement nginx et le serveur de jeu s'ils utilisent une bibliothèque remplacée. Les parties en cours sont coupées.
  Elle attend la fin des mises à jour et d'un déploiement en cours (verrou `/run/arena-deploy.lock`, pris aussi par
  `install.sh`) ; en cas d'erreur, elle échoue sans rien redémarrer.
- si la machine était éteinte à 3 h 30, les correctifs s'installent à son démarrage ; le redémarrage éventuel des
  services attend 4 h.

Journaux : `journalctl -u dnf-automatic -u arena-maintenance` (Session Manager).

## Observabilité

Le serveur écrit ses événements de jeu (`packages/server/src/telemetry.ts`) dans `/var/log/arena/events.log`, une ligne
JSON par événement : `join` (entrée dans un salon, avec ce qui y mène : `from`), `match_start`, `match_end`, `enter_match` (salon privé : à la place d'un bot en cours de partie), et `snapshot` chaque minute (joueurs connectés et en
partie), et `player_result` (ce que devient chaque joueur humain : partie finie, départ, départ pendant le chargement, chargement trop long, arrêt du serveur ; écrit par le 3v3 depuis janvier 2027). Ni IP, ni pseudo : la famille de navigateur et, pour mesurer le retour des joueurs, un
identifiant tiré au hasard dans le navigateur (voir `visitorOf` dans `telemetry.ts`).

L'agent CloudWatch (`deploy/observability/`) les envoie dans le groupe `/arena/events` (gardé 30 jours). Des filtres en
tirent six métriques (espace `WinOrWipe` : `PlayersOnline`, `PlayersInMatch`, `HomePlayClicks` (clics sur « Jouer »),
`PlayClicks` (nom ancien : les entrées dans un salon), `MatchesStarted`, `ActivePlayers`), affichées avec des tableaux Logs Insights sur le tableau de bord CloudWatch **win-or-wipe**
(`infra/main/observability.tf`). Les visiteurs du site sont comptés par Cloudflare Web Analytics (activé à la main dans
Cloudflare, script injecté automatiquement).

**Tunnel de conversion**, en haut du tableau de bord et, en pourcentages, dans `npm run retention` : arrivée sur l'accueil, clic
sur « Jouer », salon, partie lancée, manche 2, partie finie, relance (retour dans un salon après une partie finie). Il compte des **visites** (une ouverture de la page,
champ `session`, tiré au hasard et gardé en mémoire seulement), que la page envoie aussi en rejoignant une partie. Une partie n'y
apparaît qu'au départ du joueur ou à la fin du match. Ne sont pas comptés : les liens `?src=dev`, les robots, les joueurs qui refusent
la mesure (sauf leur arrivée, si le refus vient après : ils ont alors l'air d'être partis), ni les visites d'avant sa mise en ligne. La requête existe en deux exemplaires (`infra/main/observability.tf`,
`packages/server/src/funnel.ts`), un test vérifie qu'ils sont identiques.

**Robots** : à chaque lien posté sur YouTube, un contrôle automatique ouvre trois fois le jeu dans la minute (Chrome d'ordinateur, clic sur
« Jouer » à 20 s, aucune partie). Le serveur le reconnaît à son réseau (`packages/server/src/robots.ts`, adresse lue puis oubliée) et écrit ses
événements sous le nom `robot` : rien ne les compte, sauf le tableau « Robots écartés des mesures ». Si des visites de ce genre
reviennent dans le tunnel, le robot a changé de réseau : chercher les adresses voisines de `Google-Safety` dans
`/var/log/nginx/access.log`. Ses passages d'avant cette règle (1er et 2 janvier 2027) restent comptés : 30 jours dans les
tableaux et `npm run retention`, plus longtemps dans les deux courbes, dont les métriques ne s'effacent pas avec les journaux.

**Ne pas se compter** : ouvrir une fois `https://twilightrift.io/?src=dev` dans chaque navigateur, téléphone compris (un onglet
privé l'oublie à sa fermeture). L'ouverture suffit, sans cliquer sur « Jouer », sauf si la mesure est refusée
dans les crédits ou le stockage bloqué ; à refaire après 13 mois, ou après avoir refusé puis réaccepté la mesure. Les tableaux du tableau de bord écartent ces
navigateurs, sauf « Parties » (un match n'a pas de source) ; les deux courbes (connectés, clics par heure) les comptent encore. Ce
qui a été joué avant le marquage reste compté.

## Alertes

Si les mises à jour, la maintenance de 4 h ou le serveur de jeu (5 démarrages en 5 minutes : il reste alors arrêté,
relance par `systemctl reset-failed arena && systemctl start arena` ou par un déploiement) échouent, systemd
lance `arena-alert` (`deploy/alerts/`), qui publie le nom du service et la fin de son journal sur le sujet SNS
`arena-alerts`. Le sujet et l'abonnement e-mail sont dans `infra/bootstrap` (adresse dans `terraform.tfvars`, non
versionné) ; l'abonnement se confirme une fois par le lien de l'e-mail d'AWS. Essai :
`systemctl start arena-alert@essai.service` (Session Manager). Un plantage isolé, relancé seul, ne prévient pas.

## Réglages à faire une fois

### GitHub (Settings du dépôt)

1. **Branches** : protéger `main` (pull request obligatoire, pas de contournement par les administrateurs).
2. **Environments** : créer `production`, avec déploiement limité à la branche `main`, sans « Required reviewers » :
   tout push sur `main` est déployé aussitôt (le garde-fou est la protection de `main`). Pour relire le plan avant
   chaque déploiement, cocher « Required reviewers » : le job `deploy` attend alors une validation.
3. **Secrets and variables → Actions** :
   secrets du dépôt (masqués dans les journaux, qui sont publics) :
   - `AWS_PLAN_ROLE_ARN`, `AWS_DEPLOY_ROLE_ARN` et `TF_STATE_BUCKET` (sorties de `terraform output` dans
     `infra/bootstrap`) ;
   - `VITE_SOUND_KEY` (clé des sons protégés, la même que dans `packages/client/.env.local`) ;
   - `CLOUDFLARE_API_TOKEN_READ` (jeton Cloudflare de lecture, pour les plans) ;
   - `TFPLAN_KEY` (phrase de chiffrement du plan enregistré, aléatoire : les artefacts d'un dépôt public sont
     téléchargeables par tous).

   Secret de l'**environnement** `production` (donné seulement au job de déploiement, sur `main`) :
   - `CLOUDFLARE_API_TOKEN` (jeton Cloudflare d'écriture, pour l'apply).
4. **Actions → General** : « Require approval for all external contributors » (les pull requests venues de forks
   n'exécutent rien sans accord).

### Certificat Origin CA (Cloudflare → AWS)

Dans Cloudflare, zone `twilightrift.io` : SSL/TLS → Origin Server → Create Certificate (noms `twilightrift.io` et
`*.twilightrift.io`). Ranger le certificat et la clé privée dans deux paramètres SSM chiffrés, lus par le serveur à
chaque déploiement (`--overwrite` s'ils existent déjà) :

```sh
aws ssm put-parameter --profile lionnel-perso --region eu-west-3 --type SecureString \
  --name /arena/origin/certificate --value file://origin.pem
aws ssm put-parameter --profile lionnel-perso --region eu-west-3 --type SecureString \
  --name /arena/origin/private-key --value file://origin.key
```

puis supprimer les deux fichiers du poste.

### Webhook Discord des salons privés (facultatif)

L'hôte d'un salon privé peut l'annoncer dans `pvp-meetups` (`packages/server/src/announcements.ts`). L'adresse du webhook de ce salon est un
**secret** : qui l'a peut écrire dans le salon. Elle est dans le paramètre SSM chiffré `/arena/discord/rooms-webhook`, lu à chaque déploiement
et remis au service par `/etc/arena/secrets.env`. Sans ce paramètre, le bouton n'apparaît pas. Pour changer d'adresse : supprimer le webhook dans
Discord, en créer un autre, remplacer le paramètre, redéployer.

### Jetons d'API Cloudflare

Dans Cloudflare : Manage account → Account API tokens → Create Token → Start from scratch, limités à la zone
`winorwipe.com` (jamais la « Global API key ») :

- `arena-terraform-read` : Zone, DNS, Zone Settings, Config Settings, Zone Transform Rules, Cache Settings et
  Zone SSL & Certificates en **Read** ;
- `arena-terraform-edit` : Zone en Read ; les six autres en **Edit**.

Le nom du compte Cloudflare est lu par Terraform : ne pas y laisser d'adresse e-mail (nom par défaut « …'s Account »,
à changer dans Manage account → Configurations).

Pour les plans sur le poste, le jeton de lecture est rangé dans le trousseau macOS (jeton copié dans le
presse-papiers) :

```sh
security add-generic-password -U -a arena -s cloudflare-api-token-read -w "$(pbpaste)" && pbcopy < /dev/null
```

puis, pour un plan : `CLOUDFLARE_API_TOKEN=$(security find-generic-password -a arena -s cloudflare-api-token-read -w)
terraform plan -lock=false`.

### Cloudflare (géré par Terraform, `infra/main/cloudflare.tf`)

La zone `winorwipe.com` est créée à la main avec le domaine ; Terraform gère son contenu (rien à créer à la main,
sinon l'apply échoue sur un doublon) :

- DNS en mode proxy : `winorwipe.com` (`A` vers l'IP du serveur) et `assets` (`CNAME` vers le bucket) ;
- SSL **Full** (nginx n'a plus de certificat pour ce nom, voir « Moving to twilightrift.io ») et redirection vers HTTPS ;
- règle de configuration : SSL **Flexible** pour `assets.winorwipe.com` (l'adresse site web de S3 ne parle que HTTP) ;
- règle d'en-têtes de réponse : `Access-Control-Allow-Origin: https://winorwipe.com` sur `assets.winorwipe.com` ;
- règle de cache : tout `assets.winorwipe.com` en cache (noms à empreinte), pour la durée annoncée par S3 ;
- Authenticated Origin Pulls (`infra/main/origin_pull.tf`) : Cloudflare présente au serveur un certificat client
  propre à la zone, signé par une autorité générée par Terraform ; nginx n'accepte que les certificats de cette
  autorité. La pipeline attend que Cloudflare ait activé le certificat, puis joint l'autorité (publique) à la version
  installée. Le certificat (cinq ans) est renouvelé par un plan ordinaire trente jours avant son expiration, sans
  changer l'autorité (vingt ans).

Une règle ajoutée à la main dans le tableau de bord dans ces phases (configuration, en-têtes de réponse, cache) est
effacée au prochain apply : passer par `cloudflare.tf`. L'IP du serveur est masquée dans les journaux
(`terraform output -raw server_ip` pour la lire).

## Moving to twilightrift.io (2026-12)

The game was renamed Twilight Rift. The move happens in three steps so the site never goes down (see
`infra/main/variables.tf`, `game_domain`):

**Step 1: twilightrift.io serves the game alongside winorwipe.com.** Before merging:
1. Cloudflare: add the `twilightrift.io` zone (free plan) and delete every DNS record the wizard imports (Terraform
   creates the apex record; a duplicate makes the apply fail). At the registrar, turn DNSSEC off if it is on, then set
   the nameservers Cloudflare gives. Wait until the zone is **active** and its edge certificate (SSL/TLS → Edge
   Certificates) is **active**.
2. Cloudflare API tokens: add the `twilightrift.io` zone to both, with the same permissions as `winorwipe.com` (Zone,
   DNS, Zone Settings, Config Settings, Zone Transform Rules, Cache Settings, Zone SSL & Certificates; Read on
   `arena-terraform-read`, Edit on `arena-terraform-edit`, Zone stays Read).

Check after the deploy: https://twilightrift.io loads and plays, assets included.

**Step 2: the origin certificate moves to twilightrift.io.** An Origin CA certificate created in the `twilightrift.io`
zone (hosts `twilightrift.io` and `*.twilightrift.io`) replaced the winorwipe.com one in the two SSM parameters on
2026-12-11 (see « Certificat Origin CA ») and was installed on nginx by the next deploy, with both zones on SSL "full"
in between (Terraform applies before the install, so "strict" would have rejected the old certificate). twilightrift.io
then moved to "strict"; winorwipe.com stays "full" (nginx has no certificate for it any more). Done 2026-12-11.

**Step 3: winorwipe.com** is removed, or redirected to twilightrift.io (to decide). Removing it means moving the assets
to a new bucket first (the bucket name must match its host). Redirecting it means a Single Redirect rule (add Single
Redirect, Read / Edit, on `winorwipe.com` to the tokens); check: `curl -I "https://winorwipe.com/x?y=1"` answers a 301
to `https://twilightrift.io/x?y=1`.

## Ordre du premier déploiement

1. Environnement `production`, secrets, jetons et certificat ci-dessus **avant le premier push** (sinon GitHub
   crée l'environnement à la volée, sans limite à la branche `main`), puis protection de `main` une fois la branche
   poussée.
2. Push sur `main` : la pipeline crée l'infrastructure et règle Cloudflare (le serveur n'est pas encore installé :
   manifeste des assets vide).
3. `npm run deploy-assets`, puis commit et push du manifeste : la pipeline installe le serveur.
4. https://twilightrift.io.

## Rendering performance (measured 2026-12-21)

Local dev build in Chrome on the designer's Mac (canvas 2648×1428, devicePixelRatio 2), during a fight, one
match. Draw calls and triangles were counted by wrapping the WebGL2 draw functions. Render CPU time is the time
spent in the frame's earlier requestAnimationFrame callbacks (Babylon's render). The GPU's own time was not measured.

| | 3v3 (fight) |
|---|---|
| Frames per second | 60 (vsync cap) |
| Render CPU time per frame, mean / 95th percentile | 3.3 ms / 7.3 ms |
| Triangles per frame | about 0.6 million |
| Draw calls per frame, mean | about 270 to 310 |
| Draw calls per frame, peak | about 450 (spell effects) |
| JavaScript heap | 600 to 690 MB |

Conclusion: the main risk is the peak in draw calls and the transparent overdraw of the large spell effects (Frost Nova, Ice Wall, Fire
Elementals). On a low-end phone those are what will cost frames, not the number of players. The heap is high and is worth investigating before the mobile release. Still to do: measure on a real phone, and the GPU time
(`EXT_disjoint_timer_query_webgl2`).

**Freezes in a match (2027-01-01).** They came from the first time each thing showed: 51 shaders compiled during the first
22 s of a fight, a font looked up, a character created. Now `rehearsal.ts` draws every spell once behind the waiting screens,
compiled shaders are kept until the match is left, and the resolution settled on is kept from one match to the next. To measure it again (a
real 3v3 between bots, phone screen, CPU slowed 4 times, about a minute):

```
npx tsx scripts/perf-fight.mts seconds=25 dawn=batisseur,arcaniste,gardien dusk=tireur,arcaniste,lame
```

It lists the late pictures with what filled them, and the shaders compiled during the fight: close to none is the aim. The
graphics chip stays the computer's: only a real phone tells the rest (`?stats`).

## Assets: compression and loading measurements (2026-12)

`npm run deploy-assets` publishes the models with quantized normals, UVs and vertex colors (models without a skeleton
only, positions untouched) and stores models, FBX animations, `protected.bin` and JSON files Brotli-compressed in the
bucket (`Content-Encoding: br`): 91.6 MB of assets become 47.8 MB on the wire. The files of `public/` are not modified.
After a change to that script, run it and commit the manifest: every file whose content or stored encoding changed
gets a new hashed name (so no cache keeps the old copy), the old ones stay in the bucket for the versions of the game
still open.

To measure a loading as a phone on a mobile network sees it, without touching production:

```sh
npm run deploy-assets -- --local /tmp/arena-assets          # writes the files and the manifest (git restore it after)
node scripts/perf-assets-server.mjs /tmp/arena-assets --mbps 10   # the CDN's stand-in, 10 Mbit/s for all downloads
VITE_ASSETS_URL=http://localhost:4174/ VITE_SERVER_URL=http://localhost:2567 npm run build -w @arena/client
npx vite preview --port 4173                                 # in packages/client, with the game server running
```

`http://localhost:4174/__stats` gives the requests and bytes since the last `/__reset`.
