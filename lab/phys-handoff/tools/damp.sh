. /opt/tools/env.sh; B=$1; W=/opt/w/dz; [ -d $W ] || { git -C /home/user/kiln worktree add -q --detach $W claude/springs; ln -s /home/user/kiln/backends/rapier/node_modules $W/backends/rapier/node_modules; cp -r /opt/w/s/backends/box2d/kb/.deps $W/backends/box2d/kb/; }
cd $W; D2=backends/box2d/kb/.deps/box2d
(cd $D2; git checkout -q -- .; git clean -qfd; git apply /tmp/s2.patch; python3 /opt/tools/cap2damp.py src/distance_joint.c 2 $B; git add -N .; git diff) > /tmp/d2; cp /tmp/d2 backends/box2d/kb/box2d.patch
(cd /opt/k3deps/box3d; git checkout -q -- .; git clean -qfd; git apply /tmp/t10.patch; python3 /opt/tools/cap2damp.py src/distance_joint.c 3 $B; git add -N .; git diff) > /tmp/d3; cp /tmp/d3 backends/box3d/k3/box3d.patch
(CLANG=clang-18 WASMLD=wasm-ld-18 bash backends/box2d/kb/build.sh 2>&1 | grep -E "rror")& (bash backends/box3d/k3/build.sh 2>&1 | grep -E "rror")& wait
