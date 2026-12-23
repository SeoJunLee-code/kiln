cd $W/lf; O=$S/ticks.txt; : > $O
for p in box2d box3d; do for sc in pour stacked; do node lab/floor-sink/big.ts --old $W/four --new $W/lf --physics $p --bodies 1000 --scene $sc --seeds 6 | grep ' all ' | sed 's/^/nolift /' >> $O; done; done
node lab/lift-hero/cost.ts --old $W/four --new $W/lf --physics box2d --bodies 1000 --lifts 40 --seeds 6 | grep ' all ' | sed 's/^/pour on lifts /' >> $O
node lab/lift-hero/cost.ts --old $W/four --new $W/lf --physics box3d --bodies 1000 --lifts 36 --seeds 6 | grep ' all ' | sed 's/^/pour on lifts /' >> $O
for i in 1 2 3; do for p in box2d box3d; do for sc in heroes lifts40 lifts300 none; do node $S/rv/lab/review-536b/time.ts --on $p --scene $sc $W/four $W/lf >> $O; done; done; done; echo done >> $O
