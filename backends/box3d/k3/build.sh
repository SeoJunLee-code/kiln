#!/usr/bin/env bash
# Builds backends/box3d/kbox3d.mjs + kbox3d.wasm: Box3D (erincatto/box3d at one commit plus box3d.patch, validation off, SIMD128 with
# Box3D's SSE2 path, pthreads) and Kiln's glue (glue.c), with Emscripten at one version. The outputs are committed,
# so running Kiln never needs this; running it again must give the same bytes (`--check`).
#
#   bash backends/box3d/k3/build.sh            build, write ../kbox3d.mjs and ../kbox3d.wasm
#   bash backends/box3d/k3/build.sh --check    build into .deps/check and compare with the committed files
#
# Needs git, cmake, python3 (the Emscripten SDK is fetched into .deps on the first run, about 1 GB).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPS="${K3_DEPS:-$HERE/.deps}"
OUT="$HERE/.."
EMSDK_VER="4.0.10"
B3_SHA="804557eb957ae77454c33f09b34a23bd4ffb0708"   # erincatto/box3d main, the commit of docs/EXP-PHYS3D-2026-12-19.ko.md
JOBS="${JOBS:-$(nproc 2>/dev/null || echo 4)}"
[ "${1:-}" = "--check" ] && OUT="$DEPS/check"
# K3_OUT=DIR: an experiment's build somewhere else (loaded with KILN_BOX3D_DIR=DIR), to compare two builds.
[ -n "${K3_OUT:-}" ] && OUT="$K3_OUT"
mkdir -p "$DEPS" "$OUT"

if [ ! -d "$DEPS/box3d/.git" ]; then git clone --quiet https://github.com/erincatto/box3d "$DEPS/box3d"; fi
if [ "$(git -C "$DEPS/box3d" rev-parse HEAD)" != "$B3_SHA" ]; then git -C "$DEPS/box3d" fetch --quiet origin "$B3_SHA" || true; git -C "$DEPS/box3d" checkout --quiet "$B3_SHA"; fi
git -C "$DEPS/box3d" checkout --quiet -- . && git -C "$DEPS/box3d" clean -qfd
git -C "$DEPS/box3d" apply "$HERE/box3d.patch"
git -C "$DEPS/box3d" apply "$HERE/lab.patch"
if [ ! -x "$DEPS/emsdk/upstream/emscripten/emcc" ]; then
  [ -d "$DEPS/emsdk/.git" ] || git clone --quiet --depth 1 --branch "$EMSDK_VER" https://github.com/emscripten-core/emsdk "$DEPS/emsdk"
  (cd "$DEPS/emsdk" && ./emsdk install "$EMSDK_VER" > "$DEPS/emsdk-install.log" && ./emsdk activate "$EMSDK_VER" > /dev/null)
fi
# shellcheck disable=SC1091
source "$DEPS/emsdk/emsdk_env.sh" > /dev/null 2>&1
EMCC_VER="$(emcc --version | head -1)"

B3_OPTS=(-DCMAKE_BUILD_TYPE=Release -DBOX3D_SAMPLES=OFF -DBOX3D_UNIT_TESTS=OFF -DBOX3D_BENCHMARKS=OFF -DBOX3D_VALIDATE=OFF -DBOX3D_DOCS=OFF)
# box3d.patch: the scheduler's workers look for work a while before they sleep (B3_SCHEDULER_SPIN rounds), and a
# step reads no clock (B3_NO_TIMER; KILN_BOX3D_PROFILE then shows zeros: build with K3_B3FLAGS= for timings).
SPIN="${K3_SPIN:-20000}"
K3_B3FLAGS="${K3_B3FLAGS--DB3_NO_TIMER}"
# Link settings both builds share. The pthread pool (threads build) is filled before the module resolves, as many as the
# caller asks for (Module.k3Threads), so a step never waits for a thread to start.
LINK=(-O3 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=node,web,worker
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456 -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=4194304
  -sDEFAULT_PTHREAD_STACK_SIZE=1048576 -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP32,HEAPF32,HEAPF64,UTF8ToString
  -sASSERTIONS=0 -sEXIT_RUNTIME=0)
