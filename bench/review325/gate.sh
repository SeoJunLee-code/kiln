cd ${REV:-/tmp/rev5}/new; for s in 41 87 ; do echo "seed $s"; timeout 280 node bench/physbench/movergate.ts --root ${REV:-/tmp/rev5}/$1 --physics $2 --runs 60 --only row --seed $s; done
