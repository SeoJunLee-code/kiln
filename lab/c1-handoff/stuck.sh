# stuck.sh ROOT PHYS PARTS SEEDS
S=/tmp/claude-0/s/137160407198/scratchpad; for s in $4; do for p in $3; do echo $1 $p $s $2; done; done | xargs -P4 -L1 bash -c 'node '$S'/bh/bench/physbench/movergate.ts --root '$S'/$0 --physics $3 --only $1 --seed $2 --list > '$S'/g5/$0-$3-$1-$2.txt 2>&1'
for p in $3; do cat $(for s in $4; do echo $S/g5/$1-$2-$p-$s.txt; done) | awk -v n="$1 $2 $p" '{for(i=1;i<=NF;i++){split($i,a,"=");if(a[2]!=""&&$1==P)t[a[1]]+=a[2]}}BEGIN{P=n;sub(/.* /,"",P)}END{printf n;for(k in t)if(k!="deepest"&&k!="gap"&&k!="crates")printf " %s=%s",k,t[k];print ""}'; done
