#!/bin/bash
# run.sh PART N SEED ROOT...: a part on both engines and every root, at once; L is compared pair by pair with the first root
cd "$(dirname "$0")"; P=$1 N=$2 S=$3; shift 3; T=$(mktemp -d); for on in box2d box3d; do for r in "$@"; do n=$(basename $r); (timeout 900 node floor.ts --root $r --on $on --part $P --n $N --seed $S --json $T/$on-$n.json 2>&1 | grep -v '^ ' | cut -c1-260 | sed "s/^/$n /" > $T/$on-$n.txt) & done; wait; cat $T/$on-*.txt | sort -s -k2,4; done
if [ $P = L ]; then for on in box2d box3d; do for r in "${@:2}"; do echo "== $on $(basename $1) -> $(basename $r)"; node pair.ts $T/$on-$(basename $1).json $T/$on-$(basename $r).json; done; done; fi
