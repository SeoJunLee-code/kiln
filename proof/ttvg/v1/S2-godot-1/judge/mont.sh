#!/bin/bash
# usage: mont.sh DIR  -> DIR/m-N.png, 6 shots each
d="$1"
files=($(ls "$d"/shot-*.png | sort))
n=0
for ((i=0; i<${#files[@]}; i+=6)); do
  montage -label '%t' "${files[@]:i:6}" -tile 2x3 -geometry 640x360+4+4 -pointsize 18 "$d/m-$n.png"
  echo "$d/m-$n.png"
  n=$((n+1))
done
