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
{ echo "physx $TAG $SHA"; c++ --version | head -1; sha256sum "$DEPS/physx" | cut -d' ' -f1; } | tee "$DEPS/BUILD-INFO.txt"
