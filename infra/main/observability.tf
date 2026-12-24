# Observabilité du jeu : le serveur écrit ses événements (packages/server/src/telemetry.ts) dans
# /var/log/arena/events.log, que l'agent CloudWatch envoie dans ce groupe (deploy/observability). Des filtres en tirent
# cinq métriques (espace WinOrWipe), affichées avec des requêtes Logs Insights sur le tableau de bord « win-or-wipe ».
# No IP address, no nickname. For player return measurement (decided 2026-12-10), join and result events carry an ID
# drawn at random in the browser (13 months at most), with its first-visit day and source (see
# packages/server/src/telemetry.ts, visitorOf).
locals {
  metrics_namespace = "WinOrWipe"

  # Métrique => filtre et valeur. Un « joueur actif » a fait au moins 5 actions dans sa partie.
  game_metrics = {
    PlayersOnline  = { pattern = "{ $.event = \"snapshot\" }", value = "$.online" }
    PlayersInMatch = { pattern = "{ $.event = \"snapshot\" }", value = "$.in_match" }
    PlayClicks     = { pattern = "{ $.event = \"join\" }", value = "1" }
    MatchesStarted = { pattern = "{ $.event = \"match_start\" }", value = "1" }
    ActivePlayers  = { pattern = "{ ($.event = \"player_result\") && ($.active = 1) }", value = "1" }
  }
}

resource "aws_cloudwatch_log_group" "events" {
  name              = "/arena/events"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_metric_filter" "game" {
  for_each = local.game_metrics

  name           = each.key
  log_group_name = aws_cloudwatch_log_group.events.name
  pattern        = each.value.pattern

  metric_transformation {
    name      = each.key
    namespace = local.metrics_namespace
    value     = each.value.value
    unit      = "Count"
  }
}

