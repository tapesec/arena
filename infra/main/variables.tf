variable "region" {
  description = "Région AWS du jeu."
  type        = string
  default     = "eu-west-3"
}

# Zone fixe : changer de zone remplace le sous-réseau et le serveur.
variable "availability_zone" {
  description = "Zone de disponibilité du sous-réseau et du serveur de jeu."
  type        = string
  default     = "eu-west-3a"
}

variable "domain" {
  description = "Domaine du jeu (géré par Cloudflare)."
  type        = string
  default     = "winorwipe.com"
}

# Move to the new game name (Twilight Rift, decided 2026-12-10), in two steps so the site never goes down:
# 1. this domain serves the game too, alongside var.domain (SSL "full": nginx still presents the var.domain origin
#    certificate, which "strict" would reject for this name);
# 2. once nginx has an origin certificate for this domain: SSL "strict" here, and var.domain redirects to it.
# Assets stay on assets.<var.domain> (the bucket name must match its host; moving it means a new bucket).
variable "game_domain" {
  description = "New game domain (Cloudflare zone)."
  type        = string
  default     = "twilightrift.io"
}

variable "game_domain_ssl" {
  description = "Cloudflare SSL mode of the new game domain: full until nginx has its origin certificate, then strict."
  type        = string
  default     = "full"
}

# Burstable en mode unlimited : la machine accumule des crédits CPU hors partie et les dépense en partie ; au-delà, le
# surplus est facturé (surveillé par l'alerte de budget). Passer à c7g.medium si la charge reste élevée.
variable "server_instance_type" {
  description = "Type d'instance du serveur de jeu (ARM/Graviton)."
  type        = string
  default     = "t4g.small"
}

variable "server_volume_gb" {
  description = "Taille du disque du serveur de jeu, en Go."
  type        = number
  default     = 20
}
