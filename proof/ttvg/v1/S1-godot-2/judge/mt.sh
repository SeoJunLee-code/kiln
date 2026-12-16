#!/bin/bash
# usage: mt.sh DIR OUT COLS t1 t2 ...
d=$1; o=$2; c=$3; shift 3
files=()
for t in "$@"; do files+=("$d/shot-$(printf %06d $t).png"); done
montage -label '%f' "${files[@]}" -tile ${c}x -geometry 480x270+4+4 "$o"
