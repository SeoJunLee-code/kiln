#!/bin/bash
# usage: mt.sh outfile cols dir t1 t2 ...
out=$1; cols=$2; dir=$3; shift 3
files=()
for t in "$@"; do files+=("$dir/shot-$(printf %06d $t).png"); done
montage "${files[@]}" -tile ${cols}x -geometry 480x270+2+2 "$out"
