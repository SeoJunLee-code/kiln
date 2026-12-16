#!/bin/bash
# usage: mont.sh DIR OUT shot-times...
d="$1"; o="$2"; shift 2
files=()
for t in "$@"; do files+=("$d/shot-$(printf %06d "$t").png"); done
montage -label %f "${files[@]}" -tile 3x -geometry 480x270+4+4 "$o"
