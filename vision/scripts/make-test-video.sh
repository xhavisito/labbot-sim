#!/usr/bin/env bash
# Video sintético para probar el seguimiento: vista cenital de la cancha (640×480, 66.7 px/m),
# 4 robots cuadrados con textura. El rojo 1 sale de su Zona de Inicio en AUTO (cruza la línea);
# el azul 1 sale a medias; los otros dos se quedan quietos. Uso: make-test-video.sh salida.webm
set -euo pipefail
OUT="${1:-test.webm}"
# centro en px: cx(x)=20+(x+4.5)*66.667 ; cy(z)=6.5+(z+3.5)*66.667 ; sprite de 43 px → esquina = centro − 21.5
cx() { awk -v x="$1" 'BEGIN{printf "%.1f", 20+(x+4.5)*66.667-21.5}'; }
cy() { awk -v z="$1" 'BEGIN{printf "%.1f", 6.5+(z+3.5)*66.667-21.5}'; }
spr() { echo "color=c=$1:s=43x43,drawbox=x=6:y=6:w=14:h=31:color=$2:t=fill,drawbox=x=24:y=10:w=12:h=12:color=white:t=fill,format=rgba"; }
ffmpeg -v error -y \
  -f lavfi -i "color=c=0x24344c:s=640x480:r=20:d=16,noise=alls=22:allf=u:all_seed=7,drawbox=x=20:y=6.5:w=600:h=467:color=white@0.6:t=2" \
  -f lavfi -i "$(spr 0xd83a3a yellow)" -f lavfi -i "$(spr 0xd83a3a cyan)" \
  -f lavfi -i "$(spr 0x3a6ad8 yellow)" -f lavfi -i "$(spr 0x3a6ad8 lime)" \
  -filter_complex "[0][1]overlay=x='$(cx 3.4)-($(cx 3.4)-$(cx 1.2))*min(t/10,1)':y=$(cy 0.5):shortest=1[a];
   [a][2]overlay=x=$(cx 3.4):y=$(cy -0.5)[b];
   [b][3]overlay=x='$(cx -3.4)+($(cx -2.7)-$(cx -3.4))*min(t/6,1)':y=$(cy -0.5)[c];
   [c][4]overlay=x=$(cx -3.4):y=$(cy 0.5)" \
  -c:v libvpx -b:v 3M -pix_fmt yuv420p -t 16 "$OUT"
