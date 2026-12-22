# hero.sh ROOT : every hero ruler, 3D and 2D
S=/tmp/claude-0/s/137160407198/scratchpad; R=$S/$1; cd $S/rv4
(node lab/review-409/row.ts --root $R) & (node $S/rv3/lab/repro409.ts --root $R --runs 300 | tail -1) & (node lab/review-450/slow.ts --root $R --runs 50 --speeds 0.5,1,4 | sort)& (node lab/review-450/slow.ts --root $R --hz 120 --runs 50 --speeds 0.5,1,4,6 | sort)& wait
(node $S/hb2.mjs $R 1000 | tail -1 | cut -c1-110) & (node $S/pop.mjs $R box2d 300 | cut -c1-90) & (node $S/pop3.mjs $R box3d 150 | cut -c1-90)& (node $S/bh/bench/physbench/pushgate.ts --root $R --backends box2d,box3d | grep off) & wait
bash $S/stuck.sh $1 box2d "row rooms push skim" "0 1 2"
