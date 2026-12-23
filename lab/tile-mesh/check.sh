#!/usr/bin/env bash
# Builds and runs check.c with what backends/box3d/k3/build.sh fetched (K3_DEPS, else k3/.deps).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; D="${K3_DEPS:-$HERE/../../backends/box3d/k3/.deps}"; OUT="$(mktemp -d)"
source "$D/emsdk/emsdk_env.sh" > /dev/null 2>&1
emcc -O2 -std=c17 -msimd128 -msse2 -ffp-contract=off -I"$D/box3d/include" -I"$D/box3d/src" "$HERE/${1:-check}.c" "$D/box3d-wasm-compat/src/libbox3d.a" -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=4194304 -o "$OUT/check.js"
node "$OUT/check.js"
