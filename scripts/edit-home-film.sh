#!/bin/bash
# Edits the loop of the home page from the takes of scripts/film-fight.mts (class=lame and class=gardien, one after the
# other, to accueil-combat/lame.mp4 and gardien.mp4): four shots, 0.4 s fades, and the end fades into the start (no jump
# when it loops). Shots: take, start in seconds, length; to pick again for new takes. Needs ffmpeg. Then:
# node scripts/pack-interface.mjs, and npm run deploy-assets.
cd "$(dirname "$0")/.."
OUT=~/devProject/tripo-out/interface-3v3
D=~/devProject/tripo-out/accueil-combat; X=0.4
P="gardien:25.6:4.8 lame:2.6:5 gardien:7.4:5 lame:27:5"
P="$P gardien:25.6:$X"
in=(); f=""; n=0; t=0
for p in $P; do IFS=: read c s d <<<"$p"; in+=(-ss $s -t $d -i $D/$c.mp4); f+="[$n:v]fps=30,settb=1/30,setpts=PTS-STARTPTS,trim=duration=$d,format=yuv420p[v$n];"
 if [ $n = 0 ]; then l=v0; t=$d; else t=$(echo "$t-$X"|bc); f+="[$l][v$n]xfade=transition=fade:duration=$X:offset=$t[x$n];"; l=x$n; t=$(echo "$t+$d"|bc); fi; n=$((n+1)); done
f+="[$l]trim=start=$X,setpts=PTS-STARTPTS[o]"
f+=";[o]scale=1280:-2:flags=lanczos[p]"
ffmpeg -v error -y "${in[@]}" -filter_complex "$f" -map "[p]" -an -c:v libx264 -preset medium -crf 28 -maxrate 2200k -bufsize 4M -pix_fmt yuv420p -movflags +faststart $OUT/accueil-combat.mp4
# The poster is the first image: the film takes its place without a jump.
ffmpeg -v error -y -i $OUT/accueil-combat.mp4 -frames:v 1 $OUT/affiche.png
OUT=$OUT node -e 'const o=process.env.OUT;require("sharp")(o+"/affiche.png").webp({quality:76}).toFile(o+"/accueil-affiche.webp").then(()=>require("fs").unlinkSync(o+"/affiche.png"))'
