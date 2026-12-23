cd $W/fix; O=$S/ticks2.txt; : > $O
for r in 1 2; do for a in "box2d pour" "box3d stacked" "box2d stacked" "box3d pour"; do set -- $a; node lab/floor-sink/big.ts --old $W/pr --new $W/fix --physics $1 --bodies 1000 --scene $2 --seeds 6 | grep ' all ' >> $O; done; done
for a in "box2d pour" "box3d stacked"; do set -- $a; node lab/floor-sink/big.ts --old $W/m0 --new $W/fix --physics $1 --bodies 1000 --scene $2 --seeds 6 | grep ' all ' | sed 's/^/m0->fix /' >> $O; done; echo done >> $O
