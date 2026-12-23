. /opt/tools/env.sh; cd /opt/w/b; D2=backends/box2d/kb/.deps/box2d
(cd $D2; git checkout -q -- .; git clean -qfd; git apply /tmp/p2d; python3 /opt/tools/spring_symp.py src/distance_joint.c 2; git add -N .; git diff) > /tmp/x2 && cp /tmp/x2 backends/box2d/kb/box2d.patch
(cd /opt/k3deps/box3d; git checkout -q -- .; git clean -qfd; git apply /tmp/n2.patch; python3 /tmp/h/lab/c1-handoff/spring_fix.py $PWD 3 /home/user/kiln/backends/box3d/index.ts >/dev/null; python3 /opt/tools/spring_symp.py src/distance_joint.c 3; git add -N .; git diff) > /tmp/x3 && cp /tmp/x3 backends/box3d/k3/box3d.patch
(CLANG=clang-18 WASMLD=wasm-ld-18 bash backends/box2d/kb/build.sh 2>&1 | tail -2)& (bash backends/box3d/k3/build.sh 2>&1 | grep -E "wrote|rror")& wait
