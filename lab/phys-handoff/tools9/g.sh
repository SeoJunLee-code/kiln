# g.sh ROOT PHYSICS PART
if [ $2 = box2d ]; then node $W/lifts/bench/physbench/movergate.ts --root $W/$1 --only $3 > $S/g/$1-$2-$3.txt 2>&1
else node $W/lifts/bench/physbench/movergate3.ts --root $W/$1 --physics $2 --only $3 --out $S/g/$1-$2-$3.json > $S/g/$1-$2-$3.txt 2>&1; fi
