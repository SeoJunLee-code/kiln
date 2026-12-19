#!/usr/bin/env bash
# Reproducible build of the 3D backend candidates (docs/EXP-PHYS3D-2026-12-19.ko.md): Box3D and Jolt compiled to
# WebAssembly (SIMD128 + pthreads) with Emscripten, each linked with its flat-ABI driver in phys3d/. The outputs are
# committed in phys3d/wasm/ with BUILD-INFO.txt (versions, flags, sha256); running this again must give the same bytes.
#  - Emscripten SDK, Box3D and Jolt at pinned commits into .deps/ (gitignored)
#  - Box3D: its own CMake at top level (it adds -msimd128 -msse2 and -pthread for Emscripten itself), validation off
#  - Jolt: its own CMake, CROSS_PLATFORM_DETERMINISTIC=ON, USE_WASM_SIMD=ON, -pthread, profiler / debug renderer off
#  - native reference drivers (phys3d-*-native) from the same sources with the host compiler, for the reference rows
# Usage: bash bench/physbench/build3d.sh [--native-only]
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPS="$HERE/.deps"
OUT="$HERE/phys3d/wasm"
EMSDK_VER="4.0.10"
EMSDK_SHA_TAG="4.0.10"
B3_SHA="804557eb957ae77454c33f09b34a23bd4ffb0708"   # erincatto/box3d main, 2026-12 ("Hit event velocities (#264)")
JOLT_TAG="v5.7.0"
JOLT_SHA="cf16769bb0ede9c45d57d06068ff0689e9702f5c"
JOBS="${JOBS:-$(nproc 2>/dev/null || echo 4)}"
NATIVE_ONLY=0; [ "${1:-}" = "--native-only" ] && NATIVE_ONLY=1

mkdir -p "$DEPS" "$OUT"

pin() { # pin DIR URL SHA [TAG]
  local dir="$1" url="$2" sha="$3" tag="${4:-}"
  if [ ! -d "$dir/.git" ]; then
    if [ -n "$tag" ]; then git clone --quiet --depth 1 --branch "$tag" "$url" "$dir"
    else git clone --quiet "$url" "$dir"; git -C "$dir" checkout --quiet "$sha"; fi
  fi
  local got; got="$(git -C "$dir" rev-parse HEAD)"
  if [ "$got" != "$sha" ]; then echo "$dir is at $got, expected $sha" >&2; exit 1; fi
}
pin "$DEPS/box3d" https://github.com/erincatto/box3d "$B3_SHA"
pin "$DEPS/jolt" https://github.com/jrouwe/JoltPhysics "$JOLT_SHA" "$JOLT_TAG"

JOLT_OPTS=(-DCMAKE_BUILD_TYPE=Release -DCROSS_PLATFORM_DETERMINISTIC=ON -DTARGET_UNIT_TESTS=OFF -DTARGET_HELLO_WORLD=OFF
  -DTARGET_PERFORMANCE_TEST=OFF -DTARGET_SAMPLES=OFF -DTARGET_VIEWER=OFF -DENABLE_OBJECT_STREAM=OFF
  -DINTERPROCEDURAL_OPTIMIZATION=OFF -DPROFILER_IN_DEBUG_AND_RELEASE=OFF -DDEBUG_RENDERER_IN_DEBUG_AND_RELEASE=OFF
  -DGENERATE_DEBUG_SYMBOLS=OFF -DENABLE_INSTALL=OFF -DUSE_AVX512=OFF)
B3_OPTS=(-DCMAKE_BUILD_TYPE=Release -DBOX3D_SAMPLES=OFF -DBOX3D_UNIT_TESTS=OFF -DBOX3D_BENCHMARKS=OFF -DBOX3D_VALIDATE=OFF -DBOX3D_DOCS=OFF)
jolt_defs() { sed -n 's/^CXX_DEFINES = //p' "$1/CMakeFiles/Jolt.dir/flags.make"; }
# Jolt picks its instruction set flags (-mavx2 ..., or -msimd128 -msse4.2 for wasm) in CMake; the driver must match.
jolt_isa() { sed -n 's/^CXX_FLAGS = //p' "$1/CMakeFiles/Jolt.dir/flags.make" | grep -o -- '-m[a-z0-9=.-]*' | tr '\n' ' '; }

# Native reference drivers (host compiler, -march of the host for Jolt's SSE/AVX options as its CMake picks them).
if [ ! -x "$DEPS/phys3d-box3d-native" ] || [ "$HERE/phys3d/box3d_kiln.c" -nt "$DEPS/phys3d-box3d-native" ]; then
  cmake -S "$DEPS/box3d" -B "$DEPS/box3d-native" "${B3_OPTS[@]}" > "$DEPS/box3d-native.log"
  cmake --build "$DEPS/box3d-native" -j "$JOBS" >> "$DEPS/box3d-native.log"
  cc -O3 -DNDEBUG -ffp-contract=off -std=c17 -I"$DEPS/box3d/include" "$HERE/phys3d/box3d_kiln.c" "$HERE/phys3d/native_main.c" \
    "$DEPS/box3d-native/src/libbox3d.a" -lm -lpthread -o "$DEPS/phys3d-box3d-native"
