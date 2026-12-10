# Adresses de Cloudflare, publiées par Cloudflare (sans authentification). Le serveur de jeu et le bucket des assets
# ne répondent qu'à elles : les joueurs passent forcément par le CDN.
data "http" "cloudflare_ips" {
  url = "https://api.cloudflare.com/client/v4/ips"

  retry {
    attempts = 3
  }

  # Une réponse vide ou tronquée supprimerait toutes les règles d'entrée : le plan s'arrête plutôt.
  lifecycle {
    postcondition {
      condition = (
        self.status_code == 200 &&
        try(jsondecode(self.response_body).success, false) &&
        length(try(jsondecode(self.response_body).result.ipv4_cidrs, [])) > 0 &&
        length(try(jsondecode(self.response_body).result.ipv6_cidrs, [])) > 0
      )
      error_message = "Impossible de lire la liste des adresses de Cloudflare."
    }
  }
}

locals {
  cloudflare_ipv4 = jsondecode(data.http.cloudflare_ips.response_body).result.ipv4_cidrs
  cloudflare_ipv6 = jsondecode(data.http.cloudflare_ips.response_body).result.ipv6_cidrs
}

# Zones (created by hand in Cloudflare with each domain; Terraform only manages their content): the game domain, and
# the former domain, which redirects to it and hosts the assets (see variables.tf, legacy_domain).
data "cloudflare_zone" "game" {
  filter = {
    name = var.domain
  }
}

data "cloudflare_zone" "main" {
  filter = {
    name = var.legacy_domain
  }
}

# Le jeu et ses assets, derrière le proxy de Cloudflare (CDN, certificat public, IP d'origine masquée : marquée
# sensible pour ne pas paraître dans les plans, publics).
resource "cloudflare_dns_record" "game" {
  zone_id = data.cloudflare_zone.game.id
  name    = var.domain
  type    = "A"
  content = sensitive(aws_eip.server.public_ip)
  proxied = true
  ttl     = 1
}

# Former domain's apex: proxied so the redirect rule below answers it (requests never reach the server).
moved {
  from = cloudflare_dns_record.game
  to   = cloudflare_dns_record.legacy_apex
}

resource "cloudflare_dns_record" "legacy_apex" {
  zone_id = data.cloudflare_zone.main.id
  name    = var.legacy_domain
  type    = "A"
  content = sensitive(aws_eip.server.public_ip)
  proxied = true
  ttl     = 1
}

resource "cloudflare_dns_record" "assets" {
  zone_id = data.cloudflare_zone.main.id
  name    = "assets.${var.legacy_domain}"
  type    = "CNAME"
  content = aws_s3_bucket_website_configuration.assets.website_endpoint
  proxied = true
  ttl     = 1
}

# Cloudflare -> serveur de jeu en HTTPS vérifié (certificat Origin CA installé par deploy/install.sh), et visiteurs
# toujours redirigés vers HTTPS.
resource "cloudflare_zone_setting" "ssl" {
  zone_id    = data.cloudflare_zone.main.id
  setting_id = "ssl"
  value      = "strict"
}

resource "cloudflare_zone_setting" "always_use_https" {
  zone_id    = data.cloudflare_zone.main.id
  setting_id = "always_use_https"
  value      = "on"
}

resource "cloudflare_zone_setting" "game_ssl" {
  zone_id    = data.cloudflare_zone.game.id
  setting_id = "ssl"
  value      = "strict"
}

resource "cloudflare_zone_setting" "game_always_use_https" {
  zone_id    = data.cloudflare_zone.game.id
  setting_id = "always_use_https"
  value      = "on"
}

# Former domain: every request to its apex is sent to the game domain (301, same path and query), so links shared
# before the rename keep working.
resource "cloudflare_ruleset" "legacy_redirect" {
  zone_id = data.cloudflare_zone.main.id
  name    = "arena - redirect to the game domain"
  kind    = "zone"
  phase   = "http_request_dynamic_redirect"
  rules = [{
    description = "Former domain to the game domain"
    expression  = "(http.host eq \"${var.legacy_domain}\")"
    action      = "redirect"
    action_parameters = {
      from_value = {
        status_code = 301
        target_url = {
          expression = "concat(\"https://${var.domain}\", http.request.uri.path)"
        }
        preserve_query_string = true
      }
    }
    enabled = true
  }]
}

# Exception pour assets.<domaine> : l'adresse « site web » de S3 ne répond qu'en HTTP (le trajet visiteur -> Cloudflare
# reste en HTTPS).
resource "cloudflare_ruleset" "config" {
  zone_id = data.cloudflare_zone.main.id
  name    = "arena - configuration"
  kind    = "zone"
  phase   = "http_config_settings"
  rules = [{
    description = "Assets S3 (site web en HTTP seulement)"
    expression  = "(http.host eq \"assets.${var.legacy_domain}\")"
    action      = "set_config"
    action_parameters = {
      ssl = "flexible"
    }
    enabled = true
  }]
}

# Les assets ont des noms à empreinte (jamais modifiés) : tout est mis en cache, y compris les types que Cloudflare
# ne met pas en cache d'office (.glb, .fbx, .m4a, .json), pour la durée annoncée par S3 (un an).
resource "cloudflare_ruleset" "cache" {
  zone_id = data.cloudflare_zone.main.id
  name    = "arena - cache"
  kind    = "zone"
  phase   = "http_request_cache_settings"
  rules = [{
    description = "Assets a empreinte"
    expression  = "(http.host eq \"assets.${var.legacy_domain}\")"
    action      = "set_cache_settings"
    action_parameters = {
      cache = true
      edge_ttl = {
        mode = "respect_origin"
      }
      browser_ttl = {
        mode = "respect_origin"
      }
    }
    enabled = true
  }]
}

# CORS des assets posé par Cloudflare sur toutes les réponses : le cache ne distingue pas les requêtes selon leur en-tête
# Origin, une réponse de S3 sans CORS mise en cache casserait le client.
resource "cloudflare_ruleset" "response_headers" {
  zone_id = data.cloudflare_zone.main.id
  name    = "arena - en-tetes de reponse"
  kind    = "zone"
  phase   = "http_response_headers_transform"
  rules = [{
    description = "CORS des assets pour le jeu"
    expression  = "(http.host eq \"assets.${var.legacy_domain}\")"
    action      = "rewrite"
    action_parameters = {
      headers = {
        "Access-Control-Allow-Origin" = {
          operation = "set"
          value     = "https://${var.domain}"
        }
      }
    }
    enabled = true
  }]
}
