#!/bin/bash
# Installe une version du serveur de jeu sur l'EC2 (Amazon Linux 2023), lancé en root par la CI via Session Manager :
#   install.sh <dossier de la version extraite>
# Idempotent : installe Node 22 et nginx au premier passage, met le certificat Origin CA à jour depuis SSM
# (/arena/origin/certificate et /arena/origin/private-key, créés à la main) et le certificat client attendu de
# Cloudflare (origin-pull.pem, joint à la version par la CI), installe les dépendances, bascule
# /opt/arena/current sur la nouvelle version et redémarre le service. Si le serveur ne répond pas, revient à la
# version précédente et échoue.
set -euo pipefail

# Verrou partagé avec la maintenance de nuit (arena-maintenance) : pas de redémarrage pendant un déploiement.
exec 9>/run/arena-deploy.lock
flock 9

RELEASE_DIR=$(realpath "$1")
BASE=/opt/arena
REGION=$(TOKEN=$(curl -sS -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60") \
  && curl -sS -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/placement/region)

echo "== Paquets système"
# AL2023 reste sinon figé sur les dépôts de son image : « latest » pour recevoir les correctifs (installation et mises
# à jour automatiques ci-dessous).
echo latest > /etc/dnf/vars/releasever
dnf install -y -q nodejs22 nodejs22-npm nginx dnf-automatic dnf-plugins-core jq amazon-cloudwatch-agent logrotate
# « node » (scripts d'installation des dépendances) = Node 22.
alternatives --set node /usr/bin/node-22 >/dev/null 2>&1 || true
[ "$(node -v)" = "$(node-22 -v)" ] || { echo "« node » n'est pas Node 22"; exit 1; }
id arena >/dev/null 2>&1 || useradd --system --home-dir "$BASE" --shell /sbin/nologin arena

echo "== Alertes par e-mail en cas d'échec (sujet SNS arena-alerts)"
install -m 755 "$RELEASE_DIR/deploy/alerts/arena-alert.sh" /usr/local/sbin/arena-alert
install -m 644 "$RELEASE_DIR/deploy/alerts/arena-alert@.service" /etc/systemd/system/
install -d /etc/systemd/system/dnf-automatic.service.d
install -m 644 "$RELEASE_DIR/deploy/alerts/on-failure.conf" /etc/systemd/system/dnf-automatic.service.d/arena-alert.conf

echo "== Observabilité (événements de jeu vers CloudWatch Logs, groupe /arena/events)"
install -m 644 "$RELEASE_DIR/deploy/observability/logrotate.conf" /etc/logrotate.d/arena
systemctl enable --now logrotate.timer
install -m 644 "$RELEASE_DIR/deploy/observability/cloudwatch-agent.json" /opt/aws/amazon-cloudwatch-agent/etc/arena.json
/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s \
  -c file:/opt/aws/amazon-cloudwatch-agent/etc/arena.json >/dev/null

echo "== Mises à jour de sécurité automatiques (3 h 30, redémarrage si nécessaire à 4 h, heure de Paris)"
install -m 644 "$RELEASE_DIR/deploy/maintenance/automatic.conf" /etc/dnf/automatic.conf
install -d /etc/systemd/system/dnf-automatic.timer.d
install -m 644 "$RELEASE_DIR/deploy/maintenance/dnf-automatic.timer.conf" /etc/systemd/system/dnf-automatic.timer.d/arena.conf
install -m 755 "$RELEASE_DIR/deploy/maintenance/arena-maintenance.sh" /usr/local/sbin/arena-maintenance
install -m 644 "$RELEASE_DIR/deploy/maintenance/arena-maintenance.service" "$RELEASE_DIR/deploy/maintenance/arena-maintenance.timer" \
  /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now dnf-automatic.timer arena-maintenance.timer

echo "== Certificat Origin CA"
install -d -m 750 -o root -g nginx /etc/nginx/arena
param() { aws ssm get-parameter --region "$REGION" --with-decryption --name "$1" --query Parameter.Value --output text; }
umask 077
param /arena/origin/certificate > /etc/nginx/arena/origin.pem.new
param /arena/origin/private-key > /etc/nginx/arena/origin.key.new
chgrp nginx /etc/nginx/arena/origin.pem.new /etc/nginx/arena/origin.key.new
chmod 640 /etc/nginx/arena/origin.pem.new /etc/nginx/arena/origin.key.new
mv /etc/nginx/arena/origin.pem.new /etc/nginx/arena/origin.pem
mv /etc/nginx/arena/origin.key.new /etc/nginx/arena/origin.key
umask 022

echo "== Webhook Discord des salons (facultatif : /arena/discord/rooms-webhook)"
install -d -m 700 /etc/arena
REASON=$(mktemp)
if WEBHOOK=$(param /arena/discord/rooms-webhook 2>"$REASON"); then
  (umask 077; printf 'DISCORD_ROOMS_WEBHOOK=%s\n' "$WEBHOOK" > /etc/arena/secrets.env)
else
  echo "Pas d'annonces sur Discord : $(grep -oE '\([A-Za-z]+\)' "$REASON" | head -n 1 || echo "paramètre illisible")"
  rm -f /etc/arena/secrets.env
fi
rm -f "$REASON"
unset WEBHOOK

echo "== Certificat client de Cloudflare (Authenticated Origin Pulls)"
openssl x509 -noout -in "$RELEASE_DIR/origin-pull.pem" || { echo "origin-pull.pem absent ou invalide"; exit 1; }
install -m 644 "$RELEASE_DIR/origin-pull.pem" /etc/nginx/arena/origin-pull.pem

echo "== nginx"
# Une configuration refusée par nginx -t est retirée (l'ancienne est remise) : un redémarrage ultérieur de nginx ne
# doit pas tomber sur un fichier invalide.
install_nginx() {
  local conf=/etc/nginx/conf.d/arena.conf
  [ -f "$conf" ] && cp -p "$conf" "$conf.prev"
  install -m 644 "$1/deploy/nginx.conf" "$conf"
  if ! nginx -t; then
    if [ -f "$conf.prev" ]; then mv -f "$conf.prev" "$conf"; else rm -f "$conf"; fi
    return 1
  fi
  rm -f "$conf.prev"
  systemctl enable --now nginx
  systemctl reload nginx
}
install_nginx "$RELEASE_DIR"

echo "== Dépendances du serveur"
cd "$RELEASE_DIR"
npm-22 ci --omit=dev --workspace @arena/server --no-audit --no-fund --loglevel=error
chown -R root:root "$RELEASE_DIR"

echo "== Bascule et redémarrage"
PREVIOUS=$(readlink "$BASE/current" || true)
if [ "$PREVIOUS" = "$RELEASE_DIR" ]; then echo "Cette version est déjà en service"; exit 1; fi
activate() {
  install -m 644 "$1/deploy/arena.service" /etc/systemd/system/arena.service
  systemctl daemon-reload
  ln -sfn "$1" "$BASE/current.new" && mv -T "$BASE/current.new" "$BASE/current"
  systemctl enable arena
  # Une version qui plante épuise la limite de démarrages (arena.service) : remise à zéro, sinon systemd refuserait
  # de relancer la version précédente.
  systemctl reset-failed arena 2>/dev/null || true
  systemctl restart arena
}
activate "$RELEASE_DIR"

healthy() {
  for _ in $(seq 1 30); do
    curl -fsS -o /dev/null http://127.0.0.1:2567/ && return 0
    sleep 1
  done
  return 1
}
if ! healthy; then
  echo "Le serveur ne répond pas :"
  journalctl -u arena -n 50 --no-pager || true
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    echo "Retour à la version précédente : $PREVIOUS"
    install_nginx "$PREVIOUS"
    activate "$PREVIOUS"
    rm -rf "$RELEASE_DIR"
    healthy && echo "Version précédente rétablie." || echo "La version précédente ne répond pas non plus."
  fi
  exit 1
fi

echo "== Nettoyage (trois dernières versions gardées, dont celle en service)"
ls -1dt "$BASE"/releases/*/ | tail -n +4 | while read -r old; do
  [ "$(realpath "$old")" = "$RELEASE_DIR" ] || rm -rf "$old"
done
echo "Version en ligne : $RELEASE_DIR"
