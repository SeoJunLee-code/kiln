# lines: seed physics root part
S=/tmp/claude-0/s/137160407198/scratchpad
xargs -P4 -L1 bash -c 'node '$S'/w/bench/physbench/movergate3.ts --root '$S'/$2 --physics $1 --seed $0 --only $3 --runs ${RUNS:-60} --out '$S'/g3/$2-$1-$0-$3.json > /dev/null 2>&1 || echo FAIL $0 $1 $2 $3'