locals {
  dashboard_source = "SOURCE '${aws_cloudwatch_log_group.events.name}'"

  metric_widget = {
    online = {
      title   = "Joueurs connectés et en partie (max. sur 5 min)"
      stat    = "Maximum"
      period  = 300
      metrics = ["PlayersOnline", "PlayersInMatch"]
    }
    activity = {
      title   = "Clics sur « Jouer », parties lancées, joueurs actifs (par heure)"
      stat    = "Sum"
      period  = 3600
      metrics = ["PlayClicks", "MatchesStarted", "ActivePlayers"]
    }
  }

  log_widgets = [
    {
      title = "Joueurs et joueurs actifs, par jour"
      query = "filter event = \"player_result\" | stats count(*) as joueurs, sum(active) as actifs, avg(actions) as actions_moyennes by bin(1d)"
    },
    {
      title = "Classes jouées par les joueurs actifs"
      query = "filter event = \"player_result\" and active = 1 | stats count(*) as joueurs by class | sort joueurs desc"
    },
    {
      title = "Parties : fin (fin, abandon, arrêt du serveur), vainqueur (0 = bleus, 1 = rouges), durée, humains"
      query = "filter event = \"match_end\" | stats count(*) as parties, avg(seconds) as duree_moyenne_s, avg(humans_start) as humains_moyens, avg(active_humans) as actifs_moyens by reason, winner"
    },
    {
      title = "Fin de partie des joueurs (fin, parti, chargement trop long, arrêt du serveur)"
      query = "filter event = \"player_result\" | stats count(*) as joueurs, avg(seconds) as presence_moyenne_s by left"
    },
    {
      # Player return measurement (random visitor ID, see server/src/telemetry.ts); D1 and D7: npm run retention.
      title = "Unique players per day (visitor IDs, without ?src=dev links)"
      query = "filter event = \"join\" and ispresent(visitor) and src != \"dev\" | stats count_distinct(visitor) as unique_players by bin(1d)"
    },
    {
      title = "Player sources (visitor IDs)"
      query = "filter event = \"join\" and ispresent(visitor) and src != \"dev\" | stats count_distinct(visitor) as players by src | sort players desc"
    },
    {
      title = "Navigateurs (clics sur « Jouer »)"
      query = "filter event = \"join\" | stats count(*) as clics by browser, mobile | sort clics desc"
    },
    # Accueil (packages/server/src/homeEvents.ts) : session = une ouverture de la page ; auto « play » : lien direct ; first =
    # aucun visiteur connu dans ce navigateur. Depuis le 2026-12-24, « play » mène au 3v3 (avant : au 8v8), le bouton du
    # tutoriel et son départ d'office (« training ») n'existent plus, et first voulait dire « tutoriel jamais fait ».
    {
      title = "Accueil : sessions par événement (home_leave : page fermée ou cachée ; départs sans jouer = home_view sans home_click play)"
      query = "filter event like /^home_/ and src != \"dev\" | stats count_distinct(session) as sessions by event, button, auto, mobile | sort event asc, sessions desc"
    },
    {
      title = "Accueil : temps avant le clic ou le départ (secondes)"
      query = "filter (event = \"home_click\" or event = \"home_leave\") and src != \"dev\" | stats count(*) as fois, pct(seconds, 50) as mediane_s, pct(seconds, 90) as p90_s by event, button, mobile | sort fois desc"
    },
    # Tutoriel (packages/server/src/TrainingRoom.ts) : index est le rang de l'étape dans le tutoriel (pour trier), origin
    # « first » quand il s'ouvre d'office à la première visite, « button » par le bouton de l'accueil (retirés le 2026-12-24).
    {
      title = "Tutoriel : joueurs ayant atteint chaque étape (entonnoir ; mobile : 1 = téléphone ou tablette)"
      query = "filter event = \"training_step\" | stats count_distinct(room) as joueurs by index, step, mobile | sort index asc"
    },
    {
      title = "Tutorial: loading (training_loaded: finished, with its time in seconds; training_leave: left while loading, how far and after how long; mobile: 1 = phone or tablet; hidden: 1 = page hidden during loading, time includes the pause)"
      query = "filter event = \"training_loaded\" or (event = \"training_leave\" and reason = \"loading\") | stats count(*) as players, pct(load_seconds, 50) as median_s, pct(load_seconds, 90) as p90_s, avg(load_percent) as left_at_percent, avg(seconds) as left_after_s by event, mobile, hidden"
    },
    # Match loading (packages/server/src/ArenaRoom.ts): arena_loaded when a player has everything (time since joining,
    # lobby included; phase: where it ended), arena_leave when a player leaves before the match starts.
    {
      title = "Match: loading time (arena_loaded: seconds since joining, lobby included; phase: lobby or loading screen; hidden: 1 = page hidden at some point)"
      query = "filter event = \"arena_loaded\" and (not ispresent(src) or src != \"dev\") | stats count(*) as players, pct(load_seconds, 50) as median_s, pct(load_seconds, 90) as p90_s by mobile, browser, phase, hidden"
    },
    {
      title = "Match: players who left before it started (arena_leave: phase, how far their loading was, after how long)"
      query = "filter event = \"arena_leave\" and (not ispresent(src) or src != \"dev\") | stats count(*) as players, avg(load_percent) as left_at_percent, pct(seconds, 50) as median_s by phase, mobile, browser"
    },
    {
      title = "Tutoriel : sorties (skip : passé, done : terminé, quit : page fermée, loading : pendant le chargement)"
      query = "filter event = \"training_leave\" | stats count(*) as joueurs, avg(seconds) as duree_moyenne_s by reason, origin, mobile | sort joueurs desc"
    },
    {
      title = "Tutoriel : étape où les joueurs le passent ou l'abandonnent"
      query = "filter event = \"training_leave\" and (reason = \"skip\" or reason = \"quit\") | stats count(*) as joueurs, avg(step_seconds) as temps_sur_l_etape_s by index, step, reason | sort index asc"
    },
    {
      title = "Tutoriel : temps passé par étape (secondes)"
      query = "filter event = \"training_step\" and prev != step | stats count(*) as passages, avg(step_seconds) as moyenne_s, pct(step_seconds, 50) as mediane_s, pct(step_seconds, 90) as p90_s by prev_index, prev | sort prev_index asc"
    },
    {
      title = "Affichage : images/s selon la vitesse de calcul de l'appareil (calcul_ms par tranches de 2 ms : environ 2 sur un Mac récent, plus haut = plus lent)"
      query = "filter event = \"player_result\" and ispresent(cpu_ms) | fields floor(cpu_ms / 2) * 2 as calcul_ms | stats count(*) as joueurs, avg(fps) as ips_moyen, avg(fps_low) as ips_bas, avg(ms_babylon) as babylon_ms by calcul_ms, browser, mobile | sort calcul_ms asc"
    },
    {
      title = "Affichage : images/s selon la densité de l'écran (rendu final, baisses de résolution, annulées faute d'effet ; calcul_ms : vitesse de l'appareil, plus haut = plus lent)"
      query = "filter event = \"player_result\" and ispresent(fps) | stats count(*) as joueurs, avg(fps) as ips_moyen, avg(fps_low) as ips_bas, avg(cpu_ms) as calcul_ms, avg(scale) as densite_rendu, sum(drops) as baisses, sum(reverted) as baisses_annulees by dpr, browser | sort joueurs desc"
    },
  ]
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "win-or-wipe"
  dashboard_body = jsonencode({
    # Une semaine par défaut (les tableaux « par jour », classes, navigateurs n'auraient sinon que les 3 dernières heures).
    start = "-P7D"
    widgets = concat(
      [for i, key in ["online", "activity"] : {
        type   = "metric"
        x      = 12 * i
        y      = 0
        width  = 12
        height = 6
        properties = {
          title   = local.metric_widget[key].title
          region  = var.region
          view    = "timeSeries"
          stacked = false
          stat    = local.metric_widget[key].stat
          period  = local.metric_widget[key].period
          metrics = [for name in local.metric_widget[key].metrics : [local.metrics_namespace, name]]
        }
      }],
      [for i, widget in local.log_widgets : {
        type   = "log"
        x      = 12 * (i % 2)
        y      = 6 + 6 * floor(i / 2)
        width  = 12
        height = 6
        properties = {
          title  = widget.title
          region = var.region
          view   = "table"
          query  = "${local.dashboard_source} | ${widget.query}"
        }
      }],
    )
  })
}
