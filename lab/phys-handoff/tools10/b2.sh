# b2.sh BRANCH TREE : the same for Box2D
. /tmp/claude-0/s/030897038898/scratchpad/env.sh; H=$W/$2/backends/box2d/kb; git -C $S/c2 diff up $1 > $H/box2d.patch; mkdir -p $H/.deps; [ -d $H/.deps/box2d ] || cp -r $S/b2src $H/.deps/box2d
bash $H/build.sh > $S/log/b2-$2.log 2>&1 || tail -20 $S/log/b2-$2.log; ls -l $W/$2/backends/box2d/*.wasm | awk '{print $5,$9}'
