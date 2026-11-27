#!/usr/bin/env bash
# Extrait deux kits de décors de l'éditeur de carte (onglet « Carte » de animation-lab.html) vers assets-source/
# (fichiers bruts, non versionnés), avant scripts/prepare-map-lab.mjs :
#  - KayKit Medieval Hexagon Pack 1.0 FREE (Kay Lousberg, CC0) : bâtiments (5 couleurs) et décorations, en glTF ; les
#    tuiles hexagonales du sol ne sont pas reprises (le sol de la carte est continu) ;
#  - LowPoly Environment Pack : arbres, buissons, rochers, plantes en FBX, convertis en GLB par Blender.
# Usage : scripts/import-decor-kits.sh [dossier des archives, par défaut ~/Downloads]
set -euo pipefail

SRC="${1:-$HOME/Downloads}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/assets-source"
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
KAYKIT="$SRC/KayKit_Medieval_Hexagon_Pack_1.0_FREE.zip"
LOWPOLY="$SRC/LowPoly Environment Pack.rar"

for f in "$KAYKIT" "$LOWPOLY" "$BLENDER"; do
  [[ -e "$f" ]] || { echo "Introuvable : $f" >&2; exit 1; }
done

# KayKit : les glTF de chaque dossier pointent vers hexagons_medieval.png, rangée seulement avec les FBX.
mkdir -p "$OUT"
rm -rf "$OUT/kaykit-hex" "$OUT/kaykit-hex.tmp"
unzip -o -q "$KAYKIT" '*/Assets/gltf/buildings/*' '*/Assets/gltf/decoration/*' '*/License.txt' \
  '*/Assets/fbx(unity)/decoration/props/hexagons_medieval.png' -d "$OUT/kaykit-hex.tmp"
mkdir -p "$OUT/kaykit-hex"
mv "$OUT/kaykit-hex.tmp"/*/Assets/gltf/* "$OUT/kaykit-hex/"
mv "$OUT/kaykit-hex.tmp"/*/License.txt "$OUT/kaykit-hex/"
texture="$(find "$OUT/kaykit-hex.tmp" -name hexagons_medieval.png | head -1)"
[[ -n "$texture" ]] || { echo "Texture hexagons_medieval.png introuvable dans l'archive KayKit" >&2; exit 1; }
find "$OUT/kaykit-hex" -name '*.gltf' -exec dirname {} \; | sort -u | while IFS= read -r dir; do cp "$texture" "$dir/"; done
# Nuages : décor flottant de la carte hexagonale, inutile ici.
find "$OUT/kaykit-hex" -name 'cloud_*' -delete
rm -rf "$OUT/kaykit-hex.tmp"
echo "kaykit-hex : $(find "$OUT/kaykit-hex" -name '*.gltf' | wc -l | tr -d ' ') décors"

# LowPoly Environment Pack : FBX convertis en GLB (un fichier par pièce).
rm -rf "$OUT/lowpoly-env" "$OUT/lowpoly-env.tmp"
mkdir -p "$OUT/lowpoly-env.tmp" "$OUT/lowpoly-env"
# Archive RAR : lue par le tar de macOS (libarchive) ; ailleurs, utiliser unar ou 7z.
tar -xf "$LOWPOLY" -C "$OUT/lowpoly-env.tmp"
# Une erreur du script Python arrête Blender avec un code d'erreur (sinon il rendrait 0).
"$BLENDER" -b --factory-startup --python-exit-code 1 --python "$ROOT/scripts/fbx-to-glb.py" -- "$OUT/lowpoly-env.tmp" "$OUT/lowpoly-env" >/dev/null
rm -rf "$OUT/lowpoly-env.tmp"
count="$(find "$OUT/lowpoly-env" -name '*.glb' | wc -l | tr -d ' ')"
[[ "$count" -gt 0 ]] || { echo "Aucun GLB produit pour LowPoly Environment" >&2; exit 1; }
echo "lowpoly-env : $count décors"
