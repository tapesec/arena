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

# Move to the new game name (Twilight Rift, decided 2026-12-10), in three steps so the site never goes down:
# 1. this domain serves the game too, alongside var.domain;
# 2. the origin certificate moves to this domain (done 2026-12-11): SSL "strict" here, "full" on var.domain;
# 3. var.domain is removed or redirected (to decide).
# Assets stay on assets.<var.domain> (the bucket name must match its host; moving it means a new bucket).
variable "game_domain" {
  description = "New game domain (Cloudflare zone)."
  type        = string
  default     = "twilightrift.io"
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
