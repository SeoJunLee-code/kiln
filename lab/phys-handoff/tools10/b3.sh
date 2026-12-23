# b3.sh BRANCH TREE : writes BRANCH of c3 as TREE's box3d.patch and builds its four files (about a minute)
. /tmp/claude-0/s/030897038898/scratchpad/env.sh; H=$W/$2/backends/box3d/k3; git -C $S/c3 diff up $1 > $H/box3d.patch
(cd $W/$2; K3_DEPS=$S/k3deps bash $H/build.sh) > $S/log/b3-$2.log 2>&1 || { grep "error" $S/log/b3-$2.log | head -5; echo "BUILD FAILED"; exit 1; }; ls -l $W/$2/backends/box3d/*.wasm | awk '{print $5,$9}'