# The threads build has no memory.copy or memory.fill: on a worker they trap on pages another thread has just grown
# (mem.c says the rest). -pthread turns bulk memory on and clang refuses -mno-bulk-memory next to it, so the two features
# are taken back from the compiler proper, and the macros clang then leaves out are given by hand (without them glue.c
# has no thread pool). Nothing here uses thread-local variables, which LLVM would drop. Emscripten's libc still has the
# feature (wasm-ld needs to see it for shared memory) and the instructions in a few functions a step never calls
# (thread creation, proxying, printf): tests/box3dwasm.test.ts names them, for which --profiling-funcs keeps the
# functions' names (a trapped worker's stack is readable too; src/build.ts leaves the names out of a built game).
NOBULK=(-Xclang -target-feature -Xclang -bulk-memory -Xclang -target-feature -Xclang -bulk-memory-opt -D__EMSCRIPTEN_PTHREADS__=1 -D_REENTRANT=1)
# build NAME BUILDDIR CMAKEFLAG EMCCFLAGS... : Box3D's library in BUILDDIR and the glue linked with it into OUT/NAME.mjs/.wasm.
build() {
  local name="$1" dir="$2" threads="$3" nobulk=""; shift 3
  [ "$threads" = ON ] && nobulk="${NOBULK[*]}"
  emcmake cmake -S "$DEPS/box3d" -B "$DEPS/$dir" "${B3_OPTS[@]}" -DBOX3D_PTHREADS="$threads" -DCMAKE_C_FLAGS="-DB3_SCHEDULER_SPIN=$SPIN ${K3_LAB:-} ${K3_B3FLAGS:-} $nobulk -ffile-prefix-map=$DEPS=." > "$DEPS/$dir.log"
  cmake --build "$DEPS/$dir" -j "$JOBS" >> "$DEPS/$dir.log"
  emcc -O3 ${K3_LINKFLAGS:-} -DNDEBUG ${K3_LAB:-} -ffp-contract=off -std=c17 -msimd128 -msse2 -DK3_BUILD="\"box3d ${B3_SHA:0:7} wasm simd128 $name; $EMCC_VER\"" \
    -ffile-prefix-map="$DEPS"=. -ffile-prefix-map="$HERE"=. \
    -DK3_SPIN="$SPIN" -I"$DEPS/box3d/include" -I"$DEPS/box3d/src" "$HERE/glue.c" "$DEPS/$dir/src/libbox3d.a" "${LINK[@]}" "$@" -o "$OUT/$name.mjs"
}
# kbox3d: SIMD128 and threads (Kiln's pool, k3/glue.c); kbox3d-compat: SIMD128, no threads, to compare with (a page that is not
# cross-origin isolated runs kbox3d alone: ../index.ts). The same steps give the same bits in both.
build kbox3d box3d-wasm ON -pthread "${NOBULK[@]}" "$HERE/mem.c" --pre-js "$HERE/pre.js" --profiling-funcs "-sPTHREAD_POOL_SIZE=Module[\"k3Threads\"]||0" -sPTHREAD_POOL_SIZE_STRICT=0
exit 0

if [ "${1:-}" = "--check" ]; then
  for f in kbox3d.mjs kbox3d.wasm kbox3d-compat.mjs kbox3d-compat.wasm; do
    if cmp -s "$OUT/$f" "$HERE/../$f"; then echo "$f: rebuilt bytes match"; else echo "$f: rebuilt bytes differ" >&2; exit 1; fi
  done
else
  for f in kbox3d.mjs kbox3d.wasm kbox3d-compat.mjs kbox3d-compat.wasm; do echo "wrote $f ($(wc -c < "$OUT/$f") bytes, sha256 $(sha256sum "$OUT/$f" | cut -c1-16))"; done
fi
