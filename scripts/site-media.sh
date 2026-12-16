#!/usr/bin/env bash
# Gera as prévias, posters e imagens da home a partir de narracao/ (fora do git).
# Uso: bash scripts/site-media.sh   (precisa de ffmpeg no PATH)
# Trechos escolhidos para não mostrar a tela de configuração do WhatsApp (IDs da conta) nem o Faturamento.
# Desde 16/12/2026 usa os vídeos do design novo (tema claro verde-floresta), gravados em 15/12.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="narracao/videos/Design novo 1512"
OUT=public/site
mkdir -p "$OUT/video" "$OUT/img"

preview() { # nome arquivo inicio duracao
  local name=$1 file=$2 ss=$3 t=$4
  local vf="scale=1280:-2,fps=24"
  ffmpeg -v error -y -ss "$ss" -t "$t" -i "$SRC/$file.mp4" -an -vf "$vf" \
    -c:v libx264 -preset slow -crf 30 -profile:v high -pix_fmt yuv420p -movflags +faststart "$OUT/video/$name.mp4"
  ffmpeg -v error -y -ss "$ss" -t "$t" -i "$SRC/$file.mp4" -an -vf "$vf" \
    -c:v libvpx-vp9 -crf 40 -b:v 0 -row-mt 1 -deadline good "$OUT/video/$name.webm"
  ffmpeg -v error -y -ss "$ss" -i "$SRC/$file.mp4" -frames:v 1 -vf "scale=1280:-2" -c:v libwebp -quality 78 "$OUT/img/$name-poster.webp"
}

preview hero       video-0  0.5 13
preview chat       video-1  19  15
preview confirmacao video-2 10  14
preview recepcao   video-3  36  15
preview crm        video-4  0   14
preview disparos   video-5  0   14
preview relatorios video-6  0   14

still() { # nome arquivo segundo filtro
  ffmpeg -v error -y -ss "$3" -i "$SRC/$2.mp4" -frames:v 1 -vf "$4" -c:v libwebp -quality 80 "$OUT/img/$1.webp"
}
still dia-confirma video-2 20 "scale=1280:-2"
still dia-cheguei  video-3 25 "crop=498:1080:708:0,scale=420:-2"
still dia-tv       video-3 47 "scale=1280:-2"
still acessos      video-7 25 "crop=1440:810:0:0"

# Apresentação completa (vídeo 0, narrado) em 720p + poster (cena do Chat).
ffmpeg -v error -y -i "$SRC/video-0.mp4" -vf "scale=1280:-2" -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p \
  -c:a aac -b:a 96k -movflags +faststart "$OUT/video/apresentacao.mp4"
ffmpeg -v error -y -ss 10 -i "$SRC/video-0.mp4" -frames:v 1 -vf "scale=1280:-2" -c:v libwebp -quality 78 "$OUT/img/apresentacao-poster.webp"

ffmpeg -v error -y -ss 3 -i "$SRC/video-0.mp4" -frames:v 1 -vf "scale=1200:-2,crop=1200:630:0:(ih-630)/2" -q:v 4 "$OUT/img/og.jpg"

ls -la "$OUT/video" "$OUT/img"
