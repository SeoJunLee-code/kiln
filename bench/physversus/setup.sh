#!/usr/bin/env bash
# Builds what bench/physversus compares with, from pinned sources, into .deps/ (not in the repository).
#   bash bench/physversus/setup.sh [PHYSX_CHECKOUT]   (about 75 s on 4 cores)
# PhysX: the public SDK, CPU only, release, straight through its CMake (its own generate_projects.sh fetches a toolchain; not needed).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; DEPS="$HERE/.deps"; mkdir -p "$DEPS"
TAG=110.3-omni-and-physx-5.9.1; SHA=4f5f47733d72bc0966af6b1e469eb76acbae7d69
SRC="${1:-$DEPS/physx-src}"
[ -d "$SRC/.git" ] || GIT_LFS_SKIP_SMUDGE=1 git clone -q --depth 1 --branch "$TAG" https://github.com/NVIDIA-Omniverse/PhysX "$SRC"
[ "$(git -C "$SRC" rev-parse HEAD)" = "$SHA" ] || { echo "PhysX is not at $SHA" >&2; exit 1; }
PX="$SRC/physx"; LIB="$DEPS/physx-out/bin/linux.x86_64/release"
if [ ! -f "$LIB/libPhysXExtensions_static_64.a" ]; then
  cmake -S "$PX/compiler/public" -B "$DEPS/physx-build" -G Ninja -DCMAKE_BUILD_TYPE=release -DTARGET_BUILD_PLATFORM=linux -DPX_OUTPUT_ARCH=x86 \
    -DPHYSX_ROOT_DIR="$PX" -DPX_OUTPUT_LIB_DIR="$DEPS/physx-out" -DPX_OUTPUT_BIN_DIR="$DEPS/physx-out" -DPX_BUILDSNIPPETS=OFF -DPX_BUILDPVDRUNTIME=OFF \
    -DPX_GENERATE_STATIC_LIBRARIES=ON -DPX_GENERATE_GPU_PROJECTS=OFF > "$DEPS/physx-configure.log" 2>&1
  ninja -C "$DEPS/physx-build" > "$DEPS/physx-build.log" 2>&1
fi
c++ -O3 -DNDEBUG -DPX_PHYSX_STATIC_LIB -std=c++17 -I"$PX/include" "$HERE/physx.cpp" -L"$LIB" \
  -Wl,--start-group -lPhysXExtensions_static_64 -lPhysX_static_64 -lPhysXPvdSDK_static_64 -lPhysXCooking_static_64 -lPhysXCommon_static_64 -lPhysXFoundation_static_64 -Wl,--end-group \
  -lpthread -ldl -o "$DEPS/physx"
c++ -O3 -DNDEBUG -DPX_PHYSX_STATIC_LIB -std=c++17 -I"$PX/include" "$HERE/walkers.cpp" -L"$LIB" \
  -Wl,--start-group -lPhysXCharacterKinematic_static_64 -lPhysXExtensions_static_64 -lPhysX_static_64 -lPhysXPvdSDK_static_64 -lPhysXCooking_static_64 -lPhysXCommon_static_64 -lPhysXFoundation_static_64 -Wl,--end-group \
  -lpthread -ldl -o "$DEPS/walkers"

# Box2D 2.4 (for Unity's Rigidbody 2D) and Box2D 3 (for the low-level 2D API of Unity 6.3), each through its own CMake.
box2d() { # box2d TAG SHA NAME LIBRARY CMAKE_OPTIONS...
  local tag="$1" sha="$2" name="$3" lib="$4"; shift 4
  [ -d "$DEPS/$name-src/.git" ] || git clone -q --depth 1 --branch "$tag" https://github.com/erincatto/box2d "$DEPS/$name-src"
  [ "$(git -C "$DEPS/$name-src" rev-parse HEAD)" = "$sha" ] || { echo "$name is not at $sha" >&2; exit 1; }
  [ -f "$DEPS/$name/$lib" ] || { cmake -S "$DEPS/$name-src" -B "$DEPS/$name" -G Ninja -DCMAKE_BUILD_TYPE=Release "$@" > "$DEPS/$name.log" 2>&1 && ninja -C "$DEPS/$name" >> "$DEPS/$name.log"; }
}
box2d v2.4.2 411acc32eb6d4f2e96fc70ddbdf01fe5f9b16230 box2d24 bin/libbox2d.a -DBOX2D_BUILD_TESTBED=OFF -DBOX2D_BUILD_UNIT_TESTS=OFF
box2d v3.2.0 178495ba35695aefe9c321e569d2277f06db3b90 box2d3 src/libbox2d.a -DBOX2D_SAMPLES=OFF -DBOX2D_UNIT_TESTS=OFF -DBOX2D_BENCHMARKS=OFF
c++ -O3 -DNDEBUG -DV2 -std=c++17 -I"$DEPS/box2d24-src/include" "$HERE/box2d.cpp" "$DEPS/box2d24/bin/libbox2d.a" -o "$DEPS/box2d2"
c++ -O3 -DNDEBUG -std=c++17 -I"$DEPS/box2d3-src/include" "$HERE/box2d.cpp" "$DEPS/box2d3/src/libbox2d.a" -lpthread -o "$DEPS/box2d3-run"
{ echo "physx $TAG $SHA"; echo "box2d v2.4.2 411acc32 and v3.2.0 178495ba"; c++ --version | head -1; (cd "$DEPS" && sha256sum physx walkers box2d2 box2d3-run); } | tee "$DEPS/BUILD-INFO.txt"
