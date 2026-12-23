# variant.sh NAME Z T OWN : builds both into $S/var/NAME
S=/tmp/claude-0/s/494811442801/scratchpad; . $S/env.sh; cd $S/wt-fix; D="-DKN_CAP=$2"; mkdir -p $S/var/$1
KB_CFLAGS="$D" KB_OUT=$S/var/$1/2 CLANG=clang-18 WASMLD=wasm-ld-18 bash backends/box2d/kb/build.sh | tail -1
K3_B3FLAGS="-DB3_NO_TIMER $D" K3_OUT=$S/var/$1/3 bash backends/box3d/k3/build.sh 2>/dev/null | grep "kbox3d.wasm"
