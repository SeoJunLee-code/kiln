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
# Godot: the official build (the editor, which packs the project) and the release build a game ships with, out of the export templates (1.3 GB).
GD="$DEPS/godot"; GDURL=https://github.com/godotengine/godot/releases/download/4.8-stable; mkdir -p "$GD/templates"
fetch() { curl -sSfL -o "$GD/$1" "$GDURL/$1"; echo "$2  $GD/$1" | sha256sum -c --quiet; }
if [ ! -x "$GD/Godot_v4.8-stable_linux.x86_64" ]; then
  fetch Godot_v4.8-stable_linux.x86_64.zip df6cc1aa1dab73ae61bfe9607a4cbcd8e9d8312f1c2792bc7234c2c3bb3b8893
  unzip -o -q "$GD/Godot_v4.8-stable_linux.x86_64.zip" -d "$GD"
fi
if [ ! -x "$GD/templates/linux_release.x86_64" ] || [ ! -f "$GD/templates/web_release.zip" ]; then
  fetch Godot_v4.8-stable_export_templates.tpz b8469c093e25fab3b78c8e3e12474cd962550116ba363eac7bb83adc9c730c78
  unzip -o -q -j "$GD/Godot_v4.8-stable_export_templates.tpz" templates/linux_release.x86_64 templates/web_release.zip templates/web_nothreads_release.zip -d "$GD/templates"
  rm "$GD/Godot_v4.8-stable_export_templates.tpz"; chmod +x "$GD/templates/linux_release.x86_64"
fi
{ echo "physx $TAG $SHA"; echo "godot 4.8-stable"; echo "box2d v2.4.2 411acc32 and v3.2.0 178495ba"; c++ --version | head -1; (cd "$DEPS" && sha256sum physx walkers box2d2 box2d3-run); } | tee "$DEPS/BUILD-INFO.txt"
