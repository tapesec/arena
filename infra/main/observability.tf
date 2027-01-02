# Observabilité du jeu : le serveur écrit ses événements (packages/server/src/telemetry.ts) dans
# /var/log/arena/events.log, que l'agent CloudWatch envoie dans ce groupe (deploy/observability). Des filtres en tirent
# six métriques (espace WinOrWipe), affichées avec des requêtes Logs Insights sur le tableau de bord « win-or-wipe ».
# No IP address, no nickname. For player return measurement (decided 2026-12-10), join and result events carry an ID
# drawn at random in the browser (13 months at most), with its first-visit day and source (see
# packages/server/src/telemetry.ts, visitorOf).
locals {
  metrics_namespace = "WinOrWipe"

  # Métrique => filtre et valeur. Un « joueur actif » a fait au moins 5 actions dans sa partie.
  game_metrics = {
    PlayersOnline  = { pattern = "{ $.event = \"snapshot\" }", value = "$.online" }
    PlayersInMatch = { pattern = "{ $.event = \"snapshot\" }", value = "$.in_match" }
    # (Its name is older than the rooms: it counts the entries into a lobby, "Play again" and invitations included.)
    PlayClicks     = { pattern = "{ $.event = \"join\" }", value = "1" }
    HomePlayClicks = { pattern = "{ ($.event = \"home_click\") && ($.button = \"play\") }", value = "1" }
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

  # Conversion funnel, in visits (one opening of the page; "session" in the events): one line per visit, with the steps it
  # reached. Same query as packages/server/src/funnel.ts (npm run retention), which explains it: change both. (coalesce: a test on
  # a field the event does not have empties the whole condition.) Visits
  # opened before the page sent its visit with the games (linked) are left out.
  funnel_visits = <<-EOT
    filter ispresent(session)
    | fields if(event = "home_view" and coalesce(linked, 0) = 1 and coalesce(src, "") != "dev" and coalesce(browser, "") != "HeadlessChrome", 1, 0) as is_view,
      if(event = "join" or (event = "player_result" and coalesce(round, 0) >= 1 and coalesce(left, "") in ["fin", "parti", "arret"]) or (event = "home_click" and coalesce(button, "") in ["play", "create", "join", "friends"]) or (event = "home_view" and coalesce(auto, "") = "play"), 1, 0) as is_click,
      if(event = "join" or (event = "player_result" and coalesce(round, 0) >= 1 and coalesce(left, "") in ["fin", "parti", "arret"]), 1, 0) as is_lobby, if(event = "join", toMillis(@timestamp), 0) as join_at,
      if((event = "player_result" and coalesce(round, 0) >= 1 and coalesce(left, "") in ["fin", "parti", "arret"]), 1, 0) as is_start,
      if(event = "player_result" and coalesce(round, 0) >= 2, 1, 0) as is_round2, if(event = "player_result" and coalesce(left, "") = "fin", 1, 0) as is_end,
  if(event = "player_result" and coalesce(left, "") = "fin", toMillis(@timestamp), 9999999999999) as end_at
    | stats coalesce(max(is_view), 0) as viewed, coalesce(max(is_click), 0) as click, coalesce(max(is_lobby), 0) as lob, max(join_at) as last_join, min(end_at) as first_end,
      coalesce(max(is_start), 0) as begun, coalesce(max(is_round2), 0) as r2, coalesce(max(is_end), 0) as done, earliest(src) as source, earliest(mobile) as phone by session
    | filter viewed = 1
    | fields if(done = 1 and last_join > first_end, 1, 0) as more, if(phone = 1, "téléphone", "ordinateur") as appareil, "visites" as tunnel
  EOT
  funnel_counts = "count(*) as arrivee, sum(click) as clic_jouer, sum(lob) as salon, sum(begun) as partie_lancee, sum(r2) as manche_2, sum(done) as partie_finie, sum(more) as relance"
  funnel_shares = "count(*) as visites, floor(0.5 + 100 * sum(click) / count(*)) as clic_jouer_pct, floor(0.5 + 100 * sum(lob) / count(*)) as salon_pct, floor(0.5 + 100 * sum(begun) / count(*)) as partie_lancee_pct, floor(0.5 + 100 * sum(r2) / count(*)) as manche_2_pct, floor(0.5 + 100 * sum(done) / count(*)) as partie_finie_pct, floor(0.5 + 100 * sum(more) / count(*)) as relance_pct"

  # At the top of the dashboard. width: out of 24.
  funnel_widgets = [
    {
      title = "Tunnel de conversion (visites) : arrivée, clic sur « Jouer », salon, partie lancée, manche 2, partie finie, relance"
      view  = "bar"
      x     = 0
      y     = 0
      width = 24
      query = "${local.funnel_visits} | stats ${local.funnel_counts} by tunnel"
    },
    {
      title = "Tunnel par appareil (% des arrivées)"
      view  = "table"
      x     = 0
      y     = 6
      width = 12
      query = "${local.funnel_visits} | stats ${local.funnel_shares} by appareil | sort visites desc"
    },
    {
      title = "Tunnel par source de la visite (% des arrivées)"
      view  = "table"
      x     = 12
      y     = 6
      width = 12
      query = "${local.funnel_visits} | stats ${local.funnel_shares} by source | sort visites desc"
    },
    {
      title = "Où s'arrêtent les joueurs : manche en cours à leur départ (partis) ou à la fin du match (finis)"
      view  = "table"
      x     = 0
      y     = 12
      width = 12
      query = "filter event = \"player_result\" and round >= 1 and coalesce(src, \"\") != \"dev\" | fields if(left = \"parti\", 1, 0) as gone, if(left = \"fin\", 1, 0) as done | stats sum(gone) as partis, sum(done) as finis by round as manche | sort manche asc"
    },
    {
      title = "Ce qui mène au salon (home : accueil, again : rejouer, invite : invitation ou page rechargée, link : lien direct)"
      view  = "table"
      x     = 12
      y     = 12
      width = 12
      query = "filter event = \"join\" and ispresent(from) and coalesce(src, \"\") != \"dev\" | stats count(*) as entrees by from as origine | sort entrees desc"
    },
  ]
  # Height of the rows above.
  funnel_height = 18

  metric_widget = {
    online = {
      title   = "Joueurs connectés et en partie (max. sur 5 min)"
      stat    = "Maximum"
      period  = 300
      metrics = ["PlayersOnline", "PlayersInMatch"]
    }
    activity = {
      title   = "Clics sur « Jouer », entrées dans un salon, parties lancées, joueurs actifs (par heure)"
      stat    = "Sum"
      period  = 3600
      metrics = ["HomePlayClicks", "PlayClicks", "MatchesStarted", "ActivePlayers"]
    }
  }

  metric_labels = {
    HomePlayClicks = "Clics sur « Jouer » (accueil)"
    PlayClicks     = "Entrées dans un salon"
    MatchesStarted = "Parties lancées"
    ActivePlayers  = "Joueurs actifs"
    PlayersOnline  = "Connectés"
    PlayersInMatch = "En partie"
  }

  log_widgets = [
    {
      title = "Joueurs et joueurs actifs, par jour (sans ?src=dev)"
      query = "filter event = \"player_result\" and coalesce(src, \"\") != \"dev\" | stats count(*) as joueurs, sum(active) as actifs, avg(actions) as actions_moyennes by bin(1d)"
    },
    {
      title = "Classes jouées par les joueurs actifs (sans ?src=dev)"
      query = "filter event = \"player_result\" and active = 1 and coalesce(src, \"\") != \"dev\" | stats count(*) as joueurs by class | sort joueurs desc"
    },
    {
      title = "Parties : fin (fin, abandon, arrêt du serveur), vainqueur (0 = bleus, 1 = rouges), durée, humains"
      query = "filter event = \"match_end\" | stats count(*) as parties, avg(seconds) as duree_moyenne_s, avg(humans_start) as humains_moyens, avg(active_humans) as actifs_moyens by reason, winner"
    },
    {
      title = "Fin de partie des joueurs (fin, parti, chargement trop long, arrêt du serveur), sans ?src=dev"
      query = "filter event = \"player_result\" and coalesce(src, \"\") != \"dev\" | stats count(*) as joueurs, avg(seconds) as presence_moyenne_s by left"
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
      title = "Navigateurs (entrées dans un salon, sans ?src=dev)"
      query = "filter event = \"join\" and coalesce(src, \"\") != \"dev\" | stats count(*) as entrees by browser, mobile | sort entrees desc"
    },
    {
      # Link checkers that pass for players (packages/server/src/robots.ts): written apart, counted nowhere else.
      title = "Robots écartés des mesures, par source (was : ce qu'ils ont fait)"
      query = "filter event = \"robot\" | stats count(*) as fois by src, was | sort src asc, fois desc"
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
  ]
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "win-or-wipe"
  dashboard_body = jsonencode({
    # Une semaine par défaut (les tableaux « par jour », classes, navigateurs n'auraient sinon que les 3 dernières heures).
    start = "-P7D"
    widgets = concat(
      [for widget in local.funnel_widgets : {
        type   = "log"
        x      = widget.x
        y      = widget.y
        width  = widget.width
        height = 6
        properties = {
          title  = widget.title
          region = var.region
          view   = widget.view
          query  = "${local.dashboard_source} | ${widget.query}"
        }
      }],
      [for i, key in ["online", "activity"] : {
        type   = "metric"
        x      = 12 * i
        y      = local.funnel_height
        width  = 12
        height = 6
        properties = {
          title   = local.metric_widget[key].title
          region  = var.region
          view    = "timeSeries"
          stacked = false
          stat    = local.metric_widget[key].stat
          period  = local.metric_widget[key].period
          metrics = [for name in local.metric_widget[key].metrics : [local.metrics_namespace, name, { label = lookup(local.metric_labels, name, name) }]]
        }
      }],
      [for i, widget in local.log_widgets : {
        type   = "log"
        x      = 12 * (i % 2)
        y      = local.funnel_height + 6 + 6 * floor(i / 2)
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
