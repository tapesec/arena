#!/usr/bin/env bash
# Extrait les packs de décors Hearthfold (Bluefrost Lowpoly) de l'éditeur de carte (onglet « Carte » de
# animation-lab.html) vers assets-source/hearthfold-decor/<pack>/ (fichiers bruts, non versionnés), avant
# scripts/prepare-map-lab.mjs. Versions GLB statiques seulement : ni FBX, ni Blender, ni versions animées.
# Usage : scripts/import-decor-assets.sh [dossier des archives, par défaut ~/Downloads/characters-and-bg-assets]
set -euo pipefail

SRC="${1:-$HOME/Downloads/characters-and-bg-assets}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/assets-source/hearthfold-decor"

# Nom court du pack (dossier produit, préfixe des décors dans le catalogue) et archive.
PACKS=(
  "village:Hearthfold_Village_Pack_v1.0.zip"
  "market:Hearthfold_Market_Pack_v1.0.zip"
  "building:Hearthfold_Modular_Building_Pack_v1.0.zip"
  "castle:Hearthfold_Castle_Fortress_Pack_v1.0.zip"
  "temple:Hearthfold_Temple_Shrine_Graveyard_Pack_v1.0.zip"
  "harbor:Hearthfold_Harbor_Coast_Pack_v1.0.zip"
  "nature:Hearthfold_Nature_Environment_Pack_v1.0.zip"
  "dungeon:Hearthfold_Dungeon_Pack_v1.0.zip"
)

for entry in "${PACKS[@]}"; do
  [[ -f "$SRC/${entry#*:}" ]] || { echo "Archive introuvable : $SRC/${entry#*:}" >&2; exit 1; }
done

rm -rf "$OUT"
for entry in "${PACKS[@]}"; do
  pack="${entry%%:*}"
  zip="$SRC/${entry#*:}"
  mkdir -p "$OUT/$pack"
  # Les GLB statiques sont rangés dans <Pack>/GLB/<Catégorie>/ ; on garde la catégorie (menu de l'éditeur).
  unzip -o -q "$zip" '*/GLB/*.glb' '*/LICENSE.txt' '*/README.txt' -x '*/Animated/*' -d "$OUT/$pack.tmp"
  mv "$OUT/$pack.tmp"/*/GLB/* "$OUT/$pack/"
  mv "$OUT/$pack.tmp"/*/LICENSE.txt "$OUT/$pack.tmp"/*/README.txt "$OUT/$pack/"
  rm -rf "$OUT/$pack.tmp"
  echo "$pack : $(find "$OUT/$pack" -name '*.glb' | wc -l | tr -d ' ') décors"
done
