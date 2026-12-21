#!/bin/bash
# all.sh script args...   ; every version, results joined
export PATH=/opt/node24/bin:$PATH; s=$1; shift; o=out/$(basename $s .mjs)$TAG; mkdir -p out
for c in main:box2d r5:box2d new:box2d new:rapier; do echo $c; done | xargs -P 4 -I{} bash -c 'c={}; timeout 285 node '$s' --v ${c%%:*} --p ${c##*:} '"$*"' > '$o'.${c/:/-} 2>&1 || echo "EXIT $?" >> '$o'.${c/:/-}'
