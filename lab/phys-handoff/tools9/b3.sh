# b3.sh BRANCH TREE [timers] : build Box3D tree branch, into the worktree's backends/box3d
K=$S/k3deps${KD:-}; H=$W/$2/backends/box3d/k3; cp $H/box3d.patch $S/keep-$2.patch; git -C $S/c3 diff up $1 > $H/box3d.patch
(cd $W/$2; K3_DEPS=$K bash $H/build.sh > $S/b3-$1.log 2>&1 || tail -20 $S/b3-$1.log); ls -l $W/$2/backends/box3d/*.wasm | awk '{print $5,$9}'
