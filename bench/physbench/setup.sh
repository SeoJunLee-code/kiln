#!/usr/bin/env bash
# Idempotent setup for the physics throughput benchmark (bench/physbench).
#  - clones Box2D at a pinned v3 release tag into .deps/box2d
#  - builds it Release with CMake (library + Box2D's own benchmark app)
#  - builds our driver box2d_bench.c against the library
#  - npm installs Rapier 2D and box2d3-wasm from package-lock.json
# Usage: bash bench/physbench/setup.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPS="$HERE/.deps"
B2_TAG="v3.2.0"
B2_SHA="178495ba35695aefe9c321e569d2277f06db3b90"
B2_SRC="$DEPS/box2d"
B2_BUILD="$DEPS/box2d-build"
JOBS="${JOBS:-$(nproc 2>/dev/null || echo 4)}"

mkdir -p "$DEPS"

# 1. Box2D source at the pinned tag
if [ ! -d "$B2_SRC/.git" ]; then
  git clone --quiet --depth 1 --branch "$B2_TAG" https://github.com/erincatto/box2d "$B2_SRC"
fi
got="$(git -C "$B2_SRC" rev-parse HEAD)"
if [ "$got" != "$B2_SHA" ]; then
  echo "box2d checkout is $got, expected $B2_SHA ($B2_TAG)" >&2
  exit 1
fi

# 2. Box2D Release build. Defaults are kept: BOX2D_DISABLE_SIMD=OFF (SSE2 path on x64,
#    AVX2 chosen at runtime by b2IsAVX2Available in v3.2), BOX2D_VALIDATE is a top-level
#    option but only affects debug asserts (NDEBUG in Release).
# B2_MAX_WORLDS is an #ifndef-guarded config macro (include/box2d/constants.h:45-48, default
#    128); it only sizes the static world table and is raised so --envs 1000 can create 1000 worlds.
MAXW=1024
STAMP="Release;MAXW=$MAXW;$B2_SHA"
if [ ! -f "$B2_BUILD/src/libbox2d.a" ] || [ ! -x "$B2_BUILD/bin/benchmark" ] || [ "$(cat "$B2_BUILD/physbench.stamp" 2>/dev/null)" != "$STAMP" ]; then
  rm -rf "$B2_BUILD"
  cmake -S "$B2_SRC" -B "$B2_BUILD" -G "Unix Makefiles" \
    -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS="-DB2_MAX_WORLDS=$MAXW" \
    -DBOX2D_SAMPLES=OFF -DBOX2D_UNIT_TESTS=OFF -DBOX2D_BENCHMARKS=ON -DBOX2D_DOCS=OFF \
    > "$DEPS/cmake-configure.log"
  cmake --build "$B2_BUILD" -j "$JOBS" > "$DEPS/cmake-build.log"
  echo "$STAMP" > "$B2_BUILD/physbench.stamp"
fi

# 3. Our driver, compiled with the flags CMake's Release config uses for benchmark/main.c
#    (compile_commands.json: -O3 -DNDEBUG -std=c17 -ffp-contract=off) and linked against the
#    unmodified libbox2d.a and libshared.a (Box2D's shared/benchmarks.c, human.c) from that build.
FLAGS="-O3 -DNDEBUG -ffp-contract=off -DB2_MAX_WORLDS=$MAXW"
DRIVER="$DEPS/box2d_bench"
if [ ! -x "$DRIVER" ] || [ "$HERE/box2d_bench.c" -nt "$DRIVER" ] || [ "$B2_BUILD/src/libbox2d.a" -nt "$DRIVER" ]; then
  # shellcheck disable=SC2086
  cc $FLAGS -std=c17 -I"$B2_SRC/include" -I"$B2_SRC/shared" "$HERE/box2d_bench.c" \
    "$B2_BUILD/shared/libshared.a" "$B2_BUILD/src/libbox2d.a" -lm -lpthread -o "$DRIVER"
fi
{ echo "box2d $B2_TAG $B2_SHA"; cc --version | head -1; echo "cmake: $(cmake --version | head -1)";
  echo "driver flags: $FLAGS"; grep -m1 'aabb.c' "$B2_BUILD/compile_commands.json" | sed 's/^ *//'; } > "$DEPS/box2d-build-info.txt"

# 4. JS engines (exact versions from package-lock.json)
if [ ! -d "$HERE/node_modules/@dimforge/rapier2d-compat" ] || [ ! -d "$HERE/node_modules/@dimforge/rapier2d-deterministic-compat" ] || [ ! -d "$HERE/node_modules/box2d3-wasm" ]; then
  (cd "$HERE" && npm ci --no-audit --no-fund --loglevel=error)
fi

echo "setup ok: box2d $B2_TAG ($B2_SHA), driver $DRIVER"
