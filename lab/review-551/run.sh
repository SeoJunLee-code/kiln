#!/bin/bash
# run.sh ROOT OLD PARTS N: every backend at once, short output
cd "$(dirname "$0")"; for on in "box2d" "box3d" "rapier" "rapier --deep"; do (for p in $3; do timeout 900 node rot.ts --root $1 --old $2 --on $on --part $p --n $4 2>&1 | grep -v '^ ' | cut -c1-230 | head -9; done) & done; wait
