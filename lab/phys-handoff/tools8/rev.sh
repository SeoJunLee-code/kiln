R=$S/rv/lab; P=$W/pr; K=$W/sink
{ for on in box2d box3d; do echo "node $R/review-536b/hero.ts --root $P --on $on --n 120 > $S/rv-hero-$on.txt"
 for p in D G T; do for d in pr sink; do echo "node $R/review-sink/floor.ts --root $W/$d --on $on --part $p > $S/rv-floor-$on-$p-$d.txt"; done; done
 V=$([ $on = box2d ] && echo KILN_BOX2D_BUILD || echo KILN_BOX3D_BUILD)
 for t in 1 2 4; do echo "KILN_PHYS_THREADS=$t node $R/review-536b/same.ts --root $P --on $on --n 40 > $S/rv-same-$on-$t.txt"; done
 echo "$V=compat node $R/review-536b/same.ts --root $P --on $on --n 40 > $S/rv-same-$on-c.txt"; done; } | xargs -P 2 -d '\n' -I{} bash -c '{} 2>&1' > $S/rev.log 2>&1
echo done >> $S/rev.log