fi
if [ ! -x "$DEPS/phys3d-jolt-native" ] || [ "$HERE/phys3d/jolt_kiln.cpp" -nt "$DEPS/phys3d-jolt-native" ]; then
  cmake -S "$DEPS/jolt/Build" -B "$DEPS/jolt-native" "${JOLT_OPTS[@]}" > "$DEPS/jolt-native.log"
  cmake --build "$DEPS/jolt-native" -j "$JOBS" >> "$DEPS/jolt-native.log"
  cc -O3 -ffp-contract=off -std=c17 -c "$HERE/phys3d/native_main.c" -o "$DEPS/native_main.o"
  # shellcheck disable=SC2046
  c++ -O3 -DNDEBUG -std=c++17 -ffp-contract=off -pthread -fno-rtti -fno-exceptions $(jolt_defs "$DEPS/jolt-native") \
    $(jolt_isa "$DEPS/jolt-native") \
    -I"$DEPS/jolt" "$HERE/phys3d/jolt_kiln.cpp" "$DEPS/native_main.o" "$DEPS/jolt-native/libJolt.a" -o "$DEPS/phys3d-jolt-native"
fi
[ "$NATIVE_ONLY" = 1 ] && { echo "native ok"; exit 0; }

# Emscripten SDK, pinned.
if [ ! -x "$DEPS/emsdk/upstream/emscripten/emcc" ]; then
  [ -d "$DEPS/emsdk/.git" ] || git clone --quiet --depth 1 --branch "$EMSDK_SHA_TAG" https://github.com/emscripten-core/emsdk "$DEPS/emsdk"
  (cd "$DEPS/emsdk" && ./emsdk install "$EMSDK_VER" > "$DEPS/emsdk-install.log" && ./emsdk activate "$EMSDK_VER" > /dev/null)
fi
# shellcheck disable=SC1091
source "$DEPS/emsdk/emsdk_env.sh" > /dev/null 2>&1
EMCC_VER="$(emcc --version | head -1)"

# Settings both modules share. The pthread pool is filled before the module resolves, so a world that starts
# its workers inside kb_create never waits for the event loop. ENVIRONMENT keeps the browser open for later.
LINK=(-O3 -pthread -sPTHREAD_POOL_SIZE=8 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=node,web,worker
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456 -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=4194304
  -sDEFAULT_PTHREAD_STACK_SIZE=1048576 -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPF32,UTF8ToString
  -sASSERTIONS=0 -sEXIT_RUNTIME=0)

emcmake cmake -S "$DEPS/box3d" -B "$DEPS/box3d-wasm" "${B3_OPTS[@]}" > "$DEPS/box3d-wasm.log"
cmake --build "$DEPS/box3d-wasm" -j "$JOBS" >> "$DEPS/box3d-wasm.log"
emcc -O3 -DNDEBUG -ffp-contract=off -std=c17 -pthread -msimd128 -msse2 -DKB_BUILD="\"box3d ${B3_SHA:0:7} wasm simd128 pthreads; $EMCC_VER\"" \
  -I"$DEPS/box3d/include" "$HERE/phys3d/box3d_kiln.c" "$DEPS/box3d-wasm/src/libbox3d.a" "${LINK[@]}" -o "$OUT/box3d.mjs"

emcmake cmake -S "$DEPS/jolt/Build" -B "$DEPS/jolt-wasm" "${JOLT_OPTS[@]}" -DUSE_WASM_SIMD=ON -DCMAKE_CXX_FLAGS=-pthread > "$DEPS/jolt-wasm.log"
cmake --build "$DEPS/jolt-wasm" -j "$JOBS" >> "$DEPS/jolt-wasm.log"
# shellcheck disable=SC2046
em++ -O3 -DNDEBUG -std=c++17 -ffp-contract=off -pthread -fno-rtti -fno-exceptions $(jolt_defs "$DEPS/jolt-wasm") $(jolt_isa "$DEPS/jolt-wasm") \
  -DKB_BUILD="\"jolt $JOLT_TAG cross-platform-deterministic wasm simd128 pthreads; $EMCC_VER\"" \
  -I"$DEPS/jolt" "$HERE/phys3d/jolt_kiln.cpp" "$DEPS/jolt-wasm/libJolt.a" "${LINK[@]}" -o "$OUT/jolt.mjs"

{
  echo "# Built by bench/physbench/build3d.sh. Rebuild and compare the sha256 lines to check."
  echo "emsdk $EMSDK_VER: $EMCC_VER"
  echo "box3d $B3_SHA (validate off, SIMD on: -msimd128 -msse2)"
  echo "jolt $JOLT_TAG $JOLT_SHA defines: $(jolt_defs "$DEPS/jolt-wasm") isa: $(jolt_isa "$DEPS/jolt-wasm")"
  echo "link: ${LINK[*]}"
  (cd "$OUT" && sha256sum box3d.mjs box3d.wasm jolt.mjs jolt.wasm)
} > "$OUT/BUILD-INFO.txt"
cat "$OUT/BUILD-INFO.txt"
