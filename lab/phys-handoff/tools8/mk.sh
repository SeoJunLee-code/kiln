# mk.sh DIR : write both patches from the C trees' working state (against `up`) into checkout DIR, build
D=$W/$1; [ -d $D/backends/box2d/kb/.deps ] || cp -r $W/lf/backends/box2d/kb/.deps $D/backends/box2d/kb/.deps
git -C $W/c2 diff up > $D/backends/box2d/kb/box2d.patch; git -C $W/c3 diff up > $D/backends/box3d/k3/box3d.patch
(cd $D; bash backends/box2d/kb/build.sh > $S/mk2.log 2>&1; echo b2 $?) & (cd $D; K3_DEPS=$W/k3deps bash backends/box3d/k3/build.sh > $S/mk3.log 2>&1; echo b3 $?) & wait
