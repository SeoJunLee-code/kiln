#!/bin/bash
# mk.sh NAME: a copy of lifts-last (src, backends) whose Box3D is built from kd-NAME/box3d as it stands (or, with none, made ready to edit)
S=/tmp/claude-0/s/203706422484/scratchpad; cd $S; . ./env.sh; n=$1
if [ ! -d kd-$n ]; then mkdir kd-$n; cp -r kdev/box3d kd-$n/box3d; ln -s $S/k3deps/emsdk kd-$n/emsdk; mkdir -p v-$n; cp -r lifts-last/src lifts-last/backends lifts-last/package.json v-$n/; exit; fi
(cd kd-$n/box3d; git diff > $S/v-$n/backends/box3d/k3/box3d.patch)
JOBS=2 K3_DEPS=$S/kd-$n bash v-$n/backends/box3d/k3/build.sh > $n.log 2>&1; tail -1 $n.log
