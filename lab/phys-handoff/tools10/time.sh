. /tmp/claude-0/s/030897038898/scratchpad/env.sh; T=$W/one/lab/tile-mesh; cd $S; O=$S/t/$1; mkdir -p $O; N=${2:-5}
for sc in "holes --bodies 400" "holes --bodies 1500 --heroes 100" "holes3 --bodies 400" "mesh --bodies 1500 --heroes 100" "fall --bodies 1500 --heroes 100 --wide 40" "fall --bodies 1500 --heroes 100 --wide 60"; do python3 $T/pair.py $N "$sc" $W/old $W/main $W/one; done > $O/pair.txt 2>&1
for sc in "holes --bodies 400" "mesh --bodies 1500 --heroes 100"; do python3 $T/cold.py $N "$sc" $W/old $W/main $W/one; done > $O/cold.txt 2>&1
python3 -I tools/maps.py $N old main one > $O/maps.txt 2>&1
for o in main old; do for p in box2d box3d; do for c in pour stacked; do echo "vs $o: $(OLD=$o python3 -I tools/rep.py $p $c $N one)"; done; done; done > $O/big.txt 2>&1
python3 -I tools/reptime.py $N box2d,box3d lifts40,lifts300,heroes main one > $O/time.txt 2>&1
python3 -I tools/repcost.py one > $O/cost.txt 2>&1
echo done > $O/done
